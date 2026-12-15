import { expect, test } from 'bun:test';

import { projectCardLocalizations } from './cards-import';
import { parseCardsJson } from './cards-source';
import { projectChineseLocalizations } from './localizations';

test('keeps the official and community Chinese names in separate localizations', () => {
  expect(projectChineseLocalizations({
    official: { name: '官方译名', text: '官方卡文' },
    nwbbs:    'NW 译名',
    cnocg:    'CNOCG 译名',
    md:       '官方译名',
  })).toEqual([
    { locale: 'zhs', source: '', name: '官方译名', text: '官方卡文' },
    { locale: 'zhs', source: 'nwbbs', name: 'NW 译名' },
    { locale: 'zhs', source: 'cnocg', name: 'CNOCG 译名' },
    { locale: 'zhs', source: 'md', name: '官方译名' },
  ]);
});

test('keeps community translations when the card has no official Chinese localization', () => {
  expect(projectChineseLocalizations({ official: null, nwbbs: null, cnocg: '民间译名', md: null })).toEqual([
    { locale: 'zhs', source: 'cnocg', name: '民间译名' },
  ]);
});

test('uses the official Chinese card text without assigning the aggregate text to a translator', () => {
  const { cards } = parseCardsJson(JSON.stringify({
    4041: {
      cid:     4041,
      id:      46986414,
      cn_name: '聚合译名',
      sc_name: '转载的官方译名',
      nwbbs_n: 'NW 译名',
      text:    { desc: '来源不明的卡文' },
      data:    { type: 0x2000021, race: 8 },
    },
  }));
  const [card] = cards;
  if (!card) {
    throw new Error('Missing normalized card fixture');
  }

  expect(projectCardLocalizations(card, '1', {
    cardId:   4041,
    lang:     'cn',
    cardName: '官方译名',
    cardText: '官方卡文',
    packList: [],
  })).toEqual([
    { cardId: '1', locale: 'zhs', source: '', name: '官方译名', text: '官方卡文', typeline: '恶魔族／特殊召唤／效果' },
    { cardId: '1', locale: 'zhs', source: 'nwbbs', name: 'NW 译名', typeline: '恶魔族／特殊召唤／效果' },
  ]);
});
