import { describe, expect, test } from 'bun:test';

import { cardLegalityForFormat } from './legality';

describe('Magic deck legality lookup', () => {
  test('applies an overall state to every selected format', () => {
    expect(cardLegalityForFormat('banned', 'standard')).toBe('banned');
    expect(cardLegalityForFormat('banned', 'legacy')).toBe('banned');
  });

  test('reads a selected format and keeps missing entries undefined', () => {
    expect(cardLegalityForFormat({ standard: 'legal' }, 'standard')).toBe('legal');
    expect(cardLegalityForFormat({ standard: 'legal' }, 'legacy')).toBeUndefined();
  });
});
