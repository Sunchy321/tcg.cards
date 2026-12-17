import { describe, expect, test } from 'bun:test';

import {
  distribution,
  distributionSeries,
  distributions,
} from '../src/pokemon/schema/data/cardcorpus/distribution';
import {
  externalIds,
  marketplaceSet,
  marketplaceSets,
  tcgdexExternalIds,
  tcgdexUnpairedIds,
  unpairedIds,
} from '../src/pokemon/schema/data/cardcorpus/marketplace';
import { moved } from '../src/pokemon/schema/data/cardcorpus/moved';

/** Minimal card summary used inside one distribution variant entry. */
function distributionCardFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:          'card',
    set:            'english/pop-series-1',
    id:             '17',
    name:           'Tyranitar ex',
    englishName:    'Tyranitar ex',
    number:         { printed: '17/17', short: '17' },
    rarity:         'Ultra Rare',
    cardType:       'pokemon',
    language:       'en',
    released:       { date: '2004-09-01', sort: '2004-09-01.00 english/pop-series-1 00016' },
    defaultVariant: 'non-holo',
    extraCard:      'kept',
    ...overrides,
  };
}

/** Minimal valid individual distribution fixture with sets and variants. */
function distributionFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:       '2007-spring-collector-s-tins',
    name:     '2007 Spring Collector\'s Tins',
    short:    '2007 Spring',
    category: 'product_promotion',
    series:   {
      $kind:       'distribution-series',
      id:          'collector-s-tins',
      name:        'Collector\'s Tins',
      extraSeries: 'kept',
    },
    description: { text: 'The tins held four booster packs.' },
    sets:        [{
      $kind:        'set',
      id:           'english/2009-energies',
      name:         '2009 Energies',
      catalog:      'english',
      released:     { date: '2009-01-01' },
      cardCount:    8,
      variantCount: 8,
      image:        'a'.repeat(32),
      as:           'prize',
      region:       'North America',
      extraSet:     'kept',
    }],
    variants: [{
      ...distributionCardFixture(),
      variant: {
        $kind:   'variant',
        set:     'english/pop-series-1',
        card:    '17',
        id:      'cosmos-holo',
        name:    'Pixel cosmos holo',
        picture: {
          front: {
            image: 'b'.repeat(32),
            of:    {
              $kind: 'variant',
              set:   'english/pop-series-1',
              card:  '17',
              id:    'non-holo',
            },
          },
        },
        extraVariant: 'kept',
      },
      as:         'staff',
      region:     'Europe',
      extraEntry: 'kept',
    }],
    extraDistribution: 'kept',
    ...overrides,
  };
}

/** Minimal distributions summary fixture with both distributions and series. */
function distributionsFixture(overrides: Record<string, unknown> = {}) {
  return {
    distributionCount: 1,
    distributions:     [{
      id:           '2007-spring-collector-s-tins',
      name:         '2007 Spring Collector\'s Tins',
      category:     'product_promotion',
      series:       { $kind: 'distribution-series', id: 'collector-s-tins', name: 'Collector\'s Tins' },
      variantCount: 6,
      setCount:     0,
      catalogs:     ['english'],
      extraSummary: 'kept',
    }],
    series: [{
      id:            'collector-s-tins',
      name:          'Collector\'s Tins',
      category:      'product_promotion',
      distributions: [{ $kind: 'distribution', id: '2007-spring-collector-s-tins' }],
      variantCount:  6,
      catalogs:      ['english'],
      extraSeries:   'kept',
    }],
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Minimal distribution series fixture with a rich member summary. */
function distributionSeriesFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:            'collector-s-tins',
    name:          'Collector\'s Tins',
    category:      'product_promotion',
    description:   { text: 'Seasonal tins.' },
    distributions: [{
      $kind:        'distribution',
      id:           '2007-spring-collector-s-tins',
      name:         '2007 Spring Collector\'s Tins',
      short:        '2007 Spring',
      variantCount: 6,
      setCount:     0,
      catalogs:     ['english'],
      image:        'c'.repeat(32),
      extraMember:  'kept',
    }],
    extraSeries: 'kept',
    ...overrides,
  };
}

