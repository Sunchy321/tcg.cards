import { expect, test } from 'bun:test';

const poolFactsModulePath = './hearthstone-pool-facts';

test('maps Battlegrounds client tags to rule facts', async () => {
  const poolFactsModule = await import(poolFactsModulePath).catch(() => null);
  const battlegroundsPoolFacts = poolFactsModule?.battlegroundsPoolFacts;

  expect(typeof battlegroundsPoolFacts).toBe('function');
  if (typeof battlegroundsPoolFacts !== 'function') {
    return;
  }

  const facts = battlegroundsPoolFacts([
    { cardId: 'spell-a', tagName: 'IS_BACON_POOL_SPELL', tagValue: 1 },
    { cardId: 'hero-a', tagName: 'BACON_HERO_CAN_BE_DRAFTED', tagValue: 1 },
    { cardId: 'hero-b', tagName: 'BACON_HERO_CAN_BE_DRAFTED', tagValue: 0 },
  ]);

  expect(facts).toEqual({
    'spell-a': { battlegroundsTavernSpell: true, battlegroundsHeroDraftable: false },
    'hero-a':  { battlegroundsTavernSpell: false, battlegroundsHeroDraftable: true },
    'hero-b':  { battlegroundsTavernSpell: false, battlegroundsHeroDraftable: false },
  });
});
