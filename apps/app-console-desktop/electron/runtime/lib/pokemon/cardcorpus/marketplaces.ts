import {
  marketplaceSet as marketplaceSetModel,
  marketplaceSets as marketplaceSetsModel,
} from '@tcg-cards/model/pokemon/schema/data/cardcorpus/marketplace';
import type { MarketplaceSet, MarketplaceSets } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/marketplace';

import { hashJson } from './canonical';
import { copyRows, csvRow } from './copy';
import { createCardReferenceChecker } from './references';
import { readBlobs } from './repository';
import { assertUniqueKeys, parseErrorReason, recreateStagingTable } from './staging';
import type {
  CardCorpusTableDefinition,
  ImportConnection,
  StageOutcome,
  TableStageContext,
  TableValidationContext,
} from './types';

const marketplacesStagingTable = 'stg_cardcorpus_marketplaces';
const marketplacesSummaryPath = 'v1/marketplaces.json';
const marketplaceFileBatchSize = 8;
const marketplaceCopyBatchSize = 1_000;

/** Encodes one nullable integer list for PostgreSQL array COPY text input. */
function pgIntArray(values: readonly number[] | null | undefined): string | null {
  return values ? `{${values.join(',')}}` : null;
}

/** Stages card-level and variant-level marketplace associations from one fixed commit. */
const marketplacesTable: CardCorpusTableDefinition = {
  name:           'marketplaces',
  label:          '交易平台',
  keyColumns:     ['set_id', 'card_id', 'target_kind', 'variant_id'],
  sourceKeyNames: ['setId', 'cardId', 'targetKind', 'variantId'],
  columns:        [
    'set_id',
    'card_id',
    'target_kind',
    'variant_id',
    'tcgplayer_product_ids',
    'cardmarket_product_ids',
    'tcgplayer_product_id',
    'tcgplayer_subtype',
    'cardmarket_product_id',
    'cardmarket_reverse_holo',
    'data',
    'hash',
  ],
  hashColumn:   'hash',
  stagingTable: marketplacesStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, marketplacesStagingTable, `
      set_id text NOT NULL,
      card_id text NOT NULL,
      target_kind text NOT NULL,
      variant_id text NOT NULL,
      tcgplayer_product_ids integer[],
      cardmarket_product_ids integer[],
      tcgplayer_product_id integer,
      tcgplayer_subtype text,
      cardmarket_product_id integer,
      cardmarket_reverse_holo boolean,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  async stage(context: TableStageContext): Promise<StageOutcome> {
    const stats = { fileCount: 0, byteCount: 0, parseMs: 0 };
    let stageMs = 0;
    let stageBatch = 0;
    const checker = createCardReferenceChecker({
      repoPath:  context.repoPath,
      tree:      context.tree,
      manifest:  context.manifest,
      control:   context.control,
      stats,
      tableName: marketplacesTable.name,
    });

    const summaryFile = context.tree.byPath.get(marketplacesSummaryPath);
    if (!summaryFile) {
      throw new Error(`CardCorpus 仓库缺少交易平台汇总文件 ${marketplacesSummaryPath}。`);
    }
    const summaryReadStarted = performance.now();
    const summaryBlobs = await readBlobs(context.repoPath, [summaryFile.objectId]);
    stats.parseMs += Math.max(0, performance.now() - summaryReadStarted);
    const summaryBlob = summaryBlobs.get(summaryFile.objectId);
    if (!summaryBlob) {
      throw new Error(`无法读取 CardCorpus 交易平台汇总文件 ${marketplacesSummaryPath}。`);
    }
    stats.fileCount++;
    stats.byteCount += summaryBlob.length;

    const summaryParseStarted = performance.now();
    let rawSummary: unknown;
    try {
      rawSummary = JSON.parse(summaryBlob.toString('utf8'));
    } catch {
      throw new Error(`CardCorpus 交易平台汇总文件 ${marketplacesSummaryPath} 无法解析。`);
    }
    let parsedSummary: MarketplaceSets;
    try {
      parsedSummary = marketplaceSetsModel.parse(rawSummary);
    } catch (error) {
      stats.parseMs += Math.max(0, performance.now() - summaryParseStarted);
      throw new Error(
        `CardCorpus 交易平台汇总文件 ${marketplacesSummaryPath} 结构解析失败：${parseErrorReason(error)}`,
        { cause: error },
      );
    }
    stats.parseMs += Math.max(0, performance.now() - summaryParseStarted);
    await context.control.checkpoint({ phase: 'parse', tableName: marketplacesTable.name, file: marketplacesSummaryPath });

    const copyRowsWithTiming = async (rows: readonly string[]) => {
      for (let index = 0; index < rows.length; index += marketplaceCopyBatchSize) {
        await context.control.checkpoint({
          phase:     'stage',
          tableName: marketplacesTable.name,
          batch:     stageBatch++,
        });
        const started = performance.now();
        await copyRows(
          context.connection,
          marketplacesStagingTable,
          marketplacesTable.columns,
          rows.slice(index, index + marketplaceCopyBatchSize),
        );
        stageMs += Math.max(0, performance.now() - started);
      }
    };

    for (let batchStart = 0; batchStart < parsedSummary.sets.length; batchStart += marketplaceFileBatchSize) {
      const batchSets = parsedSummary.sets.slice(batchStart, batchStart + marketplaceFileBatchSize);
      const batchEntries = batchSets.map(setId => {
        const path = `v1/marketplaces/${setId}.json`;
        const file = context.tree.byPath.get(path);
        if (!file) {
          throw new Error(`CardCorpus 仓库缺少交易平台文件 ${path}。`);
        }
        return { setId, path, file };
      });

      const readStarted = performance.now();
      const blobs = await readBlobs(context.repoPath, batchEntries.map(entry => entry.file.objectId));
      stats.parseMs += Math.max(0, performance.now() - readStarted);

      const rows: string[] = [];
      for (const entry of batchEntries) {
        const blob = blobs.get(entry.file.objectId);
        if (!blob) {
          throw new Error(`无法读取 CardCorpus 交易平台文件 ${entry.path}。`);
        }
        stats.fileCount++;
        stats.byteCount += blob.length;

        const parseStarted = performance.now();
        let raw: unknown;
        try {
          raw = JSON.parse(blob.toString('utf8'));
        } catch {
          throw new Error(`CardCorpus 交易平台文件 ${entry.path} 无法解析。`);
        }
        let parsed: MarketplaceSet;
        try {
          parsed = marketplaceSetModel.parse(raw);
        } catch (error) {
          stats.parseMs += Math.max(0, performance.now() - parseStarted);
          throw new Error(
            `CardCorpus 交易平台文件 ${entry.path} 结构解析失败：${parseErrorReason(error)}`,
            { cause: error },
          );
        }
        stats.parseMs += Math.max(0, performance.now() - parseStarted);

        if (parsed.set !== entry.setId) {
          context.diagnostics.add('broken_reference', {
            file:     entry.path,
            recordId: entry.setId,
            reason:   `文件内系列 ${parsed.set} 与清单系列 ${entry.setId} 不一致。`,
          });
        }

        const rawCards = (raw as { cards?: Record<string, Record<string, unknown>> }).cards ?? {};
        for (const [cardId, card] of Object.entries(parsed.cards)) {
          const rawCard = rawCards[cardId] ?? card as unknown as Record<string, unknown>;
          const cardLevelRaw: Record<string, unknown> = { ...rawCard };
          delete cardLevelRaw.variants;
          const reason = await checker.checkCard(parsed.set, cardId);
          if (reason) {
            context.diagnostics.add('broken_reference', {
              file:     entry.path,
              recordId: `${parsed.set}/${cardId}`,
              reason,
            });
          }
          rows.push(csvRow([
            parsed.set,
            cardId,
            'card',
            '',
            pgIntArray(card.tcgplayer),
            pgIntArray(card.cardmarket),
            null,
            null,
            null,
            null,
            JSON.stringify(cardLevelRaw),
            hashJson(cardLevelRaw),
          ]));
          for (const [variantId, variant] of Object.entries(card.variants ?? {})) {
            const rawVariant = (
              rawCard.variants as Record<string, unknown> | undefined
            )?.[variantId] ?? variant as unknown as Record<string, unknown>;
            rows.push(csvRow([
              parsed.set,
              cardId,
              'variant',
              variantId,
              null,
              null,
              variant.tcgplayer?.product !== undefined ? String(variant.tcgplayer.product) : null,
              variant.tcgplayer?.subtype ?? null,
              variant.cardmarket?.product !== undefined ? String(variant.cardmarket.product) : null,
              variant.cardmarket?.reverseHolo === true ? 'true' : null,
              JSON.stringify(rawVariant),
              hashJson(rawVariant),
            ]));
          }
        }
        await context.control.checkpoint({ phase: 'parse', tableName: marketplacesTable.name, file: entry.path });
      }
      await copyRowsWithTiming(rows);
    }

    return {
      fileCount: stats.fileCount,
      byteCount: stats.byteCount,
      parseMs:   Math.max(0, Math.round(stats.parseMs)),
      stageMs:   Math.max(0, Math.round(stageMs)),
    };
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(
      context.connection,
      marketplacesStagingTable,
      ['set_id', 'card_id', 'target_kind', 'variant_id'],
      '交易平台',
    );
  },
};

/** Marketplace source tables registered in execution order. */
export const marketplacesTables: readonly CardCorpusTableDefinition[] = [marketplacesTable];
