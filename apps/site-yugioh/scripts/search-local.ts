import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '#model/search/publication';
import { yugiohLocale } from '#model/user-config';

import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { CommonServerCommand } from '#search/server/command';
import { resolveQueryRequest } from '#search/server/logical';
import { nodeSqliteD1Binding } from '#search/server/node-sqlite-d1';

import type { SearchOption } from '../server/search/action';
import { setYugiohSearchDataset } from '../server/search/accelerated-adapter';
import * as commands from '../server/search/command-list';
import { YugiohLocalEssentialSearchAdapter } from '../server/search/local/adapter';

/** Runs one exact local Yu-Gi-Oh! DSL query over a base package and one locale delta. */
async function main(): Promise<void> {
  const [basePath, localePath, requestedLocale, ...dslParts] = process.argv.slice(2);
  const dsl = dslParts.join(' ');
  if (basePath == null || localePath == null || requestedLocale == null || dsl === '') {
    throw new Error('Usage: search:local <base.sqlite> <locale.sqlite> <locale> <DSL>');
  }
  if (!yugiohLocale.options.includes(requestedLocale as (typeof yugiohLocale.options)[number])) {
    throw new Error(`Unsupported Yu-Gi-Oh! locale: ${requestedLocale}`);
  }

  const database = new DatabaseSync(':memory:');
  try {
    database.prepare('ATTACH DATABASE ? AS search_locale').run(readOnlyUri(localePath));
    database.prepare('ATTACH DATABASE ? AS search_base').run(readOnlyUri(basePath));
    const dataVersion = assertPackages(database, requestedLocale);
    createSearchViews(database);
    database.exec('PRAGMA query_only = ON');

    setYugiohSearchDataset({ dataVersion, pgFingerprint: null, releaseHash: null, ready: true });
    const options: SearchOption = {
      dsl,
      lang:        requestedLocale as SearchOption['lang'],
      page:        1,
      pageSize:    20,
      d1:          nodeSqliteD1Binding(database),
      sourceOrder: {},
    };
    const request = resolveQueryRequest(
      simplify(new Parser(dsl).parse()),
      Object.values(commands) as CommonServerCommand[],
      {
        sort:     [{ kind: 'request', field: 'order', value: 'id+' }],
        lang:     options.lang,
        page:     options.page,
        pageSize: options.pageSize,
        total:    true,
        group:    null,
        ambit:    null,
      },
    );
    const adapter = new YugiohLocalEssentialSearchAdapter(requestedLocale as SearchOption['lang'], async () => {
      throw new Error('Local search never falls back to PostgreSQL.');
    });
    const plan = adapter.plan(request);
    if (plan.type !== 'exact') {
      console.log(JSON.stringify({
        status: 'unsupported',
        reason: plan.type === 'candidate' ? plan.uncovered : plan.reason,
      }));
      process.exitCode = 2;
      return;
    }

    const result = await adapter.execute(request, options);
    console.log(JSON.stringify({
      status:         'exact',
      dataVersion,
      locale:         requestedLocale,
      memoryRssBytes: process.memoryUsage().rss,
      result,
    }));
  } finally {
    setYugiohSearchDataset(null);
    database.close();
  }
}

/** Converts a package path into a read-only SQLite URI. */
function readOnlyUri(path: string): string {
  return `${pathToFileURL(resolve(path)).href}?mode=ro`;
}

/** Reads one required package metadata value. */
function readMeta(database: DatabaseSync, schema: 'search_base' | 'search_locale', key: string): string {
  const row = database.prepare(`SELECT value FROM ${schema}.yugioh_search_meta WHERE key = ?`).get(key);
  if (typeof row?.value !== 'string') {
    throw new Error(`Missing Yu-Gi-Oh! package metadata: ${schema}.${key}`);
  }
  return row.value;
}

/** Verifies the base and locale packages belong to one matching release and language. */
function assertPackages(database: DatabaseSync, requestedLocale: string): string {
  const baseVersion = readMeta(database, 'search_base', 'data_version');
  const localeVersion = readMeta(database, 'search_locale', 'data_version');
  if (baseVersion !== localeVersion
    || readMeta(database, 'search_base', 'package_role') !== 'base'
    || readMeta(database, 'search_locale', 'package_role') !== 'locale'
    || readMeta(database, 'search_locale', 'locale') !== requestedLocale
    || readMeta(database, 'search_base', 'schema_version') !== String(LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh)
    || readMeta(database, 'search_locale', 'schema_version') !== String(LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh)
    || readMeta(database, 'search_base', 'ready') !== '1'
    || readMeta(database, 'search_locale', 'ready') !== '1') {
    throw new Error('Yu-Gi-Oh! local search packages have mismatched versions, roles, or locale.');
  }
  return baseVersion;
}

/** Creates combined temp views over the attached base and locale packages. */
function createSearchViews(database: DatabaseSync): void {
  database.exec(`
    CREATE TEMP VIEW yugioh_search_cards AS SELECT * FROM search_base.yugioh_search_cards;
    CREATE TEMP VIEW yugioh_search_card_values AS SELECT * FROM search_base.yugioh_search_card_values;
    CREATE TEMP VIEW yugioh_search_card_legalities AS SELECT * FROM search_base.yugioh_search_card_legalities;
    CREATE TEMP VIEW yugioh_search_card_localizations AS SELECT * FROM search_locale.yugioh_search_card_localizations;
    CREATE TEMP VIEW yugioh_search_text_rows AS SELECT * FROM search_locale.yugioh_search_text_rows;
    CREATE TEMP VIEW yugioh_search_meta AS
      SELECT key, value FROM search_base.yugioh_search_meta
      UNION ALL
      SELECT key, value FROM search_locale.yugioh_search_meta
      WHERE key NOT IN ('data_version', 'schema_version', 'ready', 'package_role');
  `);
}

await main();
