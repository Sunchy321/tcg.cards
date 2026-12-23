import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';

import { createSearchD1PublicationTask } from './d1-task';
import { setSearchServiceSessionOverride } from '../../runtime-config';

const BASE_TABLES = [
  'pokemon_search_cards',
  'pokemon_search_card_values',
  'pokemon_search_card_attacks',
  'pokemon_search_card_modifiers',
  'pokemon_search_costs',
  'pokemon_search_cost_specials',
  'pokemon_search_meta',
];

const LOCALE_TABLES: Record<string, string> = {
  pokemon_search_card_localizations:      'card_id TEXT, locale TEXT, name TEXT, ruby_name TEXT, evolves_from TEXT',
  pokemon_search_card_localization_moves: 'card_id TEXT, locale TEXT, kind TEXT, position INTEGER, name TEXT, text TEXT',
  pokemon_search_card_localization_texts: 'card_id TEXT, locale TEXT, kind TEXT, position INTEGER, label TEXT, text TEXT',
  pokemon_search_card_candidates:         'card_id TEXT, request_locale TEXT, "set" TEXT, number TEXT, lang TEXT',
  pokemon_search_text_rows:               'text_id INTEGER, card_id TEXT, locale TEXT, kind TEXT, position INTEGER, body TEXT',
  pokemon_search_text_fts:                'body TEXT',
};

let directory = '';

/** Creates one minimal package with the required table names and metadata. */
function createPackage(
  path: string,
  role: 'base' | 'locale',
  locale: string | null,
  version = 'v1',
): void {
  const database = new DatabaseSync(path);
  try {
    if (role === 'base') {
      for (const table of BASE_TABLES) {
        database.exec(`CREATE TABLE ${table} (key TEXT, value TEXT)`);
      }
    } else {
      for (const [table, columns] of Object.entries(LOCALE_TABLES)) {
        database.exec(`CREATE TABLE ${table} (${columns})`);
      }
      database.exec('CREATE TABLE pokemon_search_meta (key TEXT, value TEXT)');
    }
    const insert = database.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)');
    insert.run('package_role', role);
    insert.run('ready', '1');
    insert.run('data_version', version);
    insert.run('schema_version', String(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon));
    if (locale != null) {
      insert.run('locale', locale);
    }
  } finally {
    database.close();
  }
}

/** Creates one base plus all 16 locale packages and the export publication input. */
async function createFixture(): Promise<void> {
  createPackage(join(directory, 'pokemon-base.sqlite'), 'base', null);
  for (const locale of pokemonLocale.options) {
    createPackage(join(directory, `pokemon-${locale}.sqlite`), 'locale', locale);
  }
  await writeFile(join(directory, 'search-publication-input.json'), JSON.stringify({
    game:          'pokemon',
    pgFingerprint: 'a'.repeat(64),
  }));
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'pokemon-d1-task-'));
  await createFixture();
  setSearchServiceSessionOverride({ baseUrl: 'https://console-api.tcg.cards/', cookieHeader: 'session=abc' });
});

afterEach(async () => {
  setSearchServiceSessionOverride(null);
  await rm(directory, { recursive: true, force: true });
});

describe('Pokémon D1 publication task', () => {
  test('plans one durable stage and counts generated snapshot batches', async () => {
    const task = createSearchD1PublicationTask('pokemon');
    const stages = await task.stages({ game: 'pokemon', directory });
    expect(stages).toHaveLength(1);
    const [stage] = stages;
    expect(stage?.key).toBe('publish_search_d1');
    expect(stage?.progressMode).toBe('bounded');
    expect(stage?.resumeMode).toBe('durable');
    const preparation = await stage?.prepare?.({ taskRunId: 'run-1', params: { game: 'pokemon', directory } });
    expect(preparation?.total).toBeGreaterThan(4);
  });

  test('rejects a task registered for another game', async () => {
    const task = createSearchD1PublicationTask('magic');
    await expect(task.stages({ game: 'pokemon', directory })).rejects.toThrow('所选游戏与当前任务不一致');
  });

  test('rejects package metadata that does not match its role or locale', async () => {
    await rm(join(directory, 'pokemon-en.sqlite'));
    createPackage(join(directory, 'pokemon-en.sqlite'), 'locale', 'ja');
    const task = createSearchD1PublicationTask('pokemon');
    await expect(task.stages({ game: 'pokemon', directory })).rejects.toThrow(
      '搜索数据文件未通过检查',
    );
  });
});
