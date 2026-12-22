import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import { and, eq } from 'drizzle-orm';
import {
  AssetImage,
  CardImageAssociation,
  CardImageManualHistory,
  CardImageSourceFile,
  CardImageTarget,
  Card,
  CardContentCorrection,
  CardIdentityAllocation,
  CardIdentityBaseline,
  CardIdentityDecision,
  CardIdentityDriftEvent,
  CardIdentityHistory,
  CardLocalization,
  CardProjectionChangeHistory,
  CardProjectionRun,
  CardRuleConflict,
  CardSourceMapping,
  CardCorpusCard,
  CardCorpusCounterpart,
  CardCorpusFamily,
  CardCorpusMoved,
  CardCorpusPaintingMember,
  CardCorpusPlay,
  CardCorpusPlayMember,
  CardCorpusSet,
  CardCorpusSpecies,
  CardCorpusText,
  Print as PokemonPrint,
  Set as PokemonSet,
  SetLocalization as PokemonSetLocalization,
  Species as PokemonSpecies,
  SpeciesForm as PokemonSpeciesForm,
  SpeciesLocalization as PokemonSpeciesLocalization,
} from '@tcg-cards/db/schema/local/pokemon';
import type { PokemonContentCorrectionDraft } from '@tcg-cards/model/pokemon/content-correction';
import type {
  PokemonAmbitDecisionDraft,
  PokemonIdentityDecisionDraft,
  PokemonProjectionResult,
} from '@tcg-cards/model/pokemon/projection';

import { getTask } from '../../../../task/registry';
import type { TaskStageContext } from '../../../../task/registry';
import '../../../../task/pokemon.task';
import type { PokemonProjectionProgress } from '../../../../../shared/pokemon-projection-progress';
import { closeLocalDb } from '../../local-db';
import { syncPrintImageResources } from '../card-image/print-resources';
import { setLocalDatabaseUrlOverride } from '../../../runtime-config';
import { pokemonProjectionTaskType } from './constants';
import {
  createAmbitDecision,
  deleteAmbitDecision,
  listAmbitDecisions,
  setAmbitDecisionEnabled,
  updateAmbitDecision,
} from './ambit-decisions';
import {
  confirmDriftEvents,
  listIdentityHistory,
  listPendingDriftEvents,
} from './confirmation';
import {
  createContentCorrection,
  listContentCorrections,
  setContentCorrectionEnabled,
  updateContentCorrection,
} from './corrections';
import {
  createIdentityDecision,
  setIdentityDecisionEnabled,
  updateIdentityDecision,
} from './decisions';
import { buildPokemonHashInput, encodePokemonHashInput, shortHash, slugifyPokemonName } from './identity';
import { computeProjection } from './project';
import { listPokemonProjectionHistory, loadProjectionState, loadSourceRows } from './run';

const testDatabase = process.env.PTCG_PROJECTION_TEST_DATABASE_URL ?? process.env.PTCG_CARDCORPUS_TEST_DATABASE_URL;
const database = testDatabase ? createDb(testDatabase) : null;
const hash = 'a'.repeat(64);

