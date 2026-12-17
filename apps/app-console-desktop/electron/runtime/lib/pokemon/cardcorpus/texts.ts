import { ZodError } from 'zod';

import { cards as cardsModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/card';
import { sets as setsModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/set';
import { textSet as textSetModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/text';
import type { TextSet } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/text';

import { hashJson } from './canonical';
import { copyRows, csvRow } from './copy';
import { readBlobs } from './repository';
import type {
  CardCorpusTableDefinition,
  GroupStageContext,
  ImportConnection,
  StageOutcome,
  TableStageContext,
  TableValidationContext,
} from './types';

const textsStagingTable = 'stg_cardcorpus_texts';
const textFileBatchSize = 8;
const textCopyBatchSize = 1_000;
const textFilePath = /^v1\/text\/[^/]+\/[^/]+\.json$/;

/** Shared read counters accumulated while parsing text files and their reference lists. */
interface StageStats {
  fileCount: number;
  byteCount: number;
  parseMs:   number;
}

/** Declared sets and card identifiers read from one catalog's source listings at the task commit. */
interface CatalogReferenceIndex {
  setIds:       Set<string>;
  cardIdsBySet: Map<string, Set<string>>;
}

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

/** Reads and validates one catalog's set and card listings from the fixed commit once per row stage. */
async function loadCatalogIndex(
  context: Pick<GroupStageContext, 'connection' | 'repoPath' | 'tree' | 'control'>,
  catalogId: string,
  stats: StageStats,
): Promise<CatalogReferenceIndex> {
  const setsPath = `v1/sets/${catalogId}.json`;
  const cardsPath = `v1/cards/${catalogId}.json`;
  const entries = [
    { path: setsPath, file: context.tree.byPath.get(setsPath), label: '系列目录文件', parse: setsModel.parse },
    { path: cardsPath, file: context.tree.byPath.get(cardsPath), label: '卡牌目录文件', parse: cardsModel.parse },
  ];
  for (const entry of entries) {
    if (!entry.file) {
      throw new Error(`CardCorpus 仓库缺少${entry.label} ${entry.path}。`);
    }
  }

  const readStarted = performance.now();
  const blobs = await readBlobs(context.repoPath, entries.map(entry => entry.file!.objectId));
  stats.parseMs += Math.max(0, performance.now() - readStarted);

  const parsed: unknown[] = [];
  for (const entry of entries) {
    const blob = blobs.get(entry.file!.objectId);
    if (!blob) {
      throw new Error(`无法读取 CardCorpus ${entry.label} ${entry.path}。`);
    }
    stats.fileCount++;
    stats.byteCount += blob.length;

    const parseStarted = performance.now();
    let raw: unknown;
    try {
      raw = JSON.parse(blob.toString('utf8'));
    } catch {
      throw new Error(`CardCorpus ${entry.label} ${entry.path} 无法解析。`);
    }
    try {
      parsed.push(entry.parse(raw));
    } catch (error) {
      throw new Error(`CardCorpus ${entry.label} ${entry.path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
    }
    stats.parseMs += Math.max(0, performance.now() - parseStarted);

    await context.control.checkpoint({ phase: 'parse', tableName: textsTable.name, file: entry.path });
  }

  const listing = parsed[0] as ReturnType<typeof setsModel.parse>;
  const cardList = parsed[1] as ReturnType<typeof cardsModel.parse>;
  const cardIdsBySet = new Map<string, Set<string>>();
  for (const card of cardList.cards) {
    let ids = cardIdsBySet.get(card.set);
    if (!ids) {
      ids = new Set();
      cardIdsBySet.set(card.set, ids);
    }
    ids.add(card.id);
  }
  return { setIds: new Set(listing.sets.map(summary => summary.id)), cardIdsBySet };
}

/** Stages the printed text table from every optional text file present in the fixed commit. */
const textsTable: CardCorpusTableDefinition = {
  name:           'texts',
  label:          '印刷文本',
  keyColumns:     ['set_id', 'card_id'],
  sourceKeyNames: ['setId', 'cardId'],
  columns:        ['set_id', 'card_id', 'checked', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   textsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, textsStagingTable, `
      set_id text NOT NULL,
      card_id text NOT NULL,
      checked text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  async stage(context: TableStageContext): Promise<StageOutcome> {
    const files = context.tree.files
      .filter(file => textFilePath.test(file.path))
      .sort((left, right) => left.path.localeCompare(right.path));
    const declaredCatalogs = new Set((context.manifest.catalogs ?? []).map(catalog => catalog.id));
    if (files.length > 0 && declaredCatalogs.size === 0) {
      throw new Error('CardCorpus 清单缺少系列目录声明。');
    }

    const stats: StageStats = { fileCount: 0, byteCount: 0, parseMs: 0 };
    let stageMs = 0;
    const indexCache = new Map<string, Promise<CatalogReferenceIndex>>();
    const indexFor = (catalogId: string): Promise<CatalogReferenceIndex> => {
      let pending = indexCache.get(catalogId);
      if (!pending) {
        pending = loadCatalogIndex(context, catalogId, stats);
        indexCache.set(catalogId, pending);
      }
      return pending;
    };
    const warnBroken = (recordId: string, reason: string, file: string) => {
      context.diagnostics.add('broken_reference', { file, recordId, reason });
    };
    const copyWithTiming = async (rows: string[], batchSize: number) => {
      for (let index = 0; index < rows.length; index += batchSize) {
        await context.control.checkpoint({
          phase:     'stage',
          tableName: textsTable.name,
          batch:     index / batchSize,
        });
        const started = performance.now();
        await copyRows(context.connection, textsStagingTable, textsTable.columns, rows.slice(index, index + batchSize));
        stageMs += Math.max(0, performance.now() - started);
      }
    };

    for (let batchStart = 0; batchStart < files.length; batchStart += textFileBatchSize) {
      const batch = files.slice(batchStart, batchStart + textFileBatchSize);
      const readStarted = performance.now();
      const blobs = await readBlobs(context.repoPath, batch.map(file => file.objectId));
      stats.parseMs += Math.max(0, performance.now() - readStarted);

      const rows: string[] = [];
      for (const file of batch) {
        const blob = blobs.get(file.objectId);
        if (!blob) {
          throw new Error(`无法读取 CardCorpus 印刷文本文件 ${file.path}。`);
        }
        stats.fileCount++;
        stats.byteCount += blob.length;

        const parseStarted = performance.now();
        let raw: unknown;
        try {
          raw = JSON.parse(blob.toString('utf8'));
        } catch {
          throw new Error(`CardCorpus 印刷文本文件 ${file.path} 无法解析。`);
        }
        let parsed: TextSet;
        try {
          parsed = textSetModel.parse(raw);
        } catch (error) {
          throw new Error(`CardCorpus 印刷文本文件 ${file.path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
        }
        stats.parseMs += Math.max(0, performance.now() - parseStarted);

        if (parsed.cardCount !== parsed.cards.length) {
          context.diagnostics.add('count_mismatch', {
            file:     file.path,
            recordId: 'cardCount',
            reason:   `声明 ${parsed.cardCount} 张卡牌，实际 ${parsed.cards.length} 张。`,
          });
        }

        const setCatalog = parsed.set.id.split('/')[0] ?? '';
        if (!setCatalog || !declaredCatalogs.has(setCatalog)) {
          warnBroken(parsed.set.id, `引用的系列目录 ${setCatalog} 不在清单中。`, file.path);
        } else {
          const index = await indexFor(setCatalog);
          if (!index.setIds.has(parsed.set.id)) {
            warnBroken(parsed.set.id, `引用的系列 ${parsed.set.id} 不在系列目录中。`, file.path);
          }
        }

        const rawCards = (raw as { cards: Array<Record<string, unknown>> }).cards;
        for (let index = 0; index < parsed.cards.length; index++) {
          const card = parsed.cards[index]!;
          const rawCard = rawCards[index] ?? card;
          const cardCatalog = card.set.split('/')[0] ?? '';
          if (!cardCatalog || !declaredCatalogs.has(cardCatalog)) {
            warnBroken(`${card.set}/${card.id}`, `引用的系列目录 ${cardCatalog} 不在清单中。`, file.path);
          } else {
            const catalogIndex = await indexFor(cardCatalog);
            if (!catalogIndex.setIds.has(card.set)) {
              warnBroken(`${card.set}/${card.id}`, `引用的系列 ${card.set} 不在系列目录中。`, file.path);
            } else if (!catalogIndex.cardIdsBySet.get(card.set)?.has(card.id)) {
              warnBroken(`${card.set}/${card.id}`, `引用的卡牌 ${card.id} 不在系列 ${card.set} 中。`, file.path);
            }
          }
          rows.push(csvRow([
            card.set,
            card.id,
            card.checked,
            JSON.stringify(rawCard),
            hashJson(rawCard),
          ]));
        }

        await context.control.checkpoint({ phase: 'parse', tableName: textsTable.name, file: file.path });
      }
      await copyWithTiming(rows, textCopyBatchSize);
    }

    return {
      fileCount: stats.fileCount,
      byteCount: stats.byteCount,
      parseMs:   Math.max(0, Math.round(stats.parseMs)),
      stageMs:   Math.max(0, Math.round(stageMs)),
    };
  },
  async validate(context: TableValidationContext): Promise<void> {
    const rows = await context.connection.unsafe(`
      SELECT set_id, card_id
      FROM pg_temp.${textsStagingTable}
      GROUP BY set_id, card_id
      HAVING count(*) > 1
      LIMIT 1
    `) as unknown as Array<{ set_id: string, card_id: string }>;
    const row = rows[0];
    if (row) {
      throw new Error(`CardCorpus 印刷文本主键重复：${row.set_id}/${row.card_id}。`);
    }
  },
};

export const textsTables: readonly CardCorpusTableDefinition[] = [textsTable];
