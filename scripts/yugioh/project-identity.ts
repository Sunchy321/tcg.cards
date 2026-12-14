import { parseArgs } from 'node:util';

import { projectIdentities } from '@tcg-cards/shared/yugioh/identity';
import { readCardSnapshots, readEvidence } from '@tcg-cards/shared/yugioh/snapshots';

/** Prints a deterministic preview to stdout without opening the application database. */
function main() {
  const { values } = parseArgs({
    options: {
      ygopro:     { type: 'string' },
      babelcdb:   { type: 'string' },
      ygocdb:     { type: 'string' },
      ygoprodeck: { type: 'string' },
    },
  });

  if (!values.ygopro || !values.babelcdb || !values.ygocdb || !values.ygoprodeck) {
    throw new Error('Usage: bun scripts/yugioh/project-identity.ts --ygopro <directory> --babelcdb <directory> --ygocdb <json> --ygoprodeck <json>');
  }

  const snapshots = readCardSnapshots(values.ygopro, values.babelcdb);
  const ygocdb = readEvidence('ygocdb', values.ygocdb);
  const ygoprodeck = readEvidence('ygoprodeck', values.ygoprodeck);
  const preview = projectIdentities(snapshots.records, [...ygocdb.records, ...ygoprodeck.records]);

  process.stdout.write(`${JSON.stringify({
    sources: [...snapshots.sources, ygocdb.source, ygoprodeck.source],
    ...preview,
  }, null, 2)}\n`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
