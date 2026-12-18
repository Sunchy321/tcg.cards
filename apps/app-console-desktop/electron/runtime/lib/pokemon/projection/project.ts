import type { Ability, Attack, Card, CardLocalization, CardKind, Modifier, MoveLocalization, RuleText } from '@tcg-cards/model/pokemon/schema/card';
import type { MainLocale } from '@tcg-cards/model/pokemon/schema/basic';
import type { Set as PokemonSetModel } from '@tcg-cards/model/pokemon/schema/set';
import type { Species as PokemonSpeciesModel } from '@tcg-cards/model/pokemon/schema/species';

import {
  allocateNewCardIds,
  buildPokemonHashInput,
  compareCodePoints,
  compareRepresentativeOrder,
  compareSourceKeys,
  encodePokemonHashInput,
  ProjectionIdentityError,
  releaseDateLowerBound,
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

/** One source set row loaded from pokemon_data. */
export interface ProjectionSourceSet {
  setId:       string;
  language:    string;
  name:        string;
  englishName: string;
  code:        string | null;
  data:        Record<string, unknown>;
}

/** One source species row loaded from pokemon_data. */
export interface ProjectionSourceSpecies {
  dex:        number;
  name:       string;
  generation: number;
  familyId:   string;
  data:       Record<string, unknown>;
}

/** One source evolution family row loaded from pokemon_data. */
export interface ProjectionSourceFamily {
  familyId: string;
  data:     Record<string, unknown>;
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
  basis?: string | null;
}

/** One source painting subgroup membership row loaded from pokemon_data. */
export interface ProjectionSourcePaintingMember {
  paintingId: string;
  groupIndex: number;
  setId:      string;
  cardId:     string;
}

/** One directed cross-catalog counterpart row loaded from pokemon_data. */
export interface ProjectionSourceCounterpart {
  setId:        string;
  cardId:       string;
  targetSetId:  string;
  targetCardId: string;
}

/** One retired source address declaration loaded from pokemon_data. */
export interface ProjectionSourceMoved {
  kind:            string;
  setId:           string | null;
  cardId:          string | null;
  addressId:       string;
  declaration:     string;
  targetKind:      string | null;
  targetSetId:     string | null;
  targetCardId:    string | null;
  targetAddressId: string | null;
  targets:         Array<Record<string, unknown>>;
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

/** One desired active set row produced by the projection. */
export interface DesiredSet {
  setId:       string;
  code:        string | null;
  type:        string;
  name:        string;
  printedSize: number | null;
  releaseDate: string | null;
  langs:       MainLocale[];
  boosters:    PokemonSetModel['boosters'];
}

/** One desired active set localization row produced by the projection. */
export interface DesiredSetLocalization {
  setId: string;
  lang:  MainLocale;
  name:  string;
}

/** One desired active species row produced by the projection. */
export type DesiredSpecies = Omit<PokemonSpeciesModel, 'forms'>;

/** One desired active species form row produced by the projection. */
export interface DesiredSpeciesForm {
  dex:        number;
  id:         string;
  name:       string;
  category:   string | null;
  generation: number;
}

/** One desired active species localization row produced by the projection. */
export interface DesiredSpeciesLocalization {
  dex:    number;
  locale: MainLocale;
  name:   string;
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
  sourceCards:          number;
  sourceSets:           number;
  sourceSpecies:        number;
  cards:                DesiredCard[];
  localizations:        DesiredCardLocalization[];
  sets:                 DesiredSet[];
  setLocalizations:     DesiredSetLocalization[];
  species:              DesiredSpecies[];
  speciesForms:         DesiredSpeciesForm[];
  speciesLocalizations: DesiredSpeciesLocalization[];
  mappings:             DesiredMapping[];
  newIdentities:        NewIdentityAllocation[];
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

/** Union-find over source card keys for transitive identity evidence. */
class DisjointSet {
  private readonly parents = new Map<string, string>();

  /** Registers one key with itself as its initial root. */
  add(key: string): void {
    if (!this.parents.has(key)) {
      this.parents.set(key, key);
    }
  }

  /** Returns whether a key is registered in the set. */
  has(key: string): boolean {
    return this.parents.has(key);
  }

  /** Finds the root key with path compression. */
  find(key: string): string {
    this.add(key);
    let root = key;
    while (this.parents.get(root)! !== root) {
      root = this.parents.get(root)!;
    }
    let current = key;
    while (current !== root) {
      const next = this.parents.get(current)!;
      this.parents.set(current, root);
      current = next;
    }
    return root;
  }

  /** Merges the components containing two keys. */
  union(left: string, right: string): void {
    const leftRoot = this.find(left);
    const rightRoot = this.find(right);
    if (leftRoot !== rightRoot) {
      this.parents.set(rightRoot, leftRoot);
    }
  }

  /** Lists every registered key, including absent aliases linked by move declarations. */
  keys(): string[] {
    return [...this.parents.keys()];
  }
}

/** Extracts a card pointer's source key from a raw piece or split target record. */
function cardPointerKey(value: unknown): string | null {
  const record = asRecord(value);
  if (!record || record.$kind !== 'card') return null;
  const setId = asString(record.set);
  const cardId = asString(record.id);
  if (!setId || !cardId) return null;
  return sourceRowKey(setId, cardId);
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

/** One species entry and its forms read from evolution family source data for fallback. */
interface FamilySpeciesFallback {
  unit:  Record<string, unknown>;
  forms: Map<string, Record<string, unknown>>;
}

/** Indexes evolution family species entries by National Pokédex number. */
function buildFamilySpeciesFallback(
  families: readonly ProjectionSourceFamily[],
): Map<number, FamilySpeciesFallback> {
  const fallback = new Map<number, FamilySpeciesFallback>();
  for (const family of families) {
    const data = asRecord(family.data);
    if (!data || !Array.isArray(data.species)) continue;
    for (const entry of data.species) {
      const unit = asRecord(entry);
      const dex = asInteger(unit?.dex);
      if (!unit || dex == null) continue;
      const forms = new Map<string, Record<string, unknown>>();
      if (Array.isArray(unit.forms)) {
        for (const formEntry of unit.forms) {
          const form = asRecord(formEntry);
          const id = asString(form?.id);
          if (form && id) forms.set(id, form);
        }
      }
      fallback.set(dex, { unit, forms });
    }
  }
  return fallback;
}

/** Builds the desired Set and its language names from one source set row. */
function desiredSetFromSource(
  row:      ProjectionSourceSet,
  warnings: WarningCollector,
): { set: DesiredSet, localizations: DesiredSetLocalization[] } {
  const data = asRecord(row.data) ?? {};
  const locale = mapLocale(row.language);
  if (!locale) {
    warnings.add('unsupported_language', row.setId, '来源系列使用了暂不支持的语言。');
  }
  const type = asString(data.type);
  if (!type) {
    warnings.add('missing_set_type', row.setId, '来源系列缺少系列类型。');
  }
  const localizations = locale ? [{ setId: row.setId, lang: locale, name: row.name }] : [];
  return {
    set: {
      setId:       row.setId,
      code:        row.code ?? asString(data.code) ?? null,
      type:        type ?? '',
      name:        nonEmpty(row.englishName) ?? nonEmpty(asString(data.englishName)) ?? row.name,
      printedSize: asInteger(data.printedTotal),
      releaseDate: releaseDateLowerBound(asString(asRecord(data.released)?.date)),
      langs:       locale ? [locale] : [],
      boosters:    null,
    },
    localizations,
  };
}

/** Builds the desired Species, forms and language names from source species and family rows. */
function desiredSpeciesFromSource(
  rows:     readonly ProjectionSourceSpecies[],
  families: readonly ProjectionSourceFamily[],
  warnings: WarningCollector,
): {
  species:              DesiredSpecies[];
  speciesForms:         DesiredSpeciesForm[];
  speciesLocalizations: DesiredSpeciesLocalization[];
} {
  const fallbackByDex = buildFamilySpeciesFallback(families);
  const species: DesiredSpecies[] = [];
  const speciesForms: DesiredSpeciesForm[] = [];
  const speciesLocalizations: DesiredSpeciesLocalization[] = [];

  for (const row of rows) {
    const data = asRecord(row.data) ?? {};
    const fallback = fallbackByDex.get(row.dex);
    const familyPointer = asRecord(data.family);
    const familyId = asString(familyPointer?.id) ?? row.familyId;
    if (!fallback && !families.some(family => family.familyId === row.familyId)) {
      warnings.add('missing_species_family', String(row.dex), '物种引用的进化家族资料缺失，已按物种资料投影。');
    }

    const name = nonEmpty(asString(data.name)) ?? row.name;
    const generation = asInteger(data.generation) ?? row.generation;
    const rawCategory = asString(data.category) ?? asString(fallback?.unit.category);
    if (!rawCategory) {
      warnings.add('missing_species_category', String(row.dex), '物种缺少分类资料。');
    }
    species.push({
      dex:      row.dex,
      name,
      generation,
      category: rawCategory ?? '',
      family:   familyId,
      types:    asStringArray(data.types),
    });

    const summaryForms: Array<{ id: string, record: Record<string, unknown> }> = [];
    if (Array.isArray(data.forms)) {
      for (const formEntry of data.forms) {
        const record = asRecord(formEntry);
        const id = asString(record?.id);
        if (!record || !id) {
          warnings.add('missing_species_form', String(row.dex), '物种形态缺少标识，已跳过。');
          continue;
        }
        summaryForms.push({ id, record });
      }
    }
    if (fallback) {
      for (const [id, record] of fallback.forms) {
        if (!summaryForms.some(form => form.id === id)) {
          summaryForms.push({ id, record });
        }
      }
    }

    const seenForms = new Set<string>();
    for (const { id, record } of summaryForms) {
      if (seenForms.has(id)) {
        warnings.add('duplicate_species_form', `${row.dex}/${id}`, '物种形态标识重复，已保留首个记录。');
        continue;
      }
      seenForms.add(id);
      const familyForm = fallback?.forms.get(id);
      const formName = nonEmpty(asString(record.name)) ?? nonEmpty(asString(familyForm?.name));
      if (!formName) {
        warnings.add('missing_species_form', `${row.dex}/${id}`, '物种形态缺少名称。');
      }
      const formCategory = asString(record.category) ?? asString(familyForm?.category);
      const formGeneration = asInteger(record.generation) ?? asInteger(familyForm?.generation) ?? generation;
      speciesForms.push({
        dex:        row.dex,
        id,
        name:       formName ?? name,
        category:   formCategory ?? null,
        generation: formGeneration,
      });
    }

    const names = asRecord(data.names);
    if (!names) continue;
    const byLocale = new Map<MainLocale, string>();
    for (const key of Object.keys(names).sort(compareCodePoints)) {
      const value = names[key];
      if (typeof value !== 'string' || key === 'ja-Hrkt') continue;
      const locale = mapLocale(key);
      if (!locale) {
        warnings.add('unsupported_language', `${row.dex}/${key}`, '物种名称使用了暂不支持的语言。');
        continue;
      }
      if (!byLocale.has(locale)) byLocale.set(locale, value);
    }
    for (const [locale, localizedName] of [...byLocale.entries()].sort(([left], [right]) => compareCodePoints(left, right))) {
      speciesLocalizations.push({ dex: row.dex, locale, name: localizedName });
    }
  }

  species.sort((left, right) => left.dex - right.dex);
  speciesForms.sort((left, right) => left.dex - right.dex || compareCodePoints(left.id, right.id));
  speciesLocalizations.sort((left, right) => left.dex - right.dex || compareCodePoints(left.locale, right.locale));
  return { species, speciesForms, speciesLocalizations };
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
  cards:           readonly ProjectionSourceCard[];
  texts:           readonly ProjectionSourceTextRow[];
  sets:            readonly ProjectionSourceSet[];
  species:         readonly ProjectionSourceSpecies[];
  families:        readonly ProjectionSourceFamily[];
  plays:           readonly ProjectionSourcePlay[];
  playMembers:     readonly ProjectionSourcePlayMember[];
  paintingMembers: readonly ProjectionSourcePaintingMember[];
  counterparts:    readonly ProjectionSourceCounterpart[];
  moved:           readonly ProjectionSourceMoved[];
  mappings:        readonly ProjectionExistingMapping[];
  identities:      readonly ProjectionExistingIdentity[];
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

  const components = new DisjointSet();
  for (const card of snapshot.cards) {
    components.add(sourceRowKey(card.setId, card.cardId));
  }

  const playIdByKey = new Map<string, string>();
  const playGroupKeys = new Map<string, string[]>();
  for (const member of snapshot.playMembers) {
    const key = sourceRowKey(member.setId, member.cardId);
    if (!playById.has(member.playId)) {
      warnings.add('missing_play', `${member.playId}/${member.setId}/${member.cardId}`, '重印成员引用的重印分组不存在。');
      continue;
    }
    if (!cardByKey.has(key)) {
      warnings.add('missing_source_card', `${member.setId}/${member.cardId}`, '重印成员引用的来源卡牌不存在。');
      continue;
    }
    const owner = playIdByKey.get(key);
    if (owner && owner !== member.playId) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '来源卡牌同时属于多个重印分组，无法投影。',
      );
    }
    playIdByKey.set(key, member.playId);
    const list = playGroupKeys.get(member.playId) ?? [];
    list.push(key);
    playGroupKeys.set(member.playId, list);
    if (member.basis === 'unread') {
      warnings.add(
        'unread_play_member',
        `${member.playId}/${member.setId}/${member.cardId}`,
        '重印分组成员标记为待核查，已按该分组参与归并。',
      );
    }
  }
  for (const keys of playGroupKeys.values()) {
    for (let index = 1; index < keys.length; index++) {
      components.union(keys[0]!, keys[index]!);
    }
  }

  const paintingGroupKeys = new Map<string, string[]>();
  for (const member of snapshot.paintingMembers) {
    const key = sourceRowKey(member.setId, member.cardId);
    if (!cardByKey.has(key)) {
      warnings.add(
        'missing_painting_member',
        `${member.paintingId}/${member.setId}/${member.cardId}`,
        '插画同卡子组引用的来源卡牌不存在。',
      );
      continue;
    }
    const groupKey = `${member.paintingId}\u0000${member.groupIndex}`;
    const list = paintingGroupKeys.get(groupKey) ?? [];
    list.push(key);
    paintingGroupKeys.set(groupKey, list);
  }
  for (const keys of paintingGroupKeys.values()) {
    for (let index = 1; index < keys.length; index++) {
      components.union(keys[0]!, keys[index]!);
    }
  }

  for (const counterpart of snapshot.counterparts) {
    const sourceKey = sourceRowKey(counterpart.setId, counterpart.cardId);
    const targetKey = sourceRowKey(counterpart.targetSetId, counterpart.targetCardId);
    if (!cardByKey.has(sourceKey) || !cardByKey.has(targetKey)) {
      warnings.add(
        'missing_counterpart_target',
        `${counterpart.setId}/${counterpart.cardId} -> ${counterpart.targetSetId}/${counterpart.targetCardId}`,
        '跨语言对应引用的来源卡牌不存在。',
      );
      continue;
    }
    components.union(sourceKey, targetKey);
  }

  for (const card of snapshot.cards) {
    const pieces = asRecord(card.data.pieces);
    if (!pieces || !Array.isArray(pieces.cards)) continue;
    const key = sourceRowKey(card.setId, card.cardId);
    const pieceKeys = [key];
    for (const entry of pieces.cards) {
      const pieceKey = cardPointerKey(entry);
      if (!pieceKey) continue;
      if (!cardByKey.has(pieceKey)) {
        warnings.add(
          'missing_piece_card',
          `${card.setId}/${card.cardId}`,
          '分体卡引用的来源卡牌不存在。',
        );
        continue;
      }
      pieceKeys.push(pieceKey);
    }
    for (let index = 1; index < pieceKeys.length; index++) {
      components.union(pieceKeys[0]!, pieceKeys[index]!);
    }
  }

  const splitFromKeys: string[] = [];
  for (const entry of snapshot.moved) {
    if (entry.kind !== 'card' || !entry.setId) continue;
    const fromKey = sourceRowKey(entry.setId, entry.addressId);
    components.add(fromKey);
    if (entry.declaration === 'split') {
      splitFromKeys.push(fromKey);
      continue;
    }
    if (entry.declaration !== 'moved' && entry.declaration !== 'merged') continue;
    if (entry.targetKind !== 'card') {
      warnings.add(
        'missing_moved_target',
        `${entry.setId}/${entry.addressId}`,
        '地址变更声明的目标不是卡牌地址。',
      );
      continue;
    }
    const targetSetId = entry.targetSetId;
    const targetCardId = entry.targetAddressId ?? entry.targetCardId;
    if (!targetSetId || !targetCardId) {
      warnings.add(
        'missing_moved_target',
        `${entry.setId}/${entry.addressId}`,
        '地址变更声明缺少目标来源卡牌。',
      );
      continue;
    }
    const targetKey = sourceRowKey(targetSetId, targetCardId);
    components.add(targetKey);
    components.union(fromKey, targetKey);
    if (!cardByKey.has(targetKey)) {
      warnings.add(
        'missing_moved_target',
        `${entry.setId}/${entry.addressId} -> ${targetSetId}/${targetCardId}`,
        '地址变更声明的目标来源卡牌不存在。',
      );
    }
  }

  const mappingCardIdsByRoot = new Map<string, Set<string>>();
  for (const mapping of snapshot.mappings) {
    const key = sourceRowKey(mapping.sourceSetId, mapping.sourceCardId);
    if (!components.has(key)) continue;
    const root = components.find(key);
    const ids = mappingCardIdsByRoot.get(root) ?? new Set<string>();
    ids.add(mapping.cardId);
    mappingCardIdsByRoot.set(root, ids);
  }

  for (const fromKey of splitFromKeys) {
    const existingIds = mappingCardIdsByRoot.get(components.find(fromKey));
    if (existingIds && existingIds.size > 0) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '卡牌拆分涉及已有卡牌身份，需要人工确认。',
      );
    }
  }

  const sourceKeysByRoot = new Map<string, string[]>();
  for (const card of snapshot.cards) {
    const key = sourceRowKey(card.setId, card.cardId);
    const root = components.find(key);
    const list = sourceKeysByRoot.get(root) ?? [];
    list.push(key);
    sourceKeysByRoot.set(root, list);
  }

  const existingIdentityByCardId = new Map(snapshot.identities.map(identity => [identity.cardId, identity]));

  const groups = [...sourceKeysByRoot.entries()].map(([root, keys]) => {
    const cards = keys.map(key => cardByKey.get(key)!);
    const sortedSourceKeys = cards
      .map(card => ({ setId: card.setId, cardId: card.cardId }))
      .sort(compareSourceKeys);
    const playIds = new Set<string>();
    for (const key of keys) {
      const playId = playIdByKey.get(key);
      if (playId) playIds.add(playId);
    }
    if (playIds.size > 1) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '同一卡牌分组关联多个重印分组，需要人工确认。',
      );
    }
    const playId = playIds.size === 1 ? [...playIds][0] : undefined;
    return {
      key:      playId ? `play:${playId}` : `${sortedSourceKeys[0]!.setId}/${sortedSourceKeys[0]!.cardId}`,
      root,
      playName: playId ? playById.get(playId)?.name : undefined,
      cards,
    };
  });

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

    const existingCardIds = mappingCardIdsByRoot.get(group.root) ?? new Set<string>();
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

  const sets: DesiredSet[] = [];
  const setLocalizations: DesiredSetLocalization[] = [];
  for (const row of snapshot.sets) {
    const desired = desiredSetFromSource(row, warnings);
    sets.push(desired.set);
    setLocalizations.push(...desired.localizations);
  }
  sets.sort((left, right) => compareCodePoints(left.setId, right.setId));
  setLocalizations.sort((left, right) => (
    compareCodePoints(left.setId, right.setId) || compareCodePoints(left.lang, right.lang)
  ));

  const {
    species,
    speciesForms,
    speciesLocalizations,
  } = desiredSpeciesFromSource(snapshot.species, snapshot.families, warnings);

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
    sourceCards:   snapshot.cards.length,
    sourceSets:    snapshot.sets.length,
    sourceSpecies: snapshot.species.length,
    cards,
    localizations,
    sets,
    setLocalizations,
    species,
    speciesForms,
    speciesLocalizations,
    mappings,
    newIdentities,
    identities:    {
      total:     cards.length,
      allocated: newIdentities.length,
      retained:  cards.length - newIdentities.length,
    },
    warnings: warnings.list(),
  };
}
