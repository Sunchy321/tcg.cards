import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { projectIdentities } from '@tcg-cards/shared/yugioh/identity';

/** Creates the identity columns of a card snapshot. */
function writeDatabase(path: string, rows: [number, number][]) {
  using database = new Database(path, { create: true });
  database.exec(`
    CREATE TABLE datas (id INTEGER PRIMARY KEY, alias INTEGER NOT NULL, ot INTEGER NOT NULL,
      setcode INTEGER DEFAULT 0, type INTEGER DEFAULT 0, atk INTEGER DEFAULT 0, def INTEGER DEFAULT 0,
      level INTEGER DEFAULT 0, race INTEGER DEFAULT 0, attribute INTEGER DEFAULT 0);
    CREATE TABLE texts (id INTEGER PRIMARY KEY, name TEXT, desc TEXT);
  `);
  const insert = database.prepare('INSERT INTO datas (id, alias, ot) VALUES (?, ?, 1)');

  for (const row of rows) {
    insert.run(...row);
  }
}

test('previews traceable identities from read-only source snapshots', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yugioh-identity-'));

  try {
    const ygopro = join(dir, 'ygopro-database');
    mkdirSync(join(ygopro, 'locales', 'en-US'), { recursive: true });
    writeDatabase(join(dir, 'cards.cdb'), [[77777777, 0]]);
    writeDatabase(join(ygopro, 'locales', 'en-US', 'cards.cdb'), [
      [46986414, 0], [36996508, 46986414], [36996509, 46986414],
      [10000001, 0], [10000002, 0], [10000003, 0], [10000004, 89813287],
      [89813287, 0], [123, 0],
      [74733322, 0], [48739627, 0],
    ]);
    writeDatabase(join(dir, 'release-betb.cdb'), [[89913287, 0]]);
    writeDatabase(join(dir, 'cards-skills.cdb'), [[300101001, 0]]);
    writeDatabase(join(dir, 'prerelease-example.cdb'), [[98765432, 0]]);

    const ygocdb = join(dir, 'ygocdb.json');
    const ygoprodeck = join(dir, 'ygoprodeck.json');
    writeFileSync(ygocdb, JSON.stringify({
      darkMagician:          { id: 46986414, cid: 4041 },
      alternate:             { id: 36996508, cid: 4041 },
      tiamite:               { id: 89813287, cid: 23363 },
      ambiguousTiamiteAlias: { id: 10000004, cid: 23363 },
      conflicting:           { id: 10000001, cid: 5000 },
      duplicate:             { id: 10000002, cid: 5002 },
      acropolis:             { id: 74733322, cid: 21465 },
      theorealize:           { id: 48739627, cid: 21466 },
    }));
    writeFileSync(ygoprodeck, JSON.stringify({ data: [
      { id: 10000001, misc_info: [{ konami_id: 5001 }] },
      { id: 10000003, misc_info: [{ konami_id: 5002 }] },
      { id: 48739627, misc_info: [{ konami_id: 21465 }] },
      { id: 74733322, misc_info: [{ konami_id: 21466 }] },
    ] }));

    const args = [
      process.execPath, join(import.meta.dir, 'project-identity.ts'),
      '--ygopro', ygopro, '--babelcdb', dir, '--ygocdb', ygocdb, '--ygoprodeck', ygoprodeck,
    ];
    const result = Bun.spawnSync(args);
    expect(result.stderr.toString()).toBe('');
    expect(result.exitCode).toBe(0);
    expect(Bun.spawnSync(args).stdout.toString()).toBe(result.stdout.toString());

    const preview = JSON.parse(result.stdout.toString());
    expect(preview.cards).toEqual([
      expect.objectContaining({
        cardId:  '00000123', cid:     null,
        records: [expect.objectContaining({ sourceRecordId: '123' })],
      }),
      expect.objectContaining({
        cardId:  '300101001', cid:     null,
        records: [expect.objectContaining({ source: 'babelcdb', dataset: 'cards-skills.cdb' })],
      }),
      expect.objectContaining({
        cardId:  '46986414', cid:     4041,
        aliases: [expect.objectContaining({ sourceRecordId: '36996508' })],
      }),
      expect.objectContaining({
        cardId:   '48739627', cid:      21466,
        evidence: expect.arrayContaining([expect.objectContaining({ source: 'ygoprodeck', code: '74733322' })]),
      }),
      expect.objectContaining({
        cardId:   '74733322', cid:      21465,
        evidence: expect.arrayContaining([expect.objectContaining({ source: 'ygoprodeck', code: '48739627' })]),
      }),
      expect.objectContaining({
        cardId:  '89813287', cid:     23363,
        aliases: [expect.objectContaining({ sourceRecordId: '10000004' })],
        records: [expect.objectContaining({ source: 'ygopro', sourceRecordId: '89813287', dataset: 'cards.cdb' })],
      }),
    ]);
    expect(preview.conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'alias-cid-unverified', codes: ['36996509', '46986414'] }),
      expect.objectContaining({ reason: 'code-multiple-cids', codes: ['10000001'], cids: [5000, 5001] }),
      expect.objectContaining({ reason: 'cid-multiple-main-codes', codes: ['10000002', '10000003'], cids: [5002] }),
    ]));
    expect(preview.sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ dataset: 'cards.cdb', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }),
    ]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('separates reviewed namesakes and keeps unreviewed aliases in the preview', () => {
  const entries: [string, string | null, number][] = [
    ['73819701', '68468459', 22127], ['68468459', null, 15245],
    ['05405695', '05405694', 19092], ['05405694', null, 4370],
    ['05405696', '05405694', 99999], ['03294539', '80321197', 99998], ['80321197', null, 9801],
  ];
  const result = projectIdentities(
    entries.map(([code, alias]) => ({
      source: 'ygopro', dataset: 'cards.cdb', sourceRecordId: String(Number(code)), code, alias, prerelease: false,
    })),
    entries.map(([code, , cid]) => ({
      source: 'ygocdb', dataset: 'ygocdb.json', sourceRecordId: String(cid), code, cid,
    })),
  );

  expect(result.cards.map(card => [card.cardId, card.cid])).toEqual([
    ['05405694', 4370], ['05405695', 19092], ['68468459', 15245], ['73819701', 22127], ['80321197', 9801],
  ]);
  expect(result.conflicts.map(row => row.codes[0])).toEqual(['03294539', '05405696']);
});
