import { cc as create } from '#search/client/command/builder';
import * as builtin from '#search/client/command/builtin';
import { defaultTranslate } from '#search/client/translate';

import { yugiohLocale } from '#model/user-config';
import { model } from '#model/yugioh/search';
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
