import { decodeLegality } from '#model/magic/schema/legality';
import { canonicalGameStatus } from '@tcg-cards/model/game-change';
import { cs as create } from '#search/server/command';

import * as builtin from '#search/server/command/builtin';
import * as magic from './command';

import { QueryError } from '#search/command/error';
import { parseAmbitValue } from '#search/server/ambit';
import { matchValueGroups, splitValueGroups } from '#search/server/command/terms';

import type { Column, SQL } from 'drizzle-orm';
import { and, arrayContains, asc, desc, eq, gt, gte, ilike, inArray, lt, lte, ne, not, notInArray, or, sql } from 'drizzle-orm';

import { model } from '#model/magic/search';
import type { Locale } from '#model/magic/schema/basic';
import { CardEditorView, CardPrintView, Print } from '#schema/shared/magic/print';

import { slugifyName } from '@tcg-cards/shared/magic/slug';

type SearchAccelerationContext = {
  typeSymbols: ReadonlySet<string>;
  tagOwners:   Record<string, 'card-only' | 'print-only' | 'overlap'>;
};

/** Maps the public single-letter rarity values to their stored print names. */
function resolveRarity(value: string): string {
  return ({
    c: 'common',
    u: 'uncommon',
    r: 'rare',
    m: 'mythic',
    s: 'special',
  } as Record<string, string>)[value] ?? value;
}

// import internalData from '@/internal-data';

// import { commaRegex, parenRegex } from '@static/magic/special';

const cs = create
  .with(model)
  .table([CardPrintView, CardEditorView])
  .use({ ...builtin, ...magic });

/** Matches one raw-search term against each full-pinyin or initials value. */
function pinyinTextMatch(column: Column, value: string, argType: string | undefined) {
  const matchTerm = (term: string) => {
    const escaped = term.replace(/%/g, '\\%').replace(/_/g, '\\_');
    const pattern = `%${escaped}%`;

    return sql`EXISTS (
      SELECT 1
      FROM unnest(${column}) AS pinyin(value)
      WHERE ${ilike(sql`pinyin.value`, pattern)}
    )`;
  };

  return argType === 'id'
    ? matchValueGroups(splitValueGroups(value), matchTerm)
    : matchTerm(value);
}

/** Adds card-level pinyin predicates when the active table exposes them. */
function pinyinColumnMatches(table: unknown, value: string, argType: string | undefined): SQL[] {
  const pinyinCard = (table as {
    card?: {
      namePinyin?:   Column;
      nameInitials?: Column;
    };
  }).card;

  return [pinyinCard?.namePinyin, pinyinCard?.nameInitials]
    .filter((column): column is Column => column != null)
    .map(column => pinyinTextMatch(column, value, argType));
}

export const raw = cs
  .commands.raw
  .handler(({ value, argType }, { table }) => {
    // search mana
    if (typeof value === 'string' && /^(\{[^}]+\})+$/.test(value)) {
      return or(
        builtin.text.call({
          column: table => table.cardPart.text,
          args:   { value, operator: ':', qualifier: [], argType },
          ctx:    { meta: { multiline: false }, table },
        }),
        builtin.text.call({
          column: table => table.cardPartLocalization.text,
          args:   { value, operator: ':', qualifier: [], argType },
          ctx:    { meta: { multiline: false }, table },
        }),
        magic.cost.call({
          column: table => table.cardPart.cost,
          args:   { value, operator: ':', qualifier: [], argType },
          ctx:    { meta: {}, table },
        }),
      )!;
    } else {
      const pinyinMatches = typeof value === 'string'
        ? pinyinColumnMatches(table, value, argType)
        : [];

      return or(
        builtin.text.call({
          column: table => table.cardPart.name,
          args:   { value, operator: ':', qualifier: [], argType },
          ctx:    { meta: { multiline: false }, table },
        }),
        builtin.text.call({
          column: table => table.cardPartLocalization.name,
          args:   { value, operator: ':', qualifier: [], argType },
          ctx:    { meta: { multiline: false }, table },
        }),
        ...pinyinMatches,
      )!;
    }
  });

