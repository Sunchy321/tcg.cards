import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect:       'sqlite',
  out:           './migrations/d1/pokemon-search',
  schema:        './src/schema/sqlite/pokemon/search.ts',
  casing:        'snake_case',
  dbCredentials: { url: 'file:./pokemon-search.sqlite' },
  verbose:       true,
  strict:        true,
});
