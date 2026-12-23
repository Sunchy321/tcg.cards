import { GAMES, type Game } from '@tcg-cards/base';

export type { Game };

/** One leaf navigation item. */
export interface ConsoleNavItem {
  label:  string;
  icon:   string;
  to:     string;
  exact?: boolean;
}

/** One navigation entry: either a leaf link or a collapsible group with children. */
export interface ConsoleNavLink {
  label:     string;
  icon:      string;
  to?:       string;
  exact?:    boolean;
  children?: ConsoleNavLink[];
}

export interface ConsoleSelectItem {
  label: string;
  value: string;
}

export const GAME_LABELS: Record<Game, string> = {
  magic:       'Magic: The Gathering',
  hearthstone: 'Hearthstone',
  yugioh:      'Yu-Gi-Oh!',
  shadowverse: 'Shadowverse',
  pokemon:     'Pokémon TCG',
};

export function resolveGameFromPath(path: string): Game | null {
  const segment = path.split('/').filter(Boolean)[0];

  if (!segment) {
    return null;
  }

  return (GAMES as readonly string[]).includes(segment)
    ? segment as Game
    : null;
}

export function getAccessibleGames(role: string | null | undefined): Game[] {
  if (!role) {
    return [];
  }

  if (role === 'owner') {
    return [...GAMES];
  }

  if (role.startsWith('admin/')) {
    const game = role.slice('admin/'.length);

    if ((GAMES as readonly string[]).includes(game)) {
      return [game as Game];
    }
  }

  return [];
}

