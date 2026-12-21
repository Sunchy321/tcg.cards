import { createDb, db } from '@tcg-cards/db/db';

let localDb: ReturnType<typeof createDb> | undefined;

/** Uses Wrangler's local Hyperdrive connection when configured and the shared binding otherwise. */
export function getPokemonDb() {
  const localConnection = process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE;

  if (localConnection) {
    localDb ??= createDb(localConnection);
    return localDb;
  }

  return db;
}
