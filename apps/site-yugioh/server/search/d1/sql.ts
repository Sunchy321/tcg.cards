import { AMBITS } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import { QueryError } from '#search/command/error';
import type { LogicalQuery, QueryRequest, ResolvedCommand } from '#search/logical';
import type { TextCondition } from '#search/regex';
import { parseAmbitValue } from '#search/server/ambit';
import { splitValueGroups } from '#search/server/command/terms';

import { yugiohLocale, yugiohSourceOrderFor } from '#model/user-config';
import type { YugiohLocale } from '#model/user-config';
import {
  cardTypeTokens,
  isCardTypeToken,
  parseYugiohFormatFilter,
  parseYugiohLinkArrowValue,
  parseYugiohOrderValue,
  yugiohAttributeMasks,
  yugiohRaceMasks,
} from '#model/yugioh/search/tokens';

/** One SQLite SQL fragment with its positional bind parameters. */
export type SqlFragment = {
  sql:    string;
  params: unknown[];
};

/** Signals an invalid search value in the same way as the original path. */
function invalidQuery(): never {
  throw new QueryError({ type: 'invalid-query' });
}

/** Parses one non-negative integer search value or rejects it. */
function nonNegativeInteger(value: string): number {
  if (!/^\d+$/.test(value)) invalidQuery();
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) invalidQuery();
  return parsed;
}

/** Builds one SQL comparison against a column expression. */
function numericComparison(column: string, operator: string, target: number): SqlFragment {
  const sqlOperator = {
    ':':  '=',
    '=':  '=',
    '>':  '>',
    '>=': '>=',
    '<':  '<',
    '<=': '<=',
  }[operator];
  if (sqlOperator == null) invalidQuery();
  return { sql: `${column} ${sqlOperator} ?`, params: [target] };
}

/** Combines fragments with SQL AND, preserving parameter order. */
function andFrag(fragments: SqlFragment[]): SqlFragment {
  return {
    sql: fragments.length === 0
      ? '1 = 1'
      : fragments.map(fragment => `(${fragment.sql})`).join(' AND '),
    params: fragments.flatMap(fragment => fragment.params),
  };
}

/** Combines fragments with SQL OR, preserving parameter order. */
function orFrag(fragments: SqlFragment[]): SqlFragment {
  if (fragments.length === 1) return fragments[0]!;
  return {
    sql: fragments.map(fragment => `(${fragment.sql})`).join(' OR '),
    params: fragments.flatMap(fragment => fragment.params),
  };
}

/** Applies SQL NOT to one fragment. */
function notFrag(fragment: SqlFragment): SqlFragment {
  return { sql: `NOT (${fragment.sql})`, params: fragment.params };
}

/** Applies the shared negated-qualifier complement over one nullable predicate. */
function withQualifier(qualifier: readonly string[], fragment: SqlFragment): SqlFragment {
  if (!qualifier.includes('!')) return fragment;
  return { sql: `NOT COALESCE((${fragment.sql}), 0)`, params: fragment.params };
}

/** Escapes one literal term for SQLite LIKE with a backslash escape. */
function escapeLike(term: string): string {
  return term
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}

/** Matches one text column using the original ILIKE substring/exact semantics. */
function textColumnMatch(
  column: string,
  term: string,
  operator: ':' | '=',
  negated: boolean,
): SqlFragment {
  if (term === '') {
    return negated
      ? { sql: `(${column} IS NOT NULL AND ${column} <> '')`, params: [] }
      : { sql: `(${column} IS NULL OR ${column} = '')`, params: [] };
  }
  const escaped = escapeLike(term);
  const pattern = operator === ':' ? `%${escaped}%` : escaped;
  const fragment = { sql: `${column} LIKE ? ESCAPE '\\'`, params: [pattern] };
  return negated ? notFrag(fragment) : fragment;
}

/** Combines bare value groups with SQL AND/OR semantics. */
function matchGroups(groups: string[][], term: (value: string) => SqlFragment): SqlFragment {
  const predicates = groups.map(group => group.length === 1
    ? term(group[0]!)
    : andFrag(group.map(term)));
  return orFrag(predicates);
}

/** Builds the correlated EXISTS predicate for one card type/value token. */
function existsValue(token: string): SqlFragment {
  return {
    sql:  'EXISTS (SELECT 1 FROM yugioh_search_card_values v WHERE v.card_id = c.card_id AND v.value = ?)',
    params: [token],
  };
}

