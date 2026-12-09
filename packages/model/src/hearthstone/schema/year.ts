import { z } from 'zod';

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i);
export const yearColorPair = z.tuple([hexColor, hexColor]);
const localizedName = z.string().min(1);

export const year = z.strictObject({
  id:     z.string().min(1),
  year:   z.int().positive().nullable(),
  start:  z.iso.date().nullable(),
  names:  z.object({ en: localizedName, zhs: localizedName }).catchall(localizedName),
  colors: z.strictObject({ light: yearColorPair, dark: yearColorPair }),
});

/** Represents a named Hearthstone period and its display metadata. */
export type Year = z.infer<typeof year>;
