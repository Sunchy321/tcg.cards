import { describe, expect, test } from 'bun:test';

import {
  pokemonPublishGroups,
  pokemonPublishStatusColor,
  pokemonPublishStatusLabel,
} from './pokemon-publish';

describe('Pokémon publish page copy', () => {
  test('offers the card data group as the first publish group', () => {
    expect(pokemonPublishGroups.map(group => [group.key, group.label, group.taskType])).toEqual([
      ['cards', '卡牌数据', 'pokemon_publish'],
    ]);
    expect(pokemonPublishGroups[0]!.description).toContain('卡牌');
    expect(pokemonPublishGroups[0]!.description).not.toContain('pokemon');
  });

  test('maps publish statuses to business labels and colors', () => {
    expect(pokemonPublishStatusLabel('planning')).toBe('准备中');
    expect(pokemonPublishStatusLabel('applying')).toBe('发布中');
    expect(pokemonPublishStatusLabel('completed')).toBe('已完成');
    expect(pokemonPublishStatusLabel('failed')).toBe('失败');
    expect(pokemonPublishStatusColor('completed')).toBe('success');
    expect(pokemonPublishStatusColor('failed')).toBe('error');
    expect(pokemonPublishStatusColor('applying')).toBe('primary');
  });
});
