/** Stable task keys and the corresponding publication steps shown to the operator. */
export const publishSteps = {
  prepare:  '准备数据',
  cards:    '发布卡牌',
  search:   '发布搜索数据',
  verify:   '校验结果',
  validate: '校验数据',
  notices:  '发布公告',
  items:    '发布公告条目',
  read:     '读取数据',
  formats:  '发布赛制',
} as const;

/** One step in a publication plan. */
export type PublishStep = keyof typeof publishSteps;

/** Reports work in the current step and marks durable card chunk boundaries. */
export type ReportProgress = (step: PublishStep, done: number, total: number, checkpoint?: boolean) => Promise<void>;
