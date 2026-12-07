import { and, inArray, sql } from 'drizzle-orm';
import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js';
import type { Entry } from '@zip.js/zip.js';
import { openAsBlob } from 'node:fs';
import { join } from 'node:path';

import { ExtractedCard } from '@tcg-cards/db/schema/local/hearthstone';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { resolvePath } from '../game-paths';

/** One row of `LETTUCE_MERCENARY.json`. */
export type MercenaryRecord = {
  id:          number;
  collectible: boolean;
};

/** One row of `MERCENARY_ART_VARIATION.json`, mapping a mercenary to a card dbf id. */
export type MercenaryArtVariation = {
  mercenaryId:      number;
  cardId:           number;
  defaultVariation: boolean;
};

/** One row of `LETTUCE_MERCENARY_ABILITY.json`. */
export type MercenaryAbilityLink = {
  specializationId: number;
  abilityId:        number;
};

/** One row of `LETTUCE_MERCENARY_SPECIALIZATION.json`. */
export type MercenarySpecialization = {
  id:          number;
  mercenaryId: number;
};

/** One row of `LETTUCE_MERCENARY_EQUIPMENT.json`. */
export type MercenaryEquipmentLink = {
  mercenaryId: number;
  equipmentId: number;
};

/** One row of `LETTUCE_ABILITY_TIER.json`. */
export type AbilityTier = {
  abilityId: number;
  cardId:    number;
};

/** One row of `LETTUCE_EQUIPMENT_TIER.json`. */
export type EquipmentTier = {
  equipmentId: number;
  cardId:      number;
};

/** Card dbf ids grouped by their role in the mercenary collection. */
export type MercenaryCardDbfIds = {
  /** Default art variation of a collectible mercenary. */
  collectible:      Set<number>;
  /** Non-default art variation of a collectible mercenary. */
  skins:            Set<number>;
  /** Ability or equipment tier card of a collectible mercenary. */
  skillOrEquipment: Set<number>;
};

/** Card ids grouped by their role in the mercenary collection. */
export type MercenaryCardIds = {
  collectible:      ReadonlySet<string>;
  skins:            ReadonlySet<string>;
  skillOrEquipment: ReadonlySet<string>;
};

/** Reads the `Records` array of one unpacked DBF table. */
function records(value: unknown): Record<string, unknown>[] {
  if (typeof value !== 'object' || value == null) {
    return [];
  }
  const list = (value as { Records?: unknown }).Records;
  return Array.isArray(list)
    ? list.filter((row): row is Record<string, unknown> => typeof row === 'object' && row != null)
    : [];
}

/** Parses the mercenary table into its collectible flag. */
export function parseMercenaryRecords(json: unknown): MercenaryRecord[] {
  return records(json).flatMap(row => (
    typeof row.m_ID === 'number'
      ? [{ id: row.m_ID, collectible: row.m_collectible === 1 }]
      : []
  ));
}

/** Parses the art variation table into its mercenary/card/default mapping. */
export function parseMercenaryArtVariations(json: unknown): MercenaryArtVariation[] {
  return records(json).flatMap(row => (
    typeof row.m_lettuceMercenaryId === 'number' && typeof row.m_cardId === 'number'
      ? [{ mercenaryId: row.m_lettuceMercenaryId, cardId: row.m_cardId, defaultVariation: row.m_defaultVariation === 1 }]
      : []
  ));
}

/** Parses the mercenary ability links. */
export function parseMercenaryAbilityLinks(json: unknown): MercenaryAbilityLink[] {
  return records(json).flatMap(row => (
    typeof row.m_lettuceMercenarySpecializationId === 'number' && typeof row.m_lettuceAbilityId === 'number'
      ? [{ specializationId: row.m_lettuceMercenarySpecializationId, abilityId: row.m_lettuceAbilityId }]
      : []
  ));
}

