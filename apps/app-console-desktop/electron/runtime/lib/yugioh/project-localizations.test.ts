import { expect, test } from 'bun:test';

import { planOfficialLocalizations } from './project-localizations';

test('matches official card text by CID and keeps the preferred Chinese source', () => {
  const card = { id: '7', cid: 4041 };
  const output = planOfficialLocalizations({
    cards:  [card, { id: '8', cid: null }, { id: '9', cid: 9999 }],
    neuron: [
      { cid: 4041, locale: 'ja', data: { cid: 4041, locale: 'ja', name: 'ブラック・マジシャン', text: '日文卡文', imageIds: [], specItems: [], prints: [] } },
      { cid: 4041, locale: 'cn', data: { cid: 4041, locale: 'cn', name: '另一个官方名称', imageIds: [], specItems: [], prints: [] } },
      { cid: 5000, locale: 'ja', data: { cid: 5000, locale: 'ja', name: '未匹配卡牌', imageIds: [], specItems: [], prints: [] } },
      { cid: 9999, locale: 'ja', data: null },
    ],
    chinese: [{ cid: 4041, data: { cardId: 4041, lang: 'cn', cardName: '黑魔术师', cardText: '官方简中卡文', packList: [] } }],
  });

  expect(output.rows).toEqual([
    expect.objectContaining({ cardId: '7', locale: 'ja', source: '', name: 'ブラック・マジシャン', description: '日文卡文' }),
    expect.objectContaining({ cardId: '7', locale: 'zhs', source: '', name: '黑魔术师', description: '官方简中卡文' }),
  ]);
  expect(output.unmatched).toBe(1);
});
