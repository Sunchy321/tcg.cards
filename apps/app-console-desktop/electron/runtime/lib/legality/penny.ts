import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { and, eq, isNull } from 'drizzle-orm';
import { deburr } from 'lodash-es';

import { Card as MagicCard, CardLocalization as MagicCardLocalization } from '@tcg-cards/db/schema/local/magic';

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
    database.select({ cardId: MagicCard.cardId, name: MagicCard.name })
      .from(MagicCard)
      .where(isNull(MagicCard.deletedAt)),
    database.select({ cardId: MagicCardLocalization.cardId, name: MagicCardLocalization.name })
      .from(MagicCardLocalization)
      .where(and(eq(MagicCardLocalization.locale, 'en'), isNull(MagicCardLocalization.deletedAt))),
  ]);
  const idsByIdentifier = new Map<string, Set<string>>();
  const addAlias = (name: string, cardId: string) => {
    const identifier = legacyCardIdentifier(name);
    if (!identifier) {
      return;
    }
    const ids = idsByIdentifier.get(identifier) ?? new Set<string>();
    ids.add(cardId);
    idsByIdentifier.set(identifier, ids);
  };

  for (const card of cards) {
    addAlias(card.cardId, card.cardId);
    addAlias(card.name, card.cardId);
  }
  for (const localization of localizations) {
    addAlias(localization.name, localization.cardId);
  }

  const cardIds = new Set<string>();
  let unmatchedCount = 0;
  for (const name of names) {
    const matches = idsByIdentifier.get(legacyCardIdentifier(name));
    if (matches?.size === 1) {
      cardIds.add([...matches][0]!);
    } else {
      unmatchedCount += 1;
    }
  }

  return { fileName: latest.fileName, cardIds, unmatchedCount };
}
