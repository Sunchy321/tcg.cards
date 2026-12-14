import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { CdbRecord, CidEvidence } from './identity';

/** Card facts stored directly in one SQLite data and text record. */
export interface CdbFacts {
  ot:          number;
  setcode:     bigint;
  type:        number;
  attack:      number;
  defense:     number;
  level:       number;
  race:        number;
  attribute:   number;
  name:        string | null;
  description: string | null;
}

/** Rejects source integers that cannot fit the card fact's JS number representation. */
function readNumber(value: unknown) {
  if (typeof value !== 'bigint' || !Number.isSafeInteger(Number(value))) {
    throw new Error('Card database contains an invalid integer');
  }
  return Number(value);
}

/** Keeps the complete signed SQLite bitfield without losing JS number precision. */
function readSetcode(value: unknown) {
  if (typeof value !== 'bigint') {
    throw new Error('Card database contains an invalid set code');
  }
  return value;
}

/** Identifies the exact input used by a preview. */
interface Snapshot {
  source:  string;
  dataset: string;
  records: number;
  sha256:  string;
}

/** Formats a card number while preserving leading zeroes on card passwords. */
function cardCode(value: number) {
  return String(value).padStart(8, '0');
}

/** Adds the fingerprint and input row count to a preview's source inventory. */
function snapshot(source: string, path: string, records: number, bytes = readFileSync(path)): Snapshot {
  return {
    source,
    dataset: basename(path),
    records,
    sha256:  createHash('sha256').update(bytes).digest('hex'),
  };
}

/** Reads the requested SQLite files and keeps each record tied to its own source. */
function readDatabases(source: CdbRecord['source'], dir: string, datasets: string[]) {
  const records: CdbRecord[] = [];
  const facts = new Map<CdbRecord, CdbFacts>();
  const sources = datasets.map(dataset => {
    const path = join(dir, dataset);
    const bytes = readFileSync(path);
    using db = new DatabaseSync(path, { readOnly: true });
    const statement = db.prepare(`
      SELECT datas.*, texts.name, texts.desc AS description
      FROM datas LEFT JOIN texts USING (id)
      ORDER BY datas.id
    `);
    statement.setReadBigInts(true);
    const rows = statement.all();

    if (rows.length === 0) {
      throw new Error(`Empty ${source} snapshot: ${dataset}`);
    }

    for (const row of rows) {
      const id = readNumber(row.id);
      const alias = readNumber(row.alias);
      const ot = readNumber(row.ot);

      if (id <= 0 || alias < 0 || ot < 0) {
        throw new Error(`Invalid identity row in ${dataset}: ${id}`);
      }

      const record: CdbRecord = {
        source,
        dataset,
        sourceRecordId: String(id),
        code:           cardCode(id),
        alias:          alias === 0 ? null : cardCode(alias),
        prerelease:     (ot & 0x100) !== 0,
      };
      records.push(record);
      facts.set(record, {
        ot,
        setcode:     readSetcode(row.setcode),
        type:        readNumber(row.type),
        attack:      readNumber(row.atk),
        defense:     readNumber(row.def),
        level:       readNumber(row.level),
        race:        readNumber(row.race),
        attribute:   readNumber(row.attribute),
        name:        typeof row.name === 'string' ? row.name : null,
        description: typeof row.description === 'string' ? row.description : null,
      });
    }

    if (!readFileSync(path).equals(bytes)) {
      throw new Error(`${source} snapshot changed while being read: ${dataset}`);
    }

    return snapshot(source, path, rows.length, bytes);
  });

  return { records, sources, facts };
}

/** Uses YGOPRO for ordinary cards and BabelCDB for Skills and matching English fallback text. */
export function readCardSnapshots(ygoproDir: string, babelDir: string) {
  const ordinary = readDatabases('ygopro', join(ygoproDir, 'locales', 'en-US'), ['cards.cdb']);
  const skills = readDatabases('babelcdb', babelDir, ['cards-skills.cdb']);
  const files = readdirSync(babelDir).filter(name => /^(cards|release-.+)\.cdb$/.test(name)).sort();
  const fallback = readDatabases('babelcdb', babelDir, files);
  const english = new Map<string, CdbFacts>();

  for (const [record, facts] of [...fallback.facts, ...skills.facts]) {
    // Only the original BETB translation needs the reviewed Tiamite correction.
    const code = record.dataset === 'release-betb.cdb' && record.code === '89913287' ? '89813287' : record.code;
    if (!record.prerelease && record.alias === null && facts.name && !english.has(code)) {
      english.set(code, facts);
    }
  }

  return {
    records: [...ordinary.records, ...skills.records],
    facts:   new Map([...ordinary.facts, ...skills.facts]),
    sources: [...ordinary.sources, ...skills.sources, ...fallback.sources],
    english,
  };
}

/** Validates the shape of a JSON source record before reading its identity fields. */
function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Expected a JSON object');
  }

  return value as Record<string, unknown>;
}

/** Accepts numeric identifiers from either strings or numbers. */
function positiveInteger(value: unknown) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number > 0 ? number : null;
}

/** Reads observed card-code/CID pairs while preserving the source record keys. */
export function readEvidence(source: CidEvidence['source'], path: string) {
  const bytes = readFileSync(path);
  const text = bytes.toString('utf8');
  const data = object(JSON.parse(text));
  const dataset = basename(path);
  const records: CidEvidence[] = [];
  const rows = source === 'ygocdb' ? Object.entries(data) : Object.entries(data.data instanceof Array ? data.data : {});

  if (rows.length === 0) {
    throw new Error(`Empty or invalid ${source} snapshot: ${path}`);
  }

  for (const [key, value] of rows) {
    const row = object(value);
    const code = positiveInteger(row.id);
    const cids = source === 'ygocdb'
      ? [row.cid]
      : (Array.isArray(row.misc_info) ? row.misc_info : []).map(info => object(info).konami_id);

    if (code === null) {
      continue;
    }

    for (const cid of new Set(cids.map(positiveInteger))) {
      if (cid !== null) {
        records.push({ source, dataset, sourceRecordId: source === 'ygocdb' ? key : String(code), code: cardCode(code), cid });
      }
    }
  }

  return { records, source: snapshot(source, path, rows.length, bytes), text };
}
