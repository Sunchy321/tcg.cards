import { z } from 'zod';

/** Product line identifier declared by CardCorpus catalogs. */
export const catalog = z.enum([
  'english',
  'japanese',
  'zh-hans',
  'korean',
  'zh-hant',
  'thai',
  'indonesian',
  'french',
  'german',
  'italian',
  'spanish',
  'portuguese',
  'latin-american-spanish',
  'dutch',
  'russian',
  'polish',
]);

/** Language code declared by CardCorpus vocabulary. */
export const language = z.enum([
  'ja',
  'en',
  'fr',
  'de',
  'it',
  'ko',
  'es',
  'pt',
  'zh-Hant',
  'id',
  'zh-Hans',
  'th',
  'es-419',
  'ru',
  'pl',
  'nl',
]);

/** Full calendar date used by source metadata. */
export const isoDate = z.iso.date();

/** Pointer to one set record, retaining any extra source fields. */
export const setPointer = z.looseObject({
  $kind:       z.literal('set'),
  id:          z.string(),
  name:        z.string().optional(),
  englishName: z.string().optional(),
  part:        z.string().optional(),
});

/** One vocabulary label entry with its usage count. */
export const vocabularyEntry = z.looseObject({
  label:    z.string(),
  tell:     z.string().optional(),
  useCount: z.int().nonnegative(),
});

export type Catalog = z.infer<typeof catalog>;
export type Language = z.infer<typeof language>;
export type IsoDate = z.infer<typeof isoDate>;
export type SetPointer = z.infer<typeof setPointer>;
export type VocabularyEntry = z.infer<typeof vocabularyEntry>;
