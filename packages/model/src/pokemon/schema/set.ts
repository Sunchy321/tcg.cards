import { z } from 'zod';

import { booster } from '../../magic/schema/set';
import { locale } from './basic';

export { booster };
export type { Booster } from '../../magic/schema/set';

export const setLocalization = z.strictObject({
  lang: locale,
  name: z.string(),
});

export const set = z.strictObject({
  setId: z.string().min(1),
  code:  z.string().nullable(),
  type:  z.string(),
  name:  z.string(),

  printedSize: z.int().nonnegative().nullable(),
  releaseDate: z.iso.date().nullable(),

  langs:        locale.array(),
  localization: setLocalization.array(),
  boosters:     booster.array().nullable(),
});

/** Name of a set in one language. */
export type SetLocalization = z.infer<typeof setLocalization>;
/** A release sharing a collector numbering scheme across its languages. */
export type Set = z.infer<typeof set>;
