import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';

import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { CommonServerCommand } from '#search/server/command';
import { resolveQueryRequest } from '#search/server/logical';
import { nodeSqliteD1Binding } from '#search/server/node-sqlite-d1';

import { setPokemonSearchDataset } from '../server/search/accelerated-adapter';
import type { SearchOption } from '../server/search/action';
import * as commands from '../server/search/command-list';
import { PokemonLocalEssentialSearchAdapter } from '../server/search/local/adapter';
import { assertPokemonLocalPackages, createPokemonLocalSearchViews } from '../server/search/local/views';

/** Runs one exact local Pokémon DSL query over a base package and one locale delta. */
async function main(): Promise<void> {
  const [basePath, localePath, requestedLocale, ...dslParts] = process.argv.slice(2);
  const dsl = dslParts.join(' ');
  if (basePath == null || localePath == null || requestedLocale == null || dsl === '') {
    throw new Error('Usage: search:local <base.sqlite> <locale.sqlite> <locale> <DSL>');
  }
  if (!pokemonLocale.options.includes(requestedLocale as (typeof pokemonLocale.options)[number])) {
    throw new Error(`Unsupported Pokémon locale: ${requestedLocale}`);
  }

  const database = new DatabaseSync(':memory:');
  try {
    database.prepare('ATTACH DATABASE ? AS search_locale').run(readOnlyUri(localePath));
    database.prepare('ATTACH DATABASE ? AS search_base').run(readOnlyUri(basePath));
    const dataVersion = assertPokemonLocalPackages(database, requestedLocale);
    createPokemonLocalSearchViews(database);
    database.exec('PRAGMA query_only = ON');

    setPokemonSearchDataset({ dataVersion, pgFingerprint: null, releaseHash: null, ready: true });
    const options: SearchOption = {
      dsl,
      lang:     requestedLocale as SearchOption['lang'],
      orderBy:  'name+',
      page:     1,
      pageSize: 20,
      d1:       nodeSqliteD1Binding(database),
    };
    const request = resolveQueryRequest(
      simplify(new Parser(dsl).parse()),
      Object.values(commands) as CommonServerCommand[],
      {
        sort:     [{ kind: 'request', field: 'order', value: options.orderBy ?? 'name+' }],
        lang:     options.lang,
        page:     options.page,
        pageSize: options.pageSize,
        total:    true,
        group:    null,
        ambit:    null,
      },
    );
    const adapter = new PokemonLocalEssentialSearchAdapter(
      requestedLocale as SearchOption['lang'],
      async () => {
        throw new Error('Local search never falls back to PostgreSQL.');
      },
    );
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
    setPokemonSearchDataset(null);
    database.close();
  }
}

/** Converts a package path into a read-only SQLite URI. */
function readOnlyUri(path: string): string {
  return `${pathToFileURL(resolve(path)).href}?mode=ro`;
}

await main();
