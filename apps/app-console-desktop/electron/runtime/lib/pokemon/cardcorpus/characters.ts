import { characters as charactersModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/character';
import type { Characters } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/character';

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

const charactersPath = 'v1/characters.json';
const charactersStagingTable = 'stg_cardcorpus_characters';
const characterCopyBatchSize = 1_000;

/** Stages one character listing entry from its raw source object. */
function characterRow(character: {
  id:   string;
  name: string;
}, rawCharacter: Record<string, unknown>): string {
  return csvRow([
    character.id,
    character.name,
    JSON.stringify(rawCharacter),
    hashJson(rawCharacter),
  ]);
}

/** Source table definition for character profiles keyed by source character id, excluding card summary lists. */
const charactersTable: CardCorpusTableDefinition = {
  name:           'characters',
  label:          '人物',
  keyColumns:     ['character_id'],
  sourceKeyNames: ['characterId'],
  columns:        ['character_id', 'name', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   charactersStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, charactersStagingTable, `
      character_id text NOT NULL,
      name text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  async stage(context: TableStageContext): Promise<StageOutcome> {
    const file = context.tree.byPath.get(charactersPath);
    if (!file) {
      throw new Error(`CardCorpus 仓库缺少人物资料文件 ${charactersPath}。`);
    }

    const readStarted = performance.now();
    const blobs = await readBlobs(context.repoPath, [file.objectId]);
    const readMs = Math.max(0, performance.now() - readStarted);
    const blob = blobs.get(file.objectId);
    if (!blob) {
      throw new Error(`无法读取 CardCorpus 人物资料文件 ${charactersPath}。`);
    }

    const parseStarted = performance.now();
    let raw: unknown;
    try {
      raw = JSON.parse(blob.toString('utf8'));
    } catch {
      throw new Error(`CardCorpus 人物资料文件 ${charactersPath} 无法解析。`);
    }
    let parsed: Characters;
    try {
      parsed = charactersModel.parse(raw);
    } catch (error) {
      throw new Error(
        `CardCorpus 人物资料文件 ${charactersPath} 结构解析失败：${parseErrorReason(error)}`,
        { cause: error },
      );
    }
    const parseMs = readMs + Math.max(0, performance.now() - parseStarted);

    if (parsed.characterCount !== parsed.characters.length) {
      context.diagnostics.add('count_mismatch', {
        file:     charactersPath,
        recordId: 'characterCount',
        reason:   `声明 ${parsed.characterCount} 位人物，实际 ${parsed.characters.length} 位。`,
      });
    }
    const manifestCount = context.manifest.counts?.characterCount;
    if (manifestCount !== undefined && manifestCount !== parsed.characters.length) {
      context.diagnostics.add('count_mismatch', {
        file:     'v1/index.json',
        recordId: 'characterCount',
        reason:   `声明 ${manifestCount} 位人物，实际 ${parsed.characters.length} 位。`,
      });
    }

    const declaredCatalogs = context.manifest.catalogs
      ? new Set(context.manifest.catalogs.map(catalog => catalog.id))
      : null;
    if (declaredCatalogs) {
      for (const character of parsed.characters) {
        for (const catalog of character.catalogs ?? []) {
          if (!declaredCatalogs.has(catalog)) {
            context.diagnostics.add('broken_reference', {
              file:     charactersPath,
              recordId: character.id,
              reason:   `引用的系列目录 ${catalog} 不在清单中。`,
            });
          }
        }
      }
    }

    const rawCharacters = (raw as { characters?: unknown }).characters;
    const rawList = Array.isArray(rawCharacters) ? rawCharacters as Array<Record<string, unknown>> : [];
    const rows = parsed.characters.map((character, index) => (
      characterRow(character, rawList[index] ?? character)
    ));

    let stageMs = 0;
    for (let index = 0; index < rows.length; index += characterCopyBatchSize) {
      await context.control.checkpoint({
        phase:     'stage',
        tableName: charactersTable.name,
        batch:     index / characterCopyBatchSize,
      });
      const started = performance.now();
      await copyRows(
        context.connection,
        charactersStagingTable,
        charactersTable.columns,
        rows.slice(index, index + characterCopyBatchSize),
      );
      stageMs += Math.max(0, performance.now() - started);
    }
    await context.control.checkpoint({ phase: 'parse', tableName: charactersTable.name, file: charactersPath });

    return {
      fileCount: 1,
      byteCount: blob.length,
      parseMs:   Math.max(0, Math.round(parseMs)),
      stageMs:   Math.max(0, Math.round(stageMs)),
    };
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, charactersStagingTable, ['character_id'], '人物');
  },
};

/** Character source tables registered in execution order. */
export const charactersTables: readonly CardCorpusTableDefinition[] = [charactersTable];
