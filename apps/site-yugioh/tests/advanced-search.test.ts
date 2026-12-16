import { expect, test } from 'bun:test';

import {
  ALL_LANGUAGES,
  buildAdvancedSearchDSL,
  createAdvancedSearchState,
  parseAdvancedSearchDSL,
} from '../app/utils/advanced-search';

test('default advanced state builds an empty query', () => {
  expect(buildAdvancedSearchDSL(createAdvancedSearchState())).toBe('');
});

test('builds every supported advanced filter into one DSL query', () => {
  const state = createAdvancedSearchState();
  state.keyword = '破坏';
  state.scope = 'text';
  state.lang = 'zhs';
  state.kinds = ['monster'];
  state.subtypes = ['effect', 'fusion'];
  state.attributes = ['dark', 'light'];
  state.races = ['dragon'];
  state.level = { operator: '>=', value: '4' };
  state.rank = { operator: '=', value: '4' };
  state.link = { operator: '=', value: '2' };
  state.scale = { operator: '=', value: '8' };
  state.arrows = ['8', '7', '1'];
  state.attack = { operator: '>=', value: '1800', unknown: false };
  state.defense = { operator: '<=', value: '', unknown: true };
  state.format = { format: 'ocg-genesys', mode: 'points', status: '', operator: '>', value: '100' };

  expect(buildAdvancedSearchDSL(state)).toBe(
    'text:破坏 lang:zhs type:monster (type:effect | type:fusion) '
    + '(attribute:dark | attribute:light) race:dragon level>=4 rank=4 link=2 scale=8 '
    + 'link-arrow:178 attack>=1800 defense:? format:ocg-genesys>100',
  );
});

test('quotes keyword values and ignores invalid scoped values', () => {
  const state = createAdvancedSearchState();
  state.scope = 'name';
  state.keyword = '青眼 白龙';
  expect(buildAdvancedSearchDSL(state)).toBe('name:"青眼 白龙"');

  state.scope = 'password';
  state.keyword = '1234';
  expect(buildAdvancedSearchDSL(state)).toBe('');

  state.keyword = '12345678';
  expect(buildAdvancedSearchDSL(state)).toBe('password:12345678');

  state.scope = 'code';
  state.keyword = '00018616';
  expect(buildAdvancedSearchDSL(state)).toBe('code:00018616');

  state.scope = 'cid';
  state.keyword = '0';
  expect(buildAdvancedSearchDSL(state)).toBe('');
});

test('filters invalid multi-select tokens and sorts link arrows', () => {
  const state = createAdvancedSearchState();
  state.kinds = ['spell', 'not-a-kind', 'spell'];
  state.subtypes = ['effect', 'effect'];
  state.attributes = ['dark', 'invalid'];
  state.races = ['dragon', 'invalid'];
  state.arrows = ['8', '5', '7', '7', 'x', '1'];

  expect(buildAdvancedSearchDSL(state)).toBe(
    'type:spell type:effect attribute:dark race:dragon link-arrow:178',
  );
});

test('builds format availability, status, and point comparisons', () => {
  const state = createAdvancedSearchState();
  state.format.format = 'ocg';
  expect(buildAdvancedSearchDSL(state)).toBe('format:ocg');

  state.format.mode = 'status';
  state.format.status = 'banned';
  expect(buildAdvancedSearchDSL(state)).toBe('format:ocg=banned');

  state.format.mode = 'points';
  state.format.format = 'tcg-genesys';
  state.format.operator = '>=';
  state.format.value = '1.5';
  expect(buildAdvancedSearchDSL(state)).toBe('format:tcg-genesys>=1.5');

  state.format.value = 'abc';
  expect(buildAdvancedSearchDSL(state)).toBe('');

  state.format.format = 'not-a-format';
  expect(buildAdvancedSearchDSL(state)).toBe('');
});

test('round-trips generated DSL back into form state', () => {
  const original = createAdvancedSearchState();
  original.keyword = '破坏';
  original.scope = 'text';
  original.lang = 'ja';
  original.kinds = ['monster'];
  original.subtypes = ['effect', 'fusion'];
  original.attributes = ['dark', 'light'];
  original.races = ['dragon'];
  original.level = { operator: '>=', value: '4' };
  original.rank = { operator: '=', value: '4' };
  original.link = { operator: '=', value: '2' };
  original.scale = { operator: '=', value: '8' };
  original.arrows = ['1', '7', '8'];
  original.attack = { operator: '>=', value: '1800', unknown: false };
  original.defense = { operator: '=', value: '', unknown: true };
  original.format = { format: 'ocg-genesys', mode: 'points', status: '', operator: '>', value: '100' };

  const dsl = buildAdvancedSearchDSL(original);
  const parsedState = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(dsl, parsedState);

  expect(result).toEqual({ preserved: [], complete: true });
  expect(buildAdvancedSearchDSL(parsedState)).toBe(dsl);
  expect(parsedState).toEqual(original);
});

