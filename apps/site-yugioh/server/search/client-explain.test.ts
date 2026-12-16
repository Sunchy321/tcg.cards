import { expect, test } from 'bun:test';

import { explain } from '../../app/search';
import { createSearchExplainI18n } from '../../app/search/explain';

/** Resolves a dot-separated message path from one test locale object. */
function readPath(locale: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, key) => {
    if (value == null || typeof value !== 'object') {
      return undefined;
    }
    return (value as Record<string, unknown>)[key];
  }, locale);
}

/** Translates one already-resolved message key with optional placeholders. */
function translateResolved(locale: Record<string, unknown>, key: string, args?: Record<string, unknown>) {
  let message = String(readPath(locale, key) ?? key);
  for (const [name, value] of Object.entries(args ?? {})) {
    message = message.replaceAll(`{${name}}`, String(value));
  }
  return message;
}

const operatorZh = {
  match:            '匹配',
  'has-print':      '存在印刷为',
  'not-match':      '不匹配',
  'not-has-print':  '不存在印刷为',
  equal:            '等于',
  'not-equal':      '不等于',
  'less-than':      '小于',
  'less-or-equal':  '等于或小于',
  'greater-than':   '大于',
  'greater-or-equal': '等于或大于',
  include:          '包含',
  'not-include':    '不包含',
  is:               '是',
  'is-not':         '不是',
  'count-is':       '数量是',
  'count-is-not':   '数量不是',
  'count-greater-than': '数量大于',
  'count-greater-or-equal': '数量等于或大于',
  'count-less-than': '数量小于',
  'count-less-or-equal': '数量等于或小于',
  'fully-match':    '完全匹配',
  'not-fully-match': '不完全匹配',
  'not-greater-than':     '不大于',
  'not-greater-or-equal': '不满足大于或等于',
  'not-less-than':        '不小于',
  'not-less-or-equal':    '不满足小于或等于',
  'strict-include':       '严格包含',
  'not-strict-include':   '不严格包含',
  subset:                 '是以下集合的子集：',
  'not-subset':           '不是以下集合的子集：',
  'strict-subset':        '是以下集合的严格子集：',
  'not-strict-subset':    '不是以下集合的严格子集：',
};

const zhs = {
  search: {
    error: {
      'unknown-command': '未知命令{name}',
      'invalid-operator': '不支持的运算符',
      'invalid-query': '查询条件无效',
      fallback: '查询无法解析，请检查写法后重试',
    },
    separator: { '&': '且', '|': '或' },
    operator:  operatorZh,
    qualifier: { '!': '并非' },
  },
  yugioh: {
    search: {
      'full-command': {
        raw:                      '卡名包含{value}',
        'format-available':       '在{format}模式中可用',
        'format-with-status':     '在{format}模式中的状态为{status}',
        'format-with-status-not': '在{format}模式中的状态不为{status}',
        'format-points':          '在{format}模式中积分{operator}{value}',
        'format-points-not':      '在{format}模式中不满足积分{operator}{value}',
        'order':                  '按{value}排序',
        'order-ascending':        '按{value}升序排序',
        'order-descending':       '按{value}降序排序',
      },
      listSeparator: '、',
      command: {
        name: '卡名',
        text: '文本',
        'pendulum-text': '灵摆文本',
        type: '类型',
        attribute: '属性',
        race: '种族',
        level: '等级',
        rank: '阶级',
        link: '连接值',
        scale: '灵摆刻度',
        'link-arrow': '连接箭头',
        attack: '攻击力',
        defense: '守备力',
        code: '卡牌码',
        password: '卡密',
        cid: 'CID',
        lang: '语言',
        ambit: '收录范围',
        format: '赛制',
        order: '排序',
      },
      parameter: {
        unknown: '未知',
        lang: {
          ja: '日语', en: '英语', zhs: '简体中文', ae: '亚洲英文', ko: '韩语',
          fr: '法语', de: '德语', it: '意大利语', es: '西班牙语', pt: '葡萄牙语',
        },
        ambit: { primary: '常规', additional: '附加', full: '全部' },
        type: {
          monster: '怪兽',
          spell: '魔法',
          trap: '陷阱',
          normal: '通常',
          effect: '效果',
          pendulum: '灵摆',
          link: '连接',
          token: '衍生物',
          'quick-play': '速攻',
        },
        attribute: {
          earth: '地', water: '水', fire: '火', wind: '风', light: '光', dark: '暗', divine: '神',
        },
        race: {
          dragon: '龙族', spellcaster: '魔法师族', warrior: '战士族', cyberse: '电子界族',
        },
        'link-arrow': {
          '1': '左下(1)', '2': '下(2)', '3': '右下(3)', '4': '左(4)',
          '6': '右(6)', '7': '左上(7)', '8': '上(8)', '9': '右上(9)',
        },
        format: {
          'ocg':         '标准 OCG',
          'ocg-genesys': 'OCG Genesys',
        },
        'format-status': {
          'legal':        '无限制',
          'limited':      '限制',
          'semi-limited': '准限制',
          'banned':       '禁止',
          'unavailable':  '不可用',
          'score':        '积分',
        },
        'points-operator': {
          '>':  '大于',
          '>=': '大于或等于',
          '<':  '小于',
          '<=': '小于或等于',
          '=':  '等于',
        },
        order: {
          name: '卡名', id: '卡牌码', level: '等级', rank: '阶级',
          link: '连接值', attack: '攻击力', defense: '守备力',
        },
      },
    },
  },
};

