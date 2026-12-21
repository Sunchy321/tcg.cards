export default {
  pokemon: {
    $self:    '宝可梦集换式卡牌游戏',
    advanced: '高级搜索',
    sets:     '扩充包',
    news:     '公告',

    detail: {
      notFoundTitle:   '找不到卡牌',
      notFoundMessage: '无法找到这张卡牌。',
      noText:          '暂无卡文',
      showingLanguage: '当前显示{language}卡文',
      set:             '系列',
      number:          '编号',
      rarity:          '稀有度',
      printLanguage:   '印刷语言',
      release:         '发行日期：',
      showAllSets:     '显示全部 {n} 个系列',
      cardJson:        '卡牌 JSON',
      printJson:       '印刷 JSON',
      links:           {
        'title':         '外部链接',
        'pokemontcg-io': 'PokémonTCG.io',
        'tcgdex':        'TCGdex',
        'tcgplayer':     'TCGplayer',
        'cardmarket':    'Cardmarket',
      },
    },
  },

  lang: {
    '$self': '简体中文',

    'en':  '英语',
    'de':  '德语',
    'es':  '西班牙语',
    'fr':  '法语',
    'id':  '印度尼西亚语',
    'it':  '意大利语',
    'ja':  '日语',
    'ko':  '韩语',
    'mx':  '墨西哥语',
    'nl':  '荷兰语',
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

  search: {
    error: {
      'unknown-token':   '未知符号',
      'unknown-command': '未知命令{name}',
      'mixed-separator': '「{value}」里混用了多种分隔符，同一取值内请只使用一种分隔符',
      'empty-term':      '「{value}」里存在空项，请检查分隔符是否多余（分隔符后不能有空格）',
      'fallback':        '查询无法解析，请检查写法后重试',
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
    },

    qualifier: {
      '!': '并非',
    },
  },

  settings: {
    $self:       '设置',
    account:     '账户',
    notLoggedIn: '尚未登录。',

    login:              '登录',
    loginFailed:        '登录失败',
    loginSuccess:       '登录成功',
    loginRequired:      '请登录后再访问账户设置。',
    logout:             '退出登录',
    logoutSuccess:      '已退出登录',
    register:           '注册',
    registerFailed:     '注册失败',
    registerSuccess:    '账户创建成功',
    createAccount:      '创建账户',
    alreadyHaveAccount: '已有账户？',

    profile:     '个人资料',
    displayName: '显示名称',
    email:       '邮箱',
    password:    '密码',

    emailPlaceholder:       '你的邮箱地址',
    passwordPlaceholder:    '输入密码',
    namePlaceholder:        '你的名字',
    newPasswordPlaceholder: '至少 8 个字符',

    changePassword:  '修改密码',
    currentPassword: '当前密码',
    newPassword:     '新密码',
    passwordUpdated: '密码修改成功',

    save:          '保存',
    updateSuccess: '更新成功',
    updateFailed:  '更新失败',

    dangerZone: '危险操作',

    role: {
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
      $self:            '游戏',
      language:         '游戏语言',
      searchLayout:     '搜索布局',
      searchLayoutGrid: '网格',
      searchLayoutList: '列表',
      setAsDefault:     '设为默认',
      resetToDefault:   '重置为默认',
    },
  },
};
