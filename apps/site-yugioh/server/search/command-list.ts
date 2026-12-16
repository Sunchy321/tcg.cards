import { cs as create } from '#search/server/command';

import * as builtin from '#search/server/command/builtin';

import { QueryError } from '#search/command/error';
import type { CommandArgType } from '#search/command/types';
import { parseAmbitValue } from '#search/server/ambit';
import { matchValueGroups, splitValueGroups } from '#search/server/command/terms';

import { and, arrayContains, asc, desc, not, or, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';

import { yugiohLocale } from '#model/user-config';
import { model } from '#model/yugioh/search';
import {
  cardTypeTokens,
  isCardTypeToken,
  parseYugiohFormatFilter,
  parseYugiohLinkArrowValue,
  parseYugiohOrderValue,
  yugiohAttributeMasks,
  yugiohLinkArrowMask,
  yugiohRaceMasks,
} from '#model/yugioh/search/tokens';

import { CardSearchView } from './schema';

const cs = create
  .with(model)
  .table([CardSearchView])
  .use({ ...builtin });

/** Reports whether the runtime command table is the normalized search projection. */
function isProjectionTable(table: typeof CardSearchView): boolean {
  return (table as unknown as { searchProjection?: boolean }).searchProjection === true;
}

/** Reads one normalized projection column by its runtime key. */
function projectionColumn(table: typeof CardSearchView, key: string): SQLWrapper {
  return (table as unknown as Record<string, SQLWrapper>)[key]!;
}

/** Returns the level, rank, or Link rating expression for either table shape. */
function ratingColumn(table: typeof CardSearchView, key: 'level' | 'rank' | 'link'): SQLWrapper {
  return isProjectionTable(table) ? projectionColumn(table, key) : sql`(${table.level} & 255)`;
}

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

/** Applies a logical complement that also includes NULL or non-applicable rows. */
function withQualifier(qualifier: readonly string[], predicate: SQL): SQL {
  return qualifier.includes('!')
    ? sql`not (coalesce(${predicate}, false))`
    : predicate;
}

/** Parses one non-negative integer search value or throws an invalid-query error. */
function nonNegativeInteger(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new QueryError({ type: 'invalid-query' });
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new QueryError({ type: 'invalid-query' });
  }

  return parsed;
}

/** Builds one SQL comparison against a numeric expression. */
function numericComparison(column: SQLWrapper, operator: string, value: number): SQL {
  switch (operator) {
  case ':':
  case '=':
    return sql`${column} = ${value}`;
  case '>':
    return sql`${column} > ${value}`;
  case '>=':
    return sql`${column} >= ${value}`;
  case '<':
    return sql`${column} < ${value}`;
  case '<=':
    return sql`${column} <= ${value}`;
  default:
    throw new QueryError({ type: 'invalid-query' });
  }
}

/** Tests whether one card type token appears in either main or sub categories. */
function hasCardType(table: typeof CardSearchView, token: string): SQL {
  return or(
    arrayContains(table.typeMain, [token]),
    arrayContains(table.typeSub, [token]),
  )!;
}

/** Tests whether a card is a monster. */
function isMonster(table: typeof CardSearchView): SQL {
  return arrayContains(table.typeMain, ['monster']);
}

/** Tests whether a card has one subcategory token. */
function hasTypeSub(table: typeof CardSearchView, token: string): SQL {
  return arrayContains(table.typeSub, [token]);
}

/** Matches one card type token or comma-separated token set. */
export const type = cs
  .commands.type
  .handler(({ value, operator, qualifier }, { table }) => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    const tokens = value.split(',');
    if (tokens.length === 0 || tokens.some(token => token === '' || !isCardTypeToken(token))) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const present = and(...tokens.map(token => hasCardType(table, token)))!;
    const positive = operator === ':'
      ? present
      : and(
          present,
          ...cardTypeTokens
            .filter(token => !tokens.includes(token))
            .map(token => not(hasCardType(table, token))),
        )!;

    return withQualifier(qualifier, positive);
  });

/** Matches one attribute token against the stored attribute bitmask. */
export const attribute = cs
  .commands.attribute
  .handler(({ value, operator, qualifier }, { table }) => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    if (!Object.hasOwn(yugiohAttributeMasks, value)) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const mask = yugiohAttributeMasks[value as keyof typeof yugiohAttributeMasks];
    return withQualifier(qualifier, sql`(${table.attribute} & ${mask}::bigint) <> 0`);
  });

/** Matches one race token against the stored race bitmask. */
export const race = cs
  .commands.race
  .handler(({ value, operator, qualifier }, { table }) => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    if (!Object.hasOwn(yugiohRaceMasks, value)) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const mask = yugiohRaceMasks[value as keyof typeof yugiohRaceMasks];
    return withQualifier(qualifier, sql`(${table.race} & ${mask}::bigint) <> 0`);
  });

