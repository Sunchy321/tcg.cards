import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import { Card, CardLocalization } from '@tcg-cards/db/schema/shared/pokemon/card';
import { Print } from '@tcg-cards/db/schema/shared/pokemon/print';
import { Set as PokemonSet, SetLocalization } from '@tcg-cards/db/schema/shared/pokemon/set';
import {
  SearchCard,
  SearchCardAttack,
  SearchCardCandidatePrint,
  SearchCardLocalization,
  SearchCardLocalizationMove,
  SearchCardLocalizationText,
  SearchCardModifier,
  SearchCost,
} from '@tcg-cards/db/schema/shared/pokemon/search';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';

import {
  projectPokemonSearchAttacks,
  projectPokemonSearchCandidatePrint,
  projectPokemonSearchCard,
  projectPokemonSearchCost,
  projectPokemonSearchLocalization,
  projectPokemonSearchModifiers,
  rebuildPokemonSearchData,
} from './search-data';

type DomainCard = typeof Card.$inferSelect;
type DomainCardLocalization = typeof CardLocalization.$inferSelect;
type DomainPrint = typeof Print.$inferSelect;
type DomainSet = typeof PokemonSet.$inferSelect;
type DomainSetLocalization = typeof SetLocalization.$inferSelect;

/** Builds one complete domain card fixture with deterministic defaults. */
function card(overrides: Partial<DomainCard> = {}): DomainCard {
  return {
    cardId:     'card-a',
    ambit:      'primary',
    kind:       'pokemon',
    subtype:    'Basic',
    markers:    ['Tera'],
    stage:      'Basic',
    level:      0,
    hp:         60,
    types:      ['Lightning'],
    abilities:  [],
    attacks:    [],
    weakness:   [],
    resistance: [],
    retreat:    1,
    createdAt:  new Date(0),
    updatedAt:  new Date(0),
    deletedAt:  null,
    ...overrides,
  };
}

/** Builds one complete localization fixture with deterministic defaults. */
function localization(overrides: Partial<DomainCardLocalization> = {}): DomainCardLocalization {
  return {
    cardId:      'card-a',
    locale:      'en',
    name:        'Alpha',
    rubyName:    'Alpha Ruby',
    evolvesFrom: 'Beta',
    abilities:   [],
    attacks:     [],
    effect:      [],
    rules:       [],
    createdAt:   new Date(0),
    updatedAt:   new Date(0),
    deletedAt:   null,
    ...overrides,
  };
}

/** Builds one complete print fixture with deterministic defaults. */
function print(overrides: Partial<DomainPrint> = {}): DomainPrint {
  return {
    cardId:         'card-a',
    set:            'english/test-set',
    number:         '001/010',
    lang:           'en',
    releaseDate:    '2024-01-01',
    rarity:         'Common',
    regulationMark: 'G',
    stamp:          null,
    edition:        null,
    editionMark:    null,
    material:       null,
    errorState:     null,
    serialCode:     null,
    printRun:       null,
    eReaderStrip:   null,
    artists:        [],
    illustrationId: null,
    species:        [],
    printedText:    null,
    counterparts:   [],
    finishes:       [],
    image:          null,
    finishImages:   {},
    imageResources: {
      defaultKey:        null,
      finishKeys:        {},
      defaultDimensions: null,
      finishDimensions:  {},
    },
    pieceGroupId:  null,
    pieceFormat:   null,
    piecePosition: null,
    createdAt:     new Date(0),
    updatedAt:     new Date(0),
    deletedAt:     null,
    ...overrides,
  };
}

/** Builds one complete set fixture with deterministic defaults. */
function setRow(overrides: Partial<DomainSet> = {}): DomainSet {
  return {
    setId:       'english/test-set',
    code:        'TST',
    type:        'core',
    name:        'Test Set',
    printedSize: null,
    releaseDate: '2024-01-01',
    langs:       ['en'],
    boosters:    null,
    createdAt:   new Date(0),
    updatedAt:   new Date(0),
    deletedAt:   null,
    ...overrides,
  };
}