export const stats = cs
  .commands.stats
  .handler(({ pattern, operator, qualifier }, { table }) => {
    if (operator === '') {
      operator = '=';
    }

    const { power, toughness } = pattern;

    if (qualifier?.includes('!')) {
      return or(
        magic.numeric.call({
          column: table => table.cardPart.power,
          args:   { value: power, operator, qualifier },
          ctx:    { meta: {}, table },
        }),
        magic.numeric.call({
          column: table => table.cardPart.toughness,
          args:   { value: toughness, operator, qualifier },
          ctx:    { meta: {}, table },
        }),
      )!;
    } else {
      return and(
        magic.numeric.call({
          column: table => table.cardPart.power,
          args:   { value: power, operator, qualifier },
          ctx:    { meta: {}, table },
        }),
        magic.numeric.call({
          column: table => table.cardPart.toughness,
          args:   { value: toughness, operator, qualifier },
          ctx:    { meta: {}, table },
        }),
      )!;
    }
  });

export const hash = cs
  .commands.hash
  .handler(({ value, pattern, qualifier }, { table }) => {
    const tag = pattern?.tag ?? value;

    const acceleration = (table as any).searchAcceleration as SearchAccelerationContext | undefined;
    if (acceleration != null) {
      if (acceleration.tagOwners[tag] !== 'card-only') {
        throw new QueryError({ type: 'unsupported-search-acceleration' });
      }

      return !qualifier.includes('!')
        ? arrayContains(table.card.tags, [tag])
        : not(arrayContains(table.card.tags, [tag]));
    }

    // if (tag === 'dev:paren') {
    //   const withParen = internalData<string[]>('magic.special.with-paren');

    //   if (!qualifier.includes('!')) {
    //     return and(
    //       notInArray(table.cardId, withParen),
    //       sql`regexp_like(${table.cardPartLocalization.text}, ${parenRegex.source})`,
    //       sql`not(${table.cardPart.typeMain} && ARRAY['dungeon', 'card'])`,
    //     )!;
    //   } else {
    //     return or(
    //       inArray(table.cardId, withParen),
    //       sql`not regexp_like(${table.cardPartLocalization.text}, ${parenRegex.source})`,
    //       sql`${table.cardPart.typeMain} && ARRAY['dungeon', 'card']`,
    //     )!;
    //   }
    // }

    // if (tag === 'dev:keyword') {
    //   const withComma = internalData<string[]>('magic.special.with-comma');

    //   if (!qualifier.includes('!')) {
    //     return and(
    //       notInArray(table.cardId, withComma),
    //       sql`regexp_like(${table.cardPartLocalization.text}, ${commaRegex.source}, 'm')`,
    //       sql`not(${table.cardPart.typeMain} && ARRAY['dungeon', 'stickers', 'card'])`,
    //     )!;
    //   } else {
    //     return or(
    //       inArray(table.cardId, withComma),
    //       sql`not regexp_like(${table.cardPartLocalization.text}, ${commaRegex.source}, 'm')`,
    //       sql`${table.cardPart.typeMain} && ARRAY['dungeon', 'stickers', 'card']`,
    //     )!;
    //   }
    // }

    if (!qualifier.includes('!')) {
      return or(
        arrayContains(table.card.tags, [tag]),
        arrayContains(table.print.printTags, [tag]),
      )!;
    } else {
      return and(
        not(arrayContains(table.card.tags, [tag])),
        not(arrayContains(table.print.printTags, [tag])),
      )!;
    }
  });

export const set = cs
  .commands.set
  .apply(table => table.set, {});

