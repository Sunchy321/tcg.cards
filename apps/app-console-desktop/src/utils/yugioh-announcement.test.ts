import { expect, test } from 'bun:test';
import { announcementToYaml, yamlToAnnouncement } from './announcement-form-yaml';
import { ocgForm } from './yugioh-announcement';

for (const mode of ['changes', 'full']) {
  test('OCG ' + mode + ' round-trips numeric card codes and individual dates through YAML', () => {
    const parsed = yamlToAnnouncement(`
mode: ${mode}
source: konami
date: 2026-03-10
effectiveDate: 2026-04-01
name: OCG
items:
  - cardId: 1234
    status: limited
  - cardId: 5678
    status: semi-limited
    effectiveDate: 2026-05-01
`, ocgForm);
    if (!parsed.ok) {
      throw new Error(parsed.errors.join(', '));
    }
    expect(parsed.form.mode).toBe(mode);
    expect(parsed.form.items[0]?.cardId).toBe('1234');
    expect(parsed.form.items[1]?.effectiveDate).toBe('2026-05-01');
    expect(yamlToAnnouncement(announcementToYaml(parsed.form, ocgForm), ocgForm)).toEqual(parsed);
  });
}

test('Genesys YAML preserves zero points and rejects fractional points', () => {
  const yaml = 'format: tcg-genesys\nmode: changes\nitems: [{cardId: 1, score: 0}]';
  const result = yamlToAnnouncement(yaml, ocgForm);
  expect(result).toMatchObject({ ok: true, form: { format: 'tcg-genesys', items: [{ score: 0 }] } });
  if (result.ok) {
    expect(yamlToAnnouncement(announcementToYaml(result.form, ocgForm), ocgForm)).toEqual(result);
  }
  expect(yamlToAnnouncement(yaml.replace('score: 0', 'score: 0.5'), ocgForm).ok).toBe(false);
});

test('Trinity YAML preserves bans, half points and point removals together', () => {
  const yaml = 'format: trinity\nmode: changes\nitems: [{cardId: 1, score: 0.5}, {cardId: 2, status: banned}, {cardId: 3, score: 0}]';
  const result = yamlToAnnouncement(yaml, ocgForm);
  if (!result.ok) {
    throw new Error(result.errors.join(', '));
  }
  expect(result.form.items.map(item => [item.status, item.score])).toEqual([['score', 0.5], ['banned', null], ['score', 0]]);
  expect(yamlToAnnouncement(announcementToYaml(result.form, ocgForm), ocgForm)).toEqual(result);
  expect(yamlToAnnouncement(yaml.replace('0.5', '0.25'), ocgForm).ok).toBe(false);
});

test('community YAML derives the publisher from the format even after switching formats', () => {
  for (const format of ['trinity', 'domain', 'goat', 'edison', 'the-project']) {
    const yaml = 'format: ' + format + '\nsource: konami\nmode: full\nitems: [{cardId: 1, status: banned}]';
    const result = yamlToAnnouncement(yaml, ocgForm);
    expect(result).toMatchObject({ ok: true, form: { source: format } });
    if (result.ok) {
      expect(announcementToYaml(result.form, ocgForm)).toContain('source: ' + format);
    }
  }
});

test('legal reopens as zero in both points editors', () => {
  for (const format of ['ocg-genesys', 'trinity']) {
    const yaml = 'format: ' + format + '\nmode: changes\nitems: [{cardId: 1, status: legal}]';
    expect(yamlToAnnouncement(yaml, ocgForm)).toEqual(yamlToAnnouncement(yaml.replace('status: legal', 'score: 0'), ocgForm));
  }
});
