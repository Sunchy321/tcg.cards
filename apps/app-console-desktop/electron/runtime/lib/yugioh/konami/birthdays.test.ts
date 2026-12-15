import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calendarDays, loadBirthdays, parseBirthdays, refreshBirthdays } from './birthdays';

const header = '<meta property="og:url" content="https://www.db.yugioh-card.com/yugiohdb/card_calendar?request_locale=ae">'
  + '<option value="11" selected class="m_11"><option value="14" selected class="d_14">';
const page = header + '<div class="sort_set"><div class="text">Total of 1 Card(s)</div>'
  + '<input class="cid" value="23382"><span class="release_date">2026-11-14</span>'
  + '<input class="link_value" value="/yugiohdb/card_search.action?ope=2&cid=23382&iid=1">';

test('reads the requested regional birthday and distinguishes empty days from broken responses', () => {
  expect(calendarDays).toHaveLength(366);
  expect(calendarDays).toContain('02-29');
  expect(parseBirthdays(page, 'ae', '11-14')).toEqual([[23382, '2026-11-14']]);
  expect(parseBirthdays(header + '<div class="no_data">No cards</div>', 'ae', '11-14')).toEqual([]);
  expect(() => parseBirthdays(page, 'en', '11-14')).toThrow();
  expect(() => parseBirthdays(page, 'ae', '11-13')).toThrow();
  expect(() => parseBirthdays(page.replace('of 1', 'of 2'), 'ae', '11-14')).toThrow();
  expect(() => parseBirthdays(header, 'ae', '11-14')).toThrow();
});

test('keeps the previous five-region snapshot when another region fails or returns no releases', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'neuron-'));
  try {
    const options = { signal: new AbortController().signal };
    await refreshBirthdays(directory, options, async (region, day) =>
      day === '11-14' ? [[region === 'en' ? 23296 : 23382, '2026-11-14']] : []);
    const saved = await loadBirthdays(directory);
    expect(saved.en['23296']).toBe('2026-11-14');
    expect(saved.ja['23296']).toBeUndefined();
    await expect(refreshBirthdays(directory, options, async () => [])).rejects.toThrow();
    await expect(refreshBirthdays(directory, options, async () => {
      throw new Error('network');
    })).rejects.toThrow();
    const cancellation = new AbortController();
    await expect(refreshBirthdays(directory, {
      signal:   cancellation.signal,
      progress: async ({ done }) => {
        if (done === 366 * 5) cancellation.abort();
      },
    }, async (_, day) => day === '01-01' ? [[1, '2020-01-01']] : [])).rejects.toThrow();
    expect(await loadBirthdays(directory)).toEqual(saved);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
