import type { Ability, Attack, Card, CardLocalization, CardKind, Modifier, MoveLocalization, RuleText } from '@tcg-cards/model/pokemon/schema/card';
import type { MainLocale } from '@tcg-cards/model/pokemon/schema/basic';

import {
  allocateNewCardIds,
  buildPokemonHashInput,
  compareCodePoints,
  compareRepresentativeOrder,
  compareSourceKeys,
  encodePokemonHashInput,
  ProjectionIdentityError,
  slugifyPokemonName,
  type NewCardCandidate,
  type ProjectionSourceKey,
  type ProjectionSourceText,
} from './identity';

/** One source card row loaded from pokemon_data. */
export interface ProjectionSourceCard {
  setId:       string;
  cardId:      string;
  language:    string;
  name:        string;
  englishName: string | null;
  cardType:    string | null;
  data:        Record<string, unknown>;
}

/** One source printed-text row loaded from pokemon_data. */
export interface ProjectionSourceTextRow {
  setId:  string;
  cardId: string;
  data:   Record<string, unknown>;
}

/** One source play group row loaded from pokemon_data. */
export interface ProjectionSourcePlay {
  playId: string;
  name:   string;
}

/** One source play membership row loaded from pokemon_data. */
export interface ProjectionSourcePlayMember {
  playId: string;
  setId:  string;
  cardId: string;
}

/** One persisted source-card mapping row. */
export interface ProjectionExistingMapping {
  sourceSetId:  string;
  sourceCardId: string;
  cardId:       string;
  active:       boolean;
}

/** One persisted first-allocation identity row. */
export interface ProjectionExistingIdentity {
  cardId:               string;
  slug:                 string;
  kind:                 string;
  hashInput:            string;
  representativeSetId:  string;
  representativeCardId: string;
  sourceKeys:           ProjectionSourceKey[];
}

/** One desired active card row produced by the projection. */
export interface DesiredCard extends Omit<Card, 'ambit'> {
  ambit: 'full';
}

/** One desired active card localization row produced by the projection. */
export interface DesiredCardLocalization extends Omit<CardLocalization, 'locale'> {
  locale: MainLocale;
}

/** One desired source-card mapping row. */
export interface DesiredMapping {
  sourceSetId:  string;
  sourceCardId: string;
  cardId:       string;
}

/** One new identity allocation row to insert. */
export interface NewIdentityAllocation {
  cardId:               string;
  slug:                 string;
  kind:                 string;
  hashInput:            string;
  representativeSetId:  string;
  representativeCardId: string;
  sourceKeys:           ProjectionSourceKey[];
}

/** One warning group collected while computing a projection. */
export interface ProjectionWarningGroup {
  type:    string;
  total:   number;
  samples: Array<{ recordId: string, message: string }>;
}

/** Complete in-memory projection computation before database diffing or writing. */
export interface ProjectionComputation {
  sourceCards:   number;
  cards:         DesiredCard[];
  localizations: DesiredCardLocalization[];
  mappings:      DesiredMapping[];
  newIdentities: NewIdentityAllocation[];
  identities: {
    total:     number;
    allocated: number;
    retained:  number;
  };
  warnings: ProjectionWarningGroup[];
}

const warningSampleLimit = 20;

/** Bounded warning collector grouped by warning type. */
class WarningCollector {
  private readonly groups = new Map<string, { total: number, samples: Array<{ recordId: string, message: string }> }>();

  add(type: string, recordId: string, message: string): void {
    let group = this.groups.get(type);
    if (!group) {
      group = { total: 0, samples: [] };
      this.groups.set(type, group);
    }
    group.total++;
    if (group.samples.length < warningSampleLimit) {
      group.samples.push({ recordId, message });
    }
  }

  list(): ProjectionWarningGroup[] {
    return [...this.groups.entries()]
      .sort(([left], [right]) => compareCodePoints(left, right))
      .map(([type, group]) => ({ type, total: group.total, samples: group.samples }));
  }
}

/** Returns whether a value is a non-array object record. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** Returns a string value or null without collapsing explicit empty strings. */
function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Returns a finite integer value or null. */
function asInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/** Returns an array of string values, dropping absent or non-string entries. */
function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

/** Returns a non-empty trimmed string or null. */
function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Extracts the nested printed text object from one text source row. */
function textBodyOf(row: ProjectionSourceTextRow | undefined): Record<string, unknown> | null {
  if (!row) return null;
  return asRecord(row.data.text);
}