export const print = cs
  .commands.print
  .handler(({ value, qualifier }, { table }) => {
    const parts = String(value).split('#');
    const wellFormed = (parts.length === 2 || parts.length === 3)
      && /^[a-z0-9]+$/.test(parts[0]!.toLowerCase())
      && parts[1] !== ''
      && (parts.length === 2 || /^[a-z]+$/.test(parts[2]!.toLowerCase()));

    // Anything that does not read as a print reference stays a plain text search.
    // raw accepts no qualifiers, so negation is applied around the call.
    if (!wellFormed) {
      const query = raw.call({ value: String(value), operator: '', qualifier: [] }, { meta: {}, table });
      return qualifier.includes('!') ? not(query!) : query!;
    }

    const [set, number, lang] = parts as [string, string, string?];
    return and(
      eq(table.set, set.toLowerCase()),
      eq(table.number, number),
      lang != null ? eq(table.lang, lang.toLowerCase() as Locale) : undefined,
    )!;
  });

export const number = cs
  .commands.number
  .apply(table => table.number, {});

export const lang = cs
  .commands.lang
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    if (!qualifier.includes('!')) {
      return or(
        builtin.simple.call({
          column: table => table.locale,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: {}, table },
        }),
        builtin.simple.call({
          column: table => table.lang,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: {}, table },
        }),
      )!;
    } else {
      return and(
        builtin.simple.call({
          column: table => table.locale,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: {}, table },
        }),
        builtin.simple.call({
          column: table => table.lang,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: {}, table },
        }),
      )!;
    }
  });

export const manaCost = cs
  .commands.manaCost
  .apply(table => table.cardPart.cost, {});

export const manaValue = cs
  .commands.manaValue
  .apply(table => table.card.manaValue, {});

export const color = cs
  .commands.color
  .apply(table => table.cardPart.color, {});

export const colorIdentity = cs
  .commands.colorIdentity
  .apply(table => table.card.colorIdentity, {});

export const colorIndicator = cs
  .commands.colorIndicator
  .apply(table => table.cardPart.colorIndicator, {});

export const power = cs
  .commands.power
  .apply(table => table.cardPart.power, {});

export const toughness = cs
  .commands.toughness
  .apply(table => table.cardPart.toughness, {});

export const loyalty = cs
  .commands.loyalty
  .handler(({ pattern, value, operator, qualifier }, { table }) => {
    return magic.numeric.call({
      column: table => table.cardPart.loyalty,
      args:   {
        value:    pattern?.loyalty ?? value,
        operator: operator === '' ? '=' : operator,
        qualifier,
      },
      ctx: { meta: { multiline: false }, table },
    });
  });

export const defense = cs
  .commands.defense
  .handler(({ pattern, value, operator, qualifier }, { table }) => {
    return magic.numeric.call({
      column: table => table.cardPart.defense,
      args:   {
        value:    pattern?.defense ?? value,
        operator: operator === '' ? '=' : operator,
        qualifier,
      },
      ctx: { meta: { multiline: false }, table },
    });
  });

export const handModifier = cs
  .commands.handModifier
  .apply(table => table.cardPart.handModifier, {});

export const lifeModifier = cs
  .commands.lifeModifier
  .apply(table => table.cardPart.lifeModifier, {});

export const name = cs
  .commands.name
  .handler(({ value, modifier, operator, qualifier, argType }, { table }) => {
    switch (modifier) {
    case 'oracle':
      return builtin.text.call({
        column: table => table.cardPart.name,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: false }, table },
      });
    case 'localized':
      return builtin.text.call({
        column: table => table.cardPartLocalization.name,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: false }, table },
      });
    case 'printed':
      return builtin.text.call({
        column: table => table.printPart.name,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: false }, table },
      });
    default:
      return (!qualifier.includes('!') ? or : and)(
        builtin.text.call({
          column: table => table.cardPart.name,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: { multiline: false }, table },
        }),
        builtin.text.call({
          column: table => table.cardPartLocalization.name,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: { multiline: false }, table },
        }),
      )!;
    }
  });

