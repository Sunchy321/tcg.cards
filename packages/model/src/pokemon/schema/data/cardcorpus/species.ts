import { z } from 'zod';

import { catalog } from './basic';
import { cardSummary } from './card';

/** Picture identifier assigned by CardCorpus. */
const pictureId = z.string().regex(/^[0-9a-f]{32}$/);

const pictureSet = z.looseObject({
  artwork: pictureId.optional(),
});

const familyPointer = z.looseObject({
  $kind: z.literal('pokemon-family'),
  id:    z.string(),
});

const formPointer = z.looseObject({
  $kind:   z.literal('form'),
  species: z.int().min(1),
  id:      z.string(),
});

const formCategory = z.enum([
  'regional',
  'mega',
  'primal',
  'gigantamax',
  'costume',
  'cosmetic',
  'alternate',
]);

const formRegion = z.enum(['alola', 'galar', 'hisui', 'paldea']);

const speciesStatus = z.enum(['baby', 'legendary', 'mythical']);

const description = z.looseObject({
  fun:     z.string(),
  guide:   z.string().optional(),
  tagline: z.string().optional(),
});

/** One form summary listed inside `pokemon.json`. */
export const speciesForm = z.looseObject({
  id:         z.string(),
  name:       z.string(),
  category:   formCategory.optional(),
  generation: z.int().min(1),
  cardCount:  z.int().nonnegative().optional(),
});

/** One species entry listed in `pokemon.json` with its brief forms and card counts. */
export const pokemonSpecies = z.looseObject({
  dex:            z.int().min(1),
  name:           z.string(),
  generation:     z.int().min(1),
  category:       z.string().optional(),
  status:         speciesStatus.optional(),
  family:         familyPointer,
  names:          z.record(z.string(), z.string()).optional(),
  types:          z.array(z.string()),
  tagline:        z.string().optional(),
  forms:          z.array(speciesForm),
  cardCount:      z.int().nonnegative(),
  catalogs:       z.array(catalog).optional(),
  totalCardCount: z.int().nonnegative(),
  pictures:       pictureSet.optional(),
});

/** Complete `pokemon.json` species listing. */
export const pokemon = z.looseObject({
  speciesCount:    z.int().nonnegative(),
  formCount:       z.int().nonnegative(),
  familyCount:     z.int().nonnegative(),
  transitionCount: z.int().nonnegative(),
  generations:     z.array(z.looseObject({
    generation: z.int().min(1),
    region:     z.string(),
  })),
  regions: z.record(z.string(), z.looseObject({
    label: z.string(),
    term:  z.string().optional(),
  })),
  species: z.array(pokemonSpecies),
});

/** One full form inside a family file, including its evolution targets. */
export const familyForm = z.looseObject({
  id:          z.string(),
  name:        z.string(),
  category:    formCategory.optional(),
  region:      formRegion.optional(),
  generation:  z.int().min(1),
  types:       z.array(z.string()),
  battleOnly:  z.boolean().optional(),
  names:       z.record(z.string(), z.string()).optional(),
  pictures:    pictureSet.optional(),
  description: description.optional(),
  evolvesInto: z.array(formPointer).optional(),
});

/** One species entry inside a family file with its descriptions and every form. */
export const familySpecies = z.looseObject({
  dex:         z.int().min(1),
  name:        z.string(),
  generation:  z.int().min(1),
  category:    z.string().optional(),
  status:      speciesStatus.optional(),
  family:      familyPointer,
  names:       z.record(z.string(), z.string()).optional(),
  description: description.optional(),
  branches:    z.looseObject({ text: z.string() }).optional(),
  forms:       z.array(familyForm),
});

/** One directed evolution or form transition between two form pointers. */
export const familyTransition = z.looseObject({
  from:      formPointer,
  to:        formPointer,
  change:    z.enum(['evolves', 'mega', 'primal', 'gigantamax', 'form_change', 'fuses']),
  with:      z.string().optional(),
  how:       z.string().optional(),
  otherWays: z.array(z.string()).optional(),
  note:      z.looseObject({
    text: z.string(),
    term: z.string().optional(),
  }).optional(),
});

/** Complete evolution family file stored as `pokemon-families/{id}.json`. */
export const family = z.looseObject({
  id:          z.string(),
  species:     z.array(familySpecies),
  transitions: z.array(familyTransition),
});

/** Reverse-index card list for one species and catalog stored as `pokemon-cards/{catalog}/{dex}.json`. */
export const pokemonCards = z.looseObject({
  dex:     z.int().min(1),
  name:    z.string(),
  catalog: catalog,
  cards:   z.array(cardSummary).optional(),
  forms:   z.array(z.looseObject({
    form: z.looseObject({
      $kind:   z.literal('form'),
      species: z.int().min(1),
      id:      z.string(),
      name:    z.string(),
    }),
    cards: z.array(cardSummary),
  })).optional(),
});

export type SpeciesForm = z.infer<typeof speciesForm>;
export type PokemonSpecies = z.infer<typeof pokemonSpecies>;
export type Pokemon = z.infer<typeof pokemon>;
export type FamilyForm = z.infer<typeof familyForm>;
export type FamilySpecies = z.infer<typeof familySpecies>;
export type FamilyTransition = z.infer<typeof familyTransition>;
export type Family = z.infer<typeof family>;
export type PokemonCards = z.infer<typeof pokemonCards>;
