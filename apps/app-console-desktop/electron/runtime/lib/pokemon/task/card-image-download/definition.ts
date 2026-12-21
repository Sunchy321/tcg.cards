import { downloadScope as downloadScopeSchema } from '@tcg-cards/model/pokemon/card-image';

import { getLocalDb } from '../../../local-db';
import { createDownloadItemPersistence, readCardImageDownloadPlan } from '../../card-image/download';
import { normalizeDownloadScope, type DownloadPlan } from '../../card-image/download-plan';
import { executeDownloadPlan } from '../../card-image/download-runner';
import { prepareCardImageRoot, resolvePokemonCardImageRoot } from '../../card-image/paths';
import { createCardImageRepository } from '../../card-image/repository';
import { readCardCorpusPictureTemplate } from '../../card-image/workspace';
import type { TaskDefinition } from '../../../../../task/registry';

/** Desktop task that downloads selected Pokémon card images and binds their targets. */
export const cardImageDownloadTaskDefinition: TaskDefinition = {
  stages(params) {
    const scope = normalizeDownloadScope(downloadScopeSchema.parse(params));
    let preparedPlan: DownloadPlan | null = null;

    return [{
      key:          'download',
      label:        '下载卡图',
      total:        null,
      progressMode: 'bounded',
      resumeMode:   'none',
      async prepare() {
        preparedPlan = await readCardImageDownloadPlan(getLocalDb(), scope);
        return { total: preparedPlan.sourceIds.length };
      },
      async run(context) {
        const db = getLocalDb();
        const plan = preparedPlan ?? await readCardImageDownloadPlan(db, scope);
        preparedPlan = null;

        const imageRoot = resolvePokemonCardImageRoot();
        if (!imageRoot) {
          throw new Error('请先在宝可梦设置的图片目录中选择本地保存位置。');
        }
        const template = await readCardCorpusPictureTemplate(db);
        if (!template) {
          throw new Error('请先完成 CardCorpus 数据导入以获取图片地址。');
        }
        await prepareCardImageRoot(imageRoot);

        const result = await executeDownloadPlan({
          plan,
          imageRoot,
          template,
          repository:  createCardImageRepository(db),
          persistence: createDownloadItemPersistence(db, context.taskRunId),
          onProgress:  async done => {
            await context.progress(done);
          },
        });
        await context.saveResult(result as unknown as Record<string, unknown>);
      },
    }];
  },
};
