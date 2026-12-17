import { artists as artistsModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/artist';
import type { Artists } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/artist';

import { hashJson } from './canonical';
import { copyRows, csvRow } from './copy';
import { readBlobs } from './repository';
import { assertUniqueKeys, parseErrorReason, recreateStagingTable } from './staging';
import type {
  CardCorpusTableDefinition,
  ImportConnection,
  StageOutcome,
  TableStageContext,
  TableValidationContext,
} from './types';

const artistsPath = 'v1/artists.json';
const artistsStagingTable = 'stg_cardcorpus_artists';
const artistCopyBatchSize = 1_000;

/** Stages one artist listing entry from its raw source object. */
function artistRow(artist: {
  id:   string;
  name: string;
}, rawArtist: Record<string, unknown>): string {
  return csvRow([
    artist.id,
    artist.name,
    JSON.stringify(rawArtist),
    hashJson(rawArtist),
  ]);
}

/** Source table definition for artist profiles keyed by source artist id, excluding card summary lists. */
const artistsTable: CardCorpusTableDefinition = {
  name:           'artists',
  label:          '画师',
  keyColumns:     ['artist_id'],
  sourceKeyNames: ['artistId'],
  columns:        ['artist_id', 'name', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   artistsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, artistsStagingTable, `
      artist_id text NOT NULL,
      name text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  async stage(context: TableStageContext): Promise<StageOutcome> {
    const file = context.tree.byPath.get(artistsPath);
    if (!file) {
      throw new Error(`CardCorpus 仓库缺少画师资料文件 ${artistsPath}。`);
    }

    const readStarted = performance.now();
    const blobs = await readBlobs(context.repoPath, [file.objectId]);
    const readMs = Math.max(0, performance.now() - readStarted);
    const blob = blobs.get(file.objectId);
    if (!blob) {
      throw new Error(`无法读取 CardCorpus 画师资料文件 ${artistsPath}。`);
    }

    const parseStarted = performance.now();
    let raw: unknown;
    try {
      raw = JSON.parse(blob.toString('utf8'));
    } catch {
      throw new Error(`CardCorpus 画师资料文件 ${artistsPath} 无法解析。`);
    }
    let parsed: Artists;
    try {
      parsed = artistsModel.parse(raw);
    } catch (error) {
      throw new Error(
        `CardCorpus 画师资料文件 ${artistsPath} 结构解析失败：${parseErrorReason(error)}`,
        { cause: error },
      );
    }
    const parseMs = readMs + Math.max(0, performance.now() - parseStarted);

    if (parsed.artistCount !== parsed.artists.length) {
      context.diagnostics.add('count_mismatch', {
        file:     artistsPath,
        recordId: 'artistCount',
        reason:   `声明 ${parsed.artistCount} 位画师，实际 ${parsed.artists.length} 位。`,
      });
    }
    const manifestCount = context.manifest.counts?.artistCount;
    if (manifestCount !== undefined && manifestCount !== parsed.artists.length) {
      context.diagnostics.add('count_mismatch', {
        file:     'v1/index.json',
        recordId: 'artistCount',
        reason:   `声明 ${manifestCount} 位画师，实际 ${parsed.artists.length} 位。`,
      });
    }

    const declaredCatalogs = context.manifest.catalogs
      ? new Set(context.manifest.catalogs.map(catalog => catalog.id))
      : null;
    if (declaredCatalogs) {
      for (const artist of parsed.artists) {
        for (const catalog of artist.catalogs ?? []) {
          if (!declaredCatalogs.has(catalog)) {
            context.diagnostics.add('broken_reference', {
              file:     artistsPath,
              recordId: artist.id,
              reason:   `引用的系列目录 ${catalog} 不在清单中。`,
            });
          }
        }
      }
    }

    const rawArtists = (raw as { artists?: unknown }).artists;
    const rawList = Array.isArray(rawArtists) ? rawArtists as Array<Record<string, unknown>> : [];
    const rows = parsed.artists.map((artist, index) => artistRow(artist, rawList[index] ?? artist));

    let stageMs = 0;
    for (let index = 0; index < rows.length; index += artistCopyBatchSize) {
      await context.control.checkpoint({
        phase:     'stage',
        tableName: artistsTable.name,
        batch:     index / artistCopyBatchSize,
      });
      const started = performance.now();
      await copyRows(
        context.connection,
        artistsStagingTable,
        artistsTable.columns,
        rows.slice(index, index + artistCopyBatchSize),
      );
      stageMs += Math.max(0, performance.now() - started);
    }
    await context.control.checkpoint({ phase: 'parse', tableName: artistsTable.name, file: artistsPath });

    return {
      fileCount: 1,
      byteCount: blob.length,
      parseMs:   Math.max(0, Math.round(parseMs)),
      stageMs:   Math.max(0, Math.round(stageMs)),
    };
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, artistsStagingTable, ['artist_id'], '画师');
  },
};

/** Artist source tables registered in execution order. */
export const artistsTables: readonly CardCorpusTableDefinition[] = [artistsTable];
