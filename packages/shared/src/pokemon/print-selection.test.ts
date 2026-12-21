import { describe, expect, test } from 'bun:test';

import {
  compareDefaultPrint,
  isCommonRarity,
  selectDefaultPrint,
  selectPrint,
  selectPrintForLocale,
  type PrintLocaleSource,
  type PrintSelectionCandidate,
} from './print-selection';

/** Builds one print candidate with deterministic defaults for ordering tests. */
function print(overrides: Partial<PrintSelectionCandidate>): PrintSelectionCandidate {
  return {
    set:            'english/test-set',
    number:         '001/100',
    lang:           'en',
    releaseDate:    '2024-01-01',
    stamp:          null,
    rarity:         'Common',
    illustrationId: null,
    ...overrides,
  };
}

describe('Pokémon print selection', () => {
  test('orders versions by release date, stamp, common rarity, natural number and set ID', () => {
    expect(compareDefaultPrint(print({ releaseDate: '2025-01-01' }), print({ releaseDate: '2024-01-01' })))
      .toBeLessThan(0);
    expect(compareDefaultPrint(print({ releaseDate: null }), print({ releaseDate: '2024-01-01' })))
      .toBeGreaterThan(0);
    expect(compareDefaultPrint(print({ stamp: '' }), print({ stamp: 'promo_stamp' }))).toBeLessThan(0);
    expect(compareDefaultPrint(print({ rarity: 'Common' }), print({ rarity: 'Uncommon' }))).toBeLessThan(0);
    expect(compareDefaultPrint(print({ rarity: 'Common (C)' }), print({ rarity: 'Uncommon (U)' }))).toBeLessThan(0);
    expect(compareDefaultPrint(print({ rarity: 'Common' }), print({ rarity: 'Common (C)' }))).toBe(0);
    expect(compareDefaultPrint(print({ number: '002/100' }), print({ number: '010/100' }))).toBeLessThan(0);
    expect(compareDefaultPrint(print({ number: '006/151' }), print({ number: '006/151†' }))).toBeLessThan(0);
    expect(compareDefaultPrint(print({ set: 'english/a-set' }), print({ set: 'english/b-set' }))).toBeLessThan(0);
  });

  test('sorts same-date prints in full page order', () => {
    const commonC = print({ set: 'english/a-set', number: '002/100', rarity: 'Common (C)' });
    const commonCDagger = print({ set: 'english/a-set', number: '002/100†', rarity: 'Common (C)' });
    const commonOtherSet = print({ set: 'english/b-set', number: '002/100', rarity: 'Common' });
    const commonLaterNumber = print({ set: 'english/a-set', number: '010/100', rarity: 'Common' });
    const uncommon = print({ set: 'english/a-set', number: '002/100', rarity: 'Uncommon' });
    const stamped = print({ set: 'english/a-set', number: '002/100', rarity: 'Common', stamp: 'special' });
    const prints = [stamped, commonLaterNumber, commonOtherSet, uncommon, commonCDagger, commonC];

    expect([...prints].sort(compareDefaultPrint)).toEqual([
      commonC,
      commonOtherSet,
      commonCDagger,
      commonLaterNumber,
      uncommon,
      stamped,
    ]);
  });

  test('prefers the requested locale and falls back to Japanese, English then other locales', () => {
    const english = print({ set: 'english/set', lang: 'en', releaseDate: '2025-01-01' });
    const japanese = print({ set: 'japanese/set', lang: 'ja', releaseDate: '2024-01-01' });
    const other = print({ set: 'french/set', lang: 'fr', releaseDate: '2026-01-01' });

    expect(selectDefaultPrint([english, japanese, other], 'en')).toBe(english);
    expect(selectDefaultPrint([english, japanese, other], 'zhs')).toBe(japanese);
    expect(selectDefaultPrint([other, english], 'zhs')).toBe(english);
    const zht = print({ set: 'zh-hant/set', lang: 'zht', releaseDate: '2020-01-01' });
    const korean = print({ set: 'korean/set', lang: 'ko', releaseDate: '2026-01-01' });
    expect(selectDefaultPrint([korean, zht], 'zhs')).toBe(zht);
  });

  test('recognizes common rarity across regional labels', () => {
    expect(isCommonRarity('Common')).toBe(true);
    expect(isCommonRarity('Common (C)')).toBe(true);
    expect(isCommonRarity('Uncommon')).toBe(false);
    expect(isCommonRarity('Uncommon (U)')).toBe(false);
    expect(isCommonRarity('Rare')).toBe(false);
    expect(isCommonRarity(null)).toBe(false);
  });

  test('narrows explicit set and number links and keeps locale fallback inside them', () => {
    const englishA = print({ set: 'english/a-set', number: '001/100', lang: 'en' });
    const japaneseA = print({ set: 'japanese/a-set', number: '001/100', lang: 'ja' });
    const englishB = print({ set: 'english/b-set', number: '002/100', lang: 'en', releaseDate: '2025-01-01' });

    expect(selectPrint([englishA, japaneseA, englishB], {
      locale: 'zhs',
      set:    'japanese/a-set',
      number: '001/100',
    })).toBe(japaneseA);
    expect(selectPrint([englishA, japaneseA, englishB], {
      locale: 'zhs',
      set:    'english/a-set',
    })).toBe(englishA);
    expect(selectPrint([englishA, japaneseA, englishB], {
      locale: 'en',
      set:    'missing/set',
    })).toBe(englishB);
  });

  test('switches from Japanese SV2a 006 and English MEW 006 to Simplified Chinese 151 006', () => {
    const zhsPrints = [
      print({
        set:            'zh-hans/journey-theme-pack',
        number:         '008/049',
        lang:           'zhs',
        releaseDate:    '2025-06-13',
        rarity:         null,
        illustrationId: 'charizard-ex-omex',
      }),
      print({
        set:            'zh-hans/battle-party-dream-together',
        number:         '015/177',
        lang:           'zhs',
        releaseDate:    '2025-02-28',
        rarity:         null,
        illustrationId: 'charizard-ex-omex',
      }),
      print({
        set:            'zh-hans/collect-151',
        number:         '006/151',
        lang:           'zhs',
        releaseDate:    '2025-01-17',
        rarity:         'Double Rare (RR)',
        illustrationId: 'charizard-ex-omex',
      }),
    ];
    const jaSource: PrintLocaleSource = {
      ...print({
        set:            'japanese/pokemon-card-151',
        number:         '006/165',
        lang:           'ja',
        releaseDate:    '2023-06-16',
        rarity:         'Double Rare (RR)',
        illustrationId: 'charizard-ex-omex',
      }),
      counterparts: [{ set: 'zh-hans/collect-151', number: '006/151', lang: 'zhs' }],
    };
    const enSource: PrintLocaleSource = {
      ...print({
        set:            'english/scarlet-violet-151',
        number:         '006/165',
        lang:           'en',
        releaseDate:    '2023-09-22',
        rarity:         'Double Rare',
        illustrationId: 'charizard-ex-omex',
      }),
      counterparts: [{ set: 'zh-hans/collect-151', number: '006/151', lang: 'zhs' }],
    };

    expect(selectPrintForLocale(jaSource, zhsPrints, 'zhs')).toBe(zhsPrints[2]);
    expect(selectPrintForLocale(enSource, zhsPrints, 'zhs')).toBe(zhsPrints[2]);
  });

  test('resolves language switching in same location, counterpart, set, illustration, latest order', () => {
    const source: PrintLocaleSource = {
      ...print({
        set:            'english/set',
        number:         '005/100',
        illustrationId: 'same-art',
      }),
      counterparts: [{ set: 'japanese/counterpart', number: '009/100', lang: 'ja' }],
    };
    const sameLocation = print({ set: 'english/set', number: '005/100', lang: 'ja', illustrationId: 'other' });
    const counterpart = print({ set: 'japanese/counterpart', number: '009/100', lang: 'ja', illustrationId: 'other' });
    const sameSet = print({ set: 'english/set', number: '020/100', lang: 'ja', illustrationId: 'other' });
    const sameArt = print({ set: 'japanese/art', number: '001/100', lang: 'ja', illustrationId: 'same-art' });
    const latest = print({
      set:            'japanese/latest',
      number:         '100/100',
      lang:           'ja',
      releaseDate:    '2026-01-01',
      illustrationId: 'other',
    });

    expect(selectPrintForLocale(source, [latest, sameArt, sameSet, counterpart, sameLocation], 'ja'))
      .toBe(sameLocation);
    expect(selectPrintForLocale(source, [latest, sameArt, sameSet, counterpart], 'ja')).toBe(counterpart);
    expect(selectPrintForLocale({ ...source, counterparts: [] }, [latest, sameArt, sameSet], 'ja')).toBe(sameSet);
    expect(selectPrintForLocale({ ...source, counterparts: [] }, [latest, sameArt], 'ja')).toBe(sameArt);
    expect(selectPrintForLocale({ ...source, counterparts: [], illustrationId: 'missing' }, [latest], 'ja'))
      .toBe(latest);
  });

  test('ignores reverse counterpart references and falls back by language before latest print', () => {
    const source: PrintLocaleSource = {
      ...print({ set: 'english/source', number: '001/100', illustrationId: 'source-art' }),
      counterparts: [],
    };
    const reverseReferenced = {
      ...print({
        set:            'japanese/other',
        number:         '002/100',
        lang:           'ja',
        releaseDate:    '2024-01-01',
        illustrationId: 'other-art',
      }),
      counterparts: [{ set: 'english/source', number: '001/100', lang: 'en' }],
    };
    const newer = print({
      set:            'japanese/newer',
      number:         '003/100',
      lang:           'ja',
      releaseDate:    '2025-01-01',
      illustrationId: 'different-art',
    });
    expect(selectPrintForLocale(source, [reverseReferenced, newer], 'ja')).toBe(newer);

    const english = print({
      set:            'english/newer',
      number:         '010/100',
      lang:           'en',
      releaseDate:    '2026-01-01',
      illustrationId: 'source-art',
    });
    const japanese = print({
      set:            'japanese/art',
      number:         '001/100',
      lang:           'ja',
      releaseDate:    '2020-01-01',
      illustrationId: 'source-art',
    });
    expect(selectPrintForLocale(source, [english, japanese], 'zhs')).toBe(japanese);
  });
});
