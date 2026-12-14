import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { CardLocalization } from '@tcg-cards/db/schema/local/yugioh';

/** Separates pendulum text from monster text without exposing simulator availability notices. */
function splitText(raw: string) {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^（注：暂时无法正常使用）\s*/, '').trim();
  const parts = /^←\d+ 【灵摆】 \d+→\n(?:([\s\S]*?)\n)?【怪兽(?:效果|描述)】\n([\s\S]*)$/.exec(text);

  return {
    description:         (parts ? parts[2].trim() : text) || null,
    pendulumDescription: parts?.[1]?.trim() || null,
  };
}

/** Reads only the zh-CN translations. Card identity stays with the existing projection. */
export function readYgoproLocalizations(directory: string) {
  const path = join(directory, 'ygopro-database', 'locales', 'zh-CN', 'cards.cdb');
  const rows = new Map<string, typeof CardLocalization.$inferInsert>();
  if (!existsSync(path)) {
    return { rows, sha256: null };
  }

  const bytes = readFileSync(path);
  using db = new DatabaseSync(path, { readOnly: true });
  for (const { id, name, description } of db.prepare('SELECT id, name, desc AS description FROM texts').all()) {
    if (typeof name !== 'string' || !name.trim()) {
      continue;
    }

    const cardId = String(id).padStart(8, '0');
    rows.set(cardId, {
      cardId,
      locale: 'zhs',
      source: 'ygopro',
      name:   name.trim(),
      ...splitText(typeof description === 'string' ? description : ''),
    });
  }

  if (!readFileSync(path).equals(bytes)) {
    throw new Error('YGOPRO 中文卡库在读取期间发生变化，请重试。');
  }

  return { rows, sha256: createHash('sha256').update(bytes).digest('hex') };
}