/** Compiles one regex necessary-substring condition against one text column. */
function compileTextCondition(
  condition: TextCondition,
  column: string,
): SqlFragment {
  if (condition.kind === 'contains') {
    return {
      sql:    `${column} LIKE ? ESCAPE '\\'`,
      params: [`%${escapeLike(condition.value)}%`],
    };
  }
  const children = condition.exprs.map(child => compileTextCondition(child, column));
  return condition.kind === 'and' ? andFrag(children) : orFrag(children);
}

/** Compiles text command matching for literal strings and rewritten regex conditions. */
function compileLocalizationText(
  command: ResolvedCommand,
  column: 'name' | 'text' | 'pendulum-text',
): SqlFragment {
  const columns = column === 'name'
    ? ['l.name']
    : column === 'pendulum-text'
      ? ['l.pendulum_text']
      : ['l.text', 'l.pendulum_text'];
  if (command.textCondition != null) {
    const matches = columns.map(columnSql => compileTextCondition(command.textCondition!, columnSql));
    const predicate = orFrag(matches);
    const negated = command.commandId !== 'raw' && command.qualifier.includes('!');
    return negated ? notFrag(predicate) : predicate;
  }
  if (typeof command.value !== 'string') invalidQuery();
  const operator = command.operator === '=' ? '=' : command.operator === ':' ? ':' : invalidQuery();
  if (command.commandId === 'raw') {
    const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
    return matchGroups(groups, term => textColumnMatch('l.name', term, ':', false));
  }
  if (column === 'text') {
    const termMatch = (term: string): SqlFragment => orFrag([
      textColumnMatch('l.text', term, operator, false),
      textColumnMatch('l.pendulum_text', term, operator, false),
    ]);
    const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
    const predicate = matchGroups(groups, termMatch);
    return command.qualifier.includes('!') ? notFrag(predicate) : predicate;
  }
  const negated = command.qualifier.includes('!');
  const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
  const columnSql = column === 'name' ? 'l.name' : 'l.pendulum_text';
  return matchGroups(groups, term => textColumnMatch(columnSql, term, operator, negated));
}

/** Compiles the language command with its comma and group semantics. */
function compileLang(command: ResolvedCommand): SqlFragment {
  if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
    invalidQuery();
  }
  const negated = command.qualifier.includes('!');
  const matchTerm = (term: string): SqlFragment => {
    const parts = command.operator === '=' ? [term] : term.split(',');
    for (const part of parts) {
      if (!yugiohLocale.safeParse(part).success) invalidQuery();
    }
    const match = parts.length === 1
      ? { sql: 'l.locale = ?', params: [parts[0]] }
      : orFrag(parts.map(part => ({ sql: 'l.locale = ?', params: [part] })));
    return negated ? notFrag(match) : match;
  };
  return command.argType === 'id'
    ? matchGroups(splitValueGroups(command.value), matchTerm)
    : matchTerm(command.value);
}

/** Compiles one format command against the normalized legality relation. */
function compileFormat(command: ResolvedCommand): SqlFragment {
  if (typeof command.value !== 'string') invalidQuery();
  const parsed = parseYugiohFormatFilter(command.value);
  if (parsed == null) invalidQuery();
  const existsLegality = (extraSql: string, extraParams: unknown[]): SqlFragment => ({
    sql: `EXISTS (SELECT 1 FROM yugioh_search_card_legalities lg WHERE lg.card_id = c.card_id AND lg.format = ?${extraSql})`,
    params: [parsed.format, ...extraParams],
  });
  let match: SqlFragment;
  if (parsed.kind === 'available') {
    match = existsLegality(' AND lg.status IN (\'legal\', \'limited\', \'semi-limited\', \'score\')', []);
  } else if (parsed.kind === 'status') {
    if (parsed.status === 'score') {
      match = existsLegality(' AND lg.status = \'score\' AND lg.score > 0', []);
    } else {
      match = existsLegality(' AND lg.status = ?', [parsed.status]);
    }
  } else {
    const sqlOperator = {
      '>':  '>',
      '>=': '>=',
      '<':  '<',
      '<=': '<=',
      '=':  '=',
    }[parsed.operator];
    const legalMatch: SqlFragment = {
      sql:  `? ${sqlOperator} ?`,
      params: [0, parsed.value],
    };
    const legal = andFrag([
      { sql: 'EXISTS (SELECT 1 FROM yugioh_search_card_legalities lg WHERE lg.card_id = c.card_id AND lg.format = ? AND lg.status = \'legal\')', params: [parsed.format] },
      legalMatch,
    ]);
    const scored = existsLegality(` AND lg.status = 'score' AND lg.score ${sqlOperator} ?`, [parsed.value]);
    match = orFrag([legal, scored]);
  }
  return withQualifier(command.qualifier, match);
}

