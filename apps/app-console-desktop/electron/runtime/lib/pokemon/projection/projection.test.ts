import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createDb } from '@tcg-cards/db';
import { eq } from 'drizzle-orm';
import {
  Card,
  CardIdentityAllocation,
  CardLocalization,
  CardProjectionRun,
  CardSourceMapping,
  CardCorpusCard,
  CardCorpusPlay,
  CardCorpusPlayMember,
  CardCorpusText,
} from '@tcg-cards/db/schema/local/pokemon';
import type { PokemonProjectionResult } from '@tcg-cards/model/pokemon/projection';

import { getTask } from '../../../../task/registry';
import type { TaskStageContext } from '../../../../task/registry';
import '../../../../task/pokemon.task';
import { closeLocalDb } from '../../hearthstone/hsdata-local-db';
import { setLocalDatabaseUrlOverride } from '../../../runtime-config';
import { pokemonProjectionTaskType } from './constants';
import { buildPokemonHashInput, encodePokemonHashInput, shortHash, slugifyPokemonName } from './identity';
import { listPokemonProjectionHistory } from './run';

const testDatabase = process.env.PTCG_PROJECTION_TEST_DATABASE_URL ?? process.env.PTCG_CARDCORPUS_TEST_DATABASE_URL;
const database = testDatabase ? createDb(testDatabase) : null;
const hash = 'a'.repeat(64);

/** Minimal source card fixture stored in cardcorpus_cards. */
function sourceCard(overrides: {
  setId?:       string;
  cardId?:      string;
  language?:    string;
  name?:        string;
  englishName?: string | null;
  cardType?:    string | null;
  date?:        string;
} = {}) {
  const setId = overrides.setId ?? 'english/base-set';
  const cardId = overrides.cardId ?? '007';
  const language = overrides.language ?? 'en';
  const name = overrides.name ?? 'Squirtle';
  const englishName = overrides.englishName === undefined ? 'Squirtle' : overrides.englishName;
  const cardType = overrides.cardType === undefined ? 'pokemon' : overrides.cardType;
  const date = overrides.date ?? '1999-01-09';
  return {
    setId,
    cardId,
    language,
    name,
    englishName,
    cardType,
    number:     cardId,
    playId:     null,
    paintingId: null,
    data:       {
      $kind:          'card',
      set:            setId,
      id:             cardId,
      name,
      ...(englishName === null ? {} : { englishName }),
      ...(cardType === null ? {} : { cardType }),
      language,
      released:       { date, sort: `${date}.00 ${setId} ${cardId}` },
      defaultVariant: 'plain',
      variants:       [{ id: 'plain', name: 'Plain', role: 'standard' }],
    },
    hash,
  };
}

/** Minimal source printed-text fixture stored in cardcorpus_texts. */
function sourceText(overrides: {
  setId?:         string;
  cardId?:        string;
  name?:          string;
  kind?:          string;
  hp?:            number | null;
  stage?:         string | null;
  textOverrides?: Record<string, unknown>;
} = {}) {
  const setId = overrides.setId ?? 'english/base-set';
  const cardId = overrides.cardId ?? '007';
  const name = overrides.name ?? 'Squirtle';
  const kind = overrides.kind ?? 'pokemon';
  return {
    setId,
    cardId,
    checked: 'agreed',
    data:    {
      $kind:  'card',
      set:    setId,
      id:     cardId,
      name,
      number: { printed: `${cardId}/102`, short: cardId },
      text:   {
        name,
        kind,
        subtype:     null,
        stage:       overrides.stage === undefined ? 'Basic Pokémon' : overrides.stage,
        evolvesFrom: null,
        hp:          overrides.hp === undefined ? 60 : overrides.hp,
        types:       kind === 'pokemon' ? ['Water'] : [],
        markers:     [],
        abilities:   [],
        attacks:     kind === 'pokemon'
          ? [{ label: null, cost: ['Water'], name: 'Water Gun', damage: '10', text: 'Attack text.' }]
          : [],
        effect:     [],
        rules:      [],
        weakness:   kind === 'pokemon' ? [{ type: 'Lightning', value: '×2' }] : [],
        resistance: [],
        retreat:    kind === 'pokemon' ? 1 : null,
        flavor:     null,
        ...overrides.textOverrides,
      },
    },
    hash,
  };
}

