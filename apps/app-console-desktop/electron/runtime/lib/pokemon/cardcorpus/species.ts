import { family as familyModel, pokemon as pokemonModel } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/species';
import type { Family, Pokemon } from '@tcg-cards/model/pokemon/schema/data/cardcorpus/species';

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

/** Name of the shared species source group that parses pokemon.json and family files once. */
export const speciesGroupName = 'species';

const speciesStagingTable = 'stg_cardcorpus_species';
const familiesStagingTable = 'stg_cardcorpus_families';
const familyFileBatchSize = 8;
const speciesCopyBatchSize = 1_000;
const familyCopyBatchSize = 1_000;
const familyFilePath = /^v1\/pokemon-families\/[^/]+\.json$/;
const pokemonPath = 'v1/pokemon.json';

/** Builds a stable lookup key for one species form pointer from the fixed species listing. */
function formKey(species: number, id: string): string {
  return `${species}/${id}`;
}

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

/** Stages species and evolution family tables from one parse of pokemon.json and referenced family files. */
const speciesGroup: CardCorpusSourceGroup = {
  name: speciesGroupName,
  async stage(context: GroupStageContext): Promise<Map<string, StageOutcome>> {
    const speciesTable = context.tables.find(table => table.name === 'species');
    const familiesTable = context.tables.find(table => table.name === 'families');
    const owner = context.tables[0]!;
    const stats = { fileCount: 0, byteCount: 0, parseMs: 0 };
    const stageMsByTable = new Map<string, number>();

    const parseFile = async <T>(
      path: string,
      file: { objectId: string },
      parse: (value: unknown) => T,
      label: string,
    ): Promise<{ raw: Record<string, unknown>, parsed: T }> => {
      const readStarted = performance.now();
      const blobs = await readBlobs(context.repoPath, [file.objectId]);
      stats.parseMs += Math.max(0, performance.now() - readStarted);
      const blob = blobs.get(file.objectId);
      if (!blob) {
        throw new Error(`无法读取 CardCorpus ${label} ${path}。`);
      }
      stats.fileCount++;
      stats.byteCount += blob.length;

      const parseStarted = performance.now();
      let raw: unknown;
      try {
        raw = JSON.parse(blob.toString('utf8'));
      } catch {
        throw new Error(`CardCorpus ${label} ${path} 无法解析。`);
      }
      let parsed: T;
      try {
        parsed = parse(raw);
      } catch (error) {
        stats.parseMs += Math.max(0, performance.now() - parseStarted);
        throw new Error(`CardCorpus ${label} ${path} 结构解析失败：${parseErrorReason(error)}`, { cause: error });
      }
      stats.parseMs += Math.max(0, performance.now() - parseStarted);
      await context.control.checkpoint({ phase: 'parse', tableName: owner.name, file: path });
      return { raw: raw as Record<string, unknown>, parsed };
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

    const pokemonFile = context.tree.byPath.get(pokemonPath);
    if (!pokemonFile) {
      throw new Error(`CardCorpus 仓库缺少物种资料文件 ${pokemonPath}。`);
    }
    const readStarted = performance.now();
    const pokemonBlobs = await readBlobs(context.repoPath, [pokemonFile.objectId]);
    stats.parseMs += Math.max(0, performance.now() - readStarted);
    const pokemonBlob = pokemonBlobs.get(pokemonFile.objectId);
    if (!pokemonBlob) {
      throw new Error(`无法读取 CardCorpus 物种资料文件 ${pokemonPath}。`);
    }
    stats.fileCount++;
    stats.byteCount += pokemonBlob.length;

    const pokemonParseStarted = performance.now();
    let rawPokemon: unknown;
    try {
      rawPokemon = JSON.parse(pokemonBlob.toString('utf8'));
    } catch {
      throw new Error(`CardCorpus 物种资料文件 ${pokemonPath} 无法解析。`);
    }
    let parsedPokemon: Pokemon;
    try {
      parsedPokemon = pokemonModel.parse(rawPokemon);
    } catch (error) {
      stats.parseMs += Math.max(0, performance.now() - pokemonParseStarted);
      throw new Error(
        `CardCorpus 物种资料文件 ${pokemonPath} 结构解析失败：${parseErrorReason(error)}`,
        { cause: error },
      );
    }
    stats.parseMs += Math.max(0, performance.now() - pokemonParseStarted);
    await context.control.checkpoint({ phase: 'parse', tableName: owner.name, file: pokemonPath });

    const rawSpeciesList = (rawPokemon as { species?: unknown }).species;
    const rawSpecies = Array.isArray(rawSpeciesList) ? rawSpeciesList as Array<Record<string, unknown>> : [];
    const speciesDexSet = new Set(parsedPokemon.species.map(species => species.dex));
    const formKeys = new Set<string>();
    for (const species of parsedPokemon.species) {
      for (const form of species.forms) {
        formKeys.add(formKey(species.dex, form.id));
      }
    }

    if (speciesTable) {
      if (parsedPokemon.speciesCount !== parsedPokemon.species.length) {
        warnCount(context, 'species', {
          file:     pokemonPath,
          recordId: 'speciesCount',
          reason:   `声明 ${parsedPokemon.speciesCount} 个物种，实际 ${parsedPokemon.species.length} 个。`,
        });
      }
      const actualFormCount = parsedPokemon.species.reduce((sum, species) => sum + species.forms.length, 0);
      if (parsedPokemon.formCount !== actualFormCount) {
        warnCount(context, 'species', {
          file:     pokemonPath,
          recordId: 'formCount',
          reason:   `声明 ${parsedPokemon.formCount} 个形态，实际 ${actualFormCount} 个。`,
        });
      }
      const manifestCounts = context.manifest.counts;
      if (manifestCounts?.speciesCount !== undefined && manifestCounts.speciesCount !== parsedPokemon.species.length) {
        warnCount(context, 'species', {
          file:     'v1/index.json',
          recordId: 'speciesCount',
          reason:   `声明 ${manifestCounts.speciesCount} 个物种，实际 ${parsedPokemon.species.length} 个。`,
        });
      }
      if (manifestCounts?.formCount !== undefined && manifestCounts.formCount !== actualFormCount) {
        warnCount(context, 'species', {
          file:     'v1/index.json',
          recordId: 'formCount',
          reason:   `声明 ${manifestCounts.formCount} 个形态，实际 ${actualFormCount} 个。`,
        });
      }

      const speciesRows: string[] = [];
      for (let index = 0; index < parsedPokemon.species.length; index++) {
        const species = parsedPokemon.species[index]!;
        const rawSpeciesRecord = rawSpecies[index] ?? species;
        speciesRows.push(csvRow([
          String(species.dex),
          species.name,
          String(species.generation),
          species.family.id,
          JSON.stringify(rawSpeciesRecord),
          hashJson(rawSpeciesRecord),
        ]));
      }
      await copyWithTiming(speciesTable, speciesRows, speciesCopyBatchSize);
    }

    const referencedFamilyIds = new Set(parsedPokemon.species.map(species => species.family.id));
    for (const familyId of referencedFamilyIds) {
      const path = `v1/pokemon-families/${familyId}.json`;
      if (!context.tree.byPath.has(path)) {
        throw new Error(`CardCorpus 仓库缺少进化家族文件 ${path}。`);
      }
    }

    const familyFiles = context.tree.files
      .filter(file => familyFilePath.test(file.path))
      .sort((left, right) => left.path.localeCompare(right.path));
    const familyPaths = new Set(familyFiles.map(file => file.path));
    for (const familyId of referencedFamilyIds) {
      familyPaths.add(`v1/pokemon-families/${familyId}.json`);
    }
    const sortedFamilyPaths = [...familyPaths].sort((left, right) => left.localeCompare(right));

    const familiesById = new Map<string, Family>();
    const familyRows: string[] = [];
    let actualTransitionCount = 0;

    for (let batchStart = 0; batchStart < sortedFamilyPaths.length; batchStart += familyFileBatchSize) {
      const batchPaths = sortedFamilyPaths.slice(batchStart, batchStart + familyFileBatchSize);
      for (const path of batchPaths) {
        const file = context.tree.byPath.get(path)!;
        const { raw: rawFamily, parsed: parsedFamily } = await parseFile(
          path,
          file,
          familyModel.parse,
          '进化家族文件',
        );
        familiesById.set(parsedFamily.id, parsedFamily);

        if (familiesTable) {
          actualTransitionCount += parsedFamily.transitions.length;
          for (const entry of parsedFamily.species) {
            if (!speciesDexSet.has(entry.dex)) {
              warnBroken(context, 'families', {
                file:     path,
                recordId: `${parsedFamily.id}/${entry.dex}`,
                reason:   `引用的物种 ${entry.dex} 不在物种资料中。`,
              });
            }
            if (entry.family.id !== parsedFamily.id) {
              warnBroken(context, 'families', {
                file:     path,
                recordId: `${parsedFamily.id}/${entry.dex}`,
                reason:   `引用的进化家族 ${entry.family.id} 与当前家族 ${parsedFamily.id} 不一致。`,
              });
            }
            for (const form of entry.forms) {
              for (const target of form.evolvesInto ?? []) {
                if (!formKeys.has(formKey(target.species, target.id))) {
                  warnBroken(context, 'families', {
                    file:     path,
                    recordId: `${parsedFamily.id}/${entry.dex}/${form.id}`,
                    reason:   `引用的形态 ${target.id} 不在物种 ${target.species} 的形态中。`,
                  });
                }
              }
            }
          }
          for (let index = 0; index < parsedFamily.transitions.length; index++) {
            const transition = parsedFamily.transitions[index]!;
            for (const side of [transition.from, transition.to]) {
              if (!formKeys.has(formKey(side.species, side.id))) {
                warnBroken(context, 'families', {
                  file:     path,
                  recordId: `${parsedFamily.id}/transitions/${index}`,
                  reason:   `引用的形态 ${side.id} 不在物种 ${side.species} 的形态中。`,
                });
              }
            }
          }
          familyRows.push(csvRow([
            parsedFamily.id,
            JSON.stringify(rawFamily),
            hashJson(rawFamily),
          ]));
        }
      }
    }

    if (familiesTable) {
      const actualFamilyCount = sortedFamilyPaths.length;
      if (parsedPokemon.familyCount !== actualFamilyCount) {
        warnCount(context, 'families', {
          file:     pokemonPath,
          recordId: 'familyCount',
          reason:   `声明 ${parsedPokemon.familyCount} 个进化家族，实际 ${actualFamilyCount} 个。`,
        });
      }
      if (parsedPokemon.transitionCount !== actualTransitionCount) {
        warnCount(context, 'families', {
          file:     pokemonPath,
          recordId: 'transitionCount',
          reason:   `声明 ${parsedPokemon.transitionCount} 条形态转换，实际 ${actualTransitionCount} 条。`,
        });
      }
      const manifestCounts = context.manifest.counts;
      if (manifestCounts?.familyCount !== undefined && manifestCounts.familyCount !== actualFamilyCount) {
        warnCount(context, 'families', {
          file:     'v1/index.json',
          recordId: 'familyCount',
          reason:   `声明 ${manifestCounts.familyCount} 个进化家族，实际 ${actualFamilyCount} 个。`,
        });
      }
      if (manifestCounts?.transitionCount !== undefined && manifestCounts.transitionCount !== actualTransitionCount) {
        warnCount(context, 'families', {
          file:     'v1/index.json',
          recordId: 'transitionCount',
          reason:   `声明 ${manifestCounts.transitionCount} 条形态转换，实际 ${actualTransitionCount} 条。`,
        });
      }
      await copyWithTiming(familiesTable, familyRows, familyCopyBatchSize);
    }

    if (speciesTable) {
      const declaredCatalogs = context.manifest.catalogs
        ? new Set(context.manifest.catalogs.map(catalog => catalog.id))
        : null;
      for (const species of parsedPokemon.species) {
        const family = familiesById.get(species.family.id);
        if (!family) {
          warnBroken(context, 'species', {
            file:     pokemonPath,
            recordId: String(species.dex),
            reason:   `引用的进化家族 ${species.family.id} 不存在。`,
          });
        } else if (!family.species.some(entry => entry.dex === species.dex)) {
          warnBroken(context, 'species', {
            file:     pokemonPath,
            recordId: String(species.dex),
            reason:   `引用的进化家族 ${species.family.id} 不包含物种 ${species.dex}。`,
          });
        }
        if (declaredCatalogs) {
          for (const catalog of species.catalogs ?? []) {
            if (!declaredCatalogs.has(catalog)) {
              warnBroken(context, 'species', {
                file:     pokemonPath,
                recordId: String(species.dex),
                reason:   `引用的系列目录 ${catalog} 不在清单中。`,
              });
            }
          }
        }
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

/** Source table definition for species snapshots keyed by the numeric National Pokédex number. */
const speciesTable: CardCorpusTableDefinition = {
  name:           'species',
  label:          '物种',
  group:          speciesGroupName,
  keyColumns:     ['dex'],
  sourceKeyNames: ['dex'],
  columns:        ['dex', 'name', 'generation', 'family_id', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   speciesStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, speciesStagingTable, `
      dex integer NOT NULL,
      name text NOT NULL,
      generation integer NOT NULL,
      family_id text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, speciesStagingTable, ['dex'], '物种');
  },
};

/** Source table definition for evolution family snapshots including their transition graph. */
const familiesTable: CardCorpusTableDefinition = {
  name:           'families',
  label:          '进化家族',
  group:          speciesGroupName,
  keyColumns:     ['family_id'],
  sourceKeyNames: ['familyId'],
  columns:        ['family_id', 'data', 'hash'],
  hashColumn:     'hash',
  stagingTable:   familiesStagingTable,
  createStaging(connection: ImportConnection) {
    return recreateStagingTable(connection, familiesStagingTable, `
      family_id text NOT NULL,
      data jsonb NOT NULL,
      hash text NOT NULL
    `);
  },
  validate(context: TableValidationContext) {
    return assertUniqueKeys(context.connection, familiesStagingTable, ['family_id'], '进化家族');
  },
};

/** Shared species source group keyed by the group name referenced from table definitions. */
export const speciesSourceGroups: ReadonlyMap<string, CardCorpusSourceGroup> = new Map([
  [speciesGroupName, speciesGroup],
]);

/** Species and evolution family source tables registered in execution order. */
export const speciesTables: readonly CardCorpusTableDefinition[] = [speciesTable, familiesTable];
