import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import type { TaskProgressUpdate, TaskStageContext } from '../../../task/registry';
import { TaskBoundarySignal } from '../../../task/registry';
import type { SearchActivationUnit } from './lifecycle';
import {
  createPokemonSearchPublishTask,
  type PokemonSearchPublishTaskDeps,
  type PokemonSearchPublishUnitInput,
} from './pokemon-task';

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'pokemon-search-publish-task-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** Records task context interactions for assertions. */
interface CapturedEvents {
  progress:    Array<number | TaskProgressUpdate>;
  checkpoints: Array<{ token: Record<string, unknown>, update?: number | TaskProgressUpdate }>;
  results:     Record<string, unknown>[];
}

/** Builds one TaskStageContext double without any database or worker. */
function createStageContext(
  events: CapturedEvents,
  options: {
    taskRunId?:  string;
    signal?:     AbortSignal;
    checkpoint?: TaskStageContext['checkpoint'];
  } = {},
): TaskStageContext {
  return {
    taskRunId: options.taskRunId ?? 'run-1',
    params:    {},
    signal:    options.signal ?? new AbortController().signal,
    async progress(update) {
      events.progress.push(update);
    },
    async checkpoint(token, update) {
      if (options.checkpoint) return await options.checkpoint(token, update);
      events.checkpoints.push({ token, ...(update === undefined ? {} : { update }) });
    },
    async saveResult(result) {
      events.results.push(result);
    },
  };
}

/** Creates empty captured events. */
function events(): CapturedEvents {
  return { progress: [], checkpoints: [], results: [] };
}

/** Creates a fake unit factory whose units record calls and follow a behavior callback. */
function fakeUnits(
  calls: string[],
  run: (
    key:   SearchActivationUnit['key'],
    input: PokemonSearchPublishUnitInput,
  ) => Promise<Record<string, unknown> | undefined> | Record<string, unknown> | undefined,
) {
  return (input: PokemonSearchPublishUnitInput) => {
    const units: SearchActivationUnit[] = [];
    const specs: Array<[SearchActivationUnit['key'], string, boolean]> = [
      ['postgres', 'PostgreSQL 搜索投影', true],
      ['d1', 'D1 快照', input.updateD1],
      ['local', '本地搜索数据包', true],
    ];
    for (const [key, label, enabled] of specs) {
      if (!enabled) continue;
      units.push({
        key,
        label,
        async activate() {
          calls.push(`${key}:start`);
          try {
            return await run(key, input);
          } finally {
            calls.push(`${key}:end`);
          }
        },
      });
    }
    return units;
  };
}

/** Builds the common task dependencies for isolated task calls. */
function deps(overrides: PokemonSearchPublishTaskDeps = {}): PokemonSearchPublishTaskDeps {
  return {
    readSession:   () => ({ baseUrl: 'https://console.test/', cookieHeader: 'session=abc' }),
    readLocalDb:   () => 'postgres://local',
    resolveTarget: () => ({ connectionString: 'postgres://remote' }),
    loadExportDdl: async () => 'CREATE TABLE test (id INTEGER);',
    exportSearch:  async () => {},
    ...overrides,
  };
}