/** Parses the mercenary specializations. */
export function parseMercenarySpecializations(json: unknown): MercenarySpecialization[] {
  return records(json).flatMap(row => (
    typeof row.m_ID === 'number' && typeof row.m_lettuceMercenaryId === 'number'
      ? [{ id: row.m_ID, mercenaryId: row.m_lettuceMercenaryId }]
      : []
  ));
}

/** Parses the mercenary equipment links. */
export function parseMercenaryEquipmentLinks(json: unknown): MercenaryEquipmentLink[] {
  return records(json).flatMap(row => (
    typeof row.m_lettuceMercenaryId === 'number' && typeof row.m_lettuceEquipmentId === 'number'
      ? [{ mercenaryId: row.m_lettuceMercenaryId, equipmentId: row.m_lettuceEquipmentId }]
      : []
  ));
}

/** Parses the ability upgrade tiers. */
export function parseAbilityTiers(json: unknown): AbilityTier[] {
  return records(json).flatMap(row => (
    typeof row.m_lettuceAbilityId === 'number' && typeof row.m_cardId === 'number'
      ? [{ abilityId: row.m_lettuceAbilityId, cardId: row.m_cardId }]
      : []
  ));
}

/** Parses the equipment upgrade tiers. */
export function parseEquipmentTiers(json: unknown): EquipmentTier[] {
  return records(json).flatMap(row => (
    typeof row.m_lettuceEquipmentId === 'number' && typeof row.m_cardId === 'number'
      ? [{ equipmentId: row.m_lettuceEquipmentId, cardId: row.m_cardId }]
      : []
  ));
}

/** The tier card ids belonging to one set of abilities or equipment. */
function tierCardIds<T extends { cardId: number }>(
  tiers: readonly T[],
  owned: (tier: T) => boolean,
): Set<number> {
  return new Set(tiers.filter(owned).map(tier => tier.cardId));
}

/**
 * Classifies mercenary card dbf ids. A mercenary has one default art variation
 * (the mercenary itself) and any number of skins. Only the default variation of
 * a collectible mercenary is the collectible card; skills and equipment are the
 * tier cards of the abilities and equipment owned by those mercenaries.
 */
export function mercenaryCardDbfIds(
  mercenaries: readonly MercenaryRecord[],
  variations: readonly MercenaryArtVariation[],
  specializations: readonly MercenarySpecialization[],
  abilityLinks: readonly MercenaryAbilityLink[],
  abilityTiers: readonly AbilityTier[],
  equipmentLinks: readonly MercenaryEquipmentLink[],
  equipmentTiers: readonly EquipmentTier[],
): MercenaryCardDbfIds {
  const collectibleMercenaries = new Set(mercenaries.filter(mercenary => mercenary.collectible).map(mercenary => mercenary.id));
  const collectible = new Set<number>();
  const skins = new Set<number>();
  for (const variation of variations) {
    if (!collectibleMercenaries.has(variation.mercenaryId)) {
      continue;
    }
    (variation.defaultVariation ? collectible : skins).add(variation.cardId);
  }

  const collectibleSpecializations = new Set(specializations
    .filter(specialization => collectibleMercenaries.has(specialization.mercenaryId))
    .map(specialization => specialization.id));
  const abilityIds = new Set(abilityLinks
    .filter(link => collectibleSpecializations.has(link.specializationId))
    .map(link => link.abilityId));
  const equipmentIds = new Set(equipmentLinks
    .filter(link => collectibleMercenaries.has(link.mercenaryId))
    .map(link => link.equipmentId));

  return {
    collectible,
    skins,
    skillOrEquipment: new Set([
      ...tierCardIds(abilityTiers, tier => abilityIds.has(tier.abilityId)),
      ...tierCardIds(equipmentTiers, tier => equipmentIds.has(tier.equipmentId)),
    ]),
  };
}

/** Reads one archive member as text, or returns null when it is missing. */
async function readEntryText(entries: readonly Entry[], name: string): Promise<string | null> {
  const entry = entries.find(candidate => candidate.filename === name);
  if (entry == null || entry.directory) {
    return null;
  }
  return await entry.getData(new TextWriter());
}