/** Minimal play group fixture stored in cardcorpus_plays. */
function sourcePlay(playId: string, name: string) {
  return {
    playId,
    name,
    data: { id: playId, name, cardCount: 0, cards: [] },
    hash,
  };
}

/** Inserts source cards, texts, and plays/members for one test. */
async function seedSource(options: {
  cards:  ReturnType<typeof sourceCard>[];
  texts?: ReturnType<typeof sourceText>[];
  plays?: Array<{ play: ReturnType<typeof sourcePlay>, members: Array<{ setId: string, cardId: string }> }>;
}): Promise<void> {
  if (options.cards.length > 0) await database!.insert(CardCorpusCard).values(options.cards);
  if (options.texts && options.texts.length > 0) await database!.insert(CardCorpusText).values(options.texts);
  if (options.plays && options.plays.length > 0) {
    await database!.insert(CardCorpusPlay).values(options.plays.map(entry => entry.play));
    const members = options.plays.flatMap(entry => entry.members.map((member, position) => ({
      playId: entry.play.playId,
      setId:  member.setId,
      cardId: member.cardId,
      position,
      basis:  'identical',
    })));
    if (members.length > 0) await database!.insert(CardCorpusPlayMember).values(members);
  }
}

/** Runs the registered desktop projection task stage with test controls. */
async function runProjectionTask(params: { dryRun: boolean }) {
  const definition = (await getTask(pokemonProjectionTaskType).load!()).default;
  const stages = await definition.stages(params);
  const stage = stages[0]!;
  const taskRunId = crypto.randomUUID();
  const prepared = await stage.prepare?.({ taskRunId, params });
  if (prepared) stage.total = prepared.total;
  const progress: Array<{ done: number, total: number }> = [];
  let savedResult: Record<string, unknown> | null = null;
  let failure: unknown = null;
  const context: TaskStageContext = {
    taskRunId,
    params,
    signal: new AbortController().signal,
    async progress(update) {
      if (typeof update !== 'number') {
        progress.push({ done: update.done ?? 0, total: update.total ?? 0 });
      }
    },
    async checkpoint() {},
    async saveResult(result) {
      savedResult = result;
    },
  };
  try {
    await stage.run(context);
  } catch (error) {
    failure = error;
  }
  return {
    taskRunId,
    result: savedResult as PokemonProjectionResult | null,
    progress,
    error:  failure instanceof Error ? failure : null,
  };
}

const cleanTables = sqlTruncate([
  'pokemon.card_localizations',
  'pokemon.cards',
  'pokemon_data.card_source_mappings',
  'pokemon_data.card_identity_allocations',
  'pokemon_data.card_projection_runs',
  'pokemon_data.cardcorpus_cards',
  'pokemon_data.cardcorpus_texts',
  'pokemon_data.cardcorpus_plays',
  'pokemon_data.cardcorpus_play_members',
]);

/** Creates a simple truncate statement for test isolation. */
function sqlTruncate(tables: string[]): string {
  return `TRUNCATE ${tables.join(', ')} CASCADE`;
}

beforeEach(async () => {
  if (!database) return;
  await database!.$client.unsafe(cleanTables);
  setLocalDatabaseUrlOverride(testDatabase!);
});

afterEach(async () => {
  setLocalDatabaseUrlOverride(null);
});

afterAll(async () => {
  await closeLocalDb();
  setLocalDatabaseUrlOverride(null);
  await database?.$client.end({ timeout: 1 }).catch(() => {});
});

