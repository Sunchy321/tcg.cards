import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveSeriesYear } from './timeline-source';

test('resolves the year by series release date even when the year records are unordered', () => {
  const years = [
    { id: 'kraken', start: '2016-04-26' },
    { id: 'initial', start: null },
    { id: 'scarab', start: '2026-03-17' },
  ];

  assert.equal(resolveSeriesYear(years, '2014-07-22')?.id, 'initial');
  assert.equal(resolveSeriesYear(years, '2016-04-26')?.id, 'kraken');
  assert.equal(resolveSeriesYear(years, '2026-03-16')?.id, 'kraken');
  assert.equal(resolveSeriesYear(years, '2026-03-17')?.id, 'scarab');
});
