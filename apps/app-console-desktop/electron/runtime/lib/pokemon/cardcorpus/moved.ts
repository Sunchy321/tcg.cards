import { moved as movedModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/moved';
import type { MovedAddress, MovedEntry, Moved } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/moved';

import { canonicalJson, hashJson } from './canonical';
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

const movedStagingTable = 'stg_cardcorpus_moved';
const movedPath = 'v1/moved.json';
const movedCopyBatchSize = 1_000;

/** Builds one stable primary key for a retired source address. */
function addressKey(pointer: MovedAddress): string {
  return canonicalJson([pointer.$kind, pointer.set ?? null, pointer.card ?? null, pointer.id]);
}

/** Formats a source address for diagnostics without exposing delimiter-heavy keys. */
function addressLabel(pointer: MovedAddress): string {
  return `${pointer.$kind}:${[pointer.set, pointer.card, pointer.id].filter(Boolean).join('/')}`;
}

/** Returns the single target of a merge or move declaration, if present. */
function singleTarget(entry: MovedEntry): MovedAddress | null {
  return entry.merged ?? entry.moved ?? null;
}

/** Lists every successor declared by one retired address entry. */
function entryTargets(entry: MovedEntry): MovedAddress[] {
  if (entry.merged) return [entry.merged];
  if (entry.moved) return [entry.moved];
  if (entry.split) return entry.split;
  return [];
}

/** Stages retired source addresses and their merge, move, split or removal declarations. */
const movedTable: CardCorpusTableDefinition = {
  name:           'moved',
  label:          '地址变更',
  keyColumns:     ['address_key'],
  sourceKeyNames: ['addressKey'],
  columns:        [
    'address_key',
    'kind',
    'set_id',
    'card_id',
    'address_id',
    'declaration',
    'target_kind',
    'target_set_id',
    'target_card_id',
    'target_address_id',
    'targets',
    'data',
    'hash',
  ],
  hashColumn:   'hash',
  stagingTable: movedStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, movedStagingTable, `
      address_key text NOT NULL,
      kind text NOT NULL,
      set_id text,
      card_id text,
      address_id text NOT NULL,
      declaration text NOT NULL,
      target_kind text,
      target_set_id text,
      target_card_id text,
      target_address_id text,
      targets jsonb NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  async stage(context: TableStageContext): Promise<StageOutcome> {
    const stats = { fileCount: 0, byteCount: 0, parseMs: 0 };
    let stageMs = 0;
    const checker = createCardReferenceChecker({
      repoPath:  context.repoPath,
      tree:      context.tree,
      manifest:  context.manifest,
      control:   context.control,
      stats,
      tableName: movedTable.name,
    });

    const file = context.tree.byPath.get(movedPath);
    if (!file) {
      throw new Error(`CardCorpus 仓库缺少地址变更文件 ${movedPath}。`);
    }
    const readStarted = performance.now();
    const blobs = await readBlobs(context.repoPath, [file.objectId]);
    stats.parseMs += Math.max(0, performance.now() - readStarted);
    const blob = blobs.get(file.objectId);
    if (!blob) {
      throw new Error(`无法读取 CardCorpus 地址变更文件 ${movedPath}。`);
    }
    stats.fileCount++;
    stats.byteCount += blob.length;

    const parseStarted = performance.now();
    let raw: unknown;
    try {
      raw = JSON.parse(blob.toString('utf8'));
    } catch {
      throw new Error(`CardCorpus 地址变更文件 ${movedPath} 无法解析。`);
    }
    let parsed: Moved;
    try {
      parsed = movedModel.parse(raw);
    } catch (error) {
      stats.parseMs += Math.max(0, performance.now() - parseStarted);
      throw new Error(
        `CardCorpus 地址变更文件 ${movedPath} 结构解析失败：${parseErrorReason(error)}`,
        { cause: error },
      );
    }
    stats.parseMs += Math.max(0, performance.now() - parseStarted);

    const rawEntries = (raw as { moved?: unknown }).moved;
    const rawList = Array.isArray(rawEntries) ? rawEntries as Array<Record<string, unknown>> : [];
    const rows: string[] = [];

    const checkTarget = async (pointer: MovedAddress): Promise<string | null> => {
      if (pointer.$kind === 'catalog') return checker.checkCatalog(pointer.id);
      if (pointer.$kind === 'set') return checker.checkSet(pointer.id);
      if (pointer.$kind === 'card') {
        return pointer.set ? checker.checkCard(pointer.set, pointer.id) : '地址指针缺少所属系列。';
      }
      if (pointer.$kind === 'variant') {
        return pointer.set && pointer.card
          ? checker.checkCard(pointer.set, pointer.card)
          : '地址指针缺少所属系列或卡牌。';
      }
      if (pointer.set && pointer.card) {
        return checker.checkCard(pointer.set, pointer.card);
      }
      return null;
    };

    for (let index = 0; index < parsed.moved.length; index++) {
      const entry = parsed.moved[index]!;
      const rawEntry = rawList[index] ?? entry as unknown as Record<string, unknown>;
      const declaration = entry.merged
        ? 'merged'
        : entry.moved
          ? 'moved'
          : entry.split
            ? 'split'
            : 'removed';
      const target = singleTarget(entry);
      const targetKind = target?.$kind ?? null;
      const targetSetId = target?.set ?? null;
      const targetCardId = target?.card ?? null;
      const targetAddressId = target?.id ?? null;
      let rawTargets: unknown[];
      if (declaration === 'merged') {
        rawTargets = [rawEntry.merged];
      } else if (declaration === 'moved') {
        rawTargets = [rawEntry.moved];
      } else if (declaration === 'split') {
        rawTargets = arrayOrFallback(rawEntry.split, entry.split ?? []);
      } else {
        rawTargets = [];
      }

      const from = entry.from;
      for (const pointer of entryTargets(entry)) {
        const reason = await checkTarget(pointer);
        if (reason) {
          context.diagnostics.add('broken_reference', {
            file:     movedPath,
            recordId: addressLabel(from),
            reason,
          });
        }
      }

      rows.push(csvRow([
        addressKey(from),
        from.$kind,
        from.set ?? null,
        from.card ?? null,
        from.id,
        declaration,
        targetKind,
        targetSetId,
        targetCardId,
        targetAddressId,
        JSON.stringify(rawTargets),
        JSON.stringify(rawEntry),
        hashJson(rawEntry),
      ]));
    }

    for (let index = 0; index < rows.length; index += movedCopyBatchSize) {
      await context.control.checkpoint({
        phase:     'stage',
        tableName: movedTable.name,
        batch:     index / movedCopyBatchSize,
      });
      const started = performance.now();
      await copyRows(
        context.connection,
        movedStagingTable,
        movedTable.columns,
        rows.slice(index, index + movedCopyBatchSize),
      );
      stageMs += Math.max(0, performance.now() - started);
    }
    await context.control.checkpoint({ phase: 'parse', tableName: movedTable.name, file: movedPath });

    return {
      fileCount: stats.fileCount,
      byteCount: stats.byteCount,
      parseMs:   Math.max(0, Math.round(stats.parseMs)),
      stageMs:   Math.max(0, Math.round(stageMs)),
    };
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, movedStagingTable, ['address_key'], '地址变更');
  },
};

/** Returns an array from the raw source value or a typed fallback. */
function arrayOrFallback(value: unknown, fallback: readonly unknown[]): unknown[] {
  return Array.isArray(value) ? value : [...fallback];
}

/** Retired address source tables registered in execution order. */
export const movedTables: readonly CardCorpusTableDefinition[] = [movedTable];
