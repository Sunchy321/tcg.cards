import {
  cardImageDownloadTaskType,
  cardImageDownloadTaskVersion,
} from '../runtime/lib/pokemon/card-image/constants';
import { cardCorpusImporterVersion, cardCorpusImportTaskType } from '../runtime/lib/pokemon/cardcorpus/constants';
import { pokemonProjectionTaskType, pokemonProjectorVersion } from '../runtime/lib/pokemon/projection/constants';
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
  supportsResume: false,
  scope:          () => ({ type: 'pokemon_card_image_download', key: 'global', snapshot: {} }),
  async load() {
    return {
      default: (await import('../runtime/lib/pokemon/task/card-image-download/definition')).cardImageDownloadTaskDefinition,
    };
  },
});