const en = {
  search: {
    error: {
      'unknown-command': 'unknown command {name}',
      'invalid-operator': 'Unsupported operator',
      'invalid-query': 'Invalid query value',
      fallback: 'The query could not be parsed — please review the syntax',
    },
    separator: { '&': 'and', '|': 'or' },
    operator: {
      ...operatorZh,
      include: ' includes ',
      'not-include': ' doesn\'t include ',
      is: ' is ',
      'is-not': ' isn\'t ',
      equal: ' is equal to ',
      'not-equal': ' isn\'t equal to ',
      'less-than': ' is less than',
      'less-or-equal': ' is less than or equal to ',
      'greater-than': ' is greater than',
      'greater-or-equal': ' is greater than or equal to ',
      'strict-include': ' strictly includes ',
      'not-strict-include': ' does not strictly include ',
      subset: ' is a subset of ',
      'not-subset': ' is not a subset of ',
      'strict-subset': ' is a proper subset of ',
      'not-strict-subset': ' is not a proper subset of ',
      'not-greater-than': ' is not greater than ',
      'not-greater-or-equal': ' is not greater than or equal to ',
      'not-less-than': ' is not less than ',
      'not-less-or-equal': ' is not less than or equal to ',
    },
    qualifier: { '!': 'not' },
  },
  yugioh: {
    search: {
      'full-command': {
        raw:                      'Name contains {value}',
        'format-available':       'Available in {format}',
        'format-with-status':     'Status is {status} in {format}',
        'format-with-status-not': 'Status is not {status} in {format}',
        'format-points':          'Points in {format} are {operator} {value}',
        'format-points-not':      'Points in {format} are not {operator} {value}',
        'order':                  'order by {value}',
        'order-ascending':        'order by {value} ascending',
        'order-descending':       'order by {value} descending',
      },
      listSeparator: ', ',
      command: {
        name: 'Name',
        text: 'Text',
        'pendulum-text': 'Pendulum text',
        type: 'Type',
        attribute: 'Attribute',
        race: 'Race',
        level: 'Level',
        rank: 'Rank',
        link: 'Link rating',
        scale: 'Pendulum scale',
        'link-arrow': 'Link arrows',
        attack: 'Attack',
        defense: 'Defense',
        code: 'Card code',
        password: 'Card password',
        cid: 'CID',
        lang: 'Language',
        ambit: 'Card pool',
        format: 'Format',
        order: 'Order',
      },
      parameter: {
        unknown: 'unknown',
        lang: { zhs: 'Simplified Chinese', ja: 'Japanese', en: 'English' },
        ambit: { primary: 'Standard', additional: 'Additional', full: 'All' },
        type: { monster: 'Monster', effect: 'Effect', pendulum: 'Pendulum' },
        attribute: { dark: 'Dark', light: 'Light' },
        race: { dragon: 'Dragon' },
        'link-arrow': { '4': 'left (4)', '7': 'top-left (7)', '8': 'top (8)' },
        format: {
          'ocg':         'Standard OCG',
          'ocg-genesys': 'OCG Genesys',
        },
        'format-status': {
          'legal':        'unlimited',
          'limited':      'limited',
          'semi-limited': 'semi-limited',
          'banned':       'banned',
          'unavailable':  'unavailable',
          'score':        'scored',
        },
        'points-operator': {
          '>':  'greater than',
          '>=': 'greater than or equal to',
          '<':  'less than',
          '<=': 'less than or equal to',
          '=':  'equal to',
        },
        order: {
          name: 'name', id: 'card code', level: 'level', rank: 'rank',
          link: 'link rating', attack: 'attack', defense: 'defense',
        },
      },
    },
  },
};