/** Extracts the release date recorded on one source card. */
function releaseDateOf(card: ProjectionSourceCard): string | null {
  const released = asRecord(card.data.released);
  return asString(released?.date) ?? null;
}

/** Normalizes a source card type/text kind into one card kind, or null when unrecognized. */
function asCardKind(value: unknown): CardKind | null {
  if (value === 'pokemon' || value === 'trainer' || value === 'energy') return value;
  return null;
}

/** Resolves the card kind reported by one source record. */
function cardKindOf(card: ProjectionSourceCard, textBody: Record<string, unknown> | null): CardKind | null {
  return asCardKind(card.cardType) ?? asCardKind(textBody?.kind);
}

/** Extracts a usable source text object when its kind is absent or matches the group kind. */
function usableTextBody(
  textRow: ProjectionSourceTextRow | undefined,
  kind: CardKind,
): Record<string, unknown> | null {
  const body = textBodyOf(textRow);
  if (!body) return null;
  const textKind = asCardKind(body.kind);
  if (textKind && textKind !== kind) return null;
  return body;
}

/** Maps CardCorpus language codes onto the public Pokémon locale enum. */
function mapLocale(language: string): MainLocale | null {
  switch (language) {
  case 'en': return 'en';
  case 'ja': return 'ja';
  case 'zh-Hans': return 'zhs';
  case 'zh-Hant': return 'zht';
  case 'ko': return 'ko';
  case 'th': return 'th';
  case 'id': return 'id';
  case 'fr': return 'fr';
  case 'de': return 'de';
  case 'it': return 'it';
  case 'es': return 'es';
  case 'es-419': return 'mx';
  case 'pt': return 'pt';
  case 'nl': return 'nl';
  case 'ru': return 'ru';
  case 'pl': return 'pl';
  default: return null;
  }
}

/** Builds the source-order descriptor for one source card. */
function sourceOrderRecord(card: ProjectionSourceCard) {
  return {
    source:      { setId: card.setId, cardId: card.cardId },
    releaseDate: releaseDateOf(card),
    language:    card.language,
  };
}

/** Resolves the trusted English name for one candidate group, or null when none exists. */
function resolveEnglishName(
  playName: string | undefined,
  orderedCards: readonly ProjectionSourceCard[],
): string | null {
  const fromPlay = nonEmpty(playName);
  if (fromPlay) return fromPlay;
  for (const card of orderedCards) {
    const candidate = nonEmpty(card.englishName) ?? nonEmpty(asString(card.data.englishName));
    if (candidate) return candidate;
  }
  for (const card of orderedCards) {
    if (card.language !== 'en') continue;
    const candidate = nonEmpty(card.name) ?? nonEmpty(asString(card.data.name));
    if (candidate) return candidate;
  }
  return null;
}

