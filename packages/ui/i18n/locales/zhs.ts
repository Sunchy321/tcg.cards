export default {
  banHistory: {
    saveSvg:    '保存 SVG',
    savePng:    '保存 PNG',
    saveFailed: '图表保存失败，请重试。',
    cards:      '张',
    change:     '较上期 {delta}',
    same:       '较上期持平',
    tighter:    '收紧',
    easier:     '放宽',
    total:      '共 {count} 张',
    first:      '首期',
  },
  search: {
    error: {
      'unknown-token':        '未知符号',
      'unknown-command':      '未知命令{name}',
      'mixed-separator':      '「{value}」里混用了多种分隔符，同一取值内请只使用一种分隔符',
      'empty-term':           '「{value}」里存在空项，请检查分隔符是否多余（分隔符后不能有空格）',
      'fallback':             '查询无法解析，请检查写法后重试',
      'invalid-query':        '查询条件无效，请检查取值',
      'invalid-operator':     '不支持的运算符',
      'invalid-regex':        '无效的正则表达式',
      'unknown-action':       '未知的搜索类型',
      'empty-input':          '请输入搜索条件',
      'not-toplevel-command': '该命令只能写在查询最外层',
      'invalid-command-kind': '命令类型无效',
      'no-raw-command':       '当前搜索不支持裸词查询',
      'no-pattern-match':     '查询格式不匹配',
    },

    separator: {
      '&': '且',
      '|': '或',
    },

    operator: {
      'match':            '匹配',
      'has-print':        '存在印刷为',
      'not-match':        '不匹配',
      'not-has-print':    '不存在印刷为',
      'equal':            '等于',
      'not-equal':        '不等于',
      'less-than':        '小于',
      'less-or-equal':    '等于或小于',
      'greater-than':     '大于',
      'greater-or-equal': '等于或大于',

      'include':     '包含',
      'not-include': '不包含',
      'is':          '是',
      'is-not':      '不是',

      'count-is':               '数量是',
      'count-is-not':           '数量不是',
      'count-greater-than':     '数量大于',
      'count-greater-or-equal': '数量等于或大于',
      'count-less-than':        '数量小于',
      'count-less-or-equal':    '数量等于或小于',

      'fully-match':     '完全匹配',
      'not-fully-match': '不完全匹配',
    },

    qualifier: {
      '!': '并非',
    },
  },
  settings: {
    $self:                  '设置',
    account:                '账户',
    login:                  '登录',
    loginFailed:            '登录失败',
    loginSuccess:           '登录成功',
    loginRequired:          '请先登录，再查看账户设置。',
    logout:                 '退出登录',
    logoutSuccess:          '已退出登录',
    register:               '注册',
    registerFailed:         '注册失败',
    registerSuccess:        '账户创建成功',
    createAccount:          '创建账户',
    alreadyHaveAccount:     '已有账户？',
    displayName:            '显示名称',
    email:                  '邮箱',
    password:               '密码',
    namePlaceholder:        '你的名字',
    emailPlaceholder:       '你的邮箱地址',
    passwordPlaceholder:    '输入密码',
    newPasswordPlaceholder: '至少 8 个字符',
    changePassword:         '修改密码',
    currentPassword:        '当前密码',
    newPassword:            '新密码',
    passwordUpdated:        '密码修改成功',
    save:                   '保存',
    updateSuccess:          '更新成功',
    updateFailed:           '更新失败',
    role:                   {
      owner:     '站长',
      admin:     '管理员',
      gameAdmin: '游戏管理员',
      user:      '普通用户',
    },
    general: {
      $self:      '通用',
      uiLanguage: '界面语言',
      theme:      '主题',
      themeLight: '浅色',
      themeDark:  '深色',
      themeAuto:  '自动',
    },
    game: {
      $self:    '游戏',
      language: '游戏语言',
    },
  },

  yugioh: {
    detail: {
      changeHistory:     '禁限变更记录',
      formatLegality:    '赛制可用性',
      allFormats:        '所有赛制',
      cardLanguage:      '卡牌语言',
      translationSource: '译文来源',
    },
    settings: {
      cardLanguage:         '卡牌语言',
      sourceOrder:          '译文来源优先级',
      sourceOrderHelp:      '左右拖动来源方块，调整各语言的优先顺序。',
      sourceOrderForLocale: '{locale}译文来源',
      sourceItemAriaLabel:  '{source}，当前优先级第 {position}。使用左右方向键调整顺序。',
      sourceStandard:       '标准译文',
      sourceMasterDuel:     'Master Duel',
      sourceYgopro:         'YGOPRO',
      sourceNwbbs:          'NWBBS',
      sourceCnocg:          'CNOCG',
      sourceBabelcdb:       'BabelCDB',
    },
    search: {
      '$self':       '卡牌搜索',
      'emptyQuery':  '输入关键词搜索卡牌',
      'hint':        '可以按卡名、效果文本或灵摆文本搜索。',
      'noResult':    '没有找到匹配的卡牌。',
      'failed':      '搜索失败，请稍后重试。',
      'resultCount': '共 {count} 张卡牌',
      'loading':     '正在搜索…',
      'previous':    '上一页',
      'next':        '下一页',

      'full-command': {
        raw: '卡名包含{value}',
      },

      'command': {
        'name':          '卡名',
        'text':          '文本',
        'pendulum-text': '灵摆文本',
        'lang':          '语言',
        'ambit':         '收录范围',
      },
      'parameter': {
        lang: {
          ja:  '日语',
          en:  '英语',
          zhs: '简体中文',
          ae:  '亚洲英文',
          ko:  '韩语',
          fr:  '法语',
          de:  '德语',
          it:  '意大利语',
          es:  '西班牙语',
          pt:  '葡萄牙语',
        },
        ambit: {
          primary:    '常规',
          additional: '附加',
          full:       '全部',
        },
      },
    },
  },

  cardArtistCredit: '画师 · {name}',

  statusGuide: {
    title:         '状态图标说明',
    scoreValue:    '{score} 分',
    facetsTrigger: '查看{name}的分类',
    groups:        {
      legality:    '合法性',
      cardUpdates: '卡牌更新',
      other:       '其他',
    },
    yugioh: {
      'banned': {
        name:        '禁止',
        description: '卡组中不能加入这张卡。',
      },
      'restricted': {
        name:        '限制',
        description: '主卡组、额外卡组和副卡组合计最多可加入 1 张同名卡。',
      },
      'semi-restricted': {
        name:        '准限制',
        description: '主卡组、额外卡组和副卡组合计最多可加入 2 张同名卡。',
      },
      'legal': {
        name:        '无限制',
        description: '按赛制的常规规则使用，通常同名卡合计最多可加入 3 张。',
      },
    },
    statuses: {
      'banned': {
        name:        '禁止',
        description: '这张牌在该赛制中被禁用。',
      },
      'banned-as-commander': {
        name:        '禁止用作指挥官',
        description: '这张牌不能担任指挥官。符合其他构筑规则时，仍可放入套牌。',
      },
      'banned-as-companion': {
        name:        '禁止用作行侣',
        description: '这张牌不能被指定为行侣。符合其他构筑规则时，仍可放入套牌。',
      },
      'banned-in-bo1': {
        name:        '在 BO1 中禁止',
        description: '这张牌仅在一局定胜负（BO1）的对局中禁用。',
      },
      'banned-in-card-pool': {
        name:        '随机池禁用',
        description: '这张牌被排除在随机卡池之外。能否通过其他方式获得，取决于赛制规则和卡牌效果。',
      },
      'banned-in-deck': {
        name:        '构筑禁用',
        description: '这张牌不能放入套牌，但仍可在对局中随机生成。',
      },
      'suspended': {
        name:        '暂缓',
        description: '这张牌在该赛制中暂时停用，期间不能放入套牌。',
      },
      'nerf': {
        name:        '削弱',
        description: '这张牌在平衡性调整中被削弱。',
      },
      'bugged': {
        name:        '存在问题',
        description: '这张牌存在影响其表现的已知问题。',
      },
      'restricted': {
        name:        '限制',
        description: '同一副套牌连同备牌合计只能使用这张牌一张。',
      },
      'minor': {
        name:        '次要',
        description: '对局中可直接获得、通常不属于赛制主要牌池的辅助内容。',
      },
      'tweak': {
        name:        '调整',
        description: '这张牌经过平衡性调整，可能同时包含增强和削弱。',
      },
      'rework': {
        name:        '重做',
        description: '这张牌的能力或玩法有明显变化。',
      },
      'legal': {
        name:        '可用',
        description: '这张牌可按该赛制的常规规则使用。',
      },
      'buff': {
        name:        '增强',
        description: '这张牌在平衡性调整中被增强。',
      },
      'bugfix': {
        name:        'Bug 修复',
        description: '这张牌的一个问题已修复。',
      },
      'game-changer': {
        name:        '主宰牌',
        description: '这张牌会占用所选指挥官分级允许使用的主宰牌名额。',
      },
      'derived': {
        name:        '派生',
        description: '这张牌可在同一赛制的对局中由其他卡牌生成。',
      },
      'revert': {
        name:        '回调',
        description: '这张牌先前的一项改动已撤销。',
      },
      'text-fix': {
        name:        '文本修正',
        description: '这张牌的文字错误已修正。',
      },
      'text-adjust': {
        name:        '文本调整',
        description: '这张牌的文字表述有调整。',
      },
      'score': {
        name:        '分值',
        description: '在采用积分表的赛制中，数字表示这张牌的分值。',
      },
      'extend': {
        name:        '系列扩充',
        description: '现有系列推出了补充卡牌。',
      },
      'cosmetic': {
        name:        '仅外观',
        description: '这张牌仅用于外观展示，不影响对局。',
      },
      'unavailable': {
        name:        '不可用',
        description: '这张牌不在该赛制的可用牌池内，例如已经轮换出去。',
      },
      'unknown': {
        name:        '未知状态',
        description: '这张牌或这项变更的状态未知。',
      },
      'format_birth': {
        name:        '赛制上线',
        description: '该赛制开始开放。',
      },
      'format_death': {
        name:        '赛制下架',
        description: '该赛制已停止开放。',
      },
    },
  },

  header: {
    settings: '设置',
  },

  searchBox: {
    label: '搜索卡牌',
  },

  seriesCatalog: {
    title:        '系列',
    types:        '系列类型',
    all:          '全部系列',
    major:        '主要系列',
    majorOnly:    '只看主要系列',
    search:       '搜索系列名称或代码…',
    year:         '发行年份',
    allYears:     '全部年份',
    undated:      '日期未知',
    sort:         '排序方式',
    newest:       '发行时间：新 → 旧',
    oldest:       '发行时间：旧 → 新',
    byName:       '名称排序',
    total:        '{count} 个系列',
    clear:        '清除筛选',
    name:         '系列名称',
    code:         '代码',
    type:         '类型',
    releaseDate:  '发行日期',
    parent:       '所属系列',
    children:     '{count} 个附属系列',
    childrenOf:   '「{name}」的附属系列',
    removeParent: '移除所属系列筛选',
    loading:      '正在加载系列…',
    loadFailed:   '系列加载失败，请重试。',
    retry:        '重试',
    empty:        '未找到匹配的系列，请调整搜索词或筛选条件。',
    range:        '{start}–{end} / {total}',
    pageSize:     '每页数量',
    perPage:      '每页 {count} 条',
    other:        '其他',
  },

  footer: {
    dataSources: '数据来源',
  },

  announcement: {
    empty:         '暂无公告',
    itemCountUnit: '条',
  },

  ambit: {
    primary:    '常规',
    additional: '附加',
    full:       '全部',
    widened:    '已放宽：{level}',
  },

  locale: {
    '$self': '简体中文',

    'en':  '英语',
    'de':  '德语',
    'es':  '西班牙语',
    'fr':  '法语',
    'it':  '意大利语',
    'ja':  '日语',
    'ko':  '韩语',
    'mx':  '墨西哥语',
    'pl':  '波兰语',
    'pt':  '葡萄牙语',
    'ru':  '俄语',
    'th':  '泰语',
    'zhs': '简体中文',
    'zht': '繁体中文',
    'he':  '希伯来语',
    'la':  '拉丁语',
    'grc': '古希腊语',
    'ar':  '阿拉伯语',
    'sa':  '梵文',
    'ph':  '非瑞克西亚文',
    'dw':  '矮人语',
    'tlh': '克林贡语',

    'en:asia': '英文（亚洲）',
    'zhs:pro': '简体中文（YGOPro)',
    'zhs:nw':  '简体中文（NW）',
    'zhs:cn':  '简体中文（CN）',
    'zhs:md':  '简体中文（MD）',
  },
};
