import { cs as create } from '#search/server/command';

import * as builtin from '#search/server/command/builtin';

import { QueryError } from '#search/command/error';
import type { CommandArgType } from '#search/command/types';
import { parseAmbitValue } from '#search/server/ambit';
import { matchValueGroups, splitValueGroups } from '#search/server/command/terms';

import { not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { yugiohLocale } from '#model/user-config';
import { model } from '#model/yugioh/search';

import { CardSearchView } from './schema';

const cs = create
  .with(model)
  .table([CardSearchView])
  .use({ ...builtin });

/** Carries value matching metadata shared by text command handlers. */
type TextMeta = {
  multiline: boolean;
  caseSensitive: boolean;
};

/** Carries the normalized arguments passed to the shared text command handler. */
type TextCallArgs = {
  value:      string | RegExp;
  operator:   ':' | '=';
  qualifier:  ('!')[];
  argType?:   CommandArgType;
};

/** Builds one text predicate against a projected localization column. */
function textColumn(
  ctx: { meta: TextMeta; table: typeof CardSearchView },
  column: (table: typeof CardSearchView) => typeof CardSearchView.text,
  args: TextCallArgs,
) {
  return builtin.text.call({
    column,
    args,
    ctx,
  });
}

/** Matches a positive or negated text value against effect text and pendulum text on one record. */
function textAcrossColumns(
  ctx: { meta: TextMeta; table: typeof CardSearchView },
  args: TextCallArgs,
): SQL {
  const { value, qualifier, argType } = args;
  const negated = qualifier.includes('!');
  const matchColumn = (column: (table: typeof CardSearchView) => typeof CardSearchView.text, term: string | RegExp) =>
    textColumn(ctx, column, {
      ...args,
      value:     term,
      qualifier: [],
    });

  const termMatch = (term: string) => or(
    matchColumn(table => table.text, term),
    matchColumn(table => table.pendulumText, term),
  )!;

  const predicate = typeof value === 'string'
    ? matchValueGroups(
      argType === 'id' ? splitValueGroups(value) : [[value]],
      termMatch,
    )
    : or(
      matchColumn(table => table.text, value),
      matchColumn(table => table.pendulumText, value),
    )!;

  return negated ? not(predicate) : predicate;
}

/** Matches a bare term against the localized card name across locales. */
export const raw = cs
  .commands.raw
  .handler(({ value, argType }, { table }) => textColumn(
    { meta: { multiline: false, caseSensitive: false }, table },
    t => t.name,
    {
      value,
      operator:  ':',
      qualifier: [],
      argType:   argType as CommandArgType | undefined,
    },
  ));

/** Matches the localized card name. */
export const name = cs
  .commands.name
  .handler((args, { table }) => textColumn(
    { meta: { multiline: false, caseSensitive: false }, table },
    t => t.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches effect text and pendulum text on the same localization record. */
export const text = cs
  .commands.text
  .handler((args, { table }) => textAcrossColumns(
    { meta: { multiline: true, caseSensitive: false }, table },
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches only the pendulum text on the localization record. */
export const pendulumText = cs
  .commands.pendulumText
  .handler((args, { table }) => textColumn(
    { meta: { multiline: true, caseSensitive: false }, table },
    t => t.pendulumText,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches localization records for the requested Yu-Gi-Oh! locale codes. */
export const lang = cs
  .commands.lang
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    const matchTerm = (term: string): SQL => {
      if (operator !== ':' && operator !== '=') {
        throw new QueryError({ type: 'invalid-query' });
      }

      const parts = operator === '=' ? [term] : term.split(',');
      for (const part of parts) {
        if (!yugiohLocale.safeParse(part).success) {
          throw new QueryError({ type: 'invalid-query' });
        }
      }

      const match = parts.length === 1
        ? sql`${table.locale}::text = ${parts[0]}`
        : or(...parts.map(part => sql`${table.locale}::text = ${part}`))!;

      return qualifier.includes('!') ? not(match) : match;
    };

    if (argType === 'id') {
      return matchValueGroups(splitValueGroups(value), matchTerm);
    }

    return matchTerm(value);
  });

/** Applies the shared ambit ladder comparison to the card's ambit column. */
export const ambit = cs
  .commands.ambit
  .handler(({ value, operator }, { table }) => {
    const comparison = {
      ':':  '<=',
      '<=': '<=',
      '<':  '<',
      '=':  '=',
      '>':  '>',
      '>=': '>=',
    }[operator];

    if (comparison == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    return sql`${table.ambit} ${sql.raw(comparison)} ${parseAmbitValue(value)}::ambit`;
  });
