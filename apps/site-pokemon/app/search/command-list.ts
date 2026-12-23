import { cc as create } from '#search/client/command/builder';
import * as builtin from '#search/client/command/builtin';
import { defaultTranslate } from '#search/client/translate';

import type { I18N } from '#search/client/command';
import type { CommonCommandInput } from '#search/command';
import { QueryError } from '#search/command/error';
import { AMBITS } from '#search/ambit';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { model } from '@tcg-cards/model/pokemon/search';
import {
  parsePokemonModifierQuery,
  type PokemonModifierKind,
} from '@tcg-cards/model/pokemon/search/modifier';
import {
  normalizePokemonPieceFormat,
  parsePokemonReleaseDate,
} from '@tcg-cards/model/pokemon/search/printing';
import {
  parsePokemonOrderValue,
  pokemonOrderFields,
} from '@tcg-cards/model/pokemon/search/order';
import {
  isPokemonKindValue,
  pokemonTypeLetters,
  pokemonTypeNames,
} from '@tcg-cards/model/pokemon/search/tokens';

const cc = create
  .with(model)
  .use({ ...builtin });

const localeValues = new Set<string>(pokemonLocale.options);
const ambitValues = new Set<string>(AMBITS);
const orderFields = new Set<string>(pokemonOrderFields);
const typeNames = new Set<string>(pokemonTypeNames);

const numericOperatorMap: Record<string, string> = {
  ':':   'is',
  '=':   'is',
  '!:':  'is-not',
  '!=':  'is-not',
  '>':   'greater-than',
  '!>':  'not-greater-than',
  '>=':  'greater-or-equal',
  '!>=': 'not-greater-or-equal',
  '<':   'less-than',
  '!<':  'not-less-than',
  '<=':  'less-or-equal',
  '!<=': 'not-less-or-equal',
};

const costOperatorMap: Record<string, string> = {
  ':':   'include',
  '!:':  'not-include',
  '=':   'is',
  '!=':  'is-not',
  '>':   'greater-than',
  '!>':  'not-greater-than',
  '>=':  'greater-or-equal',
  '!>=': 'not-greater-or-equal',
  '<':   'less-than',
  '!<':  'not-less-than',
  '<=':  'less-or-equal',
  '!<=': 'not-less-or-equal',
};

const damageOperatorMap: Record<string, string> = {
  ...numericOperatorMap,
  '~:':  'match',
  '!~:': 'not-match',
};

const countOperatorMap: Record<string, string> = {
  ':':   'count-is',
  '=':   'count-is',
  '!:':  'count-is-not',
  '!=':  'count-is-not',
  '>':   'count-greater-than',
  '!>':  'count-less-or-equal',
  '>=':  'count-greater-or-equal',
  '!>=': 'count-less-than',
  '<':   'count-less-than',
  '!<':  'count-greater-or-equal',
  '<=':  'count-less-or-equal',
  '!<=': 'count-greater-than',
};

/** Explains one weakness or resistance command value with localized type names. */
function explainModifier(
  kind: PokemonModifierKind,
  value: string,
  args: CommonCommandInput,
  i18n: I18N,
): string {
  const parsed = parsePokemonModifierQuery(value, kind);
  if (!parsed.ok) {
    throw new QueryError({ type: parsed.error, payload: { value } });
  }

  const query = parsed.query;
  if (query.kind === 'count') {
    return defaultTranslate({ ...args, value: String(query.count) }, i18n, kind, countOperatorMap);
  }

  const separator = query.union ? i18n('separator.|') : i18n('separator.&');
  const text = query.terms
    .map(term => {
      const type = term.type == null ? '' : i18n(`#.energy.${term.type}`);
      const valueText = term.value?.text ?? '';

      if (type !== '' && valueText !== '') {
        return `${type} ${valueText}`;
      }

      return type !== '' ? type : valueText;
    })
    .join(` ${separator} `);

  return defaultTranslate({ ...args, value: text }, i18n, kind, numericOperatorMap);
}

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

/** Explains one numeric comparison command value. */
function explainNumeric(args: CommonCommandInput, i18n: I18N, id: string): string {
  const value = String(args.value);
  const normalized = value.toLowerCase() === 'null' ? i18n('$.parameter.null') : value;

  if (value.toLowerCase() !== 'null' && !/^\d+$/.test(value)) {
    throw new QueryError({ type: 'invalid-query' });
  }

  return defaultTranslate({ ...args, value: normalized }, i18n, id, numericOperatorMap);
}

export const raw = cc
  .commands.raw
  .explain((args, i18n) => i18n('$.full-command.raw', { value: args.value }));

export const name = cc
  .commands.name
  .apply({ id: 'name' });

export const ruby = cc
  .commands.ruby
  .apply({ id: 'ruby' });

export const text = cc
  .commands.text
  .apply({ id: 'text' });

export const attack = cc
  .commands.attack
  .apply({ id: 'attack' });

export const attackCost = cc
  .commands.attackCost
  .explain((args, i18n) => defaultTranslate(args, i18n, 'attack-cost', costOperatorMap));

