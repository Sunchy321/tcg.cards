import { createDb } from '@tcg-cards/db';
import { AnnouncementError } from '../runtime/lib/yugioh/announcement';
import { publish } from '../runtime/lib/yugioh/announcement-workflow';
import { publishFormats } from '../runtime/lib/yugioh/format-publish';
import { publicationTask } from './yugioh-publish';
import { requireYugiohPublishTarget } from '../runtime/lib/yugioh/publish-target';
import { adaptLegacyDefinition } from './legacy-definition-adapter';
import { registerTask } from './registry';
import type { TaskDefinition, TaskRegistration, TaskStageContext } from './registry';

import { importYugiohCards } from '../runtime/lib/yugioh/cards-import';
import { publishYugiohCards } from '../runtime/lib/yugioh/cards-publish';
import { importYugiohImages } from '../runtime/lib/yugioh/image-import';
import { regions } from '@tcg-cards/model/yugioh/schema/release';
import { calendarDays, refreshBirthdays } from '../runtime/lib/yugioh/konami/birthdays';
import { resolvePath } from '../runtime/lib/game-paths';
import { projectYugiohCards } from '../runtime/lib/yugioh/project-cards';
import { rebuildYugiohSearchData } from '../runtime/lib/yugioh/search-data';
import { getYugiohLocalDb } from '../runtime/lib/yugioh/yugioh-local-db';

/** Reads one string launch parameter without exposing the rest of the task payload. */
const text = (params: Record<string, unknown>, key: string): string => typeof params[key] === 'string' ? params[key] as string : '';

/** Progress reporter serialized across image workers and checkpointed at safe units. */
function progressReporter(
  context: TaskStageContext,
  options: { updateEvery: number, checkpointEvery: number },
) {
  let pending = Promise.resolve();

  return (value: { phase: string, completedCount?: number, totalCount?: number }) => {
    pending = pending.then(async () => {
      const done = value.completedCount ?? 0;
      const total = value.totalCount ?? null;
      const update = { done, total };
      const terminal = value.phase === 'completed';

      if (!terminal && done > 0 && done % options.checkpointEvery === 0) {
        await context.checkpoint({ phase: value.phase, done, total }, update);
        return;
      }

      if (terminal || done === 0 || done % options.updateEvery === 0 || (total != null && done === total)) {
        await context.progress(update);
      }
    });

    return pending;
  };
}

/** Task definition for the fixed structured card source import. */
function cardsImportDefinition(): TaskDefinition {
  return {
    stages: () => [{
      key:          'import',
      label:        '导入卡牌数据',
      total:        null,
      progressMode: 'unbound',
      resumeMode:   'durable',
      async run(context) {
        const report = await importYugiohCards({
          onProgress: progressReporter(context, { updateEvery: 100, checkpointEvery: 100 }),
        });
        await context.saveResult(report as unknown as Record<string, unknown>);
      },
    }],
  };
}

/** Task definition for the verified primary-card-image source import. */
function imageImportDefinition(): TaskDefinition {
  return {
    stages: () => [{
      key:          'images',
      label:        '导入主卡图',
      total:        null,
      progressMode: 'unbound',
      resumeMode:   'durable',
      async run(context) {
        const report = await importYugiohImages({
          onProgress: progressReporter(context, { updateEvery: 20, checkpointEvery: 100 }),
        });
        await context.saveResult(report as unknown as Record<string, unknown>);
      },
    }],
  };
}

/** Checks the destination captured at launch again when a task is retried or resumed. */
function taskTarget(context: TaskStageContext) {
  return requireYugiohPublishTarget(text(context.params, 'target'), text(context.params, 'targetFingerprint'));
}

/** Task definition for publishing one verified target snapshot. */
function publishDefinition(): TaskDefinition {
  return publicationTask(
    () => ['prepare', 'cards', 'search', 'verify'],
    async (context, onProgress) => ({
      ...await publishYugiohCards({
        operatorUserId: typeof context.params.operatorUserId === 'string' ? context.params.operatorUserId : undefined,
        target:         taskTarget(context).target,
        onProgress,
      }),
    }),
    'durable',
  );
}

