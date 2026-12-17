import {
  externalIds as externalIdsModel,
  tcgdexExternalIds as tcgdexExternalIdsModel,
  tcgdexUnpairedIds as tcgdexUnpairedIdsModel,
  unpairedIds as unpairedIdsModel,
} from '@tcg-cards/model/pokemon/schema/data/cardcorpus/marketplace';
import type {
  ExternalIdPlatform,
  ExternalIdPointer,
  ExternalIds,
  TcgdexExternalIds,
  TcgdexUnpairedIds,
  UnpairedIds,
} from '@tcg-cards/model/pokemon/schema/data/cardcorpus/marketplace';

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

const externalIdsStagingTable = 'stg_cardcorpus_external_ids';
const externalIdsCopyBatchSize = 1_000;

interface ExternalIdPlatformFiles {
  platform:     ExternalIdPlatform;
  path:         string;
  unpairedPath: string;
  nested:       boolean;
}

const platformFiles: readonly ExternalIdPlatformFiles[] = [
  { platform: 'pokemontcg-io', path: 'v1/ids/pokemontcg-io.json', unpairedPath: 'v1/ids/pokemontcg-io-unpaired.json', nested: false },
  { platform: 'tcgdex', path: 'v1/ids/tcgdex.json', unpairedPath: 'v1/ids/tcgdex-unpaired.json', nested: true },
  { platform: 'tcgplayer', path: 'v1/ids/tcgplayer.json', unpairedPath: 'v1/ids/tcgplayer-unpaired.json', nested: false },
  { platform: 'cardmarket', path: 'v1/ids/cardmarket.json', unpairedPath: 'v1/ids/cardmarket-unpaired.json', nested: false },
];

/** Reports a declared count mismatch through the external id table's diagnostics. */
function warnCount(
  context: TableStageContext,
  path: string,
  recordId: string,
  reason: string,
): void {
  context.diagnostics.add('count_mismatch', { file: path, recordId, reason });
}

