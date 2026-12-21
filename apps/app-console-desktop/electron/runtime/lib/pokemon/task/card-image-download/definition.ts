import { downloadScope as downloadScopeSchema } from '@tcg-cards/model/pokemon/card-image';

import { getLocalDb } from '../../../local-db';
import {
  createDownloadItemPersistence,
  readCardImageDownloadPlan,
  readCardImageDownloadSettings,
} from '../../card-image/download';
import { normalizeDownloadScope, type DownloadPlan } from '../../card-image/download-plan';
import { parseDownloadProgressToken } from '../../card-image/download-progress';
import { executeDownloadPlan } from '../../card-image/download-runner';
import { readAvailableBytes } from '../../card-image/disk';
import { prepareCardImageRoot, resolvePokemonCardImageRoot } from '../../card-image/paths';
import { createCardImageRepository } from '../../card-image/repository';
import { readCardCorpusPictureTemplate } from '../../card-image/workspace';
import type { TaskDefinition } from '../../../../../task/registry';

/** Desktop task that downloads selected Pokémon card images with durable progress. */
export const cardImageDownloadTaskDefinition: TaskDefinition = {
  stages(params) {
    const scope = normalizeDownloadScope(downloadScopeSchema.parse(params));
    let preparedPlan: DownloadPlan | null = null;

    return [{
      key:          'download',
      label:        '下载卡图',
      total:        null,
      progressMode: 'bounded',
      resumeMode:   'durable',
      async prepare(context) {
        const db = getLocalDb();
        const plan = await readCardImageDownloadPlan(db, scope);
        preparedPlan = plan;

        // Restored item rows and the saved token both count toward the original
        // pipeline total so resumed progress never exceeds the displayed total.
        const restored = parseDownloadProgressToken(context.resume?.token);
        const states = await createDownloadItemPersistence(db, context.taskRunId).listItemStates();
        const processedCount = [...states.values()].filter(state => state.status !== 'pending').length;
        const total = Math.max(
          restored?.total ?? 0,
          restored?.processed ?? 0,
          states.size,
          processedCount,
          plan.sourceIds.length,
        );
        return { total };
      },
      async run(context) {
        const db = getLocalDb();
        const plan = preparedPlan ?? await readCardImageDownloadPlan(db, scope);
        preparedPlan = null;
        const settings = await readCardImageDownloadSettings(db);

        const imageRoot = resolvePokemonCardImageRoot();
        if (!imageRoot) {
          throw new Error('请先在宝可梦设置的图片目录中选择本地保存位置。');
        }
        const template = await readCardCorpusPictureTemplate(db);
        if (!template) {
          throw new Error('请先完成 CardCorpus 数据导入以获取图片地址。');
        }
        await prepareCardImageRoot(imageRoot);

        const restored = parseDownloadProgressToken(context.resume?.token);
        const result = await executeDownloadPlan({
          plan,
          imageRoot,
          template,
          repository:   createCardImageRepository(db),
          persistence:  createDownloadItemPersistence(db, context.taskRunId),
          concurrency:  settings.concurrency,
          timeoutMs:    settings.timeoutMs,
          maxRetries:   settings.maxRetries,
          reserveBytes: settings.reserveBytes,
          diskProbe:    () => readAvailableBytes(imageRoot),
          token:        restored,
          checkpoint:   (token, progress) => context.checkpoint(
            token as unknown as Record<string, unknown>,
            progress,
          ),
        });
        await context.saveResult(result as unknown as Record<string, unknown>);
      },
    }];
  },
};