/** Minimal source card fixture stored in cardcorpus_cards. */
function sourceCard(overrides: {
  setId?:         string;
  cardId?:        string;
  language?:      string;
  name?:          string;
  englishName?:   string | null;
  cardType?:      string | null;
  date?:          string;
  dataOverrides?: Record<string, unknown>;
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
      ...overrides.dataOverrides,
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

/** Minimal source set fixture stored in cardcorpus_sets. */
function sourceSet(overrides: {
  setId?:        string;
  language?:     string;
  name?:         string;
  englishName?:  string;
  code?:         string | null;
  releaseDate?:  string | null;
  type?:         string;
  printedTotal?: number | null;
} = {}) {
  const setId = overrides.setId ?? 'english/base-set';
  const language = overrides.language ?? 'en';
  const name = overrides.name ?? 'Base Set';
  const englishName = overrides.englishName ?? 'Base Set';
  const code = overrides.code === undefined ? 'BS' : overrides.code;
  return {
    setId,
    catalog: language === 'ja' ? 'japanese' : language === 'zh-Hans' ? 'zh-hans' : 'english',
    language,
    name,
    englishName,
    code,
    eraId:   'english/original-series',
    data:    {
      id:           setId,
      language,
      name,
      englishName,
      type:         overrides.type ?? 'expansion',
      code:         code ?? undefined,
      printedTotal: overrides.printedTotal === undefined ? 102 : overrides.printedTotal,
      ...(overrides.releaseDate === null
        ? {}
        : { released: { date: overrides.releaseDate ?? '1999-01-09' } }),
    },
    hash,
  };
}

/** Minimal source species fixture stored in cardcorpus_species. */
function sourceSpecies(overrides: {
  dex?:        number;
  name?:       string;
  generation?: number;
  familyId?:   string;
  category?:   string | null;
  names?:      Record<string, string>;
  types?:      string[];
  forms?:      Array<Record<string, unknown>>;
} = {}) {
  const dex = overrides.dex ?? 52;
  const name = overrides.name ?? 'Meowth';
  const generation = overrides.generation ?? 1;
  const familyId = overrides.familyId ?? 'meowth';
  const category = overrides.category === undefined ? 'Scratch Cat Pokémon' : overrides.category;
  return {
    dex,
    name,
    generation,
    familyId,
    data: {
      dex,
      name,
      generation,
      ...(category === null ? {} : { category }),
      family: { $kind: 'pokemon-family', id: familyId },
      names:  overrides.names ?? { en: name, ja: 'ニャース' },
      types:  overrides.types ?? ['normal'],
      forms:  overrides.forms ?? [{ id: String(dex), name, generation }],
    },
    hash,
  };
}

/** Minimal evolution family fixture stored in cardcorpus_families. */
function sourceFamily(familyId: string, species: Array<Record<string, unknown>>) {
  return {
    familyId,
    data: {
      id:          familyId,
      species,
      transitions: [],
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

/** Inserts source cards, texts, relations and plays/members for one test. */
async function seedSource(options: {
  cards?:           ReturnType<typeof sourceCard>[];
  texts?:           ReturnType<typeof sourceText>[];
  sets?:            ReturnType<typeof sourceSet>[];
  species?:         ReturnType<typeof sourceSpecies>[];
  families?:        ReturnType<typeof sourceFamily>[];
  plays?:           Array<{ play: ReturnType<typeof sourcePlay>, members: Array<{ setId: string, cardId: string, basis?: string }> }>;
  paintingMembers?: Array<{ paintingId: string, groupIndex: number, setId: string, cardId: string }>;
  counterparts?:    Array<{ setId: string, cardId: string, targetCatalog?: string, targetSetId: string, targetCardId: string }>;
  moved?:           Array<{
    kind:             string;
    setId:            string | null;
    cardId?:          string | null;
    addressId:        string;
    declaration:      string;
    targetKind?:      string | null;
    targetSetId?:     string | null;
    targetCardId?:    string | null;
    targetAddressId?: string | null;
    targets?:         Array<Record<string, unknown>>;
  }>;
}): Promise<void> {
  if (options.cards && options.cards.length > 0) await database!.insert(CardCorpusCard).values(options.cards);
  if (options.texts && options.texts.length > 0) await database!.insert(CardCorpusText).values(options.texts);
  if (options.sets && options.sets.length > 0) await database!.insert(CardCorpusSet).values(options.sets);
  if (options.species && options.species.length > 0) await database!.insert(CardCorpusSpecies).values(options.species);
  if (options.families && options.families.length > 0) await database!.insert(CardCorpusFamily).values(options.families);
  if (options.plays && options.plays.length > 0) {
    await database!.insert(CardCorpusPlay).values(options.plays.map(entry => entry.play));
    const members = options.plays.flatMap(entry => entry.members.map((member, position) => ({
      playId: entry.play.playId,
      setId:  member.setId,
      cardId: member.cardId,
      position,
      basis:  member.basis ?? 'identical',
    })));
    if (members.length > 0) await database!.insert(CardCorpusPlayMember).values(members);
  }
  if (options.paintingMembers && options.paintingMembers.length > 0) {
    await database!.insert(CardCorpusPaintingMember).values(options.paintingMembers.map((member, index) => ({
      ...member,
      position: index,
    })));
  }
  if (options.counterparts && options.counterparts.length > 0) {
    await database!.insert(CardCorpusCounterpart).values(options.counterparts.map(counterpart => ({
      ...counterpart,
      targetCatalog: counterpart.targetCatalog ?? 'english',
      printCount:    1,
      via:           null,
    })));
  }
  if (options.moved && options.moved.length > 0) {
    await database!.insert(CardCorpusMoved).values(options.moved.map(entry => ({
      addressKey:      `moved:${entry.kind}:${entry.setId ?? ''}:${entry.cardId ?? ''}:${entry.addressId}`,
      kind:            entry.kind,
      setId:           entry.setId,
      cardId:          entry.cardId ?? null,
      addressId:       entry.addressId,
      declaration:     entry.declaration,
      targetKind:      entry.targetKind ?? null,
      targetSetId:     entry.targetSetId ?? null,
      targetCardId:    entry.targetCardId ?? null,
      targetAddressId: entry.targetAddressId ?? null,
      targets:         entry.targets ?? [],
      data:            {},
      hash,
    })));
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
  const progress: PokemonProjectionProgress[] = [];
  let savedResult: Record<string, unknown> | null = null;
  let failure: unknown = null;
  const context: TaskStageContext = {
    taskRunId,
    params,
    signal: new AbortController().signal,
    async progress(update) {
      if (typeof update !== 'number') {
        progress.push({
          done:     update.done ?? 0,
          total:    update.total ?? 0,
          segments: update.segments ?? [],
        });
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
  'pokemon.prints',
  'pokemon.cards',
  'pokemon.set_localizations',
  'pokemon.sets',
  'pokemon.species_localizations',
  'pokemon.species_forms',
  'pokemon.species',
  'pokemon_data.card_rule_conflicts',
  'pokemon_data.card_content_corrections',
  'pokemon_data.card_identity_decisions',
  'pokemon_data.card_ambit_decisions',
  'pokemon_data.card_source_mappings',
  'pokemon_data.card_identity_allocations',
  'pokemon_data.card_identity_baselines',
  'pokemon_data.card_identity_drift_events',
  'pokemon_data.card_identity_history',
  'pokemon_data.card_projection_change_history',
  'pokemon_data.card_projection_runs',
  'pokemon_data.cardcorpus_cards',
  'pokemon_data.cardcorpus_texts',
  'pokemon_data.cardcorpus_sets',
  'pokemon_data.cardcorpus_species',
  'pokemon_data.cardcorpus_families',
  'pokemon_data.cardcorpus_plays',
  'pokemon_data.cardcorpus_play_members',
  'pokemon_data.cardcorpus_painting_members',
  'pokemon_data.cardcorpus_counterparts',
  'pokemon_data.cardcorpus_moved',
  'pokemon_data.card_image_source_variants',
  'pokemon_data.card_image_targets',
  'pokemon_data.card_image_source_files',
  'pokemon_data.asset_images',
  'pokemon_app.card_image_associations',
  'pokemon_app.card_image_manual_history',
  'pokemon_app.card_image_reviews',
  'pokemon_app.card_image_download_settings',
  'pokemon_app.card_image_download_items',
  'pokemon_app.card_image_cleanup_history',
]);

/** Creates a simple truncate statement for test isolation. */
function sqlTruncate(tables: string[]): string {
  return `TRUNCATE ${tables.join(', ')} CASCADE`;
}

beforeEach(async () => {
  if (!database) return;
  await assertDisposableTestDatabase(database);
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
    expect(run.progress.at(-1)).toEqual({
      done:     5,
      total:    5,
      segments: [
        { name: '读取资料', done: 16, total: 16 },
        { name: '计算卡牌资料', done: 6, total: 6 },
        { name: '对比本地数据', done: 20, total: 20 },
        { name: '写入本地数据', done: 0, total: 0 },
        { name: '保存结果', done: 1, total: 1 },
      ],
    });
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
      ambit:     'primary',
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
      cards: [sourceCard({ cardId: '002' })],
      texts: [sourceText({ cardId: '002' })],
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
    const originalPrints = await database!.select().from(PokemonPrint);
    const originalConflicts = await database!.select().from(CardRuleConflict);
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
    expect(await database!.select().from(PokemonPrint)).toEqual(originalPrints);
    expect(await database!.select().from(CardRuleConflict)).toEqual(originalConflicts);
    expect(await database!.select().from(CardSourceMapping)).toEqual(originalMappings);
    expect(await database!.select().from(CardIdentityAllocation)).toEqual(originalIdentities);

    const runs = await database!.select().from(CardProjectionRun);
    const failedRun = runs.find(row => row.taskRunId === failed.taskRunId);
    expect(failedRun).toMatchObject({ status: 'failed', dryRun: false, result: null });
    expect(failedRun?.error).toBeTruthy();
  });

  test.skipIf(!testDatabase)('blocks missing trusted English names and duplicate trainer slugs', async () => {
    await seedSource({
      cards: [sourceCard({ setId: 'korean/sun-moon-promos', cardId: '097', language: 'ko', name: '보스놀이 피카츄', englishName: null })],
    });
    const missingNamePreview = await runProjectionTask({ dryRun: true });
    expect(missingNamePreview.error?.message).toContain('英文名称');
    const missingName = await runProjectionTask({ dryRun: false });
    expect(missingName.error?.message).toContain('英文名称');
    expect(await database!.select().from(Card)).toHaveLength(0);

    await database!.$client.unsafe(cleanTables);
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

  test.skipIf(!testDatabase)('disambiguates confirmed trainer duplicate slugs with manual labels and hash suffixes', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '001', name: 'Potion', englishName: 'Potion', cardType: 'trainer' }),
        sourceCard({ cardId: '002', name: 'Potion', englishName: 'Potion', cardType: 'trainer' }),
      ],
    });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/base-set', cardId: '001' }],
      value:      'A',
      targetKey:  null,
      note:       null,
    });
    const partial = await runProjectionTask({ dryRun: false });
    expect(partial.error?.message).toContain('人工消歧');
    expect(await database!.select().from(Card)).toHaveLength(0);

    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/base-set', cardId: '002' }],
      value:      'B',
      targetKey:  null,
      note:       null,
    });
    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    const inputA = encodePokemonHashInput(buildPokemonHashInput(null, 'A'));
    const inputB = encodePokemonHashInput(buildPokemonHashInput(null, 'B'));
    const cards = await database!.select().from(Card);
    expect(cards.map(card => card.cardId).sort()).toEqual([
      `potion--${shortHash(inputA)}`,
      `potion--${shortHash(inputB)}`,
    ].sort());
    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result?.cards).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 2 });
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

  test.skipIf(!testDatabase)('groups cards transitively across play, painting subgroup and counterparts', async () => {
    await seedSource({
      cards: [
        sourceCard({ setId: 'english/base-set', cardId: '007', language: 'en', name: 'Squirtle', englishName: 'Squirtle', date: '1999-01-09' }),
        sourceCard({ setId: 'japanese/base-set', cardId: '006', language: 'ja', name: 'ゼニガメ', englishName: 'Squirtle', date: '1999-01' }),
        sourceCard({ setId: 'korean/base-set', cardId: '006', language: 'ko', name: '꼬부기', englishName: 'Squirtle', date: '1999-02' }),
        sourceCard({ setId: 'thai/base-set', cardId: '006', language: 'th', name: '젠가메', englishName: 'Squirtle', date: '1999-03' }),
        sourceCard({ setId: 'english/base-set', cardId: '018', language: 'en', name: 'Wartortle', englishName: 'Wartortle', date: '1999-01-09' }),
      ],
      texts: [
        sourceText({ setId: 'english/base-set', cardId: '007', name: 'Squirtle' }),
        sourceText({ setId: 'japanese/base-set', cardId: '006', name: 'ゼニガメ' }),
      ],
      plays: [{
        play:    sourcePlay('squirtle-1234', 'Squirtle'),
        members: [
          { setId: 'english/base-set', cardId: '007' },
          { setId: 'japanese/base-set', cardId: '006', basis: 'unread' },
        ],
      }],
      paintingMembers: [
        { paintingId: 'painting-1', groupIndex: 1, setId: 'japanese/base-set', cardId: '006' },
        { paintingId: 'painting-1', groupIndex: 1, setId: 'korean/base-set', cardId: '006' },
        { paintingId: 'painting-1', groupIndex: 2, setId: 'english/base-set', cardId: '018' },
      ],
      counterparts: [
        { setId: 'korean/base-set', cardId: '006', targetSetId: 'thai/base-set', targetCardId: '006' },
        { setId: 'thai/base-set', cardId: '006', targetSetId: 'english/base-set', targetCardId: '999' },
      ],
    });

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result).toMatchObject({
      dryRun:      true,
      sourceCards: 5,
      cards:       { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      identities:  { total: 2, allocated: 2, retained: 0 },
    });
    expect(preview.result?.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'unread_play_member', total: 1 }),
      expect.objectContaining({ type: 'missing_counterpart_target', total: 1 }),
    ]));
    expect(await database!.select().from(Card)).toHaveLength(0);
    expect(await database!.select().from(CardSourceMapping)).toHaveLength(0);

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();

    const mappings = await database!.select().from(CardSourceMapping);
    expect(mappings).toHaveLength(5);
    const cardIdOf = (setId: string, cardId: string) => mappings.find(row => (
      row.sourceSetId === setId && row.sourceCardId === cardId
    ))?.cardId;
    const squirtleCardId = cardIdOf('english/base-set', '007');
    expect(squirtleCardId).toBeTruthy();
    expect(cardIdOf('japanese/base-set', '006')).toBe(squirtleCardId);
    expect(cardIdOf('korean/base-set', '006')).toBe(squirtleCardId);
    expect(cardIdOf('thai/base-set', '006')).toBe(squirtleCardId);
    expect(cardIdOf('english/base-set', '018')).not.toBe(squirtleCardId);

    const localizations = await database!.select().from(CardLocalization);
    expect(localizations.filter(row => row.cardId === squirtleCardId).map(row => row.locale).sort())
      .toEqual(['en', 'ja', 'ko', 'th']);
    const missingTextLocalization = localizations.find(row => row.cardId === squirtleCardId && row.locale === 'ko');
    expect(missingTextLocalization).toMatchObject({
      name:      '꼬부기',
      abilities: [],
      attacks:   [],
      effect:    [],
      rules:     [],
    });

    const prints = await database!.select().from(PokemonPrint);
    expect(prints).toHaveLength(5);
    expect(prints.find(row => row.set === 'korean/base-set')?.printedText).toMatchObject({
      name:      '꼬부기',
      kind:      'pokemon',
      hp:        null,
      types:     [],
      attacks:   [],
      abilities: [],
    });
  });

  test.skipIf(!testDatabase)('merges LEGEND and V-UNION pieces into shared cards while retaining each source mapping', async () => {
    const legendCards = [
      { $kind: 'card', set: 'english/legend', id: '001' },
      { $kind: 'card', set: 'english/legend', id: '002' },
    ];
    const vUnionCards = [
      { $kind: 'card', set: 'english/vunion', id: '001' },
      { $kind: 'card', set: 'english/vunion', id: '002' },
      { $kind: 'card', set: 'english/vunion', id: '003' },
      { $kind: 'card', set: 'english/vunion', id: '004' },
    ];
    await seedSource({
      cards: [
        ...[
          ['english/legend', '001', 1],
          ['english/legend', '002', 2],
        ].map(([setId, cardId, position]) => sourceCard({
          setId:         setId as string,
          cardId:        cardId as string,
          name:          'Lugia LEGEND',
          englishName:   'Lugia LEGEND',
          dataOverrides: { pieces: { format: 'legend', position, cards: legendCards } },
        })),
        ...[
          ['english/vunion', '001', 1],
          ['english/vunion', '002', 2],
          ['english/vunion', '003', 3],
          ['english/vunion', '004', 4],
        ].map(([setId, cardId, position]) => sourceCard({
          setId:         setId as string,
          cardId:        cardId as string,
          name:          'Mewtwo V-UNION',
          englishName:   'Mewtwo V-UNION',
          dataOverrides: { pieces: { format: 'v_union', position, cards: vUnionCards } },
        })),
      ],
    });

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    expect(run.result).toMatchObject({
      sourceCards: 6,
      cards:       { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      identities:  { total: 2, allocated: 2, retained: 0 },
    });

    const mappings = await database!.select().from(CardSourceMapping);
    expect(mappings).toHaveLength(6);
    const legendCardIds = new Set(mappings
      .filter(row => row.sourceSetId === 'english/legend')
      .map(row => row.cardId));
    const vUnionCardIds = new Set(mappings
      .filter(row => row.sourceSetId === 'english/vunion')
      .map(row => row.cardId));
    expect(legendCardIds.size).toBe(1);
    expect(vUnionCardIds.size).toBe(1);
    expect([...legendCardIds][0]).not.toBe([...vUnionCardIds][0]);

    const prints = await database!.select().from(PokemonPrint);
    const legendPrints = prints
      .filter(print => print.set === 'english/legend')
      .sort((left, right) => (left.piecePosition ?? 0) - (right.piecePosition ?? 0));
    expect(legendPrints.map(print => [print.pieceFormat, print.piecePosition])).toEqual([
      ['legend', 1],
      ['legend', 2],
    ]);
    expect(legendPrints[0]!.pieceGroupId).not.toBeNull();
    expect(legendPrints.every(print => print.pieceGroupId === legendPrints[0]!.pieceGroupId)).toBe(true);

    const vUnionPrints = prints
      .filter(print => print.set === 'english/vunion')
      .sort((left, right) => (left.piecePosition ?? 0) - (right.piecePosition ?? 0));
    expect(vUnionPrints.map(print => [print.pieceFormat, print.piecePosition])).toEqual([
      ['v_union', 1],
      ['v_union', 2],
      ['v_union', 3],
      ['v_union', 4],
    ]);
    expect(vUnionPrints[0]!.pieceGroupId).not.toBeNull();
    expect(vUnionPrints.every(print => print.pieceGroupId === vUnionPrints[0]!.pieceGroupId)).toBe(true);
  });

  test.skipIf(!testDatabase)('merges LEGEND half play groups into one shared card identity', async () => {
    const legendCards = [
      { $kind: 'card', set: 'english/legend', id: '001' },
      { $kind: 'card', set: 'english/legend', id: '002' },
    ];
    await seedSource({
      cards: [
        sourceCard({
          setId:         'english/legend',
          cardId:        '001',
          name:          'Lugia LEGEND',
          englishName:   'Lugia LEGEND',
          dataOverrides: { pieces: { format: 'legend', position: 1, cards: legendCards } },
        }),
        sourceCard({
          setId:         'english/legend',
          cardId:        '002',
          name:          'Lugia LEGEND',
          englishName:   'Lugia LEGEND',
          dataOverrides: { pieces: { format: 'legend', position: 2, cards: legendCards } },
        }),
      ],
      plays: [
        {
          play:    sourcePlay('lugia-legend-top', 'Lugia LEGEND'),
          members: [{ setId: 'english/legend', cardId: '001' }],
        },
        {
          play:    sourcePlay('lugia-legend-bottom', 'Lugia LEGEND'),
          members: [{ setId: 'english/legend', cardId: '002' }],
        },
      ],
    });

    const run = await runProjectionTask({ dryRun: true });
    expect(run.error).toBeNull();
    expect(run.result).toMatchObject({
      sourceCards: 2,
      cards:       { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      identities:  { total: 1, allocated: 1, retained: 0 },
    });
  });

  test.skipIf(!testDatabase)('auto-continues existing identities for card-level moved declarations', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '007' })],
      texts: [sourceText({ cardId: '007' })],
    });
    const first = await runProjectionTask({ dryRun: false });
    expect(first.error).toBeNull();
    const [originalIdentity] = await database!.select().from(CardIdentityAllocation);
    const originalCardId = originalIdentity!.cardId;

    await database!.delete(CardCorpusCard).where(eq(CardCorpusCard.cardId, '007'));
    await database!.delete(CardCorpusText).where(eq(CardCorpusText.cardId, '007'));
    await seedSource({
      cards: [sourceCard({ cardId: '099', date: '2000-01-01' })],
      texts: [sourceText({ cardId: '099' })],
      moved: [{
        kind:            'card',
        setId:           'english/base-set',
        addressId:       '007',
        declaration:     'moved',
        targetKind:      'card',
        targetSetId:     'english/base-set',
        targetAddressId: '099',
        targets:         [{ $kind: 'card', set: 'english/base-set', id: '099' }],
      }],
    });

    const moved = await runProjectionTask({ dryRun: false });
    expect(moved.error).toBeNull();
    expect(moved.result).toMatchObject({
      cards:      { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
      identities: { total: 1, allocated: 0, retained: 1 },
    });

    const cards = await database!.select().from(Card);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ cardId: originalCardId, deletedAt: null });

    const mappings = await database!.select().from(CardSourceMapping);
    expect(mappings.find(row => row.sourceCardId === '099')).toMatchObject({
      cardId: originalCardId,
      active: true,
    });
    expect(mappings.find(row => row.sourceCardId === '007')).toMatchObject({
      cardId: originalCardId,
      active: false,
    });
  });

  test.skipIf(!testDatabase)('blocks moved merges across existing identities and splits of existing identities', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '008', name: 'Charmander', englishName: 'Charmander' }),
      ],
      texts: [
        sourceText({ cardId: '007', name: 'Squirtle' }),
        sourceText({ cardId: '008', name: 'Charmander' }),
      ],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalCards = await database!.select().from(Card);

    await seedSource({
      moved: [{
        kind:            'card',
        setId:           'english/base-set',
        addressId:       '007',
        declaration:     'merged',
        targetKind:      'card',
        targetSetId:     'english/base-set',
        targetAddressId: '008',
        targets:         [{ $kind: 'card', set: 'english/base-set', id: '008' }],
      }],
    });
    const merged = await runProjectionTask({ dryRun: false });
    expect(merged.error?.message).toContain('多个已有卡牌身份');
    expect(await database!.select().from(Card)).toEqual(originalCards);

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [sourceCard({ cardId: '007' })],
      texts: [sourceText({ cardId: '007' })],
    });
    const seeded = await runProjectionTask({ dryRun: false });
    expect(seeded.error).toBeNull();
    await database!.delete(CardCorpusCard).where(eq(CardCorpusCard.cardId, '007'));
    await database!.delete(CardCorpusText).where(eq(CardCorpusText.cardId, '007'));
    await seedSource({
      cards: [
        sourceCard({ cardId: '008', name: 'Squirtle A', englishName: 'Squirtle' }),
        sourceCard({ cardId: '009', name: 'Squirtle B', englishName: 'Charmander' }),
      ],
      moved: [{
        kind:        'card',
        setId:       'english/base-set',
        addressId:   '007',
        declaration: 'split',
        targets:     [
          { $kind: 'card', set: 'english/base-set', id: '008' },
          { $kind: 'card', set: 'english/base-set', id: '009' },
        ],
      }],
    });
    const split = await runProjectionTask({ dryRun: true });
    expect(split.error?.message).toContain('拆分');
    expect(await database!.select().from(Card)).toHaveLength(1);
  });

  test.skipIf(!testDatabase)('keeps a manual card image attached to a moved source card across projection reruns', async () => {
    const pictureId = 'a'.repeat(32);
    const variants = [{
      id:      'plain',
      name:    'Plain',
      role:    'standard',
      picture: { front: { image: pictureId } },
    }];
    await seedSource({
      cards: [sourceCard({ cardId: '007', dataOverrides: { variants } })],
      texts: [sourceText({ cardId: '007' })],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();

    const [target] = await database!.select().from(CardImageTarget)
      .where(and(
        eq(CardImageTarget.sourceCardId, '007'),
        eq(CardImageTarget.sourceVariantId, 'plain'),
      ));
    expect(target).toMatchObject({
      slotKind:        'default',
      printCardId:     expect.any(String),
      printNumber:     '007',
      sourcePictureId: pictureId,
      active:          true,
    });

    const sha256 = 'f'.repeat(64);
    const assetKey = `${sha256.slice(0, 2)}/${sha256}.png`;
    await database!.insert(AssetImage).values({
      key:        assetKey,
      format:     'png',
      source:     'manual',
      sha256,
      width:      868,
      height:     1212,
      byteSize:   111_334,
      verifiedAt: new Date(),
    });
    await database!.insert(CardImageAssociation).values({
      targetId:       target!.id,
      manualAssetKey: assetKey,
    });
    await database!.insert(CardImageManualHistory).values({
      targetId:                target!.id,
      action:                  'upload',
      printCardId:             target!.printCardId,
      printSet:                target!.printSet,
      printNumber:             target!.printNumber,
      printLang:               target!.printLang,
      sourceSetId:             target!.sourceSetId,
      sourceCardId:            target!.sourceCardId,
      sourceVariantId:         target!.sourceVariantId,
      previousAssetKey:        null,
      previousManualAssetKey:  null,
      previousSourcePictureId: null,
      assetKey,
      sourcePictureId:         null,
    });

    await database!.delete(CardCorpusCard).where(and(
      eq(CardCorpusCard.setId, 'english/base-set'),
      eq(CardCorpusCard.cardId, '007'),
    ));
    await database!.delete(CardCorpusText).where(and(
      eq(CardCorpusText.setId, 'english/base-set'),
      eq(CardCorpusText.cardId, '007'),
    ));
    await seedSource({
      cards: [sourceCard({ cardId: '099', dataOverrides: { variants } })],
      texts: [sourceText({ cardId: '099' })],
      moved: [{
        kind:            'card',
        setId:           'english/base-set',
        addressId:       '007',
        declaration:     'moved',
        targetKind:      'card',
        targetSetId:     'english/base-set',
        targetAddressId: '099',
        targets:         [{ $kind: 'card', set: 'english/base-set', id: '099' }],
      }],
    });
    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();

    const targets = await database!.select().from(CardImageTarget);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      id:              target!.id,
      sourceCardId:    '099',
      sourceVariantId: 'plain',
      slotKind:        'default',
      printCardId:     target!.printCardId,
      printNumber:     '099',
      printLang:       'en',
      active:          true,
    });
    const [association] = await database!.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, target!.id));
    expect(association).toMatchObject({ manualAssetKey: assetKey });
    const history = await database!.select().from(CardImageManualHistory);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ targetId: target!.id, assetKey });
  });

  test.skipIf(!testDatabase)('assigns initial card ids to missing-text duplicate slug buckets in deterministic order', async () => {
    const missingTextInput = '[null,[],null,null,[],0,[],[],[],[],null]';
    const slug = slugifyPokemonName('Missingno');
    await seedSource({
      cards: [
        sourceCard({ setId: 'english/zeta', cardId: '002', name: 'Missingno', englishName: 'Missingno', date: '2001-01-01' }),
        sourceCard({ setId: 'english/alpha', cardId: '010', name: 'Missingno', englishName: 'Missingno', date: '2001-01-01' }),
        sourceCard({ setId: 'english/alpha', cardId: '002', name: 'Missingno', englishName: 'Missingno', date: '2001-01-01' }),
      ],
    });

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result).toMatchObject({
      sourceCards: 3,
      cards:       { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
      identities:  { total: 3, allocated: 3, retained: 0 },
    });
    expect(await database!.select().from(CardIdentityAllocation)).toHaveLength(0);

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    const expectedCards = new Map([
      ['english/alpha/002', `${slug}--${shortHash(missingTextInput)}`],
      ['english/alpha/010', `${slug}--${shortHash(`${missingTextInput}#1`)}`],
      ['english/zeta/002', `${slug}--${shortHash(`${missingTextInput}#2`)}`],
    ]);
    const identities = await database!.select().from(CardIdentityAllocation);
    expect(identities).toHaveLength(3);
    for (const identity of identities) {
      const sourceKey = `${identity.representativeSetId}/${identity.representativeCardId}`;
      const expectedCardId = expectedCards.get(sourceKey);
      expect(expectedCardId).toBeDefined();
      expect(identity.cardId).toBe(expectedCardId!);
      expect(identity.hashInput).toBe(missingTextInput);
      expect(identity.slug).toBe(slug);
    }

    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result?.identities).toEqual({ total: 3, allocated: 0, retained: 3 });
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

  test.skipIf(!testDatabase)('ignores retreat values projected onto non-Pokémon cards', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '001', name: 'Potion', englishName: 'Potion', cardType: 'trainer' })],
      texts: [sourceText({
        cardId:        '001',
        name:          'Potion',
        kind:          'trainer',
        hp:            null,
        stage:         null,
        textOverrides: { retreat: 0 },
      })],
    });
    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    const [card] = await database!.select().from(Card);
    expect(card).toMatchObject({ cardId: 'potion', kind: 'trainer', retreat: null });
    const [print] = await database!.select().from(PokemonPrint);
    expect(print?.printedText?.retreat).toBeNull();
  });

  test.skipIf(!testDatabase)('projects source cards without a card kind as generic cards', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '001', name: 'Deck Exchange', englishName: 'Deck Exchange', cardType: null })],
    });
    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    const [card] = await database!.select().from(Card);
    expect(card).toMatchObject({ cardId: 'deck-exchange', kind: 'card' });
  });

  test.skipIf(!testDatabase)('restores print image resources when projection re-inserts prints while image targets stay unchanged', async () => {
    const picture = 'a'.repeat(32);
    const sha256 = 'b'.repeat(64);
    const key = `${sha256.slice(0, 2)}/${sha256}.avif`;

    await database!.insert(AssetImage).values({
      key,
      format:     'avif',
      source:     'cardcorpus',
      sha256,
      width:      600,
      height:     825,
      byteSize:   123_456,
      verifiedAt: new Date('2026-12-20T00:00:00Z'),
    });
    await database!.insert(CardImageSourceFile).values({
      sourcePictureId: picture,
      assetKey:        key,
      sourceUrl:       `https://img.example/960/${picture}.avif`,
    });
    await seedSource({
      sets:  [sourceSet()],
      cards: [
        sourceCard({
          dataOverrides: {
            number:         { printed: '007/102', short: '007' },
            defaultVariant: 'plain',
            variants:       [{
              id:      'plain',
              name:    'Standard',
              role:    'standard',
              finish:  'non_holo',
              picture: { front: { image: picture } },
            }],
          },
        }),
      ],
      texts: [sourceText()],
    });

    const first = await runProjectionTask({ dryRun: false });
    expect(first.error).toBeNull();
    const [initial] = await database!.select().from(PokemonPrint);
    const [target] = await database!.select().from(CardImageTarget);
    await database!.insert(CardImageAssociation).values({
      targetId:        target!.id,
      sourcePictureId: picture,
      manualAssetKey:  null,
    });
    await syncPrintImageResources(database!, [{
      cardId: initial!.cardId,
      set:    initial!.set,
      number: initial!.number,
      lang:   initial!.lang,
    }], new Date('2026-12-20T00:00:00Z'));
    const [synced] = await database!.select().from(PokemonPrint);
    expect(synced?.imageResources).toMatchObject({
      defaultKey:        key,
      defaultDimensions: { width: 600, height: 825 },
    });

    // Simulate rebuilding domain prints while image targets and associations stay intact.
    await database!.delete(PokemonPrint);
    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result?.prints).toEqual({ inserted: 1, updated: 0, deleted: 0, unchanged: 0 });
    const [restored] = await database!.select().from(PokemonPrint);
    expect(restored?.imageResources).toMatchObject({
      defaultKey:        key,
      defaultDimensions: { width: 600, height: 825 },
    });
  });

  test.skipIf(!testDatabase)('projects prints, finishes, images, counterparts and Q18 conflicts without rewriting printed text', async () => {
    const baseImage = 'a'.repeat(32);
    const stampImage = 'b'.repeat(32);
    const jaImage = 'c'.repeat(32);
    const enVariants = [
      {
        id:      'non-holo',
        name:    'Standard',
        role:    'standard',
        finish:  'non_holo',
        picture: { front: { image: baseImage } },
      },
      {
        id:                  'reverse-holo',
        name:                'Reverse holo',
        role:                'parallel',
        finish:              'reverse_holo',
        differsFromStandard: { finish: 'reverse_holo' },
        picture:             {
          front: {
            image: baseImage,
            of:    { $kind: 'variant', set: 'english/base-set', card: '025', id: 'non-holo' },
          },
        },
      },
      {
        id:                  'stamp',
        name:                'Event stamp',
        role:                'special',
        finish:              'non_holo',
        stamp:               'event_stamp',
        differsFromStandard: { stamp: 'event_stamp' },
        picture:             { front: { image: stampImage } },
      },
    ];

    await seedSource({
      cards: [
        sourceCard({
          cardId:        '025',
          name:          'Pikachu',
          englishName:   'Pikachu',
          date:          '2023-09-22',
          dataOverrides: {
            number:         { printed: '025/165', short: '025' },
            rarity:         'Common',
            regulationMark: 'G',
            artists:        [{ $kind: 'artist', id: 'artist-a', name: 'Artist A' }],
            species:        [{
              $kind: 'species',
              id:    25,
              name:  'Pikachu',
              forms: [{ id: '25', name: 'Pikachu' }],
            }],
            painting:       { $kind: 'painting', id: 'pikachu-painting' },
            defaultVariant: 'non-holo',
            variants:       enVariants,
          },
        }),
        sourceCard({
          setId:         'japanese/base-set',
          cardId:        '006',
          language:      'ja',
          name:          'ピカチュウ',
          englishName:   'Pikachu',
          date:          '2023-09-22',
          dataOverrides: {
            number:         { printed: '006/165', short: '006' },
            rarity:         'C',
            regulationMark: 'G',
            artists:        [{ $kind: 'artist', id: 'artist-a', name: 'Artist A' }],
            species:        [{ $kind: 'species', id: 25, name: 'Pikachu' }],
            painting:       { $kind: 'painting', id: 'pikachu-painting' },
            defaultVariant: 'plain',
            variants:       [
              {
                id:      'plain',
                name:    'Standard',
                role:    'standard',
                finish:  'non_holo',
                picture: { front: { image: jaImage } },
              },
            ],
          },
        }),
      ],
      texts: [
        sourceText({
          cardId:        '025',
          name:          'Pikachu',
          hp:            70,
          textOverrides: {
            types:      ['Lightning'],
            attacks:    [{ cost: ['Lightning'], name: 'Zap', damage: '10x', text: 'English zap.' }],
            abilities:  [{ label: 'Ability', name: 'Static', text: 'English static.' }],
            weakness:   [{ type: 'Fighting', value: 'x2' }],
            resistance: [],
            retreat:    1,
          },
        }),
        sourceText({
          setId:         'japanese/base-set',
          cardId:        '006',
          name:          'ピカチュウ',
          hp:            60,
          textOverrides: {
            types:      ['Lightning'],
            attacks:    [{ cost: ['Lightning'], name: 'でんきショック', damage: '10×', text: 'Japanese zap.' }],
            abilities:  [],
            weakness:   [{ type: 'Fighting', value: '×2' }],
            resistance: [],
            retreat:    null,
          },
        }),
      ],
      plays: [{
        play:    sourcePlay('pikachu-1234', 'Pikachu'),
        members: [
          { setId: 'english/base-set', cardId: '025' },
          { setId: 'japanese/base-set', cardId: '006' },
        ],
      }],
      counterparts: [{
        setId:         'english/base-set',
        cardId:        '025',
        targetCatalog: 'japanese',
        targetSetId:   'japanese/base-set',
        targetCardId:  '006',
      }],
    });

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result).toMatchObject({
      dryRun:        true,
      cards:         { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      localizations: { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      prints:        { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
      conflicts:     {
        total:  1,
        groups: [{
          field: 'hp',
          total: 1,
        }],
      },
    });
    expect(await database!.select().from(PokemonPrint)).toHaveLength(0);
    expect(await database!.select().from(CardRuleConflict)).toHaveLength(0);

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    expect(run.result?.prints).toEqual({ inserted: 3, updated: 0, deleted: 0, unchanged: 0 });
    expect(run.result?.conflicts.total).toBe(1);
    expect(run.result?.conflicts.groups[0]).toMatchObject({
      field:   'hp',
      total:   1,
      samples: [expect.objectContaining({
        message: expect.stringContaining('日文'),
      })],
    });

    const [card] = await database!.select().from(Card);
    expect(card).toMatchObject({
      hp:        60,
      retreat:   1,
      types:     ['Lightning'],
      attacks:   [{ label: null, cost: ['Lightning'], damage: '10×' }],
      abilities: [{ label: 'Ability' }],
      weakness:  [{ type: 'Fighting', value: '×2' }],
    });

    const localizations = await database!.select().from(CardLocalization);
    expect(localizations.find(row => row.locale === 'ja')).toMatchObject({
      cardId:  card!.cardId,
      name:    'ピカチュウ',
      attacks: [{ name: 'でんきショック', text: 'Japanese zap.' }],
    });
    expect(localizations.find(row => row.locale === 'en')).toMatchObject({
      cardId:  card!.cardId,
      name:    'Pikachu',
      attacks: [{ name: 'Zap', text: 'English zap.' }],
    });

    const prints = await database!.select().from(PokemonPrint);
    expect(prints).toHaveLength(3);
    const enPrint = prints.find(row => row.set === 'english/base-set' && row.number === '025/165')!;
    const stampPrint = prints.find(row => row.set === 'english/base-set' && row.number === '025/165†')!;
    const jaPrint = prints.find(row => row.set === 'japanese/base-set')!;
    expect(enPrint).toMatchObject({
      cardId:         card!.cardId,
      lang:           'en',
      releaseDate:    '2023-09-22',
      rarity:         'Common',
      regulationMark: 'G',
      stamp:          null,
      artists:        ['Artist A'],
      illustrationId: 'pikachu-painting',
      species:        [{ id: 25, forms: ['25'] }],
      finishes:       ['non_holo', 'reverse_holo'],
      image:          baseImage,
      finishImages:   {},
      counterparts:   [{ set: 'japanese/base-set', number: '006/165', lang: 'ja' }],
    });
    expect(enPrint.printedText).toMatchObject({
      name:    'Pikachu',
      hp:      70,
      attacks: [{ cost: ['Lightning'], name: 'Zap', damage: '10x', text: 'English zap.' }],
    });
    expect(stampPrint).toMatchObject({
      stamp:        'event_stamp',
      finishes:     ['non_holo'],
      image:        stampImage,
      finishImages: {},
      counterparts: [{ set: 'japanese/base-set', number: '006/165', lang: 'ja' }],
    });
    expect(jaPrint).toMatchObject({
      cardId:       card!.cardId,
      lang:         'ja',
      image:        jaImage,
      counterparts: [],
    });
    expect(jaPrint.printedText).toMatchObject({
      name:    'ピカチュウ',
      hp:      60,
      attacks: [{ cost: ['Lightning'], name: 'でんきショック', damage: '10×', text: 'Japanese zap.' }],
    });

    const [conflict] = await database!.select().from(CardRuleConflict);
    expect(conflict).toMatchObject({
      cardId:       card!.cardId,
      field:        'hp',
      chosenValue:  60,
      chosenSource: {
        setId:    'japanese/base-set',
        cardId:   '006',
        language: 'ja',
      },
      conflictingValues: [{
        source: {
          setId:    'english/base-set',
          cardId:   '025',
          language: 'en',
        },
        value: 70,
      }],
      deletedAt: null,
    });

    const printUpdatedAts = prints.map(row => [row.number, row.updatedAt] as const);
    const conflictUpdatedAt = conflict!.updatedAt;
    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result?.prints).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 3 });
    expect(rerun.result?.conflicts.total).toBe(1);
    expect((await database!.select().from(PokemonPrint)).map(row => [row.number, row.updatedAt] as const))
      .toEqual(printUpdatedAts);
    expect((await database!.select().from(CardRuleConflict))[0]!.updatedAt).toEqual(conflictUpdatedAt);

    await database!.update(CardCorpusText)
      .set({
        data: sourceText({
          cardId:        '025',
          name:          'Pikachu',
          hp:            60,
          textOverrides: {
            types:      ['Lightning'],
            attacks:    [{ cost: ['Lightning'], name: 'Zap', damage: '10x', text: 'English zap.' }],
            abilities:  [{ label: 'Ability', name: 'Static', text: 'English static.' }],
            weakness:   [{ type: 'Fighting', value: 'x2' }],
            resistance: [],
            retreat:    1,
          },
        }).data,
      })
      .where(eq(CardCorpusText.cardId, '025'));
    const resolved = await runProjectionTask({ dryRun: false });
    expect(resolved.error).toBeNull();
    expect(resolved.result?.conflicts.total).toBe(0);
    expect((await database!.select().from(CardRuleConflict))[0]!.deletedAt).not.toBeNull();
  });

  test.skipIf(!testDatabase)('projects sets by source id and species, forms and localized names', async () => {
    const family = sourceFamily('meowth', [
      {
        dex:      52,
        name:     'Meowth',
        category: 'Scratch Cat Pokémon',
        forms:    [
          { id: '52', name: 'Meowth', generation: 1 },
          { id: '52:galar', name: 'Galarian Meowth', category: 'regional', generation: 8 },
        ],
      },
      {
        dex:   53,
        name:  'Persian',
        forms: [{ id: '53', name: 'Persian', generation: 1 }],
      },
    ]);
    await seedSource({
      sets: [
        sourceSet({ setId: 'english/base-set', language: 'en', code: 'BS', releaseDate: '1999-01-09' }),
        sourceSet({
          setId:       'japanese/base-set',
          language:    'ja',
          code:        'BS',
          name:        '基本セット',
          englishName: 'Base Set',
          releaseDate: '1999-01',
        }),
        sourceSet({
          setId:        'zh-hans/collect-151',
          language:     'zh-Hans',
          code:         '151C',
          name:         '收集啦151',
          englishName:  'Collect 151',
          type:         'special_expansion',
          releaseDate:  '2025-11',
          printedTotal: 151,
        }),
        sourceSet({
          setId:        'french/partial',
          language:     'fr',
          code:         null,
          name:         'Partiel',
          englishName:  'Partial',
          releaseDate:  '2000',
          printedTotal: null,
        }),
      ],
      species: [
        sourceSpecies({
          dex:   52,
          names: {
            'en':      'Meowth',
            'ja':      'ニャース',
            'zh-Hans': '喵喵',
            'zh-Hant': '喵喵',
            'th':      'เนียส',
            'ja-Hrkt': 'ニャース',
          },
          forms: [
            { id: '52', name: 'Meowth', generation: 1 },
            { id: '52:galar', name: 'Galarian Meowth' },
          ],
        }),
        sourceSpecies({
          dex:      53,
          name:     'Persian',
          category: 'Classy Cat Pokémon',
          names:    { en: 'Persian', ja: 'ペルシアン' },
          forms:    [{ id: '53', name: 'Persian', generation: 1 }],
        }),
      ],
      families: [family],
    });

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result).toMatchObject({
      dryRun:               true,
      sourceSets:           4,
      sourceSpecies:        2,
      sets:                 { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      setLocalizations:     { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      species:              { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      speciesForms:         { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
      speciesLocalizations: { inserted: 7, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(await database!.select().from(PokemonSet)).toHaveLength(0);
    expect(await database!.select().from(PokemonSetLocalization)).toHaveLength(0);
    expect(await database!.select().from(PokemonSpecies)).toHaveLength(0);
    expect(await database!.select().from(PokemonSpeciesForm)).toHaveLength(0);
    expect(await database!.select().from(PokemonSpeciesLocalization)).toHaveLength(0);

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    expect(run.result).toMatchObject({
      dryRun:               false,
      sourceSets:           4,
      sourceSpecies:        2,
      sets:                 { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      setLocalizations:     { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      species:              { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      speciesForms:         { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
      speciesLocalizations: { inserted: 7, updated: 0, deleted: 0, unchanged: 0 },
    });

    const setRows = await database!.select().from(PokemonSet);
    expect(setRows).toHaveLength(4);
    const setsById = new Map(setRows.map(row => [row.setId, row]));
    expect(setsById.get('english/base-set')).toMatchObject({
      code:        'BS',
      type:        'expansion',
      name:        'Base Set',
      printedSize: 102,
      releaseDate: '1999-01-09',
      langs:       ['en'],
      deletedAt:   null,
    });
    expect(setsById.get('japanese/base-set')).toMatchObject({
      code:        'BS',
      name:        'Base Set',
      releaseDate: '1999-01-01',
      langs:       ['ja'],
    });
    expect(setsById.get('zh-hans/collect-151')).toMatchObject({
      code:        '151C',
      type:        'special_expansion',
      printedSize: 151,
      releaseDate: '2025-11-01',
      langs:       ['zhs'],
    });
    expect(setsById.get('french/partial')).toMatchObject({
      code:        null,
      printedSize: null,
      releaseDate: '2000-01-01',
      langs:       ['fr'],
    });

    const setLocalizationRows = await database!.select().from(PokemonSetLocalization);
    expect(setLocalizationRows).toHaveLength(4);
    expect(setLocalizationRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ setId: 'english/base-set', lang: 'en', name: 'Base Set' }),
      expect.objectContaining({ setId: 'japanese/base-set', lang: 'ja', name: '基本セット' }),
      expect.objectContaining({ setId: 'zh-hans/collect-151', lang: 'zhs', name: '收集啦151' }),
      expect.objectContaining({ setId: 'french/partial', lang: 'fr', name: 'Partiel' }),
    ]));

    const speciesRows = await database!.select().from(PokemonSpecies);
    expect(speciesRows).toHaveLength(2);
    const speciesByDex = new Map(speciesRows.map(row => [row.dex, row]));
    expect(speciesByDex.get(52)).toMatchObject({
      name:       'Meowth',
      generation: 1,
      category:   'Scratch Cat Pokémon',
      family:     'meowth',
      types:      ['normal'],
      deletedAt:  null,
    });
    expect(speciesByDex.get(53)).toMatchObject({
      name:       'Persian',
      generation: 1,
      category:   'Classy Cat Pokémon',
      family:     'meowth',
      types:      ['normal'],
    });

    const formRows = await database!.select().from(PokemonSpeciesForm);
    expect(formRows).toHaveLength(3);
    const formByKey = new Map(formRows.map(row => [`${row.dex}/${row.id}`, row]));
    expect(formByKey.get('52/52')).toMatchObject({
      name:       'Meowth',
      category:   null,
      generation: 1,
      deletedAt:  null,
    });
    expect(formByKey.get('52/52:galar')).toMatchObject({
      name:       'Galarian Meowth',
      category:   'regional',
      generation: 8,
    });
    expect(formByKey.get('53/53')).toMatchObject({
      name:       'Persian',
      category:   null,
      generation: 1,
    });

    const speciesLocalizationRows = await database!.select().from(PokemonSpeciesLocalization);
    expect(speciesLocalizationRows).toHaveLength(7);
    const namesByKey = new Map(
      speciesLocalizationRows.map(row => [`${row.dex}/${row.locale}`, row.name]),
    );
    expect(namesByKey.get('52/zhs')).toBe('喵喵');
    expect(namesByKey.get('52/zht')).toBe('喵喵');
    expect(namesByKey.get('52/ja')).toBe('ニャース');
    expect(namesByKey.get('52/en')).toBe('Meowth');
    expect(namesByKey.get('53/ja')).toBe('ペルシアン');
    expect(speciesLocalizationRows.filter(row => row.dex === 52)).toHaveLength(5);

    const setUpdatedAts = setRows.map(row => row.updatedAt);
    const speciesUpdatedAts = speciesRows.map(row => row.updatedAt);
    const formUpdatedAts = formRows.map(row => row.updatedAt);
    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result).toMatchObject({
      sets:                 { inserted: 0, updated: 0, deleted: 0, unchanged: 4 },
      setLocalizations:     { inserted: 0, updated: 0, deleted: 0, unchanged: 4 },
      species:              { inserted: 0, updated: 0, deleted: 0, unchanged: 2 },
      speciesForms:         { inserted: 0, updated: 0, deleted: 0, unchanged: 3 },
      speciesLocalizations: { inserted: 0, updated: 0, deleted: 0, unchanged: 7 },
    });
    expect((await database!.select().from(PokemonSet)).map(row => row.updatedAt)).toEqual(setUpdatedAts);
    expect((await database!.select().from(PokemonSpecies)).map(row => row.updatedAt)).toEqual(speciesUpdatedAts);
    expect((await database!.select().from(PokemonSpeciesForm)).map(row => row.updatedAt)).toEqual(formUpdatedAts);
  });

  test.skipIf(!testDatabase)('rolls back set and species writes and keeps the previous version on failure', async () => {
    await seedSource({
      sets:     [sourceSet()],
      species:  [sourceSpecies()],
      families: [sourceFamily('meowth', [
        {
          dex:      52,
          name:     'Meowth',
          category: 'Scratch Cat Pokémon',
          forms:    [{ id: '52', name: 'Meowth', generation: 1 }],
        },
      ])],
    });
    const first = await runProjectionTask({ dryRun: false });
    expect(first.error).toBeNull();
    const originalSets = await database!.select().from(PokemonSet);
    const originalSetLocalizations = await database!.select().from(PokemonSetLocalization);
    const originalSpecies = await database!.select().from(PokemonSpecies);
    const originalSpeciesForms = await database!.select().from(PokemonSpeciesForm);
    const originalSpeciesLocalizations = await database!.select().from(PokemonSpeciesLocalization);

    await database!.update(CardCorpusSet)
      .set({ data: sourceSet({ printedTotal: -1 }).data })
      .where(eq(CardCorpusSet.setId, 'english/base-set'));

    const failed = await runProjectionTask({ dryRun: false });
    expect(failed.error).not.toBeNull();
    expect(failed.result).toBeNull();

    expect(await database!.select().from(PokemonSet)).toEqual(originalSets);
    expect(await database!.select().from(PokemonSetLocalization)).toEqual(originalSetLocalizations);
    expect(await database!.select().from(PokemonSpecies)).toEqual(originalSpecies);
    expect(await database!.select().from(PokemonSpeciesForm)).toEqual(originalSpeciesForms);
    expect(await database!.select().from(PokemonSpeciesLocalization)).toEqual(originalSpeciesLocalizations);
  });

  test.skipIf(!testDatabase)('applies Q114 manual labels to hash input and ignores disabled decisions', async () => {
    const slug = slugifyPokemonName('Missingno');
    await seedSource({
      cards: [
        sourceCard({ setId: 'english/alpha', cardId: '002', name: 'Missingno', englishName: 'Missingno' }),
        sourceCard({ setId: 'english/beta', cardId: '002', name: 'Missingno', englishName: 'Missingno' }),
      ],
    });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/alpha', cardId: '002' }],
      value:      'A',
      targetKey:  null,
      note:       null,
    });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/beta', cardId: '002' }],
      value:      'G',
      targetKey:  null,
      note:       null,
    });

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(await database!.select().from(CardIdentityAllocation)).toHaveLength(0);

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    const alphaInput = encodePokemonHashInput(buildPokemonHashInput(null, 'A'));
    const betaInput = encodePokemonHashInput(buildPokemonHashInput(null, 'G'));
    expect(alphaInput).toBe('[null,[],null,null,[],0,[],[],[],[],"a"]');
    expect(betaInput).toBe('[null,[],null,null,[],0,[],[],[],[],"g"]');
    const identities = await database!.select().from(CardIdentityAllocation);
    const alphaIdentity = identities.find(row => row.representativeSetId === 'english/alpha')!;
    const betaIdentity = identities.find(row => row.representativeSetId === 'english/beta')!;
    expect(alphaIdentity).toMatchObject({
      cardId:    `${slug}--${shortHash(alphaInput)}`,
      hashInput: alphaInput,
    });
    expect(betaIdentity).toMatchObject({
      cardId:    `${slug}--${shortHash(betaInput)}`,
      hashInput: betaInput,
    });

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [sourceCard({ setId: 'english/alpha', cardId: '002', name: 'Missingno', englishName: 'Missingno' })],
    });
    const disabled = await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/alpha', cardId: '002' }],
      value:      'A',
      targetKey:  null,
      note:       null,
    });
    await setIdentityDecisionEnabled(database!, disabled.id, false);

    const disabledRun = await runProjectionTask({ dryRun: false });
    expect(disabledRun.error).toBeNull();
    const emptyInput = encodePokemonHashInput(buildPokemonHashInput(null));
    const [disabledIdentity] = await database!.select().from(CardIdentityAllocation);
    expect(disabledIdentity).toMatchObject({
      cardId:    `${slug}--${shortHash(emptyInput)}`,
      hashInput: emptyInput,
    });
  });

  test.skipIf(!testDatabase)('completes a missing trusted English name through a manual decision', async () => {
    await seedSource({
      cards: [sourceCard({
        setId:       'korean/sun-moon-promos',
        cardId:      '097',
        language:    'ko',
        name:        '보스놀이 피카츄',
        englishName: null,
      })],
    });
    const blocked = await runProjectionTask({ dryRun: true });
    expect(blocked.error?.message).toContain('英文名称');

    const draft: PokemonIdentityDecisionDraft = {
      kind:       'trusted_english_name',
      sourceKeys: [{ setId: 'korean/sun-moon-promos', cardId: '097' }],
      value:      'Pikachu',
      targetKey:  null,
      note:       '人工核对英文名',
    };
    const decision = await createIdentityDecision(database!, draft);

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result).toMatchObject({
      cards:      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      identities: { total: 1, allocated: 1, retained: 0 },
    });
    expect(await database!.select().from(Card)).toHaveLength(0);
    expect(await database!.select().from(CardIdentityAllocation)).toHaveLength(0);

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    const emptyInput = encodePokemonHashInput(buildPokemonHashInput(null));
    const [identity] = await database!.select().from(CardIdentityAllocation);
    expect(identity).toMatchObject({
      cardId:    `pikachu--${shortHash(emptyInput)}`,
      slug:      'pikachu',
      hashInput: emptyInput,
    });

    const updated = await updateIdentityDecision(database!, decision.id, { ...draft, note: '已复核' });
    expect(updated).toMatchObject({ value: 'Pikachu', note: '已复核', enabled: true });
    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result).toMatchObject({
      cards:      { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
      identities: { total: 1, allocated: 0, retained: 1 },
    });
    expect(await database!.select().from(CardIdentityAllocation)).toHaveLength(1);
  });

  test.skipIf(!testDatabase)('applies assignment and force merge while preserving the targeted identity', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '008', name: 'Charmander', englishName: 'Charmander' }),
        sourceCard({ cardId: '009', name: 'Bulbasaur', englishName: 'Bulbasaur' }),
      ],
      texts: [
        sourceText({ cardId: '007', name: 'Squirtle' }),
        sourceText({ cardId: '008', name: 'Charmander' }),
        sourceText({ cardId: '009', name: 'Bulbasaur' }),
      ],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const initialMappings = await database!.select().from(CardSourceMapping);
    const cardIdOf = (cardId: string) => initialMappings
      .find(row => row.sourceSetId === 'english/base-set' && row.sourceCardId === cardId)!.cardId;
    const squirtleId = cardIdOf('007');
    const charmanderId = cardIdOf('008');
    const bulbasaurId = cardIdOf('009');

    await createIdentityDecision(database!, {
      kind:       'assignment',
      sourceKeys: [{ setId: 'english/base-set', cardId: '008' }],
      value:      null,
      targetKey:  { setId: 'english/base-set', cardId: '007' },
      note:       null,
    });
    const assigned = await runProjectionTask({ dryRun: false });
    expect(assigned.error).toBeNull();
    expect(assigned.result).toMatchObject({
      cards:      { inserted: 0, updated: 0, deleted: 1, unchanged: 2 },
      identities: { total: 2, allocated: 0, retained: 2 },
    });
    const afterAssignment = await database!.select().from(CardSourceMapping);
    expect(afterAssignment.find(row => row.sourceCardId === '007')).toMatchObject({ cardId: squirtleId });
    expect(afterAssignment.find(row => row.sourceCardId === '008')).toMatchObject({ cardId: squirtleId });
    expect(afterAssignment.find(row => row.sourceCardId === '009')).toMatchObject({ cardId: bulbasaurId });
    const cardsAfterAssignment = await database!.select().from(Card);
    expect(cardsAfterAssignment.find(row => row.cardId === squirtleId)?.deletedAt).toBeNull();
    expect(cardsAfterAssignment.find(row => row.cardId === charmanderId)?.deletedAt).not.toBeNull();
    const baselinesAfterAssignment = await database!.select().from(CardIdentityBaseline);
    expect(baselinesAfterAssignment.find(row => row.cardId === squirtleId)?.sourceKeys).toEqual([
      { setId: 'english/base-set', cardId: '007' },
      { setId: 'english/base-set', cardId: '008' },
    ]);

    await createIdentityDecision(database!, {
      kind:       'force_merge',
      sourceKeys: [{ setId: 'english/base-set', cardId: '009' }],
      value:      null,
      targetKey:  { setId: 'english/base-set', cardId: '007' },
      note:       null,
    });
    const merged = await runProjectionTask({ dryRun: false });
    expect(merged.error).toBeNull();
    expect(merged.result).toMatchObject({
      cards:      { inserted: 0, updated: 0, deleted: 1, unchanged: 1 },
      identities: { total: 1, allocated: 0, retained: 1 },
    });
    const afterMerge = await database!.select().from(CardSourceMapping);
    expect(afterMerge.map(row => row.cardId)).toEqual([squirtleId, squirtleId, squirtleId]);
    const cardsAfterMerge = await database!.select().from(Card);
    expect(cardsAfterMerge.find(row => row.cardId === bulbasaurId)?.deletedAt).not.toBeNull();
    expect(cardsAfterMerge.find(row => row.cardId === squirtleId)?.deletedAt).toBeNull();
    expect((await database!.select().from(CardIdentityAllocation)).map(row => row.cardId))
      .toEqual(expect.arrayContaining([squirtleId, charmanderId, bulbasaurId]));
    const baselinesAfterMerge = await database!.select().from(CardIdentityBaseline);
    expect(baselinesAfterMerge.find(row => row.cardId === squirtleId)?.sourceKeys).toEqual([
      { setId: 'english/base-set', cardId: '007' },
      { setId: 'english/base-set', cardId: '008' },
      { setId: 'english/base-set', cardId: '009' },
    ]);
    const history = await database!.select().from(CardIdentityHistory);
    expect(history.filter(row => row.cardId === squirtleId && row.action === 'manual_decision_updated'))
      .toHaveLength(2);
  });

  test.skipIf(!testDatabase)('blocks forbid-merge conflicts with automatic evidence until disabled', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '008', name: 'Squirtle', englishName: 'Squirtle' }),
      ],
      texts: [
        sourceText({ cardId: '007', name: 'Squirtle' }),
        sourceText({ cardId: '008', name: 'Squirtle' }),
      ],
      plays: [{
        play:    sourcePlay('play-squirtle', 'Squirtle'),
        members: [
          { setId: 'english/base-set', cardId: '007' },
          { setId: 'english/base-set', cardId: '008' },
        ],
      }],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalCards = await database!.select().from(Card);
    expect(originalCards).toHaveLength(1);

    const decision = await createIdentityDecision(database!, {
      kind:       'forbid_merge',
      sourceKeys: [
        { setId: 'english/base-set', cardId: '007' },
        { setId: 'english/base-set', cardId: '008' },
      ],
      value:     null,
      targetKey: null,
      note:      null,
    });

    const blockedPreview = await runProjectionTask({ dryRun: true });
    expect(blockedPreview.error?.message).toContain('禁止合并');
    const blockedFormal = await runProjectionTask({ dryRun: false });
    expect(blockedFormal.error?.message).toContain('禁止合并');
    expect(await database!.select().from(Card)).toEqual(originalCards);

    await setIdentityDecisionEnabled(database!, decision.id, false);
    const allowed = await runProjectionTask({ dryRun: false });
    expect(allowed.error).toBeNull();
    expect(allowed.result).toMatchObject({
      cards:      { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
      identities: { total: 1, allocated: 0, retained: 1 },
    });
  });

  test.skipIf(!testDatabase)('blocks invalid, ambiguous and conflicting manual identity decisions', async () => {
    await seedSource({ cards: [sourceCard()] });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/missing', cardId: '999' }],
      value:      'A',
      targetKey:  null,
      note:       null,
    });
    const missing = await runProjectionTask({ dryRun: true });
    expect(missing.error?.message).toContain('来源卡不存在');

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [
        sourceCard({ cardId: '001', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '002', name: 'Charmander', englishName: 'Charmander' }),
      ],
    });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [
        { setId: 'english/base-set', cardId: '001' },
        { setId: 'english/base-set', cardId: '002' },
      ],
      value:     'A',
      targetKey: null,
      note:      null,
    });
    const ambiguous = await runProjectionTask({ dryRun: true });
    expect(ambiguous.error?.message).toContain('候选分组');

    await database!.$client.unsafe(cleanTables);
    await seedSource({ cards: [sourceCard()] });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'A',
      targetKey:  null,
      note:       null,
    });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'G',
      targetKey:  null,
      note:       null,
    });
    const conflicting = await runProjectionTask({ dryRun: true });
    expect(conflicting.error?.message).toContain('互相冲突');

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [
        sourceCard({ cardId: '001', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '002', name: 'Charmander', englishName: 'Charmander' }),
      ],
    });
    await createIdentityDecision(database!, {
      kind:       'assignment',
      sourceKeys: [{ setId: 'english/base-set', cardId: '001' }],
      value:      null,
      targetKey:  { setId: 'english/base-set', cardId: '999' },
      note:       null,
    });
    const missingTarget = await runProjectionTask({ dryRun: true });
    expect(missingTarget.error?.message).toContain('目标来源卡不存在');

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [
        sourceCard({ cardId: '001', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '002', name: 'Charmander', englishName: 'Charmander' }),
      ],
    });
    await createIdentityDecision(database!, {
      kind:       'force_merge',
      sourceKeys: [
        { setId: 'english/base-set', cardId: '001' },
        { setId: 'english/base-set', cardId: '002' },
      ],
      value:     null,
      targetKey: { setId: 'english/base-set', cardId: '001' },
      note:      null,
    });
    await createIdentityDecision(database!, {
      kind:       'forbid_merge',
      sourceKeys: [
        { setId: 'english/base-set', cardId: '001' },
        { setId: 'english/base-set', cardId: '002' },
      ],
      value:     null,
      targetKey: null,
      note:      null,
    });
    const mutual = await runProjectionTask({ dryRun: true });
    expect(mutual.error?.message).toContain('禁止合并');
    expect(mutual.error?.message).toContain('仍被归入同一张卡');
    expect(await database!.select().from(CardIdentityDecision)).toHaveLength(2);
  });

  test.skipIf(!testDatabase)('merges the four Q120 reprint pairs through initial manual merge decisions', async () => {
    const pairs = [
      ['english/delta-reign', '026', 'english/me-black-star-promos', '117', 'Kyogre'],
      ['english/perfect-order', '018', 'english/me-black-star-promos', '116', 'Seel'],
      ['english/perfect-order', '035', 'english/me-black-star-promos', '115', 'Spritzee'],
      ['english/swsh-black-star-promos', 'swsh215', 'english/swsh-black-star-promos', 'swsh287', 'Morpeko V-UNION'],
    ] as const;
    for (const [firstSet, firstCard, secondSet, secondCard, name] of pairs) {
      await seedSource({
        cards: [
          sourceCard({ setId: firstSet, cardId: firstCard, name, englishName: name }),
          sourceCard({ setId: secondSet, cardId: secondCard, name, englishName: name }),
        ],
      });
    }
    await createIdentityDecision(database!, {
      kind:       'force_merge',
      sourceKeys: [
        { setId: 'english/delta-reign', cardId: '026' },
        { setId: 'english/me-black-star-promos', cardId: '117' },
      ],
      value:     null,
      targetKey: { setId: 'english/delta-reign', cardId: '026' },
      note:      null,
    });
    await createIdentityDecision(database!, {
      kind:       'force_merge',
      sourceKeys: [
        { setId: 'english/perfect-order', cardId: '018' },
        { setId: 'english/me-black-star-promos', cardId: '116' },
      ],
      value:     null,
      targetKey: { setId: 'english/perfect-order', cardId: '018' },
      note:      null,
    });
    await createIdentityDecision(database!, {
      kind:       'force_merge',
      sourceKeys: [
        { setId: 'english/perfect-order', cardId: '035' },
        { setId: 'english/me-black-star-promos', cardId: '115' },
      ],
      value:     null,
      targetKey: { setId: 'english/perfect-order', cardId: '035' },
      note:      null,
    });
    await createIdentityDecision(database!, {
      kind:       'force_merge',
      sourceKeys: [
        { setId: 'english/swsh-black-star-promos', cardId: 'swsh215' },
        { setId: 'english/swsh-black-star-promos', cardId: 'swsh287' },
      ],
      value:     null,
      targetKey: { setId: 'english/swsh-black-star-promos', cardId: 'swsh215' },
      note:      null,
    });

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    expect(run.result).toMatchObject({
      cards:      { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      identities: { total: 4, allocated: 4, retained: 0 },
    });
    const mappings = await database!.select().from(CardSourceMapping);
    const mappedCardId = (setId: string, cardId: string) => mappings
      .find(row => row.sourceSetId === setId && row.sourceCardId === cardId)!.cardId;
    for (const [firstSet, firstCard, secondSet, secondCard] of pairs) {
      expect(mappedCardId(firstSet, firstCard)).toBe(mappedCardId(secondSet, secondCard));
    }
    expect(new Set(mappings.map(row => row.cardId)).size).toBe(4);

    const rerun = await runProjectionTask({ dryRun: false });
    expect(rerun.error).toBeNull();
    expect(rerun.result).toMatchObject({
      cards:      { inserted: 0, updated: 0, deleted: 0, unchanged: 4 },
      identities: { total: 4, allocated: 0, retained: 4 },
    });
  });
});