test('parses command aliases and normalizes equivalent operators', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(
    'l:ja t:monster attr:dark race:dragon '
    + 'lv:4 rk=4 lk:2 scale=8 arrow:78 atk>=1800 def:? f:ocg-genesys>100',
    state,
  );

  expect(result.complete).toBe(true);
  expect(state.level).toEqual({ operator: '=', value: '4' });
  expect(state.rank).toEqual({ operator: '=', value: '4' });
  expect(state.link).toEqual({ operator: '=', value: '2' });
  expect(state.scale).toEqual({ operator: '=', value: '8' });
  expect(state.arrows).toEqual(['7', '8']);
  expect(state.attack).toEqual({ operator: '>=', value: '1800', unknown: false });
  expect(state.defense).toEqual({ operator: '=', value: '', unknown: true });
  expect(state.format).toEqual({
    format:   'ocg-genesys',
    mode:     'points',
    status:   '',
    operator: '>',
    value:    '100',
  });

  const nameState = createAdvancedSearchState();
  expect(parseAdvancedSearchDSL('n:青眼', nameState).complete).toBe(true);
  expect(nameState.scope).toBe('name');
  expect(nameState.keyword).toBe('青眼');

  const textState = createAdvancedSearchState();
  expect(parseAdvancedSearchDSL('x:破坏', textState).complete).toBe(true);
  expect(textState.scope).toBe('text');
  expect(textState.keyword).toBe('破坏');

  const pendulumState = createAdvancedSearchState();
  expect(parseAdvancedSearchDSL('px:①', pendulumState).complete).toBe(true);
  expect(pendulumState.scope).toBe('pendulum-text');
  expect(pendulumState.keyword).toBe('①');
});

test('parses comma language values and exact format status', () => {
  const langState = createAdvancedSearchState();
  const langResult = parseAdvancedSearchDSL('lang:zhs,ja', langState);
  expect(langResult.complete).toBe(false);
  expect(langState.lang).toBe(ALL_LANGUAGES);

  const formatState = createAdvancedSearchState();
  const formatResult = parseAdvancedSearchDSL('format:ocg=banned', formatState);
  expect(formatResult.complete).toBe(true);
  expect(formatState.format).toEqual({
    format:   'ocg',
    mode:     'status',
    status:   'banned',
    operator: '>',
    value:    '',
  });
});

test('parses OR groups into multi-select state values', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL(
    '(type:effect | type:fusion) (attribute:dark | attribute:light) (race:dragon | race:warrior)',
    state,
  );

  expect(result).toEqual({ preserved: [], complete: true });
  expect(state.subtypes).toEqual(['effect', 'fusion']);
  expect(state.attributes).toEqual(['dark', 'light']);
  expect(state.races).toEqual(['dragon', 'warrior']);
});

test('keeps unrepresentable terms as preserved DSL text', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL('name:青眼 !type:spell order:attack-', state);

  expect(result.complete).toBe(false);
  expect(state.keyword).toBe('青眼');
  expect(result.preserved).toEqual(['!type:spell', 'order:attack-']);
  expect(buildAdvancedSearchDSL(state, result.preserved))
    .toBe('name:青眼 !type:spell order:attack-');
});

test('preserves whole non-conjunction and unparseable queries', () => {
  const orState = createAdvancedSearchState();
  const orResult = parseAdvancedSearchDSL('name:青眼 | type:spell', orState);
  expect(orResult).toEqual({ preserved: ['name:青眼 | type:spell'], complete: false });
  expect(buildAdvancedSearchDSL(orState, orResult.preserved)).toBe('name:青眼 | type:spell');

  const invalidState = createAdvancedSearchState();
  const invalidResult = parseAdvancedSearchDSL('name:"abc', invalidState);
  expect(invalidResult).toEqual({ preserved: ['name:"abc'], complete: false });
  expect(buildAdvancedSearchDSL(invalidState, invalidResult.preserved)).toBe('name:"abc');
});

test('preserves exact text matches and repeated single-value conditions', () => {
  const exactState = createAdvancedSearchState();
  const exactResult = parseAdvancedSearchDSL('name=青眼', exactState);
  expect(exactResult.complete).toBe(false);
  expect(exactState.keyword).toBe('');
  expect(exactResult.preserved).toEqual(['name=青眼']);

  const repeatedState = createAdvancedSearchState();
  const repeatedResult = parseAdvancedSearchDSL('name:a text:b attribute:dark attribute:light', repeatedState);
  expect(repeatedResult.preserved).toEqual(['text:b', 'attribute:light']);
  expect(buildAdvancedSearchDSL(repeatedState, repeatedResult.preserved))
    .toBe('name:a attribute:dark text:b attribute:light');
});

test('parses quoted values and bare raw terms', () => {
  const quotedState = createAdvancedSearchState();
  const quotedResult = parseAdvancedSearchDSL('name:"青眼 白龙"', quotedState);
  expect(quotedResult.complete).toBe(true);
  expect(quotedState.keyword).toBe('青眼 白龙');
  expect(buildAdvancedSearchDSL(quotedState)).toBe('name:"青眼 白龙"');

  const rawState = createAdvancedSearchState();
  const rawResult = parseAdvancedSearchDSL('青眼', rawState);
  expect(rawResult.complete).toBe(true);
  expect(rawState.scope).toBe('name');
  expect(rawState.keyword).toBe('青眼');
});

test('merges multiple link arrow containment commands into one sorted set', () => {
  const state = createAdvancedSearchState();
  const result = parseAdvancedSearchDSL('link-arrow:78 link-arrow:1', state);

  expect(result.complete).toBe(true);
  expect(state.arrows).toEqual(['7', '8', '1']);
  expect(buildAdvancedSearchDSL(state)).toBe('link-arrow:178');
});