/** Reads and parses one archive member, returning null when it is missing. */
async function readEntryJson(entries: readonly Entry[], name: string): Promise<unknown> {
  const text = await readEntryText(entries, name);
  return text == null ? null : JSON.parse(text);
}

/**
 * Reads the unpacked client archive of one build and classifies mercenary card
 * dbf ids. Returns null when the archive or the mercenary tables are absent.
 */
export async function readMercenaryCardDbfIds(build: number): Promise<MercenaryCardDbfIds | null> {
  const root = resolvePath('hearthstone.data.unpack');
  if (root == null) {
    return null;
  }
  const reader = new ZipReader(new BlobReader(await openAsBlob(join(root, `${build}.zip`))));
  try {
    const entries = await reader.getEntries();
    const [
      mercenaryJson,
      variationJson,
      specializationJson,
      abilityLinkJson,
      abilityTierJson,
      equipmentLinkJson,
      equipmentTierJson,
    ] = await Promise.all([
      readEntryJson(entries, 'LETTUCE_MERCENARY.json'),
      readEntryJson(entries, 'MERCENARY_ART_VARIATION.json'),
      readEntryJson(entries, 'LETTUCE_MERCENARY_SPECIALIZATION.json'),
      readEntryJson(entries, 'LETTUCE_MERCENARY_ABILITY.json'),
      readEntryJson(entries, 'LETTUCE_ABILITY_TIER.json'),
      readEntryJson(entries, 'LETTUCE_MERCENARY_EQUIPMENT.json'),
      readEntryJson(entries, 'LETTUCE_EQUIPMENT_TIER.json'),
    ]);
    if (mercenaryJson == null || variationJson == null) {
      return null;
    }
    return mercenaryCardDbfIds(
      parseMercenaryRecords(mercenaryJson),
      parseMercenaryArtVariations(variationJson),
      parseMercenarySpecializations(specializationJson),
      parseMercenaryAbilityLinks(abilityLinkJson),
      parseAbilityTiers(abilityTierJson),
      parseMercenaryEquipmentLinks(equipmentLinkJson),
      parseEquipmentTiers(equipmentTierJson),
    );
  } catch {
    // A missing or unreadable archive should not fail the whole calculation.
    return null;
  } finally {
    await reader.close();
  }
}

/**
 * Resolves mercenary card ids for one build. The mercenary tables are keyed by
 * dbf id, so the ids are mapped back to card ids through the import.
 */
export async function loadMercenaryCardIds(
  database: LocalDb,
  build: number,
  trackQuery: () => void = () => {},
): Promise<MercenaryCardIds | null> {
  const dbfIds = await readMercenaryCardDbfIds(build);
  if (dbfIds == null) {
    return null;
  }
  const allDbfIds = [...dbfIds.collectible, ...dbfIds.skins, ...dbfIds.skillOrEquipment];
  trackQuery();
  const rows = await database.selectDistinct({ cardId: ExtractedCard.cardId, dbfId: ExtractedCard.dbfId })
    .from(ExtractedCard)
    .where(and(
      inArray(ExtractedCard.dbfId, allDbfIds),
      sql<boolean>`${build} = any(${ExtractedCard.buildNumbers})`,
    ));
  const cardIdsByDbf = new Map<number, string[]>();
  for (const row of rows) {
    const cardIds = cardIdsByDbf.get(row.dbfId) ?? [];
    cardIds.push(row.cardId);
    cardIdsByDbf.set(row.dbfId, cardIds);
  }
  const cardIdsFor = (ids: ReadonlySet<number>) => new Set(
    [...ids].flatMap(id => cardIdsByDbf.get(id) ?? []),
  );
  return {
    collectible:      cardIdsFor(dbfIds.collectible),
    skins:            cardIdsFor(dbfIds.skins),
    skillOrEquipment: cardIdsFor(dbfIds.skillOrEquipment),
  };
}
