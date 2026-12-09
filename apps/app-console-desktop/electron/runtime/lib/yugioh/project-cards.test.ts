import { expect, test } from 'bun:test';

import { planCardWrites } from './project-cards';

test('keeps canonical codes intact and skips an existing conflicting CID', () => {
  const records = [
    { cardId: '00000123', cid: 4000, text: 'Name' },
    { cardId: '300101001', cid: null, text: 'Skill' },
    { cardId: '46986414', cid: 4041, text: 'Dark Magician' },
    { cardId: '11111111', cid: null, text: 'Keep the existing CID' },
  ];
  const result = planCardWrites(records, [{ id: '99999999', cid: 4041 }, { id: '11111111', cid: 1111 }]);

  expect(result.cards).toEqual([
    { cardId: '00000123', cid: 4000, text: 'Name' },
    { cardId: '300101001', cid: null, text: 'Skill' },
    { cardId: '11111111', cid: 1111, text: 'Keep the existing CID' },
  ]);
  expect(result.conflicts).toEqual(['46986414']);
});
