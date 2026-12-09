import assert from 'node:assert/strict';
import { test } from 'node:test';

import { timeline, resolveTimeline } from '@tcg-cards/model/hearthstone/schema/timeline';

import type { Year } from '@tcg-cards/model/hearthstone/schema/year';

import { buildHearthstoneTimeline } from './timeline';

const years: Year[] = [
  { id: 'scarab', year: 2026, start: '2026-03-17', names: { en: 'Year of the Scarab', zhs: '甲虫年', zht: '甲蟲年' }, colors: { light: ['#F0E3BA', '#674D13'], dark: ['#42381D', '#F0D78B'] } },
  { id: 'initial', year: null, start: null, names: { en: 'Years 1 & 2', zhs: '初始两年', zht: '2014 & 2015' }, colors: { light: ['#E8E6E2', '#484643'], dark: ['#343230', '#E1DBD4'] } },
];
const patches = [
  { buildNumber: 3, releaseDate: '2026-10-13', shortName: '37.0.1', name: '37.0.1' },
  { buildNumber: 1, releaseDate: '2026-10-13', shortName: '37.0', name: '37.0' },
];
const sets: Parameters<typeof buildHearthstoneTimeline>[1] = [
  { setId: 'brm', type: 'adventure', year: 'initial', releaseDate: '2015-04-02', localization: { en: { full: 'Blackrock Mountain' }, zhs: { full: '黑石山的火焰' } } },
  { setId: 'evh', type: 'expansion', year: 'scarab', releaseDate: '2026-07-07', localization: { en: { full: 'Escape from Violet Hold' }, zhs: { full: '逃离紫罗兰监狱' } } },
  {
    setId:        'rbe',
    type:         'expansion',
    releaseDate:  '2026-10-20',
    year:         'scarab',
    localization: {
      en:  { full: 'Reign of the Black Empire' },
      zhs: { full: '黑暗帝国的统治' },
      zht: { full: '黑暗帝國霸業' },
    },
  },
];

test('exports the reference tables and independently resolves the patch, series, and year', () => {
  const snapshot = buildHearthstoneTimeline(patches, sets, years);

  assert.equal(resolveTimeline(snapshot, '2015-04-02').setId, 'brm');
  assert.equal(resolveTimeline(snapshot, '2015-04-02').year?.names.zht, '2014 & 2015');
  assert.equal(resolveTimeline(snapshot, '2026-10-13').patchLabel, '37.0.1');
  assert.equal(resolveTimeline(snapshot, '2026-10-19').setId, 'evh');
  assert.equal(resolveTimeline(snapshot, '2026-10-20').seriesNames?.zht, '黑暗帝國霸業');
  assert.equal(resolveTimeline(snapshot, '2026-03-16').year?.id, 'initial');
  assert.equal(resolveTimeline(snapshot, '2026-03-17').year?.year, 2026);
  assert.deepEqual(resolveTimeline(snapshot, '2026-10-20').year?.setIds, ['evh', 'rbe']);
  assert.deepEqual(resolveTimeline(snapshot, null), {});
});

test('uses the Classic icon before the first series release', () => {
  const snapshot = buildHearthstoneTimeline([
    { buildNumber: 1, releaseDate: '2013-06-05', shortName: '1.0', name: '1.0' },
  ], [
    { ...sets[0]!, setId: 'naxx', releaseDate: '2014-07-22' },
  ], years);

  assert.equal(resolveTimeline(snapshot, '2013-06-05').patchLabel, '1.0');
  assert.equal(resolveTimeline(snapshot, '2013-06-05').setId, 'classic');
  assert.equal(resolveTimeline(snapshot, '2014-07-21').setId, 'classic');
  assert.equal(resolveTimeline(snapshot, '2014-07-22').setId, 'naxx');
  assert.deepEqual(resolveTimeline(null, '2013-06-05'), {});
});

test('rejects missing reference dates, years, and an undated latest patch', () => {
  assert.throws(() => buildHearthstoneTimeline(patches, [{ ...sets[2]!, releaseDate: '' }], years), /rbe/);
  assert.throws(() => buildHearthstoneTimeline(patches, [{ ...sets[2]!, localization: {} }], years), /rbe.*localized/);
  assert.throws(() => buildHearthstoneTimeline(patches, sets, []));
  assert.throws(() => buildHearthstoneTimeline([{ ...patches[0]!, releaseDate: null }], sets, years), /latest patch build 3/);
});

test('still reads previously published snapshots with fewer translations', () => {
  const snapshot = buildHearthstoneTimeline(patches, sets, years);
  const older = timeline.parse({
    ...snapshot,
    series: [{ date: '2026-10-20', setId: 'rbe', type: 'expansion' }],
  });
  assert.equal(resolveTimeline(older, '2026-10-20').setId, 'rbe');
  assert.equal(resolveTimeline(older, '2026-10-20').seriesNames, undefined);
});
