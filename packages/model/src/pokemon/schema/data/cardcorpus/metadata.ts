import { z } from 'zod';

import { catalog, isoDate, language, setPointer } from './basic';

/** Static dataset manifest stored as `index.json`. */
export const manifest = z.looseObject({
  name:        z.literal('CardCorpus'),
  description: z.string(),
  version:     z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+$/),
  pictures:    z.looseObject({
    sized:  z.string(),
    widths: z.int().nonnegative().array().min(1),
  }),
  prices: z.looseObject({
    latest:  z.string(),
    sets:    z.string(),
    history: z.string(),
    rates:   z.string(),
    schemas: z.looseObject({
      latest:  z.string(),
      sets:    z.string(),
      history: z.string(),
      rates:   z.string(),
    }),
  }),
  docs: z.looseObject({
    guide:     z.string(),
    reference: z.string(),
  }).optional(),
  marketplaces: z.looseObject({
    tcgplayer:  z.string(),
    cardmarket: z.string(),
  }),
  catalogs: z.looseObject({
    id:           catalog,
    name:         z.string(),
    language:     language,
    languages:    language.array(),
    setCount:     z.int().nonnegative(),
    cardCount:    z.int().nonnegative(),
    variantCount: z.int().nonnegative(),
  }).array(),
  counts:   z.record(z.string().regex(/Count$/), z.int().nonnegative()),
  files:    z.looseObject({ file: z.string(), schema: z.string() }).array(),
  pointers: z.record(z.string(), z.looseObject({
    file: z.string(),
    path: z.looseObject({
      list:  z.string(),
      match: z.string(),
      by:    z.string(),
    }).array(),
  })),
});

/** One era grouping sets in catalog order. */
export const era = z.looseObject({
  catalog:     catalog,
  id:          z.string(),
  name:        z.string(),
  englishName: z.string().optional(),
  position:    z.int().nonnegative(),
  sets:        setPointer.array(),
});

/** Eras file grouped by catalog. */
export const eras = z.looseObject({
  eraCount: z.int().nonnegative(),
  eras:     era.array(),
});

/** One product line grouping related sets. */
export const line = z.looseObject({
  id:      z.string(),
  catalog: catalog,
  name:    z.string(),
  sets:    z.looseObject({
    $kind:       z.literal('set'),
    id:          z.string(),
    name:        z.string(),
    englishName: z.string().optional(),
    part:        z.string(),
  }).array().min(2),
});

/** Product lines file grouped by catalog. */
export const lines = z.looseObject({
  lineCount: z.int().nonnegative(),
  lines:     line.array(),
});

/** Pointer from a collection section to a set or distribution. */
export const collectionSee = z.looseObject({
  $kind:       z.enum(['set', 'distribution']),
  id:          z.string(),
  name:        z.string(),
  englishName: z.string().optional(),
  category:    z.enum([
    'program',
    'product_promotion',
    'event',
    'retailer_promotion',
    'prize',
    'campaign',
    'staff',
    'publication_promotion',
    'test',
  ]).optional(),
  languages: language.array(),
});

/** One optional group inside a collection section. */
export const collectionGroup = z.looseObject({
  id:    z.string(),
  title: z.string(),
});

/** Pointer to a card or variant listed in a collection section. */
export const collectionVariant = z.looseObject({
  $kind:    z.enum(['card', 'variant']),
  set:      z.string(),
  card:     z.string().optional(),
  id:       z.string(),
  language: language,
  note:     z.string().optional(),
  group:    z.string().optional(),
  via:      z.enum(['v_union', 'legend']).optional(),
});

/** One section of a curated collection. */
export const collectionSection = z.looseObject({
  id:          z.string(),
  title:       z.string(),
  description: z.looseObject({ text: z.string() }),
  see:         collectionSee.array().optional(),
  groups:      collectionGroup.array().optional(),
  variants:    collectionVariant.array(),
});

/** One curated collection with its ordered sections. */
export const collection = z.looseObject({
  id:          z.string(),
  title:       z.string(),
  updated:     isoDate,
  description: z.string(),
  coverage:    z.string(),
  sections:    collectionSection.array(),
});

/** Curated collections file. */
export const collections = z.looseObject({
  collections: collection.array(),
});

/** One tournament format for a catalog. */
export const format = z.looseObject({
  id:          z.enum(['standard', 'expanded']),
  name:        z.string(),
  printedName: z.string().optional(),
  marks:       z.string().regex(/^[A-Z]$/).array(),
  eras:        z.string().array().optional(),
  since:       isoDate.optional(),
});

/** Tournament formats for one catalog and its rules organizer. */
export const formatCatalog = z.looseObject({
  catalog:   catalog,
  organizer: z.string(),
  formats:   format.array(),
});

/** Formats file with the date the rules were last checked. */
export const formats = z.looseObject({
  asOf:         isoDate,
  catalogCount: z.int().nonnegative(),
  catalogs:     formatCatalog.array(),
});

/** Metadata category names stored in the metadata source table. */
export const metadataKind = z.enum([
  'index',
  'vocabulary',
  'eras',
  'lines',
  'collections',
  'formats',
]);

/** Model parsed for each metadata category after source validation. */
export type Manifest = z.infer<typeof manifest>;
export type Era = z.infer<typeof era>;
export type Eras = z.infer<typeof eras>;
export type Line = z.infer<typeof line>;
export type Lines = z.infer<typeof lines>;
export type CollectionSee = z.infer<typeof collectionSee>;
export type CollectionGroup = z.infer<typeof collectionGroup>;
export type CollectionVariant = z.infer<typeof collectionVariant>;
export type CollectionSection = z.infer<typeof collectionSection>;
export type Collection = z.infer<typeof collection>;
export type Collections = z.infer<typeof collections>;
export type Format = z.infer<typeof format>;
export type FormatCatalog = z.infer<typeof formatCatalog>;
export type Formats = z.infer<typeof formats>;
export type MetadataKind = z.infer<typeof metadataKind>;