export const attackDamage = cc
  .commands.attackDamage
  .explain((args, i18n) => defaultTranslate(args, i18n, 'attack-damage', damageOperatorMap));

export const ability = cc
  .commands.ability
  .apply({ id: 'ability' });

export const rule = cc
  .commands.rule
  .apply({ id: 'rule' });

export const evolvesFrom = cc
  .commands.evolvesFrom
  .apply({ id: 'evolves-from' });

export const kind = cc
  .commands.kind
  .explain((args, i18n) => {
    const rawValue = String(args.value);
    if (!isPokemonKindValue(rawValue)) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const value = i18n(`#.kind.${rawValue}`);
    return defaultTranslate({ ...args, value }, i18n, 'kind', {
      ':':  'is',
      '!:': 'is-not',
      '=':  'is',
      '!=': 'is-not',
    });
  });

export const type = cc
  .commands.type
  .explain((args, i18n) => {
    const rawValue = args.value;
    if (typeof rawValue !== 'string') {
      return defaultTranslate(args, i18n, 'type', {
        ':':  'match',
        '!:': 'not-match',
        '=':  'fully-match',
        '!=': 'not-fully-match',
      });
    }

    const value = rawValue
      .split(/([,&|])/)
      .map(part => {
        if (part === '' || /^[,&|]$/.test(part)) {
          return part;
        }
        const token = part.trim().toLowerCase();
        const energy = pokemonTypeLetters[token] ?? token;
        return typeNames.has(energy) ? i18n(`#.energy.${energy}`) : part;
      })
      .join('');

    return defaultTranslate({ ...args, value }, i18n, 'type', {
      ':':  'include',
      '!:': 'not-include',
      '=':  'equal',
      '!=': 'not-equal',
    });
  });

export const subtype = cc
  .commands.subtype
  .apply({ id: 'subtype' });

export const marker = cc
  .commands.marker
  .apply({ id: 'marker' });

export const stage = cc
  .commands.stage
  .apply({ id: 'stage' });

export const level = cc
  .commands.level
  .explain((args, i18n) => explainNumeric(args, i18n, 'level'));

export const hp = cc
  .commands.hp
  .explain((args, i18n) => explainNumeric(args, i18n, 'hp'));

export const retreat = cc
  .commands.retreat
  .explain((args, i18n) => {
    const value = String(args.value);
    if (value.toLowerCase() === 'null' || /^\d+$/.test(value)) {
      return explainNumeric(args, i18n, 'retreat');
    }

    return defaultTranslate(args, i18n, 'retreat', costOperatorMap);
  });

export const weakness = cc
  .commands.weakness
  .explain((args, i18n) => explainModifier('weakness', String(args.value), args, i18n));

export const resistance = cc
  .commands.resistance
  .explain((args, i18n) => explainModifier('resistance', String(args.value), args, i18n));

export const set = cc
  .commands.set
  .apply({ id: 'set' });

export const number = cc
  .commands.number
  .apply({ id: 'number' });

export const rarity = cc
  .commands.rarity
  .apply({ id: 'rarity' });

export const regulationMark = cc
  .commands.regulationMark
  .apply({ id: 'regulation-mark' });

export const stamp = cc
  .commands.stamp
  .apply({ id: 'stamp' });

export const edition = cc
  .commands.edition
  .apply({ id: 'edition' });

export const artist = cc
  .commands.artist
  .apply({ id: 'artist' });

export const releaseDate = cc
  .commands.releaseDate
  .explain((args, i18n) => {
    const value = String(args.value);
    if (parsePokemonReleaseDate(value) == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    return defaultTranslate(args, i18n, 'release-date', numericOperatorMap);
  });

export const pieceFormat = cc
  .commands.pieceFormat
  .explain((args, i18n) => {
    const separator = i18n('$.listSeparator');
    const value = String(args.value)
      .split(',')
      .map(part => {
        const parsed = normalizePokemonPieceFormat(part);
        if (parsed == null) {
          throw new QueryError({ type: 'invalid-query' });
        }

        return i18n(`$.parameter.pieceFormat.${parsed}`);
      })
      .join(separator);

    return defaultTranslate({ ...args, value }, i18n, 'piece-format', {
      ':':  'is',
      '!:': 'is-not',
      '=':  'is',
      '!=': 'is-not',
    });
  });

export const species = cc
  .commands.species
  .apply({ id: 'species' });

export const form = cc
  .commands.form
  .apply({ id: 'form' });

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
      ':':   'is',
      '=':   'equal',
      '<':   'less-than',
      '<=':  'less-or-equal',
      '>':   'greater-than',
      '>=':  'greater-or-equal',
      '!:':  'is-not',
      '!=':  'not-equal',
      '!<':  'not-less-than',
      '!<=': 'not-less-or-equal',
      '!>':  'not-greater-than',
      '!>=': 'not-greater-or-equal',
    });
  });

export const order = cc
  .commands.order
  .explain((args, i18n) => {
    return i18n('$.full-command.order', {
      value: explainOrder(String(args.value), i18n),
    });
  });
