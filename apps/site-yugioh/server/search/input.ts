import z from 'zod';

import { yugiohLocale } from '#model/user-config';
import { searchInput } from '#search/schema';

/** Input schema shared by the Yu-Gi-Oh! basic and essential search procedures. */
export const searchProcedureInput = searchInput.extend({
  lang:        yugiohLocale.default('ja'),
  sourceOrder: z.record(z.string(), z.string().array()).optional(),
});
