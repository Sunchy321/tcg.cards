import { expect, test } from 'bun:test';

import {
  buildPokemonPublishPlan,
  type PokemonPublishPlan,
  type PokemonPublishSnapshot,
} from './publish';

const timestamp = new Date('2026-12-20T00:00:00.000Z');

/** Builds an empty Pokémon domain snapshot with overrides. */
function makeSnapshot(parts: Partial<PokemonPublishSnapshot> = {}): PokemonPublishSnapshot {
  return {
    cards:                [],
    cardLocalizations:    [],
    prints:               [],
    sets:                 [],
    setLocalizations:     [],
    species:              [],
    speciesForms:         [],
    speciesLocalizations: [],
    ...parts,
  };
}

/** Builds one card fixture with deterministic values. */
function card(cardId = 'card-a', extra: Record<string, unknown> = {}) {
  return {
    cardId,
    ambit:      'primary',
    kind:       'pokemon',
    subtype:    null,
    markers:    [],
    stage:      'basic',
    level:      null,
    hp:         60,
    types:      ['R'],
    abilities:  [],
    attacks:    [],
    weakness:   [],
    resistance: [],
    retreat:    1,
    createdAt:  timestamp,
    updatedAt:  timestamp,
    deletedAt:  null,
    ...extra,
  };
}

/** Builds one card-localization fixture with deterministic values. */
function cardLocalization(cardId = 'card-a', locale = 'en', name = 'Charmander') {
  return {
    cardId,
    locale,
    name,
    rubyName:    null,
    evolvesFrom: null,
    abilities:   [],
    attacks:     [],
    effect:      [],
    rules:       [],
    createdAt:   timestamp,
    updatedAt:   timestamp,
    deletedAt:   null,
  };
}

/** Builds one set fixture with deterministic values. */
function set(setId = 'english/base') {
  return {
    setId,
    code:        'BASE',
    type:        'main',
    name:        'Base Set',
    printedSize: 102,
    releaseDate: '1999-01-09',
    langs:       ['en'],
    boosters:    null,
    createdAt:   timestamp,
    updatedAt:   timestamp,
    deletedAt:   null,
  };
}

/** Builds one set-localization fixture with deterministic values. */
function setLocalization(setId = 'english/base', lang = 'en', name = 'Base Set') {
  return {
    setId,
    lang,
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
  };
}

/** Builds one species fixture with deterministic values. */
function species(dex = 4) {
  return {
    dex,
    name:       'Charmander',
    generation: 1,
    category:   'Lizard',
    family:     'charmander',
    types:      ['R'],
    createdAt:  timestamp,
    updatedAt:  timestamp,
    deletedAt:  null,
  };
}

/** Builds one species-form fixture with deterministic values. */
function speciesForm(dex = 4, id = 'charmander') {
  return {
    dex,
    id,
    name:       'Charmander',
    category:   null,
    generation: 1,
    createdAt:  timestamp,
    updatedAt:  timestamp,
    deletedAt:  null,
  };
}

/** Builds one species-localization fixture with deterministic values. */
function speciesLocalization(dex = 4, locale = 'en', name = 'Charmander') {
  return {
    dex,
    locale,
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
  };
}

/** Builds one print fixture carrying image resources. */
function print(extra: Record<string, unknown> = {}) {
  return {
    cardId:         'card-a',
    set:            'english/base',
    number:         '001/010',
    lang:           'en',
    releaseDate:    '1999-01-09',
    rarity:         'common',
    regulationMark: null,
    stamp:          null,
    edition:        null,
    editionMark:    null,
    material:       null,
    errorState:     null,
    serialCode:     null,
    printRun:       null,
    eReaderStrip:   null,
    artists:        ['Mitsuhiro Arita'],
    illustrationId: null,
    species:        [],
    printedText:    null,
    counterparts:   [],
    finishes:       ['normal'],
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
    createdAt:     timestamp,
    updatedAt:     timestamp,
    deletedAt:     null,
    ...extra,
  };
}

/** Casts fixture rows into the typed snapshot shape used by the planner. */
function snapshotWith(parts: Partial<Record<keyof PokemonPublishSnapshot, unknown[]>>): PokemonPublishSnapshot {
  return makeSnapshot(parts as unknown as Partial<PokemonPublishSnapshot>);
}

/** Builds the previous baseline map from one completed plan. */
function previousHashes(plan: PokemonPublishPlan) {
  return new Map(plan.rows.map(row => [`${row.entityType}\u0000${row.rowKey}`, row.rowHash]));
}