/** Builds one complete set localization fixture with deterministic defaults. */
function setLocalization(overrides: Partial<DomainSetLocalization> = {}): DomainSetLocalization {
  return {
    setId:     'english/test-set',
    lang:      'en',
    name:      'Test Set',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    deletedAt: null,
    ...overrides,
  };
}

describe('Pokémon search projection helpers', () => {
  test('projects card facts, retreat variants, and print languages', () => {
    expect(projectPokemonSearchCard(card({ retreat: 0 }), [{ lang: 'ja' }, { lang: 'en' }])).toEqual({
      cardId:      'card-a',
      ambit:       'primary',
      kind:        'pokemon',
      subtype:     'Basic',
      markers:     ['Tera'],
      stage:       'Basic',
      level:       0,
      hp:          60,
      types:       ['Lightning'],
      retreat:     0,
      retreatCost: '{0}',
      printLangs:  ['en', 'ja'],
    });

    expect(projectPokemonSearchCard(card({ retreat: 3 }), []).retreatCost).toBe('{C}{C}{C}');
    expect(projectPokemonSearchCard(card({ retreat: null }), []).retreatCost).toBeNull();

    const trainer = projectPokemonSearchCard(
      card({ kind: 'trainer', subtype: 'Supporter', retreat: 0 }),
      [{ lang: 'en' }],
    );
    expect(trainer.retreat).toBe(0);
    expect(trainer.retreatCost).toBeNull();
  });

  test('projects normalized attack costs, free attacks, unknown symbols, and damage terms', () => {
    const rows = projectPokemonSearchAttacks(card({
      attacks: [
        { label: null, cost: ['Fire', 'Colorless'], damage: '30+' },
        { label: null, cost: [], damage: null },
        { label: null, cost: ['[free]'], damage: '?' },
        { label: null, cost: ['0'], damage: '30×' },
        { label: null, cost: ['{X}', 'r'], damage: '100−' },
      ],
    }));

    expect(rows).toEqual([
      { cardId: 'card-a', position: 0, cost: '{R}{C}', damage: '30+', damageValue: 30, damageModifier: '+' },
      { cardId: 'card-a', position: 1, cost: '{0}', damage: null, damageValue: null, damageModifier: null },
      { cardId: 'card-a', position: 2, cost: '{0}', damage: '?', damageValue: null, damageModifier: null },
      { cardId: 'card-a', position: 3, cost: '{0}', damage: '30×', damageValue: 30, damageModifier: '×' },
      { cardId: 'card-a', position: 4, cost: '{X}{R}', damage: '100−', damageValue: 100, damageModifier: '-' },
    ]);
  });

  test('projects dual weaknesses and resistances into normalized dimensions', () => {
    const rows = projectPokemonSearchModifiers(card({
      weakness: [
        { type: 'Fire', value: '×2' },
        { type: 'Grass', value: '＋30' },
        { type: 'Fighting', value: '20' },
        { type: 'Water', value: 'x2\n×2' },
      ],
      resistance: [
        { type: 'Fighting', value: '-30' },
        { type: 'Water', value: '-20.0' },
        { type: 'Grass', value: '20' },
        { type: 'Dragon', value: '' },
        { type: 'Metal', value: 'mystery' },
      ],
    }));

    expect(rows).toEqual([
      { cardId: 'card-a', kind: 'weakness', position: 0, type: 'R', valueKind: '×', valueText: '×2', valueAmount: 2 },
      { cardId: 'card-a', kind: 'weakness', position: 1, type: 'G', valueKind: '+', valueText: '+30', valueAmount: 30 },
      { cardId: 'card-a', kind: 'weakness', position: 2, type: 'F', valueKind: '+', valueText: '+20', valueAmount: 20 },
      { cardId: 'card-a', kind: 'weakness', position: 3, type: 'W', valueKind: '×', valueText: '×2', valueAmount: 2 },
      { cardId: 'card-a', kind: 'resistance', position: 0, type: 'F', valueKind: '-', valueText: '-30', valueAmount: 30 },
      { cardId: 'card-a', kind: 'resistance', position: 1, type: 'W', valueKind: '-', valueText: '-20', valueAmount: 20 },
      { cardId: 'card-a', kind: 'resistance', position: 2, type: 'G', valueKind: '-', valueText: '-20', valueAmount: 20 },
      { cardId: 'card-a', kind: 'resistance', position: 3, type: 'N', valueKind: null, valueText: '', valueAmount: null },
      { cardId: 'card-a', kind: 'resistance', position: 4, type: 'M', valueKind: null, valueText: 'mystery', valueAmount: null },
    ]);
  });

  test('keeps one localization record together across moves and text rows', () => {
    const projected = projectPokemonSearchLocalization(localization({
      locale:    'ja',
      attacks:   [{ name: 'でんげき', text: 'attack body' }],
      abilities: [{ name: 'とくせい', text: null }, { name: 'ふたつめ', text: 'ability body' }],
      effect:    ['line one', 'line two'],
      rules:     [{ label: 'Rule', text: 'rule body' }],
    }));

    expect(projected.localization).toEqual({
      cardId:      'card-a',
      locale:      'ja',
      name:        'Alpha',
      rubyName:    'Alpha Ruby',
      evolvesFrom: 'Beta',
    });
    expect(projected.moves).toEqual([
      { cardId: 'card-a', locale: 'ja', kind: 'attack', position: 0, name: 'でんげき', text: 'attack body' },
      { cardId: 'card-a', locale: 'ja', kind: 'ability', position: 0, name: 'とくせい', text: null },
      { cardId: 'card-a', locale: 'ja', kind: 'ability', position: 1, name: 'ふたつめ', text: 'ability body' },
    ]);
    expect(projected.texts).toEqual([
      { cardId: 'card-a', locale: 'ja', kind: 'effect', position: 0, label: null, text: 'line one' },
      { cardId: 'card-a', locale: 'ja', kind: 'effect', position: 1, label: null, text: 'line two' },
      { cardId: 'card-a', locale: 'ja', kind: 'rule', position: 0, label: 'Rule', text: 'rule body' },
    ]);
  });

  test('projects candidate print summaries with localized set names and image fallback', () => {
    const localized = [
      setLocalization({ lang: 'en', name: 'Test Set' }),
      setLocalization({ lang: 'ja', name: 'テストセット' }),
    ];
    const sourcePrint = print({
      regulationMark: 'H',
      pieceFormat:    'legend',
      imageResources: {
        defaultKey:        'aa/image.avif',
        finishKeys:        {},
        defaultDimensions: { width: 600, height: 840 },
        finishDimensions:  {},
      },
    });

    expect(projectPokemonSearchCandidatePrint('card-a', 'ja', sourcePrint, setRow(), localized)).toEqual({
      cardId:         'card-a',
      requestLocale:  'ja',
      set:            'english/test-set',
      setCode:        'TST',
      setName:        'テストセット',
      number:         '001/010',
      lang:           'en',
      rarity:         'Common',
      regulationMark: 'H',
      stamp:          null,
      edition:        null,
      releaseDate:    '2024-01-01',
      pieceFormat:    'legend',
      imageKey:       'aa/image.avif',
      imageWidth:     600,
      imageHeight:    840,
    });

    const missingImage = projectPokemonSearchCandidatePrint('card-a', 'en', print(), undefined, []);
    expect(missingImage.setName).toBeNull();
    expect(missingImage.setCode).toBeNull();
    expect(missingImage.imageKey).toBeNull();
    expect(missingImage.imageWidth).toBeNull();
    expect(missingImage.imageHeight).toBeNull();

    const incompleteImage = projectPokemonSearchCandidatePrint('card-a', 'en', print({
      imageResources: {
        defaultKey:        'aa/image.avif',
        finishKeys:        {},
        defaultDimensions: null,
        finishDimensions:  {},
      },
    }), setRow(), localized);
    expect(incompleteImage.imageKey).toBeNull();
    expect(incompleteImage.imageWidth).toBeNull();
    expect(incompleteImage.imageHeight).toBeNull();
  });

  test('projects cost dictionary tokens, fixed counts, and unknown specials', () => {
    expect(projectPokemonSearchCost('{R}{C}{X}{C}{X}', ['R', 'C', 'X', 'C', 'X'])).toEqual({
      cost:     '{R}{C}{X}{C}{X}',
      tokens:   ['R', 'C', 'X', 'C', 'X'],
      g:        0,
      r:        1,
      w:        0,
      l:        0,
      p:        0,
      f:        0,
      d:        0,
      m:        0,
      y:        0,
      n:        0,
      c:        2,
      specials: ['X', 'X'],
    });

    expect(projectPokemonSearchCost('{0}', ['0'])).toMatchObject({
      tokens:   ['0'],
      r:        0,
      c:        0,
      specials: ['0'],
    });
  });
});

