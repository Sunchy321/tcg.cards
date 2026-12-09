import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { createDb } from '@tcg-cards/db';

import { importHearthstoneTimeline } from '../electron/runtime/lib/hearthstone/timeline-import';

const dataRoot = join(import.meta.dirname, '..', '..', '..', '..', 'data', 'hearthstone');
const { values } = parseArgs({
  options: {
    'dry-run':  { type: 'boolean' },
    'hsdata':   { type: 'string', default: join(dataRoot, 'hsdata') },
    'unpack':   { type: 'string', default: join(dataRoot, 'unpack') },
    'metadata': { type: 'string' },
  },
});

const connection = process.env.DATABASE_URL;
if (!values['dry-run'] && !connection) {
  throw new Error('DATABASE_URL must point to the local reference database.');
}

const metadata = values.metadata ? JSON.parse(await readFile(values.metadata, 'utf8')) : undefined;
const db = !values['dry-run'] && connection ? createDb(connection) : undefined;
try {
  const result = await importHearthstoneTimeline({ hsdata: values.hsdata, unpack: values.unpack, metadata }, db);
  console.log(`${result.series} series, ${result.years} years, ${result.languages} languages (client build ${result.build})`);
} finally {
  await db?.$client.end({ timeout: 1 });
}
