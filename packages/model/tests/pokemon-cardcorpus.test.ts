import { describe, expect, test } from 'bun:test';

import {
  collections,
  eras,
  formats,
  lines,
  manifest,
} from '../src/pokemon/schema/data/cardcorpus/metadata';
import { vocabulary } from '../src/pokemon/schema/data/cardcorpus/vocabulary';

/** Minimal valid metadata manifest fixture with unknown fields. */
function manifestFixture() {
  return {
    name:        'CardCorpus',
    description: 'Fixture dataset',
    version:     '2.0.0',
    extra:       'kept',
    pictures:    { sized: 'https://img.example/{width}/{id}', widths: [240], extra: true },
    prices:      {
      latest:  'https://prices.example/{set}',
      sets:    'https://prices.example/sets?sets={sets}',
      history: 'https://prices.example/history/{set}/{card}',
      rates:   'https://prices.example/rates',
      schemas: { latest: 'a', sets: 'b', history: 'c', rates: 'd' },
    },
    docs:         { guide: 'docs/guide.md', reference: 'docs/reference.md' },
    marketplaces: { tcgplayer: 'https://tcgplayer.example/{product}', cardmarket: 'https://cardmarket.example/{product}' },
    catalogs:     [{
      id:           'english',
      name:         'English',
      language:     'en',
      languages:    ['en', 'ja'],
      setCount:     1,
      cardCount:    2,
      variantCount: 3,
      nestedExtra:  { kept: true },
    }],
    counts:   { setCount: 1, cardCount: 2 },
    files:    [{ file: 'index.json', schema: 'schema/index.schema.json', extra: 1 }],
    pointers: { set: { file: 'sets/{id}.json', path: [] } },
  };
}

/** Minimal valid vocabulary fixture with unknown entry fields. */
function vocabularyFixture() {
  return {
    role: {
      standard: { label: 'Standard copy', description: 'Ordinary copy.', useCount: 1, extra: 'kept' },
    },
    differs:      {},
    finish:       {},
    material:     {},
    edition:      { first_edition: { label: '1st Edition', mark: 'first_edition', order: 1, useCount: 1 } },
    stamp:        {},
    errorState:   {},
    distribution: {},
    rarity:       {},
    rarityTier:   {},
    catalog:      { english: { label: 'English', short: 'EN', language: 'en', order: 1, useCount: 1 } },
    language:     { en: { label: 'English', catalog: 'english', codeMark: 'EN', useCount: 1 } },
    setType:      {},
    setLink:      {},
    cardType:     {},
    piece:        {},
  };
}

/** Minimal valid eras fixture with a pointer to one set. */
function erasFixture() {
  return {
    eraCount: 1,
    eras:     [{
      catalog:  'english',
      id:       'english/original-series',
      name:     'Original Series',
      position: 300,
      sets:     [{ $kind: 'set', id: 'english/base-set', extra: 'kept' }],
      eraExtra: true,
    }],
  };
}

/** Minimal valid lines fixture grouping two sets. */
function linesFixture() {
  return {
    lineCount: 1,
    lines:     [{
      id:      'english/trainer-deck',
      catalog: 'english',
      name:    'Trainer Deck',
      sets:    [
        { $kind: 'set', id: 'english/trainer-deck-a', name: 'Trainer Deck A', part: 'A' },
        { $kind: 'set', id: 'english/trainer-deck-b', name: 'Trainer Deck B', part: 'B' },
      ],
    }],
  };
}

/** Minimal valid collections fixture with one section and variant pointer. */
function collectionsFixture() {
  return {
    collections: [{
      id:          'sample-collection',
      title:       'Sample Collection',
      updated:     '2026-01-01',
      description: 'A sample.',
      coverage:    'Everything.',
      sections:    [{
        id:          'section',
        title:       'Section',
        description: { text: 'Section text.', extra: 'kept' },
        see:         [{
          $kind:      'set',
          id:         'english/base-set',
          name:       'Base Set',
          languages:  ['en'],
          extraField: 'kept',
        }],
        variants: [{
          $kind:    'card',
          set:      'english/base-set',
          id:       '001',
          language: 'en',
          extra:    'kept',
        }],
      }],
    }],
  };
}

/** Minimal valid formats fixture for one catalog. */
function formatsFixture() {
  return {
    asOf:         '2026-01-01',
    catalogCount: 1,
    catalogs:     [{
      catalog:   'english',
      organizer: 'Play! Pokémon',
      formats:   [{
        id:    'standard',
        name:  'Standard',
        marks: ['H'],
        since: '2026-01-01',
      }],
    }],
  };
}

describe('CardCorpus metadata models', () => {
  test('parses all six metadata categories and preserves unknown nested fields', () => {
    const manifestParsed = manifest.parse(manifestFixture());
    expect(manifestParsed.extra).toBe('kept');
    expect(manifestParsed.catalogs[0]?.nestedExtra).toEqual({ kept: true });
    expect(manifestParsed.pictures.extra).toBe(true);

    const vocabularyParsed = vocabulary.parse(vocabularyFixture());
    expect(vocabularyParsed.role.standard?.extra).toBe('kept');

    const erasParsed = eras.parse(erasFixture());
    expect(erasParsed.eras[0]?.eraExtra).toBe(true);
    expect(erasParsed.eras[0]?.sets[0]?.extra).toBe('kept');

    expect(lines.parse(linesFixture()).lines[0]?.sets[0]?.part).toBe('A');

    const collectionsParsed = collections.parse(collectionsFixture());
    expect(collectionsParsed.collections[0]?.sections[0]?.description.extra).toBe('kept');
    expect(collectionsParsed.collections[0]?.sections[0]?.see?.[0]?.extraField).toBe('kept');
    expect(collectionsParsed.collections[0]?.sections[0]?.variants[0]?.extra).toBe('kept');

    expect(formats.parse(formatsFixture()).catalogs[0]?.formats[0]?.marks).toEqual(['H']);
  });

  test('rejects missing required fields and invalid enum values', () => {
    const missingVersion = { ...manifestFixture(), version: undefined };
    expect(manifest.safeParse(missingVersion).success).toBe(false);

    const badLineCount = { ...linesFixture(), lineCount: 'one' };
    expect(lines.safeParse(badLineCount).success).toBe(false);

    const badCatalog = {
      ...manifestFixture(),
      catalogs: [{ ...manifestFixture().catalogs[0], id: 'unknown' }],
    };
    expect(manifest.safeParse(badCatalog).success).toBe(false);

    const badVocabulary = {
      ...vocabularyFixture(),
      role: { standard: { label: 'Standard', useCount: -1 } },
    };
    expect(vocabulary.safeParse(badVocabulary).success).toBe(false);
  });
});