export const type = cs
  .commands.type
  .handler(({ value, modifier, operator, qualifier, argType }, { table }) => {
    const acceleration = (table as any).searchAcceleration as SearchAccelerationContext | undefined;
    const columns: Column[] = (() => {
      switch (modifier) {
      case 'oracle': return [table.cardPart.typeline];
      case 'localized': return [table.cardPartLocalization.typeline];
      case 'printed': return [table.printPart.typeline];
      default: return [table.cardPart.typeline, table.cardPartLocalization.typeline];
      }
    })();

    // Negation wraps the combined group (De Morgan), so terms always match positively.
    const negated = qualifier.includes('!');
    const termQualifier = qualifier.filter(q => q !== '!');

    /** One search term against every searched column: the term hits when any column hits. */
    const matchTerm = (term: string | RegExp) => {
      if (
        acceleration != null
        && (modifier == null || modifier === 'oracle')
        && typeof value === 'string'
        && argType === 'id'
        && typeof term === 'string'
        && acceleration.typeSymbols.has(term.toLowerCase())
      ) {
        const hasType = (column: Column) => sql`COALESCE(
          ${column} @> ARRAY[${term.toLowerCase()}]::text[],
          FALSE
        )`;

        return or(
          hasType(table.cardPart.typeSuper),
          hasType(table.cardPart.typeMain),
          hasType(table.cardPart.typeSub),
        )!;
      }

      const parts = columns.map(column =>
        builtin.text.call({
          column: () => column,
          args:   { value: term, operator, qualifier: termQualifier, argType },
          ctx:    { meta: { multiline: false }, table },
        }),
      );

      return parts.length === 1 ? parts[0]! : or(...parts)!;
    };

    const finish = (query: SQL) => negated ? not(query) : query;

    // Quoted strings and regular expressions keep the literal single-value behavior.
    if (typeof value !== 'string' || argType !== 'id') {
      return finish(matchTerm(value));
    }

    const hasPipe = value.includes('|');
    const hasComma = value.includes(',');
    const hasAmpersand = value.includes('&');

    if (!hasPipe && !hasComma && !hasAmpersand) {
      return finish(matchTerm(value));
    }

    if (hasPipe && (hasComma || hasAmpersand)) {
      throw new QueryError({ type: 'mixed-separator', payload: { value } });
    }

    const terms = hasPipe ? value.split('|') : value.split(/[,&]/);

    if (terms.some(term => term === '')) {
      throw new QueryError({ type: 'empty-term', payload: { value } });
    }

    // Exact match accepts alternatives only: one type line cannot equal two different values.
    // A comma reads as & in a positive match, but as | under negation, so a negated
    // comma list excludes cards matching any of the items.
    const union = hasPipe || (negated && hasComma);

    if (operator === '=' || union) {
      return finish(or(...terms.map(matchTerm))!);
    }

    return finish(terms.length === 1 ? matchTerm(terms[0]!) : and(...terms.map(matchTerm))!);
  });

export const text = cs
  .commands.text
  .handler(({ value, modifier, operator, qualifier, argType }, { table }) => {
    switch (modifier) {
    case 'oracle':
      return builtin.text.call({
        column: table => table.cardPart.text,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: true }, table },
      });
    case 'localized':
      return builtin.text.call({
        column: table => table.cardPartLocalization.text,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: true }, table },
      });
    case 'printed':
      return builtin.text.call({
        column: table => table.printPart.text,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: true }, table },
      });
    default:
      return (!qualifier.includes('!') ? or : and)(
        builtin.text.call({
          column: table => table.cardPart.text,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: { multiline: true }, table },
        }),
        builtin.text.call({
          column: table => table.cardPartLocalization.text,
          args:   { value, operator, qualifier, argType },
          ctx:    { meta: { multiline: true }, table },
        }),
      )!;
    }
  });

export const oracle = cs
  .commands.oracle
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    return (!qualifier.includes('!') ? or : and)(
      builtin.text.call({
        column: table => table.cardPart.text,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: true }, table },
      }),
      builtin.text.call({
        column: table => table.cardPartLocalization.text,
        args:   { value, operator, qualifier, argType },
        ctx:    { meta: { multiline: true }, table },
      }),
    )!;
  });

