import { QueryError } from '#search/command/error';
import type { CapabilityGap, LogicalQuery, ResolvedCommand } from '#search/logical';
import { splitValueGroups } from '#search/server/command/terms';
import { parseAmbitValue } from '#search/server/ambit';
import { AMBITS } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import { yugiohLocale } from '#model/user-config';
import type { YugiohLocale } from '#model/user-config';
import {
  cardTypeTokens,
  isCardTypeToken,
  parseYugiohFormatFilter,
  parseYugiohLinkArrowValue,
  yugiohAttributeMasks,
  yugiohRaceMasks,
} from '#model/yugioh/search/tokens';

/** Card-level values loaded from one local base package. */
export type LocalCard = {
  cardId:      string;
  cid:         number | null;
  password:    string | null;
  ambit:       Ambit;
  attribute:   number | null;
  race:        number | null;
  level:       number | null;
  rank:        number | null;
  link:        number | null;
  scaleLeft:   number | null;
  scaleRight:  number | null;
  linkArrows:  number;
  attack:      number | null;
  defense:     number | null;
  imageKey:    string | null;
  imageSha256: string | null;
  typeMain:    string[];
  typeSub:     string[];
  legalities:  Map<string, { status: string; score: number | null }>;
};

/** One localization record loaded from an attached locale package. */
export type LocalLocalization = {
  locale:       string;
  source:       string;
  name:         string | null;
  rubyName:     string | null;
  typeline:     string | null;
  text:         string | null;
  pendulumText: string | null;
};

/** One card-localization witness row evaluated by the SQL-like filter tree. */
export type LocalRow = {
  card: LocalCard;
  loc:  LocalLocalization | null;
};

type Tri = boolean | null;

/** SQL three-valued AND. */
function andTri(...values: Tri[]): Tri {
  let hasNull = false;
  for (const value of values) {
    if (value === false) return false;
    if (value === null) hasNull = true;
  }
  return hasNull ? null : true;
}

/** SQL three-valued OR. */
function orTri(...values: Tri[]): Tri {
  let hasNull = false;
  for (const value of values) {
    if (value === true) return true;
    if (value === null) hasNull = true;
  }
  return hasNull ? null : false;
}

/** SQL three-valued NOT. */
function notTri(value: Tri): Tri {
  return value === null ? null : !value;
}

/** Applies the shared negated-qualifier complement over one predicate. */
function withQualifier(qualifier: readonly string[], predicate: Tri): Tri {
  return qualifier.includes('!') ? !(predicate ?? false) : predicate;
}

/** Builds an invalid-query error matching the original PostgreSQL handlers. */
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

/** Compares either number against a search value with SQL null propagation. */
function numericComparison(value: number | null, operator: string, target: number): Tri {
  if (value == null) return null;
  switch (operator) {
  case ':':
  case '=':
    return value === target;
  case '>':
    return value > target;
  case '>=':
    return value >= target;
  case '<':
    return value < target;
  case '<=':
    return value <= target;
  default:
    return invalidQuery();
  }
}

/** Compares a nullable equality predicate with SQL null propagation. */
function eqTri(value: string | number | null, expected: string | number): Tri {
  if (value == null) return null;
  return value === expected;
}

/** Matches one text column with the same string and negation semantics as the original path. */
function columnTextMatch(value: string | null, term: string, operator: ':' | '=', negated: boolean): Tri {
  if (term === '') {
    if (!negated) {
      return value === null || value === '';
    }
    return value !== null && value !== '';
  }
  if (value === null) {
    return null;
  }
  const haystack = value.toLowerCase();
  const needle = term.toLowerCase();
  const matched = operator === ':' ? haystack.includes(needle) : haystack === needle;
  return negated ? !matched : matched;
}

/** Combines bare value groups with SQL three-valued AND/OR semantics. */
function matchGroups(groups: string[][], term: (value: string) => Tri): Tri {
  const predicates = groups.map(group => group.length === 1
    ? term(group[0]!)
    : andTri(...group.map(term)));
  return predicates.length === 1 ? predicates[0]! : orTri(...predicates);
}

/** Evaluates text against either the localization name or a selected column. */
function localizationTextMatch(
  row: LocalRow,
  column: 'name' | 'text' | 'pendulum-text',
  command: ResolvedCommand,
  options: { forceOperator?: ':', ignoreQualifier?: boolean } = {},
): Tri {
  if (typeof command.value !== 'string') {
    return invalidQuery();
  }
  const operator = options.forceOperator
    ?? (command.operator === '=' ? '=' : command.operator === ':' ? ':' : null);
  if (operator == null) {
    return invalidQuery();
  }
  const negated = options.ignoreQualifier === true ? false : command.qualifier.includes('!');
  const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
  const fieldValue = column === 'name'
    ? row.loc?.name ?? null
    : column === 'pendulum-text'
      ? row.loc?.pendulumText ?? null
      : row.loc?.text ?? null;
  return matchGroups(groups, term => columnTextMatch(fieldValue, term, operator, negated));
}