/** Stages external ids paired with CardCorpus cards or variants, plus unpaired lists, from one fixed commit. */
const externalIdsTable: CardCorpusTableDefinition = {
  name:           'external_ids',
  label:          '外部编号',
  keyColumns:     ['platform', 'language_scope', 'external_id'],
  sourceKeyNames: ['platform', 'languageScope', 'externalId'],
  columns:        [
    'platform',
    'language_scope',
    'external_id',
    'status',
    'target_kind',
    'target_set_id',
    'target_card_id',
    'target_variant_id',
    'reason',
    'data',
    'hash',
  ],
  hashColumn:   'hash',
  stagingTable: externalIdsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, externalIdsStagingTable, `
      platform text NOT NULL,
      language_scope text NOT NULL,
      external_id text NOT NULL,
      status text NOT NULL,
      target_kind text,
      target_set_id text,
      target_card_id text,
      target_variant_id text,
      reason text,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  async stage(context: TableStageContext): Promise<StageOutcome> {
    const stats = { fileCount: 0, byteCount: 0, parseMs: 0 };
    let stageMs = 0;
    let stageBatch = 0;
    const rowBuffer: string[] = [];
    const checker = createCardReferenceChecker({
      repoPath:  context.repoPath,
      tree:      context.tree,
      manifest:  context.manifest,
      control:   context.control,
      stats,
      tableName: externalIdsTable.name,
    });

    const flushRows = async () => {
      if (rowBuffer.length === 0) return;
      const rows = rowBuffer.splice(0);
      await context.control.checkpoint({
        phase:     'stage',
        tableName: externalIdsTable.name,
        batch:     stageBatch++,
      });
      const started = performance.now();
      await copyRows(context.connection, externalIdsStagingTable, externalIdsTable.columns, rows);
      stageMs += Math.max(0, performance.now() - started);
    };

    const pushRow = async (values: readonly (string | null)[]) => {
      rowBuffer.push(csvRow(values));
      if (rowBuffer.length >= externalIdsCopyBatchSize) {
        await flushRows();
      }
    };

    const parseJsonBlob = (blob: Buffer, path: string, label: string): unknown => {
      let raw: unknown;
      try {
        raw = JSON.parse(blob.toString('utf8'));
      } catch {
        throw new Error(`CardCorpus ${label} ${path} 无法解析。`);
      }
      return raw;
    };

    const stagePairedEntries = async (
      platform: ExternalIdPlatform,
      scope: string,
      path: string,
      entries: Record<string, ExternalIdPointer>,
      rawEntries: Record<string, unknown>,
    ) => {
      for (const [externalId, pointer] of Object.entries(entries)) {
        const rawPointer = rawEntries[externalId] ?? pointer;
        const targetCardId = pointer.$kind === 'card' ? pointer.id : pointer.card!;
        const reason = await checker.checkCard(pointer.set, targetCardId);
        if (reason) {
          context.diagnostics.add('broken_reference', {
            file:     path,
            recordId: scope ? `${scope}/${externalId}` : externalId,
            reason,
          });
        }
        await pushRow([
          platform,
          scope,
          externalId,
          'paired',
          pointer.$kind,
          pointer.set,
          targetCardId,
          pointer.$kind === 'variant' ? pointer.id : null,
          null,
          JSON.stringify(rawPointer),
          hashJson(rawPointer),
        ]);
      }
    };

    const stageUnpairedEntries = async (
      platform: ExternalIdPlatform,
      scope: string,
      path: string,
      status: 'checked' | 'not_yet',
      entries: Record<string, string>,
      rawEntries: Record<string, unknown>,
    ) => {
      for (const [externalId, reason] of Object.entries(entries)) {
        const rawReason = rawEntries[externalId] ?? reason;
        await pushRow([
          platform,
          scope,
          externalId,
          status,
          null,
          null,
          null,
          null,
          reason,
          JSON.stringify(rawReason),
          hashJson(rawReason),
        ]);
      }
    };

    for (const config of platformFiles) {
      const pairedFile = context.tree.byPath.get(config.path);
      if (!pairedFile) {
        throw new Error(`CardCorpus 仓库缺少外部编号文件 ${config.path}。`);
      }
      const unpairedFile = context.tree.byPath.get(config.unpairedPath);
      if (!unpairedFile) {
        throw new Error(`CardCorpus 仓库缺少未配对编号文件 ${config.unpairedPath}。`);
      }

      const readStarted = performance.now();
      const blobs = await readBlobs(context.repoPath, [pairedFile.objectId, unpairedFile.objectId]);
      stats.parseMs += Math.max(0, performance.now() - readStarted);

      const pairedBlob = blobs.get(pairedFile.objectId);
      if (!pairedBlob) {
        throw new Error(`无法读取 CardCorpus 外部编号文件 ${config.path}。`);
      }
      const unpairedBlob = blobs.get(unpairedFile.objectId);
      if (!unpairedBlob) {
        throw new Error(`无法读取 CardCorpus 未配对编号文件 ${config.unpairedPath}。`);
      }
      stats.fileCount += 2;
      stats.byteCount += pairedBlob.length + unpairedBlob.length;

      const pairedParseStarted = performance.now();
      const rawPaired = parseJsonBlob(pairedBlob, config.path, '外部编号文件');
      if (config.nested) {
        let parsed: TcgdexExternalIds;
        try {
          parsed = tcgdexExternalIdsModel.parse(rawPaired);
        } catch (error) {
          stats.parseMs += Math.max(0, performance.now() - pairedParseStarted);
          throw new Error(
            `CardCorpus 外部编号文件 ${config.path} 结构解析失败：${parseErrorReason(error)}`,
            { cause: error },
          );
        }
        stats.parseMs += Math.max(0, performance.now() - pairedParseStarted);
        const rawCards = (rawPaired as { cards?: Record<string, Record<string, unknown>> }).cards ?? {};
        let actualCount = 0;
        for (const [language, entries] of Object.entries(parsed.cards)) {
          actualCount += Object.keys(entries).length;
          await stagePairedEntries(config.platform, language, config.path, entries, rawCards[language] ?? {});
        }
        if (parsed.cardCount !== actualCount) {
          warnCount(context, config.path, 'cardCount', `声明 ${parsed.cardCount} 个外部编号，实际 ${actualCount} 个。`);
        }
      } else {
        let parsed: ExternalIds;
        try {
          parsed = externalIdsModel.parse(rawPaired);
        } catch (error) {
          stats.parseMs += Math.max(0, performance.now() - pairedParseStarted);
          throw new Error(
            `CardCorpus 外部编号文件 ${config.path} 结构解析失败：${parseErrorReason(error)}`,
            { cause: error },
          );
        }
        stats.parseMs += Math.max(0, performance.now() - pairedParseStarted);
        const rawCards = (rawPaired as { cards?: Record<string, unknown> }).cards ?? {};
        await stagePairedEntries(config.platform, '', config.path, parsed.cards, rawCards);
        if (parsed.cardCount !== Object.keys(parsed.cards).length) {
          warnCount(
            context,
            config.path,
            'cardCount',
            `声明 ${parsed.cardCount} 个外部编号，实际 ${Object.keys(parsed.cards).length} 个。`,
          );
        }
      }
      await context.control.checkpoint({ phase: 'parse', tableName: externalIdsTable.name, file: config.path });

      const unpairedParseStarted = performance.now();
      const rawUnpaired = parseJsonBlob(unpairedBlob, config.unpairedPath, '未配对编号文件');
      if (config.nested) {
        let parsed: TcgdexUnpairedIds;
        try {
          parsed = tcgdexUnpairedIdsModel.parse(rawUnpaired);
        } catch (error) {
          stats.parseMs += Math.max(0, performance.now() - unpairedParseStarted);
          throw new Error(
            `CardCorpus 未配对编号文件 ${config.unpairedPath} 结构解析失败：${parseErrorReason(error)}`,
            { cause: error },
          );
        }
        stats.parseMs += Math.max(0, performance.now() - unpairedParseStarted);
        const rawRoot = rawUnpaired as {
          checked?: Record<string, Record<string, unknown>>;
          notYet?:  Record<string, Record<string, unknown>>;
        };
        let actualChecked = 0;
        for (const [language, entries] of Object.entries(parsed.checked)) {
          actualChecked += Object.keys(entries).length;
          await stageUnpairedEntries(
            config.platform,
            language,
            config.unpairedPath,
            'checked',
            entries,
            rawRoot.checked?.[language] ?? {},
          );
        }
        let actualNotYet = 0;
        for (const [language, entries] of Object.entries(parsed.notYet)) {
          actualNotYet += Object.keys(entries).length;
          await stageUnpairedEntries(
            config.platform,
            language,
            config.unpairedPath,
            'not_yet',
            entries,
            rawRoot.notYet?.[language] ?? {},
          );
        }
        if (parsed.checkedCount !== actualChecked) {
          warnCount(
            context,
            config.unpairedPath,
            'checkedCount',
            `声明 ${parsed.checkedCount} 个已核对未配对外部编号，实际 ${actualChecked} 个。`,
          );
        }
        if (parsed.notYetCount !== actualNotYet) {
          warnCount(
            context,
            config.unpairedPath,
            'notYetCount',
            `声明 ${parsed.notYetCount} 个尚未配对外部编号，实际 ${actualNotYet} 个。`,
          );
        }
      } else {
        let parsed: UnpairedIds;
        try {
          parsed = unpairedIdsModel.parse(rawUnpaired);
        } catch (error) {
          stats.parseMs += Math.max(0, performance.now() - unpairedParseStarted);
          throw new Error(
            `CardCorpus 未配对编号文件 ${config.unpairedPath} 结构解析失败：${parseErrorReason(error)}`,
            { cause: error },
          );
        }
        stats.parseMs += Math.max(0, performance.now() - unpairedParseStarted);
        const rawRoot = rawUnpaired as {
          checked?: Record<string, unknown>;
          notYet?:  Record<string, unknown>;
        };
        await stageUnpairedEntries(
          config.platform,
          '',
          config.unpairedPath,
          'checked',
          parsed.checked,
          rawRoot.checked ?? {},
        );
        await stageUnpairedEntries(
          config.platform,
          '',
          config.unpairedPath,
          'not_yet',
          parsed.notYet,
          rawRoot.notYet ?? {},
        );
        if (parsed.checkedCount !== Object.keys(parsed.checked).length) {
          warnCount(
            context,
            config.unpairedPath,
            'checkedCount',
            `声明 ${parsed.checkedCount} 个已核对未配对外部编号，实际 ${Object.keys(parsed.checked).length} 个。`,
          );
        }
        if (parsed.notYetCount !== Object.keys(parsed.notYet).length) {
          warnCount(
            context,
            config.unpairedPath,
            'notYetCount',
            `声明 ${parsed.notYetCount} 个尚未配对外部编号，实际 ${Object.keys(parsed.notYet).length} 个。`,
          );
        }
      }
      await context.control.checkpoint({
        phase:     'parse',
        tableName: externalIdsTable.name,
        file:      config.unpairedPath,
      });
    }

    await flushRows();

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
      externalIdsStagingTable,
      ['platform', 'language_scope', 'external_id'],
      '外部编号',
    );
  },
};

/** External id source tables registered in execution order. */
export const externalIdsTables: readonly CardCorpusTableDefinition[] = [externalIdsTable];
