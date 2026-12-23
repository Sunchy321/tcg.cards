import { writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { locale as hearthstoneLocale } from '@tcg-cards/model/hearthstone/schema/basic';
import { locale as magicLocale } from '@tcg-cards/model/magic/schema/basic';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import type { SearchPublicationGame } from '@tcg-cards/model/search/publication';

import type { TaskDefinition, TaskStageDefinition } from '../../../task/registry';
import { createSearchD1PublicationTask } from './d1-task';
import { createSearchSqliteExportStage } from './export-stage';
import { createSearchPublicationTask } from './task';
import { HEARTHSTONE_PUBLISH_ROWS } from './export-files';

/** Creates the export stage and optionally loads its completed files into D1. */
export function createSearchExportTask(
  game: SearchPublicationGame,
  publish: boolean,
  loadMagicFtsSql = async () => {
    const ddl = await import('virtual:desktop-search-export-ddl');
    return game === 'yugioh'
      ? ddl.yugiohFtsSql
      : game === 'pokemon'
        ? ddl.pokemonFtsSql
        : ddl.magicFtsSql;
  },
): TaskDefinition {
  const remote = publish ? createSearchD1PublicationTask(game, loadMagicFtsSql) : null;

  const packages = publish ? createSearchPublicationTask(game, true) : null;

  return {
    async stages(params) {
      if (remote && params.exportFromLocal !== true) {
        const { game, directory, target } = params;
        return remote.stages({ game, directory, target });
      }
      if (params.game !== game || typeof params.directory !== 'string' || !isAbsolute(params.directory)) {
        throw new Error('请先配置有效的搜索数据导出目录。');
      }
      const directory = params.directory;
      const updateD1 = publish && (params.uploadToR2 !== true || params.updateD1 !== false);
      const locales = game === 'magic'
        ? magicLocale.options
        : game === 'hearthstone'
          ? hearthstoneLocale.options
          : game === 'pokemon'
            ? pokemonLocale.options
            : yugiohLocale.options;
      const exportStage: TaskStageDefinition = createSearchSqliteExportStage({
        directory,
        locales,
        loadDdl: async () => {
          const { default: ddl } = await import('virtual:desktop-search-export-ddl');
          return game === 'magic'
            ? ddl.magic
            : game === 'hearthstone'
              ? ddl.hearthstone
              : game === 'yugioh'
                ? ddl.yugioh
                : ddl.pokemon;
        },
        exportTo: async ({ connection, temporary, ddl, onFileWritten }) => {
          if (game === 'magic') {
            const { exportMagicSearch } = await import('./export-magic');
            await exportMagicSearch(connection, temporary, locales, ddl, onFileWritten);
          } else if (game === 'hearthstone') {
            const { exportHearthstoneSearch } = await import('./export-hearthstone');
            await exportHearthstoneSearch(
              connection,
              temporary,
              locales,
              ddl,
              updateD1
                ? async rows => {
                  await writeFile(join(temporary, HEARTHSTONE_PUBLISH_ROWS), JSON.stringify(rows));
                }
                : undefined,
              onFileWritten,
            );
          } else if (game === 'pokemon') {
            const { exportPokemonSearch } = await import('./export-pokemon');
            await exportPokemonSearch(connection, temporary, locales, ddl, onFileWritten);
          } else {
            const { exportYugiohSearch } = await import('./export-yugioh');
            await exportYugiohSearch(connection, temporary, locales, ddl, onFileWritten);
          }
        },
      });
      if (!remote) return [exportStage];

      const stages = [exportStage];
      if (updateD1) {
        let stage: TaskStageDefinition | undefined;
        stages.push({
          key:          'publish_search_d1',
          label:        '更新远程搜索库（D1）',
          total:        null,
          progressMode: 'bounded',
          resumeMode:   'durable',
          async prepare(context) {
            [stage] = await remote.stages({
              game,
              target:          params.target,
              directory:       join(directory, context.taskRunId),
              exportFromLocal: true,
            });
            return stage!.prepare!(context);
          },
          async run(context) {
            await stage!.run(context);
          },
        });
      }
      // Existing runs have a persisted two-stage plan and continue using it.
      if (params.uploadToR2 === true && packages) {
        let upload: TaskStageDefinition | undefined;
        stages.push({
          key:          'publish_search_packages',
          label:        '上传搜索数据包（R2）',
          total:        null,
          progressMode: 'bounded',
          resumeMode:   'durable',
          async prepare(context) {
            [upload] = await packages.stages({
              game,
              target:    params.target,
              directory: join(directory, context.taskRunId),
            });
            return { total: upload!.total };
          },
          async run(context) {
            await upload!.run(context);
          },
        });
      }
      return stages;
    },
    result: remote?.result,
    cleanup(taskRunId) {
      remote?.cleanup?.(taskRunId);
      packages?.cleanup?.(taskRunId);
    },
  };
}