/** Matches a monster level from the packed low byte. */
export const level = cs
  .commands.level
  .handler(({ value, operator, qualifier }, { table }) => {
    const number = nonNegativeInteger(value);
    const positive = and(
      isMonster(table),
      not(hasTypeSub(table, 'xyz')),
      not(hasTypeSub(table, 'link')),
      numericComparison(ratingColumn(table, 'level'), operator, number),
    )!;

    return withQualifier(qualifier, positive);
  });

/** Matches an Xyz monster rank from the packed low byte. */
export const rank = cs
  .commands.rank
  .handler(({ value, operator, qualifier }, { table }) => {
    const number = nonNegativeInteger(value);
    const positive = and(
      isMonster(table),
      hasTypeSub(table, 'xyz'),
      numericComparison(ratingColumn(table, 'rank'), operator, number),
    )!;

    return withQualifier(qualifier, positive);
  });

/** Matches a Link monster rating from the packed low byte. */
export const link = cs
  .commands.link
  .handler(({ value, operator, qualifier }, { table }) => {
    const number = nonNegativeInteger(value);
    const positive = and(
      isMonster(table),
      hasTypeSub(table, 'link'),
      numericComparison(ratingColumn(table, 'link'), operator, number),
    )!;

    return withQualifier(qualifier, positive);
  });

/** Matches either Pendulum Scale against the requested numeric comparison. */
export const scale = cs
  .commands.scale
  .handler(({ value, operator, qualifier }, { table }) => {
    const number = nonNegativeInteger(value);
    const left = isProjectionTable(table)
      ? projectionColumn(table, 'scaleLeft')
      : sql`((${table.level} >> 24) & 255)`;
    const right = isProjectionTable(table)
      ? projectionColumn(table, 'scaleRight')
      : sql`((${table.level} >> 16) & 255)`;
    const positive = and(
      isMonster(table),
      hasTypeSub(table, 'pendulum'),
      or(
        numericComparison(left, operator, number),
        numericComparison(right, operator, number),
      )!,
    )!;

    return withQualifier(qualifier, positive);
  });

/** Matches Link Arrow sets using Konami keypad digits and bit masks. */
export const linkArrow = cs
  .commands.linkArrow
  .handler(({ value, operator, qualifier }, { table }) => {
    const parsed = parseYugiohLinkArrowValue(value);
    if (parsed == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const requested = parsed.mask;
    const arrowSet = isProjectionTable(table)
      ? sql`(case when ${hasTypeSub(table, 'link')} then coalesce(${projectionColumn(table, 'linkArrows')}, 0) else 0 end)`
      : sql`(case when ${hasTypeSub(table, 'link')} then (coalesce(${table.defense}, 0) & ${yugiohLinkArrowMask}) else 0 end)`;
    let positive: SQL;

    switch (operator) {
    case ':':
    case '>=':
      positive = sql`(${arrowSet} & ${requested}) = ${requested}`;
      break;
    case '>':
      positive = sql`((${arrowSet} & ${requested}) = ${requested} and ${arrowSet} <> ${requested})`;
      break;
    case '=':
      positive = sql`${arrowSet} = ${requested}`;
      break;
    case '<=':
      positive = sql`(${arrowSet} | ${requested}) = ${requested}`;
      break;
    case '<':
      positive = sql`((${arrowSet} | ${requested}) = ${requested} and ${arrowSet} <> ${requested})`;
      break;
    default:
      throw new QueryError({ type: 'invalid-query' });
    }

    return withQualifier(qualifier, positive);
  });

/** Matches one monster attack value, including the printed unknown marker. */
export const attack = cs
  .commands.attack
  .handler(({ value, operator, qualifier }, { table }) => {
    const positive = (() => {
      if (value === '?') {
        if (operator !== ':' && operator !== '=') {
          throw new QueryError({ type: 'invalid-query' });
        }
        return and(isMonster(table), sql`${table.attack} < 0`)!;
      }

      const number = nonNegativeInteger(value);
      return and(
        isMonster(table),
        sql`${table.attack} >= 0`,
        numericComparison(table.attack, operator, number),
      )!;
    })();

    return withQualifier(qualifier, positive);
  });

/** Matches one monster defense value, excluding Link monsters and unknown markers. */
export const defense = cs
  .commands.defense
  .handler(({ value, operator, qualifier }, { table }) => {
    const positive = (() => {
      if (value === '?') {
        if (operator !== ':' && operator !== '=') {
          throw new QueryError({ type: 'invalid-query' });
        }
        return and(
          isMonster(table),
          not(hasTypeSub(table, 'link')),
          sql`${table.defense} < 0`,
        )!;
      }

      const number = nonNegativeInteger(value);
      return and(
        isMonster(table),
        not(hasTypeSub(table, 'link')),
        sql`${table.defense} >= 0`,
        numericComparison(table.defense, operator, number),
      )!;
    })();

    return withQualifier(qualifier, positive);
  });

/** Matches the canonical card code exactly. */
export const code = cs
  .commands.code
  .handler(({ value, operator, qualifier }, { table }) => {
    if ((operator !== ':' && operator !== '=') || !/^\d+$/.test(value)) {
      throw new QueryError({ type: 'invalid-query' });
    }

    return withQualifier(qualifier, sql`${table.cardId} = ${value}`);
  });

/** Matches the 8-digit card password exactly. */
export const password = cs
  .commands.password
  .handler(({ value, operator, qualifier }, { table }) => {
    if ((operator !== ':' && operator !== '=') || !/^\d{8}$/.test(value)) {
      throw new QueryError({ type: 'invalid-query' });
    }

    return withQualifier(qualifier, sql`${table.password} = ${value}`);
  });

/** Matches the Konami CID exactly. */
export const cid = cs
  .commands.cid
  .handler(({ value, operator, qualifier }, { table }) => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    const parsed = nonNegativeInteger(value);
    if (parsed <= 0) {
      throw new QueryError({ type: 'invalid-query' });
    }

    return withQualifier(qualifier, sql`${table.cid} = ${parsed}::bigint`);
  });

