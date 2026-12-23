import { expect, test } from 'bun:test';

import { getTask } from './registry';
import './pokemon.task';

test('pokémon search publishing registers the remote search publish task', async () => {
  const registration = getTask('pokemon_search_d1_publish');
  expect(registration.label).toBe('宝可梦搜索数据发布（远程搜索库）');
  expect(registration.supportsResume).toBe(true);
  expect(registration.admission).toEqual({ game: 'pokemon', connection: 'direct' });
  expect(registration.publishConfirmation?.({ target: 'production' })).toEqual({
    target: 'production',
    scope:  '搜索数据',
  });
  expect(registration.publishConfirmation?.({})).toEqual({
    target: 'production',
    scope:  '搜索数据',
  });
  expect(registration.scope({ target: 'production' })).toEqual({
    type:     'search_d1_publish',
    key:      'pokemon',
    snapshot: { game: 'pokemon' },
  });

  const definition = (await registration.load!()).default;
  await expect(definition.stages({ game: 'magic', directory: '/tmp/export', target: 'production' }))
    .rejects.toThrow('所选游戏与当前任务不一致');
});

test('pokémon search export registers the local SQLite export task', async () => {
  const registration = getTask('pokemon_search_sqlite_export');
  expect(registration.label).toBe('宝可梦搜索数据导出');
  expect(registration.supportsResume).toBe(false);
  expect(registration.scope({})).toEqual({
    type:     'search_sqlite_export',
    key:      'pokemon',
    snapshot: { game: 'pokemon' },
  });

  const definition = (await registration.load!()).default;
  const stages = await definition.stages({ game: 'pokemon', directory: '/tmp/export', target: 'local' });
  expect(stages.map(stage => [stage.key, stage.label])).toEqual([['export_search_sqlite', '导出搜索数据']]);
  expect(stages[0]?.total).toBe(17);
});