test('hashes print image resource keys and dimensions into the publication plan', () => {
  const initial = snapshotWith({
    cards:  [card()],
    prints: [print()],
  });
  const initialPlan = buildPokemonPublishPlan(initial, new Map());
  const initialPrint = initialPlan.rows.find(row => row.entityType === 'print')!;

  const changed = snapshotWith({
    cards:  [card()],
    prints: [print({
      imageResources: {
        defaultKey:        'aa/abc123.avif',
        finishKeys:        { reverse: 'bb/def456.avif' },
        defaultDimensions: { width: 600, height: 840 },
        finishDimensions:  { reverse: { width: 600, height: 840 } },
      },
    })],
  });
  const plan = buildPokemonPublishPlan(changed, previousHashes(initialPlan));
  const printRow = plan.rows.find(row => row.entityType === 'print')!;

  expect(printRow.rowHash).not.toBe(initialPrint.rowHash);
  expect(printRow.action).toBe('update');
  expect(plan.counts).toEqual({
    totalRowCount:     2,
    changedRowCount:   1,
    insertedRowCount:  0,
    updatedRowCount:   1,
    unchangedRowCount: 1,
  });
});

test('orders all eight domain table families and reports unchanged repeats', () => {
  const snapshot = snapshotWith({
    sets:                 [set()],
    setLocalizations:     [setLocalization()],
    species:              [species()],
    speciesForms:         [speciesForm()],
    speciesLocalizations: [speciesLocalization()],
    cards:                [card()],
    cardLocalizations:    [cardLocalization()],
    prints:               [print()],
  });

  const first = buildPokemonPublishPlan(snapshot, new Map());
  expect(first.rows.map(row => row.entityType)).toEqual([
    'set',
    'set_localization',
    'species',
    'species_form',
    'species_localization',
    'card',
    'card_localization',
    'print',
  ]);
  expect(first.counts).toEqual({
    totalRowCount:     8,
    changedRowCount:   8,
    insertedRowCount:  8,
    updatedRowCount:   0,
    unchangedRowCount: 0,
  });

  const repeat = buildPokemonPublishPlan(snapshot, previousHashes(first));
  expect(repeat.manifestHash).toBe(first.manifestHash);
  expect(repeat.counts).toEqual({
    totalRowCount:     8,
    changedRowCount:   0,
    insertedRowCount:  0,
    updatedRowCount:   0,
    unchangedRowCount: 8,
  });

  const changed = snapshotWith({
    sets:                 [set()],
    setLocalizations:     [setLocalization()],
    species:              [species()],
    speciesForms:         [speciesForm(4, 'charmander')],
    speciesLocalizations: [speciesLocalization()],
    cards:                [card()],
    cardLocalizations:    [cardLocalization('card-a', 'en', 'Charmander')],
    prints:               [print()],
  });
  changed.speciesForms = [{ ...speciesForm(), name: 'Charmeleon' } as unknown as typeof changed.speciesForms[number]];
  const update = buildPokemonPublishPlan(changed, previousHashes(first));

  expect(update.counts).toEqual({
    totalRowCount:     8,
    changedRowCount:   1,
    insertedRowCount:  0,
    updatedRowCount:   1,
    unchangedRowCount: 7,
  });
  expect(update.rows.find(row => row.entityType === 'species_form')?.action).toBe('update');
});

test('keeps the manifest stable when source rows arrive in a different order', () => {
  const first = snapshotWith({
    sets:              [set('english/base'), set('english/jungle')],
    setLocalizations:  [setLocalization('english/base'), setLocalization('english/jungle')],
    cards:             [card('card-a'), card('card-b')],
    cardLocalizations: [cardLocalization('card-a'), cardLocalization('card-b')],
    prints:            [print(), print({ cardId: 'card-b', number: '002/010' })],
  });
  const second = snapshotWith({
    sets:              [set('english/jungle'), set('english/base')],
    setLocalizations:  [setLocalization('english/jungle'), setLocalization('english/base')],
    cards:             [card('card-b'), card('card-a')],
    cardLocalizations: [cardLocalization('card-b'), cardLocalization('card-a')],
    prints:            [print({ cardId: 'card-b', number: '002/010' }), print()],
  });

  const firstPlan = buildPokemonPublishPlan(first, new Map());
  const secondPlan = buildPokemonPublishPlan(second, new Map());

  expect(secondPlan.manifestHash).toBe(firstPlan.manifestHash);
  expect(secondPlan.rows.map(row => [row.entityType, row.rowKey, row.action]))
    .toEqual(firstPlan.rows.map(row => [row.entityType, row.rowKey, row.action]));
});

test('refuses a baseline row missing from the current local snapshot', () => {
  const initial = snapshotWith({ cards: [card()] });
  const plan = buildPokemonPublishPlan(initial, new Map());

  expect(() => buildPokemonPublishPlan(snapshotWith({ cards: [] }), previousHashes(plan)))
    .toThrow('本地部分数据已不存在');
});