const connectionString = process.env.PTCG_SEARCH_TEST_DATABASE_URL
  ?? process.env.PTCG_PROJECTION_TEST_DATABASE_URL;
const describePostgres = connectionString == null ? describe.skip : describe;
const database = connectionString == null ? null : createDb(connectionString);

const cleanTables = `TRUNCATE
  pokemon.search_costs,
  pokemon.search_card_candidate_prints,
  pokemon.search_card_localization_texts,
  pokemon.search_card_localization_moves,
  pokemon.search_card_localizations,
  pokemon.search_card_modifiers,
  pokemon.search_card_attacks,
  pokemon.search_cards,
  pokemon.set_localizations,
  pokemon.sets,
  pokemon.prints,
  pokemon.card_localizations,
  pokemon.cards,
  public.search_publication_metadata
  CASCADE`;

/** Seeds a representative Pokémon domain fixture for projection rebuild checks. */
async function seedProjectionDomain() {
  const db = database!;
  await db.insert(PokemonSet).values([
    setRow(),
    setRow({ setId: 'japanese/test-set', code: 'JP-TST', name: 'Japanese Test Set', langs: ['ja'] }),
  ]);
  await db.insert(SetLocalization).values([
    setLocalization(),
    setLocalization({ setId: 'japanese/test-set', lang: 'ja', name: 'テストセット' }),
    setLocalization({ setId: 'japanese/test-set', lang: 'en', name: 'Japanese Test Set' }),
  ]);

  await db.insert(Card).values([
    card({
      cardId:  'dual-card',
      attacks: [
        { label: null, cost: ['Fire', 'Colorless'], damage: '30+' },
        { label: null, cost: [], damage: null },
      ],
      weakness: [
        { type: 'Fire', value: '×2' },
        { type: 'Water', value: '×2' },
      ],
      resistance: [
        { type: 'Fighting', value: '-30' },
        { type: 'Psychic', value: '-30' },
      ],
      retreat: 2,
    }),
    card({
      cardId:  'free-card',
      kind:    'trainer',
      subtype: 'Supporter',
      retreat: 0,
      attacks: [{ label: null, cost: ['[free]'], damage: '10×' }],
    }),
    card({
      cardId:  'removed-later',
      kind:    'energy',
      subtype: 'Special Energy',
      retreat: null,
      attacks: [],
    }),
  ]);

  await db.insert(CardLocalization).values([
    localization({
      cardId:  'dual-card',
      locale:  'en',
      name:    'Dual Card',
      attacks: [
        { name: 'Flame Rush', text: 'english attack body' },
        { name: 'Free Hit', text: null },
      ],
      effect: ['english effect'],
      rules:  [{ label: 'Rule', text: 'english rule' }],
    }),
    localization({
      cardId:    'dual-card',
      locale:    'ja',
      name:      'デュアル',
      attacks:   [{ name: 'フレイム', text: 'japanese attack body' }],
      abilities: [{ name: 'エナジー', text: 'japanese ability body' }],
      effect:    ['japanese effect'],
    }),
    localization({ cardId: 'free-card', locale: 'en', name: 'Free Card' }),
    localization({ cardId: 'removed-later', locale: 'en', name: 'Removed Later' }),
  ]);

  const emptyResources = {
    defaultKey:        null,
    finishKeys:        {},
    defaultDimensions: null,
    finishDimensions:  {},
  };
  await db.insert(Print).values([
    print({
      cardId:         'dual-card',
      set:            'english/test-set',
      number:         '001/010',
      lang:           'en',
      releaseDate:    '2024-02-01',
      regulationMark: 'G',
      imageResources: {
        ...emptyResources,
        defaultKey:        'aa/dual.avif',
        defaultDimensions: { width: 600, height: 840 },
      },
    }),
    print({
      cardId:         'dual-card',
      set:            'japanese/test-set',
      number:         '001/010',
      lang:           'ja',
      releaseDate:    '2023-06-01',
      rarity:         'Illustration Rare',
      stamp:          'play_pokemon_stamp',
      imageResources: emptyResources,
    }),
    print({
      cardId:         'free-card',
      set:            'english/test-set',
      number:         '002/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      regulationMark: 'H',
      imageResources: emptyResources,
    }),
  ]);
}

