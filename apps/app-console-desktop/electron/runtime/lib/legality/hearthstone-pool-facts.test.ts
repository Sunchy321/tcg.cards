import { expect, test } from 'bun:test';

import { battlegroundsPoolFacts, trinketPoolMemberIds } from './hearthstone-pool-facts';

test('lists only distinct current trinkets for the read-only pool', () => {
  const active = { cardId: 'trinket', tagName: 'BACON_TRINKET', tagValue: 1, isReferenceTag: false };
  expect(trinketPoolMemberIds([
    active,
    { ...active, cardId: 'another-trinket' },
    active,
    { ...active, cardId: 'removed', tagValue: 0 },
    { ...active, cardId: 'selector', isReferenceTag: true },
  ])).toEqual(['another-trinket', 'trinket']);
});

test('maps Battlegrounds client tags to rule facts', () => {
  const facts = battlegroundsPoolFacts([
    { cardId: 'spell-a', tagName: 'IS_BACON_POOL_SPELL', tagValue: 1, isReferenceTag: false },
    { cardId: 'hero-a', tagName: 'BACON_HERO_CAN_BE_DRAFTED', tagValue: 1, isReferenceTag: false },
    { cardId: 'hero-b', tagName: 'BACON_HERO_CAN_BE_DRAFTED', tagValue: 0, isReferenceTag: false },
  ]);

  expect(facts).toEqual({
    'spell-a': { battlegroundsTavernSpell: true, battlegroundsHeroDraftable: false, battlegroundsTrinketInPool: false, battlegroundsDarkGift: false },
    'hero-a':  { battlegroundsTavernSpell: false, battlegroundsHeroDraftable: true, battlegroundsTrinketInPool: false, battlegroundsDarkGift: false },
    'hero-b':  { battlegroundsTavernSpell: false, battlegroundsHeroDraftable: false, battlegroundsTrinketInPool: false, battlegroundsDarkGift: false },
  });
});

test('recognizes active trinket and Battlegrounds Dark Gift markers on the selected patch', () => {
  const facts = battlegroundsPoolFacts([
    { cardId: 'active', tagName: 'BACON_TRINKET', tagValue: 1, isReferenceTag: false },
    { cardId: 'placeholder', tagName: 'BACON_IS_POTENTIAL_TRINKET', tagValue: 1, isReferenceTag: false },
    { cardId: 'gift', tagName: null, tagId: 4855, tagValue: 1, isReferenceTag: false },
    { cardId: 'constructed-gift', tagName: 'DARK_GIFT', tagId: 3627, tagValue: 1, isReferenceTag: false },
  ], ['active', 'removed', 'placeholder', 'gift', 'constructed-gift']);

  for (const cardId of ['removed', 'placeholder', 'gift', 'constructed-gift']) {
    expect(facts[cardId]?.battlegroundsTrinketInPool).toBe(false);
  }
  expect(facts.active?.battlegroundsTrinketInPool).toBe(true);
  expect(facts.gift?.battlegroundsDarkGift).toBe(true);
  expect(facts['constructed-gift']?.battlegroundsDarkGift).toBe(false);
});

test('does not treat referenced trinket tags as pool membership', () => {
  const facts = battlegroundsPoolFacts([
    { cardId: 'selector', tagName: 'BACON_TRINKET', tagValue: 1, isReferenceTag: true },
    { cardId: 'trinket', tagName: 'BACON_TRINKET', tagValue: 1, isReferenceTag: false },
    { cardId: 'trinket', tagName: 'BACON_TRINKET', tagValue: 0, isReferenceTag: true },
  ], ['selector', 'trinket']);

  expect(facts.selector?.battlegroundsTrinketInPool).toBe(false);
  expect(facts.trinket?.battlegroundsTrinketInPool).toBe(true);
});