export function canManageUsers(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function getGameSelectItems(games: readonly Game[]): ConsoleSelectItem[] {
  return games.map(game => ({
    label: GAME_LABELS[game] ?? game,
    value: game,
  }));
}

/**
 * Game navigation: the overview link, then one collapsible group per category.
 * Groups carry a label so the hierarchy (game → category → item) is explicit.
 */
export function getGameNavItems(game: Game): ConsoleNavLink[] {
  const items: ConsoleNavLink[] = [
    {
      label: '概览',
      icon:  'i-lucide-layout-dashboard',
      to:    `/${game}`,
      exact: true,
    },
  ];

  if (game === 'hearthstone') {
    items.push(
      {
        label:    '数据导入与整理',
        icon:     'i-lucide-workflow',
        children: [
          { label: '版本管理', icon: 'i-lucide-git-branch', to: `/${game}/version` },
          { label: '拆包导入', icon: 'i-lucide-package-open', to: `/${game}/unpack-import` },
          { label: 'hsdata导入', icon: 'i-lucide-download', to: `/${game}/hsdata-import` },
          { label: '数据整理', icon: 'i-lucide-box', to: `/${game}/projection` },
        ],
      },
      {
        label:    '数据浏览',
        icon:     'i-lucide-database',
        children: [
          { label: '图片', icon: 'i-lucide-image', to: `/${game}/image` },
          { label: '标签', icon: 'i-lucide-tags', to: `/${game}/tag` },
          { label: '卡牌', icon: 'i-lucide-layers', to: `/${game}/card` },
          { label: '系列', icon: 'i-lucide-folder-open', to: `/${game}/set` },
          { label: '赛制', icon: 'i-lucide-shield-check', to: `/${game}/format` },
          { label: '公告', icon: 'i-lucide-megaphone', to: `/${game}/announcement` },
          { label: '派生关系', icon: 'i-lucide-git-fork', to: `/${game}/derivation` },
          { label: '可用性', icon: 'i-lucide-list-checks', to: `/${game}/legality` },
        ],
      },
      {
        label:    '数据发布',
        icon:     'i-lucide-upload',
        children: [
          { label: '发布', icon: 'i-lucide-upload', to: `/${game}/publish` },
          { label: '远程搜索库', icon: 'i-lucide-database', to: `/${game}/search-publish` },
          { label: '推送', icon: 'i-lucide-cloud-upload', to: `/${game}/push` },
          { label: '提交', icon: 'i-lucide-git-commit-horizontal', to: `/${game}/commit` },
          { label: '冲突', icon: 'i-lucide-git-compare-arrows', to: `/${game}/conflict` },
        ],
      },
    );
  } else if (game === 'magic') {
    items.push(
      {
        label:    '数据导入与整理',
        icon:     'i-lucide-workflow',
        children: [
          { label: 'Scryfall', icon: 'i-lucide-download', to: `/${game}/data-source/scryfall` },
          { label: 'Gatherer', icon: 'i-lucide-globe', to: `/${game}/data-source/gatherer` },
          { label: 'MTGJSON', icon: 'i-lucide-folder', to: `/${game}/data-source/mtgjson` },
          { label: 'MTGCH', icon: 'i-lucide-file-json', to: `/${game}/data-source/mtgch` },
          { label: 'MTGA 注音', icon: 'i-lucide-languages', to: `/${game}/data-source/mtga` },
          { label: '系列导入', icon: 'i-lucide-folder-down', to: `/${game}/set-import` },
          { label: '卡牌数据整理', icon: 'i-lucide-box', to: `/${game}/project` },
          { label: '待处理事项', icon: 'i-lucide-clipboard-list', to: `/${game}/review` },
        ],
      },
      {
        label:    '卡牌与资料',
        icon:     'i-lucide-database',
        children: [
          { label: '卡牌', icon: 'i-lucide-layers', to: `/${game}/card` },
          { label: '系列', icon: 'i-lucide-folder-open', to: `/${game}/set` },
          { label: '禁限牌报告', icon: 'i-lucide-shield-check', to: `/${game}/format` },
          // Only hosts whose layer ships the announcement page resolve this route; others drop it in isRouteAccessible.
          { label: '公告', icon: 'i-lucide-megaphone', to: `/${game}/announcement` },
          { label: '可用性', icon: 'i-lucide-list-checks', to: `/${game}/legality` },
          { label: '规则', icon: 'i-lucide-book-open', to: `/${game}/rule` },
          { label: '卡名注音', icon: 'i-lucide-languages', to: `/${game}/ruby` },
          { label: '收录范围', icon: 'i-lucide-filter', to: `/${game}/ambit` },
          { label: '卡牌补全', icon: 'i-lucide-puzzle', to: `/${game}/commits` },
          { label: '卡图导入', icon: 'i-lucide-image', to: `/${game}/image-import` },
        ],
      },
      {
        label:    '数据发布',
        icon:     'i-lucide-upload',
        children: [
          { label: '发布', icon: 'i-lucide-upload', to: `/${game}/publish` },
          // Only hosts whose layer ships the search-publish page resolve this route.
          { label: '远程搜索库', icon: 'i-lucide-database', to: `/${game}/search-publish` },
        ],
      },
    );
  } else if (game === 'pokemon') {
    items.push(
      {
        label:    '卡图',
        icon:     'i-lucide-image',
        children: [
          { label: '下载', icon: 'i-lucide-download', to: `/${game}/card-image/download` },
          { label: '浏览', icon: 'i-lucide-image', to: `/${game}/card-image`, exact: true },
          { label: '待确认', icon: 'i-lucide-clipboard-check', to: `/${game}/card-image/review` },
          { label: '文件管理', icon: 'i-lucide-hard-drive', to: `/${game}/card-image/files` },
        ],
      },
      {
        label:    '数据源',
        icon:     'i-lucide-database',
        children: [
          { label: 'CardCorpus 导入', icon: 'i-lucide-download', to: `/${game}/data-source/cardcorpus` },
        ],
      },
      {
        label:    '数据投影',
        icon:     'i-lucide-workflow',
        children: [
          { label: '人工身份决定', icon: 'i-lucide-user-cog', to: `/${game}/identity-decisions` },
          { label: '收录范围决定', icon: 'i-lucide-filter', to: `/${game}/ambit-decisions` },
          { label: '卡牌数据投影', icon: 'i-lucide-box', to: `/${game}/projection` },
          { label: '身份变化确认', icon: 'i-lucide-shield-alert', to: `/${game}/drift` },
        ],
      },
      {
        label:    '数据发布',
        icon:     'i-lucide-upload',
        children: [
          { label: '发布', icon: 'i-lucide-upload', to: `/${game}/publish` },
          { label: '远程搜索库', icon: 'i-lucide-database', to: `/${game}/search-publish` },
        ],
      },
    );
  } else if (game === 'yugioh') {
    items.push(
      {
        label:    '数据导入与整理',
        icon:     'i-lucide-workflow',
        children: [
          { label: 'Neuron 官方库', icon: 'i-lucide-globe', to: `/${game}/data-source/neuron` },
          { label: 'CNOCG 官方库', icon: 'i-lucide-globe', to: `/${game}/data-source/cnocg` },
          { label: '卡牌数据投影', icon: 'i-lucide-box', to: `/${game}/projection` },
          { label: '卡图导入', icon: 'i-lucide-image', to: `/${game}/image-import` },
        ],
      },
      {
        label:    '数据浏览',
        icon:     'i-lucide-database',
        children: [
          { label: '卡牌', icon: 'i-lucide-layers', to: `/${game}/card` },
          { label: '系列', icon: 'i-lucide-folder-open', to: `/${game}/set` },
          { label: '赛制', icon: 'i-lucide-shield-check', to: `/${game}/format` },
          { label: '公告', icon: 'i-lucide-megaphone', to: `/${game}/announcement` },
          { label: '可用性', icon: 'i-lucide-list-checks', to: `/${game}/legality` },
        ],
      },
      {
        label:    '数据发布',
        icon:     'i-lucide-upload',
        children: [
          { label: '发布', icon: 'i-lucide-upload', to: `/${game}/publish` },
          { label: '远程搜索库', icon: 'i-lucide-database', to: `/${game}/search-publish` },
        ],
      },
    );
  } else {
    items.push(
      {
        label:    '数据浏览',
        icon:     'i-lucide-database',
        children: [
          { label: '卡牌', icon: 'i-lucide-layers', to: `/${game}/card` },
          { label: '系列', icon: 'i-lucide-folder-open', to: `/${game}/set` },
          { label: '赛制', icon: 'i-lucide-shield-check', to: `/${game}/format` },
          { label: '公告', icon: 'i-lucide-megaphone', to: `/${game}/announcement` },
        ],
      },
    );
  }

  return items;
}

export function getUserNavItems(): ConsoleNavLink[] {
  return [
    {
      label: '用户',
      icon:  'i-lucide-users',
      to:    '/user',
    },
  ];
}

export function getDevNavItems(): ConsoleNavLink[] {
  return [
    {
      label: 'Task 测试',
      icon:  'i-lucide-flask-conical',
      to:    '/test/task-card',
    },
  ];
}
