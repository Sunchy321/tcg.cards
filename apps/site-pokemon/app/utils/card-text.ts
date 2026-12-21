import type { Locale } from '@tcg-cards/model/pokemon/schema/basic';
import type {
  Card,
  CardKind,
  Modifier,
  MoveLocalization,
  RuleText,
} from '@tcg-cards/model/pokemon/schema/card';
import type { PrintedText, PrintSpecies } from '@tcg-cards/model/pokemon/schema/print';
import type { SpeciesDetail } from '@tcg-cards/model/pokemon/detail';
import { isNoCostToken } from './card-symbol';

/** Which wording and values the middle column renders. */
export type CardTextMode = 'standard' | 'printed';

/** One ability or attack with its localized wording. */
export interface CardMoveView {
  label: string | null;
  name:  string;
  text:  string | null;
}

/** One attack including its cost symbols and printed damage. */
export interface CardAttackView extends CardMoveView {
  cost:   string[];
  damage: string | null;
}

/** One rule box shown under the card text. */
export interface CardRuleView {
  label: string | null;
  text:  string;
}

/** Field data for the middle column in the selected text mode. */
export interface CardTextView {
  mode:        CardTextMode;
  name:        string;
  lang:        Locale | null;
  kind:        CardKind;
  subtype:     string | null;
  markers:     string[];
  stage:       string | null;
  level:       number | null;
  hp:          number | null;
  types:       string[];
  evolvesFrom: string | null;
  abilities:   CardMoveView[];
  attacks:     CardAttackView[];
  effect:      string[];
  rules:       CardRuleView[];
  weakness:    Modifier[];
  resistance:  Modifier[];
  retreat:     number | null;
  flavor:      string | null;
}

/** Minimal aggregate detail fields needed to build the card text view. */
export interface CardTextSource {
  card: Pick<Card, 'cardId' | 'kind' | 'subtype' | 'markers' | 'stage' | 'level'
  | 'hp' | 'types' | 'abilities' | 'attacks' | 'weakness' | 'resistance' | 'retreat'>;
  localization: {
    locale:      Locale;
    name:        string;
    evolvesFrom: string | null;
    abilities:   MoveLocalization[];
    attacks:     MoveLocalization[];
    effect:      string[];
    rules:       RuleText[];
  } | null;
  print: {
    lang:        Locale;
    printedText: PrintedText | null;
  };
}

/** One Pokédex row shown at the bottom of the middle column. */
export interface PokedexEntry {
  dex:       number;
  name:      string;
  category:  string;
  formNames: string[];
}

/** Returns a non-empty string or null so missing wording renders as absent. */
function presentText(value: string | null | undefined): string | null {
  return value != null && value.length > 0 ? value : null;
}

/** Combines standard card values with their localized wording by index. */
function mergeStandardMoves(
  cardMoves: readonly { label?: string | null }[],
  localized: readonly MoveLocalization[] | undefined,
): CardMoveView[] {
  const count = Math.max(cardMoves.length, localized?.length ?? 0);
  const result: CardMoveView[] = [];
  for (let index = 0; index < count; index++) {
    const meta = cardMoves[index];
    const entry = localized?.[index];
    const label = meta?.label ?? null;
    const name = entry?.name ?? '';
    const text = entry?.text ?? null;
    if (label == null && name.length === 0 && presentText(text) == null) continue;
    result.push({ label, name, text });
  }
  return result;
}

/** Removes no-cost markers while keeping energy, plus and other cost tokens. */
function presentCost(cost: readonly string[]): string[] {
  return cost.filter(token => !isNoCostToken(token));
}

/** Combines standard attack values with their localized wording by index. */
function mergeStandardAttacks(
  cardAttacks: readonly { label?: string | null, cost?: string[], damage?: string | null }[],
  localized: readonly MoveLocalization[] | undefined,
): CardAttackView[] {
  const count = Math.max(cardAttacks.length, localized?.length ?? 0);
  const result: CardAttackView[] = [];
  for (let index = 0; index < count; index++) {
    const meta = cardAttacks[index];
    const entry = localized?.[index];
    const label = meta?.label ?? null;
    const name = entry?.name ?? '';
    const text = entry?.text ?? null;
    const cost = presentCost(meta?.cost ?? []);
    const damage = presentText(meta?.damage);
    if (
      label == null
      && name.length === 0
      && presentText(text) == null
      && cost.length === 0
      && damage == null
    ) {
      continue;
    }
    result.push({ label, name, text, cost, damage });
  }
  return result;
}

