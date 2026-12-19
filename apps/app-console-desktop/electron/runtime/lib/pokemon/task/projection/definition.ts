import { getLocalDb } from '../../../hearthstone/hsdata-local-db';
import type { TaskDefinition } from '../../../../../task/registry';
import { ProjectionDriftBlockedError, runPokemonProjection } from '../../projection/run';

/** Desktop task that previews or executes the local Pokémon domain projection. */
export const pokemonProjectionTaskDefinition: TaskDefinition = {
  stages(params) {
    return [{
      key:          'project',
      label:        '生成卡牌、印刷、系列与物种资料',
      total:        3,
      progressMode: 'bounded',
      resumeMode:   'none',
      prepare:      () => ({ total: 3 }),
      async run(context) {
        try {
          const result = await runPokemonProjection({
            db:         getLocalDb(),
            taskRunId:  context.taskRunId,
            dryRun:     params.dryRun === true,
            onProgress: update => context.progress(update),
          });
          await context.saveResult(result as unknown as Record<string, unknown>);
        } catch (error) {
          if (error instanceof ProjectionDriftBlockedError) {
            await context.saveResult(error.result as unknown as Record<string, unknown>);
          }
          throw error;
        }
      },
    }];
  },
};
