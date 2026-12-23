import {
  cardImageDownloadTaskType,
  cardImageDownloadTaskVersion,
} from '../runtime/lib/pokemon/card-image/constants';
import { cardCorpusImporterVersion, cardCorpusImportTaskType } from '../runtime/lib/pokemon/cardcorpus/constants';
import { pokemonProjectionTaskType, pokemonProjectorVersion } from '../runtime/lib/pokemon/projection/constants';
import { publishPokemonData } from '../runtime/lib/pokemon/publish';
import { pokemonPublishSteps, type PokemonPublishStep } from '../runtime/lib/pokemon/publish-progress';
import { requirePokemonPublishTarget } from '../runtime/lib/pokemon/publish-target';
import { publicationTask } from './publication';
import { registerTask } from './registry';

registerTask({
  taskType:       cardCorpusImportTaskType,
  label:          'CardCorpus 导入',
  version:        cardCorpusImporterVersion,
  supportsResume: false,
  scope:          () => ({ type: 'pokemon_cardcorpus_import', key: 'global', snapshot: {} }),
  async load() {
    return { default: (await import('../runtime/lib/pokemon/task/cardcorpus-import/definition')).cardCorpusImportTaskDefinition };
  },
});

registerTask({
  taskType:       pokemonProjectionTaskType,
  label:          '宝可梦数据投影',
  version:        pokemonProjectorVersion,
  supportsResume: false,
  scope:          () => ({ type: 'pokemon_projection', key: 'global', snapshot: {} }),
  async load() {
    return { default: (await import('../runtime/lib/pokemon/task/projection/definition')).pokemonProjectionTaskDefinition };
  },
});

registerTask({
  taskType:       cardImageDownloadTaskType,
  label:          '宝可梦卡图下载',
  version:        cardImageDownloadTaskVersion,
  supportsResume: true,
  scope:          () => ({ type: 'pokemon_card_image_download', key: 'global', snapshot: {} }),
  async load() {
    return {
      default: (await import('../runtime/lib/pokemon/task/card-image-download/definition')).cardImageDownloadTaskDefinition,
    };
  },
});

/** Reads one string launch parameter without exposing the rest of the task payload. */
function text(params: Record<string, unknown>, key: string) {
  return typeof params[key] === 'string' ? params[key] as string : '';
}

registerTask({
  taskType:            'pokemon_publish',
  label:               '宝可梦卡牌数据发布',
  version:             '2026-12-23:v1',
  supportsResume:      true,
  admission:           { game: 'pokemon', connection: 'direct' },
  publishConfirmation: params => ({ target: text(params, 'target'), scope: '全部宝可梦卡牌数据' }),
  scope:               params => ({
    type:     'publish_stream',
    key:      `pokemon:${text(params, 'target')}`,
    snapshot: { game: 'pokemon', target: text(params, 'target') },
  }),
  async load() {
    return {
      default: publicationTask<PokemonPublishStep>(
        () => ['prepare', 'publish', 'verify'],
        pokemonPublishSteps,
        async (context, onProgress) => ({
          ...await publishPokemonData({
            operatorUserId: typeof context.params.operatorUserId === 'string' ? context.params.operatorUserId : undefined,
            target:         requirePokemonPublishTarget(text(context.params, 'target'), text(context.params, 'targetFingerprint')).target,
            onProgress,
          }),
        }),
        'durable',
      ),
    };
  },
});

registerTask({
  taskType:            'pokemon_search_d1_publish',
  label:               '宝可梦搜索数据发布（远程搜索库）',
  version:             '2026-12-23:v1',
  supportsResume:      true,
  admission:           { game: 'pokemon', connection: 'direct' },
  publishConfirmation: params => ({ target: text(params, 'target') || 'production', scope: '搜索数据' }),
  scope:               () => ({ type: 'search_d1_publish', key: 'pokemon', snapshot: { game: 'pokemon' } }),
  async load() {
    return {
      default: (await import('../runtime/lib/search-publication/pokemon-task')).createPokemonSearchPublishTask(),
    };
  },
});

registerTask({
  taskType:       'pokemon_search_sqlite_export',
  label:          '宝可梦搜索数据导出',
  version:        '2026-12-23:v1',
  supportsResume: false,
  scope:          () => ({ type: 'search_sqlite_export', key: 'pokemon', snapshot: { game: 'pokemon' } }),
  async load() {
    return {
      default: (await import('../runtime/lib/search-publication/export-task')).createSearchExportTask('pokemon', false),
    };
  },
});
