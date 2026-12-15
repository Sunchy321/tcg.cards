import { expect, test } from 'bun:test';

import { formatYugiohTypeline } from './card-text';

test('formats race first and ordered monster categories in each locale', () => {
  const specialFiend = { type: 0x1 | 0x20 | 0x2000000, race: 8 };
  expect(formatYugiohTypeline(specialFiend, 'zhs')).toBe('恶魔族／特殊召唤／效果');
  expect(formatYugiohTypeline(specialFiend, 'ja')).toBe('悪魔族／特殊召喚／効果');
  expect(formatYugiohTypeline(specialFiend, 'en')).toBe('Fiend／Special Summon／Effect');
});

test('orders extra deck frames, abilities and card frames like official type lines', () => {
  expect(formatYugiohTypeline({ type: 0x1 | 0x20 | 0x2000 | 0x1000, race: 8192 }, 'zhs'))
    .toBe('龙族／同步／协调／效果');
  expect(formatYugiohTypeline({ type: 0x1 | 0x20 | 0x40 | 0x1000000, race: 2 }, 'en'))
    .toBe('Spellcaster／Fusion／Pendulum／Effect');
  expect(formatYugiohTypeline({ type: 0x1 | 0x10 | 0x1000, race: 1 }, 'ja'))
    .toBe('戦士族／チューナー／通常');
});

test('formats spell/trap type lines and empty type facts', () => {
  expect(formatYugiohTypeline({ type: 0x2, race: 0 }, 'zhs')).toBe('魔法卡');
  expect(formatYugiohTypeline({ type: 0x4, race: 0 }, 'en')).toBe('Trap Card');
  expect(formatYugiohTypeline({ type: 0x2, race: 0 }, 'ja')).toBe('魔法カード');
  expect(formatYugiohTypeline({ type: null, race: 8 }, 'zhs')).toBeNull();
  expect(formatYugiohTypeline({ type: 0, race: 8 }, 'zhs')).toBeNull();
});
