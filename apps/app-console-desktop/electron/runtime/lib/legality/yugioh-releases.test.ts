import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPathOverride, setPathOverride } from '../../runtime-config';
import { refreshBirthdays } from '../yugioh/konami/birthdays';
import { announcementRuleId, type Config } from '@tcg-cards/model/legality/config';
import { releaseRules } from '@tcg-cards/shared/yugioh/releases';
import { computeCardWithRuleTrace } from '@tcg-cards/shared/legality/compute';
import { createLegalityBatchCalculator } from './bulk';
import { loadReleaseIndex, releaseIndex } from './yugioh-releases';

const formats = ['ocg', 'ocg-sc', 'ocg-kr', 'ocg-ae', 'ocg-genesys', 'tcg-advanced', 'tcg-traditional', 'tcg-genesys', 'master-duel'];
const config: Config = {
  formats,
  overallRules: [],
  rules:        [
    ...releaseRules(),
    { id: announcementRuleId, kind: 'announcement', slug: 'announcement' },
    { id: crypto.randomUUID(), slug: 'fallback', cardIds: [], formats: [], status: 'legal', payload: {} },
  ],
};
const index = releaseIndex({
  ja: { 1: '2026-03-31', 2: '2026-04-01' },
  en: { 1: '2026-07-03', 23296: '2026-07-03' },
  cn: { 1: '2026-07-03' },
  ae: { 23296: '2026-08-22' },
  ko: { 2: '2026-07-03' },
}, new Date('2026-07-03T01:00:00Z'));
const formatFacts = { formatBanlist: { 'tcg-genesys': { a: 'score:2' } } };

test('preview uses regional days, the inclusive Genesys cutoff and ordered exceptions', () => {
  const facts = { ...formatFacts, ...index(1), card: { id: 'a', ...index(1).card }, prints: [] };
  const result = computeCardWithRuleTrace('yugioh', 'a', config, formats, facts);
  expect(result.legalities).toEqual({
    'ocg':             'legal', 'ocg-sc':          'legal', 'ocg-kr':          'unavailable', 'ocg-ae':          'unavailable',
    'ocg-genesys':     'legal', 'tcg-advanced':    'unavailable', 'tcg-traditional': 'unavailable',
    'tcg-genesys':     'unavailable', 'master-duel':     'legal',
  });
  const reordered = { ...config, rules: [config.rules.at(-2)!, ...config.rules.slice(0, -2), config.rules.at(-1)!] };
  expect(computeCardWithRuleTrace('yugioh', 'a', reordered, formats, facts).legalities).toMatchObject({ 'tcg-genesys': 'score:2' });
});

test('bulk excludes later releases, reports missing cards once and preserves digital legality', () => {
  const compute = createLegalityBatchCalculator({
    config, game: 'yugioh', formatFacts, formatNames: {}, availableFormats: formats,
  });
  const result = compute([1, 2, null, 99999, 23296].map((cid, i) => ({
    cardId:     String(i), name:       String(i), version:    '', facts:      { id: String(i) },
    releases:   index(cid), prints:     [], legalities: {},
  })));
  expect(result.cardChanges[0]?.legalities).toMatchObject({ 'tcg-advanced': 'unavailable', 'ocg-sc': 'legal' });
  expect(result.cardChanges[1]?.legalities).toMatchObject({ 'ocg': 'legal', 'ocg-genesys': 'unavailable' });
  expect(result.cardChanges[2]?.legalities).toMatchObject({ 'ocg': 'unavailable', 'master-duel': 'legal' });
  expect(result.cardChanges[4]?.legalities).toMatchObject({ 'ocg': 'unavailable', 'ocg-ae': 'unavailable' });
  expect(result.missingReleases?.map(row => row.cardId)).toEqual(['2', '3']);
});

test('inactive regional rules never require a snapshot for Master Duel alone', async () => {
  expect(await loadReleaseIndex({ ...config, formats: ['master-duel'] })).toBeUndefined();
});

test('regional presets retain stable identities across edits', () => {
  expect(releaseRules().map(rule => rule.id)).toEqual(releaseRules().map(rule => rule.id));
});

test('a draft requiring release dates fails closed before import and reads the published snapshot afterwards', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'regional-legality-'));
  const previous = readPathOverride('yugioh.data');
  setPathOverride('yugioh.data', directory);
  try {
    await expect(loadReleaseIndex(config)).rejects.toThrow('首发日期');
    await refreshBirthdays(directory, { signal: new AbortController().signal }, async (region, day) =>
      day === '07-03' ? [[region === 'en' ? 23296 : 1, '2020-07-03']] : []);
    const releases = await loadReleaseIndex(config);
    const regional = releases!(23296);
    const facts = { ...regional, prints: [] };
    const preview = computeCardWithRuleTrace('yugioh', 'a', config, formats, facts);
    const compute = createLegalityBatchCalculator({
      config, game: 'yugioh', formatFacts: {}, formatNames: {}, availableFormats: formats,
    });
    const batch = compute([{
      cardId: 'a', name: 'a', version: '', facts: { id: 'a' }, releases: regional, prints: [], legalities: {},
    }]);
    expect(batch.cardChanges[0]?.legalities).toEqual(preview.legalities);
    expect(preview.legalities).toMatchObject({ 'ocg': 'unavailable', 'tcg-advanced': 'legal' });
  } finally {
    setPathOverride('yugioh.data', previous);
    await rm(directory, { recursive: true, force: true });
  }
});
