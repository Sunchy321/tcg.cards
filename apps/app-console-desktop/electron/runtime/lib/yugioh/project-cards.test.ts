import { expect, test } from 'bun:test';

import { planCardWrites, projectCardFacts } from './project-cards';

/** Builds one complete source fact record for projection checks. */
function sourceFacts(overrides: Partial<Parameters<typeof projectCardFacts>[0]> = {}) {
  return {
    ot:          1,
    setcode:     0n,
    type:        0x1 | 0x10,
    attack:      3000,
    defense:     2500,
    level:       8,
    race:        8192,
    attribute:   16,
    name:        null,
    description: null,
    ...overrides,
  };
}

test('derives the stored card ambit from source facts', () => {
  expect(projectCardFacts(sourceFacts()).ambit).toBe('primary');
  expect(projectCardFacts(sourceFacts({ type: 0x1 | 0x20 | 0x4000 })).ambit).toBe('additional');
  expect(projectCardFacts(sourceFacts({ ot: 64, type: 0x1 | 0x20 })).ambit).toBe('additional');
  expect(projectCardFacts(sourceFacts({ type: 0 })).ambit).toBe('full');
});

test('projection facts are deterministic for identical source facts', () => {
  const facts = sourceFacts({ type: 0x1 | 0x20 | 0x2000, ot: 1 });
  expect(projectCardFacts(facts)).toEqual(projectCardFacts(facts));
});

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
