export const pokemonProjectionPhases = {
  read:    '读取资料',
  compute: '计算卡牌资料',
  compare: '对比本地数据',
  write:   '写入本地数据',
  save:    '保存结果',
} as const;

export type PokemonProjectionPhase = keyof typeof pokemonProjectionPhases;

/** Counts completed work independently in each part of a projection run. */
export interface PokemonProjectionProgress {
  done:     number;
  total:    number;
  segments: { name: string, done: number, total: number }[];
}

/**
 * Accumulates task progress without treating table reads, computed cards and
 * database writes as the same unit. Reports are queued in call order.
 */
export function createPokemonProjectionProgress(
  publish?: (progress: PokemonProjectionProgress) => void | Promise<void>,
) {
  const phases = Object.keys(pokemonProjectionPhases) as PokemonProjectionPhase[];
  const counts = new Map<PokemonProjectionPhase, { done: number, total: number }>();
  const lastPublished = new Map<PokemonProjectionPhase, number>();
  let queue: Promise<void> = Promise.resolve();
  let queueError: unknown;

  const snapshot = (): PokemonProjectionProgress => {
    const segments = phases
      .filter(phase => counts.has(phase))
      .map(phase => ({ name: pokemonProjectionPhases[phase], ...counts.get(phase)! }));
    return {
      done:  segments.filter(segment => segment.done === segment.total).length,
      total: phases.length,
      segments,
    };
  };

  /** Queues one progress update, throttling intermediate counts to about 1% steps. */
  function report(phase: PokemonProjectionPhase, done: number, total: number): void {
    const previous = counts.get(phase);
    counts.set(phase, { done, total });
    if (!publish) return;

    const step = Math.max(1, Math.ceil(total / 100));
    const last = lastPublished.get(phase);
    const shouldPublish = previous === undefined
      || previous.total !== total
      || done === total
      || done - (last ?? -1) >= step;
    if (!shouldPublish) return;

    lastPublished.set(phase, done);
    const next = snapshot();
    queue = queue.then(async () => {
      if (queueError !== undefined) return;
      try {
        await publish(next);
      } catch (error) {
        queueError = error;
      }
    });
  }

  /** Waits for every queued update and rethrows the first publish failure. */
  async function flush(): Promise<void> {
    await queue;
    if (queueError !== undefined) {
      const error = queueError;
      queueError = undefined;
      throw error;
    }
  }

  return { report, flush, snapshot };
}
