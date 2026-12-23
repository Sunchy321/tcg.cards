import type { TaskDefinition, TaskStageContext, TaskStageResumeMode } from './registry';

/** Reports progress inside one publication step and marks durable chunk boundaries. */
export type PublicationProgress<Step extends string = string> = (
  step: Step,
  done: number,
  total: number,
  checkpoint?: boolean,
) => Promise<void>;

/**
 * Hands a running publication from one worker stage to the next without releasing
 * its database transaction. The publisher waits until the worker starts that step.
 */
export function publicationTask<Step extends string>(
  plan: (params: Record<string, unknown>) => Step[],
  labels: Record<Step, string>,
  publish: (context: TaskStageContext, report: PublicationProgress<Step>) => Promise<Record<string, unknown>>,
  resumeMode: TaskStageResumeMode = 'none',
): TaskDefinition {
  let release: (() => void) | undefined;
  let abort: (() => void) | undefined;
  let running: Promise<void> | undefined;

  /** Unwinds open transactions when the worker stops between two stages. */
  async function stop() {
    abort?.();
    await running?.catch(() => {});
  }

  return {
    stages(params) {
      const steps = plan(params);
      const totals = new Map<Step, number>();
      let current: TaskStageContext;
      let index: number;
      let finish: () => void;

      const report: PublicationProgress<Step> = async (step, done, total, checkpoint) => {
        const next = steps.indexOf(step);
        if (next < 0 || next > index + 1) {
          throw new Error('发布步骤不匹配，请重新发布。');
        }
        // Recovery reopens the batch and rechecks its destination before resuming.
        if (next < index) {
          return;
        }
        totals.set(step, total);
        if (next > index) {
          await new Promise<void>((resolve, reject) => {
            release = resolve;
            abort = () => reject(new Error('发布已停止。'));
            finish();
          });
        }
        if (checkpoint) {
          await current.checkpoint({ phase: step, done, total }, { done, total });
        } else {
          await current.progress({ done, total });
        }
      };

      return steps.map((key, position) => ({
        key,
        label:        labels[key],
        // A bounded step needs a total even if paused before its first update.
        total:        1,
        progressMode: 'bounded',
        resumeMode,
        prepare({ resume }) {
          const saved = resume?.token?.total;
          const total = totals.get(key) ?? (typeof saved === 'number' ? saved : 1);
          return { total: Math.max(total, resume?.done ?? 0) };
        },
        async run(context) {
          current = context;
          index = position;
          const boundary = new Promise<void>(resolve => {
            finish = resolve;
          });
          if (release) {
            release();
            release = undefined;
            abort = undefined;
          } else {
            running = publish(context, report).then(result => current.saveResult(result));
          }
          await Promise.race([running!, boundary]);
        },
      }));
    },
    onCanceled: stop,
    onFailed:   stop,
    cleanup:    () => { void stop(); },
  };
}
