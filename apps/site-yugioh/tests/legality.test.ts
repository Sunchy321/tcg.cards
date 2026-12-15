import { expect, test } from 'bun:test';
import { displayLegality, legalityEntries, orderedFormats } from '../app/utils/legality';
import { genesysScale } from '../app/utils/banlist';

const names = {
  ocg:              '标准 OCG',
  'ocg-genesys':    'OCG Genesys',
  'tcg-advanced':   'TCG Advanced',
  'tcg-genesys':    'TCG Genesys',
  trinity:          'Trinity',
  goat:             'Goat',
};

test('ordinary states use current-status labels and shared icons', () => {
  expect(displayLegality('ocg', 'banned')).toMatchObject({ status: 'banned', icon: 'banned', label: '禁止' });
  expect(displayLegality('ocg', 'limited')).toMatchObject({ status: 'limited', icon: 'restricted', label: '限制' });
  expect(displayLegality('ocg', 'semi-limited')).toMatchObject({ status: 'semi-limited', icon: 'semi-restricted', label: '准限制' });
  expect(displayLegality('ocg', 'legal')).toMatchObject({ status: 'legal', icon: 'legal', label: '无限制' });
  expect(displayLegality('ocg', 'unavailable')).toMatchObject({ status: 'unavailable', icon: 'unavailable', label: '不可用' });
});

test('points formats show unrestricted cards as zero points and positive scores with format scale', () => {
  expect(displayLegality('ocg-genesys', 'legal')).toMatchObject({
    status: 'score', score: 0, scale: genesysScale, icon: 'score', label: '0 分',
  });
  expect(displayLegality('tcg-genesys', 'score:20')).toMatchObject({
    status: 'score', score: 20, scale: genesysScale, icon: 'score', label: '20 分',
  });
  expect(displayLegality('trinity', 'legal')).toMatchObject({ status: 'score', score: 0, label: '0 分' });
  expect(displayLegality('trinity', 'score:0.5')).toMatchObject({ status: 'score', score: 0.5, scale: undefined, label: '0.5 分' });
  expect(displayLegality('trinity', 'banned')).toMatchObject({ status: 'banned', icon: 'banned', label: '禁止' });
});

test('overall status strings render as one all-formats entry', () => {
  expect(legalityEntries('legal')).toEqual([{
    formatId: 'all-formats',
    formatName: '',
    value: 'legal',
    display: expect.objectContaining({ icon: 'legal', label: '无限制' }),
  }]);
  expect(legalityEntries('unavailable')).toEqual([expect.objectContaining({
    formatId: 'all-formats',
    display: expect.objectContaining({ icon: 'unavailable', label: '不可用' }),
  })]);
});

test('legality maps order formats by selector groups and keep approved labels', () => {
  const rows = legalityEntries({
    goat:             'legal',
    'tcg-genesys':    'score:20',
    ocg:              'limited',
    trinity:          'legal',
    'ocg-genesys':    'legal',
    mystery:          'unavailable',
    'tcg-advanced':   'banned',
  }, names);

  expect(rows.map(row => row.formatId)).toEqual([
    'ocg',
    'ocg-genesys',
    'tcg-advanced',
    'tcg-genesys',
    'trinity',
    'goat',
    'mystery',
  ]);
  expect(rows.find(row => row.formatId === 'ocg')?.formatName).toBe('标准 OCG');
  expect(rows.find(row => row.formatId === 'mystery')?.formatName).toBe('mystery');
  expect(rows.find(row => row.formatId === 'ocg-genesys')?.display.label).toBe('0 分');
  expect(rows.find(row => row.formatId === 'tcg-genesys')?.display.label).toBe('20 分');
  expect(rows.find(row => row.formatId === 'mystery')?.display.label).toBe('不可用');
});

test('empty legalities render no rows and unknown formats sort after known ones', () => {
  expect(legalityEntries({})).toEqual([]);
  expect(legalityEntries(null)).toEqual([]);
  expect(legalityEntries('')).toEqual([]);
  expect(orderedFormats(['zeta', 'goat', 'alpha', 'ocg'])).toEqual(['ocg', 'goat', 'alpha', 'zeta']);
});
