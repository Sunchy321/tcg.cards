import { expect, test } from 'bun:test';

import type { EssentialCardSearchItem } from '@tcg-cards/model/pokemon/schema/search';
import { pokemonConfig } from '@tcg-cards/model/user-config';

import {
  buildAdvancedSearchDSL,
  createAdvancedSearchState,
  parseAdvancedSearchDSL,
} from '../app/utils/advanced-search';
import { readSearchRouteQuery } from '../app/utils/search-query';
import {
  SEARCH_TABLE_COLUMNS,
  nextSearchLayout,
  searchCardDetailLink,
  searchPrintImageResources,
  searchTableColumnText,
  toggleTableColumn,
} from '../app/utils/search-results';

test('default advanced state builds an empty query', () => {
  expect(buildAdvancedSearchDSL(createAdvancedSearchState())).toBe('');
});

test('builds the minimal advanced fields into one DSL query', () => {
  const state = createAdvancedSearchState();
  state.keyword = 'mouse';
  state.name = 'Alpha';
  state.text = 'lightning';
  state.scope = 'full';
  state.lang = 'ja';

  expect(buildAdvancedSearchDSL(state))
    .toBe('mouse name:Alpha text:lightning ambit:full lang:ja');
});

test('quotes advanced values with spaces', () => {
  const state = createAdvancedSearchState();
  state.keyword = 'Alpha Mouse';
  state.name = 'Quick Attack';

  expect(buildAdvancedSearchDSL(state))
    .toBe('"Alpha Mouse" name:"Quick Attack"');
});

test('builds and parses card fact and text filters', () => {
  const state = createAdvancedSearchState();
  state.ruby = 'Stage Ruby';
  state.attack = 'Flame Kick';
  state.ability = 'Stage Ability';
  state.rule = 'rule body';
  state.evolvesFrom = 'Fact Predecessor';
  state.kind = 'trainer';
  state.type = 'fire,R';
  state.subtype = 'supporter';
  state.marker = 'ace-spec';
  state.stage = 'stage-1';
  state.level = { operator: '>=', value: '40', negative: true };
  state.hp = { operator: '<', value: '60', negative: false };
  state.retreat = { operator: ':', value: '0', negative: true };

  const dsl = buildAdvancedSearchDSL(state);
  expect(dsl).toBe(
    'ruby:"Stage Ruby" attack:"Flame Kick" ability:"Stage Ability" rule:"rule body" evolves-from:"Fact Predecessor" kind:trainer type:fire,R subtype:supporter marker:ace-spec stage:stage-1 !level>=40 hp<60 !retreat:0',
  );

  const parsed = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(dsl, parsed);
  expect(result).toEqual({ preserved: [], complete: true });
  expect(parsed).toEqual(state);
  expect(buildAdvancedSearchDSL(parsed)).toBe(dsl);
});

test('builds and parses attack cost, attack damage, and retreat cost filters', () => {
  const state = createAdvancedSearchState();
  state.attack = 'Flame Rush';
  state.attackCost = { operator: '>=', value: 'RC', negative: false };
  state.attackDamage = { operator: ':', value: '30+', negative: true };
  state.retreat = { operator: '=', value: 'CC', negative: false };

  const dsl = buildAdvancedSearchDSL(state);
  expect(dsl).toBe('attack:"Flame Rush" attack-cost>=RC !attack-damage:30+ retreat=CC');

  const parsed = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(dsl, parsed);
  expect(result).toEqual({ preserved: [], complete: true });
  expect(parsed).toEqual(state);
  expect(buildAdvancedSearchDSL(parsed)).toBe(dsl);
});