/** Registers one simple Electron-owned task with a fresh Worker-side definition. */
function registerSimpleTask(
  registration: Omit<TaskRegistration, 'load'>,
  definition: () => TaskDefinition,
): void {
  registerTask({
    ...registration,
    async load() {
      return { default: definition() };
    },
  });
}

const sharedScope = { type: 'yugioh_workflow', key: 'global', snapshot: {} };

registerSimpleTask({
  taskType:       'yugioh_birthdays',
  label:          '游戏王各地区首发日期',
  version:        '2026-12-15:v1',
  supportsResume: false,
  scope:          () => sharedScope,
}, () => ({
  stages: () => [{
    key:          'birthdays',
    label:        '更新各地区首发日期',
    total:        calendarDays.length * regions.length,
    progressMode: 'bounded',
    async run(context) {
      const directory = resolvePath('yugioh.data');
      if (!directory) {
        throw new Error('请先在游戏王设置中选择数据目录。');
      }
      const counts = await refreshBirthdays(directory, {
        signal:   context.signal,
        progress: update => context.progress(update),
      });
      await context.saveResult(counts);
    },
  }],
}));

registerSimpleTask({
  taskType:       'yugioh_project',
  label:          '游戏王卡牌数据投影',
  version:        '2026-12-14:v4',
  supportsResume: false,
  scope:          () => sharedScope,
}, () => ({
  stages: () => [{
    key:          'cards',
    label:        '生成卡牌与译文',
    total:        null,
    progressMode: 'unbound',
    async run(context) {
      const directory = resolvePath('yugioh.data');
      if (!directory) {
        throw new Error('请先在游戏王设置中选择数据目录。');
      }
      const database = getYugiohLocalDb();
      const result = await projectYugiohCards(database, directory, {
        signal:     context.signal,
        onProgress: update => context.progress(update),
      });
      await rebuildYugiohSearchData(database);
      await context.saveResult(result);
    },
  }],
}));

registerSimpleTask({
  taskType:       'yugioh_cards_import',
  label:          '游戏王卡牌导入',
  version:        '2026-10-27:v1',
  supportsResume: true,
  scope:          () => sharedScope,
}, cardsImportDefinition);

registerSimpleTask({
  taskType:       'yugioh_image_import',
  label:          '游戏王主卡图导入',
  version:        '2026-10-27:v1',
  supportsResume: true,
  scope:          () => sharedScope,
}, imageImportDefinition);

registerSimpleTask({
  taskType:            'yugioh_publish',
  label:               '游戏王卡牌发布',
  version:             '2026-12-16:v2',
  supportsResume:      true,
  admission:           { game: 'yugioh', connection: 'direct' },
  publishConfirmation: params => ({ target: text(params, 'target'), scope: '全部游戏王卡牌' }),
  scope:               params => ({
    type:     'publish_stream',
    key:      `yugioh:${text(params, 'target')}`,
    snapshot: { game: 'yugioh', target: text(params, 'target') },
  }),
}, publishDefinition);

/** Registers a legacy crawl definition through the Electron task lifecycle. */
function registerLegacyTask(
  registration: Omit<TaskRegistration, 'load'>,
  loadDefinition: () => Promise<Parameters<typeof adaptLegacyDefinition>[0]>,
): void {
  registerTask({
    ...registration,
    async load() {
      return { default: adaptLegacyDefinition(await loadDefinition(), registration) };
    },
  });
}

registerLegacyTask({
  taskType:       'yugioh_cnocg_import',
  label:          'CNOCG 官方库抓取',
  version:        '2026-10-06:v1',
  supportsResume: true,
  scope:          () => ({ type: 'yugioh_cnocg_import', key: 'global', snapshot: {} }),
}, async () => (await import('../runtime/lib/yugioh/task/cnocg-import/definition')).yugiohCnocgImportTaskDefinition);

registerLegacyTask({
  taskType:       'yugioh_neuron_import',
  label:          'Neuron 官方库抓取',
  version:        '2026-10-06:v2',
  supportsResume: true,
  scope:          () => ({ type: 'yugioh_neuron_import', key: 'global', snapshot: {} }),
}, async () => (await import('../runtime/lib/yugioh/task/neuron-import/definition')).yugiohNeuronImportTaskDefinition);

