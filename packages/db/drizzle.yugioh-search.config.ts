import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect:       'sqlite',
  out:           './migrations/d1/yugioh-search',
  schema:        './src/schema/sqlite/yugioh/search.ts',
  casing:        'snake_case',
  dbCredentials: { url: 'file:./yugioh-search.sqlite' },
  verbose:       true,
  strict:        true,
});
