import { ZodError } from 'zod';

import {
  collections as collectionsModel,
  eras as erasModel,
  formats as formatsModel,
  lines as linesModel,
  manifest as manifestModel,
} from '@tcg-cards/model/pokemon/schema/data/cardcorpus/metadata';
import type { Eras, Formats, Lines, MetadataKind } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/metadata';
import { vocabulary as vocabularyModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/vocabulary';

import { artistsTables } from './artists';
import { hashJson } from './canonical';
import { charactersTables } from './characters';
import { copyRows, csvRow } from './copy';
import { distributionsSourceGroups, distributionsTables } from './distributions';
import { externalIdsTables } from './external-ids';
import { marketplacesTables } from './marketplaces';
import { movedTables } from './moved';
import { paintingsSourceGroups, paintingsTables } from './paintings';
import { playsSourceGroups, playsTables } from './plays';
import { readBlobs } from './repository';
import { cardCorpusSourceGroups as setsCardsSourceGroups, setsAndCardsTables } from './sets-cards';
import { speciesSourceGroups, speciesTables } from './species';
import { textsTables } from './texts';
import type {
  CardCorpusSourceGroup,
  CardCorpusTableDefinition,
  ImportConnection,
  StageOutcome,
  TableStageContext,
} from './types';

/** One metadata category file and the model used to validate its complete object. */
interface MetadataFileEntry {
  kind: MetadataKind;
  path: string;
  parse(value: unknown): unknown;
}

const metadataFiles: readonly MetadataFileEntry[] = [
  { kind: 'index', path: 'v1/index.json', parse: value => manifestModel.parse(value) },
  { kind: 'vocabulary', path: 'v1/vocabulary.json', parse: value => vocabularyModel.parse(value) },
  { kind: 'eras', path: 'v1/eras.json', parse: value => erasModel.parse(value) },
  { kind: 'lines', path: 'v1/lines.json', parse: value => linesModel.parse(value) },
  { kind: 'collections', path: 'v1/collections.json', parse: value => collectionsModel.parse(value) },
  { kind: 'formats', path: 'v1/formats.json', parse: value => formatsModel.parse(value) },
];

const metadataStagingTable = 'stg_cardcorpus_metadata';
const metadataBatchSize = 2;

/** Formats a Zod failure into one source-identifying message without dumping raw payloads. */
function parseErrorReason(error: unknown): string {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    const path = issue?.path?.length ? issue.path.join('.') : '根对象';
    return `${path}：${issue?.message ?? '格式无效'}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Records declared-count mismatches as warnings while keeping actual source rows authoritative. */
function checkDeclaredCounts(
  kind: MetadataKind,
  value: unknown,
  path: string,
  diagnostics: TableStageContext['diagnostics'],
): void {
  if (kind === 'eras') {
    const eras = value as Eras;
    if (eras.eraCount !== eras.eras.length) {
      diagnostics.add('count_mismatch', {
        file:     path,
        recordId: 'eraCount',
        reason:   `声明 ${eras.eraCount} 个时代，实际 ${eras.eras.length} 个。`,
      });
    }
  }
  if (kind === 'lines') {
    const lines = value as Lines;
    if (lines.lineCount !== lines.lines.length) {
      diagnostics.add('count_mismatch', {
        file:     path,
        recordId: 'lineCount',
        reason:   `声明 ${lines.lineCount} 个产品线，实际 ${lines.lines.length} 个。`,
      });
    }
  }
  if (kind === 'formats') {
    const formats = value as Formats;
    if (formats.catalogCount !== formats.catalogs.length) {
      diagnostics.add('count_mismatch', {
        file:     path,
        recordId: 'catalogCount',
        reason:   `声明 ${formats.catalogCount} 个目录，实际 ${formats.catalogs.length} 个。`,
      });
    }
  }
}

/** Stages the six dataset metadata categories from one fixed commit. */
const metadataTable: CardCorpusTableDefinition = {
  name:         'metadata',
  label:        '数据集信息',
  keyColumns:   ['kind'],
  columns:      ['kind', 'data', 'hash'],
  hashColumn:   'hash',
  stagingTable: metadataStagingTable,
  async createStaging(connection: ImportConnection) {
    const [existing] = await connection`SELECT to_regclass(${`pg_temp.${metadataStagingTable}`}) AS name`;
    if (existing?.name) {
      await connection`DROP TABLE pg_temp.${connection(metadataStagingTable)}`;
    }
    await connection.unsafe(`
      CREATE TEMP TABLE ${metadataStagingTable} (
        kind text PRIMARY KEY,
        data jsonb NOT NULL,
        hash text NOT NULL
      )
    `);
  },
  async stage(context: TableStageContext): Promise<StageOutcome> {
    const entries = metadataFiles.map(entry => {
      const file = context.tree.byPath.get(entry.path);
      if (!file) {
        throw new Error(`CardCorpus 仓库缺少资料文件 ${entry.path}。`);
      }
      return { entry, file };
    });

    const parseStarted = performance.now();
    const blobs = await readBlobs(context.repoPath, entries.map(item => item.file.objectId));
    const rows: string[] = [];
    let byteCount = 0;

    for (const { entry, file } of entries) {
      const blob = blobs.get(file.objectId);
      if (!blob) {
        throw new Error(`无法读取 CardCorpus 资料文件 ${entry.path}。`);
      }
      byteCount += blob.length;

      let raw: unknown;
      try {
        raw = JSON.parse(blob.toString('utf8'));
      } catch {
        throw new Error(`CardCorpus 资料文件 ${entry.path} 无法解析。`);
      }

      let parsed: unknown;
      try {
        parsed = entry.parse(raw);
      } catch (error) {
        throw new Error(`CardCorpus 资料文件 ${entry.path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
      }

      checkDeclaredCounts(entry.kind, parsed, entry.path, context.diagnostics);
      const hash = hashJson(raw);
      rows.push(csvRow([entry.kind, JSON.stringify(raw), hash]));
      await context.control.checkpoint({ phase: 'parse', tableName: metadataTable.name, file: entry.path });
    }
    const parseMs = Math.max(0, Math.round(performance.now() - parseStarted));

    const stageStarted = performance.now();
    const columns = metadataTable.columns;
    for (let index = 0; index < rows.length; index += metadataBatchSize) {
      await context.control.checkpoint({ phase: 'stage', tableName: metadataTable.name, batch: index / metadataBatchSize });
      await copyRows(
        context.connection,
        metadataStagingTable,
        columns,
        rows.slice(index, index + metadataBatchSize),
      );
    }
    const stageMs = Math.max(0, Math.round(performance.now() - stageStarted));

    return {
      fileCount: entries.length,
      byteCount,
      parseMs,
      stageMs,
    };
  },
};

