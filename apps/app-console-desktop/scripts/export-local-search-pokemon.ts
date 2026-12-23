import { pokemonSearchFtsSql } from '../electron/runtime/lib/search-publication/snapshot/pokemon-fts-sql';
import { exportPokemonSearch } from '../electron/runtime/lib/search-publication/export-pokemon';
import { pokemonSnapshotDdl } from './lib/search-database-ddl';

if (import.meta.main) {
  const connection = process.env.DATABASE_URL ?? process.env.DESKTOP_LOCAL_DATABASE_URL;
  const [output, ...locales] = process.argv.slice(2);
  if (!connection || !output || locales.length === 0) {
    throw new Error('Set DATABASE_URL and pass a new output directory followed by locale codes.');
  }
  await exportPokemonSearch(connection, output, locales, `${pokemonSnapshotDdl()}\n${await pokemonSearchFtsSql()}`);
}
