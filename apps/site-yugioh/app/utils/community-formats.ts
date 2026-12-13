import type { communityFormat } from '@tcg-cards/model/yugioh/schema/announcement';

/** Public rules and card pool references kept separate from dated card restrictions. */
interface Guide {
  description: string;
  links: { label: string; url: string }[];
}

export const communityGuides: Partial<Record<string, Guide>> = {
  trinity: {
    description: '主卡组超过 30 张后，每多 5 张获得 1 分。积分可用于加入积分卡或额外投入一张无限制卡。禁卡不可投入。',
    links: [
      { label: '禁卡与积分表', url: 'https://trinityygo.wixsite.com/trinityygo/forbidden-list' },
      { label: '卡表变更', url: 'https://trinityygo.wixsite.com/trinityygo/changes' },
    ],
  },
  domain: {
    description: '主卡组 60 张，额外卡组至多 15 张。主卡组与额外卡组合计每种卡限一张，所有怪兽须属于 Deck Master 的领域。',
    links: [{ label: 'Domain 构筑规则', url: 'https://www.domainformat.com/rules' }],
  },
  goat: {
    description: '采用 2005 年 8 月 17 日北美大赛的卡池，包含当时可用的系列和赠卡。',
    links: [{ label: 'Goat 可用系列与禁限卡表', url: 'https://www.goatformat.com/cardpool.html' }],
  },
  edison: {
    description: '采用 2010 年 3 月的 TCG 禁限卡表。常规补充包收录至 Absolute Powerforce，其他产品及赠卡详见可用系列。',
    links: [
      { label: 'Edison 禁限卡表', url: 'https://www.edisonformat.com/banlist.html' },
      { label: '可用系列', url: 'https://www.edisonformat.com/legal-sets.html' },
    ],
  },
  'the-project': {
    description: 'The Project 的卡池由社群逐张选定。同一系列中的卡牌不一定都能使用，请以社群公布的名单为准。',
    links: [{ label: '社群卡池介绍', url: 'https://www.reddit.com/r/yugioh/comments/1wkglqu/community_format_the_project/' }],
  },
} satisfies Record<typeof communityFormat.options[number], Guide>;
