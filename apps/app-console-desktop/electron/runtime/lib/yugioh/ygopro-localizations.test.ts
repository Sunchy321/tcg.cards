import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { readYgoproLocalizations } from './ygopro-localizations';

test('reads zh-CN independently, preserving leading zeros and splitting pendulum effects', () => {
  const root = mkdtempSync(join(tmpdir(), 'ygopro-localizations-'));
  try {
    expect(readYgoproLocalizations(root).rows.size).toBe(0);
    const directory = join(root, 'ygopro-database', 'locales', 'zh-CN');
    mkdirSync(directory, { recursive: true });
    const db = new DatabaseSync(join(directory, 'cards.cdb'));
    db.exec('CREATE TABLE texts (id INTEGER PRIMARY KEY, name TEXT, desc TEXT)');
    const insert = db.prepare('INSERT INTO texts VALUES (?, ?, ?)');
    insert.run(5405694, '混沌战士', '「混沌的仪式」降临。');
    insert.run(41546, 'DD 魔导贤者 托马斯', '←6 【灵摆】 6→\r\n灵摆文本\r\n【怪兽效果】\r\n怪兽文本');
    insert.run(123, '通常怪兽', '（注：暂时无法正常使用）\n\n←1 【灵摆】 1→\n灵摆文本\n【怪兽描述】\n描述');
    insert.run(456, '闪光之骑士', '←7 【灵摆】 7→\n【怪兽描述】\n描述');
    db.close();

    const { rows, sha256 } = readYgoproLocalizations(root);
    expect(sha256).toHaveLength(64);
    expect(rows.get('05405694')).toEqual({
      cardId:              '05405694', locale:              'zhs', source:              'ygopro', name:                '混沌战士',
      description:         '「混沌的仪式」降临。', pendulumDescription: null,
    });
    expect(rows.get('00041546')).toMatchObject({ pendulumDescription: '灵摆文本', description: '怪兽文本' });
    expect(rows.get('00000456')).toMatchObject({ pendulumDescription: null, description: '描述' });
    expect(rows.get('00000123')).toMatchObject({ pendulumDescription: '灵摆文本', description: '描述' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
