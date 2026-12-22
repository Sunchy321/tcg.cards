import { cc as create } from '#search/client/command/builder';
import * as builtin from '#search/client/command/builtin';
import { defaultTranslate } from '#search/client/translate';

import type { I18N } from '#search/client/command';
import { QueryError } from '#search/command/error';
import { AMBITS } from '#search/ambit';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { model } from '@tcg-cards/model/pokemon/search';
import {
  parsePokemonOrderValue,
  pokemonOrderFields,
} from '@tcg-cards/model/pokemon/search/order';

const cc = create
  .with(model)
  .use({ ...builtin });

const localeValues = new Set<string>(pokemonLocale.options);
const ambitValues = new Set<string>(AMBITS);
const orderFields = new Set<string>(pokemonOrderFields);

function localeName(value: string, i18n: I18N): string {
  const parts = value.split(',');
  if (parts.length === 0 || parts.some(part => !localeValues.has(part))) {
    throw new QueryError({ type: 'invalid-query' });
  }

  return parts
    .map(part => i18n(`$.parameter.lang.${part}`))
    .join(i18n('$.listSeparator'));
}

/** Explains one order command value with localized field names and directions. */
function explainOrder(value: string, i18n: I18N): string {
  const parts = parsePokemonOrderValue(value);
  if (parts == null) {
    throw new QueryError({ type: 'invalid-query' });
  }

  return parts
    .map(part => {
      if (!orderFields.has(part.field)) {
        throw new QueryError({ type: 'invalid-query' });
      }

      return i18n(
        part.direction === 'desc'
          ? '$.full-command.order-descending'
          : '$.full-command.order-ascending',
        { value: i18n(`$.parameter.order.${part.field}`) },
      );
    })
    .join(i18n('$.listSeparator'));
}

export const raw = cc
  .commands.raw
  .explain((args, i18n) => i18n('$.full-command.raw', { value: args.value }));

export const name = cc
  .commands.name
  .apply({ id: 'name' });

export const text = cc
  .commands.text
  .apply({ id: 'text' });

export const lang = cc
  .commands.lang
  .explain((args, i18n) => {
    const value = localeName(String(args.value), i18n);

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

export const order = cc
  .commands.order
  .explain((args, i18n) => {
    return i18n('$.full-command.order', {
      value: explainOrder(String(args.value), i18n),
    });
  });
