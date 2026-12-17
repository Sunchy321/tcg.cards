import { play as playModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/play';
import type { Play } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/play';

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

/** Name of the shared play source group that parses every play file once. */
export const playsGroupName = 'plays';

const playsStagingTable = 'stg_cardcorpus_plays';
const playMembersStagingTable = 'stg_cardcorpus_play_members';
const playFileBatchSize = 8;
const playCopyBatchSize = 1_000;
const playFilePath = /^v1\/plays\/[^/]+\.json$/;

/** Stages the selected play and play member tables from one parse of every play file. */
const playsGroup: CardCorpusSourceGroup = {
  name: playsGroupName,
  async stage(context: GroupStageContext): Promise<Map<string, StageOutcome>> {
    const playsTable = context.tables.find(table => table.name === 'plays');
    const membersTable = context.tables.find(table => table.name === 'play_members');
    const owner = context.tables[0]!;
    const files = context.tree.files
      .filter(file => playFilePath.test(file.path))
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
      for (let index = 0; index < rows.length; index += playCopyBatchSize) {
        await context.control.checkpoint({
          phase:     'stage',
          tableName: table.name,
          batch:     index / playCopyBatchSize,
        });
        const started = performance.now();
        await copyRows(context.connection, table.stagingTable, table.columns, rows.slice(index, index + playCopyBatchSize));
        stageMsByTable.set(
          table.name,
          (stageMsByTable.get(table.name) ?? 0) + Math.max(0, performance.now() - started),
        );
      }
    };

    for (let batchStart = 0; batchStart < files.length; batchStart += playFileBatchSize) {
      const batch = files.slice(batchStart, batchStart + playFileBatchSize);
      const readStarted = performance.now();
      const blobs = await readBlobs(context.repoPath, batch.map(file => file.objectId));
      stats.parseMs += Math.max(0, performance.now() - readStarted);

      const playRows: string[] = [];
      const memberRows: string[] = [];
      for (const file of batch) {
        const blob = blobs.get(file.objectId);
        if (!blob) {
          throw new Error(`无法读取 CardCorpus 重印分组文件 ${file.path}。`);
        }
        stats.fileCount++;
        stats.byteCount += blob.length;

        const parseStarted = performance.now();
        let raw: unknown;
        try {
          raw = JSON.parse(blob.toString('utf8'));
        } catch {
          throw new Error(`CardCorpus 重印分组文件 ${file.path} 无法解析。`);
        }
        let parsed: Play;
        try {
          parsed = playModel.parse(raw);
        } catch (error) {
          throw new Error(`CardCorpus 重印分组文件 ${file.path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
        }
        stats.parseMs += Math.max(0, performance.now() - parseStarted);

        if (playsTable && parsed.cardCount !== parsed.cards.length) {
          context.diagnosticsFor('plays').add('count_mismatch', {
            file:     file.path,
            recordId: 'cardCount',
            reason:   `声明 ${parsed.cardCount} 张卡牌，实际 ${parsed.cards.length} 张。`,
          });
        }

        if (playsTable) {
          playRows.push(csvRow([
            parsed.id,
            parsed.name,
            JSON.stringify(raw),
            hashJson(raw),
          ]));
        }

        for (const member of parsed.cards) {
          if (member.painting) {
            const paintingPath = `v1/paintings/${member.painting.id}.json`;
            if (!context.tree.byPath.has(paintingPath)) {
              throw new Error(`CardCorpus 仓库缺少插画文件 ${paintingPath}。`);
            }
          }
        }

        if (membersTable) {
          for (let position = 0; position < parsed.cards.length; position++) {
            const member = parsed.cards[position]!;
            const reason = await checker.checkCard(member.set, member.id);
            if (reason) {
              context.diagnosticsFor('play_members').add('broken_reference', {
                file:     file.path,
                recordId: `${member.set}/${member.id}`,
                reason,
              });
            }
            memberRows.push(csvRow([
              parsed.id,
              member.set,
              member.id,
              String(position),
              member.basis ?? null,
            ]));
          }
        }

        await context.control.checkpoint({ phase: 'parse', tableName: owner.name, file: file.path });
      }

      if (playsTable) await copyWithTiming(playsTable, playRows);
      if (membersTable) await copyWithTiming(membersTable, memberRows);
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

/** Source table definition for play group snapshots. */
const playsTable: CardCorpusTableDefinition = {
  name:           'plays',
  label:          '重印分组',
  group:          playsGroupName,
  keyColumns:     ['play_id'],
  sourceKeyNames: ['playId'],
  columns:        ['play_id', 'name', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   playsStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, playsStagingTable, `
      play_id text NOT NULL,
      name text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, playsStagingTable, ['play_id'], '重印分组');
  },
};

/** Source table definition for ordered play members, compared by structured fields only. */
const playMembersTable: CardCorpusTableDefinition = {
  name:           'play_members',
  label:          '重印成员',
  group:          playsGroupName,
  keyColumns:     ['play_id', 'set_id', 'card_id'],
  sourceKeyNames: ['playId', 'setId', 'cardId'],
  columns:        ['play_id', 'set_id', 'card_id', 'position', 'basis'],
  stagingTable:   playMembersStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, playMembersStagingTable, `
      play_id text NOT NULL,
      set_id text NOT NULL,
      card_id text NOT NULL,
      position integer NOT NULL,
      basis text
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, playMembersStagingTable, ['play_id', 'set_id', 'card_id'], '重印成员');
  },
};

/** Shared play source group keyed by the group name referenced from table definitions. */
export const playsSourceGroups: ReadonlyMap<string, CardCorpusSourceGroup> = new Map([
  [playsGroupName, playsGroup],
]);

/** Play and play member source tables registered in execution order. */
export const playsTables: readonly CardCorpusTableDefinition[] = [playsTable, playMembersTable];
