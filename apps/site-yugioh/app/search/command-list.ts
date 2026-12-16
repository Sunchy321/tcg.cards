import { cc as create } from '#search/client/command/builder';
import * as builtin from '#search/client/command/builtin';
import { defaultTranslate } from '#search/client/translate';

import type { CommonCommandInput } from '#search/command';
import type { I18N } from '#search/client/command';

import { yugiohLocale } from '#model/user-config';
import { model } from '#model/yugioh/search';
import {
  isCardTypeToken,
  parseYugiohFormatFilter,
  parseYugiohLinkArrowValue,
  parseYugiohOrderValue,
  yugiohAttributeMasks,
  yugiohRaceMasks,
} from '#model/yugioh/search/tokens';
import { AMBITS } from '#search/ambit';
import { QueryError } from '#search/command/error';

const cc = create
  .with(model)
  .use({ ...builtin });

const localeCodes = new Set<string>(yugiohLocale.options);
const ambitValues = new Set<string>(AMBITS);

export const raw = cc
  .commands.raw
  .explain((args, i18n) => i18n('$.full-command.raw', { value: args.value }));

export const name = cc
  .commands.name
  .apply({ id: 'name' });

export const text = cc
  .commands.text
  .apply({ id: 'text' });

export const pendulumText = cc
  .commands.pendulumText
  .apply({ id: 'pendulum-text' });

export const lang = cc
  .commands.lang
  .explain((args, i18n) => {
    const rawValue = String(args.value);
    const parts = rawValue.split(',');
    for (const part of parts) {
      if (!localeCodes.has(part)) {
        throw new QueryError({ type: 'invalid-query' });
      }
    }
    const value = parts.map(part => i18n(`$.parameter.lang.${part}`)).join('、');

    return defaultTranslate({ ...args, value }, i18n, 'lang', {
      ':':  'is',
      '!:': 'is-not',
      '=':  'is',
      '!=': 'is-not',
    });
  });

export const ambit = cc
  .commands.ambit
  .explain((args, i18n) => {
    const rawValue = String(args.value);
    if (!ambitValues.has(rawValue)) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const value = i18n(`$.parameter.ambit.${rawValue}`);

    return defaultTranslate({ ...args, value }, i18n, 'ambit', {
      ':':  'is',
      '=':  'equal',
      '<':  'less-than',
      '<=': 'less-or-equal',
      '>':  'greater-than',
      '>=': 'greater-or-equal',
    });
  });

const numberOperatorMap = {
  ':':  'is',
  '!:': 'is-not',
  '=':  'is',
  '!=': 'is-not',
  '>':  'greater-than',
  '!>': 'not-greater-than',
  '>=': 'greater-or-equal',
  '!>=': 'not-greater-or-equal',
  '<':  'less-than',
  '!<': 'not-less-than',
  '<=': 'less-or-equal',
  '!<=': 'not-less-or-equal',
};

/** Explains one numeric command value after validating it. */
function explainNumber(
  args: CommonCommandInput,
  i18n: I18N,
  id: string,
  allowUnknown = false,
) {
  const rawValue = String(args.value);

  if (allowUnknown && rawValue === '?') {
    if (args.operator !== ':' && args.operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }
    return defaultTranslate(
      { ...args, value: i18n('$.parameter.unknown') },
      i18n,
      id,
      numberOperatorMap,
    );
  }

  if (!/^\d+$/.test(rawValue)) {
    throw new QueryError({ type: 'invalid-query' });
  }

  return defaultTranslate(args, i18n, id, numberOperatorMap);
}

export const type = cc
  .commands.type
  .explain((args, i18n) => {
    const tokens = String(args.value).split(',');
    if (tokens.length === 0 || tokens.some(token => token === '' || !isCardTypeToken(token))) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const value = tokens
      .map(token => i18n(`$.parameter.type.${token}`))
      .join(i18n('$.listSeparator'));

    return defaultTranslate({ ...args, value }, i18n, 'type', {
      ':':  'include',
      '!:': 'not-include',
      '=':  'equal',
      '!=': 'not-equal',
    });
  });

/** Explains one mapped token command such as attribute or race. */
function explainToken(
  args: CommonCommandInput,
  i18n: I18N,
  id: string,
  tokens: Record<string, number>,
) {
  const rawValue = String(args.value);
  if (!Object.hasOwn(tokens, rawValue)) {
    throw new QueryError({ type: 'invalid-query' });
  }

  const value = i18n(`$.parameter.${id}.${rawValue}`);
  return defaultTranslate({ ...args, value }, i18n, id, {
    ':':  'is',
    '!:': 'is-not',
    '=':  'is',
    '!=': 'is-not',
  });
}