const zhI18n = createSearchExplainI18n(
  (key, args) => translateResolved(zhs, key, args),
  key => readPath(zhs, key) != null,
);

const enI18n = createSearchExplainI18n(
  (key, args) => translateResolved(en, key, args),
  key => readPath(en, key) != null,
);

test('explains raw and text command families in product language', () => {
  expect(explain.explain('青眼', zhI18n)).toEqual({ type: 'result', text: '卡名包含青眼' });
  expect(explain.explain('n:青眼', zhI18n)).toEqual({ type: 'result', text: '卡名包含青眼' });
  expect(explain.explain('x:破坏', zhI18n)).toEqual({ type: 'result', text: '文本包含破坏' });
  expect(explain.explain('px:破坏', zhI18n)).toEqual({ type: 'result', text: '灵摆文本包含破坏' });
});

test('explains language and ambit values with localized labels', () => {
  expect(explain.explain('l:zhs', zhI18n)).toEqual({ type: 'result', text: '语言是简体中文' });
  expect(explain.explain('l:zhs,ja', zhI18n)).toEqual({ type: 'result', text: '语言是简体中文、日语' });
  expect(explain.explain('lang!:ja', zhI18n)).toEqual({ type: 'result', text: '语言不是日语' });
  expect(explain.explain('ambit:primary', zhI18n)).toEqual({ type: 'result', text: '收录范围是常规' });
  expect(explain.explain('l:xx', zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  expect(explain.explain('ambit:visible', zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  expect(explain.explain('ambit>=additional', zhI18n)).toEqual({
    type: 'result',
    text: '收录范围等于或大于附加',
  });
});

test('explains boolean combinations and English captions', () => {
  expect(explain.explain('name:draw', enI18n)).toEqual({ type: 'result', text: 'Name includes draw' });
  expect(explain.explain('name:青眼 | text:破坏', zhI18n)).toEqual({
    type: 'result',
    text: '卡名包含青眼 或 文本包含破坏',
  });
});

test('returns localized errors for unknown commands and invalid operators', () => {
  const unknown = explain.explain('foo:bar', zhI18n);
  expect(unknown.type).toBe('error');
  expect(unknown.text).toContain('未知命令');

  const invalid = explain.explain('name<foo', zhI18n);
  expect(invalid.type).toBe('error');
  expect(invalid.text).toContain('不支持');
});

test('explains type, attribute, and race tokens with localized labels', () => {
  expect(explain.explain('t:monster', zhI18n)).toEqual({ type: 'result', text: '类型包含怪兽' });
  expect(explain.explain('type:monster,effect', zhI18n)).toEqual({
    type: 'result',
    text: '类型包含怪兽、效果',
  });
  expect(explain.explain('type=monster', zhI18n)).toEqual({ type: 'result', text: '类型等于怪兽' });
  expect(explain.explain('attr:dark', zhI18n)).toEqual({ type: 'result', text: '属性是暗' });
  expect(explain.explain('race:dragon', zhI18n)).toEqual({ type: 'result', text: '种族是龙族' });
  expect(explain.explain('attribute:dark', enI18n)).toEqual({ type: 'result', text: 'Attribute is Dark' });

  for (const query of ['type:bogus', 'attribute:shadow', 'race:god', 'type:monster,']) {
    expect(explain.explain(query, zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  }
});

test('explains numeric card stats including unknown attack and defense', () => {
  expect(explain.explain('lv>=4', zhI18n)).toEqual({ type: 'result', text: '等级等于或大于4' });
  expect(explain.explain('rk:4', zhI18n)).toEqual({ type: 'result', text: '阶级是4' });
  expect(explain.explain('lk:2', zhI18n)).toEqual({ type: 'result', text: '连接值是2' });
  expect(explain.explain('pendulum-scale:4', zhI18n)).toEqual({ type: 'result', text: '灵摆刻度是4' });
  expect(explain.explain('attack:?', zhI18n)).toEqual({ type: 'result', text: '攻击力是未知' });
  expect(explain.explain('def:?', zhI18n)).toEqual({ type: 'result', text: '守备力是未知' });
  expect(explain.explain('!attack>=2500', zhI18n)).toEqual({
    type: 'result',
    text: '攻击力不满足大于或等于2500',
  });
  expect(explain.explain('defense<=2000', enI18n)).toEqual({
    type: 'result',
    text: 'Defense is less than or equal to 2000',
  });

  for (const query of ['level:abc', 'attack>=?', 'defense:1.5']) {
    expect(explain.explain(query, zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  }
});

test('explains exact card identifiers and validation errors', () => {
  expect(explain.explain('code:89631139', zhI18n)).toEqual({ type: 'result', text: '卡牌码是89631139' });
  expect(explain.explain('password:89631139', zhI18n)).toEqual({ type: 'result', text: '卡密是89631139' });
  expect(explain.explain('cid:4007', zhI18n)).toEqual({ type: 'result', text: 'CID是4007' });

  for (const query of ['code:abc', 'password:1234567', 'cid:0']) {
    expect(explain.explain(query, zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  }
});

test('explains link arrow sets with Konami keypad digit labels', () => {
  expect(explain.explain('arrow:78', zhI18n)).toEqual({
    type: 'result',
    text: '连接箭头包含左上(7)、上(8)',
  });
  expect(explain.explain('la>78', zhI18n)).toEqual({
    type: 'result',
    text: '连接箭头严格包含左上(7)、上(8)',
  });
  expect(explain.explain('arrow<=78', zhI18n)).toEqual({
    type: 'result',
    text: '连接箭头是以下集合的子集：左上(7)、上(8)',
  });
  expect(explain.explain('arrow!=78', zhI18n)).toEqual({
    type: 'result',
    text: '连接箭头不等于左上(7)、上(8)',
  });
  expect(explain.explain('arrow:78', enI18n)).toEqual({
    type: 'result',
    text: 'Link arrows includes top-left (7), top (8)',
  });

  for (const query of ['arrow:0', 'arrow:5', 'arrow:77', 'arrow:7a']) {
    expect(explain.explain(query, zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  }
});

test('explains format availability, statuses, and points', () => {
  expect(explain.explain('f:ocg', zhI18n)).toEqual({
    type: 'result',
    text: '在标准 OCG模式中可用',
  });
  expect(explain.explain('f:ocg=banned', zhI18n)).toEqual({
    type: 'result',
    text: '在标准 OCG模式中的状态为禁止',
  });
  expect(explain.explain('!f:ocg=banned', zhI18n)).toEqual({
    type: 'result',
    text: '在标准 OCG模式中的状态不为禁止',
  });
  expect(explain.explain('f:ocg-genesys=score', zhI18n)).toEqual({
    type: 'result',
    text: '在OCG Genesys模式中的状态为积分',
  });
  expect(explain.explain('f:ocg-genesys>100', zhI18n)).toEqual({
    type: 'result',
    text: '在OCG Genesys模式中积分大于100',
  });
  expect(explain.explain('!f:ocg-genesys<=1.5', zhI18n)).toEqual({
    type: 'result',
    text: '在OCG Genesys模式中不满足积分小于或等于1.5',
  });
  expect(explain.explain('f:ocg', enI18n)).toEqual({
    type: 'result',
    text: 'Available in Standard OCG',
  });
  expect(explain.explain('f:ocg-genesys>=100', enI18n)).toEqual({
    type: 'result',
    text: 'Points in OCG Genesys are greater than or equal to 100',
  });

  for (const query of ['f:unknown', 'f:ocg=maybe', 'f:ocg>=', 'f:ocg-genesys=1.2.3']) {
    expect(explain.explain(query, zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  }
  expect(explain.explain('f:ocg=maybe', enI18n)).toEqual({ type: 'error', text: 'Invalid query value' });
});

test('explains order keys and validation errors', () => {
  expect(explain.explain('order:name+', zhI18n)).toEqual({
    type: 'result',
    text: '按卡名升序排序',
  });
  expect(explain.explain('order:level-,name+', zhI18n)).toEqual({
    type: 'result',
    text: '按等级降序排序、按卡名升序排序',
  });
  expect(explain.explain('order:attack', zhI18n)).toEqual({
    type: 'result',
    text: '按攻击力排序',
  });
  expect(explain.explain('order:defense-', enI18n)).toEqual({
    type: 'result',
    text: 'order by defense descending',
  });

  for (const query of ['order:unknown', 'order:name,', 'order:name--']) {
    expect(explain.explain(query, zhI18n)).toEqual({ type: 'error', text: '查询条件无效' });
  }
});