/** Compiles one logical filter leaf against the joined card-localization row. */
function compileLeaf(command: ResolvedCommand): SqlFragment {
  const card = 'c';
  switch (command.commandId) {
  case 'raw':
    return compileLocalizationText(command, 'name');
  case 'name':
    return compileLocalizationText(command, 'name');
  case 'text':
    return compileLocalizationText(command, 'text');
  case 'pendulum-text':
    return compileLocalizationText(command, 'pendulum-text');
  case 'lang':
    return compileLang(command);
  case 'type': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      invalidQuery();
    }
    const tokens = command.value.split(',');
    if (tokens.length === 0 || tokens.some(token => token === '' || !isCardTypeToken(token))) {
      invalidQuery();
    }
    const present = andFrag(tokens.map(token => existsValue(token)));
    const positive = command.operator === ':'
      ? present
      : andFrag([
        present,
        ...cardTypeTokens
          .filter(token => !tokens.includes(token))
          .map(token => notFrag(existsValue(token))),
      ]);
    return withQualifier(command.qualifier, positive);
  }
  case 'attribute': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      invalidQuery();
    }
    if (!Object.hasOwn(yugiohAttributeMasks, command.value)) invalidQuery();
    const mask = yugiohAttributeMasks[command.value as keyof typeof yugiohAttributeMasks];
    return withQualifier(command.qualifier, {
      sql:    `(${card}.attribute & ?) <> 0`,
      params: [mask],
    });
  }
  case 'race': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      invalidQuery();
    }
    if (!Object.hasOwn(yugiohRaceMasks, command.value)) invalidQuery();
    const mask = yugiohRaceMasks[command.value as keyof typeof yugiohRaceMasks];
    return withQualifier(command.qualifier, {
      sql:    `(${card}.race & ?) <> 0`,
      params: [mask],
    });
  }
  case 'level':
  case 'rank':
  case 'link': {
    if (typeof command.value !== 'string') invalidQuery();
    const number = nonNegativeInteger(command.value);
    const positive = command.commandId === 'level'
      ? andFrag([
        existsValue('monster'),
        notFrag(existsValue('xyz')),
        notFrag(existsValue('link')),
        numericComparison(`${card}.level`, command.operator, number),
      ])
      : command.commandId === 'rank'
        ? andFrag([
          existsValue('monster'),
          existsValue('xyz'),
          numericComparison(`${card}.rank`, command.operator, number),
        ])
        : andFrag([
          existsValue('monster'),
          existsValue('link'),
          numericComparison(`${card}.link`, command.operator, number),
        ]);
    return withQualifier(command.qualifier, positive);
  }
  case 'scale': {
    if (typeof command.value !== 'string') invalidQuery();
    const number = nonNegativeInteger(command.value);
    const positive = andFrag([
      existsValue('monster'),
      existsValue('pendulum'),
      orFrag([
        numericComparison(`${card}.scale_left`, command.operator, number),
        numericComparison(`${card}.scale_right`, command.operator, number),
      ]),
    ]);
    return withQualifier(command.qualifier, positive);
  }
  case 'link-arrow': {
    if (typeof command.value !== 'string') invalidQuery();
    const parsed = parseYugiohLinkArrowValue(command.value);
    if (parsed == null) invalidQuery();
    const linkCheck = existsValue('link');
    const arrowSet = (): SqlFragment => ({
      sql:    `(CASE WHEN ${linkCheck.sql} THEN COALESCE(${card}.link_arrows, 0) ELSE 0 END)`,
      params: linkCheck.params,
    });
    const set = arrowSet();
    const requested = parsed.mask;
    let positive: SqlFragment;
    switch (command.operator) {
    case ':':
    case '>=':
      positive = {
        sql:    `((${set.sql}) & ?) = ?`,
        params: [...set.params, requested, requested],
      };
      break;
    case '>': {
      const a = arrowSet();
      const b = arrowSet();
      positive = andFrag([
        { sql: `((${a.sql}) & ?) = ?`, params: [...a.params, requested, requested] },
        { sql: `(${b.sql}) <> ?`, params: [...b.params, requested] },
      ]);
      break;
    }
    case '=':
      positive = { sql: `(${set.sql}) = ?`, params: [...set.params, requested] };
      break;
    case '<=':
      positive = {
        sql:    `((${set.sql}) | ?) = ?`,
        params: [...set.params, requested, requested],
      };
      break;
    case '<': {
      const a = arrowSet();
      const b = arrowSet();
      positive = andFrag([
        { sql: `((${a.sql}) | ?) = ?`, params: [...a.params, requested, requested] },
        { sql: `(${b.sql}) <> ?`, params: [...b.params, requested] },
      ]);
      break;
    }
    default:
      invalidQuery();
    }
    return withQualifier(command.qualifier, positive);
  }
  case 'attack':
  case 'defense': {
    if (typeof command.value !== 'string') invalidQuery();
    const isDefense = command.commandId === 'defense';
    const column = `${card}.${isDefense ? 'defense' : 'attack'}`;
    const guards = isDefense
      ? [existsValue('monster'), notFrag(existsValue('link'))]
      : [existsValue('monster')];
    const positive = (() => {
      if (command.value === '?') {
        if (command.operator !== ':' && command.operator !== '=') invalidQuery();
        return andFrag([...guards, { sql: `${column} < 0`, params: [] }]);
      }
      const number = nonNegativeInteger(command.value);
      return andFrag([
        ...guards,
        { sql: `${column} >= 0`, params: [] },
        numericComparison(column, command.operator, number),
      ]);
    })();
    return withQualifier(command.qualifier, positive);
  }
  case 'code': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=') || !/^\d+$/.test(command.value)) {
      invalidQuery();
    }
    return withQualifier(command.qualifier, { sql: `${card}.card_id = ?`, params: [command.value] });
  }
  case 'password': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=') || !/^\d{8}$/.test(command.value)) {
      invalidQuery();
    }
    return withQualifier(command.qualifier, { sql: `${card}.password = ?`, params: [command.value] });
  }
  case 'cid': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      invalidQuery();
    }
    const parsed = nonNegativeInteger(command.value);
    if (parsed <= 0) invalidQuery();
    return withQualifier(command.qualifier, { sql: `${card}.cid = ?`, params: [parsed] });
  }
  case 'format':
    return compileFormat(command);
  case 'ambit': {
    if (typeof command.value !== 'string') invalidQuery();
    const comparison = new Map<string, string>([
      [':', '<='],
      ['<=', '<='],
      ['<', '<'],
      ['=', '='],
      ['>', '>'],
      ['>=', '>='],
    ]).get(command.operator);
    if (comparison == null) invalidQuery();
    const target = AMBITS.indexOf(parseAmbitValue(command.value));
    return {
      sql: `(CASE ${card}.ambit WHEN 'primary' THEN 0 WHEN 'additional' THEN 1 WHEN 'full' THEN 2 ELSE 99 END) ${comparison} ?`,
      params: [target],
    };
  }
  default:
    invalidQuery();
  }
}

