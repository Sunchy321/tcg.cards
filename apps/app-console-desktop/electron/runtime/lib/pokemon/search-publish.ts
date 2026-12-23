import { eq } from 'drizzle-orm';

import type { createDb } from '@tcg-cards/db';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';
import {
  SearchCard,
  SearchCardAttack,
  SearchCardCandidatePrint,
  SearchCardLocalization,
  SearchCardLocalizationMove,
  SearchCardLocalizationText,
  SearchCardModifier,
  SearchCost,
} from '@tcg-cards/db/schema/shared/pokemon/search';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';

import {
  activateSearchPublication,
  fingerprintPokemonSearchProjection,
  loadPokemonSearchProjectionRows,
  markSearchPublicationUnavailable,
} from '../search-publication';
import type { SearchActivationUnit } from '../search-publication/lifecycle';
import type { PokemonSearchProjectionRows } from '../search-publication';

/** Local or remote PostgreSQL Drizzle client used by the Pokémon projection publisher. */
export type PokemonSearchPublishDb = ReturnType<typeof createDb>;

/** Progress reported after each applied projection row chunk. */
export type PokemonSearchProjectionProgress = (update: { done: number, total: number }) => Promise<void> | void;

/** Summary returned after the remote Pokémon projection activates. */
export interface PokemonSearchProjectionPublication {
  dataVersion:   string;
  pgFingerprint: string;
  releaseHash:   string | null;
  schemaVersion: number;
  rowCounts:     Record<keyof PokemonSearchProjectionRows, number>;
}

/** Projection tables copied in dependency-safe order with their written row counts. */
const projectionTables = [
  ['cards', SearchCard],
  ['localizations', SearchCardLocalization],
  ['candidates', SearchCardCandidatePrint],
  ['costs', SearchCost],
  ['attacks', SearchCardAttack],
  ['modifiers', SearchCardModifier],
  ['moves', SearchCardLocalizationMove],
  ['texts', SearchCardLocalizationText],
] as const;

const projectionWriteChunkSize = 500;

/** Counts every row copied by one projection publication. */
function countProjectionRows(rows: PokemonSearchProjectionRows): Record<keyof PokemonSearchProjectionRows, number> {
  return {
    cards:         rows.cards.length,
    attacks:       rows.attacks.length,
    modifiers:     rows.modifiers.length,
    localizations: rows.localizations.length,
    moves:         rows.moves.length,
    texts:         rows.texts.length,
    candidates:    rows.candidates.length,
    costs:         rows.costs.length,
  };
}

/** Splits rows into bounded insert chunks. */
function chunkRows<T>(rows: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size));
  }
  return chunks;
}

/** Reads and validates the local active Pokémon projection before any remote write. */
async function loadLocalProjection(
  local: PokemonSearchPublishDb,
): Promise<{ rows: PokemonSearchProjectionRows, publication: typeof SearchPublicationMetadata.$inferSelect }> {
  return local.transaction(async tx => {
    const [publication] = await tx.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    if (publication == null
      || !publication.ready
      || publication.schemaVersion !== LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon) {
      throw new Error('本地宝可梦搜索投影尚未生成或不完整，请先完成卡牌数据投影后再发布。');
    }

    const rows = await loadPokemonSearchProjectionRows(tx as unknown as PokemonSearchPublishDb);
    if (fingerprintPokemonSearchProjection(rows) !== publication.pgFingerprint) {
      throw new Error('本地宝可梦搜索投影与发布记录不一致，请重新生成搜索投影后再发布。');
    }
    return { rows, publication };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

/** Replaces remote Pokémon projection rows while its publication is marked unavailable. */
async function writeRemoteProjection(
  remote: PokemonSearchPublishDb,
  rows: PokemonSearchProjectionRows,
  options: { signal?: AbortSignal, onProgress?: PokemonSearchProjectionProgress, chunkSize?: number },
): Promise<void> {
  await remote.transaction(async tx => {
    await tx.delete(SearchCardLocalizationText);
    await tx.delete(SearchCardLocalizationMove);
    await tx.delete(SearchCardAttack);
    await tx.delete(SearchCardModifier);
    await tx.delete(SearchCardCandidatePrint);
    await tx.delete(SearchCardLocalization);
    await tx.delete(SearchCard);
    await tx.delete(SearchCost);
  });

  const counts = countProjectionRows(rows);
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  let done = 0;
  if (total === 0) {
    await options.onProgress?.({ done, total });
    return;
  }

  const chunkSize = Math.max(1, Math.floor(options.chunkSize ?? projectionWriteChunkSize));
  for (const [key, table] of projectionTables) {
    const tableRows = rows[key] as Array<Record<string, unknown>>;
    for (const chunk of chunkRows(tableRows, chunkSize)) {
      if (options.signal?.aborted) {
        throw new Error('宝可梦搜索投影发布已停止。');
      }
      await remote.insert(table as typeof SearchCard)
        .values(chunk as Array<typeof SearchCard.$inferInsert>);
      done += chunk.length;
      await options.onProgress?.({ done, total });
    }
  }
}

/**
 * Publishes the active local Pokémon search projection to PostgreSQL.
 * The remote publication is marked unavailable before any chunk is written and
 * activates only when the copied rows match the local projection fingerprint.
 */
export async function publishPokemonSearchProjection(options: {
  local:       PokemonSearchPublishDb;
  remote:      PokemonSearchPublishDb;
  signal?:     AbortSignal;
  onProgress?: PokemonSearchProjectionProgress;
  chunkSize?:  number;
}): Promise<PokemonSearchProjectionPublication> {
  const { rows, publication } = await loadLocalProjection(options.local);

  await markSearchPublicationUnavailable(options.remote, 'pokemon');
  await writeRemoteProjection(options.remote, rows, {
    signal:     options.signal,
    onProgress: options.onProgress,
    chunkSize:  options.chunkSize,
  });

  const activated = await options.remote.transaction(async tx => await activateSearchPublication(
    options.local,
    tx as unknown as Parameters<typeof activateSearchPublication>[1],
    'pokemon',
  ));
  if (!activated) {
    throw new Error('宝可梦搜索投影已写入，但未能通过校验并激活，请重新发布。');
  }

  return {
    dataVersion:   publication.dataVersion,
    pgFingerprint: publication.pgFingerprint,
    releaseHash:   publication.releaseHash,
    schemaVersion: publication.schemaVersion,
    rowCounts:     countProjectionRows(rows),
  };
}

/** Wraps PostgreSQL projection publication as one independently activated search unit. */
export function createPokemonPostgresActivationUnit(input: {
  local:       PokemonSearchPublishDb;
  remote:      PokemonSearchPublishDb;
  signal?:     AbortSignal;
  onProgress?: PokemonSearchProjectionProgress;
}): SearchActivationUnit {
  return {
    key:   'postgres',
    label: 'PostgreSQL 搜索投影',
    async activate() {
      return { ...await publishPokemonSearchProjection(input) };
    },
  };
}