/** Matches a format's availability, exact status, or point cost. */
export const format = cs
  .commands.format
  .handler(({ value, qualifier }, { table }) => {
    const parsed = parseYugiohFormatFilter(value);
    if (parsed == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    // An overall string applies to every format; otherwise read the map entry.
    const stored = sql`case
      when jsonb_typeof(${table.legalities}) = 'string' then ${table.legalities} #>> '{}'
      else ${table.legalities} ->> ${parsed.format}
    end`;
    const status = sql`split_part(${stored}, ':', 1)`;
    const rawScore = sql`split_part(${stored}, ':', 2)`;
    const points = sql`case
      when ${status} = 'legal' then 0::numeric
      when ${status} = 'score' and ${rawScore} ~ '^[0-9]+(\\.[0-9]+)?$' then ${rawScore}::numeric
      else null
    end`;

    let match: SQL;
    if (parsed.kind === 'available') {
      match = sql`${status} in ('legal', 'limited', 'semi-limited', 'score')`;
    } else if (parsed.kind === 'status') {
      match = parsed.status === 'score'
        ? sql`${status} = 'score' and ${points} > 0`
        : sql`${stored} = ${parsed.status}`;
    } else {
      const operator = {
        '>':  '>',
        '>=': '>=',
        '<':  '<',
        '<=': '<=',
        '=':  '=',
      }[parsed.operator];

      match = sql`${points} ${sql.raw(operator)} ${parsed.value}`;
    }

    return withQualifier(qualifier, match);
  });

/** Applies comma-separated card order keys with deterministic tail sorting. */
export const order = cs
  .commands.order
  .action('order-by', ({ value }, { table }) => {
    const parts = parseYugiohOrderValue(value);
    if (parts == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const sort = (expression: SQL, direction: 'asc' | 'desc'): SQL => (
      direction === 'asc'
        ? sql`${expression} asc nulls last`
        : sql`${expression} desc nulls last`
    );

    const lowByte = sql`(${table.level} & 255)`;
    const levelSort = sql`case
      when ${isMonster(table)} and not ${hasTypeSub(table, 'xyz')} and not ${hasTypeSub(table, 'link')} and ${table.level} is not null
      then ${lowByte}
      else null
    end`;
    const rankSort = sql`case
      when ${isMonster(table)} and ${hasTypeSub(table, 'xyz')} and ${table.level} is not null
      then ${lowByte}
      else null
    end`;
    const linkSort = sql`case
      when ${isMonster(table)} and ${hasTypeSub(table, 'link')} and ${table.level} is not null
      then ${lowByte}
      else null
    end`;
    const attackSort = sql`case
      when ${isMonster(table)} and ${table.attack} >= 0 then ${table.attack}
      else null
    end`;
    const defenseSort = sql`case
      when ${isMonster(table)} and not ${hasTypeSub(table, 'link')} and ${table.defense} >= 0 then ${table.defense}
      else null
    end`;

    const sorter: SQL[] = [];
    for (const { field, direction } of parts) {
      switch (field) {
      case 'name':
        sorter.push(sort(sql`${table.name}`, direction));
        break;
      case 'id':
        sorter.push(direction === 'asc' ? asc(table.cardId) : desc(table.cardId));
        break;
      case 'level':
        sorter.push(sort(levelSort, direction));
        break;
      case 'rank':
        sorter.push(sort(rankSort, direction));
        break;
      case 'link':
        sorter.push(sort(linkSort, direction));
        break;
      case 'attack':
        sorter.push(sort(attackSort, direction));
        break;
      case 'defense':
        sorter.push(sort(defenseSort, direction));
        break;
      default:
        throw new QueryError({ type: 'invalid-query' });
      }
    }

    if (!parts.some(part => part.field === 'id')) {
      sorter.push(asc(table.cardId));
    }

    return sorter;
  });
