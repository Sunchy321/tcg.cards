import { expect, test } from 'bun:test';

import {
  buildAdvancedSearchDSL,
  createAdvancedSearchState,
  parseAdvancedSearchDSL,
} from '../app/utils/advanced-search';
import { readSearchRouteQuery } from '../app/utils/search-query';
import {
  searchCardDetailLink,
  searchPrintImageResources,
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
