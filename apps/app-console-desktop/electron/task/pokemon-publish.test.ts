import { expect, test } from 'bun:test';
import { getTask } from './registry';
import './pokemon.task';

test('pokemon publish registers a grouped domain publication task', async () => {
  const registration = getTask('pokemon_publish');
  expect(registration.label).toBe('宝可梦卡牌数据发布');
  expect(registration.supportsResume).toBe(true);
  expect(registration.admission).toEqual({ game: 'pokemon', connection: 'direct' });
  expect(registration.publishConfirmation?.({ target: 'prod' })).toEqual({
    target: 'prod',
    scope:  '全部宝可梦卡牌数据',
  });
  expect(registration.scope({ target: 'prod' })).toEqual({
    type:     'publish_stream',
    key:      'pokemon:prod',
    snapshot: { game: 'pokemon', target: 'prod' },
  });

  const definition = (await registration.load!()).default;
  const stages = await definition.stages({});
  expect(stages.map(stage => [stage.key, stage.label])).toEqual([
    ['prepare', '准备数据'],
    ['publish', '发布卡牌数据'],
    ['verify', '校验结果'],
  ]);
  expect(stages.every(stage => stage.progressMode === 'bounded' && stage.total !== null)).toBe(true);
});