export const flavorText = cs
  .commands.flavorText
  .apply(table => table.printPart.flavorText, { multiline: true });

export const flavorName = cs
  .commands.flavorName
  .apply(table => table.printPart.flavorName, { multiline: false });

export const layout = cs
  .commands.layout
  .apply(table => table.print.layout, {});

export const imageStatus = cs
  .commands.imageStatus
  .apply(table => table.print.imageStatus, {});

export const rarity = cs
  .commands.rarity
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    const rarity = resolveRarity(value);
    if (operator === '~:') {
      const accelerated = (table as any).searchAcceleration != null;
      const exists = accelerated
        ? arrayContains((table as any).card.rarities, [rarity])
        : sql`EXISTS (
            SELECT 1
            FROM ${Print}
            WHERE ${Print.cardId} = ${(table as any).cardId}
              AND ${Print.version} = ${(table as any).version}
              AND ${Print.rarity} = ${rarity}
              AND ${Print.deletedAt} IS NULL
          )`;

      return qualifier.includes('!') ? not(exists) : exists;
    }

    return builtin.simple.call({
      column: table => table.print.rarity,
      args:   { value: rarity, operator, qualifier, argType },
      ctx:    { meta: { }, table },
    });
  });

export const date = cs
  .commands.date
  .handler(({ value, operator, qualifier }, { table }) => {
    switch (operator) {
    case '=':
    case ':':
      if (!qualifier.includes('!')) {
        return eq(table.print.releaseDate, value);
      } else {
        return ne(table.print.releaseDate, value);
      }
    case '>':
      return gt(table.print.releaseDate, value);
    case '>=':
      return gte(table.print.releaseDate, value);
    case '<':
      return lt(table.print.releaseDate, value);
    case '<=':
      return lte(table.print.releaseDate, value);
    default:
      throw new QueryError({ type: 'invalid-query' });
    }
  });

export const format = cs
  .commands.format
  .handler(({ value, qualifier }, { table }) => {
    /** Reads the overall value for every format and otherwise selects its map entry. */
    const stored = (format: string) => sql`CASE
      WHEN jsonb_typeof(${table.card.legalities}) = 'string' THEN ${table.card.legalities} #>> '{}'
      ELSE ${table.card.legalities} ->> ${format}
    END`;

    if (value.includes('=')) {
      const [format, rawStatus] = value.split('=');
      const status = canonicalGameStatus(rawStatus ?? '');

      const valueAtFormat = stored(format!);
      const main = sql`split_part(split_part(${valueAtFormat}, ':', 1), '/', 1)`;
      const qualifierValue = sql`split_part(split_part(${valueAtFormat}, ':', 1), '/', 2)`;
      const filter = decodeLegality(status);
      const match = and(
        eq(main, filter.status),
        filter.facet ? eq(qualifierValue, filter.facet) : undefined,
        status.includes(':') ? eq(sql`split_part(${valueAtFormat}, ':', 2)`, status.split(':')[1]!) : undefined,
      )!;
      return qualifier.includes('!') ? not(match) : match;
    } else {
      if (!qualifier.includes('!')) {
        return inArray(stored(value), ['legal', 'restricted']);
      } else {
        return notInArray(stored(value), ['legal', 'restricted']);
      }
    }
  });

export const counter = cs
  .commands.counter
  .handler(({ value, qualifier }, { table }) => {
    value = slugifyName(value);

    if (!qualifier.includes('!')) {
      return arrayContains(table.card.counters, [value]);
    } else {
      return not(arrayContains(table.card.counters, [value]));
    }
  });

export const keyword = cs
  .commands.keyword
  .handler(({ value, qualifier }, { table }) => {
    value = slugifyName(value);

    if (!qualifier.includes('!')) {
      return arrayContains(table.card.keywords, [value]);
    } else {
      return not(arrayContains(table.card.keywords, [value]));
    }
  });

export const multiverseId = cs
  .commands.multiverseId
  .apply(table => table.print.multiverseId, {});

