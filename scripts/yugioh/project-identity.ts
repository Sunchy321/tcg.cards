import { parseArgs } from 'node:util';

import { projectIdentities } from '@tcg-cards/shared/yugioh/identity';
import { readBabel, readEvidence } from '@tcg-cards/shared/yugioh/snapshots';

/** Prints a deterministic preview to stdout without opening the application database. */
function main() {
  const { values } = parseArgs({
    options: {
      babelcdb:   { type: 'string' },
      ygocdb:     { type: 'string' },
      ygoprodeck: { type: 'string' },
    },
  });

  if (!values.babelcdb || !values.ygocdb || !values.ygoprodeck) {
    throw new Error('Usage: bun scripts/yugioh/project-identity.ts --babelcdb <directory> --ygocdb <json> --ygoprodeck <json>');
  }

  const babel = readBabel(values.babelcdb);
  const ygocdb = readEvidence('ygocdb', values.ygocdb);
  const ygoprodeck = readEvidence('ygoprodeck', values.ygoprodeck);
  const preview = projectIdentities(babel.records, [...ygocdb.records, ...ygoprodeck.records]);

  process.stdout.write(`${JSON.stringify({
    sources: [...babel.sources, ygocdb.source, ygoprodeck.source],
    ...preview,
  }, null, 2)}\n`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