describe('Pokémon projection baseline drift', () => {
  test.skipIf(!testDatabase)('freezes baselines and history on the first formal run and reports no drift on repeat', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });

    const first = await runProjectionTask({ dryRun: false });
    expect(first.error).toBeNull();
    expect(first.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });

    const [card] = await database!.select().from(Card);
    const [baseline] = await database!.select().from(CardIdentityBaseline);
    expect(baseline).toMatchObject({
      cardId:               card!.cardId,
      slug:                 'squirtle',
      kind:                 'pokemon',
      representativeSetId:  'english/base-set',
      representativeCardId: '007',
      sourceKeys:           [{ setId: 'english/base-set', cardId: '007' }],
      minSourceSetId:       'english/base-set',
      minSourceCardId:      '007',
      allocationRetry:      0,
      algorithmVersion:     'card-identity-baseline-v1',
    });
    const history = await database!.select().from(CardIdentityHistory);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      cardId:    card!.cardId,
      action:    'initial_allocation',
      taskRunId: first.taskRunId,
    });
    const contentHistory = await database!.select().from(CardProjectionChangeHistory);
    expect(contentHistory).toHaveLength(1);
    expect(contentHistory[0]).toMatchObject({ taskRunId: first.taskRunId });
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);

    const second = await runProjectionTask({ dryRun: false });
    expect(second.error).toBeNull();
    expect(second.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    expect(await database!.select().from(CardIdentityBaseline)).toEqual([baseline!]);
    expect(await database!.select().from(CardIdentityHistory)).toEqual(history);
    expect(await database!.select().from(CardProjectionChangeHistory)).toEqual(contentHistory);
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);
    expect((await database!.select().from(Card))[0]!.updatedAt).toEqual(card!.updatedAt);
  });

  test.skipIf(!testDatabase)('previews high-risk input drift without side effects and blocks formal execution', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalCards = await database!.select().from(Card);
    const originalLocalizations = await database!.select().from(CardLocalization);
    const originalBaselines = await database!.select().from(CardIdentityBaseline);
    const originalHistory = await database!.select().from(CardIdentityHistory);
    const originalContentHistory = await database!.select().from(CardProjectionChangeHistory);

    await database!.update(CardCorpusText)
      .set({ data: sourceText({ hp: 70 }).data })
      .where(eq(CardCorpusText.cardId, '007'));

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result?.drift).toMatchObject({
      blocking: true,
      groups:   expect.arrayContaining([
        expect.objectContaining({
          type:    'identity_input_changed',
          total:   1,
          samples: [expect.objectContaining({ cardId: originalCards[0]!.cardId })],
        }),
      ]),
    });
    expect(await database!.select().from(Card)).toEqual(originalCards);
    expect(await database!.select().from(CardLocalization)).toEqual(originalLocalizations);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    expect(await database!.select().from(CardIdentityHistory)).toEqual(originalHistory);
    expect(await database!.select().from(CardProjectionChangeHistory)).toEqual(originalContentHistory);
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);

    const formal = await runProjectionTask({ dryRun: false });
    expect(formal.error?.message).toContain('需要人工确认');
    expect(formal.result?.drift).toMatchObject({
      blocking: true,
      groups:   expect.arrayContaining([
        expect.objectContaining({ type: 'identity_input_changed', total: 1 }),
      ]),
    });
    expect(await database!.select().from(Card)).toEqual(originalCards);
    expect(await database!.select().from(CardLocalization)).toEqual(originalLocalizations);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    expect(await database!.select().from(CardIdentityHistory)).toEqual(originalHistory);
    expect(await database!.select().from(CardProjectionChangeHistory)).toEqual(originalContentHistory);

    const events = await database!.select().from(CardIdentityDriftEvent);
    expect(events.map(event => event.type)).toContain('identity_input_changed');
    expect(events.every(event => event.status === 'pending' && event.taskRunId === formal.taskRunId)).toBe(true);
    const inputEvent = events.find(event => event.type === 'identity_input_changed')!;
    expect(inputEvent).toMatchObject({ cardId: originalCards[0]!.cardId });
    expect(inputEvent.beforeState).not.toBeNull();
    expect(inputEvent.afterState).not.toBeNull();
  });

  test.skipIf(!testDatabase)('blocks slug changes and records a pending drift event', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalCards = await database!.select().from(Card);
    const originalBaselines = await database!.select().from(CardIdentityBaseline);

    await database!.update(CardCorpusCard)
      .set({ englishName: 'Wartortle' })
      .where(eq(CardCorpusCard.cardId, '007'));

    const formal = await runProjectionTask({ dryRun: false });
    expect(formal.error?.message).toContain('需要人工确认');
    expect(formal.result?.drift).toMatchObject({
      blocking: true,
      groups:   expect.arrayContaining([
        expect.objectContaining({ type: 'slug_changed', total: 1 }),
        expect.objectContaining({ type: 'allocation_order_changed', total: 1 }),
      ]),
    });
    expect(await database!.select().from(Card)).toEqual(originalCards);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    const events = await database!.select().from(CardIdentityDriftEvent);
    expect(events.map(event => event.type)).toContain('slug_changed');
    expect(events.every(event => event.status === 'pending')).toBe(true);
  });

  test.skipIf(!testDatabase)('blocks automatic member additions and removals on existing cards', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '007' })],
      texts: [sourceText({ cardId: '007' })],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalCards = await database!.select().from(Card);
    const originalBaselines = await database!.select().from(CardIdentityBaseline);

    await seedSource({
      cards: [sourceCard({ cardId: '008' })],
      texts: [sourceText({ cardId: '008' })],
      plays: [{
        play:    sourcePlay('squirtle-1234', 'Squirtle'),
        members: [{ setId: 'english/base-set', cardId: '007' }, { setId: 'english/base-set', cardId: '008' }],
      }],
    });
    const added = await runProjectionTask({ dryRun: false });
    expect(added.error?.message).toContain('需要人工确认');
    expect(added.result?.drift).toMatchObject({
      blocking: true,
      groups:   expect.arrayContaining([
        expect.objectContaining({ type: 'member_added', total: 1 }),
      ]),
    });
    expect(await database!.select().from(Card)).toEqual(originalCards);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    const addedEvents = await database!.select().from(CardIdentityDriftEvent);
    expect(addedEvents).toHaveLength(1);
    expect(addedEvents[0]).toMatchObject({ type: 'member_added', status: 'pending' });

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [sourceCard({ cardId: '007' }), sourceCard({ cardId: '008' })],
      texts: [sourceText({ cardId: '007' }), sourceText({ cardId: '008' })],
      plays: [{
        play:    sourcePlay('squirtle-1234', 'Squirtle'),
        members: [{ setId: 'english/base-set', cardId: '007' }, { setId: 'english/base-set', cardId: '008' }],
      }],
    });
    const withBoth = await runProjectionTask({ dryRun: false });
    expect(withBoth.error).toBeNull();
    const cardsWithBoth = await database!.select().from(Card);
    const baselinesWithBoth = await database!.select().from(CardIdentityBaseline);

    await database!.delete(CardCorpusCard).where(eq(CardCorpusCard.cardId, '008'));
    await database!.delete(CardCorpusText).where(eq(CardCorpusText.cardId, '008'));
    const removed = await runProjectionTask({ dryRun: false });
    expect(removed.error?.message).toContain('需要人工确认');
    expect(removed.result?.drift).toMatchObject({
      blocking: true,
      groups:   expect.arrayContaining([
        expect.objectContaining({ type: 'member_removed', total: 1 }),
      ]),
    });
    expect(await database!.select().from(Card)).toEqual(cardsWithBoth);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(baselinesWithBoth);
    const removedEvents = await database!.select().from(CardIdentityDriftEvent);
    expect(removedEvents).toHaveLength(1);
    expect(removedEvents[0]).toMatchObject({ type: 'member_removed', status: 'pending' });
  });

  test.skipIf(!testDatabase)('blocks automatic merges and splits of existing card identities', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '008', name: 'Charmander', englishName: 'Charmander' }),
      ],
      texts: [
        sourceText({ cardId: '007', name: 'Squirtle' }),
        sourceText({ cardId: '008', name: 'Charmander' }),
      ],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalCards = await database!.select().from(Card);

    await seedSource({
      plays: [{
        play:    sourcePlay('squirtle-charmander', 'Squirtle'),
        members: [{ setId: 'english/base-set', cardId: '007' }, { setId: 'english/base-set', cardId: '008' }],
      }],
    });
    const merged = await runProjectionTask({ dryRun: false });
    expect(merged.error?.message).toContain('多个已有卡牌身份');
    expect(await database!.select().from(Card)).toEqual(originalCards);
    const mergeEvents = await database!.select().from(CardIdentityDriftEvent);
    expect(mergeEvents).toHaveLength(1);
    expect(mergeEvents[0]).toMatchObject({ type: 'members_merged', status: 'pending' });

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '008', name: 'Squirtle', englishName: 'Squirtle' }),
      ],
      texts: [
        sourceText({ cardId: '007', name: 'Squirtle' }),
        sourceText({ cardId: '008', name: 'Squirtle' }),
      ],
      plays: [{
        play:    sourcePlay('squirtle-1234', 'Squirtle'),
        members: [{ setId: 'english/base-set', cardId: '007' }, { setId: 'english/base-set', cardId: '008' }],
      }],
    });
    const grouped = await runProjectionTask({ dryRun: false });
    expect(grouped.error).toBeNull();
    const cardsGrouped = await database!.select().from(Card);

    await database!.delete(CardCorpusPlayMember)
      .where(eq(CardCorpusPlayMember.playId, 'squirtle-1234'));
    const split = await runProjectionTask({ dryRun: false });
    expect(split.error?.message).toContain('无法自动拆分');
    expect(await database!.select().from(Card)).toEqual(cardsGrouped);
    const splitEvents = await database!.select().from(CardIdentityDriftEvent);
    expect(splitEvents).toHaveLength(1);
    expect(splitEvents[0]).toMatchObject({ type: 'members_split', status: 'pending' });
  });

  test.skipIf(!testDatabase)('records manual decision and missing-data errors as pending drift events on formal runs', async () => {
    await seedSource({
      cards: [sourceCard({
        setId:       'korean/sun-moon-promos',
        cardId:      '097',
        language:    'ko',
        name:        '보스놀이 피카츄',
        englishName: null,
      })],
    });
    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error?.message).toContain('英文名称');
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);

    const formal = await runProjectionTask({ dryRun: false });
    expect(formal.error?.message).toContain('英文名称');
    const missingEvents = await database!.select().from(CardIdentityDriftEvent);
    expect(missingEvents).toHaveLength(1);
    expect(missingEvents[0]).toMatchObject({ type: 'missing_required_data', status: 'pending' });

    await database!.$client.unsafe(cleanTables);
    await seedSource({
      cards: [
        sourceCard({ cardId: '001', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '002', name: 'Charmander', englishName: 'Charmander' }),
      ],
    });
    await createIdentityDecision(database!, {
      kind:       'manual_label',
      sourceKeys: [
        { setId: 'english/base-set', cardId: '001' },
        { setId: 'english/base-set', cardId: '002' },
      ],
      value:     'A',
      targetKey: null,
      note:      null,
    });
    const conflict = await runProjectionTask({ dryRun: false });
    expect(conflict.error?.message).toContain('候选分组');
    const conflictEvents = await database!.select().from(CardIdentityDriftEvent);
    expect(conflictEvents).toHaveLength(1);
    expect(conflictEvents[0]).toMatchObject({ type: 'manual_decision_invalid', status: 'pending' });
  });

  test.skipIf(!testDatabase)('blocks short-code collision retry order changes when a new same-slug card sorts earlier', async () => {
    await seedSource({
      cards: [
        sourceCard({ setId: 'english/alpha', cardId: '002', name: 'Missingno', englishName: 'Missingno' }),
        sourceCard({ setId: 'english/alpha', cardId: '010', name: 'Missingno', englishName: 'Missingno' }),
      ],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalCards = await database!.select().from(Card);
    const originalBaselines = await database!.select().from(CardIdentityBaseline);
    expect(originalBaselines.map(row => row.allocationRetry).sort()).toEqual([0, 1]);

    await seedSource({
      cards: [
        sourceCard({ setId: 'english/alpha', cardId: '001', name: 'Missingno', englishName: 'Missingno' }),
      ],
    });

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result?.drift).toMatchObject({
      blocking: true,
      groups:   expect.arrayContaining([
        expect.objectContaining({ type: 'short_code_collision_changed', total: 2 }),
      ]),
    });
    expect(await database!.select().from(Card)).toEqual(originalCards);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);

    const formal = await runProjectionTask({ dryRun: false });
    expect(formal.error?.message).toContain('需要人工确认');
    expect(await database!.select().from(Card)).toEqual(originalCards);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    const events = await database!.select().from(CardIdentityDriftEvent);
    expect(events).toHaveLength(2);
    expect(events.every(event => event.type === 'short_code_collision_changed' && event.status === 'pending')).toBe(true);
  });

  test.skipIf(!testDatabase)('allows ordinary content changes and records a content change history summary', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const originalBaselines = await database!.select().from(CardIdentityBaseline);
    const originalHistory = await database!.select().from(CardIdentityHistory);

    const changedText = sourceText({ cardId: '007' });
    (changedText.data.text as Record<string, unknown>).flavor = 'Updated flavor text.';
    await database!.update(CardCorpusText)
      .set({ data: changedText.data })
      .where(eq(CardCorpusText.cardId, '007'));

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result).toMatchObject({
      prints: { inserted: 0, updated: 1, deleted: 0, unchanged: 0 },
      drift:  { blocking: false, total: 0, groups: [] },
    });
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    expect(await database!.select().from(CardIdentityHistory)).toEqual(originalHistory);
    expect(await database!.select().from(CardProjectionChangeHistory)).toHaveLength(1);
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);

    const formal = await runProjectionTask({ dryRun: false });
    expect(formal.error).toBeNull();
    expect(formal.result).toMatchObject({
      prints: { inserted: 0, updated: 1, deleted: 0, unchanged: 0 },
      drift:  { blocking: false, total: 0, groups: [] },
    });
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(originalBaselines);
    expect(await database!.select().from(CardIdentityHistory)).toEqual(originalHistory);
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);
    const contentHistory = await database!.select().from(CardProjectionChangeHistory);
    expect(contentHistory).toHaveLength(2);
    const latestSummary = contentHistory.find(row => row.taskRunId === formal.taskRunId)!.summary as {
      changed:  boolean;
      sections: Array<{ kind: string, counts: { updated: number } }>;
    };
    expect(latestSummary.changed).toBe(true);
    expect(latestSummary.sections.find(section => section.kind === 'prints')?.counts.updated).toBe(1);
  });
});

