import {
  distribution as distributionModel,
  distributionSeries as distributionSeriesModel,
  distributions as distributionsModel,
} from '@tcg-cards/model/pokemon/schema/data/cardcorpus/distribution';
import type {
  Distribution,
  DistributionSeries,
  Distributions,
} from '@tcg-cards/model/pokemon/schema/data/cardcorpus/distribution';

import { hashJson } from './canonical';
import { copyRows, csvRow } from './copy';
import { readBlobs } from './repository';
import { assertUniqueKeys, parseErrorReason, recreateStagingTable } from './staging';
import type {
  CardCorpusSourceGroup,
  CardCorpusTableDefinition,
  GroupStageContext,
  ImportConnection,
  StageOutcome,
  TableValidationContext,
} from './types';

/** Name of the shared distribution source group that parses distributions.json once. */
export const distributionsGroupName = 'distributions';

const distributionsStagingTable = 'stg_cardcorpus_distributions';
const distributionSeriesStagingTable = 'stg_cardcorpus_distribution_series';
const distributionFileBatchSize = 8;
const distributionCopyBatchSize = 1_000;
const distributionsSummaryPath = 'v1/distributions.json';
const distributionFilePath = /^v1\/distributions\/[^/]+\.json$/;
const distributionSeriesFilePath = /^v1\/distribution-series\/[^/]+\.json$/;

/** Reports a declared count mismatch through the chosen table's diagnostic collector. */
function warnCount(
  context: GroupStageContext,
  tableName: string,
  sample: { file: string, recordId: string, reason: string },
): void {
  if (!context.tables.some(table => table.name === tableName)) return;
  context.diagnosticsFor(tableName).add('count_mismatch', sample);
}

/** Reports a broken source reference through the chosen table's diagnostic collector. */
function warnBroken(
  context: GroupStageContext,
  tableName: string,
  sample: { file: string, recordId: string, reason: string },
): void {
  if (!context.tables.some(table => table.name === tableName)) return;
  context.diagnosticsFor(tableName).add('broken_reference', sample);
}

