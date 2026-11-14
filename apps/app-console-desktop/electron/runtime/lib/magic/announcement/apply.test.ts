import { describe, expect, test } from 'bun:test';

import { runApply, type ApplyAnnouncementInput, type ApplyInput, type ApplyItemInput } from './apply';

/** Builds a card-change announcement item with the standard nullable fields. */
function cardChange(overrides: Partial<ApplyItemInput> = {}): ApplyItemInput {
  return {
    id:            'item-1',
    type:          'card_change',
    effectiveDate: null,
    format:        '#tabletop',
    status:        'banned',
    score:         null,
    group:         null,
    cardId:        'card-a',
    setId:         null,
    ruleId:        null,
    relatedCards:  [],
    ...overrides,
  };
}

/** Supplies an empty replay input that tests can narrow to one behavior. */
function replay(overrides: Partial<ApplyInput> = {}): ApplyInput {
  return {
    formats:        [{ formatId: 'legacy', birthday: null, deathdate: null }],
    formatKeywords: { '#tabletop': ['legacy'] },
    sets:           [],
    announcements:  [],
    cardMeta:       {},
    groupCards:     {},
    setCards:       {},
    today:          '2024-01-05',
    ...overrides,
  };
}

/** Wraps one item in a replayable announcement. */
function announcement(item: ApplyItemInput, values: Partial<ApplyAnnouncementInput> = {}): ApplyAnnouncementInput {
  return {
    date:          '2024-01-01',
    effectiveDate: null,
    items:         [item],
    ...values,
  };
}

describe('configurable announcement format keywords', () => {
  test('expands configured targets while respecting format lifetime', () => {
    const input = replay({
      formats: [
        { formatId: 'standard', birthday: '2020-01-01', deathdate: null },
        { formatId: 'modern', birthday: '2010-01-01', deathdate: '2020-12-31' },
        { formatId: 'legacy', birthday: null, deathdate: null },
      ],
      formatKeywords: { '#tabletop': ['standard', 'modern', 'legacy'] },
      announcements:  [announcement(cardChange({ effectiveDate: '2021-01-02' }))],
      today:          '2021-01-05',
    });

    const result = runApply(input);
    expect(result.formats.map(format => [format.formatId, format.banlist.map(item => item.cardId)])).toEqual([
      ['standard', ['card-a']],
      ['modern', []],
      ['legacy', ['card-a']],
    ]);
    expect(result.projections[0]?.projection.formats).toEqual(['standard', 'legacy']);
  });

  test('does not apply an item before a format birthday', () => {
    const result = runApply(replay({
      formats:        [{ formatId: 'standard', birthday: '2020-01-01', deathdate: null }],
      formatKeywords: { '#tabletop': ['standard'] },
      announcements:  [announcement(cardChange({ effectiveDate: '2019-12-31' }))],
      today:          '2021-01-05',
    }));

    expect(result.formats[0]?.banlist).toEqual([]);
    expect(result.projections[0]?.projection.formats).toEqual([]);
  });

  test('reports and skips an old announcement keyword with no definition', () => {
    const result = runApply(replay({
      formatKeywords: { '#tabletop': ['legacy'] },
      announcements:  [announcement(cardChange({ format: '#retired' }))],
    }));

    expect(result.formats[0]?.banlist).toEqual([]);
    expect(result.projections[0]?.projection.formats).toEqual([]);
    expect(result.warnings).toContain('公告「2024-01-01」仍使用未配置的赛制词“#retired”，对应条目未重放。');
  });

  test('expands group members during replay and keeps their effective dates', () => {
    const result = runApply(replay({
      groupCards: { classic: ['card-a', 'card-b'] },
      cardMeta:   {
        'card-a': { typeMain: ['creature'], rarities: ['rare'], sets: [], releaseDate: '1993-08-05' },
        'card-b': { typeMain: ['creature'], rarities: ['rare'], sets: [], releaseDate: '1993-08-05' },
      },
      announcements: [announcement(cardChange({
        id:     'group-item',
        cardId: '#classic',
      }), { date: '2020-01-01', effectiveDate: '2020-02-01' })],
    }));

    expect(result.formats[0]?.banlist.map(item => item.cardId)).toEqual(['card-a', 'card-b']);
    expect(result.projections[0]?.projection.cards).toEqual([
      { cardId: 'card-a', status: 'banned', effectiveDate: '2020-02-01' },
      { cardId: 'card-b', status: 'banned', effectiveDate: '2020-02-01' },
    ]);
  });
});