describe('Pokémon projection drift confirmation', () => {
  test.skipIf(!testDatabase)('confirms a high-risk event, updates baseline and cardId, and keeps history queryable', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const [originalBaseline] = await database!.select().from(CardIdentityBaseline);
    const [originalCard] = await database!.select().from(Card);

    await database!.update(CardCorpusText)
      .set({ data: sourceText({ hp: 70 }).data })
      .where(eq(CardCorpusText.cardId, '007'));

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result?.drift).toMatchObject({ blocking: true });
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);

    const blocked = await runProjectionTask({ dryRun: false });
    expect(blocked.error?.message).toContain('需要人工确认');
    const pending = await listPendingDriftEvents(database!);
    const inputEvent = pending.find(event => event.type === 'identity_input_changed')!;
    expect(pending.length).toBeGreaterThanOrEqual(1);
    expect(inputEvent).toMatchObject({
      status: 'pending',
      cardId: originalBaseline!.cardId,
    });
    expect(inputEvent.beforeState).not.toBeNull();
    expect(inputEvent.afterState).not.toBeNull();
    const unselected = pending.filter(event => event.id !== inputEvent.id);

    const confirmation = await confirmDriftEvents(database!, [inputEvent.id]);
    const expectedInput = encodePokemonHashInput(buildPokemonHashInput({
      hp:         70,
      types:      ['Water'],
      stage:      'Basic Pokémon',
      retreat:    1,
      attacks:    [{ cost: ['Water'], damage: '10', name: 'Water Gun' }],
      abilities:  [],
      weakness:   [{ type: 'Lightning', value: '×2' }],
      resistance: [],
    }));
    const newCardId = `squirtle--${shortHash(expectedInput)}`;
    expect(newCardId).not.toBe(originalBaseline!.cardId);
    expect(confirmation).toEqual({
      confirmedEvents: 1,
      updatedCards:    [{
        previousCardId: originalBaseline!.cardId,
        cardId:         newCardId,
        slug:           'squirtle',
        kind:           'pokemon',
        sourceKeys:     [{ setId: 'english/base-set', cardId: '007' }],
        cardIdChanged:  true,
      }],
    });

    const baselines = await database!.select().from(CardIdentityBaseline);
    expect(baselines).toHaveLength(1);
    expect(baselines[0]).toMatchObject({
      cardId:          newCardId,
      slug:            'squirtle',
      kind:            'pokemon',
      hashInput:       expectedInput,
      allocationRetry: 0,
      createdAt:       originalBaseline!.createdAt,
    });
    const mappings = await database!.select().from(CardSourceMapping);
    expect(mappings).toHaveLength(1);
    expect(mappings[0]).toMatchObject({ cardId: newCardId });
    const allocations = await database!.select().from(CardIdentityAllocation);
    expect(allocations).toHaveLength(1);
    expect(allocations[0]).toMatchObject({ cardId: newCardId, hashInput: expectedInput });

    // Confirmation only touches identity support data until the next formal projection.
    expect(await database!.select().from(Card)).toEqual([originalCard]);

    const eventsAfterConfirm = await database!.select().from(CardIdentityDriftEvent);
    expect(eventsAfterConfirm.find(event => event.id === inputEvent.id)).toMatchObject({
      status:      'confirmed',
      confirmedAt: expect.any(Date),
    });
    for (const event of unselected) {
      expect(eventsAfterConfirm.find(row => row.id === event.id)?.status).toBe('pending');
    }

    const historyRows = await database!.select().from(CardIdentityHistory);
    expect(historyRows.map(row => row.action).sort()).toEqual([
      'baseline_confirmed',
      'card_id_changed',
      'initial_allocation',
    ]);
    expect(historyRows.find(row => row.action === 'card_id_changed')).toMatchObject({
      cardId:         newCardId,
      previousCardId: originalBaseline!.cardId,
    });
    const queriedHistory = await listIdentityHistory(database!, 10);
    expect(queriedHistory.map(row => row.action)).toEqual(
      expect.arrayContaining(['baseline_confirmed', 'card_id_changed']),
    );

    const afterConfirmPreview = await runProjectionTask({ dryRun: true });
    expect(afterConfirmPreview.error).toBeNull();
    expect(afterConfirmPreview.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });

    const formalAfterConfirm = await runProjectionTask({ dryRun: false });
    expect(formalAfterConfirm.error).toBeNull();
    expect(formalAfterConfirm.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    expect(formalAfterConfirm.result?.cards).toMatchObject({ inserted: 1, updated: 0, deleted: 1 });
    const cardsAfterFormal = await database!.select().from(Card);
    expect(cardsAfterFormal.find(card => card.cardId === newCardId)?.deletedAt).toBeNull();
    expect(cardsAfterFormal.find(card => card.cardId === originalBaseline!.cardId)?.deletedAt).not.toBeNull();
    expect((await database!.select().from(CardIdentityDriftEvent))
      .filter(event => event.status === 'pending')).toHaveLength(0);

    const cardsSnapshot = await database!.select().from(Card);
    const baselinesSnapshot = await database!.select().from(CardIdentityBaseline);
    const historySnapshot = await database!.select().from(CardIdentityHistory);
    const repeat = await runProjectionTask({ dryRun: false });
    expect(repeat.error).toBeNull();
    expect(repeat.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    expect(repeat.result?.cards).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 1 });
    expect(await database!.select().from(Card)).toEqual(cardsSnapshot);
    expect(await database!.select().from(CardIdentityBaseline)).toEqual(baselinesSnapshot);
    expect(await database!.select().from(CardIdentityHistory)).toEqual(historySnapshot);
  });

  test.skipIf(!testDatabase)('batch confirms selected cards while unselected drift still blocks', async () => {
    const cards = [
      sourceCard({ cardId: '001', name: 'Squirtle', englishName: 'Squirtle' }),
      sourceCard({ cardId: '002', name: 'Charmander', englishName: 'Charmander' }),
      sourceCard({ cardId: '003', name: 'Bulbasaur', englishName: 'Bulbasaur' }),
    ];
    const texts = [
      sourceText({ cardId: '001', name: 'Squirtle' }),
      sourceText({ cardId: '002', name: 'Charmander' }),
      sourceText({ cardId: '003', name: 'Bulbasaur' }),
    ];
    await seedSource({ cards, texts });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const initialBaselines = await database!.select().from(CardIdentityBaseline);
    const baselineByCardId = new Map(initialBaselines.map(row => [row.cardId, row]));
    const cardIdBySlug = (slug: string) => initialBaselines.find(row => row.slug === slug)!.cardId;

    const nameByCardId: Record<string, string> = {
      '001': 'Squirtle',
      '002': 'Charmander',
      '003': 'Bulbasaur',
    };
    for (const cardId of ['001', '002', '003']) {
      await database!.update(CardCorpusText)
        .set({ data: sourceText({ cardId, name: nameByCardId[cardId], hp: 70 }).data })
        .where(eq(CardCorpusText.cardId, cardId));
    }
    const blocked = await runProjectionTask({ dryRun: false });
    expect(blocked.error?.message).toContain('需要人工确认');
    const pending = await listPendingDriftEvents(database!);
    const squirtleId = cardIdBySlug('squirtle');
    const charmanderId = cardIdBySlug('charmander');
    const bulbasaurId = cardIdBySlug('bulbasaur');
    const squirtleInput = pending.find(event => (
      event.type === 'identity_input_changed' && event.cardId === squirtleId
    ))!;
    const charmanderInput = pending.find(event => (
      event.type === 'identity_input_changed' && event.cardId === charmanderId
    ))!;
    expect(squirtleInput).toBeDefined();
    expect(charmanderInput).toBeDefined();

    const batch = await confirmDriftEvents(database!, [squirtleInput.id, charmanderInput.id]);
    expect(batch.confirmedEvents).toBe(2);
    expect(batch.updatedCards).toHaveLength(2);
    expect(batch.updatedCards.every(card => card.cardIdChanged)).toBe(true);
    expect(batch.updatedCards.map(card => card.slug).sort()).toEqual(['charmander', 'squirtle']);

    const baselinesAfterBatch = await database!.select().from(CardIdentityBaseline);
    expect(baselinesAfterBatch.find(row => row.slug === 'bulbasaur')!.cardId).toBe(bulbasaurId);
    expect(baselinesAfterBatch.find(row => row.slug === 'bulbasaur')!.hashInput)
      .toBe(baselineByCardId.get(bulbasaurId)!.hashInput);
    expect(baselinesAfterBatch.find(row => row.slug === 'squirtle')!.cardId).not.toBe(squirtleId);

    const eventsAfterBatch = await database!.select().from(CardIdentityDriftEvent);
    expect(eventsAfterBatch.filter(event => event.status === 'pending').some(
      event => event.cardId === bulbasaurId,
    )).toBe(true);
    const unselectedSameCard = pending.find(event => (
      event.cardId === squirtleId && event.id !== squirtleInput.id
    ));
    if (unselectedSameCard) {
      expect(eventsAfterBatch.find(event => event.id === unselectedSameCard.id)?.status).toBe('pending');
    }

    const stillBlockedPreview = await runProjectionTask({ dryRun: true });
    expect(stillBlockedPreview.error).toBeNull();
    expect(stillBlockedPreview.result?.drift).toMatchObject({ blocking: true });
    const stillBlockedFormal = await runProjectionTask({ dryRun: false });
    expect(stillBlockedFormal.error?.message).toContain('需要人工确认');

    const pendingAfterBlock = await listPendingDriftEvents(database!);
    const bulbasaurInput = pendingAfterBlock.find(event => (
      event.type === 'identity_input_changed' && event.cardId === bulbasaurId
    ))!;
    expect(bulbasaurInput).toBeDefined();
    const lastConfirmation = await confirmDriftEvents(database!, [bulbasaurInput.id]);
    expect(lastConfirmation.updatedCards).toHaveLength(1);
    expect(lastConfirmation.updatedCards[0]!.slug).toBe('bulbasaur');
    expect(lastConfirmation.updatedCards[0]!.cardIdChanged).toBe(true);

    const resolvedPreview = await runProjectionTask({ dryRun: true });
    expect(resolvedPreview.error).toBeNull();
    expect(resolvedPreview.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    const resolvedFormal = await runProjectionTask({ dryRun: false });
    expect(resolvedFormal.error).toBeNull();
    expect(resolvedFormal.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });

    const stableCards = await database!.select().from(Card);
    const repeat = await runProjectionTask({ dryRun: false });
    expect(repeat.error).toBeNull();
    expect(repeat.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    expect(repeat.result?.cards).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 3 });
    expect(await database!.select().from(Card)).toEqual(stableCards);
  });

  test.skipIf(!testDatabase)('rejects confirming drift events that need source or decision fixes', async () => {
    await seedSource({
      cards: [sourceCard({
        setId:       'korean/sun-moon-promos',
        cardId:      '097',
        language:    'ko',
        name:        '보스놀이 피카츄',
        englishName: null,
      })],
    });
    const formal = await runProjectionTask({ dryRun: false });
    expect(formal.error?.message).toContain('英文名称');
    const pending = await listPendingDriftEvents(database!);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ type: 'missing_required_data', status: 'pending', cardId: null });

    await expect(confirmDriftEvents(database!, [pending[0]!.id]))
      .rejects.toThrow('无法直接确认');
    const events = await database!.select().from(CardIdentityDriftEvent);
    expect(events[0]).toMatchObject({ status: 'pending' });
  });
});