/** Mirrors the original text handler's OR across effect text and pendulum text. */
function textAcrossColumns(row: LocalRow, command: ResolvedCommand): Tri {
  if (typeof command.value !== 'string') {
    return invalidQuery();
  }
  const operator = command.operator === '=' ? '=' : command.operator === ':' ? ':' : invalidQuery();
  const termMatch = (term: string): Tri => orTri(
    columnTextMatch(row.loc?.text ?? null, term, operator, false),
    columnTextMatch(row.loc?.pendulumText ?? null, term, operator, false),
  );
  const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
  const predicate = matchGroups(groups, termMatch);
  return command.qualifier.includes('!') ? notTri(predicate) : predicate;
}

/** Evaluates the localization language command with its comma and group semantics. */
function langMatch(row: LocalRow, command: ResolvedCommand): Tri {
  if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
    return invalidQuery();
  }
  const negated = command.qualifier.includes('!');
  const matchTerm = (term: string): Tri => {
    const parts = command.operator === '=' ? [term] : term.split(',');
    for (const part of parts) {
      if (!yugiohLocale.safeParse(part).success) {
        return invalidQuery();
      }
    }
    const locale = row.loc?.locale ?? null;
    const matched = orTri(...parts.map(part => locale === null ? null : locale === part));
    return negated ? notTri(matched) : matched;
  };
  return command.argType === 'id'
    ? matchGroups(splitValueGroups(command.value), matchTerm)
    : matchTerm(command.value);
}

/** Evaluates one card type token against both main and sub category facts. */
function hasCardType(card: LocalCard, token: string): boolean {
  return card.typeMain.includes(token) || card.typeSub.includes(token);
}

