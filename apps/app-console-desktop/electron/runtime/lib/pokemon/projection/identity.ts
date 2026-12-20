import { createHash } from 'node:crypto';

import type { PokemonProjectionDriftType } from '@tcg-cards/model/pokemon/projection';
import type { CardKind } from '@tcg-cards/model/pokemon/schema/card';

/** Source key identifying one CardCorpus card record. */
export interface ProjectionSourceKey {
  setId:  string;
  cardId: string;
}

/** Attack fields that participate in the fixed identity input. */
export interface ProjectionSourceAttack {
  cost?:   string[] | null;
  damage?: string | null;
  name?:   string | null;
}

/** Ability fields that participate in the fixed identity input. */
export interface ProjectionSourceAbility {
  name?: string | null;
}

/** Weakness or resistance entry that participates in the fixed identity input. */
export interface ProjectionSourceModifier {
  type?:  string | null;
  value?: string | null;
}

/** Printed text fields that participate in the fixed identity input. */
export interface ProjectionSourceText {
  hp?:         number | null;
  types?:      string[] | null;
  stage?:      string | null;
  retreat?:    number | null;
  attacks?:    ProjectionSourceAttack[] | null;
  abilities?:  ProjectionSourceAbility[] | null;
  weakness?:   ProjectionSourceModifier[] | null;
  resistance?: ProjectionSourceModifier[] | null;
}

/** Fixed 11-item hash input array in the agreed order. */
export type PokemonHashInput = [
  number | null,
  string[],
  string | null,
  number | null,
  Array<[string[], string | null]>,
  number,
  Array<[string | null, string | null]>,
  Array<[string | null, string | null]>,
  Array<string | null>,
  Array<string | null>,
  string | null
];

/** One structured blocking issue attached to an identity projection error. */
export interface ProjectionIdentityIssue {
  type:         PokemonProjectionDriftType;
  message:      string;
  cardId?:      string | null;
  sourceKeys?:  ProjectionSourceKey[];
  beforeState?: Record<string, unknown> | null;
  afterState?:  Record<string, unknown> | null;
}

/** Error raised when a deterministic identity allocation cannot proceed. */
export class ProjectionIdentityError extends Error {
  constructor(
    readonly code:
      | 'missing_english_name'
      | 'manual_disambiguation_required'
      | 'existing_identity_conflict'
      | 'missing_card_kind'
      | 'manual_decision_conflict',
    message: string,
    readonly issues: ProjectionIdentityIssue[] = [],
  ) {
    super(message);
    this.name = 'ProjectionIdentityError';
  }
}

/** One source record used to select a representative version. */
export interface ProjectionSourceOrderRecord {
  source:      ProjectionSourceKey;
  releaseDate: string | null | undefined;
  language:    string;
}

/** One new candidate waiting for a deterministic cardId assignment. */
export interface NewCardCandidate {
  key:          string;
  slug:         string;
  kind:         CardKind;
  hashInput:    string;
  minSourceKey: ProjectionSourceKey;
  manualLabel?: string | null;
}

/** Deterministic assignment result for one new candidate. */
export interface AllocatedCardId {
  cardId: string;
  retry:  number;
}

