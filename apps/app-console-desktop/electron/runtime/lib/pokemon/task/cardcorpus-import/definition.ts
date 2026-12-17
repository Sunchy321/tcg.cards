import { getLocalDb } from '../../../hearthstone/hsdata-local-db';
import { resolvePath } from '../../../game-paths';
import { runCardCorpusImport } from '../../cardcorpus/import';
import { selectedCardCorpusTables } from '../../cardcorpus/tables';
import type { TaskDefinition } from '../../../../../task/registry';

/** Desktop task that imports or previews CardCorpus source tables from a fixed commit. */
export const cardCorpusImportTaskDefinition: TaskDefinition = {
  stages(params) {
    const total = selectedCardCorpusTables(params).length;
    return [{
      key:          'import',
      label:        '导入资料',
      total,
      progressMode: 'bounded',
      resumeMode:   'none',
      prepare:      () => ({ total }),
      async run(context) {
        const rootPath = resolvePath('pokemon.data');
        if (!rootPath) {
          throw new Error('请先在宝可梦游戏设置中选择资料根目录。');
        }
        const result = await runCardCorpusImport({
          db:        getLocalDb(),
          rootPath,
          taskRunId: context.taskRunId,
          params:    context.params,
          control:   {
            checkpoint: token => context.checkpoint(token ?? {}),
            progress:   update => context.progress(update),
          },
        });
        await context.saveResult(result as unknown as Record<string, unknown>);
      },
    }];
  },
};
