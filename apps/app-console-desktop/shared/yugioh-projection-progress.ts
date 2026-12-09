export const yugiohProjectionPhases = {
  read:          '准备资料',
  cards:         '写入卡牌',
  match:         '匹配卡名和卡文',
  localizations: '写入卡名和卡文',
  commit:        '保存结果',
} as const;

/** Counts completed work independently in each part of a projection run. */
export interface YugiohProjectionProgress {
  done:     number;
  total:    number;
  segments: { name: string, done: number, total: number }[];
}

/** Accumulates task progress without treating files and database rows as the same unit. */
export function createYugiohProjectionProgress(publish?: (progress: YugiohProjectionProgress) => void | Promise<void>) {
  const counts = new Map<keyof typeof yugiohProjectionPhases, { done: number, total: number }>();

  return async (phase: keyof typeof yugiohProjectionPhases, done: number, total: number) => {
    if (!publish) {
      return;
    }

    counts.set(phase, { done, total });
    const segments = [...counts].map(([key, count]) => ({ name: yugiohProjectionPhases[key], ...count }));
    await publish({
      done:  segments.filter(segment => segment.done === segment.total).length,
      total: Object.keys(yugiohProjectionPhases).length,
      segments,
    });
  };
}