/** Source tables supported by the shared CardCorpus import engine, in execution order. */
export const cardCorpusTables: readonly CardCorpusTableDefinition[] = [
  metadataTable,
  ...setsAndCardsTables,
  ...textsTables,
  ...playsTables,
  ...paintingsTables,
  ...speciesTables,
  ...artistsTables,
  ...charactersTables,
  ...distributionsTables,
  ...externalIdsTables,
  ...marketplacesTables,
  ...movedTables,
];

/** Shared source groups keyed by the group names referenced from table definitions. */
export const cardCorpusSourceGroups: ReadonlyMap<string, CardCorpusSourceGroup> = new Map([
  ...setsCardsSourceGroups,
  ...playsSourceGroups,
  ...paintingsSourceGroups,
  ...speciesSourceGroups,
  ...distributionsSourceGroups,
]);

/** Resolves the requested source tables while defaulting to every registered table. */
export function selectedCardCorpusTables(params: Record<string, unknown>): CardCorpusTableDefinition[] {
  const requested = params.tables;
  if (requested === undefined) {
    return [...cardCorpusTables];
  }
  if (!Array.isArray(requested) || requested.some(item => typeof item !== 'string')) {
    throw new Error('导入范围无效。');
  }
  if (requested.length === 0) {
    throw new Error('请至少选择一项资料。');
  }
  const names = new Set(requested as string[]);
  for (const name of names) {
    if (!cardCorpusTables.some(table => table.name === name)) {
      throw new Error('导入范围包含未知的资料项。');
    }
  }
  return cardCorpusTables.filter(table => names.has(table.name));
}