/** Keeps only rule boxes that carry a label or body text. */
function presentRules(rules: readonly RuleText[]): CardRuleView[] {
  return rules
    .map(rule => ({ label: rule.label, text: rule.text }))
    .filter(rule => presentText(rule.label) != null || rule.text.length > 0);
}

/** Keeps non-empty effect lines. */
function presentLines(lines: readonly string[]): string[] {
  return lines.filter(line => line.length > 0);
}

/** Builds the middle-column view from the standard or printed card wording. */
export function buildCardTextView(
  source: CardTextSource,
  mode: CardTextMode,
): CardTextView {
  const printed = mode === 'printed' ? source.print.printedText : null;
  const localization = source.localization;
  if (printed != null) {
    return {
      mode:        'printed',
      name:        presentText(printed.name) ?? source.card.cardId,
      lang:        source.print.lang,
      kind:        printed.kind,
      subtype:     printed.subtype,
      markers:     printed.markers,
      stage:       printed.stage,
      level:       printed.level ?? null,
      hp:          printed.hp,
      types:       printed.types,
      evolvesFrom: printed.evolvesFrom,
      abilities:   printed.abilities
        .filter(ability =>
          presentText(ability.label) != null
          || ability.name.length > 0
          || presentText(ability.text) != null)
        .map(ability => ({
          label: ability.label,
          name:  ability.name,
          text:  ability.text ?? null,
        })),
      attacks: printed.attacks
        .filter(attack =>
          presentText(attack.label) != null
          || attack.name.length > 0
          || presentText(attack.text) != null
          || attack.cost.length > 0
          || presentText(attack.damage) != null)
        .map(attack => ({
          label:  attack.label,
          name:   attack.name,
          text:   attack.text ?? null,
          cost:   presentCost(attack.cost),
          damage: presentText(attack.damage),
        })),
      effect:     presentLines(printed.effect),
      rules:      presentRules(printed.rules),
      weakness:   printed.weakness,
      resistance: printed.resistance,
      // Retreat cost applies to Pokémon cards; trainer and energy fallback values stay hidden.
      retreat:    printed.kind === 'pokemon' ? printed.retreat : null,
      flavor:     presentText(printed.flavor),
    };
  }

  const card = source.card;
  return {
    mode:        'standard',
    name:        presentText(localization?.name) ?? card.cardId,
    lang:        localization?.locale ?? null,
    kind:        card.kind,
    subtype:     card.subtype,
    markers:     card.markers,
    stage:       card.stage,
    level:       card.level,
    hp:          card.hp,
    types:       card.types,
    evolvesFrom: localization?.evolvesFrom ?? null,
    abilities:   mergeStandardMoves(card.abilities, localization?.abilities),
    attacks:     mergeStandardAttacks(card.attacks, localization?.attacks),
    effect:      presentLines(localization?.effect ?? []),
    rules:       presentRules(localization?.rules ?? []),
    weakness:    card.weakness,
    resistance:  card.resistance,
    // Retreat cost applies to Pokémon cards; trainer and energy fallback values stay hidden.
    retreat:     card.kind === 'pokemon' ? card.retreat : null,
    flavor:      presentText(source.print.printedText?.flavor),
  };
}

/** Whether the current print supplies a printed text block that can be selected. */
export function hasPrintedText(source: Pick<CardTextSource, 'print'>): boolean {
  return source.print.printedText != null;
}

/** Builds localized Pokédex rows for the species and forms referenced by one print. */
export function buildPokedexEntries(
  species: readonly SpeciesDetail[],
  references: readonly PrintSpecies[],
  preferredLocales: readonly string[],
): PokedexEntry[] {
  const entries: PokedexEntry[] = [];
  for (const item of species) {
    const name = preferredLocales
      .map(locale => item.localization.find(localization => localization.locale === locale)?.name)
      .find(candidate => candidate != null && candidate.length > 0)
      ?? item.name;
    const formIds = references.find(reference => reference.id === item.dex)?.forms ?? [];
    const formNames = item.forms
      .filter(form => formIds.includes(form.id))
      .map(form => form.name)
      .filter(formName => formName.length > 0 && formName !== name);
    entries.push({
      dex:      item.dex,
      name,
      category: item.category,
      formNames,
    });
  }
  return entries;
}