describe('Pokémon search publication task', () => {
  test('validates the game, directory, target, login and target configuration', async () => {
    const task = createPokemonSearchPublishTask(deps());
    await expect(task.stages({ game: 'magic', directory, target: 'prod' }))
      .rejects.toThrow('所选游戏与当前任务不一致');
    await expect(task.stages({ game: 'pokemon', directory: 'relative', target: 'prod' }))
      .rejects.toThrow('请选择有效的搜索数据导出目录');
    await expect(task.stages({ game: 'pokemon', directory, target: '' }))
      .rejects.toThrow('请选择发布目标后再发布');

    const noSession = createPokemonSearchPublishTask(deps({ readSession: () => null }));
    await expect(noSession.stages({ game: 'pokemon', directory, target: 'prod' }))
      .rejects.toThrow('请先登录控制台服务');

    const noTarget = createPokemonSearchPublishTask(deps({ resolveTarget: () => null }));
    await expect(noTarget.stages({ game: 'pokemon', directory, target: 'prod' }))
      .rejects.toThrow('发布目标配置不完整');
  });

  test('exports packages into the run directory and saves the package location', async () => {
    const eventsCaptured = events();
    const exported: Array<{ connection: string, temporary: string, ddl: string, locales: readonly string[] }> = [];
    const task = createPokemonSearchPublishTask(deps({
      exportSearch: async (connection, temporary, locales, ddl, onFileWritten) => {
        exported.push({ connection, temporary, ddl, locales });
        for (let index = 0; index < locales.length + 1; index++) {
          await onFileWritten?.();
        }
      },
    }));
    const stages = await task.stages({ game: 'pokemon', directory, target: 'prod' });
    expect(stages.map(stage => [stage.key, stage.label])).toEqual([
      ['export_search_sqlite', '导出搜索数据'],
      ['publish_search_data', '发布搜索数据'],
    ]);
    expect(stages[0]?.total).toBe(pokemonLocale.options.length + 1);

    await stages[0]!.run(createStageContext(eventsCaptured));
    const output = join(directory, 'run-1');
    expect(exported).toHaveLength(1);
    expect(exported[0]).toMatchObject({
      connection: 'postgres://local',
      ddl:        'CREATE TABLE test (id INTEGER);',
      locales:    pokemonLocale.options,
    });
    expect(exported[0]!.temporary.startsWith(join(directory, '.run-1-')))
      .toBe(true);
    expect((await stat(output)).isDirectory()).toBe(true);
    expect(eventsCaptured.results.at(-1)).toEqual({ directory: output });
    expect(eventsCaptured.progress).toHaveLength(pokemonLocale.options.length + 1);
  });

  test('activates every unit independently and saves per-unit outcomes and progress', async () => {
    const calls: string[] = [];
    const eventsCaptured = events();
    const task = createPokemonSearchPublishTask(deps({
      createUnits: fakeUnits(calls, async (key, input) => {
        if (key === 'postgres') {
          await input.reportProgress('postgres', { done: 2, total: 4 });
          await input.reportProgress('postgres', { done: 4, total: 4 });
          return { releaseHash: 'a'.repeat(64) };
        }
        if (key === 'd1') {
          await input.reportProgress('d1', { done: 1, total: 3 });
          throw new Error('远程搜索快照更新失败，请检查登录、权限和网络后重试。');
        }
        await input.reportProgress('local', { done: 2, total: 2 });
        return { releaseHash: 'a'.repeat(64), uploadedObjects: 17 };
      }),
    }));
    const stages = await task.stages({ game: 'pokemon', directory, target: 'prod' });
    const context = createStageContext(eventsCaptured);

    await expect(stages[1]!.run(context)).rejects.toThrow('部分存储更新失败：D1 快照');

    expect(calls).toEqual(['postgres:start', 'postgres:end', 'd1:start', 'd1:end', 'local:start', 'local:end']);
    expect(eventsCaptured.results).toHaveLength(1);
    const saved = eventsCaptured.results[0] as Record<string, any>;
    expect(saved).toMatchObject({
      game:        'pokemon',
      target:      'prod',
      directory:   join(directory, 'run-1'),
      releaseHash: 'a'.repeat(64),
      completed:   ['postgres', 'local'],
      failed:      ['d1'],
    });
    expect(saved.units.map((unit: { key: string, status: string }) => [unit.key, unit.status])).toEqual([
      ['postgres', 'completed'],
      ['d1', 'failed'],
      ['local', 'completed'],
    ]);
    expect(saved.units[1].result).toEqual({});
    expect(saved.units[1].error).toBe('远程搜索快照更新失败，请检查登录、权限和网络后重试。');
    expect(JSON.stringify(saved)).not.toContain('pokemon_search_');

    const updates = eventsCaptured.progress.filter((update): update is TaskProgressUpdate => typeof update !== 'number');
    const finalSegments = updates.at(-1)?.segments ?? [];
    expect(finalSegments.map(segment => [segment.name, segment.color, segment.done, segment.total])).toEqual([
      ['PostgreSQL 搜索投影', 'bg-success', 4, 4],
      ['D1 快照', 'bg-error', 1, 3],
      ['本地搜索数据包', 'bg-success', 2, 2],
    ]);
  });

  test('omits the D1 unit and skips updating remote search when D1 updates are disabled', async () => {
    const calls: string[] = [];
    let receivedUpdateD1 = true;
    const eventsCaptured = events();
    const task = createPokemonSearchPublishTask(deps({
      createUnits: input => {
        receivedUpdateD1 = input.updateD1;
        return fakeUnits(calls, async () => ({}))(input);
      },
    }));
    const stages = await task.stages({
      game:       'pokemon',
      directory,
      target:     'prod',
      uploadToR2: true,
      updateD1:   false,
    });
    await stages[1]!.run(createStageContext(eventsCaptured));
    expect(receivedUpdateD1).toBe(false);
    expect(calls).toEqual(['postgres:start', 'postgres:end', 'local:start', 'local:end']);
    expect(eventsCaptured.results.at(-1)).toMatchObject({ completed: ['postgres', 'local'], failed: [] });
  });

  test('stops remaining units and propagates a task boundary interruption', async () => {
    const calls: string[] = [];
    const eventsCaptured = events();
    const task = createPokemonSearchPublishTask(deps({
      createUnits: fakeUnits(calls, async (key, input) => {
        if (key === 'd1') {
          await input.checkpoint('d1', {}, { done: 1, total: 2 });
        }
        return {};
      }),
    }));
    const stages = await task.stages({ game: 'pokemon', directory, target: 'prod' });
    const context = createStageContext(eventsCaptured, {
      checkpoint: async () => {
        throw new TaskBoundarySignal('pause');
      },
    });
    await expect(stages[1]!.run(context)).rejects.toThrow(TaskBoundarySignal);
    expect(calls).toEqual(['postgres:start', 'postgres:end', 'd1:start', 'd1:end']);
  });

  test('a failed publication can be retried with the same parameters and activates every unit again', async () => {
    let attempt = 0;
    const calls: string[] = [];
    const task = createPokemonSearchPublishTask(deps({
      createUnits: input => {
        attempt += 1;
        const currentAttempt = attempt;
        return fakeUnits(calls, async key => {
          if (key === 'd1' && currentAttempt === 1) {
            throw new Error('远程搜索快照更新失败，请检查登录、权限和网络后重试。');
          }
          return { releaseHash: 'b'.repeat(64) };
        })(input);
      },
    }));

    const firstEvents = events();
    const firstStages = await task.stages({ game: 'pokemon', directory, target: 'prod' });
    await expect(firstStages[1]!.run(createStageContext(firstEvents, { taskRunId: 'run-1' })))
      .rejects.toThrow('部分存储更新失败：D1 快照');
    expect((firstEvents.results.at(-1) as { failed: string[] }).failed).toEqual(['d1']);

    const secondEvents = events();
    const secondStages = await task.stages({ game: 'pokemon', directory, target: 'prod' });
    await secondStages[1]!.run(createStageContext(secondEvents, { taskRunId: 'run-2' }));
    expect((secondEvents.results.at(-1) as { failed: string[] }).failed).toEqual([]);
    expect((secondEvents.results.at(-1) as { completed: string[] }).completed).toEqual(['postgres', 'd1', 'local']);
    expect(calls).toEqual([
      'postgres:start', 'postgres:end', 'd1:start', 'd1:end', 'local:start', 'local:end',
      'postgres:start', 'postgres:end', 'd1:start', 'd1:end', 'local:start', 'local:end',
    ]);
  });
});