/** Minimal per-set marketplace file fixture covering card and variant products. */
function marketplaceSetFixture(overrides: Record<string, unknown> = {}) {
  return {
    set:   'english/base-set',
    cards: {
      '003': {
        tcgplayer:  [477367],
        cardmarket: [871795],
        variants:   {
          'non-holo': {
            tcgplayer:    { product: 477367, subtype: 'normal', extraTcgplayer: 'kept' },
            cardmarket:   { product: 871795, reverseHolo: true, extraCardmarket: 'kept' },
            extraVariant: 'kept',
          },
        },
        extraCard: 'kept',
      },
    },
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Minimal marketplace set listing fixture. */
function marketplaceSetsFixture(overrides: Record<string, unknown> = {}) {
  return {
    sets:      ['english/base-set'],
    hashes:    { 'english/base-set': '0123456789abcdef' },
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Minimal external id pointer fixtures for one card and one variant. */
function externalIdPointerFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:      'card',
    set:        'english/base-set',
    id:         '007',
    extraField: 'kept',
    ...overrides,
  };
}

describe('CardCorpus distribution models', () => {
  test('parses distribution details, series records and summary listings with unknown fields preserved', () => {
    const parsed = distribution.parse(distributionFixture());
    expect(parsed.id).toBe('2007-spring-collector-s-tins');
    expect(parsed.category).toBe('product_promotion');
    expect(parsed.series).toMatchObject({ id: 'collector-s-tins', extraSeries: 'kept' });
    expect(parsed.sets?.[0]).toMatchObject({
      id:       'english/2009-energies',
      as:       'prize',
      extraSet: 'kept',
    });
    expect(parsed.variants[0]).toMatchObject({
      variant:    { id: 'cosmos-holo', extraVariant: 'kept' },
      as:         'staff',
      extraEntry: 'kept',
    });
    expect(parsed.variants[0]?.extraCard).toBe('kept');
    expect(parsed.extraDistribution).toBe('kept');

    const summary = distributions.parse(distributionsFixture());
    expect(summary.distributionCount).toBe(1);
    expect(summary.distributions[0]?.extraSummary).toBe('kept');
    expect(summary.series[0]?.extraSeries).toBe('kept');
    expect(summary.extraRoot).toBe('kept');

    const series = distributionSeries.parse(distributionSeriesFixture());
    expect(series.distributions[0]).toMatchObject({
      id:           '2007-spring-collector-s-tins',
      variantCount: 6,
      extraMember:  'kept',
    });
    expect(series.extraSeries).toBe('kept');
  });

  test('rejects invalid categories, catalogs and incomplete variant pointers', () => {
    expect(distribution.safeParse(distributionFixture({ category: 'unknown' })).success).toBe(false);
    expect(distribution.safeParse(distributionFixture({
      sets: [{ ...distributionFixture().sets[0], catalog: 'unknown' }],
    })).success).toBe(false);
    expect(distribution.safeParse(distributionFixture({
      variants: [{ ...distributionFixture().variants[0], variant: { $kind: 'card', set: 's', id: '1', name: 'N' } }],
    })).success).toBe(false);
    expect(distributions.safeParse(distributionsFixture({
      series: [{ ...distributionsFixture().series[0], catalogs: ['unknown'] }],
    })).success).toBe(false);
    expect(distributionSeries.safeParse(distributionSeriesFixture({
      distributions: [{ $kind: 'distribution', id: 'missing', variantCount: -1 }],
    })).success).toBe(false);
  });
});

describe('CardCorpus marketplace and external id models', () => {
  test('parses marketplace cards and variants, paired ids and unpaired reasons with unknown fields preserved', () => {
    const parsedMarketplace = marketplaceSet.parse(marketplaceSetFixture());
    expect(parsedMarketplace.set).toBe('english/base-set');
    expect(parsedMarketplace.cards['003']?.extraCard).toBe('kept');
    expect(parsedMarketplace.cards['003']?.variants?.['non-holo']).toMatchObject({
      tcgplayer:    { product: 477367, subtype: 'normal', extraTcgplayer: 'kept' },
      cardmarket:   { product: 871795, reverseHolo: true, extraCardmarket: 'kept' },
      extraVariant: 'kept',
    });
    expect(parsedMarketplace.extraRoot).toBe('kept');

    const parsedSets = marketplaceSets.parse(marketplaceSetsFixture());
    expect(parsedSets.sets).toEqual(['english/base-set']);
    expect(parsedSets.hashes['english/base-set']).toBe('0123456789abcdef');
    expect(parsedSets.extraRoot).toBe('kept');

    const parsedExternal = externalIds.parse({
      cardCount: 2,
      cards:     {
        'base1-7': externalIdPointerFixture(),
        'bp-1':    externalIdPointerFixture({
          $kind:  'variant',
          set:    'english/best-of-game',
          card:   '1',
          id:     'reverse-cosmos-holo',
          cardId: 'ignored',
        }),
      },
      extraRoot: 'kept',
    });
    expect(parsedExternal.cards['base1-7']?.extraField).toBe('kept');
    expect(parsedExternal.cards['bp-1']).toMatchObject({ $kind: 'variant', card: '1' });

    const parsedTcgdex = tcgdexExternalIds.parse({
      cardCount: 2,
      cards:     {
        en: { '2011bw-1': externalIdPointerFixture({ id: '1', set: 'english/mcdonald-s-black-white-2011' }) },
        fr: { '2011bw-1': externalIdPointerFixture({ id: '1', set: 'french/mcdonald-s-black-white-2011' }) },
      },
    });
    expect(Object.keys(parsedTcgdex.cards)).toEqual(['en', 'fr']);

    const parsedUnpaired = unpairedIds.parse({
      checkedCount: 1,
      notYetCount:  1,
      checked:      { 605408: 'Sells two prints as one product.' },
      notYet:       { 273703: 'Not paired yet.' },
      extraRoot:    'kept',
    });
    expect(parsedUnpaired.checked['605408']).toBe('Sells two prints as one product.');

    const parsedTcgdexUnpaired = tcgdexUnpairedIds.parse({
      checkedCount: 1,
      notYetCount:  1,
      checked:      { en: { 'bwp-BW77': 'Never released.' } },
      notYet:       { fr: { 'bwp-BW77': 'Not paired yet.' } },
    });
    expect(parsedTcgdexUnpaired.notYet.fr?.['bwp-BW77']).toBe('Not paired yet.');
  });

  test('rejects invalid marketplace hashes, negative product ids and variant pointers without card ids', () => {
    expect(marketplaceSets.safeParse(marketplaceSetsFixture({
      hashes: { 'english/base-set': 'not-a-hash' },
    })).success).toBe(false);
    expect(marketplaceSet.safeParse(marketplaceSetFixture({
      cards: {
        '003': {
          variants: { 'non-holo': { tcgplayer: { product: -1, subtype: 'normal' } } },
        },
      },
    })).success).toBe(false);
    expect(externalIds.safeParse({
      cardCount: 1,
      cards:     { broken: { $kind: 'variant', set: 'english/base-set', id: 'reverse' } },
    }).success).toBe(false);
    expect(unpairedIds.safeParse({
      checkedCount: 1,
      notYetCount:  0,
      checked:      { id: 4 },
      notYet:       {},
    }).success).toBe(false);
  });
});

describe('CardCorpus moved address model', () => {
  test('parses move, merge, split and remove declarations with unknown fields preserved', () => {
    const parsed = moved.parse({
      moved: [
        {
          from:       { $kind: 'card', set: 'english/base-set', id: '007', extraFrom: 'kept' },
          moved:      { $kind: 'card', set: 'english/base-set', id: '008', extraTarget: 'kept' },
          extraEntry: 'kept',
        },
        {
          from:   { $kind: 'set', id: 'english/old-set' },
          merged: { $kind: 'set', id: 'english/new-set' },
        },
        {
          from:  { $kind: 'variant', set: 'english/base-set', card: '007', id: 'plain' },
          split: [
            { $kind: 'variant', set: 'english/base-set', card: '007', id: 'part-a' },
            { $kind: 'variant', set: 'english/base-set', card: '007', id: 'part-b' },
          ],
        },
        {
          from:    { $kind: 'painting', id: 'pikachu-old' },
          removed: true,
        },
      ],
      extraRoot: 'kept',
    });
    expect(parsed.moved).toHaveLength(4);
    expect(parsed.moved[0]).toMatchObject({
      from:       { extraFrom: 'kept' },
      moved:      { extraTarget: 'kept' },
      extraEntry: 'kept',
    });
    expect(parsed.moved[2]?.split).toHaveLength(2);
    expect(parsed.moved[3]?.removed).toBe(true);
    expect(parsed.extraRoot).toBe('kept');
  });

  test('rejects missing or multiple outcomes, short splits and incomplete addresses', () => {
    expect(moved.safeParse({
      moved: [{ from: { $kind: 'card', set: 'english/base-set', id: '007' } }],
    }).success).toBe(false);
    expect(moved.safeParse({
      moved: [{
        from:    { $kind: 'card', set: 'english/base-set', id: '007' },
        moved:   { $kind: 'card', set: 'english/base-set', id: '008' },
        removed: true,
      }],
    }).success).toBe(false);
    expect(moved.safeParse({
      moved: [{
        from:  { $kind: 'card', set: 'english/base-set', id: '007' },
        split: [{ $kind: 'card', set: 'english/base-set', id: '008' }],
      }],
    }).success).toBe(false);
    expect(moved.safeParse({
      moved: [{ from: { $kind: 'variant', set: 'english/base-set', id: 'plain' }, removed: true }],
    }).success).toBe(false);
    expect(moved.safeParse({
      moved: [{ from: { $kind: 'card', set: 'english/base-set', id: '007' }, merged: { $kind: 'unknown', id: 'x' } }],
    }).success).toBe(false);
  });
});
