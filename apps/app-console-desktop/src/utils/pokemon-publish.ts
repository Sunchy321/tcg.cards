import type { PokemonPublishStatus } from '@tcg-cards/model/pokemon/publish';

/** One maintainer-facing data group on the Pokémon publish page. */
export interface PokemonPublishGroup {
  key:         string;
  label:       string;
  icon:        string;
  taskType:    string;
  description: string;
}

/** Data groups offered by the Pokémon publish page, in display order. */
export const pokemonPublishGroups: PokemonPublishGroup[] = [
  {
    key:         'cards',
    label:       '卡牌数据',
    icon:        'i-lucide-layers',
    taskType:    'pokemon_publish',
    description: '把本地已生成的卡牌、印刷版本、系列与物种资料发布到所选目标，供网站详情与搜索使用。',
  },
];

/** Maps one publish batch status to maintainer-facing copy. */
export function pokemonPublishStatusLabel(status: PokemonPublishStatus): string {
  switch (status) {
  case 'planning':
    return '准备中';
  case 'applying':
    return '发布中';
  case 'completed':
    return '已完成';
  case 'failed':
    return '失败';
  }
}

/** Maps one publish batch status to its badge color. */
export function pokemonPublishStatusColor(status: PokemonPublishStatus): 'success' | 'error' | 'warning' | 'primary' | 'neutral' {
  switch (status) {
  case 'planning':
    return 'neutral';
  case 'applying':
    return 'primary';
  case 'completed':
    return 'success';
  case 'failed':
    return 'error';
  }
}
