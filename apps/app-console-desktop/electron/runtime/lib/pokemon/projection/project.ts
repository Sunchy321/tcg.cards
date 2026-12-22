import { createHash } from 'node:crypto';

import type { PokemonContentCorrectionField } from '@tcg-cards/model/pokemon/content-correction';
import type { Ability, Attack, Card, CardLocalization, CardKind, Modifier, MoveLocalization, RuleText } from '@tcg-cards/model/pokemon/schema/card';
import type { MainLocale } from '@tcg-cards/model/pokemon/schema/basic';
import type { PieceFormat, Print, PrintedText, PrintReference, PrintSpecies } from '@tcg-cards/model/pokemon/schema/print';
import type { Set as PokemonSetModel } from '@tcg-cards/model/pokemon/schema/set';
import type { Species as PokemonSpeciesModel } from '@tcg-cards/model/pokemon/schema/species';

import { normalizeCardName, normalizeCardWording } from '@tcg-cards/shared/pokemon/card-symbol';

import { canonicalJson } from '../cardcorpus/canonical';
import {
  allocateNewCardIds,
  buildPokemonHashInput,
  compareCodePoints,
  compareRepresentativeOrder,
  compareSourceKeys,
  encodePokemonHashInput,
  normalizeMoveName,
  normalizeWeaknessValue,
  ProjectionIdentityError,
  releaseDateLowerBound,
  simulateCardIdAllocation,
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

/** One persisted manual content correction loaded from pokemon_data. */
export interface ProjectionSourceCorrection {
  id:           string;
  sourceSetId:  string;
  sourceCardId: string;
  field:        PokemonContentCorrectionField;
  value:        unknown;
  enabled:      boolean;
}

/** One persisted manual identity decision loaded from pokemon_data. */
export interface ProjectionSourceDecision {
  id:         string;
  kind:       'manual_label' | 'trusted_english_name' | 'assignment' | 'force_merge' | 'forbid_merge';
  sourceKeys: ProjectionSourceKey[];
  value:      string | null;
  targetKey:  ProjectionSourceKey | null;
  enabled:    boolean;
  note:       string | null;
}

/** One editable card ambit decision loaded from pokemon_data. */
export interface ProjectionSourceAmbitDecision {
  id:         string;
  cardId:     string | null;
  sourceKeys: ProjectionSourceKey[] | null;
  value:      string;
  enabled:    boolean;
  note:       string | null;
}

/** One desired active card row produced by the projection. */
export interface DesiredCard extends Omit<Card, 'ambit'> {
  ambit: 'primary' | 'full';
}

/** One desired active card localization row produced by the projection. */
export interface DesiredCardLocalization extends Omit<CardLocalization, 'locale'> {
  locale: MainLocale;
}

/** One desired active print row produced by the projection. */
export interface DesiredPrint extends Omit<Print, 'lang' | 'imageResources'> {
  lang: MainLocale;
}

/** One projected source variant's front-picture facts materialized for card-image tracking. */
export interface DesiredCardImageSourceVariant {
  sourceSetId:      string;
  sourceCardId:     string;
  variantId:        string;
  language:         string;
  finish:           string;
  isDefaultVariant: boolean;
  splitKey:         string;
  pictureStatus:    'own' | 'borrowed' | 'missing';
  sourcePictureId:  string | null;
}

/** One projected print slot mapped back to the source variant that supplies its image. */
export interface DesiredCardImagePrintTarget {
  printCardId:     string;
  printSet:        string;
  printNumber:     string;
  printLang:       MainLocale;
  slotKind:        'default' | 'finish';
  finish:          string | null;
  sourceSetId:     string;
  sourceCardId:    string;
  sourceVariantId: string;
}

/** One persisted cross-language rule conflict awaiting review. */
export interface DesiredRuleConflict {
  cardId:            string;
  field:             string;
  chosenValue:       unknown;
  chosenSource:      ProjectionSourceKey & { language: string };
  conflictingValues: Array<{
    source: ProjectionSourceKey & { language: string };
    value:  unknown;
  }>;
}

/** Conflict samples grouped by standard-rule field for the task report. */
export interface ProjectionConflictGroup {
  field:   string;
  total:   number;
  samples: Array<{ cardId: string, message: string }>;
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

/** Current identity facts for one computed Card, used for baseline drift comparison. */
export interface ProjectedCardIdentity {
  cardId:          string;
  slug:            string;
  kind:            CardKind;
  hashInput:       string;
  representative:  ProjectionSourceKey;
  sourceKeys:      ProjectionSourceKey[];
  minSourceKey:    ProjectionSourceKey;
  allocationRetry: number;
  simulatedCardId: string;
}

/** Complete in-memory projection computation before database diffing or writing. */
export interface ProjectionComputation {
  sourceCards:              number;
  sourceSets:               number;
  sourceSpecies:            number;
  cards:                    DesiredCard[];
  localizations:            DesiredCardLocalization[];
  prints:                   DesiredPrint[];
  cardImageSourceVariants:  DesiredCardImageSourceVariant[];
  cardImagePrintTargets:    DesiredCardImagePrintTarget[];
  sets:                     DesiredSet[];
  setLocalizations:         DesiredSetLocalization[];
  species:                  DesiredSpecies[];
  speciesForms:             DesiredSpeciesForm[];
  speciesLocalizations:     DesiredSpeciesLocalization[];
  mappings:                 DesiredMapping[];
  newIdentities:            NewIdentityAllocation[];
  ruleConflicts:            DesiredRuleConflict[];
  conflictGroups:           ProjectionConflictGroup[];
  cardIdentities:           ProjectedCardIdentity[];
  manualDecisionSourceKeys: ProjectionSourceKey[];
  movedSourceKeys:          Array<{ from: ProjectionSourceKey, to: ProjectionSourceKey }>;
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

/** Bounded collector for cross-language standard-rule conflicts and their report samples. */
class ConflictCollector {
  private readonly entries: DesiredRuleConflict[] = [];
  private readonly groups = new Map<string, { total: number, samples: Array<{ cardId: string, message: string }> }>();

  add(conflict: DesiredRuleConflict, message: string): void {
    this.entries.push(conflict);
    let group = this.groups.get(conflict.field);
    if (!group) {
      group = { total: 0, samples: [] };
      this.groups.set(conflict.field, group);
    }
    group.total++;
    if (group.samples.length < warningSampleLimit) {
      group.samples.push({ cardId: conflict.cardId, message });
    }
  }

  list(): DesiredRuleConflict[] {
    return [...this.entries].sort((left, right) => (
      compareCodePoints(left.cardId, right.cardId) || compareCodePoints(left.field, right.field)
    ));
  }

  groupsList(): ProjectionConflictGroup[] {
    const order = new Map(standardFieldOrder.map((field, index) => [field, index]));
    return [...this.groups.entries()]
      .sort(([left], [right]) => (
        (order.get(left as StandardField) ?? Number.MAX_SAFE_INTEGER)
        - (order.get(right as StandardField) ?? Number.MAX_SAFE_INTEGER)
        || compareCodePoints(left, right)
      ))
      .map(([field, group]) => ({ field, total: group.total, samples: group.samples }));
  }
}

/** Maps a source CardCorpus language code to a maintainer-facing language name. */
function languageLabel(language: string): string {
  switch (language) {
  case 'ja': return '日文';
  case 'en': return '英文';
  case 'zh-Hans': return '简体中文';
  case 'zh-Hant': return '繁体中文';
  case 'ko': return '韩文';
  case 'th': return '泰文';
  case 'id': return '印尼文';
  case 'fr': return '法文';
  case 'de': return '德文';
  case 'it': return '意大利文';
  case 'es': return '西班牙文';
  case 'es-419': return '拉丁美洲西班牙文';
  case 'pt': return '葡萄牙文';
  case 'nl': return '荷兰文';
  case 'ru': return '俄文';
  case 'pl': return '波兰文';
  default: return language;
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
  if (value === 'pokemon' || value === 'trainer' || value === 'energy' || value === 'card') return value;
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
  if (counts.size === 0) return 'card';
  if (counts.size > 1) {
    warnings.add('mixed_card_kind', groupId, '同一分组内存在多种卡牌类型，已按多数类型投影。');
  }
  const priority: CardKind[] = ['pokemon', 'trainer', 'energy', 'card'];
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

/** Fills unprinted weakness multipliers with the default x2 for standard rules. */
function normalizeStandardWeakness(modifiers: Modifier[]): Modifier[] {
  return modifiers.map(modifier => ({
    ...modifier,
    value: normalizeWeaknessValue(modifier.value),
  }));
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

/** Normalize wording after identity allocation, sharing it across standard and printed text. */
function projectWording(
  body: Record<string, unknown> | null,
  card: ProjectionSourceCard,
  warnings: WarningCollector,
): Record<string, unknown> | null {
  if (!body) {
    return null;
  }

  const unknown = new Set<string>();
  const normalize = (value: unknown) => typeof value === 'string'
    ? normalizeCardWording(value, token => unknown.add(token))
    : value;
  const result = { ...body };
  for (const field of ['abilities', 'attacks', 'rules']) {
    const entries = body[field];
    if (!Array.isArray(entries)) {
      continue;
    }
    result[field] = entries.map(entry => {
      const item = asRecord(entry);
      if (!item) {
        return entry;
      }
      // Move labels are structural codes. Rule labels are localized prose.
      const title = field === 'rules' ? 'label' : 'name';
      return { ...item, [title]: normalize(item[title]), text: normalize(item.text) };
    });
  }
  if (Array.isArray(body.effect)) {
    result.effect = body.effect.map(normalize);
  }
  result.flavor = normalize(body.flavor);

  for (const token of unknown) {
    warnings.add('unknown_text_symbol', `${card.setId}/${card.cardId}`, `无法识别卡文符号 ${token}，已保留原文。`);
  }
  return result;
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

/** Raw standard-rule fields extracted from one source text body. */
interface StandardRuleFields {
  subtype:    string | null;
  markers:    string[];
  stage:      string | null;
  level:      number | null;
  hp:         number | null;
  types:      string[];
  abilities:  Ability[];
  attacks:    Attack[];
  weakness:   Modifier[];
  resistance: Modifier[];
  retreat:    number | null;
}

/** Ordered standard-rule fields that participate in Q18 cross-language merging. */
const standardFieldOrder = [
  'subtype',
  'markers',
  'stage',
  'level',
  'hp',
  'types',
  'abilities',
  'attacks',
  'weakness',
  'resistance',
  'retreat',
] as const;

type StandardField = typeof standardFieldOrder[number];

/** Describes extraction, presence, normalization and assignment for one standard-rule field. */
interface StandardFieldSpec {
  field:     StandardField;
  empty:     () => unknown;
  extract:   (fields: StandardRuleFields) => unknown;
  present:   (value: unknown) => boolean;
  normalize: (value: unknown) => unknown;
  assign:    (target: StandardRuleFields, value: unknown) => void;
}

/** Normalizes one rule value for comparison while retaining the original chosen value. */
function normalizeRuleString(value: string | null | undefined): string | null {
  if (value == null) return null;
  return value
    .normalize('NFKC')
    .trim()
    .replaceAll('×', 'x')
    .replaceAll('−', '-')
    .replace(/(?<=\d)\.0+$/, '');
}

/** Sorts normalized modifier pairs for order-insensitive weakness and resistance comparison. */
function normalizeModifierPairs(value: unknown): Array<[string, string | null]> {
  return (value as Modifier[]).map((modifier): [string, string | null] => [
    normalizeRuleString(modifier.type) ?? '',
    normalizeRuleString(modifier.value),
  ]).sort((left, right) => (
    compareCodePoints(left[0], right[0]) || compareCodePoints(left[1] ?? '', right[1] ?? '')
  ));
}

/** Builds field specs for every standard-rule field in deterministic order. */
function standardFieldSpecs(): StandardFieldSpec[] {
  return [
    {
      field:     'subtype',
      empty:     () => null,
      extract:   fields => fields.subtype,
      present:   value => value != null,
      normalize: value => normalizeRuleString(value as string | null),
      assign:    (target, value) => { target.subtype = value as string | null; },
    },
    {
      field:     'markers',
      empty:     () => [],
      extract:   fields => fields.markers,
      present:   value => (value as string[]).length > 0,
      normalize: value => (value as string[]).map(item => normalizeRuleString(item) ?? '').sort(compareCodePoints),
      assign:    (target, value) => { target.markers = value as string[]; },
    },
    {
      field:     'stage',
      empty:     () => null,
      extract:   fields => fields.stage,
      present:   value => value != null,
      normalize: value => normalizeRuleString(value as string | null),
      assign:    (target, value) => { target.stage = value as string | null; },
    },
    {
      field:     'level',
      empty:     () => null,
      extract:   fields => fields.level,
      present:   value => value != null,
      normalize: value => value,
      assign:    (target, value) => { target.level = value as number | null; },
    },
    {
      field:     'hp',
      empty:     () => null,
      extract:   fields => fields.hp,
      present:   value => value != null,
      normalize: value => value,
      assign:    (target, value) => { target.hp = value as number | null; },
    },
    {
      field:     'types',
      empty:     () => [],
      extract:   fields => fields.types,
      present:   value => (value as string[]).length > 0,
      normalize: value => (value as string[]).map(item => normalizeRuleString(item) ?? '').sort(compareCodePoints),
      assign:    (target, value) => { target.types = value as string[]; },
    },
    {
      field:     'abilities',
      empty:     () => [],
      extract:   fields => fields.abilities,
      present:   value => (value as Ability[]).length > 0,
      normalize: value => (value as Ability[]).length,
      assign:    (target, value) => { target.abilities = value as Ability[]; },
    },
    {
      field:     'attacks',
      empty:     () => [],
      extract:   fields => fields.attacks,
      present:   value => (value as Attack[]).length > 0,
      normalize: value => (value as Attack[]).map(attack => [
        attack.cost.map(cost => normalizeRuleString(cost) ?? '').sort(compareCodePoints),
        normalizeRuleString(attack.damage),
      ]),
      assign: (target, value) => { target.attacks = value as Attack[]; },
    },
    {
      field:     'weakness',
      empty:     () => [],
      extract:   fields => fields.weakness,
      present:   value => (value as Modifier[]).length > 0,
      normalize: normalizeModifierPairs,
      assign:    (target, value) => { target.weakness = value as Modifier[]; },
    },
    {
      field:     'resistance',
      empty:     () => [],
      extract:   fields => fields.resistance,
      present:   value => (value as Modifier[]).length > 0,
      normalize: normalizeModifierPairs,
      assign:    (target, value) => { target.resistance = value as Modifier[]; },
    },
    {
      field:     'retreat',
      empty:     () => null,
      extract:   fields => fields.retreat,
      present:   value => value != null,
      normalize: value => value,
      assign:    (target, value) => { target.retreat = value as number | null; },
    },
  ];
}

/** Extracts standard-rule fields with missing values encoded as agreed empty semantics. */
function extractStandardRules(body: Record<string, unknown>, kind: CardKind): StandardRuleFields {
  return {
    subtype:    asString(body.subtype),
    markers:    Array.isArray(body.markers) ? asStringArray(body.markers) : [],
    stage:      asString(body.stage),
    level:      asInteger(body.level),
    hp:         asInteger(body.hp),
    types:      Array.isArray(body.types) ? asStringArray(body.types) : [],
    abilities:  projectAbilities(body),
    attacks:    projectAttacks(body),
    weakness:   normalizeStandardWeakness(projectModifiers(body.weakness)),
    resistance: projectModifiers(body.resistance),
    // Source text sometimes carries placeholder zeroes on trainer and energy cards.
    retreat:    kind === 'pokemon' ? asInteger(body.retreat) : null,
  };
}

/** Uses Japanese first, then English, then other languages, each in representative order. */
function mergeLanguagePriority(language: string): number {
  if (language === 'ja') return 0;
  if (language === 'en') return 1;
  return 2;
}

/** One usable source text body participating in standard-rule merging. */
interface StandardMergeRecord {
  card:        ProjectionSourceCard;
  body:        Record<string, unknown>;
  source:      ProjectionSourceKey;
  releaseDate: string | null;
  language:    string;
}

/** Compares merge records by language priority and existing representative order. */
function compareStandardMergeOrder(left: StandardMergeRecord, right: StandardMergeRecord): number {
  return mergeLanguagePriority(left.language) - mergeLanguagePriority(right.language)
    || compareRepresentativeOrder(left, right);
}

/** Merges standard rules across languages with Japanese priority and records conflicts. */
function mergeStandardRules(
  records:   readonly StandardMergeRecord[],
  cardId:    string,
  conflicts: ConflictCollector,
  kind:      CardKind,
): StandardRuleFields {
  const ordered = [...records].sort(compareStandardMergeOrder);
  interface ExtractedRecord {
    record: StandardMergeRecord;
    fields: StandardRuleFields;
  }
  const extracted: ExtractedRecord[] = ordered.map(record => ({
    record,
    fields: extractStandardRules(record.body, kind),
  }));
  const result: StandardRuleFields = {
    subtype:    null,
    markers:    [],
    stage:      null,
    level:      null,
    hp:         null,
    types:      [],
    abilities:  [],
    attacks:    [],
    weakness:   [],
    resistance: [],
    retreat:    null,
  };

  for (const spec of standardFieldSpecs()) {
    let chosen: { entry: ExtractedRecord, value: unknown } | null = null;
    const differing: Array<{ entry: ExtractedRecord, value: unknown }> = [];
    for (const entry of extracted) {
      const value = spec.extract(entry.fields);
      if (!spec.present(value)) continue;
      if (!chosen) {
        chosen = { entry, value };
        continue;
      }
      if (canonicalJson(spec.normalize(value)) !== canonicalJson(spec.normalize(chosen.value))) {
        differing.push({ entry, value });
      }
    }
    if (!chosen) {
      spec.assign(result, spec.empty());
      continue;
    }
    spec.assign(result, chosen.value);
    if (differing.length === 0) continue;

    const chosenSource = {
      setId:    chosen.entry.record.card.setId,
      cardId:   chosen.entry.record.card.cardId,
      language: chosen.entry.record.card.language,
    };
    conflicts.add({
      cardId,
      field:             spec.field,
      chosenValue:       chosen.value,
      chosenSource,
      conflictingValues: differing.map(({ entry, value }) => ({
        source: {
          setId:    entry.record.card.setId,
          cardId:   entry.record.card.cardId,
          language: entry.record.card.language,
        },
        value,
      })),
    }, `已采用${languageLabel(chosenSource.language)}卡文，与其他来源卡文不一致。`);
  }

  return result;
}

/** Builds one desired Card row from merged standard-rule fields and its resolved ambit. */
function buildDesiredCard(
  cardId: string,
  kind:   CardKind,
  rules:  StandardRuleFields,
  ambit:  DesiredCard['ambit'] = 'primary',
): DesiredCard {
  return {
    cardId,
    ambit,
    kind,
    subtype:    rules.subtype,
    markers:    rules.markers,
    stage:      rules.stage,
    level:      rules.level,
    hp:         rules.hp,
    types:      rules.types,
    abilities:  rules.abilities,
    attacks:    rules.attacks,
    weakness:   rules.weakness,
    resistance: rules.resistance,
    retreat:    rules.retreat,
  };
}

/** Normalize the selected source names without borrowing symbols from another printing. */
function projectNames(
  body: Record<string, unknown> | null,
  textRow: ProjectionSourceTextRow | undefined,
  fallback: string,
) {
  const name = asString(body?.name) ?? asString(textRow?.data.name) ?? fallback;
  const evolvesFrom = asString(body?.evolvesFrom);
  return {
    name:        normalizeCardName(name),
    evolvesFrom: evolvesFrom == null ? null : normalizeCardName(evolvesFrom),
  };
}

/** Builds one desired CardLocalization row, allowing absent source text to project empty fields. */
function buildDesiredLocalization(
  cardId: string,
  locale: MainLocale,
  textRow: ProjectionSourceTextRow | undefined,
  sourceCard: ProjectionSourceCard | undefined,
  body: Record<string, unknown> | null,
): DesiredCardLocalization {
  return {
    cardId,
    locale,
    ...projectNames(body, textRow, sourceCard?.name ?? ''),
    rubyName:  null,
    abilities: projectMoves(body?.abilities),
    attacks:   projectMoves(body?.attacks),
    effect:    Array.isArray(body?.effect) ? asStringArray(body.effect) : [],
    rules:     projectRules(body?.rules),
  };
}

/** Builds one desired PrintedText object, keeping missing source text as agreed empty fields. */
function buildDesiredPrintedText(
  kind:    CardKind,
  card:    ProjectionSourceCard,
  textRow: ProjectionSourceTextRow | undefined,
  body:    Record<string, unknown> | null,
): PrintedText {
  const printedKind = asCardKind(body?.kind) ?? kind;
  const abilities = Array.isArray(body?.abilities)
    ? body.abilities.map(entry => {
      const item = asRecord(entry) ?? {};
      return {
        label: asString(item.label),
        name:  asString(item.name) ?? '',
        text:  asString(item.text),
      };
    })
    : [];
  const attacks = Array.isArray(body?.attacks)
    ? body.attacks.map(entry => {
      const item = asRecord(entry) ?? {};
      return {
        label:  asString(item.label),
        cost:   Array.isArray(item.cost) ? asStringArray(item.cost) : [],
        damage: asString(item.damage),
        name:   asString(item.name) ?? '',
        text:   asString(item.text),
      };
    })
    : [];
  return {
    kind:       printedKind,
    subtype:    asString(body?.subtype),
    markers:    Array.isArray(body?.markers) ? asStringArray(body.markers) : [],
    stage:      asString(body?.stage),
    level:      asInteger(body?.level),
    hp:         asInteger(body?.hp),
    types:      Array.isArray(body?.types) ? asStringArray(body.types) : [],
    abilities,
    attacks,
    weakness:   projectModifiers(body?.weakness),
    resistance: projectModifiers(body?.resistance),
    retreat:    printedKind === 'pokemon' ? asInteger(body?.retreat) : null,
    ...projectNames(body, textRow, card.name),
    rubyName:   null,
    effect:     Array.isArray(body?.effect) ? asStringArray(body.effect) : [],
    rules:      projectRules(body?.rules),
    flavor:     asString(body?.flavor),
  };
}

/** Variant axes other than finish that split one source card into separate prints. */
const printSplitAxes = [
  'stamp',
  'edition',
  'editionMark',
  'material',
  'errorState',
  'serialCode',
  'printRun',
  'eReaderStrip',
] as const;

/** A source variant object with a validated identifier. */
type SourceVariant = Record<string, unknown> & { id: string };

/** Extracts the validated variant list for one source card, with a synthetic fallback. */
function sourceCardVariants(card: ProjectionSourceCard): SourceVariant[] {
  const data = asRecord(card.data) ?? {};
  const variants: SourceVariant[] = [];
  if (Array.isArray(data.variants)) {
    for (const entry of data.variants) {
      const item = asRecord(entry);
      const id = asString(item?.id);
      if (!item || !id) continue;
      variants.push({ ...item, id });
    }
  }
  if (variants.length > 0) return variants;
  return [{
    id:   nonEmpty(asString(data.defaultVariant)) ?? 'standard',
    name: 'Standard',
    role: 'standard',
  }];
}

/** Builds the deterministic split key for one source variant using every non-finish axis. */
function variantSplitKey(variant: SourceVariant): string {
  return JSON.stringify(printSplitAxes.map(axis => asString(variant[axis])));
}

/** Resolves the source finish code, retaining unknown explicitly instead of assuming non-holo. */
function variantFinish(variant: SourceVariant): string {
  return nonEmpty(asString(variant.finish)) ?? 'unknown';
}

/** Returns a variant's own front picture, ignoring borrowed pictures that point elsewhere. */
function variantOwnImage(cardData: Record<string, unknown>, card: ProjectionSourceCard, variant: SourceVariant): string | null {
  const picture = asRecord(variant.picture);
  const front = asRecord(picture?.front);
  if (front) {
    if (asRecord(front.of)) return null;
    const image = asString(front.image);
    if (image) return image;
  }

  const cardFront = asRecord(asRecord(cardData.picture)?.front);
  const pointer = asRecord(cardFront?.of);
  if (!cardFront || !pointer || pointer.$kind !== 'variant') return null;
  const dataSet = asString(cardData.set) ?? card.setId;
  const dataCard = asString(cardData.id) ?? card.cardId;
  if (
    asString(pointer.set) !== dataSet
    || asString(pointer.card) !== dataCard
    || asString(pointer.id) !== variant.id
  ) {
    return null;
  }
  return asString(cardFront.image);
}

/** Maps source species pointers into print species references with their forms. */
function projectPrintSpecies(value: unknown): PrintSpecies[] {
  if (!Array.isArray(value)) return [];
  const result: PrintSpecies[] = [];
  for (const entry of value) {
    const pointer = asRecord(entry);
    const id = asInteger(pointer?.id);
    if (!pointer || id == null || id <= 0) continue;
    const forms = Array.isArray(pointer.forms)
      ? pointer.forms
        .map(form => asString(asRecord(form)?.id))
        .filter((formId): formId is string => formId != null && formId.length > 0)
      : [];
    result.push({ id, forms });
  }
  return result;
}

/** Source piece relationship and this card's position, taken verbatim from the card record. */
interface SourcePiece {
  format:   PieceFormat;
  position: number;
  pointers: ProjectionSourceKey[];
}

/** Parses one source card's explicit piece relationship, rejecting malformed self references. */
function parseSourcePiece(card: ProjectionSourceCard): SourcePiece | null {
  const pieces = asRecord(asRecord(card.data)?.pieces);
  if (!pieces) return null;
  const format = pieces.format === 'legend' || pieces.format === 'v_union'
    ? pieces.format
    : null;
  const position = asInteger(pieces.position);
  if (!format || position == null || position < 1 || !Array.isArray(pieces.cards)) return null;
  const pointers: ProjectionSourceKey[] = [];
  for (const entry of pieces.cards) {
    const pointer = asRecord(entry);
    if (!pointer || pointer.$kind !== 'card') continue;
    const setId = nonEmpty(asString(pointer.set));
    const cardId = nonEmpty(asString(pointer.id));
    if (!setId || !cardId) continue;
    pointers.push({ setId, cardId });
  }
  if (!pointers.some(pointer => pointer.setId === card.setId && pointer.cardId === card.cardId)) {
    return null;
  }
  return { format, position, pointers };
}

/** Axes that keep corresponding piece runs together while ignoring per-piece stamps and finishes. */
const pieceRunAxes = [
  'edition',
  'editionMark',
  'printRun',
  'material',
] as const;

/** Builds the run key shared by every piece in one physical printing of an assembled card. */
function pieceRunKey(variant: SourceVariant): string {
  return JSON.stringify(pieceRunAxes.map(axis => nonEmpty(asString(variant[axis]))));
}

/** Builds a stable group identifier from the explicit source relationship and its print run. */
function pieceGroupIdFor(
  format: PieceFormat,
  pointers: readonly ProjectionSourceKey[],
  runKey: string,
): string {
  const unique = new Map<string, ProjectionSourceKey>();
  for (const pointer of pointers) {
    unique.set(sourceRowKey(pointer.setId, pointer.cardId), pointer);
  }
  const canonical = JSON.stringify({
    format,
    cards: [...unique.values()]
      .sort(compareSourceKeys)
      .map(pointer => [pointer.setId, pointer.cardId]),
    run: runKey,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

/** Whether a variant is an oversized jumbo card rather than an ordinary piece. */
function isOversizedVariant(variant: SourceVariant): boolean {
  return asString(variant.role) === 'oversized' || asString(variant.material) === 'jumbo';
}

/** Builds the documented print number base from the source card number fields. */
function sourceCardNumber(card: ProjectionSourceCard): string {
  const data = asRecord(card.data) ?? {};
  const number = asRecord(data.number);
  return nonEmpty(asString(number?.printed))
    ?? nonEmpty(asString(number?.short))
    ?? card.cardId;
}

/** Maps source artist pointers or credit text into maintainer-readable artist names. */
function projectPrintArtists(data: Record<string, unknown>): string[] {
  const artists: string[] = [];
  if (Array.isArray(data.artists)) {
    for (const entry of data.artists) {
      const pointer = asRecord(entry);
      const name = nonEmpty(asString(pointer?.name)) ?? nonEmpty(asString(pointer?.id));
      if (name) artists.push(name);
    }
  }
  if (artists.length === 0) {
    const credit = nonEmpty(asString(data.credit));
    if (credit) artists.push(credit);
  }
  return artists;
}

/** One print slot and the source variant selected to supply its image. */
interface CandidateImageSlot {
  slotKind:        'default' | 'finish';
  finish:          string | null;
  sourceVariantId: string;
}

/** Builds one print candidate for a source card and split-axis group before number allocation. */
interface PrintCandidate {
  card:           ProjectionSourceCard;
  sourceKey:      string;
  baseNumber:     string;
  splitKey:       string;
  isDefaultGroup: boolean;
  imageSlots:     CandidateImageSlot[];
  print:          DesiredPrint;
}

/** Builds print candidates for every source card in one card group according to Q28/Q29. */
function projectPrintCandidates(options: {
  cardId:    string;
  kind:      CardKind;
  cards:     readonly ProjectionSourceCard[];
  textByKey: ReadonlyMap<string, ProjectionSourceTextRow>;
  wording:   ReadonlyMap<string, Record<string, unknown> | null>;
}): PrintCandidate[] {
  const { cardId, kind, cards, textByKey } = options;
  const candidates: PrintCandidate[] = [];

  for (const card of cards) {
    const locale = mapLocale(card.language);
    if (!locale) continue;
    const data = asRecord(card.data) ?? {};
    const variants = sourceCardVariants(card);
    const defaultVariantId = asString(data.defaultVariant);
    const defaultVariant = variants.find(variant => variant.id === defaultVariantId) ?? variants[0]!;
    const defaultGroupKey = variantSplitKey(defaultVariant);
    const sourceKey = sourceRowKey(card.setId, card.cardId);
    const sourcePiece = parseSourcePiece(card);

    const groups = new Map<string, SourceVariant[]>();
    for (const variant of variants) {
      const key = variantSplitKey(variant);
      const list = groups.get(key) ?? [];
      list.push(variant);
      groups.set(key, list);
    }

    const textRow = textByKey.get(sourceKey);
    const printedText = buildDesiredPrintedText(
      cardKindOf(card, textBodyOf(textRow)) ?? kind,
      card,
      textRow,
      options.wording.get(sourceKey) ?? null,
    );

    for (const [splitKey, groupVariants] of groups) {
      const first = groupVariants[0]!;
      const defaultInGroup = groupVariants.find(variant => variant.id === defaultVariant.id) ?? first;
      const finishes: string[] = [];
      const ownImagesByFinish = new Map<string, string>();
      for (const variant of groupVariants) {
        const finish = variantFinish(variant);
        if (!finishes.includes(finish)) finishes.push(finish);
        const ownImage = variantOwnImage(data, card, variant);
        if (ownImage && !ownImagesByFinish.has(finish)) {
          ownImagesByFinish.set(finish, ownImage);
        }
      }
      const image = variantOwnImage(data, card, defaultInGroup);
      const finishImages: Record<string, string> = {};
      for (const [finish, ownImage] of ownImagesByFinish) {
        if (ownImage !== image) {
          finishImages[finish] = ownImage;
        }
      }
      const imageSlots: CandidateImageSlot[] = [{
        slotKind:        'default',
        finish:          null,
        sourceVariantId: defaultInGroup.id,
      }];
      const defaultFinish = variantFinish(defaultInGroup);
      for (const finish of finishes) {
        // The default variant's finish is represented by the default slot; every
        // other finish keeps a slot even when its variant only borrows a picture.
        if (finish === defaultFinish) continue;
        const finishVariants = groupVariants.filter(variant => variantFinish(variant) === finish);
        const chosen = finishVariants.find(variant => variantOwnImage(data, card, variant) != null)
          ?? finishVariants[0];
        if (chosen) {
          imageSlots.push({
            slotKind:        'finish',
            finish,
            sourceVariantId: chosen.id,
          });
        }
      }
      const species = projectPrintSpecies(data.species);
      const piece = sourcePiece && !groupVariants.some(isOversizedVariant)
        ? {
          groupId:  pieceGroupIdFor(sourcePiece.format, sourcePiece.pointers, pieceRunKey(first)),
          format:   sourcePiece.format,
          position: sourcePiece.position,
        }
        : null;
      candidates.push({
        card,
        sourceKey,
        baseNumber:     sourceCardNumber(card),
        splitKey,
        isDefaultGroup: splitKey === defaultGroupKey,
        imageSlots,
        print:          {
          cardId,
          set:            card.setId,
          number:         sourceCardNumber(card),
          lang:           locale,
          releaseDate:    releaseDateLowerBound(releaseDateOf(card)),
          rarity:         asString(data.rarity),
          regulationMark: asString(data.regulationMark),
          stamp:          asString(first.stamp),
          edition:        asString(first.edition),
          editionMark:    asString(first.editionMark),
          material:       asString(first.material),
          errorState:     asString(first.errorState),
          serialCode:     asString(first.serialCode),
          printRun:       asString(first.printRun),
          eReaderStrip:   asString(first.eReaderStrip),
          artists:        projectPrintArtists(data),
          illustrationId: asString(asRecord(data.painting)?.id),
          species,
          printedText,
          counterparts:   [],
          finishes,
          image,
          finishImages,
          pieceGroupId:   piece?.groupId ?? null,
          pieceFormat:    piece?.format ?? null,
          piecePosition:  piece?.position ?? null,
        },
      });
    }
  }

  return candidates;
}

/** Orders print candidates within one shared numbering bucket before dagger assignment. */
function comparePrintCandidates(left: PrintCandidate, right: PrintCandidate): number {
  return compareCodePoints(left.sourceKey, right.sourceKey)
    || Number(right.isDefaultGroup) - Number(left.isDefaultGroup)
    || compareCodePoints(left.splitKey, right.splitKey);
}

/** Assigns unique dagger numbers and cross-language counterpart references to print candidates. */
function finalizePrintCandidates(
  candidates:     PrintCandidate[],
  counterparts:   readonly ProjectionSourceCounterpart[],
): { prints: DesiredPrint[], cardImagePrintTargets: DesiredCardImagePrintTarget[] } {
  const buckets = new Map<string, PrintCandidate[]>();
  for (const candidate of candidates) {
    const key = [
      candidate.print.cardId,
      candidate.print.set,
      candidate.print.lang,
      candidate.baseNumber,
    ].join('\u0000');
    const list = buckets.get(key) ?? [];
    list.push(candidate);
    buckets.set(key, list);
  }

  const occupiedByLocation = new Map<string, Set<string>>();
  for (const key of [...buckets.keys()].sort(compareCodePoints)) {
    const bucket = buckets.get(key)!;
    bucket.sort(comparePrintCandidates);
    for (const candidate of bucket) {
      const locationKey = `${candidate.print.cardId}\u0000${candidate.print.set}\u0000${candidate.print.lang}`;
      const occupied = occupiedByLocation.get(locationKey) ?? new Set<string>();
      occupiedByLocation.set(locationKey, occupied);
      let number = candidate.baseNumber;
      if (occupied.has(number)) {
        let daggers = '†';
        while (occupied.has(`${candidate.baseNumber}${daggers}`)) {
          daggers += '†';
        }
        number = `${candidate.baseNumber}${daggers}`;
      }
      occupied.add(number);
      candidate.print.number = number;
    }
  }

  const sourceDefaultPrint = new Map<string, PrintReference>();
  for (const candidate of candidates) {
    const current = sourceDefaultPrint.get(candidate.sourceKey);
    if (!current || candidate.isDefaultGroup) {
      sourceDefaultPrint.set(candidate.sourceKey, {
        set:    candidate.print.set,
        number: candidate.print.number,
        lang:   candidate.print.lang,
      });
    }
  }

  const counterpartsBySource = new Map<string, ProjectionSourceCounterpart[]>();
  for (const counterpart of counterparts) {
    const key = sourceRowKey(counterpart.setId, counterpart.cardId);
    const list = counterpartsBySource.get(key) ?? [];
    list.push(counterpart);
    counterpartsBySource.set(key, list);
  }

  for (const candidate of candidates) {
    const references = new Map<string, PrintReference>();
    for (const counterpart of counterpartsBySource.get(candidate.sourceKey) ?? []) {
      const target = sourceDefaultPrint.get(sourceRowKey(counterpart.targetSetId, counterpart.targetCardId));
      if (!target) continue;
      const key = `${target.set}\u0000${target.number}\u0000${target.lang}`;
      references.set(key, target);
    }
    candidate.print.counterparts = [...references.values()].sort((left, right) => (
      compareCodePoints(left.set, right.set)
      || compareCodePoints(left.number, right.number)
      || compareCodePoints(left.lang, right.lang)
    ));
  }

  const ordered = [...candidates].sort((left, right) => (
    compareCodePoints(left.print.cardId, right.print.cardId)
    || compareCodePoints(left.print.set, right.print.set)
    || compareCodePoints(left.print.lang, right.print.lang)
    || compareCodePoints(left.print.number, right.print.number)
  ));

  const cardImagePrintTargets: DesiredCardImagePrintTarget[] = [];
  for (const candidate of ordered) {
    for (const slot of candidate.imageSlots) {
      cardImagePrintTargets.push({
        printCardId:     candidate.print.cardId,
        printSet:        candidate.print.set,
        printNumber:     candidate.print.number,
        printLang:       candidate.print.lang,
        slotKind:        slot.slotKind,
        finish:          slot.finish,
        sourceSetId:     candidate.card.setId,
        sourceCardId:    candidate.card.cardId,
        sourceVariantId: slot.sourceVariantId,
      });
    }
  }

  return {
    prints: ordered.map(candidate => candidate.print),
    cardImagePrintTargets,
  };
}

/** Derives the complete source variant picture inventory, including unprojected cards. */
export function deriveCardImageSourceVariants(
  cards: readonly ProjectionSourceCard[],
): DesiredCardImageSourceVariant[] {
  const byLocator = new Map<string, DesiredCardImageSourceVariant>();

  for (const card of cards) {
    const data = asRecord(card.data) ?? {};
    const variants = sourceCardVariants(card);
    const defaultVariantId = asString(data.defaultVariant);
    const defaultVariant = variants.find(variant => variant.id === defaultVariantId) ?? variants[0]!;
    const cardFront = asRecord(asRecord(data.picture)?.front);

    for (const variant of variants) {
      const locator = `${card.setId}\u0000${card.cardId}\u0000${variant.id}`;
      const ownImage = variantOwnImage(data, card, variant);
      const variantFront = asRecord(asRecord(variant.picture)?.front);
      const hasPictureReference = Boolean(asString(variantFront?.image) ?? asString(cardFront?.image));
      const entry: DesiredCardImageSourceVariant = {
        sourceSetId:      card.setId,
        sourceCardId:     card.cardId,
        variantId:        variant.id,
        language:         card.language,
        finish:           variantFinish(variant),
        isDefaultVariant: variant.id === defaultVariant.id,
        splitKey:         variantSplitKey(variant),
        pictureStatus:    ownImage
          ? 'own'
          : hasPictureReference
            ? 'borrowed'
            : 'missing',
        sourcePictureId: ownImage,
      };
      if (!byLocator.has(locator)) {
        byLocator.set(locator, entry);
      }
    }
  }

  return [...byLocator.values()].sort((left, right) => (
    compareCodePoints(left.sourceSetId, right.sourceSetId)
    || compareCodePoints(left.sourceCardId, right.sourceCardId)
    || compareCodePoints(left.variantId, right.variantId)
  ));
}

/** Resolves the representative source key for one candidate group. */
function representativeOf(
  groupCards:  readonly ProjectionSourceCard[],
  orderedCards: readonly ProjectionSourceCard[],
): ProjectionSourceKey {
  const card = orderedCards[0] ?? groupCards[0]!;
  return { setId: card.setId, cardId: card.cardId };
}

/** Formats one source key for maintainer-facing decision error messages. */
function sourceKeyLabel(key: ProjectionSourceKey): string {
  return `${key.setId}/${key.cardId}`;
}

/** Maps one selected card ambit value to maintainer-facing copy. */
function ambitValueLabel(value: 'primary' | 'full'): string {
  return value === 'full' ? '全部' : '常规';
}

/** Formats one internal source row key for maintainer-facing error messages. */
function sourceRowKeyLabel(key: string): string {
  return key.replace('\u0000', '/');
}

/** Maps one decision kind to the maintainer-facing copy used in errors. */
function decisionKindLabel(kind: ProjectionSourceDecision['kind']): string {
  switch (kind) {
  case 'manual_label': return '区分标识';
  case 'trusted_english_name': return '可信英文名';
  case 'assignment': return '归属';
  case 'force_merge': return '强制合并';
  case 'forbid_merge': return '禁止合并';
  }
}

/** Builds a deterministic ordering key for manual identity decisions. */
function decisionOrderKey(decision: ProjectionSourceDecision): string {
  return [
    decision.kind,
    decision.sourceKeys.map(sourceKeyLabel).join(','),
    decision.value ?? '',
    decision.targetKey ? sourceKeyLabel(decision.targetKey) : '',
    decision.id,
  ].join('\u0000');
}

/** Orders manual identity decisions deterministically before applying them. */
function compareIdentityDecisions(left: ProjectionSourceDecision, right: ProjectionSourceDecision): number {
  return compareCodePoints(decisionOrderKey(left), decisionOrderKey(right));
}

/** Returns a cloned source card with one corrected card-level field applied. */
function applyCardCorrection(
  card:  ProjectionSourceCard,
  field: PokemonContentCorrectionField,
  value: unknown,
): ProjectionSourceCard {
  const data: Record<string, unknown> = { ...card.data };
  const next: ProjectionSourceCard = { ...card, data };
  switch (field) {
  case 'card.name':
    next.name = value as string;
    data.name = value;
    return next;
  case 'card.englishName':
    next.englishName = value as string | null;
    data.englishName = value;
    return next;
  case 'card.cardType':
    next.cardType = value as string;
    data.cardType = value;
    return next;
  case 'card.rarity':
    data.rarity = value;
    return next;
  case 'card.regulationMark':
    data.regulationMark = value;
    return next;
  case 'card.number.printed':
    data.number = { ...(asRecord(data.number) ?? {}), printed: value };
    return next;
  case 'card.number.short':
    data.number = { ...(asRecord(data.number) ?? {}), short: value };
    return next;
  case 'card.releaseDate':
    data.released = { ...(asRecord(data.released) ?? {}), date: value };
    return next;
  case 'card.artists':
    data.artists = (value as string[]).map(name => ({ $kind: 'artist', id: name, name }));
    delete data.credit;
    return next;
  case 'card.illustrationId':
    data.painting = value == null
      ? null
      : { ...(asRecord(data.painting) ?? {}), id: value };
    return next;
  case 'card.species':
    data.species = (value as Array<{ id: number, forms?: string[] }>).map(entry => ({
      $kind: 'species',
      id:    entry.id,
      name:  String(entry.id),
      forms: (entry.forms ?? []).map(formId => ({ id: formId, name: formId })),
    }));
    return next;
  default:
    return card;
  }
}

/** Orders enabled content corrections deterministically before overlay. */
function compareContentCorrections(left: ProjectionSourceCorrection, right: ProjectionSourceCorrection): number {
  return compareCodePoints(left.sourceSetId, right.sourceSetId)
    || compareCodePoints(left.sourceCardId, right.sourceCardId)
    || compareCodePoints(left.field, right.field)
    || compareCodePoints(left.id, right.id);
}

/**
 * Overlays enabled manual content corrections onto cloned source rows before
 * projection reads them. Text-field corrections synthesize a source text row
 * when the source has none, so manual completion works without a source image
 * or prior printed text.
 */
function applySourceCorrections(
  sourceCards: readonly ProjectionSourceCard[],
  sourceTexts: readonly ProjectionSourceTextRow[],
  corrections: readonly ProjectionSourceCorrection[],
  warnings:    WarningCollector,
): { cards: ProjectionSourceCard[], texts: ProjectionSourceTextRow[] } {
  const active = corrections
    .filter(correction => correction.enabled)
    .sort(compareContentCorrections);
  if (active.length === 0) {
    return { cards: [...sourceCards], texts: [...sourceTexts] };
  }

  const cardByKey = new Map<string, ProjectionSourceCard>();
  for (const card of sourceCards) {
    cardByKey.set(sourceRowKey(card.setId, card.cardId), card);
  }
  const textByKey = new Map<string, ProjectionSourceTextRow>();
  for (const text of sourceTexts) {
    textByKey.set(sourceRowKey(text.setId, text.cardId), text);
  }

  const correctionsByCardKey = new Map<string, ProjectionSourceCorrection[]>();
  for (const correction of active) {
    const key = sourceRowKey(correction.sourceSetId, correction.sourceCardId);
    if (!cardByKey.has(key)) {
      warnings.add(
        'missing_content_correction_target',
        `${correction.sourceSetId}/${correction.sourceCardId}`,
        '人工内容补录/修正引用的来源卡不存在，已忽略。',
      );
      continue;
    }
    const list = correctionsByCardKey.get(key) ?? [];
    list.push(correction);
    correctionsByCardKey.set(key, list);
  }

  const patchedCards = new Map<string, ProjectionSourceCard>();
  const patchedTexts = new Map<string, ProjectionSourceTextRow>();
  const synthesizedTextKeys = new Set<string>();

  for (const [key, list] of correctionsByCardKey) {
    let card = cardByKey.get(key)!;
    let cardPatched = false;
    const textFields = new Map<string, unknown>();
    for (const correction of list) {
      if (correction.field.startsWith('text.')) {
        textFields.set(correction.field.slice('text.'.length), correction.value);
        continue;
      }
      card = applyCardCorrection(card, correction.field, correction.value);
      cardPatched = true;
    }
    if (cardPatched) patchedCards.set(key, card);
    if (textFields.size === 0) continue;

    const existing = textByKey.get(key);
    const baseData: Record<string, unknown> = existing
      ? { ...existing.data }
      : { $kind: 'card', set: card.setId, id: card.cardId, name: card.name };
    const nextText: Record<string, unknown> = existing
      ? { ...(textBodyOf(existing) ?? {}) }
      : {};
    for (const [fieldName, value] of textFields) {
      nextText[fieldName] = value;
    }
    patchedTexts.set(key, {
      setId:  existing?.setId ?? card.setId,
      cardId: existing?.cardId ?? card.cardId,
      data:   { ...baseData, text: nextText },
    });
    if (!existing) synthesizedTextKeys.add(key);
  }

  const cards = sourceCards.map(card => patchedCards.get(sourceRowKey(card.setId, card.cardId)) ?? card);
  const texts = [
    ...sourceTexts.map(row => patchedTexts.get(sourceRowKey(row.setId, row.cardId)) ?? row),
    ...[...synthesizedTextKeys].map(key => patchedTexts.get(key)!),
  ];
  return { cards, texts };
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
  decisions?:      readonly ProjectionSourceDecision[];
  corrections?:    readonly ProjectionSourceCorrection[];
  ambitDecisions?: readonly ProjectionSourceAmbitDecision[];
}, onProgress?: (done: number, total: number) => void): ProjectionComputation {
  const warnings = new WarningCollector();
  const conflicts = new ConflictCollector();
  const corrected = applySourceCorrections(
    snapshot.cards,
    snapshot.texts,
    snapshot.corrections ?? [],
    warnings,
  );
  const sourceCards = corrected.cards;
  const sourceTexts = corrected.texts;
  const cardByKey = new Map<string, ProjectionSourceCard>();
  for (const card of sourceCards) {
    cardByKey.set(sourceRowKey(card.setId, card.cardId), card);
  }
  const textByKey = new Map<string, ProjectionSourceTextRow>();
  for (const text of sourceTexts) {
    textByKey.set(sourceRowKey(text.setId, text.cardId), text);
  }
  const playById = new Map(snapshot.plays.map(play => [play.playId, play]));

  const components = new DisjointSet();
  for (const card of sourceCards) {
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
        [{
          type:       'members_merged',
          message:    '来源卡牌同时属于多个重印分组，无法投影。',
          sourceKeys: [{ setId: member.setId, cardId: member.cardId }],
        }],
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

  for (const card of sourceCards) {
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
  const movedSourceKeys: Array<{ from: ProjectionSourceKey, to: ProjectionSourceKey }> = [];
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
    if (entry.declaration === 'moved' && !cardByKey.has(fromKey) && cardByKey.has(targetKey)) {
      movedSourceKeys.push({
        from: { setId: entry.setId, cardId: entry.addressId },
        to:   { setId: targetSetId, cardId: targetCardId },
      });
    }
  }

  const automaticRootByCardKey = new Map<string, string>();
  for (const card of sourceCards) {
    const key = sourceRowKey(card.setId, card.cardId);
    automaticRootByCardKey.set(key, components.find(key));
  }
  const existingIdsByAutomaticRoot = new Map<string, Set<string>>();
  for (const mapping of snapshot.mappings) {
    const key = sourceRowKey(mapping.sourceSetId, mapping.sourceCardId);
    if (!components.has(key)) continue;
    const root = components.find(key);
    const ids = existingIdsByAutomaticRoot.get(root) ?? new Set<string>();
    ids.add(mapping.cardId);
    existingIdsByAutomaticRoot.set(root, ids);
  }

  const decisionIssues = new Set<string>();
  const addDecisionIssue = (message: string) => {
    decisionIssues.add(message);
  };
  const activeDecisions = [...(snapshot.decisions ?? [])]
    .filter(decision => decision.enabled)
    .sort(compareIdentityDecisions);
  const labelDecisions: Array<{ decision: ProjectionSourceDecision, keys: string[] }> = [];
  const englishNameDecisions: Array<{ decision: ProjectionSourceDecision, keys: string[] }> = [];
  const forbidMergeDecisions: Array<{ decision: ProjectionSourceDecision, keys: string[] }> = [];
  const targetSelections: Array<{ targetKey: string, existingIds: Set<string> }> = [];
  const manualDecisionSourceKeys: ProjectionSourceKey[] = [];

  for (const decision of activeDecisions) {
    const kindLabel = decisionKindLabel(decision.kind);
    const rawKeys = decision.sourceKeys.map(key => sourceRowKey(key.setId, key.cardId));
    const uniqueKeys = [...new Set(rawKeys)];
    if (uniqueKeys.length !== rawKeys.length) {
      addDecisionIssue(`人工身份决定（${kindLabel}）包含重复的来源卡。`);
      continue;
    }
    const missingKeys = decision.sourceKeys.filter(key => !cardByKey.has(sourceRowKey(key.setId, key.cardId)));
    if (missingKeys.length > 0) {
      addDecisionIssue(
        `人工身份决定（${kindLabel}）引用的来源卡不存在：${missingKeys.map(sourceKeyLabel).join('、')}。`,
      );
      continue;
    }

    if (decision.kind === 'manual_label' || decision.kind === 'trusted_english_name') {
      if (decision.targetKey != null) {
        addDecisionIssue(`人工身份决定（${kindLabel}）不需要填写目标来源卡。`);
        continue;
      }
      const value = decision.value?.trim() ?? '';
      if (!value) {
        addDecisionIssue(
          `人工身份决定（${kindLabel}）缺少填写内容：${uniqueKeys.map(sourceRowKeyLabel).join('、')}。`,
        );
        continue;
      }
      (decision.kind === 'manual_label' ? labelDecisions : englishNameDecisions).push({
        decision,
        keys: uniqueKeys,
      });
      continue;
    }

    if (decision.kind === 'assignment') {
      if (decision.value != null) {
        addDecisionIssue(`人工身份决定（${kindLabel}）不需要填写标识内容。`);
        continue;
      }
      if (!decision.targetKey) {
        addDecisionIssue(`人工身份决定（${kindLabel}）需要指定目标来源卡。`);
        continue;
      }
      const targetRowKey = sourceRowKey(decision.targetKey.setId, decision.targetKey.cardId);
      if (!cardByKey.has(targetRowKey)) {
        addDecisionIssue(
          `人工身份决定（${kindLabel}）的目标来源卡不存在：${sourceKeyLabel(decision.targetKey)}。`,
        );
        continue;
      }
      const unionKeys = [...uniqueKeys, targetRowKey];
      for (let index = 1; index < unionKeys.length; index++) {
        components.union(unionKeys[0]!, unionKeys[index]!);
      }
      manualDecisionSourceKeys.push(...decision.sourceKeys, decision.targetKey);
      const automaticRoot = automaticRootByCardKey.get(targetRowKey)!;
      targetSelections.push({
        targetKey:   targetRowKey,
        existingIds: new Set(existingIdsByAutomaticRoot.get(automaticRoot) ?? []),
      });
      continue;
    }

    if (decision.kind === 'force_merge') {
      if (decision.value != null) {
        addDecisionIssue(`人工身份决定（${kindLabel}）不需要填写标识内容。`);
        continue;
      }
      let targetRowKey: string | null = null;
      if (decision.targetKey != null) {
        targetRowKey = sourceRowKey(decision.targetKey.setId, decision.targetKey.cardId);
        if (!cardByKey.has(targetRowKey)) {
          addDecisionIssue(
            `人工身份决定（${kindLabel}）的目标来源卡不存在：${sourceKeyLabel(decision.targetKey)}。`,
          );
          continue;
        }
      }
      const unionKeys = [...new Set(targetRowKey ? [...uniqueKeys, targetRowKey] : uniqueKeys)];
      if (unionKeys.length < 2) {
        addDecisionIssue(`人工身份决定（${kindLabel}）至少需要合并两张不同的来源卡。`);
        continue;
      }
      for (let index = 1; index < unionKeys.length; index++) {
        components.union(unionKeys[0]!, unionKeys[index]!);
      }
      manualDecisionSourceKeys.push(...decision.sourceKeys, ...(decision.targetKey ? [decision.targetKey] : []));
      if (targetRowKey != null) {
        const automaticRoot = automaticRootByCardKey.get(targetRowKey)!;
        targetSelections.push({
          targetKey:   targetRowKey,
          existingIds: new Set(existingIdsByAutomaticRoot.get(automaticRoot) ?? []),
        });
      }
      continue;
    }

    if (decision.targetKey != null) {
      addDecisionIssue(`人工身份决定（${kindLabel}）不需要填写目标来源卡。`);
      continue;
    }
    if (uniqueKeys.length < 2) {
      addDecisionIssue(`人工身份决定（${kindLabel}）至少需要两张不同的来源卡。`);
      continue;
    }
    forbidMergeDecisions.push({ decision, keys: uniqueKeys });
  }

  const manualLabelByRoot = new Map<string, string>();
  for (const { decision, keys } of labelDecisions) {
    const roots = new Set(keys.map(key => components.find(key)));
    if (roots.size > 1) {
      addDecisionIssue(
        `人工身份决定（区分标识）的来源卡分属多个尚未合并的候选分组：${keys.map(sourceRowKeyLabel).join('、')}。`,
      );
      continue;
    }
    const root = [...roots][0]!;
    const value = decision.value!.trim();
    const normalized = normalizeMoveName(value);
    if (!normalized) {
      addDecisionIssue(
        `人工身份决定（区分标识）的内容无效：${keys.map(sourceRowKeyLabel).join('、')}。`,
      );
      continue;
    }
    const existing = manualLabelByRoot.get(root);
    if (existing != null && normalizeMoveName(existing) !== normalized) {
      addDecisionIssue(
        `人工身份决定（区分标识）互相冲突：${keys.map(sourceRowKeyLabel).join('、')} 同时指定了“${existing}”和“${value}”。`,
      );
      continue;
    }
    if (existing == null) manualLabelByRoot.set(root, value);
  }

  const manualEnglishNameByRoot = new Map<string, string>();
  for (const { decision, keys } of englishNameDecisions) {
    const roots = new Set(keys.map(key => components.find(key)));
    if (roots.size > 1) {
      addDecisionIssue(
        `人工身份决定（可信英文名）的来源卡分属多个尚未合并的候选分组：${keys.map(sourceRowKeyLabel).join('、')}。`,
      );
      continue;
    }
    const root = [...roots][0]!;
    const value = decision.value!.trim();
    if (!slugifyPokemonName(value)) {
      addDecisionIssue(
        `人工身份决定（可信英文名）无法生成卡牌标识：${value}。`,
      );
      continue;
    }
    const existing = manualEnglishNameByRoot.get(root);
    if (existing != null && existing !== value) {
      addDecisionIssue(
        `人工身份决定（可信英文名）互相冲突：${keys.map(sourceRowKeyLabel).join('、')} 同时指定了“${existing}”和“${value}”。`,
      );
      continue;
    }
    if (existing == null) manualEnglishNameByRoot.set(root, value);
  }

  for (const { keys } of forbidMergeDecisions) {
    for (let left = 0; left < keys.length; left++) {
      for (let right = left + 1; right < keys.length; right++) {
        if (components.find(keys[left]!) !== components.find(keys[right]!)) continue;
        addDecisionIssue(
          `人工身份决定（禁止合并）的来源卡仍被归入同一张卡：${sourceRowKeyLabel(keys[left]!)} 与 ${sourceRowKeyLabel(keys[right]!)}。`,
        );
      }
    }
  }

  if (decisionIssues.size > 0) {
    throw new ProjectionIdentityError(
      'manual_decision_conflict',
      `人工身份决定无法应用：\n${[...decisionIssues].map(issue => `- ${issue}`).join('\n')}`,
      [...decisionIssues].map(message => ({
        type: 'manual_decision_invalid' as const,
        message,
      })),
    );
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

  const selectedExistingIdsByRoot = new Map<string, Set<string>>();
  for (const selection of targetSelections) {
    const root = components.find(selection.targetKey);
    const ids = selectedExistingIdsByRoot.get(root) ?? new Set<string>();
    for (const cardId of selection.existingIds) ids.add(cardId);
    selectedExistingIdsByRoot.set(root, ids);
  }

  for (const fromKey of splitFromKeys) {
    const existingIds = mappingCardIdsByRoot.get(components.find(fromKey));
    if (existingIds && existingIds.size > 0) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '卡牌拆分涉及已有卡牌身份，需要人工确认。',
        [{
          type:    'members_split',
          message: '卡牌拆分涉及已有卡牌身份，需要人工确认。',
          cardId:  [...existingIds][0] ?? null,
        }],
      );
    }
  }

  const sourceKeysByRoot = new Map<string, string[]>();
  for (const card of sourceCards) {
    const key = sourceRowKey(card.setId, card.cardId);
    const root = components.find(key);
    const list = sourceKeysByRoot.get(root) ?? [];
    list.push(key);
    sourceKeysByRoot.set(root, list);
  }

  const existingIdentityByCardId = new Map(snapshot.identities.map(identity => [identity.cardId, identity]));

  const progressTotal = sourceKeysByRoot.size * 3 + snapshot.sets.length + 2;
  let progressDone = 0;
  const reportProgress = () => {
    progressDone += 1;
    onProgress?.(progressDone, progressTotal);
  };
  onProgress?.(0, progressTotal);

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
    const sortedPlayIds = [...playIds].sort(compareCodePoints);
    const playNames = new Set(sortedPlayIds
      .map(playId => playById.get(playId)?.name)
      .filter((name): name is string => typeof name === 'string' && name.length > 0));
    reportProgress();
    return {
      key: sortedPlayIds.length > 0
        ? `play:${sortedPlayIds.join('+')}`
        : `${sortedSourceKeys[0]!.setId}/${sortedSourceKeys[0]!.cardId}`,
      root,
      playName: playNames.size === 1 ? [...playNames][0] : undefined,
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
    const englishName = manualEnglishNameByRoot.get(group.root) ?? resolveEnglishName(group.playName, orderedCards);
    if (!englishName || !slugifyPokemonName(englishName)) {
      throw new ProjectionIdentityError(
        'missing_english_name',
        '存在缺少可信英文名称的卡牌，请补充可信英文名称后再投影。',
        [{
          type:    'missing_required_data',
          message: '存在缺少可信英文名称的卡牌，请补充可信英文名称后再投影。',
          sourceKeys,
        }],
      );
    }
    const slug = slugifyPokemonName(englishName);

    const usableRecords = orderedCards
      .map(card => {
        const textRow = textByKey.get(sourceRowKey(card.setId, card.cardId));
        const body = usableTextBody(textRow, kind);
        return body && textRow ? { card, textRow, body } : null;
      })
      .filter((entry): entry is { card: ProjectionSourceCard, textRow: ProjectionSourceTextRow, body: Record<string, unknown> } => entry !== null);
    const representativeBody = usableRecords[0]?.body ?? null;
    const manualLabel = manualLabelByRoot.get(group.root) ?? null;
    const hashInput = encodePokemonHashInput(buildPokemonHashInput(identityTextSource(representativeBody), manualLabel));
    const representative = representativeOf(group.cards, orderedCards);

    const existingCardIds = mappingCardIdsByRoot.get(group.root) ?? new Set<string>();
    let existingCardId: string | null = null;
    if (existingCardIds.size === 1) {
      existingCardId = [...existingCardIds][0]!;
    } else if (existingCardIds.size > 1) {
      const selected = [...(selectedExistingIdsByRoot.get(group.root) ?? [])]
        .filter(cardId => existingCardIds.has(cardId));
      if (selected.length === 1) {
        existingCardId = selected[0]!;
      } else if (selected.length > 1) {
        throw new ProjectionIdentityError(
          'manual_decision_conflict',
          '人工身份决定指定保留多个已有卡牌身份，需要人工确认保留哪一张。',
          [{
            type:    'manual_decision_invalid',
            message: '人工身份决定指定保留多个已有卡牌身份，需要人工确认保留哪一张。',
            sourceKeys,
          }],
        );
      } else {
        throw new ProjectionIdentityError(
          'existing_identity_conflict',
          '同一分组的来源卡牌指向多个已有卡牌身份，需要人工确认。',
          [{
            type:    'members_merged',
            message: '同一分组的来源卡牌指向多个已有卡牌身份，需要人工确认。',
            sourceKeys,
          }],
        );
      }
    }
    if (existingCardId != null && !existingIdentityByCardId.has(existingCardId)) {
      throw new ProjectionIdentityError(
        'existing_identity_conflict',
        '已有卡牌身份记录缺失，无法保留原卡牌标识。',
        [{
          type:    'missing_required_data',
          message: '已有卡牌身份记录缺失，无法保留原卡牌标识。',
          cardId:  existingCardId,
          sourceKeys,
        }],
      );
    }

    reportProgress();
    return {
      group,
      orderedCards,
      sourceKeys,
      kind,
      englishName,
      slug,
      hashInput,
      manualLabel,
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
  const splitCardIds = [...existingGroupsByCardId.entries()]
    .filter(([, count]) => count > 1)
    .map(([cardId]) => cardId);
  if (splitCardIds.length > 0) {
    throw new ProjectionIdentityError(
      'existing_identity_conflict',
      '已有卡牌身份同时对应多个当前分组，无法自动拆分。',
      splitCardIds.map(cardId => ({
        type:       'members_split' as const,
        message:    '已有卡牌身份同时对应多个当前分组，无法自动拆分。',
        cardId,
        sourceKeys: resolvedGroups
          .filter(resolved => resolved.existingCardId === cardId)
          .flatMap(resolved => resolved.sourceKeys),
      })),
    );
  }

  const existingIds = snapshot.identities.map(identity => identity.cardId);
  const existingSlugs = snapshot.identities.map(identity => identity.slug);
  const newCandidates: NewCardCandidate[] = resolvedGroups
    .filter(resolved => resolved.existingCardId == null)
    .map(resolved => ({
      key:          resolved.group.key,
      slug:         resolved.slug,
      kind:         resolved.kind,
      hashInput:    resolved.hashInput,
      minSourceKey: resolved.sourceKeys[0]!,
      manualLabel:  resolved.manualLabel,
    }));
  const allocated = allocateNewCardIds(newCandidates, existingIds, existingSlugs);

  const newIdentities: NewIdentityAllocation[] = [];
  const cardIdByGroupKey = new Map<string, string>();
  for (const resolved of resolvedGroups) {
    if (resolved.existingCardId) {
      cardIdByGroupKey.set(resolved.group.key, resolved.existingCardId);
      continue;
    }
    const allocation = allocated.get(resolved.group.key);
    if (!allocation) {
      throw new Error('无法为卡牌分配标识。');
    }
    cardIdByGroupKey.set(resolved.group.key, allocation.cardId);
    newIdentities.push({
      cardId:               allocation.cardId,
      slug:                 resolved.slug,
      kind:                 resolved.kind,
      hashInput:            resolved.hashInput,
      representativeSetId:  resolved.representative.setId,
      representativeCardId: resolved.representative.cardId,
      sourceKeys:           resolved.sourceKeys,
    });
  }

  const simulatedAllocations = simulateCardIdAllocation(resolvedGroups.map(resolved => ({
    key:          resolved.group.key,
    slug:         resolved.slug,
    kind:         resolved.kind,
    hashInput:    resolved.hashInput,
    minSourceKey: resolved.sourceKeys[0]!,
    manualLabel:  resolved.manualLabel,
  })));
  const cardIdentities: ProjectedCardIdentity[] = resolvedGroups.map(resolved => {
    const cardId = cardIdByGroupKey.get(resolved.group.key)!;
    const simulated = simulatedAllocations.get(resolved.group.key);
    if (!simulated) {
      throw new Error('无法模拟卡牌标识分配。');
    }
    return {
      cardId,
      slug:            resolved.slug,
      kind:            resolved.kind,
      hashInput:       resolved.hashInput,
      representative:  resolved.representative,
      sourceKeys:      resolved.sourceKeys,
      minSourceKey:    resolved.sourceKeys[0]!,
      allocationRetry: simulated.retry,
      simulatedCardId: simulated.cardId,
    };
  });
  cardIdentities.sort((left, right) => compareCodePoints(left.cardId, right.cardId));

  const projectedCardIdBySourceKey = new Map<string, string>();
  const projectedCardIds = new Set<string>();
  for (const resolved of resolvedGroups) {
    const cardId = cardIdByGroupKey.get(resolved.group.key)!;
    projectedCardIds.add(cardId);
    for (const key of resolved.sourceKeys) {
      projectedCardIdBySourceKey.set(sourceRowKey(key.setId, key.cardId), cardId);
    }
  }

  // Ambit decisions are import-side configuration: validate every active row
  // against the cards and source groups present in this projection so invalid
  // rows block projection and surface as drift instead of being ignored.
  const ambitIssues: Array<{ message: string, cardId: string | null, sourceKeys: ProjectionSourceKey[] }> = [];
  const addAmbitIssue = (
    message: string,
    details: { cardId?: string | null, sourceKeys?: ProjectionSourceKey[] } = {},
  ) => {
    ambitIssues.push({
      message,
      cardId:     details.cardId ?? null,
      sourceKeys: details.sourceKeys ?? [],
    });
  };
  const ambitByCardId = new Map<string, 'primary' | 'full'>();
  const activeAmbitDecisions = [...(snapshot.ambitDecisions ?? [])]
    .filter(decision => decision.enabled)
    .sort((left, right) => compareCodePoints(left.id, right.id));

  for (const decision of activeAmbitDecisions) {
    if (decision.value !== 'primary' && decision.value !== 'full') {
      addAmbitIssue('收录范围决定只能设置为常规或全部。', {
        cardId:     decision.cardId,
        sourceKeys: decision.sourceKeys ?? [],
      });
      continue;
    }
    const value: 'primary' | 'full' = decision.value;
    const hasCardId = decision.cardId != null;
    const hasSourceKeys = decision.sourceKeys != null;
    if (hasCardId === hasSourceKeys) {
      addAmbitIssue('收录范围决定必须且只能指定卡牌或来源卡中的一种目标。', {
        cardId:     decision.cardId,
        sourceKeys: Array.isArray(decision.sourceKeys) ? decision.sourceKeys : [],
      });
      continue;
    }

    let cardId: string;
    if (hasCardId) {
      const rawCardId = typeof decision.cardId === 'string' ? decision.cardId.trim() : '';
      if (!rawCardId) {
        addAmbitIssue('收录范围决定的卡牌标识为空。');
        continue;
      }
      if (!projectedCardIds.has(rawCardId)) {
        addAmbitIssue(`收录范围决定指定的卡牌不存在：${rawCardId}。`, { cardId: rawCardId });
        continue;
      }
      cardId = rawCardId;
    } else {
      const rawSourceKeys: unknown = decision.sourceKeys;
      if (!Array.isArray(rawSourceKeys) || rawSourceKeys.length === 0) {
        addAmbitIssue('收录范围决定缺少来源卡。');
        continue;
      }
      const sourceKeys: ProjectionSourceKey[] = [];
      let malformed = false;
      for (const raw of rawSourceKeys) {
        if (raw == null || typeof raw !== 'object') {
          malformed = true;
          break;
        }
        const record = raw as Record<string, unknown>;
        const setId = typeof record.setId === 'string' ? record.setId.trim() : '';
        const keyCardId = typeof record.cardId === 'string' ? record.cardId.trim() : '';
        if (!setId || !keyCardId) {
          malformed = true;
          break;
        }
        sourceKeys.push({ setId, cardId: keyCardId });
      }
      if (malformed) {
        addAmbitIssue('收录范围决定的来源卡内容无法识别。');
        continue;
      }
      const missingKeys = sourceKeys.filter(key => (
        !projectedCardIdBySourceKey.has(sourceRowKey(key.setId, key.cardId))
      ));
      if (missingKeys.length > 0) {
        addAmbitIssue(`收录范围决定引用的来源卡不存在：${missingKeys.map(sourceKeyLabel).join('、')}。`, {
          sourceKeys: missingKeys,
        });
        continue;
      }
      const resolvedCardIds = new Set(sourceKeys.map(key => (
        projectedCardIdBySourceKey.get(sourceRowKey(key.setId, key.cardId))!
      )));
      if (resolvedCardIds.size > 1) {
        addAmbitIssue(`收录范围决定的来源卡指向了多张不同卡牌：${sourceKeys.map(sourceKeyLabel).join('、')}。`, {
          sourceKeys,
        });
        continue;
      }
      cardId = [...resolvedCardIds][0]!;
    }

    const existing = ambitByCardId.get(cardId);
    if (existing != null && existing !== value) {
      addAmbitIssue(
        `收录范围决定互相冲突：卡牌 ${cardId} 同时被设置为“${ambitValueLabel(existing)}”与“${ambitValueLabel(value)}”。`,
        { cardId },
      );
      continue;
    }
    if (existing == null) {
      ambitByCardId.set(cardId, value);
    }
  }

  if (ambitIssues.length > 0) {
    throw new ProjectionIdentityError(
      'manual_decision_conflict',
      `收录范围决定无法应用：\n${ambitIssues.map(issue => `- ${issue.message}`).join('\n')}`,
      ambitIssues.map(issue => ({
        type:       'manual_decision_invalid' as const,
        message:    issue.message,
        cardId:     issue.cardId,
        sourceKeys: issue.sourceKeys,
      })),
    );
  }

  const cards: DesiredCard[] = [];
  const localizations: DesiredCardLocalization[] = [];
  const printCandidates: PrintCandidate[] = [];
  const mappings: DesiredMapping[] = [];

  for (const resolved of resolvedGroups) {
    const cardId = cardIdByGroupKey.get(resolved.group.key)!;
    const standardRules = mergeStandardRules(
      resolved.usableRecords.map(entry => ({
        card:        entry.card,
        body:        entry.body,
        source:      { setId: entry.card.setId, cardId: entry.card.cardId },
        releaseDate: releaseDateOf(entry.card),
        language:    entry.card.language,
      })),
      cardId,
      conflicts,
      resolved.kind,
    );
    cards.push(buildDesiredCard(
      cardId,
      resolved.kind,
      standardRules,
      ambitByCardId.get(cardId) ?? 'primary',
    ));

    const wording = new Map<string, Record<string, unknown> | null>();
    const localeRepresentative = new Map<MainLocale, {
      textRow: ProjectionSourceTextRow | undefined;
      card:    ProjectionSourceCard;
      body:    Record<string, unknown> | null;
    }>();
    for (const card of resolved.orderedCards) {
      const locale = mapLocale(card.language);
      if (!locale) {
        warnings.add('unsupported_language', `${card.setId}/${card.cardId}`, '来源卡牌使用了暂不支持的语言。');
        continue;
      }
      const key = sourceRowKey(card.setId, card.cardId);
      const textRow = textByKey.get(key);
      const body = projectWording(usableTextBody(textRow, resolved.kind), card, warnings);
      wording.set(key, body);
      const existing = localeRepresentative.get(locale);
      if (!existing) {
        localeRepresentative.set(locale, { textRow, card, body });
      } else if (existing.body == null && body != null) {
        localeRepresentative.set(locale, { textRow, card, body });
      }
    }
    for (const [locale, entry] of [...localeRepresentative.entries()].sort(([left], [right]) => compareCodePoints(left, right))) {
      localizations.push(buildDesiredLocalization(
        cardId,
        locale,
        entry.textRow,
        entry.card,
        entry.body,
      ));
    }

    printCandidates.push(...projectPrintCandidates({
      cardId,
      kind:  resolved.kind,
      cards: resolved.orderedCards,
      textByKey,
      wording,
    }));

    for (const key of resolved.sourceKeys) {
      mappings.push({
        sourceSetId:  key.setId,
        sourceCardId: key.cardId,
        cardId,
      });
    }
    reportProgress();
  }

  const { prints, cardImagePrintTargets } = finalizePrintCandidates(printCandidates, snapshot.counterparts);
  const cardImageSourceVariants = deriveCardImageSourceVariants(snapshot.cards);
  const ruleConflicts = conflicts.list();
  const conflictGroups = conflicts.groupsList();

  const sets: DesiredSet[] = [];
  const setLocalizations: DesiredSetLocalization[] = [];
  for (const row of snapshot.sets) {
    const desired = desiredSetFromSource(row, warnings);
    sets.push(desired.set);
    setLocalizations.push(...desired.localizations);
    reportProgress();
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
  reportProgress();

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
  reportProgress();

  return {
    sourceCards:   snapshot.cards.length,
    sourceSets:    snapshot.sets.length,
    sourceSpecies: snapshot.species.length,
    cards,
    localizations,
    prints,
    cardImageSourceVariants,
    cardImagePrintTargets,
    sets,
    setLocalizations,
    species,
    speciesForms,
    speciesLocalizations,
    mappings,
    newIdentities,
    ruleConflicts,
    conflictGroups,
    cardIdentities,
    manualDecisionSourceKeys,
    movedSourceKeys,
    identities:    {
      total:     cards.length,
      allocated: newIdentities.length,
      retained:  cards.length - newIdentities.length,
    },
    warnings: warnings.list(),
  };
}
