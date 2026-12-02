import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';

import { ExtractedCard, ExtractedCardTag, LegalityClassificationPoolMember } from '@tcg-cards/db/schema/local/hearthstone';
import { Tag } from '@tcg-cards/db/schema/shared/hearthstone/tag';

import { hearthstoneClientMarkerNames, hearthstoneClientMarkers } from './hearthstone-comparison';

import type { LocalDb } from '../hearthstone/hsdata-local-db';

const trinketPoolTagName = 'BACON_TRINKET';
const battlegroundsTagFields = new Map<string, keyof BattlegroundsMarkers>([
  ['IS_BACON_POOL_SPELL', 'battlegroundsTavernSpell'],
  ['BACON_HERO_CAN_BE_DRAFTED', 'battlegroundsHeroDraftable'],
  [trinketPoolTagName, 'battlegroundsTrinketInPool'],
]);

// The client uses a separate unnamed tag for Battlegrounds Dark Gifts.
const battlegroundsDarkGiftTagId = 4855;

const noBattlegroundsMarkers = {
  battlegroundsTavernSpell:   false,
  battlegroundsHeroDraftable: false,
  battlegroundsTrinketInPool: false,
  battlegroundsDarkGift:      false,
};

/** Boolean import markers for one card in one Battlegrounds patch. */
type BattlegroundsMarkers = typeof noBattlegroundsMarkers;

/** One imported raw tag used to identify a Battlegrounds client pool. */
export type BattlegroundsPoolTagRow = {
  cardId:         string;
  tagName:        string | null;
  tagId?:         number;
  tagValue:       number;
  isReferenceTag: boolean;
};

/** Battlegrounds client markers and current manual-list membership for one card. */
export type HearthstonePoolCardFact = BattlegroundsMarkers & {
  classificationPoolIds: ReadonlySet<string>;
};

/** Normalizes imported tag rows into boolean rule fields, defaulting absent markers to false. */
export function battlegroundsPoolFacts(
  rows: BattlegroundsPoolTagRow[],
  cardIds: Iterable<string> = [],
): Record<string, BattlegroundsMarkers> {
  const factsByCard = Object.fromEntries([...new Set(cardIds)].map(cardId => [cardId, { ...noBattlegroundsMarkers }]));

  for (const row of rows) {
    // Selection placeholders can reference a pool tag without belonging to that pool.
    if (row.isReferenceTag) {
      continue;
    }
    const field = row.tagId === battlegroundsDarkGiftTagId
      ? 'battlegroundsDarkGift'
      : battlegroundsTagFields.get(row.tagName ?? '');
    if (field == null) {
      continue;
    }
    const facts = factsByCard[row.cardId] ??= { ...noBattlegroundsMarkers };
    facts[field] = row.tagValue === 1;
  }
  return factsByCard;
}

/** Collects unique trinkets using the same marker interpretation as card calculations. */
export function trinketPoolMemberIds(rows: BattlegroundsPoolTagRow[]): string[] {
  return Object.entries(battlegroundsPoolFacts(rows))
    .filter(([, facts]) => facts.battlegroundsTrinketInPool)
    .map(([cardId]) => cardId)
    .sort();
}

/** Reads a filtered set of client tags from one imported build. */
function readClientPoolTags(db: LocalDb, buildNumber: number, filter: SQL | undefined) {
  return db.select({
    cardId:         ExtractedCard.cardId,
    tagName:        Tag.rawName,
    tagId:          ExtractedCardTag.tagId,
    tagValue:       ExtractedCardTag.tagValue,
    isReferenceTag: ExtractedCardTag.isReferenceTag,
  }).from(ExtractedCardTag)
    .innerJoin(ExtractedCard, eq(ExtractedCard.id, ExtractedCardTag.snapshotId))
    .innerJoin(Tag, eq(Tag.enumId, ExtractedCardTag.tagId))
    .where(and(sql`${ExtractedCard.buildNumbers} @> ARRAY[${buildNumber}]::integer[]`, filter));
}

/** Loads explicit direct-entry markers for the selected card IDs in one imported build. */
export async function loadHearthstoneClientMarkers(db: LocalDb, buildNumber: number, cardIds: string[]) {
  return hearthstoneClientMarkers(await readClientPoolTags(db, buildNumber, and(
    inArray(ExtractedCard.cardId, cardIds),
    inArray(Tag.rawName, hearthstoneClientMarkerNames),
    eq(ExtractedCardTag.isReferenceTag, false),
  )));
}

/** Loads the complete trinket list for the supplied build. */
export async function loadTrinketPoolMemberIds(db: LocalDb, buildNumber: number): Promise<string[]> {
  const rows = await readClientPoolTags(db, buildNumber, eq(Tag.rawName, trinketPoolTagName));
  return trinketPoolMemberIds(rows);
}

/** Loads current list membership and one selected patch's Battlegrounds markers for a card batch. */
export async function loadHearthstonePoolFacts(
  db: LocalDb,
  cardIds: string[],
  buildNumber?: number,
  onQuery?: () => void,
  membershipSnapshot?: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Record<string, HearthstonePoolCardFact>> {
  if (cardIds.length === 0) {
    return {};
  }
  let tagRows: BattlegroundsPoolTagRow[] = [];
  if (buildNumber != null) {
    onQuery?.();
    tagRows = await readClientPoolTags(db, buildNumber, and(
      inArray(ExtractedCard.cardId, cardIds),
      or(inArray(Tag.rawName, [...battlegroundsTagFields.keys()]), eq(ExtractedCardTag.tagId, battlegroundsDarkGiftTagId)),
    ));
  }

  const directFacts = battlegroundsPoolFacts(tagRows, cardIds);
  const poolIdsByCard = new Map(cardIds.map(cardId => [cardId, new Set(membershipSnapshot?.get(cardId) ?? [])]));
  if (membershipSnapshot == null) {
    onQuery?.();
    const members = await db.select({
      cardId: LegalityClassificationPoolMember.cardId,
      poolId: LegalityClassificationPoolMember.poolId,
    }).from(LegalityClassificationPoolMember)
      .where(inArray(LegalityClassificationPoolMember.cardId, cardIds));
    for (const member of members) {
      poolIdsByCard.get(member.cardId)?.add(member.poolId);
    }
  }
  return Object.fromEntries(cardIds.map(cardId => [cardId, {
    ...directFacts[cardId]!,
    classificationPoolIds: poolIdsByCard.get(cardId)!,
  }]));
}