/** Resolves a candidate group's card kind, preferring the majority with a stable tie-break. */
function resolveGroupKind(
  groupCards: readonly ProjectionSourceCard[],
  textByKey: ReadonlyMap<string, ProjectionSourceTextRow>,
  groupId:    string,
  warnings:   WarningCollector,
): CardKind {
  const counts = new Map<CardKind, number>();
  for (const card of groupCards) {
    const key = sourceRowKey(card.setId, card.cardId);
    const kind = cardKindOf(card, textBodyOf(textByKey.get(key)));
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  if (counts.size === 0) {
    throw new ProjectionIdentityError('missing_card_kind', '来源卡牌缺少可识别的卡牌类型，无法投影。');
  }
  if (counts.size > 1) {
    warnings.add('mixed_card_kind', groupId, '同一分组内存在多种卡牌类型，已按多数类型投影。');
  }
  const priority: CardKind[] = ['pokemon', 'trainer', 'energy'];
  return priority.reduce((best, kind) => (
    (counts.get(kind) ?? 0) > (counts.get(best) ?? 0) ? kind : best
  ), priority[0]!);
}

/** Builds a stable key for one source card row. */
function sourceRowKey(setId: string, cardId: string): string {
  return `${setId}\u0000${cardId}`;
}

/** Maps source text abilities into domain Card ability entries. */
function projectAbilities(body: Record<string, unknown> | null): Ability[] {
  const raw = body?.abilities;
  if (!Array.isArray(raw)) return [];
  return raw.map(entry => {
    const item = asRecord(entry) ?? {};
    return { label: asString(item.label) };
  });
}

/** Maps source text attacks into domain Card attack entries. */
function projectAttacks(body: Record<string, unknown> | null): Attack[] {
  const raw = body?.attacks;
  if (!Array.isArray(raw)) return [];
  return raw.map(entry => {
    const item = asRecord(entry) ?? {};
    return {
      label:  asString(item.label),
      cost:   asStringArray(item.cost),
      damage: asString(item.damage),
    };
  });
}

/** Maps source text modifiers into domain weakness/resistance entries. */
function projectModifiers(value: unknown): Modifier[] {
  if (!Array.isArray(value)) return [];
  return value.map(entry => {
    const item = asRecord(entry) ?? {};
    return {
      type:  asString(item.type) ?? '',
      value: asString(item.value) ?? '',
    };
  });
}

/** Builds the fixed identity text projection from one source text body. */
function identityTextSource(body: Record<string, unknown> | null): ProjectionSourceText | null {
  if (!body) return null;
  const attacks = Array.isArray(body.attacks)
    ? body.attacks.map(entry => {
      const item = asRecord(entry) ?? {};
      return {
        cost:   Array.isArray(item.cost) ? asStringArray(item.cost) : null,
        damage: asString(item.damage),
        name:   asString(item.name),
      };
    })
    : null;
  const abilities = Array.isArray(body.abilities)
    ? body.abilities.map(entry => {
      const item = asRecord(entry) ?? {};
      return { name: asString(item.name) };
    })
    : null;
  const modifiers = (value: unknown) => {
    if (!Array.isArray(value)) return null;
    return value.map(entry => {
      const item = asRecord(entry) ?? {};
      return {
        type:  asString(item.type),
        value: asString(item.value),
      };
    });
  };
  return {
    hp:         asInteger(body.hp),
    types:      Array.isArray(body.types) ? asStringArray(body.types) : null,
    stage:      asString(body.stage),
    retreat:    asInteger(body.retreat),
    attacks,
    abilities,
    weakness:   modifiers(body.weakness),
    resistance: modifiers(body.resistance),
  };
}

/** Maps one source text body into a localized move list. */
function projectMoves(value: unknown): MoveLocalization[] {
  if (!Array.isArray(value)) return [];
  return value.map(entry => {
    const item = asRecord(entry) ?? {};
    return {
      name: asString(item.name) ?? '',
      text: asString(item.text),
    };
  });
}

/** Maps one source text body into card-level rules. */
function projectRules(value: unknown): RuleText[] {
  if (!Array.isArray(value)) return [];
  return value.map(entry => {
    const item = asRecord(entry) ?? {};
    return {
      label: asString(item.label),
      text:  asString(item.text) ?? '',
    };
  });
}

/** Builds one desired Card row from the representative text body. */
function buildDesiredCard(
  cardId: string,
  kind:   CardKind,
  body:   Record<string, unknown> | null,
): DesiredCard {
  return {
    cardId,
    ambit:      'full',
    kind,
    subtype:    asString(body?.subtype),
    markers:    asStringArray(body?.markers),
    stage:      asString(body?.stage),
    level:      asInteger(body?.level),
    hp:         asInteger(body?.hp),
    types:      asStringArray(body?.types),
    abilities:  projectAbilities(body),
    attacks:    projectAttacks(body),
    weakness:   projectModifiers(body?.weakness),
    resistance: projectModifiers(body?.resistance),
    retreat:    asInteger(body?.retreat),
  };
}

/** Builds one desired CardLocalization row from one source text card entry. */
function buildDesiredLocalization(
  cardId: string,
  locale: MainLocale,
  textRow: ProjectionSourceTextRow,
  sourceCard: ProjectionSourceCard | undefined,
): DesiredCardLocalization {
  const body = textBodyOf(textRow)!;
  const topName = asString(textRow.data.name);
  const name = asString(body.name) ?? topName ?? sourceCard?.name ?? '';
  return {
    cardId,
    locale,
    name,
    rubyName:    null,
    evolvesFrom: asString(body.evolvesFrom),
    abilities:   projectMoves(body.abilities),
    attacks:     projectMoves(body.attacks),
    effect:      asStringArray(body.effect),
    rules:       projectRules(body.rules),
  };
}

/** Resolves the representative source key for one candidate group. */
function representativeOf(
  groupCards:  readonly ProjectionSourceCard[],
  orderedCards: readonly ProjectionSourceCard[],
): ProjectionSourceKey {
  const card = orderedCards[0] ?? groupCards[0]!;
  return { setId: card.setId, cardId: card.cardId };
}

/** Computes the complete projection result from loaded source and state rows. */
export function computeProjection(snapshot: {
  cards:       readonly ProjectionSourceCard[];
  texts:       readonly ProjectionSourceTextRow[];
  plays:       readonly ProjectionSourcePlay[];
  playMembers: readonly ProjectionSourcePlayMember[];
  mappings:    readonly ProjectionExistingMapping[];
  identities:  readonly ProjectionExistingIdentity[];
}): ProjectionComputation {
  const warnings = new WarningCollector();
  const cardByKey = new Map<string, ProjectionSourceCard>();
  for (const card of snapshot.cards) {
    cardByKey.set(sourceRowKey(card.setId, card.cardId), card);
  }
  const textByKey = new Map<string, ProjectionSourceTextRow>();
  for (const text of snapshot.texts) {
    textByKey.set(sourceRowKey(text.setId, text.cardId), text);
  }
  const playById = new Map(snapshot.plays.map(play => [play.playId, play]));

  const playGroups = new Map<string, ProjectionSourceCard[]>();
  const membershipOwner = new Map<string, string>();
  for (const member of snapshot.playMembers) {
    const key = sourceRowKey(member.setId, member.cardId);
    if (!playById.has(member.playId)) {
      warnings.add('missing_play', `${member.playId}/${member.setId}/${member.cardId}`, '重印成员引用的重印分组不存在。');
      continue;
    }
    const card = cardByKey.get(key);
    if (!card) {
      warnings.add('missing_source_card', `${member.setId}/${member.cardId}`, '重印成员引用的来源卡牌不存在。');
      continue;
    }
    const owner = membershipOwner.get(key);
    if (owner && owner !== member.playId) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '来源卡牌同时属于多个重印分组，无法投影。',
      );
    }
    membershipOwner.set(key, member.playId);
    const list = playGroups.get(member.playId) ?? [];
    list.push(card);
    playGroups.set(member.playId, list);
  }

  interface CandidateGroup {
    key:       string;
    playId?:   string;
    playName?: string;
    cards:     ProjectionSourceCard[];
  }
  const groups: CandidateGroup[] = [];
  for (const [playId, cards] of playGroups) {
    if (cards.length === 0) continue;
    groups.push({ key: `play:${playId}`, playId, playName: playById.get(playId)?.name, cards });
  }
  for (const card of snapshot.cards) {
    const key = sourceRowKey(card.setId, card.cardId);
    if (membershipOwner.has(key)) continue;
    groups.push({ key: `card:${key}`, cards: [card] });
  }

  const existingMappingByKey = new Map<string, ProjectionExistingMapping>();
  for (const mapping of snapshot.mappings) {
    existingMappingByKey.set(sourceRowKey(mapping.sourceSetId, mapping.sourceCardId), mapping);
  }
  const existingIdentityByCardId = new Map(snapshot.identities.map(identity => [identity.cardId, identity]));

  const resolvedGroups = groups.map(group => {
    const orderedCards = [...group.cards].sort((left, right) => (
      compareRepresentativeOrder(sourceOrderRecord(left), sourceOrderRecord(right))
    ));
    const sourceKeys = group.cards
      .map(card => ({ setId: card.setId, cardId: card.cardId }))
      .sort(compareSourceKeys);
    const kind = resolveGroupKind(group.cards, textByKey, group.key, warnings);
    const englishName = resolveEnglishName(group.playName, orderedCards);
    if (!englishName) {
      throw new ProjectionIdentityError(
        'missing_english_name',
        '存在缺少可信英文名称的卡牌，请补充可信英文名称后再投影。',
      );
    }
    const slug = slugifyPokemonName(englishName);
    if (!slug) {
      throw new ProjectionIdentityError(
        'missing_english_name',
        '存在缺少可信英文名称的卡牌，请补充可信英文名称后再投影。',
      );
    }

    const usableRecords = orderedCards
      .map(card => {
        const textRow = textByKey.get(sourceRowKey(card.setId, card.cardId));
        const body = usableTextBody(textRow, kind);
        return body && textRow ? { card, textRow, body } : null;
      })
      .filter((entry): entry is { card: ProjectionSourceCard, textRow: ProjectionSourceTextRow, body: Record<string, unknown> } => entry !== null);
    const representativeBody = usableRecords[0]?.body ?? null;
    const hashInput = encodePokemonHashInput(buildPokemonHashInput(identityTextSource(representativeBody), null));
    const representative = representativeOf(group.cards, orderedCards);

    const existingCardIds = new Set<string>();
    for (const key of group.cards) {
      const mapping = existingMappingByKey.get(sourceRowKey(key.setId, key.cardId));
      if (mapping) existingCardIds.add(mapping.cardId);
    }
    if (existingCardIds.size > 1) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '同一分组的来源卡牌指向多个已有卡牌身份，需要人工确认。',
      );
    }
    const existingCardId = existingCardIds.size === 1 ? [...existingCardIds][0]! : null;
    if (existingCardId != null && !existingIdentityByCardId.has(existingCardId)) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '已有卡牌身份记录缺失，无法保留原卡牌标识。',
      );
    }

    return {
      group,
      orderedCards,
      sourceKeys,
      kind,
      englishName,
      slug,
      hashInput,
      representative,
      usableRecords,
      existingCardId,
    };
  });

  const existingGroupsByCardId = new Map<string, number>();
  for (const resolved of resolvedGroups) {
    if (!resolved.existingCardId) continue;
    existingGroupsByCardId.set(resolved.existingCardId, (existingGroupsByCardId.get(resolved.existingCardId) ?? 0) + 1);
  }
  if ([...existingGroupsByCardId.values()].some(count => count > 1)) {
    throw new ProjectionIdentityError(
      'existing_identity_conflict',
      '已有卡牌身份同时对应多个当前分组，无法自动拆分。',
    );
  }

  const existingIds = snapshot.identities.map(identity => identity.cardId);
  const newCandidates: NewCardCandidate[] = resolvedGroups
    .filter(resolved => resolved.existingCardId == null)
    .map(resolved => ({
      key:          resolved.group.key,
      slug:         resolved.slug,
      kind:         resolved.kind,
      hashInput:    resolved.hashInput,
      minSourceKey: resolved.sourceKeys[0]!,
    }));
  const allocated = allocateNewCardIds(newCandidates, existingIds);

  const cards: DesiredCard[] = [];
  const localizations: DesiredCardLocalization[] = [];
  const mappings: DesiredMapping[] = [];
  const newIdentities: NewIdentityAllocation[] = [];

  for (const resolved of resolvedGroups) {
    let cardId: string;
    if (resolved.existingCardId) {
      cardId = resolved.existingCardId;
    } else {
      const allocation = allocated.get(resolved.group.key);
      if (!allocation) {
        throw new Error('无法为卡牌分配标识。');
      }
      cardId = allocation.cardId;
      newIdentities.push({
        cardId,
        slug:                 resolved.slug,
        kind:                 resolved.kind,
        hashInput:            resolved.hashInput,
        representativeSetId:  resolved.representative.setId,
        representativeCardId: resolved.representative.cardId,
        sourceKeys:           resolved.sourceKeys,
      });
    }

    const representativeBody = resolved.usableRecords[0]?.body ?? null;
    cards.push(buildDesiredCard(cardId, resolved.kind, representativeBody));

    const localeRepresentative = new Map<MainLocale, { textRow: ProjectionSourceTextRow, card: ProjectionSourceCard }>();
    for (const entry of resolved.usableRecords) {
      const locale = mapLocale(entry.card.language);
      if (!locale) {
        warnings.add('unsupported_language', `${entry.card.setId}/${entry.card.cardId}`, '来源卡牌使用了暂不支持的语言。');
        continue;
      }
      if (!localeRepresentative.has(locale)) {
        localeRepresentative.set(locale, { textRow: entry.textRow, card: entry.card });
      }
    }
    for (const [locale, entry] of [...localeRepresentative.entries()].sort(([left], [right]) => compareCodePoints(left, right))) {
      localizations.push(buildDesiredLocalization(cardId, locale, entry.textRow, entry.card));
    }

    for (const key of resolved.sourceKeys) {
      mappings.push({
        sourceSetId:  key.setId,
        sourceCardId: key.cardId,
        cardId,
      });
    }
  }

  cards.sort((left, right) => compareCodePoints(left.cardId, right.cardId));
  localizations.sort((left, right) => (
    compareCodePoints(left.cardId, right.cardId) || compareCodePoints(left.locale, right.locale)
  ));
  mappings.sort((left, right) => (
    compareSourceKeys(
      { setId: left.sourceSetId, cardId: left.sourceCardId },
      { setId: right.sourceSetId, cardId: right.sourceCardId },
    )
  ));
  newIdentities.sort((left, right) => compareCodePoints(left.cardId, right.cardId));

  return {
    sourceCards: snapshot.cards.length,
    cards,
    localizations,
    mappings,
    newIdentities,
    identities:  {
      total:     cards.length,
      allocated: newIdentities.length,
      retained:  cards.length - newIdentities.length,
    },
    warnings: warnings.list(),
  };
}
