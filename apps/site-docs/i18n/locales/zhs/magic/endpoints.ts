export default {
  intro: {
    magic: '万智牌游戏信息',
  },
  catalog: {
    'catalog':     '列出支持的万智牌枚举目录',
    'category':    '卡牌类别',
    'rarity':      '稀有度',
    'layout':      '卡牌版式',
    'locale':      '支持的语言',
    'legality':    '赛制合法性',
    'format':      '赛制',
    'color':       '颜色',
    'mana-symbol': '法术力符号',
    'symbol':      '全部符号',
  },
  card: {
    summary: '按 ID、语言与部分索引获取卡牌视图',
    random:  '获取随机卡牌 ID',
    named:   '按精确本地化名称获取卡牌 ID',
  },
  announcement: {
    list:   '按日期倒序列出公告',
    detail: '按 ID 获取公告',
  },
  format: {
    list: '获取赛制列表',
    full: '获取完整的赛制信息',
  },
  print: {
    basic: '按卡牌、系列、编号、语言与部分索引获取印刷版本',
  },
  set: {
    detail: '按 ID 获取系列',
  },
  rule: {
    content:  '按原文顺序获取已保存的规则条目，包含层级和文本标记。缺失的译文会省略。',
    list:     '列出已发布的规则手册。',
    meta:     '获取版本信息、已保存文本的统计数据及源文件信息。省略版本和语言时返回最新版本的原文信息。',
    text:     '获取已保存的 UTF-8 纯文本规则。文本保留规则编号，条目之间空一行。缺失的译文会省略。',
    versions: '按从新到旧的顺序列出规则手册已发布的版本及各版本可用的语言。',
  },
};