beforeEach(async () => {
  if (database == null) {
    return;
  }

  await assertDisposableTestDatabase(database);
  await database.$client.unsafe(cleanTables);
  await seedProjectionDomain();
});

afterAll(async () => {
  if (database != null) {
    await database.$client.end({ timeout: 1 });
  }
});

describePostgres('Pokémon search projection rebuild', () => {
  test('rebuilds projection rows, metadata, candidates, costs, and stays idempotent', async () => {
    const first = await rebuildPokemonSearchData(database!);
    const [metadata] = await database!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(metadata).toMatchObject({
      game:            'pokemon',
      dataVersion:     first.dataVersion,
      pgFingerprint:   first.dataVersion,
      releaseHash:     null,
      schemaVersion:   1,
      ready:           true,
      plannerMetadata: {},
    });

    const cards = await database!.select().from(SearchCard)
      .where(isNull(SearchCard.deletedAt))
      .orderBy(SearchCard.cardId);
    expect(cards.map(row => row.cardId)).toEqual(['dual-card', 'free-card', 'removed-later']);
    expect(cards.find(row => row.cardId === 'dual-card')).toMatchObject({
      printLangs:  ['en', 'ja'],
      retreat:     2,
      retreatCost: '{C}{C}',
    });
    expect(cards.find(row => row.cardId === 'free-card')).toMatchObject({
      retreat:     0,
      retreatCost: null,
    });

    const attacks = await database!.select().from(SearchCardAttack).orderBy(SearchCardAttack.cardId, SearchCardAttack.position);
    expect(attacks).toEqual([
      expect.objectContaining({ cardId: 'dual-card', position: 0, cost: '{R}{C}', damage: '30+', damageValue: 30, damageModifier: '+' }),
      expect.objectContaining({ cardId: 'dual-card', position: 1, cost: '{0}', damage: null, damageValue: null, damageModifier: null }),
      expect.objectContaining({ cardId: 'free-card', position: 0, cost: '{0}', damage: '10×', damageValue: 10, damageModifier: '×' }),
    ]);

    const modifiers = await database!.select().from(SearchCardModifier).orderBy(
      SearchCardModifier.cardId,
      SearchCardModifier.kind,
      SearchCardModifier.position,
    );
    expect(modifiers.filter(row => row.cardId === 'dual-card')).toEqual([
      expect.objectContaining({ kind: 'resistance', position: 0, type: 'F', valueKind: '-', valueAmount: 30 }),
      expect.objectContaining({ kind: 'resistance', position: 1, type: 'P', valueKind: '-', valueAmount: 30 }),
      expect.objectContaining({ kind: 'weakness', position: 0, type: 'R', valueKind: '×', valueAmount: 2 }),
      expect.objectContaining({ kind: 'weakness', position: 1, type: 'W', valueKind: '×', valueAmount: 2 }),
    ]);

    const localizations = await database!.select().from(SearchCardLocalization)
      .where(isNull(SearchCardLocalization.deletedAt));
    expect(localizations.map(row => `${row.cardId}:${row.locale}`).sort()).toEqual([
      'dual-card:en',
      'dual-card:ja',
      'free-card:en',
      'removed-later:en',
    ]);

    const moves = await database!.select().from(SearchCardLocalizationMove)
      .where(and(eq(SearchCardLocalizationMove.cardId, 'dual-card')));
    expect(moves.map(row => `${row.locale}:${row.kind}:${row.position}:${row.name}`).sort()).toEqual([
      'en:attack:0:Flame Rush',
      'en:attack:1:Free Hit',
      'ja:ability:0:エナジー',
      'ja:attack:0:フレイム',
    ]);

    const texts = await database!.select().from(SearchCardLocalizationText)
      .where(eq(SearchCardLocalizationText.cardId, 'dual-card'));
    expect(texts.map(row => `${row.locale}:${row.kind}:${row.position}:${row.text}`).sort()).toEqual([
      'en:effect:0:english effect',
      'en:rule:0:english rule',
      'ja:effect:0:japanese effect',
    ]);

    const candidates = await database!.select().from(SearchCardCandidatePrint)
      .where(and(eq(SearchCardCandidatePrint.cardId, 'dual-card'), isNull(SearchCardCandidatePrint.deletedAt)));
    expect(candidates).toHaveLength(16);
    expect(candidates.find(row => row.requestLocale === 'en')).toMatchObject({
      set:         'english/test-set',
      setCode:     'TST',
      setName:     'Test Set',
      lang:        'en',
      number:      '001/010',
      imageKey:    'aa/dual.avif',
      imageWidth:  600,
      imageHeight: 840,
    });
    expect(candidates.find(row => row.requestLocale === 'ja')).toMatchObject({
      set:         'japanese/test-set',
      setCode:     'JP-TST',
      setName:     'テストセット',
      lang:        'ja',
      number:      '001/010',
      rarity:      'Illustration Rare',
      stamp:       'play_pokemon_stamp',
      imageKey:    null,
      imageWidth:  null,
      imageHeight: null,
    });

    const costs = await database!.select().from(SearchCost).where(isNull(SearchCost.deletedAt))
      .orderBy(SearchCost.cost);
    expect(costs.map(row => row.cost)).toEqual(['{0}', '{C}{C}', '{R}{C}']);
    expect(costs.find(row => row.cost === '{R}{C}')).toMatchObject({ tokens: ['R', 'C'], r: 1, c: 1, specials: [] });
    expect(costs.find(row => row.cost === '{0}')).toMatchObject({ tokens: ['0'], r: 0, c: 0, specials: ['0'] });

    const second = await rebuildPokemonSearchData(database!);
    expect(second.dataVersion).toBe(first.dataVersion);

    const activeCardCount = await database!.select().from(SearchCard).where(isNull(SearchCard.deletedAt));
    expect(activeCardCount).toHaveLength(3);
    const activeCandidateCount = await database!.select().from(SearchCardCandidatePrint)
      .where(isNull(SearchCardCandidatePrint.deletedAt));
    expect(activeCandidateCount).toHaveLength(32);

    // Deleting a domain card retires its projected card, child rows, and candidates.
    await database!.update(Card).set({ deletedAt: new Date() }).where(eq(Card.cardId, 'removed-later'));
    const third = await rebuildPokemonSearchData(database!);
    expect(third.dataVersion).not.toBe(first.dataVersion);

    const remainingCards = await database!.select().from(SearchCard).where(isNull(SearchCard.deletedAt));
    expect(remainingCards.map(row => row.cardId).sort()).toEqual(['dual-card', 'free-card']);
    const remainingLocalizations = await database!.select().from(SearchCardLocalization)
      .where(isNull(SearchCardLocalization.deletedAt));
    expect(remainingLocalizations.some(row => row.cardId === 'removed-later')).toBe(false);
    const remainingCandidates = await database!.select().from(SearchCardCandidatePrint)
      .where(isNull(SearchCardCandidatePrint.deletedAt));
    expect(remainingCandidates.some(row => row.cardId === 'removed-later')).toBe(false);
  }, 30_000);
});