describe('Pokémon projection task', () => {
  test.skipIf(!testDatabase)('previews without side effects and records preview history', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });

    const run = await runProjectionTask({ dryRun: true });
    expect(run.error).toBeNull();
    expect(run.progress).toEqual([
      { done: 1, total: 3 },
      { done: 2, total: 3 },
      { done: 3, total: 3 },
    ]);
    expect(run.result).toMatchObject({
      dryRun:        true,
      sourceCards:   1,
      cards:         { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      localizations: { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      identities:    { total: 1, allocated: 1, retained: 0 },
      warnings:      [],
    });

    expect(await database!.select().from(Card)).toHaveLength(0);
    expect(await database!.select().from(CardLocalization)).toHaveLength(0);
    expect(await database!.select().from(CardSourceMapping)).toHaveLength(0);
    expect(await database!.select().from(CardIdentityAllocation)).toHaveLength(0);

    const history = await listPokemonProjectionHistory(database!);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      taskRunId: run.taskRunId,
      dryRun:    true,
      status:    'completed',
      error:     null,
      result:    run.result,
    });
  });

  test.skipIf(!testDatabase)('executes atomically, projects cards and per-language localizations, and skips unchanged rows on rerun', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', language: 'en', name: 'Squirtle', englishName: 'Squirtle', date: '1999-02-01' }),
        sourceCard({ cardId: '006', language: 'ja', name: 'ゼニガメ', englishName: 'Squirtle', date: '1999-01' }),
      ],
      texts: [
        sourceText({
          cardId:        '007',
          name:          'Squirtle',
          textOverrides: {
            attacks:   [{ label: null, cost: ['Water'], name: 'Water Gun', damage: '10', text: 'English attack.' }],
            abilities: [{ label: 'Ability', name: 'Torrent', text: 'Ability text.' }],
          },
        }),
        sourceText({
          cardId:        '006',
          name:          'ゼニガメ',
          textOverrides: {
            attacks:   [{ label: null, cost: ['Water'], name: 'みずでっぽう', damage: '10', text: 'Japanese attack.' }],
            abilities: [{ label: '特性', name: 'げきりゅう', text: 'Japanese ability.' }],
          },
        }),
      ],
      plays: [{
        play:    sourcePlay('squirtle-1234', 'Squirtle'),
        members: [{ setId: 'english/base-set', cardId: '007' }, { setId: 'english/base-set', cardId: '006' }],
      }],
    });

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    expect(run.result).toMatchObject({
      dryRun:        false,
      sourceCards:   2,
      cards:         { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      localizations: { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      identities:    { total: 1, allocated: 1, retained: 0 },
    });

    const input = encodePokemonHashInput(buildPokemonHashInput({
      hp:         60,
      types:      ['Water'],
      stage:      'Basic Pokémon',
      retreat:    1,
      attacks:    [{ cost: ['Water'], damage: '10', name: 'みずでっぽう' }],
      abilities:  [{ name: 'げきりゅう' }],
      weakness:   [{ type: 'Lightning', value: '×2' }],
      resistance: [],
    }));
    const expectedCardId = `${slugifyPokemonName('Squirtle')}--${shortHash(input)}`;

    const cards = await database!.select().from(Card);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      cardId:    expectedCardId,
      ambit:     'full',
      kind:      'pokemon',
      hp:        60,
      types:     ['Water'],
      retreat:   1,
      abilities: [{ label: '特性' }],
      attacks:   [{ label: null, cost: ['Water'], damage: '10' }],
      weakness:  [{ type: 'Lightning', value: '×2' }],
    });

    const localizations = await database!.select().from(CardLocalization);
    expect(localizations).toHaveLength(2);
    expect(localizations.find(row => row.locale === 'ja')).toMatchObject({
      cardId:    expectedCardId,
      name:      'ゼニガメ',
      attacks:   [{ name: 'みずでっぽう', text: 'Japanese attack.' }],
      abilities: [{ name: 'げきりゅう', text: 'Japanese ability.' }],
    });
    expect(localizations.find(row => row.locale === 'en')).toMatchObject({
      cardId:    expectedCardId,
      name:      'Squirtle',
      attacks:   [{ name: 'Water Gun', text: 'English attack.' }],
      abilities: [{ name: 'Torrent', text: 'Ability text.' }],
    });

    const mappings = await database!.select().from(CardSourceMapping);
    expect(mappings).toHaveLength(2);
    expect(mappings.every(row => row.cardId === expectedCardId && row.active)).toBe(true);

    const identities = await database!.select().from(CardIdentityAllocation);
    expect(identities).toHaveLength(1);
    expect(identities[0]).toMatchObject({
      cardId:    expectedCardId,
      slug:      'squirtle',
      kind:      'pokemon',
      hashInput: input,
    });

    const cardUpdatedAt = cards[0]!.updatedAt;
    const localizationUpdatedAts = localizations.map(row => row.updatedAt);
    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result).toMatchObject({
      cards:         { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
      localizations: { inserted: 0, updated: 0, deleted: 0, unchanged: 2 },
      identities:    { total: 1, allocated: 0, retained: 1 },
    });
    expect((await database!.select().from(Card))[0]!.updatedAt).toEqual(cardUpdatedAt);
    const rerunLocalizations = await database!.select().from(CardLocalization);
    expect(new Map(rerunLocalizations.map(row => [`${row.cardId}:${row.locale}`, row.updatedAt])))
      .toEqual(new Map(localizations.map((row, index) => [`${row.cardId}:${row.locale}`, localizationUpdatedAts[index]!])));
  });

  test.skipIf(!testDatabase)('preserves existing cardIds and applies deterministic Q24 retries for new cards', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '001' })],
      texts: [sourceText({ cardId: '001' })],
    });
    const first = await runProjectionTask({ dryRun: false });
    expect(first.error).toBeNull();
    const [original] = await database!.select().from(CardIdentityAllocation);
    expect(original).toBeDefined();

    await seedSource({
      cards: [sourceCard({ cardId: '000' })],
      texts: [sourceText({ cardId: '000' })],
    });
    const second = await runProjectionTask({ dryRun: false });
    expect(second.error).toBeNull();
    expect(second.result?.identities).toEqual({ total: 2, allocated: 1, retained: 1 });

    const identities = await database!.select().from(CardIdentityAllocation);
    expect(identities).toHaveLength(2);
    const identitiesByCardId = new Map(identities.map(row => [row.cardId, row]));
    expect(identitiesByCardId.has(original!.cardId)).toBe(true);
    const other = identities.find(row => row.cardId !== original!.cardId)!;
    const input = original!.hashInput;
    expect(other.cardId).toBe(`squirtle--${shortHash(`${input}#1`)}`);
    expect(identitiesByCardId.get(original!.cardId)).toMatchObject({ slug: original!.slug });
  });

  test.skipIf(!testDatabase)('rolls back formal writes and keeps the previous version when application fails', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const first = await runProjectionTask({ dryRun: false });
    expect(first.error).toBeNull();
    const originalCards = await database!.select().from(Card);
    const originalLocalizations = await database!.select().from(CardLocalization);
    const originalMappings = await database!.select().from(CardSourceMapping);
    const originalIdentities = await database!.select().from(CardIdentityAllocation);

    // A negative HP passes the source fixture but violates the domain constraint during the write transaction.
    await database!.update(CardCorpusText)
      .set({ data: sourceText({ hp: -1 }).data })
      .where(eq(CardCorpusText.cardId, '007'));

    const failed = await runProjectionTask({ dryRun: false });
    expect(failed.error).not.toBeNull();
    expect(failed.result).toBeNull();

    expect(await database!.select().from(Card)).toEqual(originalCards);
    expect(await database!.select().from(CardLocalization)).toEqual(originalLocalizations);
    expect(await database!.select().from(CardSourceMapping)).toEqual(originalMappings);
    expect(await database!.select().from(CardIdentityAllocation)).toEqual(originalIdentities);

    const runs = await database!.select().from(CardProjectionRun);
    const failedRun = runs.find(row => row.taskRunId === failed.taskRunId);
    expect(failedRun).toMatchObject({ status: 'failed', dryRun: false, result: null });
    expect(failedRun?.error).toBeTruthy();
  });

  test.skipIf(!testDatabase)('blocks missing trusted English names and duplicate trainer slugs', async () => {
    await seedSource({
      cards: [sourceCard({ setId: 'korean/sun-moon-promos', cardId: '097', language: 'ko', name: '제라오라와 친구들', englishName: null })],
    });
    const missingName = await runProjectionTask({ dryRun: false });
    expect(missingName.error?.message).toContain('英文名称');
    expect(await database!.select().from(Card)).toHaveLength(0);

    await database!.$client.unsafe(sqlTruncate([
      'pokemon.card_localizations', 'pokemon.cards', 'pokemon_data.card_source_mappings',
      'pokemon_data.card_identity_allocations', 'pokemon_data.card_projection_runs',
      'pokemon_data.cardcorpus_cards', 'pokemon_data.cardcorpus_texts',
      'pokemon_data.cardcorpus_plays', 'pokemon_data.cardcorpus_play_members',
    ]));
    await seedSource({
      cards: [
        sourceCard({ cardId: '001', name: 'Potion', englishName: 'Potion', cardType: 'trainer' }),
        sourceCard({ cardId: '002', name: 'Potion', englishName: 'Potion', cardType: 'trainer' }),
      ],
    });
    const duplicate = await runProjectionTask({ dryRun: false });
    expect(duplicate.error?.message).toContain('人工消歧');
    expect(await database!.select().from(Card)).toHaveLength(0);
  });

  test.skipIf(!testDatabase)('soft-deletes missing cards, reactivates mappings, and restores the same identity when sources return', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const first = await runProjectionTask({ dryRun: false });
    expect(first.error).toBeNull();
    const [originalIdentity] = await database!.select().from(CardIdentityAllocation);

    await database!.delete(CardCorpusCard).where(eq(CardCorpusCard.cardId, '007'));
    await database!.delete(CardCorpusText).where(eq(CardCorpusText.cardId, '007'));
    const removed = await runProjectionTask({ dryRun: false });
    expect(removed.error).toBeNull();
    expect(removed.result).toMatchObject({
      cards:         { inserted: 0, updated: 0, deleted: 1, unchanged: 0 },
      localizations: { inserted: 0, updated: 0, deleted: 1, unchanged: 0 },
      identities:    { total: 0, allocated: 0, retained: 0 },
    });
    expect((await database!.select().from(Card))[0]!.deletedAt).not.toBeNull();
    expect((await database!.select().from(CardLocalization))[0]!.deletedAt).not.toBeNull();
    expect((await database!.select().from(CardSourceMapping))[0]).toMatchObject({ active: false });
    expect(await database!.select().from(CardIdentityAllocation)).toHaveLength(1);

    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const restored = await runProjectionTask({ dryRun: false });
    expect(restored.error).toBeNull();
    expect(restored.result).toMatchObject({
      cards:         { inserted: 0, updated: 1, deleted: 0, unchanged: 0 },
      localizations: { inserted: 0, updated: 1, deleted: 0, unchanged: 0 },
      identities:    { total: 1, allocated: 0, retained: 1 },
    });
    const [restoredCard] = await database!.select().from(Card);
    expect(restoredCard).toMatchObject({ cardId: originalIdentity!.cardId, deletedAt: null });
    expect((await database!.select().from(CardSourceMapping))[0]).toMatchObject({ active: true });
  });

  test.skipIf(!testDatabase)('projects trainer cards with a bare slug when the name is unique', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '001', name: 'Potion', englishName: 'Potion', cardType: 'trainer' })],
    });
    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    const [card] = await database!.select().from(Card);
    expect(card).toMatchObject({ cardId: 'potion', kind: 'trainer' });
    const [identity] = await database!.select().from(CardIdentityAllocation);
    expect(identity?.hashInput).toBe('[null,[],null,null,[],0,[],[],[],[],null]');
  });
});