/** Compares strings by Unicode code point order for environment-independent sorting. */
export function compareCodePoints(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** Compares two strings by their UTF-8 byte sequence. */
export function compareUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

/** Compares two source keys by set identifier and then source card identifier. */
export function compareSourceKeys(left: ProjectionSourceKey, right: ProjectionSourceKey): number {
  return compareCodePoints(left.setId, right.setId) || compareCodePoints(left.cardId, right.cardId);
}

/** Normalizes one move or ability name with the Q116 rules while preserving explicit empties. */
export function normalizeMoveName(value: string | null | undefined): string | null {
  if (value == null) return null;
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, '\'')
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Maps Pokémon-specific name symbols to their English words before slugging. */
const pokemonSlugSymbols: ReadonlyArray<readonly [string, string]> = [
  ['♀', 'female'],
  ['♂', 'male'],
  ['δ', 'delta'],
  ['☆', 'star'],
  ['◇', 'prism'],
  ['α', 'alpha'],
  ['β', 'beta'],
  ['γ', 'gamma'],
];

/** Builds the project slug for an English card name using the Pokémon symbol mapping. */
export function slugifyPokemonName(name: string): string {
  let text = name;
  for (const [symbol, word] of pokemonSlugSymbols) {
    text = text.replaceAll(symbol, ` ${word} `);
  }
  const ascii = [...text.normalize('NFKD')]
    .filter(character => (character.codePointAt(0) ?? 0) < 128)
    .join('')
    .toLowerCase()
    .replace(/['’‘ʼ]/g, '');
  return ascii.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Expands a partial release date to its interval upper bound, or sorts missing dates last. */
export function releaseDateUpperBound(value: string | null | undefined): string {
  if (!value) return '9999';
  if (/^\d{4}$/.test(value)) return `${value}-12-31`;
  if (/^\d{4}-\d{2}$/.test(value)) return `${value}-31`;
  return value;
}

/** Expands a partial release date to a valid interval start date, or null when absent. */
export function releaseDateLowerBound(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}$/.test(value)) return `${value}-01-01`;
  if (/^\d{4}-\d{2}$/.test(value)) return `${value}-01`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return null;
}

/** Language priority for representative selection: Japanese, then English, then others. */
export function languagePriority(language: string): number {
  if (language === 'ja') return 0;
  if (language === 'en') return 1;
  return 2;
}

/** Orders source records by release-date upper bound, language priority and source key. */
export function compareRepresentativeOrder(
  left:  ProjectionSourceOrderRecord,
  right: ProjectionSourceOrderRecord,
): number {
  return compareCodePoints(releaseDateUpperBound(left.releaseDate), releaseDateUpperBound(right.releaseDate))
    || languagePriority(left.language) - languagePriority(right.language)
    || compareSourceKeys(left.source, right.source);
}

/** Sorts values of a list field while leaving null and empty strings distinct. */
function sortStrings(values: readonly string[]): string[] {
  return [...values].sort(compareCodePoints);
}

/** Sorts modifier pairs by type and value with missing values ordered before present ones. */
function buildModifiers(
  entries: ProjectionSourceModifier[] | null | undefined,
): Array<[string | null, string | null]> {
  return (entries ?? [])
    .map((entry): [string | null, string | null] => [entry.type ?? null, entry.value ?? null])
    .sort((left, right) => (
      compareCodePoints(left[0] ?? '', right[0] ?? '')
      || compareCodePoints(left[1] ?? '', right[1] ?? '')
    ));
}

/** Maps an unprinted weakness multiplier to the default x2 value used by identity hashing. */
export function normalizeWeaknessValue(value: string | null | undefined): string {
  return value == null || value.trim() === '' ? '×2' : value;
}

/** Builds sorted weakness modifier pairs while filling unprinted multipliers with x2. */
function buildWeaknessModifiers(
  entries: ProjectionSourceModifier[] | null | undefined,
): Array<[string | null, string | null]> {
  return buildModifiers((entries ?? []).map(entry => ({
    type:  entry.type,
    value: normalizeWeaknessValue(entry.value),
  })));
}

/** Builds the fixed 11-item hash input from one source text and optional manual label. */
export function buildPokemonHashInput(
  text:        ProjectionSourceText | null | undefined,
  manualLabel: string | null | undefined = null,
): PokemonHashInput {
  const attacks = text?.attacks ?? [];
  const abilities = text?.abilities ?? [];
  return [
    text?.hp ?? null,
    sortStrings(text?.types ?? []),
    text?.stage ?? null,
    text?.retreat ?? null,
    attacks.map(attack => [
      sortStrings(attack.cost ?? []),
      attack.damage ?? null,
    ]),
    abilities.length,
    buildWeaknessModifiers(text?.weakness),
    buildModifiers(text?.resistance),
    attacks.map(attack => normalizeMoveName(attack.name)),
    abilities.map(ability => normalizeMoveName(ability.name)),
    manualLabel == null ? null : normalizeMoveName(manualLabel),
  ];
}

/** Serializes a hash input into compact UTF-8 JSON without extra whitespace. */
export function encodePokemonHashInput(input: PokemonHashInput): string {
  return JSON.stringify(input);
}

/** Computes the 4-character lowercase hexadecimal short hash of a canonical input string. */
export function shortHash(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex').slice(0, 4);
}

/** Finds the first free Pokémon cardId, retrying with #1, #2 suffixes on the original input bytes. */
export function allocatePokemonCardId(
  slug:     string,
  hashInput: string,
  occupied: ReadonlySet<string>,
): AllocatedCardId {
  for (let retry = 0; ; retry++) {
    const input = retry === 0 ? hashInput : `${hashInput}#${retry}`;
    const cardId = `${slug}--${shortHash(input)}`;
    if (!occupied.has(cardId)) {
      return { cardId, retry };
    }
  }
}

/** Orders new candidates by slug, canonical input bytes and minimum source key. */
export function compareNewCandidates(left: NewCardCandidate, right: NewCardCandidate): number {
  return compareUtf8(left.slug, right.slug)
    || compareUtf8(left.hashInput, right.hashInput)
    || compareSourceKeys(left.minSourceKey, right.minSourceKey);
}

/** Allocates cardIds for one sorted candidate set while preserving occupied IDs and slugs. */
function allocateCandidates(
  candidates:    readonly NewCardCandidate[],
  occupied:      Set<string>,
  occupiedSlugs: Set<string>,
): Map<string, AllocatedCardId> {
  const result = new Map<string, AllocatedCardId>();
  const ordered = [...candidates].sort(compareNewCandidates);
  const nonPokemonBySlug = new Map<string, NewCardCandidate[]>();
  for (const candidate of ordered) {
    if (candidate.kind === 'pokemon') continue;
    const list = nonPokemonBySlug.get(candidate.slug) ?? [];
    list.push(candidate);
    nonPokemonBySlug.set(candidate.slug, list);
  }

  for (const candidate of ordered) {
    if (!candidate.slug) {
      throw new ProjectionIdentityError(
        'missing_english_name',
        '缺少可信英文名称，无法生成卡牌标识。',
        [{ type: 'missing_required_data', message: '缺少可信英文名称，无法生成卡牌标识。' }],
      );
    }
    if (candidate.kind === 'pokemon') {
      const allocated = allocatePokemonCardId(candidate.slug, candidate.hashInput, occupied);
      occupied.add(allocated.cardId);
      result.set(candidate.key, allocated);
      continue;
    }
    const slugBucket = nonPokemonBySlug.get(candidate.slug) ?? [candidate];
    const slugInUse = occupied.has(candidate.slug) || occupiedSlugs.has(candidate.slug);
    const conflicting = slugBucket.length > 1 || slugInUse;
    if (conflicting && slugBucket.some(entry => entry.manualLabel == null)) {
      throw new ProjectionIdentityError(
        'manual_disambiguation_required',
        `卡牌名称“${candidate.slug}”对应多张不同卡牌，需要人工消歧。`,
        [{
          type:    'manual_decision_invalid',
          message: `卡牌名称“${candidate.slug}”对应多张不同卡牌，需要人工消歧。`,
        }],
      );
    }
    if (conflicting || candidate.manualLabel != null) {
      const allocated = allocatePokemonCardId(candidate.slug, candidate.hashInput, occupied);
      occupied.add(allocated.cardId);
      result.set(candidate.key, allocated);
      continue;
    }
    occupied.add(candidate.slug);
    result.set(candidate.key, { cardId: candidate.slug, retry: 0 });
  }

  return result;
}

/** Deterministically allocates cardIds for all new candidates while preserving existing IDs. */
export function allocateNewCardIds(
  candidates:      readonly NewCardCandidate[],
  existingCardIds: Iterable<string>,
  existingSlugs:   Iterable<string> = [],
): Map<string, AllocatedCardId> {
  return allocateCandidates(candidates, new Set(existingCardIds), new Set(existingSlugs));
}

/** Replays deterministic first allocation across all current cards for drift comparison. */
export function simulateCardIdAllocation(
  candidates: readonly NewCardCandidate[],
): Map<string, AllocatedCardId> {
  return allocateCandidates(candidates, new Set<string>(), new Set<string>());
}