/** Compiles one logical query node into a SQLite WHERE fragment. */
function compileNode(query: LogicalQuery): SqlFragment {
  if (query.kind === 'leaf') {
    return compileLeaf(query.command);
  }
  if (query.kind === 'not') {
    return notFrag(compileNode(query.expr));
  }
  const children = query.exprs.map(child => compileNode(child));
  return query.kind === 'and' ? andFrag(children) : orFrag(children);
}

/** Compiles the full filter tree plus an optional ambit ceiling predicate. */
export function compileYugiohSqlFilter(
  filter: LogicalQuery | null,
  ceiling: Ambit | null,
): SqlFragment {
  const parts: SqlFragment[] = [];
  if (filter != null) {
    parts.push(compileNode(filter));
  }
  if (ceiling != null) {
    parts.push({
      sql: `(CASE c.ambit WHEN 'primary' THEN 0 WHEN 'additional' THEN 1 WHEN 'full' THEN 2 ELSE 99 END) <= ?`,
      params: [AMBITS.indexOf(ceiling)],
    });
  }
  return parts.length === 0 ? { sql: '1 = 1', params: [] } : andFrag(parts);
}

/** Reads the sort value from the resolved request, defaulting to card id ascending. */
export function yugiohOrderValue(request: QueryRequest): string | null {
  for (const sort of request.result.sort) {
    if (sort.kind === 'dsl') {
      if (typeof sort.command.value !== 'string') return null;
      return sort.command.value;
    }
    if (sort.kind === 'request') {
      return sort.value;
    }
    if (sort.kind === 'action-default') {
      return 'id+';
    }
  }
  return 'id+';
}

