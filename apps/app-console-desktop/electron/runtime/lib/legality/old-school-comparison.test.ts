import { expect, test } from 'bun:test';

import { oldSchoolComparisonStatus } from './old-school-comparison';

const sets = new Set(['lea', 'leg']);

/** Creates one Scryfall print with optional changes to its position or finish. */
function print(set: string, status: string | undefined, over: {
  collectorNumber?: string; releasedAt?: string; games?: string[]; finishes?: string[]; digital?: boolean;
} = {}) {
  const legalities: Record<string, string> = status === undefined ? {} : { oldschool: status };
  return {
    set,
    legalities,
    collectorNumber: '44',
    releasedAt:      '1994-06-01',
    games:           ['paper'],
    finishes:        ['nonfoil'],
    digital:         false,
    ...over,
  };
}

test('takes a consistent EC base print status ahead of unrelated reprints', () => {
  expect(oldSchoolComparisonStatus([
    print('me4', 'not_legal', { games: ['mtgo'], digital: true }),
    print('leg', 'legal'),
  ], sets)).toBe('legal');
  expect(oldSchoolComparisonStatus([
    print('sta', 'not_legal'),
    print('lea', 'restricted'),
  ], sets)).toBe('restricted');
});

test('prefers only the exact printing positions and dates of the named 1994 promos', () => {
  expect(oldSchoolComparisonStatus([
    print('prm', 'not_legal'),
    print('phpr', 'legal', { collectorNumber: '1', releasedAt: '1994-11-01' }),
    print('phpr', 'not_legal', { collectorNumber: '1', releasedAt: '1996-01-01' }),
  ], sets)).toBe('legal');
  expect(oldSchoolComparisonStatus([
    print('phpr', 'legal', { collectorNumber: '2', releasedAt: '1994-11-01' }),
    print('prm', 'not_legal'),
  ], sets)).toBe('legal');
  expect(oldSchoolComparisonStatus([
    print('pdrc', 'legal', { collectorNumber: '1', releasedAt: '1994-07-15' }),
    print('pred', 'not_legal'),
  ], sets)).toBe('legal');
  expect(oldSchoolComparisonStatus([
    print('phpr', 'legal', { collectorNumber: '3', releasedAt: '1994-11-01' }),
    print('prm', 'not_legal'),
  ], sets)).toBeUndefined();
});

test('uses the ordinary source consensus when no preferred print qualifies', () => {
  expect(oldSchoolComparisonStatus([
    print('5ed', 'not_legal'),
    print('lea', 'not_legal', { finishes: ['foil'] }),
    print('leg', 'not_legal', { games: ['mtgo'] }),
  ], sets)).toBe('not_legal');
});

test('excludes foil-only and digital records from preferred evidence', () => {
  expect(oldSchoolComparisonStatus([
    print('lea', 'not_legal', { finishes: ['foil'] }),
    print('lea', 'not_legal', { games: ['mtgo'], digital: true }),
    print('leg', 'legal', { finishes: ['nonfoil', 'foil'] }),
  ], sets)).toBe('legal');
});

test('leaves conflicting or missing preferred evidence unresolved by the comparison', () => {
  expect(oldSchoolComparisonStatus([
    print('lea', 'restricted'),
    print('leg', 'legal'),
    print('5ed', 'legal'),
  ], sets)).toBeUndefined();
  expect(oldSchoolComparisonStatus([
    print('lea', undefined),
    print('5ed', 'legal'),
  ], sets)).toBeUndefined();
});

test('requires every record at the selected priority to have a status', () => {
  expect(oldSchoolComparisonStatus([
    print('lea', 'legal'),
    print('leg', undefined),
    print('5ed', 'legal'),
  ], sets)).toBeUndefined();
  expect(oldSchoolComparisonStatus([
    print('me4', 'not_legal'),
    print('5ed', undefined),
  ], sets)).toBeUndefined();
});