test('builds and parses weakness and resistance filters', () => {
  const state = createAdvancedSearchState();
  state.weakness = { operator: '>', value: 'Rx2', negative: true };
  state.resistance = { operator: ':', value: 'F-30', negative: false };

  const dsl = buildAdvancedSearchDSL(state);
  expect(dsl).toBe('!weakness>Rx2 resistance:F-30');

  const parsed = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(dsl, parsed);
  expect(result).toEqual({ preserved: [], complete: true });
  expect(parsed).toEqual(state);
  expect(buildAdvancedSearchDSL(parsed)).toBe(dsl);

  state.weakness = { operator: '=', value: 'R|L', negative: false };
  state.resistance = { operator: '<=', value: 'W-20', negative: true };

  const listDsl = buildAdvancedSearchDSL(state);
  expect(listDsl).toBe('weakness=R|L !resistance<=W-20');

  const listParsed = createAdvancedSearchState();
  const listResult = parseAdvancedSearchDSL(listDsl, listParsed);
  expect(listResult).toEqual({ preserved: [], complete: true });
  expect(listParsed).toEqual(state);
  expect(buildAdvancedSearchDSL(listParsed)).toBe(listDsl);
});

test('builds and parses print, release date, and species filters', () => {
  const state = createAdvancedSearchState();
  state.set = 'TST';
  state.number = '002/010';
  state.rarity = 'Ultra Rare';
  state.regulationMark = 'G';
  state.stamp = 'prerelease';
  state.edition = 'first_edition';
  state.artist = 'Ken Sugimori';
  state.releaseDate = { operator: '>=', value: '2024', negative: true };
  state.pieceFormat = 'v-union';
  state.species = 'Pikachu';
  state.form = 'alolan-vulpix';

  const dsl = buildAdvancedSearchDSL(state);
  expect(dsl).toBe(
    'set:TST number:002/010 rarity:"Ultra Rare" regulation-mark:G stamp:prerelease edition:first_edition artist:"Ken Sugimori" !release-date>=2024 piece-format:v-union species:Pikachu form:alolan-vulpix',
  );

  const parsed = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(dsl, parsed);
  expect(result).toEqual({ preserved: [], complete: true });
  expect(parsed).toEqual(state);
  expect(buildAdvancedSearchDSL(parsed)).toBe(dsl);
});

test('parses print command aliases and preserves unsupported forms', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(
    's:ROS num:001/010 r:common reg:F date:2024-05 pieces:legend species:25 form:ALOLAN_VULPIX !set:ALT set:TST',
    state,
  );

  expect(result).toEqual({
    preserved: ['!set:ALT', 'set:TST'],
    complete:  false,
  });
  expect(state).toMatchObject({
    set:            'ROS',
    number:         '001/010',
    rarity:         'common',
    regulationMark: 'F',
    releaseDate:    { operator: ':', value: '2024-05', negative: false },
    pieceFormat:    'legend',
    species:        '25',
    form:           'ALOLAN_VULPIX',
  });
});

test('parses cost and damage aliases and preserves regex damage queries', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(
    'ac:{R}{C} !ad:30× ad~:^30\\+$ retreat:{C}{C}',
    state,
  );

  expect(result).toEqual({
    preserved: ['ad~:^30\\+$'],
    complete:  false,
  });
  expect(state.attackCost).toEqual({ operator: ':', value: '{R}{C}', negative: false });
  expect(state.attackDamage).toEqual({ operator: ':', value: '30×', negative: true });
  expect(state.retreat).toEqual({ operator: ':', value: '{C}{C}', negative: false });
  expect(buildAdvancedSearchDSL(state)).toBe('attack-cost:{R}{C} !attack-damage:30× retreat:{C}{C}');
});

test('parses new command aliases and numeric negation into canonical fields', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(
    'atk:"Flame Kick" ab:"Stage Ability" evolves:"Fact Predecessor" k:trainer t:R sub:supporter mark:ace-spec lv>=40 hp!=60 !retreat:0',
    state,
  );

  expect(result).toEqual({ preserved: [], complete: true });
  expect(state).toMatchObject({
    attack:      'Flame Kick',
    ability:     'Stage Ability',
    evolvesFrom: 'Fact Predecessor',
    kind:        'trainer',
    type:        'R',
    subtype:     'supporter',
    marker:      'ace-spec',
    level:       { operator: '>=', value: '40', negative: false },
    hp:          { operator: '=', value: '60', negative: true },
    retreat:     { operator: ':', value: '0', negative: true },
  });
  expect(buildAdvancedSearchDSL(state)).toBe(
    'attack:"Flame Kick" ability:"Stage Ability" evolves-from:"Fact Predecessor" kind:trainer type:R subtype:supporter marker:ace-spec level>=40 !hp=60 !retreat:0',
  );
});

