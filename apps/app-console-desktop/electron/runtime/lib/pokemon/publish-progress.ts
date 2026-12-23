/** Stable task keys and maintainer-facing labels for Pokémon domain publication steps. */
export const pokemonPublishSteps = {
  prepare: '准备数据',
  publish: '发布卡牌数据',
  verify:  '校验结果',
} as const;

/** One step in a Pokémon domain publication plan. */
export type PokemonPublishStep = keyof typeof pokemonPublishSteps;

/** Reports progress inside the current step and marks durable row-chunk boundaries. */
export type PokemonPublishProgress = (
  step: PokemonPublishStep,
  done: number,
  total: number,
  checkpoint?: boolean,
) => Promise<void>;
