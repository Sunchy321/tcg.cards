import { expect, test } from 'bun:test';

import { yugiohConfig } from '@tcg-cards/model/user-config';

import {
  SEARCH_TABLE_COLUMNS,
  applyOrderToQuery,
  attributeTokens,
  buildCsv,
  buildTsv,
  cardImageUrl,
  cardRankInfo,
  cardStatText,
  fullCardText,
  nextSearchLayout,
  nextSortState,
  orderStateFromQuery,
  previewCardText,
  raceTokens,
  toggleTableColumn,
} from '../app/utils/search-results';

test('game config defaults to grid search layout and accepts every layout', () => {
  expect(yugiohConfig.parse({}).searchLayout).toBe('grid');
  expect(yugiohConfig.parse({ searchLayout: 'list' }).searchLayout).toBe('list');
  expect(yugiohConfig.parse({ searchLayout: 'table' }).searchLayout).toBe('table');
});

test('table columns expose sort fields only for columns backed by order keys', () => {
  const sortable = Object.fromEntries(
    SEARCH_TABLE_COLUMNS
      .filter(column => column.sortField != null)
      .map(column => [column.key, column.sortField]),
  );

  expect(sortable).toEqual({
    name:    'name',
    attack:  'attack',
    defense: 'defense',
    code:    'id',
  });
});

test('column visibility toggles while keeping definition order', () => {
  const all = SEARCH_TABLE_COLUMNS.map(column => column.key);

  expect(toggleTableColumn(all, 'race')).toEqual(all.filter(key => key !== 'race'));
  expect(toggleTableColumn(['name', 'code'], 'attack')).toEqual(['name', 'attack', 'code']);
});

test('table sort cycles ascending, descending, and default order', () => {
  const asc = nextSortState(null, 'attack');
  expect(asc).toEqual({ field: 'attack', direction: 'asc' });

  const desc = nextSortState(asc, 'attack');
  expect(desc).toEqual({ field: 'attack', direction: 'desc' });

  expect(nextSortState(desc, 'attack')).toBeNull();
  expect(nextSortState(desc, 'name')).toEqual({ field: 'name', direction: 'asc' });
});

test('search layout cycles through grid, list, and table', () => {
  expect(nextSearchLayout('grid')).toBe('list');
  expect(nextSearchLayout('list')).toBe('table');
  expect(nextSearchLayout('table')).toBe('grid');
});

test('order commands are replaced without disturbing other query terms', () => {
  expect(applyOrderToQuery('type:monster', { field: 'attack', direction: 'desc' }))
    .toBe('type:monster order:attack-');
  expect(applyOrderToQuery('type:monster order:name+ attack>=1000', { field: 'name', direction: 'asc' }))
    .toBe('type:monster attack>=1000 order:name');
  expect(applyOrderToQuery('type:monster order:name+', null)).toBe('type:monster');
  expect(applyOrderToQuery('order:name+', null)).toBe('');
  expect(applyOrderToQuery('name:青眼', { field: 'id', direction: 'asc' }))
    .toBe('name:青眼 order:id');
});

test('order rewriting preserves quoted values and handles spaced separators', () => {
  expect(applyOrderToQuery('name:"order:attack" order:name+', { field: 'attack', direction: 'desc' }))
    .toBe('name:"order:attack" order:attack-');
  expect(applyOrderToQuery('name:x & order:attack-', { field: 'name', direction: 'asc' }))
    .toBe('name:x order:name');
  expect(applyOrderToQuery('name:x | order:attack- | race:dragon', { field: 'id', direction: 'asc' }))
    .toBe('name:x | race:dragon order:id');
});

test('order state reads the primary order command from a query', () => {
  expect(orderStateFromQuery('type:monster')).toBeNull();
  expect(orderStateFromQuery('type:monster order:attack-')).toEqual({ field: 'attack', direction: 'desc' });
  expect(orderStateFromQuery('order:level-,name+ type:monster')).toEqual({ field: 'level', direction: 'desc' });
  expect(orderStateFromQuery('name:"order:attack"')).toBeNull();
  expect(orderStateFromQuery('type:(')).toBeNull();
});

test('TSV and CSV builders flatten cells and escape CSV quotes', () => {
  const header = ['卡名', '效果'];
  const rows = [['青眼白龙', '第一行\n第二行\t含制表符'], ['黑魔导', '含"引号",逗号']];

  expect(buildTsv(header, rows))
    .toBe('卡名\t效果\n青眼白龙\t第一行 第二行 含制表符\n黑魔导\t含"引号",逗号');
  expect(buildCsv(header, rows))
    .toBe('"卡名","效果"\n"青眼白龙","第一行\n第二行\t含制表符"\n"黑魔导","含""引号"",逗号"');
});

test('card mask helpers decode attributes and races', () => {
  expect(attributeTokens(16)).toEqual(['light']);
  expect(attributeTokens(1 | 4)).toEqual(['earth', 'fire']);
  expect(attributeTokens(null)).toEqual([]);
  expect(raceTokens(8192)).toEqual(['dragon']);
  expect(raceTokens(1 | 8192)).toEqual(['warrior', 'dragon']);
});

test('rank info resolves link, rank, and level in priority order', () => {
  expect(cardRankInfo({ stats: { link: 3, linkArrows: ['top'] } })).toEqual({ kind: 'link', value: 3 });
  expect(cardRankInfo({ stats: { rank: 4 } })).toEqual({ kind: 'rank', value: 4 });
  expect(cardRankInfo({ stats: { level: 8 } })).toEqual({ kind: 'level', value: 8 });
  expect(cardRankInfo({ stats: {} })).toBeNull();
});

test('card stats preserve unknown and missing values', () => {
  expect(cardStatText(3000)).toBe('3000');
  expect(cardStatText('?')).toBe('?');
  expect(cardStatText(null)).toBe('—');
  expect(cardStatText(undefined)).toBe('—');
});

test('card text combines both boxes and truncates previews', () => {
  expect(fullCardText({ text: '效果文本', pendulumText: '灵摆文本' }))
    .toBe('效果文本\n\n灵摆文本');
  expect(previewCardText({ text: '第一行\n第二行   第三行' }))
    .toBe('第一行 第二行 第三行');
  expect(previewCardText({ text: 'abcdefghij' }, 4)).toBe('abcd…');
  expect(previewCardText({ text: null, pendulumText: '  ' })).toBe('');
});

test('image URLs strip trailing slashes and version by digest', () => {
  expect(cardImageUrl({ imageKey: 'yugioh/card/image/zhs/89631139.webp', imageSha256: 'abc' }, 'http://localhost:8889/'))
    .toBe('http://localhost:8889/yugioh/card/image/zhs/89631139.webp?v=abc');
  expect(cardImageUrl({ imageKey: null, imageSha256: null }, 'http://localhost:8889'))
    .toBeNull();
});
