import { expect, test } from 'bun:test';
import { TaskStore } from './store';
import { getTask, TaskBoundarySignal, type TaskStageContext } from './registry';
import { publicationTask } from './yugioh-publish';
import './yugioh.task';

/** Records worker updates against the stage that received them. */
function context(key: string, events: unknown[]): TaskStageContext {
  return {
    taskRunId: 'example',
    params:    {},
    signal:    new AbortController().signal,
    async progress(update) {
      events.push([key, update]);
    },
    async checkpoint(_token, update) {
      events.push([key, update]);
    },
    async saveResult(result) {
      events.push([key, result]);
    },
  };
}

test('publishing registers separate steps for the task indicator', async () => {
  /** Reads the same task plan the worker persists. */
  async function labels(task: string, dryRun = false) {
    const definition = (await getTask(task).load!()).default;
    return (await definition.stages({ dryRun })).map(stage => stage.label);
  }
  expect(await labels('yugioh_publish')).toEqual(['准备数据', '发布卡牌', '发布搜索数据', '校验结果']);
  expect(await labels('yugioh_announcement_publish')).toEqual(['校验数据', '发布公告', '发布公告条目']);
  expect(await labels('yugioh_announcement_publish', true)).toEqual(['校验数据']);
  expect(await labels('yugioh_info_publish')).toEqual(['读取数据', '发布赛制']);
});

test('only advances when the worker starts the next step and resumes from a card checkpoint', async () => {
  const events: unknown[] = [];
  const definition = publicationTask(() => ['prepare', 'cards', 'verify'], async (_, report) => {
    await report('prepare', 1, 1);
    await report('cards', 5, 10, true);
    await report('verify', 1, 1);
    return { count: 10 };
  }, 'durable');
  const stages = await definition.stages({});
  await stages[0]!.run(context('prepare', events));
  expect(events).toEqual([['prepare', { done: 1, total: 1 }]]);
  const paused = context('cards', events);
  paused.checkpoint = async () => {
    throw new TaskBoundarySignal('pause');
  };
  await expect(stages[1]!.run(paused)).rejects.toThrow(TaskBoundarySignal);
  await stages[1]!.run(context('cards', events));
  await stages[2]!.run(context('verify', events));
  expect(events.slice(1)).toEqual([
    ['cards', { done: 5, total: 10 }],
    ['verify', { done: 1, total: 1 }],
    ['verify', { count: 10 }],
  ]);
});

test('cancellation unwinds the publisher between stages', async () => {
  let closed = false;
  let wrote = false;
  const definition = publicationTask(() => ['read', 'formats'], async (_, report) => {
    try {
      await report('read', 1, 1);
      await report('formats', 0, 2);
      wrote = true;
      return {};
    } finally {
      closed = true;
    }
  });
  const stages = await definition.stages({});
  await stages[0]!.run(context('read', []));
  await definition.onCanceled!({}, 'example');
  expect(closed).toBe(true);
  expect(wrote).toBe(false);
});

test('bounded publication stages have valid initial and resumed totals', async () => {
  for (const task of ['yugioh_announcement_publish', 'yugioh_info_publish', 'yugioh_publish']) {
    const definition = (await getTask(task).load!()).default;
    const stages = await definition.stages({});
    for (const stage of stages) {
      expect(stage.progressMode).toBe('bounded');
      expect(stage.total).not.toBeNull();
      if (stage.key === 'cards') {
        const resume = { done: 500, token: { phase: 'cards', done: 500, total: 503 } };
        const prepared = await stage.prepare?.({ params: {}, taskRunId: 'example', resume });
        expect(prepared?.total ?? stage.total).toBe(503);
      }
    }
  }
});

// Only the task tables in a disposable database are needed. No publisher is invoked.
const taskDatabase = process.env.YUGIOH_TASK_TEST_DATABASE_URL;
for (const task of ['yugioh_announcement_publish', 'yugioh_info_publish', 'yugioh_publish']) {
  test.skipIf(!taskDatabase)(`${task} can enter every persisted stage`, async () => {
    const store = new TaskStore(taskDatabase!);
    const id = crypto.randomUUID();
    const registration = getTask(task);
    const definition = (await registration.load!()).default;
    const params = { target: 'example' };
    const stages = await definition.stages(params);
    await store.create(id, { ...registration, taskType: 'test_' + id }, params);
    try {
      await store.plan(id, stages);
      for (const [index, stage] of stages.entries()) {
        const mode = stage.resumeMode ?? 'none';
        const prepared = await stage.prepare?.({ taskRunId: id, params });
        expect(await store.beginStage(id, stage.key, index, mode, prepared?.total ?? stage.total)).toBe(true);
        if (stage.key === 'cards') {
          const counts = { done: 500, total: 503 };
          await store.checkpoint(id, stage.key, counts, counts);
          await store.requestPause(id);
          await store.markPaused(id, stage.key, mode);
          await store.requestResume(id);
          const resume = await store.resumeState(id, stage.key);
          const resumed = await stage.prepare?.({ taskRunId: id, params, resume: resume! });
          expect(await store.beginStage(id, stage.key, index, mode, resumed?.total ?? stage.total)).toBe(true);
        }
        await store.completeStage(id, stage.key);
      }
    } finally {
      await store.markCanceled(id);
    }
  });
}