/** Evaluates one resolved leaf command against one card-localization witness row. */
function evaluateCommand(command: ResolvedCommand, row: LocalRow): Tri {
  const { card } = row;
  switch (command.commandId) {
  case 'raw':
    return localizationTextMatch(row, 'name', command, { forceOperator: ':', ignoreQualifier: true });

  case 'name':
    return localizationTextMatch(row, 'name', command);

  case 'text':
    return textAcrossColumns(row, command);

  case 'pendulum-text':
    return localizationTextMatch(row, 'pendulum-text', command);

  case 'lang':
    return langMatch(row, command);

  case 'type': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      return invalidQuery();
    }
    const tokens = command.value.split(',');
    if (tokens.length === 0 || tokens.some(token => token === '' || !isCardTypeToken(token))) {
      return invalidQuery();
    }
    const present = andTri(...tokens.map(token => hasCardType(card, token)));
    const positive = command.operator === ':'
      ? present
      : andTri(
        present,
        ...cardTypeTokens
          .filter(token => !tokens.includes(token))
          .map(token => !hasCardType(card, token)),
      );
    return withQualifier(command.qualifier, positive);
  }

  case 'attribute': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      return invalidQuery();
    }
    if (!Object.hasOwn(yugiohAttributeMasks, command.value)) {
      return invalidQuery();
    }
    const mask = yugiohAttributeMasks[command.value as keyof typeof yugiohAttributeMasks];
    const predicate = card.attribute === null ? null : (card.attribute & mask) !== 0;
    return withQualifier(command.qualifier, predicate);
  }

  case 'race': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      return invalidQuery();
    }
    if (!Object.hasOwn(yugiohRaceMasks, command.value)) {
      return invalidQuery();
    }
    const mask = yugiohRaceMasks[command.value as keyof typeof yugiohRaceMasks];
    const predicate = card.race === null ? null : (card.race & mask) !== 0;
    return withQualifier(command.qualifier, predicate);
  }

  case 'level': {
    if (typeof command.value !== 'string') return invalidQuery();
    const number = nonNegativeInteger(command.value);
    const isMonster = card.typeMain.includes('monster');
    const predicate = andTri(
      isMonster,
      !card.typeSub.includes('xyz'),
      !card.typeSub.includes('link'),
      numericComparison(card.level, command.operator, number),
    );
    return withQualifier(command.qualifier, predicate);
  }

  case 'rank': {
    if (typeof command.value !== 'string') return invalidQuery();
    const number = nonNegativeInteger(command.value);
    const predicate = andTri(
      card.typeMain.includes('monster'),
      card.typeSub.includes('xyz'),
      numericComparison(card.rank, command.operator, number),
    );
    return withQualifier(command.qualifier, predicate);
  }

  case 'link': {
    if (typeof command.value !== 'string') return invalidQuery();
    const number = nonNegativeInteger(command.value);
    const predicate = andTri(
      card.typeMain.includes('monster'),
      card.typeSub.includes('link'),
      numericComparison(card.link, command.operator, number),
    );
    return withQualifier(command.qualifier, predicate);
  }

  case 'scale': {
    if (typeof command.value !== 'string') return invalidQuery();
    const number = nonNegativeInteger(command.value);
    const predicate = andTri(
      card.typeMain.includes('monster'),
      card.typeSub.includes('pendulum'),
      orTri(
        numericComparison(card.scaleLeft, command.operator, number),
        numericComparison(card.scaleRight, command.operator, number),
      ),
    );
    return withQualifier(command.qualifier, predicate);
  }

  case 'link-arrow': {
    if (typeof command.value !== 'string') return invalidQuery();
    const parsed = parseYugiohLinkArrowValue(command.value);
    if (parsed == null) return invalidQuery();
    const arrowSet = card.typeSub.includes('link') ? card.linkArrows : 0;
    const requested = parsed.mask;
    let positive: boolean;
    switch (command.operator) {
    case ':':
    case '>=':
      positive = (arrowSet & requested) === requested;
      break;
    case '>':
      positive = (arrowSet & requested) === requested && arrowSet !== requested;
      break;
    case '=':
      positive = arrowSet === requested;
      break;
    case '<=':
      positive = (arrowSet | requested) === requested;
      break;
    case '<':
      positive = (arrowSet | requested) === requested && arrowSet !== requested;
      break;
    default:
      return invalidQuery();
    }
    return withQualifier(command.qualifier, positive);
  }

  case 'attack':
  case 'defense': {
    if (typeof command.value !== 'string') return invalidQuery();
    const isDefense = command.commandId === 'defense';
    const stat = isDefense ? card.defense : card.attack;
    const positive = (() => {
      if (command.value === '?') {
        if (command.operator !== ':' && command.operator !== '=') return invalidQuery();
        return andTri(
          card.typeMain.includes('monster'),
          ...(isDefense ? [!card.typeSub.includes('link')] : []),
          stat === null ? null : stat < 0,
        );
      }
      const number = nonNegativeInteger(command.value);
      return andTri(
        card.typeMain.includes('monster'),
        ...(isDefense ? [!card.typeSub.includes('link')] : []),
        stat === null ? null : stat >= 0,
        numericComparison(stat, command.operator, number),
      );
    })();
    return withQualifier(command.qualifier, positive);
  }

  case 'code': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=') || !/^\d+$/.test(command.value)) {
      return invalidQuery();
    }
    return withQualifier(command.qualifier, eqTri(card.cardId, command.value));
  }

  case 'password': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=') || !/^\d{8}$/.test(command.value)) {
      return invalidQuery();
    }
    return withQualifier(command.qualifier, eqTri(card.password, command.value));
  }

  case 'cid': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      return invalidQuery();
    }
    const parsed = nonNegativeInteger(command.value);
    if (parsed <= 0) return invalidQuery();
    return withQualifier(command.qualifier, eqTri(card.cid, parsed));
  }

  case 'format': {
    if (typeof command.value !== 'string') return invalidQuery();
    const parsed = parseYugiohFormatFilter(command.value);
    if (parsed == null) return invalidQuery();
    const entry = card.legalities.get(parsed.format) ?? null;
    const status = entry?.status ?? null;
    const points = status === 'legal'
      ? 0
      : status === 'score' && entry?.score != null
        ? entry.score
        : null;
    let match: Tri;
    if (parsed.kind === 'available') {
      match = status === null
        ? null
        : ['legal', 'limited', 'semi-limited', 'score'].includes(status);
    } else if (parsed.kind === 'status') {
      if (parsed.status === 'score') {
        match = status === null
          ? null
          : status !== 'score'
            ? false
            : points === null
              ? null
              : points > 0;
      } else {
        match = status === null ? null : status === parsed.status;
      }
    } else {
      match = points === null ? null : numericComparison(points, parsed.operator, parsed.value);
    }
    return withQualifier(command.qualifier, match);
  }

  case 'ambit': {
    if (typeof command.value !== 'string') return invalidQuery();
    const comparison = new Map<string, string>([
      [':', '<='],
      ['<=', '<='],
      ['<', '<'],
      ['=', '='],
      ['>', '>'],
      ['>=', '>='],
    ]).get(command.operator);
    if (comparison == null) return invalidQuery();
    const requested = parseAmbitValue(command.value);
    const current = AMBITS.indexOf(card.ambit);
    const target = AMBITS.indexOf(requested);
    switch (comparison) {
    case '<=': return current <= target;
    case '<': return current < target;
    case '=': return current === target;
    case '>': return current > target;
    case '>=': return current >= target;
    default: return invalidQuery();
    }
  }

  default:
    return invalidQuery();
  }
}

