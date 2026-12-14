import { expect, test } from 'bun:test';
import { yugiohSourceOrderFor } from '@tcg-cards/model/user-config';
import { pickCardLocalization } from '../server/utils/card-display';

const rows = [
  { locale: 'zhs', source: '', name: '混沌士兵', description: '官方卡文' },
  { locale: 'zhs', source: 'nwbbs', name: 'NW 卡名' },
  { locale: 'zhs', source: 'ygopro', name: '混沌战士', description: 'YGOPRO 卡文' },
];

test('prefers YGOPRO Chinese names and text with the previous sources as fallbacks', () => {
  expect(yugiohSourceOrderFor('zhs')).toEqual(['ygopro', '', 'nwbbs', 'cnocg', 'md']);
  expect(pickCardLocalization(rows, 'zhs')).toEqual(rows[2]);
  expect(pickCardLocalization(rows.slice(0, 2), 'zhs')).toEqual(rows[0]);
  expect(pickCardLocalization(rows, 'zhs', {}, '')).toEqual(rows[0]);
  expect(pickCardLocalization(rows, 'zhs', { zhs: ['nwbbs', ''] })).toMatchObject({
    source: 'nwbbs', name: 'NW 卡名', description: '官方卡文',
  });
});