export const ambit = cs
  .commands.ambit
  .handler(({ value, operator }, { table }) => {
    // `:` is the ceiling, a legacy alias of `<=` (ADR 0015).
    const comparison = ({ ':': '<=', '<=': '<=', '<': '<', '=': '=', '>': '>', '>=': '>=' } as Record<string, string>)[operator];

    if (comparison == null) {
      throw new QueryError({ type: 'invalid-operator', payload: { operator } });
    }

    return sql`${table.card.ambit} ${sql.raw(comparison)} ${parseAmbitValue(value)}`;
  });

export const order = cs
  .commands.order
  .action('order-by', ({ value }, { table }) => {
    const parts = value.toLowerCase().split(',').map(v => {
      if (v.endsWith('+')) {
        return { type: v.slice(0, -1), dir: 1 as const };
      }

      if (v.endsWith('-')) {
        return { type: v.slice(0, -1), dir: -1 as const };
      }

      return { type: v, dir: 1 as const };
    });

    const sorter: SQL[] = [];

    for (const { type, dir } of parts) {
      const func = dir === 1 ? asc : desc;

      switch (type) {
      case 'name':
        sorter.push(func(table.card.name));
        break;
      case 'set':
      case 'number':
        sorter.push(func(table.set));
        // Natural sort: sort by numeric part as integer first, then by alphabetic suffix
        sorter.push(func(sql`(
                    CASE
                        WHEN ${table.number} ~ '^[0-9]+'
                        THEN regexp_replace(${table.number}, '[^0-9].*$', '')::int
                        ELSE 0
                    END
                )`));
        sorter.push(func(sql`regexp_replace(${table.number}, '^[0-9]+', '')`));
        break;
      case 'date':
        sorter.push(func(table.print.releaseDate));
        break;
      case 'id':
        sorter.push(func(table.cardId));
        break;
      case 'cmc':
      case 'mv':
      case 'cost':
        sorter.push(func(table.card.manaValue));
        break;
      case 'color':
        // Sort by color: colorless non-land non-artifact -> WUBRG monocolor -> multicolor -> artifact -> land
        // Count the number of '1' bits in the color field to determine color count
        sorter.push(func(sql`(
          CASE
            -- Land (priority 5)
            WHEN 'Land' = ANY(${table.cardPart.typeMain}) THEN 5
            -- Artifact (priority 4)
            WHEN 'Artifact' = ANY(${table.cardPart.typeMain}) THEN 4
            -- Multicolor (priority 3): more than one '1' bit
            WHEN length(replace(${table.cardPart.color}::text, '0', '')) > 1 THEN 3
            -- Monocolor (priority 2): exactly one '1' bit
            WHEN length(replace(${table.cardPart.color}::text, '0', '')) = 1 THEN 2
            -- Colorless non-land non-artifact (priority 1)
            ELSE 1
          END
        )`));
        // For monocolor cards, sort by WUBRG order
        // W=bit 0, U=bit 1, B=bit 2, R=bit 3, G=bit 4
        sorter.push(func(sql`(
          CASE
            WHEN substring(${table.cardPart.color}::text, 1, 1) = '1' THEN 1  -- W
            WHEN substring(${table.cardPart.color}::text, 2, 1) = '1' THEN 2  -- U
            WHEN substring(${table.cardPart.color}::text, 3, 1) = '1' THEN 3  -- B
            WHEN substring(${table.cardPart.color}::text, 4, 1) = '1' THEN 4  -- R
            WHEN substring(${table.cardPart.color}::text, 5, 1) = '1' THEN 5  -- G
            ELSE 6
          END
        )`));
        break;
      default:
        throw new QueryError({ type: 'invalid-query' });
      }
    }

    // Deterministic tail keys: tied sort values (e.g. identical names) get a
    // stable total order, so pagination cannot shuffle rows between requests.
    if (!parts.some(({ type }) => type === 'id')) {
      sorter.push(asc(table.cardId));
    }
    sorter.push(asc(table.set), asc(table.number));

    return sorter;
  });
