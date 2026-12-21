import type { PrintReference } from '@tcg-cards/model/pokemon/schema/print';
import { mainLocale, type MainLocale } from '@tcg-cards/model/pokemon/schema/basic';

/** Print fields needed to order versions and switch between languages. */
export interface PrintSelectionCandidate {
  set:            string;
  number:         string;
  lang:           string;
  releaseDate:    string | null;
  stamp:          string | null;
  rarity:         string | null;
  illustrationId: string | null;
}

/** Print carrying outgoing cross-language counterpart references. */
export interface PrintLocaleSource extends PrintSelectionCandidate {
  counterparts: readonly PrintReference[];
}

/** Filters accepted by the aggregate card detail query. */
export interface PrintSelectionInput {
  locale:  string;
  set?:    string;
  number?: string;
}

/** Locale codes in declared model order, used as the final fallback ordering. */
function localeSortIndex(locale: string): number {
  const index = mainLocale.options.indexOf(locale as MainLocale);
  return index === -1 ? mainLocale.options.length : index;
}

/** Compares strings by code point so ordering does not depend on the host locale. */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Returns a non-empty string or null so missing values sort consistently. */
function presentText(value: string | null | undefined): string | null {
  return value != null && value.length > 0 ? value : null;
}

/** Orders release dates newest first with missing dates last. */
function compareReleaseDateDesc(left: string | null, right: string | null): number {
  const leftDate = presentText(left);
  const rightDate = presentText(right);
  if (leftDate === rightDate) return 0;
  if (leftDate == null) return 1;
  if (rightDate == null) return -1;
  return compareText(rightDate, leftDate);
}

/** Orders print numbers by their leading natural number and then their raw suffix. */
export function comparePrintNumber(left: string, right: string): number {
  const leftMatch = left.match(/^(\d+)(.*)$/);
  const rightMatch = right.match(/^(\d+)(.*)$/);
  if (leftMatch && rightMatch) {
    const numeric = Number(leftMatch[1]) - Number(rightMatch[1]);
    if (numeric !== 0) return numeric;
    return compareText(leftMatch[2]!, rightMatch[2]!);
  }
  if (leftMatch) return -1;
  if (rightMatch) return 1;
  return compareText(left, right);
}

/** Whether a rarity label belongs to the ordinary common tier across regional vocabularies. */
export function isCommonRarity(rarity: string | null | undefined): boolean {
  if (rarity == null) return false;
  return rarity.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase() === 'common';
}

/** Whether a stamp marks a special edition rather than the ordinary print. */
function isStamped(stamp: string | null): boolean {
  return presentText(stamp) != null;
}

/** Orders prints for default selection: newer release, ordinary edition, common rarity, natural number, set ID. */
export function compareDefaultPrint(left: PrintSelectionCandidate, right: PrintSelectionCandidate): number {
  return compareReleaseDateDesc(left.releaseDate, right.releaseDate)
    || Number(isStamped(left.stamp)) - Number(isStamped(right.stamp))
    || Number(!isCommonRarity(left.rarity)) - Number(!isCommonRarity(right.rarity))
    || comparePrintNumber(left.number, right.number)
    || compareText(left.set, right.set)
    || localeSortIndex(left.lang) - localeSortIndex(right.lang);
}

/** Picks the highest-ranked print by default selection rules. */
function bestDefaultPrint<T extends PrintSelectionCandidate>(prints: readonly T[]): T | undefined {
  return [...prints].sort(compareDefaultPrint)[0];
}

/** Resolves the preferred language for a print, falling back to Japanese, English and other available locales. */
function selectPrintLanguage(requestedLocale: string, prints: readonly PrintSelectionCandidate[]): string | undefined {
  const available = new Set(prints.map(print => print.lang));
  for (const locale of [requestedLocale, 'ja', 'en']) {
    if (available.has(locale)) return locale;
  }

  const remaining = [...available].sort((left, right) =>
    localeSortIndex(left) - localeSortIndex(right) || compareText(left, right),
  );
  return remaining[0];
}

/** Selects the default print within the preferred or fallback language. */
export function selectDefaultPrint<T extends PrintSelectionCandidate>(
  prints: readonly T[],
  locale: string,
): T | undefined {
  if (prints.length === 0) return undefined;
  const language = selectPrintLanguage(locale, prints);
  if (language == null) return undefined;
  return bestDefaultPrint(prints.filter(print => print.lang === language));
}

/** Selects the print for a page query, narrowing by set and number when those locations exist. */
export function selectPrint<T extends PrintSelectionCandidate>(
  prints: readonly T[],
  input: PrintSelectionInput,
): T | undefined {
  if (prints.length === 0) return undefined;
  let filtered = prints;
  if (input.set != null) {
    const setMatches = filtered.filter(print => print.set === input.set);
    if (setMatches.length > 0) filtered = setMatches;
    else return selectDefaultPrint(prints, input.locale);
  }
  if (input.number != null) {
    const numberMatches = filtered.filter(print => print.number === input.number);
    if (numberMatches.length > 0) filtered = numberMatches;
    else return selectDefaultPrint(prints, input.locale);
  }
  return selectDefaultPrint(filtered, input.locale);
}

/** Selects the best target-language print by same location, counterpart direction, set, illustration and release. */
export function selectPrintForLocale<T extends PrintSelectionCandidate>(
  current: PrintLocaleSource,
  prints: readonly T[],
  targetLocale: string,
): T | undefined {
  if (prints.length === 0) return undefined;
  const language = selectPrintLanguage(targetLocale, prints);
  if (language == null) return undefined;
  const candidates = prints.filter(print => print.lang === language);

  const sameLocation = candidates.filter(print => print.set === current.set && print.number === current.number);
  if (sameLocation.length > 0) return bestDefaultPrint(sameLocation);

  // Counterparts are directed from the currently selected print; reverse references do not match.
  const counterparts = candidates.filter(candidate => current.counterparts.some(reference =>
    reference.set === candidate.set
    && reference.number === candidate.number
    && reference.lang === candidate.lang,
  ));
  if (counterparts.length > 0) return bestDefaultPrint(counterparts);

  const sameSet = candidates.filter(print => print.set === current.set);
  if (sameSet.length > 0) return bestDefaultPrint(sameSet);

  const illustrationId = presentText(current.illustrationId);
  if (illustrationId != null) {
    const sameIllustration = candidates.filter(print => print.illustrationId === illustrationId);
    if (sameIllustration.length > 0) return bestDefaultPrint(sameIllustration);
  }

  return bestDefaultPrint(candidates);
}
