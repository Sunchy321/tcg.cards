import { pgSchema } from 'drizzle-orm/pg-core';

export const schema = pgSchema('pokemon');

export const dataSchema = pgSchema('pokemon_data');
export const appSchema = pgSchema('pokemon_app');
