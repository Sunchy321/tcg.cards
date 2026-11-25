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

test('copies active restrictions without converting source eligibility into bans', () => {
  const result = runApply(replay({
    formats: [
      { formatId: 'standard', birthday: null, deathdate: null },
      { formatId: 'vintage', birthday: null, deathdate: null },
      { formatId: 'legacy', birthday: null, deathdate: null },
    ],
    announcements: [
      announcement(cardChange({ id: 'restrict-card-a', format: 'vintage', status: 'restricted' })),
      announcement(cardChange({ id: 'release-card-a', format: 'vintage', status: 'legal' })),
      announcement(cardChange({ id: 'ban-card-b', format: 'vintage', cardId: 'card-b' })),
      announcement(cardChange({ id: 'exclude-card-b', format: 'vintage', cardId: 'card-b', status: 'unavailable' })),
      announcement(cardChange({ id: 'allow-card-c', format: 'vintage', cardId: 'card-c', status: 'legal' })),
      announcement(cardChange({ id: 'restrict-card-c', format: 'standard', cardId: 'card-c', status: 'restricted' })),
      announcement(cardChange({ id: 'copy', format: 'legacy', cardId: '#{clone:standard,vintage}' }), { date: '2024-01-02' }),
    ],
  }));

  expect(result.formats.find(format => format.formatId === 'legacy')?.banlist).toEqual([
    { cardId: 'card-c', status: 'banned', score: null, date: '2024-01-02', group: null },
  ]);
  expect(result.projections.find(item => item.id === 'copy')?.projection.cards).toEqual([
    { cardId: 'card-c', formatId: 'legacy', status: 'banned', score: null, effectiveDate: '2024-01-02', sourceFormats: ['standard'] },
  ]);
});

test('Standard Brawl inherits Standard set changes within its lifetime', () => {
  const result = runApply(replay({
    formats: [
      { formatId: 'standard', birthday: null, deathdate: null },
      { formatId: 'standard-brawl', birthday: '2020-01-01', deathdate: null },
    ],
    formatKeywords: {
      '#standard': ['standard', 'standard-brawl'],
      '#eternal':  ['standard-brawl'],
    },
    announcements: [
      announcement(cardChange({ type: 'set_change', format: 'standard', cardId: null, setId: 'early', status: 'legal' }), { date: '2019-01-01' }),
      announcement(cardChange({ type: 'set_change', format: 'standard-brawl', cardId: null, setId: 'old', status: 'legal' }), { date: '2020-01-01' }),
      announcement(cardChange({ type: 'set_change', format: 'standard', cardId: null, setId: 'old', status: 'legal' }), { date: '2019-02-01' }),
      announcement(cardChange({ type: 'set_change', format: 'standard', cardId: null, setId: 'old', status: 'unavailable' }), { date: '2021-01-01' }),
      announcement(cardChange({ type: 'set_change', format: '#standard', cardId: null, setId: 'new', status: 'legal' })),
      announcement(cardChange({ type: 'set_change', format: '#eternal', cardId: null, setId: 'extra', status: 'legal' })),
      announcement(cardChange({ format: 'standard' })),
      announcement(cardChange({ format: 'standard-brawl', cardId: 'card-b' })),
    ],
  }));

  expect(result.warnings).toEqual([]);
  expect(result.formats.map(format => [format.sets, format.banlist.map(item => item.cardId)])).toEqual([
    [['early', 'new'], ['card-a']],
    [['new'], ['card-b']],
  ]);
  expect(result.projections.map(item => item.projection.formats)).toEqual([
    ['standard'],
    ['standard-brawl'],
    ['standard'],
    ['standard', 'standard-brawl'],
    ['standard', 'standard-brawl'],
    [],
    ['standard'],
    ['standard-brawl'],
  ]);
});

test('Brawl formats and Gladiator inherit Historic sets and keep their own bans', () => {
  const result = runApply(replay({
    formats: [
      { formatId: 'historic', birthday: '2019-11-22', deathdate: null },
      { formatId: 'brawl', birthday: '2019-11-22', deathdate: null },
      { formatId: 'competitive-brawl', birthday: null, deathdate: null },
      { formatId: 'gladiator', birthday: null, deathdate: null },
    ],
    formatKeywords: { '#arena': ['brawl', 'historic', 'competitive-brawl'] },
    announcements:  [
      announcement(cardChange({ type: 'set_change', format: 'historic', cardId: null, setId: 'early', status: 'legal' }), { date: '2019-11-21' }),
      announcement(cardChange({ type: 'set_change', format: 'historic', cardId: null, setId: 'old', status: 'legal' }), { date: '2019-11-22' }),
      announcement(cardChange({ type: 'set_change', format: 'historic', cardId: null, setId: 'old', status: 'unavailable' }), { date: '2020-01-01' }),
      announcement(cardChange({ type: 'set_change', format: '#arena', cardId: null, setId: 'new', status: 'legal' })),
      announcement(cardChange({ format: 'historic' })),
      announcement(cardChange({ format: 'brawl', cardId: 'card-b' })),
      announcement(cardChange({ format: 'competitive-brawl', cardId: 'card-c', status: 'banned_as_commander' })),
      announcement(cardChange({ format: 'gladiator', cardId: 'card-d' })),
    ],
  }));

  expect(result.warnings).toEqual([]);
  expect(result.formats.map(format => [format.sets, format.banlist.map(item => [item.cardId, item.status])])).toEqual([
    [['new'], [['card-a', 'banned']]],
    [['new'], [['card-b', 'banned']]],
    [['new'], [['card-c', 'banned_as_commander']]],
    [['new'], [['card-d', 'banned']]],
  ]);
  expect(result.projections.slice(0, 4).map(item => item.projection.formats)).toEqual([
    [],
    ['historic', 'brawl', 'competitive-brawl', 'gladiator'],
    ['historic', 'brawl', 'competitive-brawl', 'gladiator'],
    ['brawl', 'historic', 'competitive-brawl', 'gladiator'],
  ]);
});

test('Tiny Leaders Reborn applies group bans only to cards within its mana limit', () => {
  const meta = { typeMain: ['sorcery'], rarities: ['rare'], sets: ['early'], releaseDate: '2023-01-01' };
  const result = runApply(replay({
    formats:       [{ formatId: 'tiny-leader-reborn', birthday: null, deathdate: null }],
    announcements: [announcement(cardChange({ format: 'tiny-leader-reborn', cardId: '#ante' }))],
    groupCards:    { ante: ['card-a', 'card-b', 'card-c'] },
    cardMeta:      {
      'card-a': { ...meta, maxCharacteristicManaValue: 3 },
      'card-b': { ...meta, maxCharacteristicManaValue: 4 },
      'card-c': { ...meta, maxCharacteristicManaValue: null },
    },
  }));

  expect(result.formats[0]?.sets).toBeNull();
  expect(result.formats[0]?.banlist).toEqual([
    { cardId: 'card-a', status: 'banned', score: null, date: '2024-01-01', group: 'ante' },
  ]);
  expect(result.projections[0]?.projection.cards).toEqual([
    { cardId: 'card-a', formatId: 'tiny-leader-reborn', status: 'banned', effectiveDate: '2024-01-01' },
  ]);
});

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
