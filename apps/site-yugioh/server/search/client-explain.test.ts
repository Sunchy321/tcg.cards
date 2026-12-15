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
      'full-command': { raw: '卡名包含{value}' },
      command: {
        name: '卡名',
        text: '文本',
        'pendulum-text': '灵摆文本',
        lang: '语言',
        ambit: '收录范围',
      },
      parameter: {
        lang: {
          ja: '日语', en: '英语', zhs: '简体中文', ae: '亚洲英文', ko: '韩语',
          fr: '法语', de: '德语', it: '意大利语', es: '西班牙语', pt: '葡萄牙语',
        },
        ambit: { primary: '常规', additional: '附加', full: '全部' },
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
      is: ' is ',
      'is-not': ' isn\'t ',
    },
    qualifier: { '!': 'not' },
  },
  yugioh: {
    search: {
      'full-command': { raw: 'Name contains {value}' },
      command: {
        name: 'Name',
        text: 'Text',
        'pendulum-text': 'Pendulum text',
        lang: 'Language',
        ambit: 'Card pool',
      },
      parameter: {
        lang: { zhs: 'Simplified Chinese', ja: 'Japanese', en: 'English' },
        ambit: { primary: 'Standard', additional: 'Additional', full: 'All' },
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
