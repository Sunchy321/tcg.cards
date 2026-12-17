import { ZodError } from 'zod';

import { set as setModel, sets as setsModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/set';
import type { Card } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/card';
import type { CardSet, Sets } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/set';

import { hashJson } from './canonical';
import { copyRows, csvRow } from './copy';
import { readBlobs } from './repository';
import type {
  CardCorpusSourceGroup,
  CardCorpusTableDefinition,
  GroupStageContext,
  ImportConnection,
  StageOutcome,
  TableValidationContext,
} from './types';

/** Name of the shared set/card source group that parses every set file once. */
export const setsCardsGroupName = 'sets-cards';

const setsStagingTable = 'stg_cardcorpus_sets';
const cardsStagingTable = 'stg_cardcorpus_cards';
const setFileBatchSize = 8;
const cardCopyBatchSize = 1_000;

/** Formats a Zod failure into one source-identifying message without dumping raw payloads. */
function parseErrorReason(error: unknown): string {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    const path = issue?.path?.length ? issue.path.join('.') : '根对象';
    return `${path}：${issue?.message ?? '格式无效'}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Drops and recreates one temp staging table with the exact columns copied by the engine. */
async function recreateStagingTable(
  connection: ImportConnection,
  stagingTable: string,
  definition: string,
): Promise<void> {
  const [existing] = await connection`SELECT to_regclass(${`pg_temp.${stagingTable}`}) AS name`;
  if (existing?.name) {
    await connection`DROP TABLE pg_temp.${connection(stagingTable)}`;
  }
  await connection.unsafe(`CREATE TEMP TABLE ${stagingTable} (${definition})`);
}

/** Rejects duplicate natural keys in one staged table before any merge begins. */
async function assertUniqueKeys(
  connection: ImportConnection,
  stagingTable: string,
  keyColumns: readonly string[],
  label: string,
): Promise<void> {
  const columns = keyColumns.join(', ');
  const rows = await connection.unsafe(`
    SELECT ${columns}
    FROM pg_temp.${stagingTable}
    GROUP BY ${columns}
    HAVING count(*) > 1
    LIMIT 1
  `) as unknown as Array<Record<string, string>>;
  const row = rows[0];
  if (row) {
    throw new Error(`CardCorpus ${label}主键重复：${keyColumns.map(column => row[column]).join('/')}。`);
  }
}

/** Rejects cards that explicitly reference a play or painting file absent from the fixed commit. */
async function assertReferencedFilesExist(context: TableValidationContext): Promise<void> {
  const plays = await context.connection.unsafe(`
    SELECT DISTINCT play_id
    FROM pg_temp.${cardsStagingTable}
    WHERE play_id IS NOT NULL
    ORDER BY play_id
  `) as unknown as Array<{ play_id: string }>;
  for (const row of plays) {
    const path = `v1/plays/${row.play_id}.json`;
    if (!context.tree.byPath.has(path)) {
      throw new Error(`CardCorpus 仓库缺少重印文件 ${path}。`);
    }
  }

  const paintings = await context.connection.unsafe(`
    SELECT DISTINCT painting_id
    FROM pg_temp.${cardsStagingTable}
    WHERE painting_id IS NOT NULL
    ORDER BY painting_id
  `) as unknown as Array<{ painting_id: string }>;
  for (const row of paintings) {
    const path = `v1/paintings/${row.painting_id}.json`;
    if (!context.tree.byPath.has(path)) {
      throw new Error(`CardCorpus 仓库缺少插画文件 ${path}。`);
    }
  }
}

/** Stages the selected set and card tables from one parse of every declared set file. */
const setsCardsGroup: CardCorpusSourceGroup = {
  name: setsCardsGroupName,
  async stage(context: GroupStageContext): Promise<Map<string, StageOutcome>> {
    const setsTable = context.tables.find(table => table.name === 'sets');
    const cardsTable = context.tables.find(table => table.name === 'cards');
    const owner = context.tables[0]!;

    let fileCount = 0;
    let byteCount = 0;
    let parseMs = 0;
    let actualSetCount = 0;
    let actualCardCount = 0;
    let actualVariantCount = 0;
    const stageMsByTable = new Map<string, number>();

    const warn = (tableName: string, sample: { file: string, recordId: string, reason: string }) => {
      if (!context.tables.some(table => table.name === tableName)) return;
      context.diagnosticsFor(tableName).add('count_mismatch', sample);
    };
    const warnBroken = (tableName: string, sample: { file: string, recordId: string, reason: string }) => {
      if (!context.tables.some(table => table.name === tableName)) return;
      context.diagnosticsFor(tableName).add('broken_reference', sample);
    };

    const copyWithTiming = async (
      table: CardCorpusTableDefinition,
      rows: readonly string[],
      batchSize: number,
    ) => {
      for (let index = 0; index < rows.length; index += batchSize) {
        await context.control.checkpoint({
          phase:     'stage',
          tableName: table.name,
          batch:     index / batchSize,
        });
        const started = performance.now();
        await copyRows(context.connection, table.stagingTable, table.columns, rows.slice(index, index + batchSize));
        stageMsByTable.set(
          table.name,
          (stageMsByTable.get(table.name) ?? 0) + Math.max(0, performance.now() - started),
        );
      }
    };

    const manifestCatalogs = context.manifest.catalogs;
    if (!manifestCatalogs) {
      throw new Error('CardCorpus 清单缺少系列目录声明。');
    }

    const listingPaths = manifestCatalogs.map(catalog => `v1/sets/${catalog.id}.json`);
    const listingEntries = listingPaths.map(path => {
      const file = context.tree.byPath.get(path);
      if (!file) {
        throw new Error(`CardCorpus 仓库缺少系列目录文件 ${path}。`);
      }
      return { path, file };
    });

    const readStarted = performance.now();
    const listingBlobs = await readBlobs(context.repoPath, listingEntries.map(entry => entry.file.objectId));
    parseMs += Math.max(0, performance.now() - readStarted);

    const declaredSetPaths: string[] = [];
    for (const { path, file } of listingEntries) {
      const blob = listingBlobs.get(file.objectId);
      if (!blob) {
        throw new Error(`无法读取 CardCorpus 系列目录文件 ${path}。`);
      }
      fileCount++;
      byteCount += blob.length;

      const parseStarted = performance.now();
      let raw: unknown;
      try {
        raw = JSON.parse(blob.toString('utf8'));
      } catch {
        throw new Error(`CardCorpus 系列目录文件 ${path} 无法解析。`);
      }
      let listing: Sets;
      try {
        listing = setsModel.parse(raw);
      } catch (error) {
        throw new Error(`CardCorpus 系列目录文件 ${path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
      }
      parseMs += Math.max(0, performance.now() - parseStarted);

      if (listing.setCount !== listing.sets.length) {
        warn('sets', {
          file:     path,
          recordId: 'setCount',
          reason:   `声明 ${listing.setCount} 个系列，实际 ${listing.sets.length} 个。`,
        });
      }
      for (const summary of listing.sets) {
        const setPath = `v1/sets/${summary.id}.json`;
        if (!context.tree.byPath.has(setPath)) {
          throw new Error(`CardCorpus 仓库缺少系列文件 ${setPath}。`);
        }
        declaredSetPaths.push(setPath);
      }
    }

    const declarationCounts = new Map<string, number>();
    for (const path of declaredSetPaths) {
      declarationCounts.set(path, (declarationCounts.get(path) ?? 0) + 1);
    }
    const uniqueSetPaths = [...declarationCounts.keys()];
    const declaredSetIds = new Set([...declarationCounts.keys()].map(path => path.slice('v1/sets/'.length, -'.json'.length)));

    for (let batchStart = 0; batchStart < uniqueSetPaths.length; batchStart += setFileBatchSize) {
      const batchPaths = uniqueSetPaths.slice(batchStart, batchStart + setFileBatchSize);
      const entries = batchPaths.map(path => {
        const file = context.tree.byPath.get(path)!;
        return { path, file };
      });

      const batchReadStarted = performance.now();
      const blobs = await readBlobs(context.repoPath, entries.map(entry => entry.file.objectId));
      parseMs += Math.max(0, performance.now() - batchReadStarted);

      for (const { path, file } of entries) {
        const blob = blobs.get(file.objectId);
        if (!blob) {
          throw new Error(`无法读取 CardCorpus 系列文件 ${path}。`);
        }
        fileCount++;
        byteCount += blob.length;

        const parseStarted = performance.now();
        let rawSet: unknown;
        try {
          rawSet = JSON.parse(blob.toString('utf8'));
        } catch {
          throw new Error(`CardCorpus 系列文件 ${path} 无法解析。`);
        }
        let parsedSet: CardSet;
        try {
          parsedSet = setModel.parse(rawSet);
        } catch (error) {
          throw new Error(`CardCorpus 系列文件 ${path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
        }
        parseMs += Math.max(0, performance.now() - parseStarted);

        const rawRecord = rawSet as Record<string, unknown>;
        const { cards: rawCards, ...setData } = rawRecord;
        const parsedCards = parsedSet.cards ?? [];
        const rawCardList = Array.isArray(rawCards) ? rawCards as Array<Record<string, unknown>> : [];
        if (parsedCards.length !== parsedSet.cardCount) {
          warn('cards', {
            file:     path,
            recordId: 'cardCount',
            reason:   `声明 ${parsedSet.cardCount} 张卡牌，实际 ${parsedCards.length} 张。`,
          });
        }

        const setRow = csvRow([
          parsedSet.id,
          parsedSet.catalog,
          parsedSet.language,
          parsedSet.name,
          parsedSet.englishName,
          parsedSet.code ?? null,
          parsedSet.era?.id ?? null,
          JSON.stringify(setData),
          hashJson(setData),
        ]);

        const cardRows: string[] = [];
        let variantCount = 0;
        for (let index = 0; index < parsedCards.length; index++) {
          const card = parsedCards[index]!;
          const rawCard = rawCardList[index] ?? card;
          variantCount += card.variants.length;
          if (!declaredSetIds.has(card.set)) {
            warnBroken('cards', {
              file:     path,
              recordId: `${parsedSet.id}/${card.id}`,
              reason:   `引用的系列 ${card.set} 不在系列目录中。`,
            });
          }
          cardRows.push(cardRow(card, rawCard));
        }

        const multiplicity = declarationCounts.get(path) ?? 1;
        actualSetCount += multiplicity;
        actualCardCount += parsedCards.length * multiplicity;
        actualVariantCount += variantCount * multiplicity;

        for (let repetition = 0; repetition < multiplicity; repetition++) {
          if (setsTable) {
            await copyWithTiming(setsTable, [setRow], 1);
          }
          if (cardsTable) {
            await copyWithTiming(cardsTable, cardRows, cardCopyBatchSize);
          }
        }
        await context.control.checkpoint({ phase: 'parse', tableName: owner.name, file: path });
      }
    }

    const manifestCounts = context.manifest.counts;
    if (manifestCounts) {
      if (manifestCounts.setCount !== undefined && manifestCounts.setCount !== actualSetCount) {
        warn('sets', {
          file:     'v1/index.json',
          recordId: 'setCount',
          reason:   `声明 ${manifestCounts.setCount} 个系列，实际 ${actualSetCount} 个。`,
        });
      }
      if (manifestCounts.cardCount !== undefined && manifestCounts.cardCount !== actualCardCount) {
        warn('cards', {
          file:     'v1/index.json',
          recordId: 'cardCount',
          reason:   `声明 ${manifestCounts.cardCount} 张卡牌，实际 ${actualCardCount} 张。`,
        });
      }
      if (manifestCounts.variantCount !== undefined && manifestCounts.variantCount !== actualVariantCount) {
        warn('cards', {
          file:     'v1/index.json',
          recordId: 'variantCount',
          reason:   `声明 ${manifestCounts.variantCount} 个变体，实际 ${actualVariantCount} 个。`,
        });
      }
    }

    const outcomes = new Map<string, StageOutcome>();
    for (const table of context.tables) {
      outcomes.set(table.name, {
        fileCount: table.name === owner.name ? fileCount : 0,
        byteCount: table.name === owner.name ? byteCount : 0,
        parseMs:   table.name === owner.name ? Math.max(0, Math.round(parseMs)) : 0,
        stageMs:   Math.max(0, Math.round(stageMsByTable.get(table.name) ?? 0)),
      });
    }
    return outcomes;
  },
};

/** Builds one staged card row preserving the complete source object and variant array. */
function cardRow(card: Card, rawCard: Record<string, unknown>): string {
  return csvRow([
    card.set,
    card.id,
    card.language,
    card.name,
    card.englishName ?? null,
    card.cardType ?? null,
    card.number?.short ?? null,
    card.play?.id ?? null,
    card.painting?.id ?? null,
    JSON.stringify(rawCard),
    hashJson(rawCard),
  ]);
}

/** Source table definition for series snapshots with the cards array excluded from data and hash. */
const setsTable: CardCorpusTableDefinition = {
  name:           'sets',
  label:          '系列',
  group:          setsCardsGroupName,
  keyColumns:     ['set_id'],
  sourceKeyNames: ['setId'],
  columns:        ['set_id', 'catalog', 'language', 'name', 'english_name', 'code', 'era_id', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   setsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, setsStagingTable, `
      set_id text NOT NULL,
      catalog text NOT NULL,
      language text NOT NULL,
      name text NOT NULL,
      english_name text NOT NULL,
      code text,
      era_id text,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, setsStagingTable, ['set_id'], '系列');
  },
};

/** Source table definition for card snapshots retaining every variant in the raw object. */
const cardsTable: CardCorpusTableDefinition = {
  name:           'cards',
  label:          '卡牌',
  group:          setsCardsGroupName,
  keyColumns:     ['set_id', 'card_id'],
  sourceKeyNames: ['setId', 'cardId'],
  columns:        [
    'set_id',
    'card_id',
    'language',
    'name',
    'english_name',
    'card_type',
    'number',
    'play_id',
    'painting_id',
    'data',
    'hash',
  ],
  hashColumn:   'hash',
  stagingTable: cardsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, cardsStagingTable, `
      set_id text NOT NULL,
      card_id text NOT NULL,
      language text NOT NULL,
      name text NOT NULL,
      english_name text,
      card_type text,
      number text,
      play_id text,
      painting_id text,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  async validate(context: TableValidationContext) {
    await assertUniqueKeys(context.connection, cardsStagingTable, ['set_id', 'card_id'], '卡牌');
    await assertReferencedFilesExist(context);
  },
};

/** Shared source groups keyed by the group names referenced from table definitions. */
export const cardCorpusSourceGroups: ReadonlyMap<string, CardCorpusSourceGroup> = new Map([
  [setsCardsGroupName, setsCardsGroup],
]);

/** Set and card source tables registered in execution order. */
export const setsAndCardsTables: readonly CardCorpusTableDefinition[] = [setsTable, cardsTable];
