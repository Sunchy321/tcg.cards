import { z } from 'zod';

export const id = 'pokemon';

export const mainLocale = z.enum([
  'en',
  'ja',
  'zhs',
  'zht',
  'ko',
  'th',
  'id',
  'fr',
  'de',
  'it',
  'es',
  'pt',
  'mx',
  'nl',
  'ru',
  'pl',
]).describe('mainLocale');

export const locale = z.enum(mainLocale.options).describe('locale');

export type MainLocale = z.infer<typeof mainLocale>;
export type Locale = z.infer<typeof locale>;
