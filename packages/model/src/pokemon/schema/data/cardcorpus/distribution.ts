import { z } from 'zod';

import { catalog } from './basic';
import { cardSummary } from './card';

/** Picture identifier assigned by CardCorpus. */
const pictureId = z.string().regex(/^[0-9a-f]{32}$/);

/** Partial calendar date used by source release records. */
const releaseDate = z.string().regex(/^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$/);

const textBlock = z.looseObject({
  text: z.string(),
});

const distributionReleased = z.looseObject({
  date: releaseDate.optional(),
});

/** Category vocabulary value used by distributions and distribution series. */
export const distributionCategory = z.enum([
  'program',
  'product_promotion',
  'event',
  'retailer_promotion',
  'prize',
  'campaign',
  'staff',
  'publication_promotion',
  'test',
]);

/** Pointer from one distribution to the series it belongs to. */
export const distributionSeriesPointer = z.looseObject({
  $kind: z.literal('distribution-series'),
  id:    z.string(),
  name:  z.string().optional(),
});

/** Pointer from a distribution series to one of its distributions. */
export const distributionSeriesMember = z.looseObject({
  $kind:        z.literal('distribution'),
  id:           z.string(),
  name:         z.string().optional(),
  short:        z.string().optional(),
  variantCount: z.int().nonnegative().optional(),
  setCount:     z.int().nonnegative().optional(),
  catalogs:     z.array(catalog).optional(),
  image:        pictureId.optional(),
});

/** Pointer from a distribution series to one of its distributions. */
export const distributionPointer = z.looseObject({
  $kind: z.literal('distribution'),
  id:    z.string(),
});

/** One set whose every card came out through a distribution. */
export const distributionSet = z.looseObject({
  $kind:        z.literal('set'),
  id:           z.string(),
  name:         z.string(),
  catalog:      catalog,
  released:     distributionReleased.optional(),
  cardCount:    z.int().nonnegative(),
  variantCount: z.int().nonnegative(),
  image:        pictureId.optional(),
  as:           distributionCategory.optional(),
  region:       z.string().optional(),
});

/** Variant pointer carried by one distribution variant entry. */
export const distributionVariantPointer = z.looseObject({
  $kind:   z.literal('variant'),
  set:     z.string(),
  card:    z.string(),
  id:      z.string(),
  name:    z.string(),
  picture: z.looseObject({
    front: z.looseObject({
      image: pictureId,
      of:    z.looseObject({
        $kind: z.literal('variant'),
        set:   z.string(),
        card:  z.string(),
        id:    z.string(),
      }).optional(),
      watermark: z.string().optional(),
    }).optional(),
    back: z.looseObject({
      image: pictureId,
    }).optional(),
  }).optional(),
});

/** One variant handed out through a distribution, with its card summary. */
export const distributionVariant = z.looseObject({
  ...cardSummary.shape,
  variant: distributionVariantPointer,
  as:      distributionCategory.optional(),
  region:  z.string().optional(),
});

/** Complete distribution record stored as `distributions/{id}.json`. */
export const distribution = z.looseObject({
  id:          z.string(),
  name:        z.string(),
  short:       z.string().optional(),
  category:    distributionCategory,
  series:      distributionSeriesPointer.optional(),
  description: textBlock.optional(),
  sets:        z.array(distributionSet).optional(),
  variants:    z.array(distributionVariant),
});

/** Distribution summary listed in `distributions.json`. */
export const distributionSummary = z.looseObject({
  id:           z.string(),
  name:         z.string(),
  category:     distributionCategory,
  series:       distributionSeriesPointer.optional(),
  variantCount: z.int().nonnegative(),
  setCount:     z.int().nonnegative(),
  catalogs:     z.array(catalog),
});

/** Distribution series summary listed in `distributions.json`. */
export const distributionSeriesSummary = z.looseObject({
  id:            z.string(),
  name:          z.string(),
  category:      distributionCategory,
  distributions: z.array(distributionPointer),
  variantCount:  z.int().nonnegative(),
  catalogs:      z.array(catalog),
});

/** Complete `distributions.json` listing file. */
export const distributions = z.looseObject({
  distributionCount: z.int().nonnegative(),
  distributions:     z.array(distributionSummary),
  series:            z.array(distributionSeriesSummary),
});

/** Complete distribution series record stored as `distribution-series/{id}.json`. */
export const distributionSeries = z.looseObject({
  id:            z.string(),
  name:          z.string(),
  category:      distributionCategory,
  description:   textBlock.optional(),
  distributions: z.array(distributionSeriesMember),
});

export type DistributionCategory = z.infer<typeof distributionCategory>;
export type DistributionSeriesPointer = z.infer<typeof distributionSeriesPointer>;
export type DistributionSeriesMember = z.infer<typeof distributionSeriesMember>;
export type DistributionPointer = z.infer<typeof distributionPointer>;
export type DistributionSet = z.infer<typeof distributionSet>;
export type DistributionVariantPointer = z.infer<typeof distributionVariantPointer>;
export type DistributionVariant = z.infer<typeof distributionVariant>;
export type Distribution = z.infer<typeof distribution>;
export type DistributionSummary = z.infer<typeof distributionSummary>;
export type DistributionSeriesSummary = z.infer<typeof distributionSeriesSummary>;
export type Distributions = z.infer<typeof distributions>;
export type DistributionSeries = z.infer<typeof distributionSeries>;