test('preserves unsupported new command forms as fragments', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL('!ruby:foo t:/fire/ level:null hp:null', state);

  expect(result).toEqual({
    preserved: ['!ruby:foo', 't:/fire/'],
    complete:  false,
  });
  expect(state.level).toEqual({ operator: ':', value: 'null', negative: false });
  expect(state.hp).toEqual({ operator: ':', value: 'null', negative: false });
});

test('parses generated DSL back into the advanced form state', () => {
  const original = createAdvancedSearchState();
  original.keyword = 'mouse';
  original.name = 'Alpha';
  original.text = 'lightning';
  original.scope = 'primary';
  original.lang = 'zhs';

  const dsl = buildAdvancedSearchDSL(original);
  const parsed = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(dsl, parsed);

  expect(result).toEqual({ preserved: [], complete: true });
  expect(parsed).toEqual(original);
  expect(buildAdvancedSearchDSL(parsed)).toBe(dsl);
});

test('parses command aliases and quoted raw terms', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL('"Alpha Mouse" l:ja name:Alpha', state);

  expect(result).toEqual({ preserved: [], complete: true });
  expect(state.keyword).toBe('Alpha Mouse');
  expect(state.lang).toBe('ja');
  expect(state.name).toBe('Alpha');
  expect(buildAdvancedSearchDSL(state)).toBe('"Alpha Mouse" name:Alpha lang:ja');
});

test('keeps unsupported handwritten terms as preserved fragments', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(
    'name:Alpha text:effect order:name- !name:Beta name:Gamma',
    state,
  );

  expect(state.name).toBe('Alpha');
  expect(state.text).toBe('effect');
  expect(result.complete).toBe(false);
  expect(result.preserved).toEqual(['order:name-', '!name:Beta', 'name:Gamma']);
  expect(buildAdvancedSearchDSL(state, result.preserved))
    .toBe('name:Alpha text:effect order:name- !name:Beta name:Gamma');
});

test('preserves whole complex or unparseable queries', () => {
  const orState = createAdvancedSearchState();
  const orResult = parseAdvancedSearchDSL('name:Alpha | text:effect', orState);
  expect(orResult).toEqual({ preserved: ['name:Alpha | text:effect'], complete: false });
  expect(buildAdvancedSearchDSL(orState, orResult.preserved)).toBe('name:Alpha | text:effect');

  const invalidState = createAdvancedSearchState();
  const invalidResult = parseAdvancedSearchDSL('name:"Alpha', invalidState);
  expect(invalidResult).toEqual({ preserved: ['name:"Alpha'], complete: false });
});

test('restores search state from the URL query string', () => {
  expect(readSearchRouteQuery({
    q:        'name:Alpha text:lightning',
    page:     '3',
    pageSize: '25',
    ambit:    'full',
  })).toEqual({
    q:        'name:Alpha text:lightning',
    page:     3,
    pageSize: 25,
    lang:     null,
    ambit:    'full',
  });

  expect(readSearchRouteQuery({})).toEqual({
    q:        '',
    page:     1,
    pageSize: 100,
    lang:     null,
    ambit:    null,
  });

  expect(readSearchRouteQuery({ page: '0', pageSize: '500', ambit: 'unknown' })).toEqual({
    q:        '',
    page:     1,
    pageSize: 100,
    lang:     null,
    ambit:    null,
  });
});