/** Stages distribution details and series records from one fixed commit. */
const distributionsGroup: CardCorpusSourceGroup = {
  name: distributionsGroupName,
  async stage(context: GroupStageContext): Promise<Map<string, StageOutcome>> {
    const distributionsTable = context.tables.find(table => table.name === 'distributions');
    const seriesTable = context.tables.find(table => table.name === 'distribution_series');
    const owner = context.tables[0]!;
    const stats = { fileCount: 0, byteCount: 0, parseMs: 0 };
    const stageMsByTable = new Map<string, number>();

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

    const summaryFile = context.tree.byPath.get(distributionsSummaryPath);
    if (!summaryFile) {
      throw new Error(`CardCorpus 仓库缺少发行汇总文件 ${distributionsSummaryPath}。`);
    }
    const summaryReadStarted = performance.now();
    const summaryBlobs = await readBlobs(context.repoPath, [summaryFile.objectId]);
    stats.parseMs += Math.max(0, performance.now() - summaryReadStarted);
    const summaryBlob = summaryBlobs.get(summaryFile.objectId);
    if (!summaryBlob) {
      throw new Error(`无法读取 CardCorpus 发行汇总文件 ${distributionsSummaryPath}。`);
    }
    stats.fileCount++;
    stats.byteCount += summaryBlob.length;

    const summaryParseStarted = performance.now();
    let rawSummary: unknown;
    try {
      rawSummary = JSON.parse(summaryBlob.toString('utf8'));
    } catch {
      throw new Error(`CardCorpus 发行汇总文件 ${distributionsSummaryPath} 无法解析。`);
    }
    let parsedSummary: Distributions;
    try {
      parsedSummary = distributionsModel.parse(rawSummary);
    } catch (error) {
      stats.parseMs += Math.max(0, performance.now() - summaryParseStarted);
      throw new Error(
        `CardCorpus 发行汇总文件 ${distributionsSummaryPath} 结构解析失败：${parseErrorReason(error)}`,
        { cause: error },
      );
    }
    stats.parseMs += Math.max(0, performance.now() - summaryParseStarted);
    await context.control.checkpoint({ phase: 'parse', tableName: owner.name, file: distributionsSummaryPath });

    const declaredDistributionIds = new Set(parsedSummary.distributions.map(item => item.id));
    const declaredSeriesIds = new Set(parsedSummary.series.map(item => item.id));

    if (distributionsTable) {
      const files = context.tree.files
        .filter(file => distributionFilePath.test(file.path))
        .sort((left, right) => left.path.localeCompare(right.path));

      for (let batchStart = 0; batchStart < files.length; batchStart += distributionFileBatchSize) {
        const batch = files.slice(batchStart, batchStart + distributionFileBatchSize);
        const readStarted = performance.now();
        const blobs = await readBlobs(context.repoPath, batch.map(file => file.objectId));
        stats.parseMs += Math.max(0, performance.now() - readStarted);

        const rows: string[] = [];
        for (const file of batch) {
          const blob = blobs.get(file.objectId);
          if (!blob) {
            throw new Error(`无法读取 CardCorpus 发行渠道文件 ${file.path}。`);
          }
          stats.fileCount++;
          stats.byteCount += blob.length;

          const parseStarted = performance.now();
          let raw: unknown;
          try {
            raw = JSON.parse(blob.toString('utf8'));
          } catch {
            throw new Error(`CardCorpus 发行渠道文件 ${file.path} 无法解析。`);
          }
          let parsed: Distribution;
          try {
            parsed = distributionModel.parse(raw);
          } catch (error) {
            stats.parseMs += Math.max(0, performance.now() - parseStarted);
            throw new Error(
              `CardCorpus 发行渠道文件 ${file.path} 结构解析失败：${parseErrorReason(error)}`,
              { cause: error },
            );
          }
          stats.parseMs += Math.max(0, performance.now() - parseStarted);

          if (parsed.series && !declaredSeriesIds.has(parsed.series.id)) {
            warnBroken(context, 'distributions', {
              file:     file.path,
              recordId: parsed.id,
              reason:   `引用的发行系列 ${parsed.series.id} 不在发行系列资料中。`,
            });
          }
          if (!declaredDistributionIds.has(parsed.id)) {
            warnBroken(context, 'distributions', {
              file:     file.path,
              recordId: parsed.id,
              reason:   `引用的发行渠道 ${parsed.id} 不在发行汇总中。`,
            });
          }

          rows.push(csvRow([
            parsed.id,
            parsed.name,
            parsed.category,
            parsed.series?.id ?? null,
            JSON.stringify(raw),
            hashJson(raw),
          ]));
          await context.control.checkpoint({ phase: 'parse', tableName: 'distributions', file: file.path });
        }
        await copyWithTiming(distributionsTable, rows, distributionCopyBatchSize);
      }

      const actualCount = files.length;
      if (parsedSummary.distributionCount !== actualCount) {
        warnCount(context, 'distributions', {
          file:     distributionsSummaryPath,
          recordId: 'distributionCount',
          reason:   `声明 ${parsedSummary.distributionCount} 个发行渠道，实际 ${actualCount} 个。`,
        });
      }
      const manifestCount = context.manifest.counts?.distributionCount;
      if (manifestCount !== undefined && manifestCount !== actualCount) {
        warnCount(context, 'distributions', {
          file:     'v1/index.json',
          recordId: 'distributionCount',
          reason:   `声明 ${manifestCount} 个发行渠道，实际 ${actualCount} 个。`,
        });
      }
    }

    if (seriesTable) {
      const files = context.tree.files
        .filter(file => distributionSeriesFilePath.test(file.path))
        .sort((left, right) => left.path.localeCompare(right.path));

      for (let batchStart = 0; batchStart < files.length; batchStart += distributionFileBatchSize) {
        const batch = files.slice(batchStart, batchStart + distributionFileBatchSize);
        const readStarted = performance.now();
        const blobs = await readBlobs(context.repoPath, batch.map(file => file.objectId));
        stats.parseMs += Math.max(0, performance.now() - readStarted);

        const rows: string[] = [];
        for (const file of batch) {
          const blob = blobs.get(file.objectId);
          if (!blob) {
            throw new Error(`无法读取 CardCorpus 发行渠道系列文件 ${file.path}。`);
          }
          stats.fileCount++;
          stats.byteCount += blob.length;

          const parseStarted = performance.now();
          let raw: unknown;
          try {
            raw = JSON.parse(blob.toString('utf8'));
          } catch {
            throw new Error(`CardCorpus 发行渠道系列文件 ${file.path} 无法解析。`);
          }
          let parsed: DistributionSeries;
          try {
            parsed = distributionSeriesModel.parse(raw);
          } catch (error) {
            stats.parseMs += Math.max(0, performance.now() - parseStarted);
            throw new Error(
              `CardCorpus 发行渠道系列文件 ${file.path} 结构解析失败：${parseErrorReason(error)}`,
              { cause: error },
            );
          }
          stats.parseMs += Math.max(0, performance.now() - parseStarted);

          for (const member of parsed.distributions) {
            if (!declaredDistributionIds.has(member.id)) {
              warnBroken(context, 'distribution_series', {
                file:     file.path,
                recordId: `${parsed.id}/${member.id}`,
                reason:   `引用的发行渠道 ${member.id} 不在发行渠道资料中。`,
              });
            }
          }

          rows.push(csvRow([
            parsed.id,
            parsed.name,
            parsed.category,
            JSON.stringify(raw),
            hashJson(raw),
          ]));
          await context.control.checkpoint({ phase: 'parse', tableName: 'distribution_series', file: file.path });
        }
        await copyWithTiming(seriesTable, rows, distributionCopyBatchSize);
      }

      const actualCount = files.length;
      if (parsedSummary.series.length !== actualCount) {
        warnCount(context, 'distribution_series', {
          file:     distributionsSummaryPath,
          recordId: 'distributionSeriesCount',
          reason:   `声明 ${parsedSummary.series.length} 个发行渠道系列，实际 ${actualCount} 个。`,
        });
      }
      const manifestCount = context.manifest.counts?.distributionSeriesCount;
      if (manifestCount !== undefined && manifestCount !== actualCount) {
        warnCount(context, 'distribution_series', {
          file:     'v1/index.json',
          recordId: 'distributionSeriesCount',
          reason:   `声明 ${manifestCount} 个发行渠道系列，实际 ${actualCount} 个。`,
        });
      }
    }

    const outcomes = new Map<string, StageOutcome>();
    for (const table of context.tables) {
      outcomes.set(table.name, {
        fileCount: table.name === owner.name ? stats.fileCount : 0,
        byteCount: table.name === owner.name ? stats.byteCount : 0,
        parseMs:   table.name === owner.name ? Math.max(0, Math.round(stats.parseMs)) : 0,
        stageMs:   Math.max(0, Math.round(stageMsByTable.get(table.name) ?? 0)),
      });
    }
    return outcomes;
  },
};

