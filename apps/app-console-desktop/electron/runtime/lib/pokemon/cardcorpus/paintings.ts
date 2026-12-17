import { painting as paintingModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/painting';
import type { Painting } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/painting';

import { hashJson } from './canonical';
import { copyRows, csvRow } from './copy';
import { createCardReferenceChecker } from './references';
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

/** Name of the shared painting source group that parses every painting file once. */
export const paintingsGroupName = 'paintings';

const paintingsStagingTable = 'stg_cardcorpus_paintings';
const paintingMembersStagingTable = 'stg_cardcorpus_painting_members';
const counterpartsStagingTable = 'stg_cardcorpus_counterparts';
const paintingFileBatchSize = 8;
const paintingCopyBatchSize = 1_000;
const paintingFilePath = /^v1\/paintings\/[^/]+\.json$/;

/** Stages paintings, painting members and counterparts from one parse of every painting file. */
const paintingsGroup: CardCorpusSourceGroup = {
  name: paintingsGroupName,
  async stage(context: GroupStageContext): Promise<Map<string, StageOutcome>> {
    const paintingsTable = context.tables.find(table => table.name === 'paintings');
    const membersTable = context.tables.find(table => table.name === 'painting_members');
    const counterpartsTable = context.tables.find(table => table.name === 'counterparts');
    const owner = context.tables[0]!;
    const files = context.tree.files
      .filter(file => paintingFilePath.test(file.path))
      .sort((left, right) => left.path.localeCompare(right.path));

    const stats = { fileCount: 0, byteCount: 0, parseMs: 0 };
    const stageMsByTable = new Map<string, number>();
    const checker = createCardReferenceChecker({
      repoPath:  context.repoPath,
      tree:      context.tree,
      manifest:  context.manifest,
      control:   context.control,
      stats,
      tableName: owner.name,
    });

    const copyWithTiming = async (table: CardCorpusTableDefinition, rows: readonly string[]) => {
      for (let index = 0; index < rows.length; index += paintingCopyBatchSize) {
        await context.control.checkpoint({
          phase:     'stage',
          tableName: table.name,
          batch:     index / paintingCopyBatchSize,
        });
        const started = performance.now();
        await copyRows(context.connection, table.stagingTable, table.columns, rows.slice(index, index + paintingCopyBatchSize));
        stageMsByTable.set(
          table.name,
          (stageMsByTable.get(table.name) ?? 0) + Math.max(0, performance.now() - started),
        );
      }
    };

    for (let batchStart = 0; batchStart < files.length; batchStart += paintingFileBatchSize) {
      const batch = files.slice(batchStart, batchStart + paintingFileBatchSize);
      const readStarted = performance.now();
      const blobs = await readBlobs(context.repoPath, batch.map(file => file.objectId));
      stats.parseMs += Math.max(0, performance.now() - readStarted);

      const paintingRows: string[] = [];
      const memberRows: string[] = [];
      const counterpartRows: string[] = [];
      for (const file of batch) {
        const blob = blobs.get(file.objectId);
        if (!blob) {
          throw new Error(`无法读取 CardCorpus 插画文件 ${file.path}。`);
        }
        stats.fileCount++;
        stats.byteCount += blob.length;

        const parseStarted = performance.now();
        let raw: unknown;
        try {
          raw = JSON.parse(blob.toString('utf8'));
        } catch {
          throw new Error(`CardCorpus 插画文件 ${file.path} 无法解析。`);
        }
        let parsed: Painting;
        try {
          parsed = paintingModel.parse(raw);
        } catch (error) {
          throw new Error(`CardCorpus 插画文件 ${file.path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
        }
        stats.parseMs += Math.max(0, performance.now() - parseStarted);

        if (paintingsTable) {
          if (parsed.cardCount !== parsed.cards.length) {
            context.diagnosticsFor('paintings').add('count_mismatch', {
              file:     file.path,
              recordId: 'cardCount',
              reason:   `声明 ${parsed.cardCount} 个卡牌分组，实际 ${parsed.cards.length} 个。`,
            });
          }
          // `prints` also carries linked prints of other paintings, so count the prints listed on this painting's cards.
          const actualPrintCount = parsed.cards.reduce((sum, group) => sum + group.length, 0);
          if (parsed.printCount !== actualPrintCount) {
            context.diagnosticsFor('paintings').add('count_mismatch', {
              file:     file.path,
              recordId: 'printCount',
              reason:   `声明 ${parsed.printCount} 个印刷，实际 ${actualPrintCount} 个。`,
            });
          }
          const firstPrintReason = await checker.checkCard(parsed.firstPrint.set, parsed.firstPrint.id);
          if (firstPrintReason) {
            context.diagnosticsFor('paintings').add('broken_reference', {
              file:     file.path,
              recordId: `${parsed.firstPrint.set}/${parsed.firstPrint.id}`,
              reason:   firstPrintReason,
            });
          }
          paintingRows.push(csvRow([
            parsed.id,
            parsed.firstPrint.set,
            parsed.firstPrint.id,
            JSON.stringify(raw),
            hashJson(raw),
          ]));
        }

        if (membersTable) {
          for (let groupIndex = 0; groupIndex < parsed.cards.length; groupIndex++) {
            const group = parsed.cards[groupIndex]!;
            for (let position = 0; position < group.length; position++) {
              const member = group[position]!;
              const reason = await checker.checkCard(member.set, member.id);
              if (reason) {
                context.diagnosticsFor('painting_members').add('broken_reference', {
                  file:     file.path,
                  recordId: `${member.set}/${member.id}`,
                  reason,
                });
              }
              memberRows.push(csvRow([
                parsed.id,
                member.set,
                member.id,
                String(groupIndex),
                String(position),
              ]));
            }
          }
        }

        for (const [printSetId, printsByCard] of Object.entries(parsed.prints)) {
          for (const [printCardId, print] of Object.entries(printsByCard)) {
            if (print.painting) {
              const paintingPath = `v1/paintings/${print.painting.id}.json`;
              if (!context.tree.byPath.has(paintingPath)) {
                throw new Error(`CardCorpus 仓库缺少插画文件 ${paintingPath}。`);
              }
            }
            if (!counterpartsTable) continue;
            const linked = print.links?.counterparts;
            if (!linked) continue;

            const sourceReason = await checker.checkCard(printSetId, printCardId);
            if (sourceReason) {
              context.diagnosticsFor('counterparts').add('broken_reference', {
                file:     file.path,
                recordId: `${printSetId}/${printCardId}`,
                reason:   sourceReason,
              });
            }
            for (const [targetCatalog, counterpart] of Object.entries(linked)) {
              counterpartRows.push(csvRow([
                printSetId,
                printCardId,
                targetCatalog,
                counterpart.set,
                counterpart.id,
                String(counterpart.printCount),
                counterpart.via ?? null,
              ]));

              const catalogReason = checker.checkCatalog(targetCatalog);
              if (catalogReason) {
                context.diagnosticsFor('counterparts').add('broken_reference', {
                  file:     file.path,
                  recordId: `${printSetId}/${printCardId}`,
                  reason:   catalogReason,
                });
              } else if (targetCatalog !== counterpart.set.split('/')[0]) {
                context.diagnosticsFor('counterparts').add('broken_reference', {
                  file:     file.path,
                  recordId: `${printSetId}/${printCardId}`,
                  reason:   `对应目录 ${targetCatalog} 与目标系列 ${counterpart.set} 不一致。`,
                });
              }
              const targetReason = await checker.checkCard(counterpart.set, counterpart.id);
              if (targetReason) {
                context.diagnosticsFor('counterparts').add('broken_reference', {
                  file:     file.path,
                  recordId: `${printSetId}/${printCardId}`,
                  reason:   targetReason,
                });
              }
            }
          }
        }

        await context.control.checkpoint({ phase: 'parse', tableName: owner.name, file: file.path });
      }

      if (paintingsTable) await copyWithTiming(paintingsTable, paintingRows);
      if (membersTable) await copyWithTiming(membersTable, memberRows);
      if (counterpartsTable) await copyWithTiming(counterpartsTable, counterpartRows);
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

/** Source table definition for painting snapshots. */
const paintingsTable: CardCorpusTableDefinition = {
  name:           'paintings',
  label:          '插画',
  group:          paintingsGroupName,
  keyColumns:     ['painting_id'],
  sourceKeyNames: ['paintingId'],
  columns:        ['painting_id', 'first_print_set_id', 'first_print_card_id', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   paintingsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, paintingsStagingTable, `
      painting_id text NOT NULL,
      first_print_set_id text NOT NULL,
      first_print_card_id text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, paintingsStagingTable, ['painting_id'], '插画');
  },
};

/** Source table definition for painting card subgroups, compared by structured fields only. */
const paintingMembersTable: CardCorpusTableDefinition = {
  name:           'painting_members',
  label:          '插画成员',
  group:          paintingsGroupName,
  keyColumns:     ['painting_id', 'set_id', 'card_id'],
  sourceKeyNames: ['paintingId', 'setId', 'cardId'],
  columns:        ['painting_id', 'set_id', 'card_id', 'group_index', 'position'],
  stagingTable:   paintingMembersStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, paintingMembersStagingTable, `
      painting_id text NOT NULL,
      set_id text NOT NULL,
      card_id text NOT NULL,
      group_index integer NOT NULL,
      position integer NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(
      context.connection,
      paintingMembersStagingTable,
      ['painting_id', 'set_id', 'card_id'],
      '插画成员',
    );
  },
};

/** Source table definition for directed cross-catalog counterparts, compared by structured fields only. */
const counterpartsTable: CardCorpusTableDefinition = {
  name:           'counterparts',
  label:          '跨语言对应',
  group:          paintingsGroupName,
  keyColumns:     ['set_id', 'card_id', 'target_catalog'],
  sourceKeyNames: ['setId', 'cardId', 'targetCatalog'],
  columns:        [
    'set_id',
    'card_id',
    'target_catalog',
    'target_set_id',
    'target_card_id',
    'print_count',
    'via',
  ],
  stagingTable: counterpartsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, counterpartsStagingTable, `
      set_id text NOT NULL,
      card_id text NOT NULL,
      target_catalog text NOT NULL,
      target_set_id text NOT NULL,
      target_card_id text NOT NULL,
      print_count integer NOT NULL,
      via text
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(
      context.connection,
      counterpartsStagingTable,
      ['set_id', 'card_id', 'target_catalog'],
      '跨语言对应',
    );
  },
};

/** Shared painting source group keyed by the group name referenced from table definitions. */
export const paintingsSourceGroups: ReadonlyMap<string, CardCorpusSourceGroup> = new Map([
  [paintingsGroupName, paintingsGroup],
]);

/** Painting, painting member and counterpart source tables registered in execution order. */
export const paintingsTables: readonly CardCorpusTableDefinition[] = [
  paintingsTable,
  paintingMembersTable,
  counterpartsTable,
];