describe('Pokémon manual content corrections', () => {
  /** Builds one correction draft for all tests. */
  function correctionDraft(overrides: Partial<PokemonContentCorrectionDraft> = {}): PokemonContentCorrectionDraft {
    return {
      sourceSetId:  'english/base-set',
      sourceCardId: '007',
      field:        'text.name',
      value:        'Corrected Squirtle',
      basis:        '官方卡面核对',
      ...overrides,
    };
  }

  test.skipIf(!testDatabase)('creates, updates, toggles and lists corrections with required basis and field validation', async () => {
    const created = await createContentCorrection(database!, correctionDraft({
      sourceSetId:  ' english/base-set ',
      sourceCardId: ' 007 ',
      basis:        '  官方卡面核对  ',
    }));
    expect(created).toMatchObject({
      sourceSetId:  'english/base-set',
      sourceCardId: '007',
      field:        'text.name',
      value:        'Corrected Squirtle',
      basis:        '官方卡面核对',
      enabled:      true,
    });
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBeTruthy();

    await expect(createContentCorrection(database!, correctionDraft({ value: 'Duplicate' })))
      .rejects.toThrow('已有');
    await expect(createContentCorrection(database!, correctionDraft({
      sourceCardId: '008',
      field:        'text.hp',
      value:        '七十',
    }))).rejects.toThrow('HP');
    await expect(createContentCorrection(database!, correctionDraft({
      sourceCardId: '008',
      field:        'text.hp',
      value:        70,
      basis:        '   ',
    }))).rejects.toThrow('依据');
    expect(await database!.select().from(CardContentCorrection)).toHaveLength(1);

    const disabled = await setContentCorrectionEnabled(database!, created.id, false);
    expect(disabled.enabled).toBe(false);

    const updated = await updateContentCorrection(database!, created.id, correctionDraft({
      field: 'card.rarity',
      value: 'Rare Holo',
      basis: '  官方稀有度核对  ',
    }));
    expect(updated).toMatchObject({
      field:   'card.rarity',
      value:   'Rare Holo',
      basis:   '官方稀有度核对',
      enabled: false,
    });

    await expect(updateContentCorrection(database!, created.id, correctionDraft({
      field: 'card.rarity',
      value: 'Rare Holo',
      basis: ' ',
    }))).rejects.toThrow('依据');

    const listed = await listContentCorrections(database!);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id:      created.id,
      field:   'card.rarity',
      value:   'Rare Holo',
      basis:   '官方稀有度核对',
      enabled: false,
    });
    const reenabled = await setContentCorrectionEnabled(database!, created.id, true);
    expect(reenabled.enabled).toBe(true);
  });

  test.skipIf(!testDatabase)('applies effective corrections to projected content and honors disabling', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const [originalBaseline] = await database!.select().from(CardIdentityBaseline);

    const nameCorrection = await createContentCorrection(database!, correctionDraft({
      field: 'text.name',
      value: 'Corrected Squirtle',
    }));
    await createContentCorrection(database!, correctionDraft({
      field: 'card.rarity',
      value: 'Rare Holo',
    }));
    const flavorCorrection = await createContentCorrection(database!, correctionDraft({
      field: 'text.flavor',
      value: 'Corrected flavor.',
    }));

    const applied = await runProjectionTask({ dryRun: false });
    expect(applied.error).toBeNull();
    expect(applied.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    const localizations = await database!.select().from(CardLocalization);
    expect(localizations.find(row => row.locale === 'en')).toMatchObject({ name: 'Corrected Squirtle' });
    const prints = await database!.select().from(PokemonPrint);
    expect(prints).toHaveLength(1);
    expect(prints[0]).toMatchObject({ rarity: 'Rare Holo' });
    expect(prints[0]!.printedText).toMatchObject({
      name:   'Corrected Squirtle',
      flavor: 'Corrected flavor.',
    });
    expect(await database!.select().from(CardIdentityBaseline)).toEqual([originalBaseline]);

    await setContentCorrectionEnabled(database!, nameCorrection.id, false);
    await updateContentCorrection(database!, flavorCorrection.id, correctionDraft({
      field: 'text.flavor',
      value: 'Updated flavor.',
    }));
    const toggled = await runProjectionTask({ dryRun: false });
    expect(toggled.error).toBeNull();
    expect(toggled.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    const localizationsAfter = await database!.select().from(CardLocalization);
    expect(localizationsAfter.find(row => row.locale === 'en')).toMatchObject({ name: 'Squirtle' });
    const printsAfter = await database!.select().from(PokemonPrint);
    expect(printsAfter).toHaveLength(1);
    expect(printsAfter[0]).toMatchObject({ rarity: 'Rare Holo' });
    expect(printsAfter[0]!.printedText).toMatchObject({
      name:   'Squirtle',
      flavor: 'Updated flavor.',
    });
  });

  test.skipIf(!testDatabase)('completes missing printed text manually without a source text row or image', async () => {
    await seedSource({
      cards: [sourceCard()],
    });
    await createContentCorrection(database!, correctionDraft({ field: 'text.name', value: 'Squirtle' }));
    await createContentCorrection(database!, correctionDraft({ field: 'text.hp', value: 70 }));
    await createContentCorrection(database!, correctionDraft({ field: 'text.types', value: ['Water'] }));
    await createContentCorrection(database!, correctionDraft({
      field: 'text.attacks',
      value: [{
        label:  null,
        cost:   ['Water'],
        name:   'Water Gun',
        damage: '20',
        text:   'Attack.',
      }],
    }));
    await createContentCorrection(database!, correctionDraft({ field: 'card.rarity', value: 'Common' }));

    const run = await runProjectionTask({ dryRun: false });
    expect(run.error).toBeNull();
    expect(run.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    expect(await database!.select().from(CardCorpusText)).toHaveLength(0);

    const cards = await database!.select().from(Card);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      kind:      'pokemon',
      hp:        70,
      types:     ['Water'],
      stage:     null,
      retreat:   null,
      abilities: [],
      attacks:   [{ label: null, cost: ['Water'], damage: '20' }],
      weakness:  [],
    });
    expect(cards[0]!.cardId.startsWith('squirtle--')).toBe(true);

    const localizations = await database!.select().from(CardLocalization);
    expect(localizations.find(row => row.locale === 'en')).toMatchObject({
      cardId:  cards[0]!.cardId,
      name:    'Squirtle',
      attacks: [{ name: 'Water Gun', text: 'Attack.' }],
    });

    const prints = await database!.select().from(PokemonPrint);
    expect(prints).toHaveLength(1);
    expect(prints[0]).toMatchObject({ rarity: 'Common' });
    expect(prints[0]!.printedText).toMatchObject({
      name:    'Squirtle',
      hp:      70,
      types:   ['Water'],
      attacks: [{
        label:  null,
        cost:   ['Water'],
        name:   'Water Gun',
        damage: '20',
        text:   'Attack.',
      }],
    });

    const expectedInput = encodePokemonHashInput(buildPokemonHashInput({
      hp:         70,
      types:      ['Water'],
      stage:      null,
      retreat:    null,
      attacks:    [{ cost: ['Water'], damage: '20', name: 'Water Gun' }],
      abilities:  [],
      weakness:   [],
      resistance: [],
    }));
    const [baseline] = await database!.select().from(CardIdentityBaseline);
    expect(baseline).toMatchObject({
      cardId:    cards[0]!.cardId,
      hashInput: expectedInput,
    });
  });

  test.skipIf(!testDatabase)('routes identity-input corrections through drift blocking and confirmation without a silent cardId change', async () => {
    await seedSource({
      cards: [sourceCard()],
      texts: [sourceText()],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const [originalBaseline] = await database!.select().from(CardIdentityBaseline);

    await createContentCorrection(database!, correctionDraft({
      field: 'text.hp',
      value: 80,
      basis: '官方更正卡牌生命值',
    }));

    const preview = await runProjectionTask({ dryRun: true });
    expect(preview.error).toBeNull();
    expect(preview.result?.drift.blocking).toBe(true);
    expect(preview.result?.drift.groups.some(group => group.type === 'identity_input_changed')).toBe(true);
    expect(await database!.select().from(CardIdentityDriftEvent)).toHaveLength(0);
    expect((await database!.select().from(CardIdentityBaseline))[0]).toMatchObject({
      cardId:    originalBaseline!.cardId,
      hashInput: originalBaseline!.hashInput,
    });
    expect((await database!.select().from(Card)).find(row => row.cardId === originalBaseline!.cardId)?.hp)
      .toBe(60);

    const blocked = await runProjectionTask({ dryRun: false });
    expect(blocked.error?.message).toContain('需要人工确认');
    const pending = await listPendingDriftEvents(database!);
    const inputEvent = pending.find(event => (
      event.type === 'identity_input_changed' && event.cardId === originalBaseline!.cardId
    ));
    expect(inputEvent).toBeDefined();
    expect((await database!.select().from(CardIdentityBaseline))[0]).toMatchObject({
      cardId:    originalBaseline!.cardId,
      hashInput: originalBaseline!.hashInput,
    });
    expect((await database!.select().from(Card))
      .find(row => row.cardId === originalBaseline!.cardId)?.deletedAt).toBeNull();

    const confirmation = await confirmDriftEvents(database!, [inputEvent!.id]);
    expect(confirmation.updatedCards).toHaveLength(1);
    expect(confirmation.updatedCards[0]).toMatchObject({
      previousCardId: originalBaseline!.cardId,
      slug:           'squirtle',
      cardIdChanged:  true,
    });
    const confirmedCardId = confirmation.updatedCards[0]!.cardId;
    expect(confirmedCardId).not.toBe(originalBaseline!.cardId);
    const [confirmedBaseline] = await database!.select().from(CardIdentityBaseline);
    expect(confirmedBaseline).toMatchObject({ cardId: confirmedCardId });
    expect(confirmedBaseline!.hashInput).not.toBe(originalBaseline!.hashInput);

    const resolved = await runProjectionTask({ dryRun: false });
    expect(resolved.error).toBeNull();
    expect(resolved.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    expect(resolved.result?.cards).toMatchObject({ inserted: 1, updated: 0, deleted: 1 });
    const cardsAfter = await database!.select().from(Card);
    expect(cardsAfter.find(card => card.cardId === confirmedCardId)).toMatchObject({
      hp:        80,
      deletedAt: null,
    });
    expect(cardsAfter.find(card => card.cardId === originalBaseline!.cardId)?.deletedAt).not.toBeNull();
    const mappings = await database!.select().from(CardSourceMapping);
    expect(mappings).toHaveLength(1);
    expect(mappings[0]).toMatchObject({ cardId: confirmedCardId, active: true });

    const repeat = await runProjectionTask({ dryRun: false });
    expect(repeat.error).toBeNull();
    expect(repeat.result?.drift).toEqual({ blocking: false, total: 0, groups: [] });
    expect(repeat.result?.cards).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 1 });
  });

  test('does not add a desktop editing page for manual content corrections', () => {
    const pagesRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../../../src/pages/pokemon');
    expect(existsSync(pagesRoot)).toBe(true);
    expect(existsSync(join(pagesRoot, 'content-corrections'))).toBe(false);
    expect(existsSync(join(pagesRoot, 'content-corrections/index.vue'))).toBe(false);
  });
});

