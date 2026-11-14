import { describe, expect, test } from 'bun:test';

import { formats } from '@tcg-cards/model/magic/schema/basic';

import { magicLegalityValues } from './export-magic';

describe('Magic local search legality projection', () => {
  test('indexes an overall status under every known format', () => {
    expect(magicLegalityValues('banned')).toEqual(formats.map(format => `${format}=banned`));
  });

  test('keeps only the formats stored in a format map', () => {
    expect(magicLegalityValues({ standard: 'legal', legacy: 'restricted' })).toEqual([
      'standard=legal',
      'legacy=restricted',
    ]);
  });
});