/** Source table definition for distribution snapshots keyed by source distribution id. */
const distributionsTable: CardCorpusTableDefinition = {
  name:           'distributions',
  label:          '发行渠道',
  group:          distributionsGroupName,
  keyColumns:     ['distribution_id'],
  sourceKeyNames: ['distributionId'],
  columns:        ['distribution_id', 'name', 'category', 'series_id', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   distributionsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, distributionsStagingTable, `
      distribution_id text NOT NULL,
      name text NOT NULL,
      category text NOT NULL,
      series_id text,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, distributionsStagingTable, ['distribution_id'], '发行渠道');
  },
};

/** Source table definition for distribution series snapshots keyed by source series id. */
const distributionSeriesTable: CardCorpusTableDefinition = {
  name:           'distribution_series',
  label:          '发行渠道系列',
  group:          distributionsGroupName,
  keyColumns:     ['series_id'],
  sourceKeyNames: ['seriesId'],
  columns:        ['series_id', 'name', 'category', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   distributionSeriesStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, distributionSeriesStagingTable, `
      series_id text NOT NULL,
      name text NOT NULL,
      category text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, distributionSeriesStagingTable, ['series_id'], '发行渠道系列');
  },
};

/** Shared distribution source group keyed by the group name referenced from table definitions. */
export const distributionsSourceGroups: ReadonlyMap<string, CardCorpusSourceGroup> = new Map([
  [distributionsGroupName, distributionsGroup],
]);

/** Distribution and distribution series source tables registered in execution order. */
export const distributionsTables: readonly CardCorpusTableDefinition[] = [
  distributionsTable,
  distributionSeriesTable,
];