/** Evaluates one logical query node with SQL three-valued semantics. */
function evaluateNode(query: LogicalQuery, row: LocalRow): Tri {
  if (query.kind === 'leaf') {
    return evaluateCommand(query.command, row);
  }
  if (query.kind === 'not') {
    return notTri(evaluateNode(query.expr, row));
  }
  const values = query.exprs.map(child => evaluateNode(child, row));
  return query.kind === 'and' ? andTri(...values) : orTri(...values);
}

/** Reports whether one witness row satisfies the full logical filter. */
export function matchesLocalRow(filter: LogicalQuery | null, row: LocalRow): boolean {
  return filter == null ? true : evaluateNode(filter, row) === true;
}

/** Checks whether a subtree contains any localization-dependent command. */
function containsLocalization(query: LogicalQuery): boolean {
  if (query.kind === 'leaf') {
    return ['raw', 'name', 'text', 'pendulum-text', 'lang'].includes(query.command.commandId);
  }
  if (query.kind === 'not') {
    return containsLocalization(query.expr);
  }
  return query.exprs.some(containsLocalization);
}

/** Reports whether a lang leaf refers only to the attached locale. */
function refersToAttachedLocale(command: ResolvedCommand, attached: YugiohLocale): boolean {
  if (typeof command.value !== 'string') return false;
  if (command.operator !== ':' && command.operator !== '=') return false;
  if (/[,|&]/.test(command.value)) return false;
  return command.value === attached && yugiohLocale.safeParse(command.value).success;
}

/** Verifies localization leaves are guarded by a positive attached-locale scope. */
function scopeAllowed(
  query: LogicalQuery,
  attached: YugiohLocale,
  guarded: boolean,
): boolean {
  if (query.kind === 'leaf') {
    const { command } = query;
    if (command.commandId === 'lang') {
      return refersToAttachedLocale(command, attached);
    }
    if (['raw', 'name', 'text', 'pendulum-text'].includes(command.commandId)) {
      return guarded;
    }
    return true;
  }
  if (query.kind === 'not') {
    // Negating a localization expression depends on locales outside the package.
    return !containsLocalization(query.expr) && scopeAllowed(query.expr, attached, guarded);
  }
  if (query.kind === 'and') {
    const hasGuard = query.exprs.some(child =>
      child.kind === 'leaf'
      && child.command.commandId === 'lang'
      && !child.command.qualifier.includes('!')
      && refersToAttachedLocale(child.command, attached));
    return query.exprs.every(child => scopeAllowed(child, attached, guarded || hasGuard));
  }
  return query.exprs.every(child => scopeAllowed(child, attached, guarded));
}

/** Detects text values that need the original PostgreSQL escaping/collation behavior. */
function unsupportedTextValue(query: LogicalQuery): boolean {
  if (query.kind === 'leaf') {
    const command = query.command;
    if (['raw', 'name', 'text', 'pendulum-text'].includes(command.commandId) && typeof command.value === 'string') {
      return command.value.includes('\\') || command.value.includes('\0');
    }
    return false;
  }
  if (query.kind === 'not') {
    return unsupportedTextValue(query.expr);
  }
  return query.exprs.some(unsupportedTextValue);
}

/** Returns a capability gap when the local package cannot answer the request exactly. */
export function localLanguageScopeGap(
  filter: LogicalQuery | null,
  attached: YugiohLocale,
): CapabilityGap | null {
  if (filter == null) {
    return null;
  }
  if (unsupportedTextValue(filter)) {
    return {
      kind:   'text-semantics',
      field:  'text',
      detail: 'Text escaping or NUL values require the original PostgreSQL path.',
    };
  }
  if (!scopeAllowed(filter, attached, false)) {
    return {
      kind:   'text-semantics',
      field:  'locale',
      detail: 'Local packages can only answer localization queries scoped to their attached locale.',
    };
  }
  return null;
}
