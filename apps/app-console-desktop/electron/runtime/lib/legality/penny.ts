import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { and, eq, inArray, isNull } from 'drizzle-orm';
import { deburr } from 'lodash-es';

import {
  Card as MagicCard,
  CardLocalization as MagicCardLocalization,
  CardPart as MagicCardPart,
  CardPartLocalization as MagicCardPartLocalization,
} from '@tcg-cards/db/schema/local/magic';

import { resolvePath } from '../game-paths';
import type { LocalDb } from '../hearthstone/hsdata-local-db';

/** The in-memory Penny source retained for one calculation run. */
export type PennySnapshot = {
  fileName:       string;
  cardIds:        ReadonlySet<string>;
  unmatchedCount: number;
};

/** Applies the legacy card-name identity conversion used by Penny list entries. */
export function legacyCardIdentifier(value: string): string {
  return deburr(value)
    .trim()
    .toLowerCase()
    .replace(/ \/\/ /g, '____')
    .replace(/\/(?!mog$)/, '____')
    .replace(/[^a-z0-9]/g, '_');
}

// Penny's Red Herring entry names the MKM card, not the same-named Mystery Booster playtest card.
const oracleIdOverridesByName = new Map<string, string>([
  [legacyCardIdentifier('Red Herring'), 'f0ee45b5-697b-48f8-b1a6-cb3ae75e4a29'],
]);

/** Loads the latest numbered Penny list once and resolves its names to active local cards. */
export async function loadPennySnapshot(database: LocalDb, onQuery?: () => void): Promise<PennySnapshot> {
  const magicDataPath = resolvePath('magic.data');
  if (!magicDataPath) {
    throw new Error('请先设置万智牌数据目录，才能读取 Penny 名单。');
  }

  const pennyPath = join(magicDataPath, 'penny');
  if (!existsSync(pennyPath)) {
    throw new Error('没有找到 Penny 名单目录，请检查万智牌数据目录。');
  }

  const latest = readdirSync(pennyPath)
    .map(fileName => ({ fileName, version: /^(\d+)\.txt$/.exec(fileName)?.[1] }))
    .filter((item): item is { fileName: string, version: string } => item.version != null)
    .sort((left, right) => Number(right.version) - Number(left.version) || right.fileName.localeCompare(left.fileName))[0];
  if (!latest) {
    throw new Error('没有找到有效的 Penny 名单文件。');
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(join(pennyPath, latest.fileName)));
  } catch {
    throw new Error('Penny 名单无法读取或不是有效的 UTF-8 文本。');
  }

  const names = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(name => name.trim()).filter(Boolean);
  if (names.length === 0) {
    throw new Error('Penny 名单没有可读取的卡牌名称。');
  }

  onQuery?.();
  onQuery?.();
  const [cards, localizations] = await Promise.all([
    database.select({
      cardId:           MagicCard.cardId,
      name:             MagicCard.name,
      partCount:        MagicCard.partCount,
      category:         MagicCard.category,
      scryfallOracleId: MagicCard.scryfallOracleId,
    })
      .from(MagicCard)
      .where(isNull(MagicCard.deletedAt)),
    database.select({ cardId: MagicCardLocalization.cardId, name: MagicCardLocalization.name })
      .from(MagicCardLocalization)
      .where(and(eq(MagicCardLocalization.locale, 'en'), isNull(MagicCardLocalization.deletedAt))),
  ]);

  // Only deckable card identities can be made legal by the Penny list. In
  // particular, a token copy with the same name must not make its card
  // ambiguous during name resolution.
  const playableCards = cards.filter(card => card.category === 'default');
  const playableCardIds = new Set(playableCards.map(card => card.cardId));
  const cardIdsByOracleId = new Map<string, Set<string>>();
  const exactIdsByIdentifier = new Map<string, Set<string>>();
  const addAlias = (aliases: Map<string, Set<string>>, name: string, cardId: string) => {
    const identifier = legacyCardIdentifier(name);
    if (!identifier) {
      return;
    }
    const ids = aliases.get(identifier) ?? new Set<string>();
    ids.add(cardId);
    aliases.set(identifier, ids);
  };

  for (const card of playableCards) {
    addAlias(exactIdsByIdentifier, card.cardId, card.cardId);
    addAlias(exactIdsByIdentifier, card.name, card.cardId);
    for (const oracleId of card.scryfallOracleId) {
      const ids = cardIdsByOracleId.get(oracleId) ?? new Set<string>();
      ids.add(card.cardId);
      cardIdsByOracleId.set(oracleId, ids);
    }
  }
  for (const localization of localizations) {
    if (playableCardIds.has(localization.cardId)) {
      addAlias(exactIdsByIdentifier, localization.name, localization.cardId);
    }
  }

  const multipartCardIds = [...new Set(playableCards
    .filter(card => card.partCount > 1)
    .map(card => card.cardId))];
  const frontFaceIdsByIdentifier = new Map<string, Set<string>>();
  if (multipartCardIds.length > 0) {
    onQuery?.();
    onQuery?.();
    const [parts, partLocalizations] = await Promise.all([
      database.select({ cardId: MagicCardPart.cardId, name: MagicCardPart.name })
        .from(MagicCardPart)
        .where(and(inArray(MagicCardPart.cardId, multipartCardIds), eq(MagicCardPart.partIndex, 0), isNull(MagicCardPart.deletedAt))),
      database.select({ cardId: MagicCardPartLocalization.cardId, name: MagicCardPartLocalization.name })
        .from(MagicCardPartLocalization)
        .where(and(
          inArray(MagicCardPartLocalization.cardId, multipartCardIds),
          eq(MagicCardPartLocalization.partIndex, 0),
          eq(MagicCardPartLocalization.locale, 'en'),
          isNull(MagicCardPartLocalization.deletedAt),
        )),
    ]);

    for (const part of parts) {
      addAlias(frontFaceIdsByIdentifier, part.name, part.cardId);
    }
    for (const localization of partLocalizations) {
      addAlias(frontFaceIdsByIdentifier, localization.name, localization.cardId);
    }
  }

  const cardIds = new Set<string>();
  let unmatchedCount = 0;
  for (const name of names) {
    const identifier = legacyCardIdentifier(name);
    const oracleIdOverride = oracleIdOverridesByName.get(identifier);
    if (oracleIdOverride != null) {
      const overrideMatches = cardIdsByOracleId.get(oracleIdOverride);
      if (overrideMatches?.size === 1) {
        cardIds.add([...overrideMatches][0]!);
      } else {
        unmatchedCount += 1;
      }
      continue;
    }

    const exactMatches = exactIdsByIdentifier.get(identifier);
    const matches = exactMatches == null || exactMatches.size === 0
      ? frontFaceIdsByIdentifier.get(identifier)
      : exactMatches;
    if (matches?.size === 1) {
      cardIds.add([...matches][0]!);
    } else {
      unmatchedCount += 1;
    }
  }

  return { fileName: latest.fileName, cardIds, unmatchedCount };
}