/** Builds the correlated display-name expression used by name ordering. */
function displayNameSql(lang: YugiohLocale, sourceOrders: Partial<Record<YugiohLocale, string[]>>): SqlFragment {
  const locales = [...new Set<YugiohLocale>([lang, 'ja', 'en'])];
  const subqueries: string[] = [];
  const params: unknown[] = [];
  for (const locale of locales) {
    const sources = yugiohSourceOrderFor(locale, sourceOrders);
    const sourceCase = sources.length === 0
      ? '0'
      : `CASE ${sources.map((source, index) => `WHEN l2.source = ? THEN ${index}`).join(' ')} ELSE ${sources.length} END`;
    subqueries.push(`(
      SELECT l2.name
      FROM yugioh_search_card_localizations l2
      WHERE l2.card_id = c.card_id
        AND l2.locale = ?
        AND l2.name IS NOT NULL
        AND trim(l2.name) <> ''
      ORDER BY ${sourceCase} ASC, l2.source ASC
      LIMIT 1
    )`);
    params.push(locale, ...sources);
  }
  return { sql: `COALESCE(${subqueries.join(', ')})`, params };
}

/** Compiles the resolved request's multi-key order into a SQLite ORDER BY fragment. */
export function compileYugiohSqlOrder(
  request: QueryRequest,
  lang: YugiohLocale,
  sourceOrders: Partial<Record<YugiohLocale, string[]>> = {},
): SqlFragment {
  const value = yugiohOrderValue(request);
  if (value == null) invalidQuery();
  const parts = parseYugiohOrderValue(value);
  if (parts == null) invalidQuery();
  const terms: SqlFragment[] = [];
  for (const part of parts) {
    const direction = part.direction === 'asc' ? 'ASC' : 'DESC';
    if (part.field === 'name') {
      const name = displayNameSql(lang, sourceOrders);
      terms.push({ sql: `(${name.sql}) ${direction} NULLS LAST`, params: name.params });
    } else if (part.field === 'id') {
      terms.push({ sql: `c.card_id ${direction}`, params: [] });
    } else {
      const isMonster = existsValue('monster');
      const isXyz = existsValue('xyz');
      const isLink = existsValue('link');
      let expression: SqlFragment;
      if (part.field === 'level') {
        expression = {
          sql: `CASE WHEN ${isMonster.sql} AND NOT ${isXyz.sql} AND NOT ${isLink.sql} THEN c.level ELSE NULL END`,
          params: [...isMonster.params, ...isXyz.params, ...isLink.params],
        };
      } else if (part.field === 'rank') {
        expression = {
          sql: `CASE WHEN ${isMonster.sql} AND ${isXyz.sql} THEN c.rank ELSE NULL END`,
          params: [...isMonster.params, ...isXyz.params],
        };
      } else if (part.field === 'link') {
        expression = {
          sql: `CASE WHEN ${isMonster.sql} AND ${isLink.sql} THEN c.link ELSE NULL END`,
          params: [...isMonster.params, ...isLink.params],
        };
      } else if (part.field === 'attack') {
        expression = {
          sql: `CASE WHEN ${isMonster.sql} AND c.attack >= 0 THEN c.attack ELSE NULL END`,
          params: isMonster.params,
        };
      } else {
        expression = {
          sql: `CASE WHEN ${isMonster.sql} AND NOT ${isLink.sql} AND c.defense >= 0 THEN c.defense ELSE NULL END`,
          params: [...isMonster.params, ...isLink.params],
        };
      }
      terms.push({ sql: `(${expression.sql}) ${direction} NULLS LAST`, params: expression.params });
    }
  }
  if (!parts.some(part => part.field === 'id')) {
    terms.push({ sql: 'c.card_id ASC', params: [] });
  }
  return {
    sql:    terms.map(term => term.sql).join(', '),
    params: terms.flatMap(term => term.params),
  };
}