registerLegacyTask({
  taskType:       'yugioh_legality_compute',
  label:          '游戏王可用性计算',
  version:        '2026-12-15:v1',
  supportsResume: false,
  scope:          () => ({ type: 'legality_compute', key: 'yugioh', snapshot: { game: 'yugioh' } }),
}, async () => (await import('../runtime/lib/legality/task/definition')).yugiohLegalityTaskDefinition);

registerTask({
  taskType:            'yugioh_search_package_publish',
  label:               '游戏王搜索数据发布',
  version:             '2026-12-16:v1',
  supportsResume:      false,
  admission:           { game: 'yugioh', connection: 'direct' },
  publishConfirmation: params => ({ target: text(params, 'target'), scope: '搜索数据包' }),
  scope:               params => ({
    type:     'search_package_publish',
    key:      `yugioh:${text(params, 'target')}`,
    snapshot: { game: 'yugioh', target: text(params, 'target') },
  }),
  async load() {
    return { default: (await import('../runtime/lib/search-publication/task')).createSearchPublicationTask('yugioh') };
  },
});

registerTask({
  taskType:            'yugioh_search_d1_publish',
  label:               '游戏王搜索数据发布（远程搜索库）',
  version:             '2026-12-16:v1',
  supportsResume:      true,
  admission:           { game: 'yugioh', connection: 'direct' },
  publishConfirmation: params => ({ target: text(params, 'target') || 'production', scope: '搜索数据' }),
  scope:               () => ({ type: 'search_d1_publish', key: 'yugioh', snapshot: { game: 'yugioh' } }),
  async load() {
    return { default: (await import('../runtime/lib/search-publication/export-task')).createSearchExportTask('yugioh', true) };
  },
});

registerTask({
  taskType:       'yugioh_search_sqlite_export',
  label:          '游戏王搜索数据导出',
  version:        '2026-12-16:v1',
  supportsResume: false,
  scope:          () => ({ type: 'search_sqlite_export', key: 'yugioh', snapshot: { game: 'yugioh' } }),
  async load() {
    return { default: (await import('../runtime/lib/search-publication/export-task')).createSearchExportTask('yugioh', false) };
  },
});

registerSimpleTask({
  taskType:            'yugioh_announcement_publish',
  label:               '游戏王公告发布',
  version:             '2026-12-16:v2',
  supportsResume:      false,
  admission:           { game: 'yugioh', connection: 'direct' },
  publishConfirmation: params => ({ target: text(params, 'target'), scope: '全部游戏王公告' }),
  scope:               params => ({
    type:     'publish_stream',
    key:      `yugioh:${text(params, 'target')}:announcement_data`,
    snapshot: { game: 'yugioh', target: text(params, 'target') },
  }),
}, () => publicationTask(
  params => params.dryRun === true ? ['validate'] : ['validate', 'notices', 'items'],
  async (context, progress) => {
    const target = taskTarget(context);
    const remote = createDb(target.connectionString);
    try {
      return await publish(getYugiohLocalDb(), remote, context.params.dryRun === true, progress);
    } catch (error) {
      if (error instanceof AnnouncementError) {
        throw error;
      }
      throw new Error('公告发布失败，请检查目标连接和卡牌数据后重试。', { cause: error });
    } finally {
      await remote.$client.end({ timeout: 1 });
    }
  },
));

registerSimpleTask({
  taskType:            'yugioh_info_publish',
  label:               '游戏王信息表发布',
  version:             '2026-12-16:v2',
  supportsResume:      false,
  admission:           { game: 'yugioh', connection: 'direct' },
  publishConfirmation: params => ({ target: text(params, 'target'), scope: '全部游戏王赛制及禁限表' }),
  scope:               params => ({
    type:     'publish_stream',
    key:      `yugioh:${text(params, 'target')}:info`,
    snapshot: { game: 'yugioh', target: text(params, 'target') },
  }),
}, () => publicationTask(
  () => ['read', 'formats'],
  async (context, progress) => {
    const target = taskTarget(context);
    const remote = createDb(target.connectionString);
    try {
      const result = await publishFormats(getYugiohLocalDb(), remote, progress);
      return { target: target.target, ...result };
    } catch (error) {
      throw new Error('信息表发布失败，请检查目标连接和赛制数据后重试。', { cause: error });
    } finally {
      await remote.$client.end({ timeout: 1 });
    }
  },
));
