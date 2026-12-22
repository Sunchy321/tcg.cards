import { cs as create } from '#search/server/command';

import * as builtin from '#search/server/command/builtin';

import { QueryError } from '#search/command/error';
import type { CommandArgType } from '#search/command/types';
import { parseAmbitValue } from '#search/server/ambit';
import { matchValueGroups, splitValueGroups } from '#search/server/command/terms';

import { and, asc, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { model } from '@tcg-cards/model/pokemon/search';
import { parsePokemonOrderValue } from '@tcg-cards/model/pokemon/search/order';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { CardLocalization, Print } from '#schema/remote/pokemon';

import { CardSearchView } from './schema';

const cs = create
  .with(model)
  .table([CardSearchView])
  .use({ ...builtin });

/** Carries value matching metadata shared by text command handlers. */
type TextMeta = {
  multiline:     boolean;
  caseSensitive: boolean;
};

/** Carries the normalized arguments passed to the shared text command handler. */
type TextCallArgs = {
  value:     string | RegExp;
  operator:  ':' | '=';
  qualifier: ('!')[];
  argType?:  CommandArgType;
};

/** Builds one text predicate against a search view text column. */
function textColumn(
  ctx: { meta: TextMeta, table: typeof CardSearchView },
  column: (table: typeof CardSearchView) => typeof CardSearchView.name,
  args: TextCallArgs,
) {
  return builtin.text.call({
    column,
    args,
    ctx: {
      meta:  { ...ctx.meta, caseSensitive: ctx.meta.caseSensitive },
      table: ctx.table,
    },
  });
}

/** Matches a bare term against the localized card name across locales. */
export const raw = cs
  .commands.raw
  .handler(({ value, argType }, { table }) => textColumn(
    {
      meta: {
        multiline:     false,
        caseSensitive: false,
      },
      table,
    },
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
    {
      meta: {
        multiline:     false,
        caseSensitive: false,
      },
      table,
    },
    t => t.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches every card wording body on one localization record. */
export const text = cs
  .commands.text
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     true,
        caseSensitive: false,
      },
      table,
    },
    t => t.text,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches the localization language or any print language of the card. */
export const lang = cs
  .commands.lang
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    const matchTerm = (term: string): SQL => {
      if (operator !== ':' && operator !== '=') {
        throw new QueryError({ type: 'invalid-query' });
      }

      const parts = operator === '=' ? [term] : term.split(',');
      if (parts.length === 0 || parts.some(part => !pokemonLocale.safeParse(part).success)) {
        throw new QueryError({ type: 'invalid-query' });
      }

      const localeList = sql.join(parts.map(part => sql`${part}`), sql`, `);
      const hasPrintLanguage = sql`exists (
        select 1
        from ${Print}
        where ${Print.cardId} = ${table.cardId}
          and ${Print.deletedAt} is null
          and ${Print.lang}::text in (${localeList})
      )`;

      if (!qualifier.includes('!')) {
        return or(
          sql`${table.locale}::text in (${localeList})`,
          hasPrintLanguage,
        )!;
      }

      const hasLocalizationLanguage = sql`exists (
        select 1
        from ${CardLocalization}
        where ${CardLocalization.cardId} = ${table.cardId}
          and ${CardLocalization.deletedAt} is null
          and ${CardLocalization.locale}::text in (${localeList})
      )`;

      return and(
        not(hasLocalizationLanguage),
        not(hasPrintLanguage),
      )!;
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

/** Applies comma-separated card order keys with deterministic tail sorting. */
export const order = cs
  .commands.order
  .action('order-by', ({ value }, { table }) => {
    const parts = parsePokemonOrderValue(value);
    if (parts == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const sort = (expression: SQL, direction: 'asc' | 'desc'): SQL => (
      direction === 'asc'
        ? sql`${expression} asc nulls last`
        : sql`${expression} desc nulls last`
    );

    const sorter: SQL[] = [];
    for (const { field, direction } of parts) {
      switch (field) {
      case 'name':
        sorter.push(sort(sql`${table.name}`, direction));
        break;
      case 'release-date':
        sorter.push(sort(sql`${table.displayReleaseDate}`, direction));
        break;
      case 'set':
        sorter.push(sort(sql`${table.displaySet}`, direction));
        break;
      case 'number':
        sorter.push(sort(sql`(case when ${table.displayNumber} ~ '^[0-9]' then 0 else 1 end)`, direction));
        sorter.push(sort(sql`(case when ${table.displayNumber} ~ '^[0-9]' then substring(${table.displayNumber} from '^[0-9]+')::bigint else 0 end)`, direction));
        sorter.push(sort(sql`regexp_replace(${table.displayNumber}, '^[0-9]+', '')`, direction));
        sorter.push(sort(sql`${table.displayNumber}`, direction));
        break;
      case 'hp':
        sorter.push(sort(sql`${table.hp}`, direction));
        break;
      case 'level':
        sorter.push(sort(sql`${table.level}`, direction));
        break;
      case 'retreat':
        sorter.push(sort(sql`${table.retreat}`, direction));
        break;
      default:
        throw new QueryError({ type: 'invalid-query' });
      }
    }

    sorter.push(asc(table.cardId));

    return sorter;
  });