export const attribute = cc
  .commands.attribute
  .explain((args, i18n) => explainToken(args, i18n, 'attribute', yugiohAttributeMasks));

export const race = cc
  .commands.race
  .explain((args, i18n) => explainToken(args, i18n, 'race', yugiohRaceMasks));

export const level = cc
  .commands.level
  .explain((args, i18n) => explainNumber(args, i18n, 'level'));

export const rank = cc
  .commands.rank
  .explain((args, i18n) => explainNumber(args, i18n, 'rank'));

export const link = cc
  .commands.link
  .explain((args, i18n) => explainNumber(args, i18n, 'link'));

export const scale = cc
  .commands.scale
  .explain((args, i18n) => explainNumber(args, i18n, 'scale'));

export const linkArrow = cc
  .commands.linkArrow
  .explain((args, i18n) => {
    const rawValue = String(args.value);
    const parsed = parseYugiohLinkArrowValue(rawValue);
    if (parsed == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const value = parsed.digits
      .map(digit => i18n(`$.parameter.link-arrow.${digit}`))
      .join(i18n('$.listSeparator'));

    return defaultTranslate({ ...args, value }, i18n, 'link-arrow', {
      ':':   'include',
      '!:':  'not-include',
      '>=':  'include',
      '!>=': 'not-include',
      '>':   'strict-include',
      '!>':  'not-strict-include',
      '=':   'equal',
      '!=':  'not-equal',
      '<=':  'subset',
      '!<=': 'not-subset',
      '<':   'strict-subset',
      '!<':  'not-strict-subset',
    });
  });

export const attack = cc
  .commands.attack
  .explain((args, i18n) => explainNumber(args, i18n, 'attack', true));

export const defense = cc
  .commands.defense
  .explain((args, i18n) => explainNumber(args, i18n, 'defense', true));

export const code = cc
  .commands.code
  .explain((args, i18n) => {
    const rawValue = String(args.value);
    if (!/^\d+$/.test(rawValue)) {
      throw new QueryError({ type: 'invalid-query' });
    }
    return defaultTranslate(args, i18n, 'code', {
      ':':  'is',
      '!:': 'is-not',
      '=':  'is',
      '!=': 'is-not',
    });
  });

export const password = cc
  .commands.password
  .explain((args, i18n) => {
    const rawValue = String(args.value);
    if (!/^\d{8}$/.test(rawValue)) {
      throw new QueryError({ type: 'invalid-query' });
    }
    return defaultTranslate(args, i18n, 'password', {
      ':':  'is',
      '!:': 'is-not',
      '=':  'is',
      '!=': 'is-not',
    });
  });

export const cid = cc
  .commands.cid
  .explain((args, i18n) => {
    const rawValue = String(args.value);
    if (!/^\d+$/.test(rawValue) || Number(rawValue) <= 0 || !Number.isSafeInteger(Number(rawValue))) {
      throw new QueryError({ type: 'invalid-query' });
    }
    return defaultTranslate(args, i18n, 'cid', {
      ':':  'is',
      '!:': 'is-not',
      '=':  'is',
      '!=': 'is-not',
    });
  });

export const format = cc
  .commands.format
  .explain((args, i18n) => {
    const parsed = parseYugiohFormatFilter(String(args.value));
    if (parsed == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const formatText = i18n(`$.parameter.format.${parsed.format}`);
    if (parsed.kind === 'available') {
      return i18n('$.full-command.format-available', { format: formatText });
    }

    if (parsed.kind === 'status') {
      const statusText = i18n(`$.parameter.format-status.${parsed.status}`);
      const key = args.qualifier.includes('!') ? 'format-with-status-not' : 'format-with-status';

      return i18n(`$.full-command.${key}`, { format: formatText, status: statusText });
    }

    const operatorText = i18n(`$.parameter.points-operator.${parsed.operator}`);
    const key = args.qualifier.includes('!') ? 'format-points-not' : 'format-points';

    return i18n(`$.full-command.${key}`, {
      format:   formatText,
      operator: operatorText,
      value:    parsed.value,
    });
  });

export const order = cc
  .commands.order
  .explain((args, i18n) => {
    const parts = parseYugiohOrderValue(String(args.value));
    if (parts == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    return parts.map(({ field, direction, explicitDirection }) => {
      const value = i18n(`$.parameter.order.${field}`);
      const key = !explicitDirection
        ? 'order'
        : direction === 'desc' ? 'order-descending' : 'order-ascending';

      return i18n(`$.full-command.${key}`, { value });
    }).join(i18n('$.listSeparator'));
  });
