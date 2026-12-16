import { z } from 'zod';

import { createDefinition } from '#task/definition';
import type { Game } from '@tcg-cards/model/legality/config';
import { poolComparisonReport } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import { missingDerivationRelation } from '@tcg-cards/model/hearthstone/schema/legality';

import { getLocalDb } from '../../hearthstone/hsdata-local-db';
import { rebuildHearthstoneSearchData } from '../../hearthstone/search-data';
import { rebuildYugiohSearchData } from '../../yugioh/search-data';
import {
  finishLegalityRun,
  prepareLegalityRun,
  processLegalityPage,
  type LegalityCursor,
  type LegalityRun,
} from '../database';

/** Identifies the Magic full availability calculation task. */
export const magicLegalityTaskType = 'magic_legality_compute';

/** Identifies the Hearthstone full availability calculation task. */
export const hearthstoneLegalityTaskType = 'hearthstone_legality_compute';

/** Identifies the Yu-Gi-Oh! full availability calculation task. */
export const yugiohLegalityTaskType = 'yugioh_legality_compute';

const scope = z.strictObject({ game: z.enum(['magic', 'hearthstone', 'yugioh']) });
const input = z.strictObject({});
const fallbackWarning = z.strictObject({
  cardId:     z.string(),
  cardName:   z.string(),
  formatId:   z.string(),
  formatName: z.string(),
});
const fallbackCount = z.strictObject({
  formatId:   z.string(),
  formatName: z.string(),
  type:       z.string(),
  count:      z.number().int().nonnegative(),
});
const comparisonDifference = z.strictObject({
  cardId:         z.string(),
  cardName:       z.string(),
  formatId:       z.string(),
  formatName:     z.string(),
  computedStatus: z.string(),
  scryfallStatus: z.string(),
});
const comparison = z.strictObject({
  covered:    z.number().int().nonnegative(),
  missing:    z.number().int().nonnegative(),
  same:       z.number().int().nonnegative(),
  explained:  z.array(comparisonDifference),
  unresolved: z.array(comparisonDifference),
});
const pennyList = z.strictObject({
  fileName:       z.string(),
  unmatchedCount: z.number().int().nonnegative(),
}).nullable().optional();
const output = z.strictObject({
  cardsComputed:              z.number().int().nonnegative(),
  printsComputed:             z.number().int().nonnegative(),
  cardsChanged:               z.number().int().nonnegative(),
  printsChanged:              z.number().int().nonnegative(),
  elapsedMs:                  z.number().int().nonnegative(),
  databaseCalls:              z.number().int().nonnegative(),
  missingReleases:            z.array(fallbackWarning.pick({ cardId: true, cardName: true })).optional(),
  fallbackWarnings:           z.array(fallbackWarning),
  fallbackCounts:             z.array(fallbackCount),
  unusedMechanics:            z.array(z.string()).optional(),
  missingDerivationRelations: z.array(missingDerivationRelation).optional(),
  comparison,
  hearthstoneComparison:      poolComparisonReport.optional(),
  pennyList,
});

/** State shared by the pages within one in-memory task run. */
type TaskContext = { run: LegalityRun | null };

/** One scan cursor carried between bounded progress updates. */
type BlockInput = { cursor: LegalityCursor };

/** Builds one game-specific task around the shared batch runner. */
function createLegalityTask(game: Game, taskType: string) {
  return createDefinition(taskType, { version: '2026-11-15:v1' })
    .scope(scope, {
      type:    'legality_compute',
      resolve: value => ({ key: value.game, snapshot: value }),
    })
    .input(input)
    .output(output)
    .context({ init: (): TaskContext => ({ run: null }) })
    .stage('compute_legality', { label: '计算可用性', progressMode: 'bounded' })
    .entry(async ({ ctx }): Promise<{ total: number, blockInput: BlockInput }> => {
      const run = await prepareLegalityRun(game);
      ctx.run = run;
      return { total: run.totalCards, blockInput: { cursor: null } };
    })
    .block(async ({ ctx, blockInput, progress, done }) => {
      if (!ctx.run) {
        throw new Error('Availability task was not prepared');
      }

      const page = await processLegalityPage(ctx.run, blockInput.cursor);
      progress({ done: ctx.run.cardsComputed, total: ctx.run.totalCards });
      const next: BlockInput = { cursor: page.cursor };
      return page.done ? done(next) : next;
    })
    .exit(async ({ ctx }) => {
      if (!ctx.run) {
        throw new Error('Availability task has no result');
      }
      if (game === 'hearthstone') {
        // The local projection must reflect every page before the task reports success.
        await rebuildHearthstoneSearchData(getLocalDb());
      } else if (game === 'yugioh') {
        await rebuildYugiohSearchData(getLocalDb());
      }
      return finishLegalityRun(ctx.run);
    })
    .build();
}

/** Runs the shared batch calculator against Magic facts. */
export const magicLegalityTaskDefinition = createLegalityTask('magic', magicLegalityTaskType);

/** Runs the shared batch calculator against Hearthstone facts. */
export const hearthstoneLegalityTaskDefinition = createLegalityTask('hearthstone', hearthstoneLegalityTaskType);

/** Runs the shared batch calculator against Yu-Gi-Oh! facts. */
export const yugiohLegalityTaskDefinition = createLegalityTask('yugioh', yugiohLegalityTaskType);
