import type { AnyD1Database, DrizzleD1Database } from 'drizzle-orm/d1';
import type * as PokemonSearchSchema from '@tcg-cards/db/schema/sqlite/pokemon';

/** Accepts the native D1 binding consumed by the site Pokémon search adapter. */
export type PokemonSearchD1Database = AnyD1Database;

/** Carries the Pokémon SQLite schema through Drizzle's D1 query builder. */
export type PokemonSearchDrizzle = DrizzleD1Database<typeof PokemonSearchSchema>;