test('cycles search layouts and persists the supported layout values', () => {
  expect(pokemonConfig.parse({}).searchLayout).toBe('grid');
  expect(pokemonConfig.parse({ searchLayout: 'list' }).searchLayout).toBe('list');
  expect(pokemonConfig.parse({ searchLayout: 'table' }).searchLayout).toBe('table');
  expect(nextSearchLayout('grid')).toBe('list');
  expect(nextSearchLayout('list')).toBe('table');
  expect(nextSearchLayout('table')).toBe('grid');
});

test('defines default table columns and toggles their visibility in order', () => {
  const keys = SEARCH_TABLE_COLUMNS.map(column => column.key);
  expect(keys).toEqual(['name', 'set', 'number', 'rarity', 'regulationMark', 'hp', 'type']);
  expect(keys).toEqual(expect.arrayContaining(['set', 'number', 'rarity', 'regulationMark', 'hp', 'type']));
  expect(toggleTableColumn(keys, 'rarity')).toEqual(keys.filter(key => key !== 'rarity'));
  expect(toggleTableColumn(['name', 'type'], 'hp')).toEqual(['name', 'hp', 'type']);
});

test('formats table cells from compact search rows', () => {
  const card: EssentialCardSearchItem = {
    cardId:   'print-card',
    ambit:    'primary',
    locale:   'en',
    name:     'Print Sample',
    rubyName: null,
    kind:     'pokemon',
    subtype:  null,
    markers:  [],
    stage:    'Basic',
    level:    1,
    hp:       60,
    types:    ['Lightning', 'Fire'],
    retreat:  1,
    print:    {
      set:            'english/test-set',
      setCode:        'TST',
      setName:        'Test Set',
      number:         '002/010',
      lang:           'en',
      rarity:         'Ultra Rare',
      regulationMark: 'G',
      stamp:          null,
      edition:        null,
      releaseDate:    '2024-01-01',
      pieceFormat:    null,
      image:          { key: null, width: null, height: null },
    },
  };

  expect(searchTableColumnText(card, 'name')).toBe('Print Sample');
  expect(searchTableColumnText(card, 'set')).toBe('Test Set');
  expect(searchTableColumnText(card, 'number')).toBe('002/010');
  expect(searchTableColumnText(card, 'rarity')).toBe('Ultra Rare');
  expect(searchTableColumnText(card, 'regulationMark')).toBe('G');
  expect(searchTableColumnText(card, 'hp')).toBe('60');
  expect(searchTableColumnText(card, 'type', token => token.toUpperCase())).toBe('LIGHTNING, FIRE');

  const fallback: EssentialCardSearchItem = {
    ...card,
    name:  null,
    hp:    null,
    types: [],
    print: { ...card.print, set: 'english/alt-set', setName: null, rarity: null, regulationMark: null },
  };
  expect(searchTableColumnText(fallback, 'name')).toBe('print-card');
  expect(searchTableColumnText(fallback, 'set')).toBe('english/alt-set');
  expect(searchTableColumnText(fallback, 'rarity')).toBe('—');
  expect(searchTableColumnText(fallback, 'regulationMark')).toBe('—');
  expect(searchTableColumnText(fallback, 'hp')).toBe('—');
  expect(searchTableColumnText(fallback, 'type')).toBe('—');
});

test('builds result links and image resources from compact rows', () => {
  expect(searchCardDetailLink({
    cardId: 'alpha/card',
    locale: 'en',
    print:  { set: 'english/test-set', number: '001/010' },
  })).toBe('/card/alpha%2Fcard?locale=en&set=english%2Ftest-set&number=001%2F010');

  expect(searchPrintImageResources({
    key:    'aa/' + 'a'.repeat(64) + '.avif',
    width:  745,
    height: 1040,
  })).toEqual({
    defaultKey:        'aa/' + 'a'.repeat(64) + '.avif',
    finishKeys:        {},
    defaultDimensions: { width: 745, height: 1040 },
    finishDimensions:  {},
  });

  expect(searchPrintImageResources({
    key:    null,
    width:  null,
    height: null,
  })).toEqual({
    defaultKey:        null,
    finishKeys:        {},
    defaultDimensions: null,
    finishDimensions:  {},
  });
});
