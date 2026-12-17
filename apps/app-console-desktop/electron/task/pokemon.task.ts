import { cardCorpusImporterVersion, cardCorpusImportTaskType } from '../runtime/lib/pokemon/cardcorpus/constants';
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