describe('Pokémon card ambit decisions', () => {
  test.skipIf(!testDatabase)('maintains ambit decisions and projects only affected card rows', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '004', name: 'Charmander', englishName: 'Charmander' }),
      ],
      texts: [
        sourceText({ cardId: '007', name: 'Squirtle' }),
        sourceText({ cardId: '004', name: 'Charmander' }),
      ],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();

    const cards = await database!.select().from(Card);
    expect(cards).toHaveLength(2);
    expect(cards.every(card => card.ambit === 'primary')).toBe(true);
    const mappings = await database!.select().from(CardSourceMapping);
    const squirtleCardId = mappings.find(row => row.sourceCardId === '007')!.cardId;
    const charmanderCardId = mappings.find(row => row.sourceCardId === '004')!.cardId;
    const charmanderBefore = cards.find(card => card.cardId === charmanderCardId)!;

    await expect(createAmbitDecision(database!, {
      cardId:     squirtleCardId,
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'full',
      enabled:    true,
      note:       null,
    })).rejects.toThrow('决定目标只能填写卡牌标识或来源卡，不能同时填写。');
    await expect(createAmbitDecision(database!, {
      cardId:     squirtleCardId,
      sourceKeys: null,
      value:      'additional' as PokemonAmbitDecisionDraft['value'],
      enabled:    true,
      note:       null,
    })).rejects.toThrow('收录范围只能设置为常规或全部。');

    const created = await createAmbitDecision(database!, {
      cardId:     squirtleCardId,
      sourceKeys: null,
      value:      'full',
      enabled:    true,
      note:       ' 奖品卡 ',
    });
    expect(created).toMatchObject({
      cardId:     squirtleCardId,
      sourceKeys: null,
      value:      'full',
      enabled:    true,
      note:       '奖品卡',
    });
    expect(await listAmbitDecisions(database!)).toHaveLength(1);

    const applied = await runProjectionTask({ dryRun: false });
    expect(applied.error).toBeNull();
    expect(applied.result?.cards).toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 1 });
    const cardsAfterApply = await database!.select().from(Card);
    expect(cardsAfterApply.find(card => card.cardId === squirtleCardId)?.ambit).toBe('full');
    expect(cardsAfterApply.find(card => card.cardId === charmanderCardId)).toMatchObject({
      ambit:     'primary',
      updatedAt: charmanderBefore.updatedAt,
    });

    const squirtleAfterApply = cardsAfterApply.find(card => card.cardId === squirtleCardId)!;
    const unchanged = await runProjectionTask({ dryRun: false });
    expect(unchanged.error).toBeNull();
    expect(unchanged.result?.cards).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 2 });
    expect((await database!.select().from(Card)).find(card => card.cardId === squirtleCardId)!.updatedAt)
      .toEqual(squirtleAfterApply.updatedAt);

    const updated = await updateAmbitDecision(database!, created.id, {
      cardId:     null,
      sourceKeys: [{ setId: ' english/base-set ', cardId: ' 004 ' }],
      value:      'full',
      enabled:    true,
      note:       '按来源卡指定',
    });
    expect(updated).toMatchObject({
      cardId:     null,
      sourceKeys: [{ setId: 'english/base-set', cardId: '004' }],
      value:      'full',
      enabled:    true,
      note:       '按来源卡指定',
    });

    const moved = await runProjectionTask({ dryRun: false });
    expect(moved.error).toBeNull();
    expect(moved.result?.cards).toEqual({ inserted: 0, updated: 2, deleted: 0, unchanged: 0 });
    const cardsAfterMove = await database!.select().from(Card);
    expect(cardsAfterMove.find(card => card.cardId === squirtleCardId)?.ambit).toBe('primary');
    expect(cardsAfterMove.find(card => card.cardId === charmanderCardId)?.ambit).toBe('full');

    const disabled = await setAmbitDecisionEnabled(database!, created.id, false);
    expect(disabled.enabled).toBe(false);
    const restored = await runProjectionTask({ dryRun: false });
    expect(restored.error).toBeNull();
    expect(restored.result?.cards).toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 1 });
    expect((await database!.select().from(Card)).every(card => card.ambit === 'primary')).toBe(true);

    await setAmbitDecisionEnabled(database!, created.id, true);
    const reenabled = await runProjectionTask({ dryRun: false });
    expect(reenabled.error).toBeNull();
    expect(reenabled.result?.cards).toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 1 });
    expect((await database!.select().from(Card)).find(card => card.cardId === charmanderCardId)?.ambit)
      .toBe('full');

    await deleteAmbitDecision(database!, created.id);
    expect(await listAmbitDecisions(database!)).toEqual([]);
    const afterDelete = await runProjectionTask({ dryRun: false });
    expect(afterDelete.error).toBeNull();
    expect(afterDelete.result?.cards).toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 1 });
    expect((await database!.select().from(Card)).find(card => card.cardId === charmanderCardId)?.ambit)
      .toBe('primary');
    await expect(deleteAmbitDecision(database!, created.id)).rejects.toThrow('收录范围决定不存在。');
  });

  test.skipIf(!testDatabase)('reports invalid and conflicting targets as pending drift instead of ignoring them', async () => {
    await seedSource({
      cards: [
        sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' }),
        sourceCard({ cardId: '004', name: 'Charmander', englishName: 'Charmander' }),
      ],
      texts: [
        sourceText({ cardId: '007', name: 'Squirtle' }),
        sourceText({ cardId: '004', name: 'Charmander' }),
      ],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();

    const missingCard = await createAmbitDecision(database!, {
      cardId:     'missing--card',
      sourceKeys: null,
      value:      'full',
      enabled:    true,
      note:       null,
    });
    const missingRun = await runProjectionTask({ dryRun: false });
    expect(missingRun.error).not.toBeNull();
    expect(missingRun.error!.message).toContain('收录范围决定无法应用');
    expect(missingRun.error!.message).toContain('收录范围决定指定的卡牌不存在：missing--card。');
    const missingEvents = await listPendingDriftEvents(database!);
    expect(missingEvents).toHaveLength(1);
    expect(missingEvents[0]).toMatchObject({ type: 'manual_decision_invalid', status: 'pending' });
    expect(missingEvents[0]!.message).toContain('指定的卡牌不存在');

    await setAmbitDecisionEnabled(database!, missingCard.id, false);
    const spanning = await createAmbitDecision(database!, {
      cardId:     null,
      sourceKeys: [
        { setId: 'english/base-set', cardId: '007' },
        { setId: 'english/base-set', cardId: '004' },
      ],
      value:   'full',
      enabled: true,
      note:    null,
    });
    const spanningRun = await runProjectionTask({ dryRun: false });
    expect(spanningRun.error).not.toBeNull();
    expect(spanningRun.error!.message).toContain('多张不同卡牌');
    expect((await listPendingDriftEvents(database!)).some(event => event.message.includes('多张不同卡牌')))
      .toBe(true);

    await setAmbitDecisionEnabled(database!, spanning.id, false);
    await createAmbitDecision(database!, {
      cardId:     null,
      sourceKeys: [{ setId: 'english/base-set', cardId: '999' }],
      value:      'full',
      enabled:    true,
      note:       null,
    });
    const missingSourceRun = await runProjectionTask({ dryRun: false });
    expect(missingSourceRun.error).not.toBeNull();
    expect(missingSourceRun.error!.message).toContain('引用的来源卡不存在：english/base-set/999');

    await setAmbitDecisionEnabled(database!, missingCard.id, false);
    await createAmbitDecision(database!, {
      cardId:     'missing--other',
      sourceKeys: null,
      value:      'primary',
      enabled:    false,
      note:       null,
    });
    const disabledOnly = await listAmbitDecisions(database!);
    for (const decision of disabledOnly) {
      if (decision.enabled) {
        await setAmbitDecisionEnabled(database!, decision.id, false);
      }
    }
    const recovered = await runProjectionTask({ dryRun: false });
    expect(recovered.error).toBeNull();
    expect(recovered.result?.cards).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 2 });
    expect(await listPendingDriftEvents(database!)).toEqual([]);
  });

  test.skipIf(!testDatabase)('reports conflicting values for one card and ignores disabled decisions', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' })],
      texts: [sourceText({ cardId: '007', name: 'Squirtle' })],
    });
    const initial = await runProjectionTask({ dryRun: false });
    expect(initial.error).toBeNull();
    const cardId = (await database!.select().from(Card))[0]!.cardId;

    await createAmbitDecision(database!, {
      cardId,
      sourceKeys: null,
      value:      'full',
      enabled:    true,
      note:       null,
    });
    const conflicting = await createAmbitDecision(database!, {
      cardId:     null,
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'primary',
      enabled:    true,
      note:       null,
    });
    const conflictRun = await runProjectionTask({ dryRun: false });
    expect(conflictRun.error).not.toBeNull();
    expect(conflictRun.error!.message).toContain('收录范围决定互相冲突');
    expect(conflictRun.error!.message).toContain('常规');
    expect(conflictRun.error!.message).toContain('全部');

    await setAmbitDecisionEnabled(database!, conflicting.id, false);
    const applied = await runProjectionTask({ dryRun: false });
    expect(applied.error).toBeNull();
    expect((await database!.select().from(Card))[0]!.ambit).toBe('full');
    expect(await listPendingDriftEvents(database!)).toEqual([]);
  });

  test.skipIf(!testDatabase)('rejects unreadable ambit decision rows during computation', async () => {
    await seedSource({
      cards: [sourceCard({ cardId: '007', name: 'Squirtle', englishName: 'Squirtle' })],
      texts: [sourceText({ cardId: '007', name: 'Squirtle' })],
    });
    const source = await loadSourceRows(database!);
    const state = await loadProjectionState(database!);
    const base = {
      ...source,
      mappings:    state.mappings,
      identities:  state.identities,
      decisions:   state.decisions,
      corrections: state.corrections,
    };

    expect(() => computeProjection({
      ...base,
      ambitDecisions: [{
        id:         '11111111-1111-4111-8111-111111111111',
        cardId:     'squirtle--aaaa',
        sourceKeys: null,
        value:      'additional',
        enabled:    true,
        note:       null,
      }],
    })).toThrow('收录范围决定只能设置为常规或全部。');

    expect(() => computeProjection({
      ...base,
      ambitDecisions: [{
        id:         '22222222-2222-4222-8222-222222222222',
        cardId:     'squirtle--aaaa',
        sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
        value:      'full',
        enabled:    true,
        note:       null,
      }],
    })).toThrow('收录范围决定必须且只能指定卡牌或来源卡中的一种目标。');

    expect(() => computeProjection({
      ...base,
      ambitDecisions: [{
        id:         '33333333-3333-4333-8333-333333333333',
        cardId:     null,
        sourceKeys: [{ setId: '', cardId: '007' }],
        value:      'full',
        enabled:    true,
        note:       null,
      }],
    })).toThrow('收录范围决定的来源卡内容无法识别。');
  });
});
