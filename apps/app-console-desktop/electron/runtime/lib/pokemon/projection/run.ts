import { and, desc, eq, inArray, notInArray } from 'drizzle-orm';

import {
  Card,
  CardAmbitDecision,
  CardContentCorrection,
  CardIdentityBaseline,
  CardIdentityDecision,
  CardIdentityDriftEvent,
  CardIdentityHistory,
  CardLocalization,
  CardIdentityAllocation,
  CardProjectionChangeHistory,
  CardProjectionRun,
  CardRuleConflict,
  CardSourceMapping,
  CardCorpusCard,
  CardCorpusCounterpart,
  CardCorpusFamily,
  CardCorpusMoved,
  CardCorpusPaintingMember,
  CardCorpusPlay,
  CardCorpusPlayMember,
  CardCorpusSet,
  CardCorpusSpecies,
  CardCorpusText,
  Print as PokemonPrint,
  Set as PokemonSet,
  SetLocalization as PokemonSetLocalization,
  Species as PokemonSpecies,
  SpeciesForm as PokemonSpeciesForm,
  SpeciesLocalization as PokemonSpeciesLocalization,
} from '@tcg-cards/db/schema/local/pokemon';
import type { LocalDb } from '../../local-db';
import { canonicalJson } from '../cardcorpus/canonical';
import { syncCardImageCatalog } from '../card-image/catalog';
import { syncPrintImageResources } from '../card-image/print-resources';
import type {
  PokemonProjectionCounts,
  PokemonProjectionDriftSummary,
  PokemonProjectionHistoryTask,
  PokemonProjectionResult,
} from '@tcg-cards/model/pokemon/projection';

import {
  analyzeBaselineDrift,
  buildDriftSummary,
  computeDriftFingerprint,
  driftEventsFromIssues,
  type BaselineDriftResult,
  type DriftEventInput,
  type IdentityBaselineSnapshot,
} from './drift';
import { ProjectionIdentityError } from './identity';
import {
  createPokemonProjectionProgress,
  type PokemonProjectionProgress,
} from '../../../../../shared/pokemon-projection-progress';
import {
  computeProjection,
  type DesiredCard,
  type DesiredCardLocalization,
  type DesiredPrint,
  type DesiredRuleConflict,
  type DesiredSet,
  type DesiredSetLocalization,
  type DesiredSpecies,
  type DesiredSpeciesForm,
  type DesiredSpeciesLocalization,
  type ProjectionComputation,
  type ProjectionExistingIdentity,
  type ProjectionExistingMapping,
  type ProjectionSourceAmbitDecision,
  type ProjectionSourceCard,
  type ProjectionSourceCounterpart,
  type ProjectionSourceCorrection,
  type ProjectionSourceDecision,
  type ProjectionSourceFamily,
  type ProjectionSourceMoved,
  type ProjectionSourcePaintingMember,
  type ProjectionSourcePlay,
  type ProjectionSourcePlayMember,
  type ProjectionSourceSet,
  type ProjectionSourceSpecies,
  type ProjectionSourceTextRow,
} from './project';

/** Drizzle transaction or database shape shared by projection reads and writes. */
type TransactionDb = Parameters<Parameters<LocalDb['transaction']>[0]>[0];
type DbExecutor = LocalDb | TransactionDb;
type LoadProgress = (done: number, total: number) => void;

/** Inputs required to execute one Pokémon projection task. */
export interface PokemonProjectionRunOptions {
  db:          LocalDb;
  taskRunId:   string;
  dryRun:      boolean;
  onProgress?: (update: PokemonProjectionProgress) => Promise<void> | void;
}

const batchSize = 500;
const sourceTableCount = 10;
const stateTableCount = 6;
const domainTableCount = 10;
const diffSectionCount = 10;

/** Splits rows into bounded insert batches. */
function batches<T>(rows: readonly T[], size = batchSize): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    result.push(rows.slice(index, index + size));
  }
  return result;
}

/** Reads all current source rows needed by the projection. */
export async function loadSourceRows(executor: DbExecutor, onProgress?: LoadProgress): Promise<{
  cards:           ProjectionSourceCard[];
  texts:           ProjectionSourceTextRow[];
  sets:            ProjectionSourceSet[];
  species:         ProjectionSourceSpecies[];
  families:        ProjectionSourceFamily[];
  plays:           ProjectionSourcePlay[];
  playMembers:     ProjectionSourcePlayMember[];
  paintingMembers: ProjectionSourcePaintingMember[];
  counterparts:    ProjectionSourceCounterpart[];
  moved:           ProjectionSourceMoved[];
}> {
  let done = 0;
  const track = <T>(query: PromiseLike<T>): Promise<T> => Promise.resolve(query).then(result => {
    done += 1;
    onProgress?.(done, sourceTableCount);
    return result;
  });
  const [
    cards,
    texts,
    sets,
    species,
    families,
    plays,
    playMembers,
    paintingMembers,
    counterparts,
    moved,
  ] = await Promise.all([
    track(executor.select({
      setId:       CardCorpusCard.setId,
      cardId:      CardCorpusCard.cardId,
      language:    CardCorpusCard.language,
      name:        CardCorpusCard.name,
      englishName: CardCorpusCard.englishName,
      cardType:    CardCorpusCard.cardType,
      data:        CardCorpusCard.data,
    }).from(CardCorpusCard)),
    track(executor.select({
      setId:  CardCorpusText.setId,
      cardId: CardCorpusText.cardId,
      data:   CardCorpusText.data,
    }).from(CardCorpusText)),
    track(executor.select({
      setId:       CardCorpusSet.setId,
      language:    CardCorpusSet.language,
      name:        CardCorpusSet.name,
      englishName: CardCorpusSet.englishName,
      code:        CardCorpusSet.code,
      data:        CardCorpusSet.data,
    }).from(CardCorpusSet)),
    track(executor.select({
      dex:        CardCorpusSpecies.dex,
      name:       CardCorpusSpecies.name,
      generation: CardCorpusSpecies.generation,
      familyId:   CardCorpusSpecies.familyId,
      data:       CardCorpusSpecies.data,
    }).from(CardCorpusSpecies)),
    track(executor.select({
      familyId: CardCorpusFamily.familyId,
      data:     CardCorpusFamily.data,
    }).from(CardCorpusFamily)),
    track(executor.select({
      playId: CardCorpusPlay.playId,
      name:   CardCorpusPlay.name,
    }).from(CardCorpusPlay)),
    track(executor.select({
      playId: CardCorpusPlayMember.playId,
      setId:  CardCorpusPlayMember.setId,
      cardId: CardCorpusPlayMember.cardId,
      basis:  CardCorpusPlayMember.basis,
    }).from(CardCorpusPlayMember)),
    track(executor.select({
      paintingId: CardCorpusPaintingMember.paintingId,
      groupIndex: CardCorpusPaintingMember.groupIndex,
      setId:      CardCorpusPaintingMember.setId,
      cardId:     CardCorpusPaintingMember.cardId,
    }).from(CardCorpusPaintingMember)),
    track(executor.select({
      setId:        CardCorpusCounterpart.setId,
      cardId:       CardCorpusCounterpart.cardId,
      targetSetId:  CardCorpusCounterpart.targetSetId,
      targetCardId: CardCorpusCounterpart.targetCardId,
    }).from(CardCorpusCounterpart)),
    track(executor.select({
      kind:            CardCorpusMoved.kind,
      setId:           CardCorpusMoved.setId,
      cardId:          CardCorpusMoved.cardId,
      addressId:       CardCorpusMoved.addressId,
      declaration:     CardCorpusMoved.declaration,
      targetKind:      CardCorpusMoved.targetKind,
      targetSetId:     CardCorpusMoved.targetSetId,
      targetCardId:    CardCorpusMoved.targetCardId,
      targetAddressId: CardCorpusMoved.targetAddressId,
      targets:         CardCorpusMoved.targets,
    }).from(CardCorpusMoved)),
  ]);
  return { cards, texts, sets, species, families, plays, playMembers, paintingMembers, counterparts, moved };
}

/** Reads persisted source mappings, first-allocation identities, manual decisions, corrections and baselines. */
export async function loadProjectionState(executor: DbExecutor, onProgress?: LoadProgress): Promise<{
  mappings:       ProjectionExistingMapping[];
  identities:     ProjectionExistingIdentity[];
  decisions:      ProjectionSourceDecision[];
  ambitDecisions: ProjectionSourceAmbitDecision[];
  corrections:    ProjectionSourceCorrection[];
  baselines:      Array<typeof CardIdentityBaseline.$inferSelect>;
}> {
  let done = 0;
  const track = <T>(query: PromiseLike<T>): Promise<T> => Promise.resolve(query).then(result => {
    done += 1;
    onProgress?.(done, stateTableCount);
    return result;
  });
  const [mappings, identities, decisions, ambitDecisions, corrections, baselines] = await Promise.all([
    track(executor.select({
      sourceSetId:  CardSourceMapping.sourceSetId,
      sourceCardId: CardSourceMapping.sourceCardId,
      cardId:       CardSourceMapping.cardId,
      active:       CardSourceMapping.active,
    }).from(CardSourceMapping)),
    track(executor.select({
      cardId:               CardIdentityAllocation.cardId,
      slug:                 CardIdentityAllocation.slug,
      kind:                 CardIdentityAllocation.kind,
      hashInput:            CardIdentityAllocation.hashInput,
      representativeSetId:  CardIdentityAllocation.representativeSetId,
      representativeCardId: CardIdentityAllocation.representativeCardId,
      sourceKeys:           CardIdentityAllocation.sourceKeys,
    }).from(CardIdentityAllocation)),
    track(executor.select({
      id:         CardIdentityDecision.id,
      kind:       CardIdentityDecision.kind,
      sourceKeys: CardIdentityDecision.sourceKeys,
      value:      CardIdentityDecision.value,
      targetKey:  CardIdentityDecision.targetKey,
      enabled:    CardIdentityDecision.enabled,
      note:       CardIdentityDecision.note,
    }).from(CardIdentityDecision)),
    track(executor.select({
      id:         CardAmbitDecision.id,
      cardId:     CardAmbitDecision.cardId,
      sourceKeys: CardAmbitDecision.sourceKeys,
      value:      CardAmbitDecision.value,
      enabled:    CardAmbitDecision.enabled,
      note:       CardAmbitDecision.note,
    }).from(CardAmbitDecision)),
    track(executor.select({
      id:           CardContentCorrection.id,
      sourceSetId:  CardContentCorrection.sourceSetId,
      sourceCardId: CardContentCorrection.sourceCardId,
      field:        CardContentCorrection.field,
      value:        CardContentCorrection.value,
      enabled:      CardContentCorrection.enabled,
    }).from(CardContentCorrection)),
    track(executor.select().from(CardIdentityBaseline)),
  ]);
  return {
    mappings,
    identities,
    decisions,
    ambitDecisions,
    corrections: corrections.map(row => ({
      ...row,
      field: row.field as ProjectionSourceCorrection['field'],
    })),
    baselines,
  };
}

/** Reads all current domain rows, including soft-deleted ones needed for restoration. */
async function loadDomainRows(executor: DbExecutor, onProgress?: LoadProgress): Promise<{
  cards:                Array<typeof Card.$inferSelect>;
  localizations:        Array<typeof CardLocalization.$inferSelect>;
  prints:               Array<typeof PokemonPrint.$inferSelect>;
  mappings:             Array<typeof CardSourceMapping.$inferSelect>;
  sets:                 Array<typeof PokemonSet.$inferSelect>;
  setLocalizations:     Array<typeof PokemonSetLocalization.$inferSelect>;
  species:              Array<typeof PokemonSpecies.$inferSelect>;
  speciesForms:         Array<typeof PokemonSpeciesForm.$inferSelect>;
  speciesLocalizations: Array<typeof PokemonSpeciesLocalization.$inferSelect>;
  ruleConflicts:        Array<typeof CardRuleConflict.$inferSelect>;
}> {
  let done = 0;
  const track = <T>(query: PromiseLike<T>): Promise<T> => Promise.resolve(query).then(result => {
    done += 1;
    onProgress?.(done, domainTableCount);
    return result;
  });
  const [
    cards,
    localizations,
    prints,
    mappings,
    sets,
    setLocalizations,
    species,
    speciesForms,
    speciesLocalizations,
    ruleConflicts,
  ] = await Promise.all([
    track(executor.select().from(Card)),
    track(executor.select().from(CardLocalization)),
    track(executor.select().from(PokemonPrint)),
    track(executor.select().from(CardSourceMapping)),
    track(executor.select().from(PokemonSet)),
    track(executor.select().from(PokemonSetLocalization)),
    track(executor.select().from(PokemonSpecies)),
    track(executor.select().from(PokemonSpeciesForm)),
    track(executor.select().from(PokemonSpeciesLocalization)),
    track(executor.select().from(CardRuleConflict)),
  ]);
  return {
    cards,
    localizations,
    prints,
    mappings,
    sets,
    setLocalizations,
    species,
    speciesForms,
    speciesLocalizations,
    ruleConflicts,
  };
}

/** Extracts the comparable content fields of an existing Card row. */
function existingCardContent(row: typeof Card.$inferSelect): DesiredCard {
  return {
    cardId:     row.cardId,
    ambit:      row.ambit as DesiredCard['ambit'],
    kind:       row.kind,
    subtype:    row.subtype,
    markers:    row.markers,
    stage:      row.stage,
    level:      row.level,
    hp:         row.hp,
    types:      row.types,
    abilities:  row.abilities,
    attacks:    row.attacks,
    weakness:   row.weakness,
    resistance: row.resistance,
    retreat:    row.retreat,
  };
}

/** Extracts the comparable content fields of an existing CardLocalization row. */
function existingLocalizationContent(row: typeof CardLocalization.$inferSelect): DesiredCardLocalization {
  return {
    cardId:      row.cardId,
    locale:      row.locale,
    name:        row.name,
    rubyName:    row.rubyName,
    evolvesFrom: row.evolvesFrom,
    abilities:   row.abilities,
    attacks:     row.attacks,
    effect:      row.effect,
    rules:       row.rules,
  };
}

/** Localization primary key string used by in-memory diff maps. */
function localizationKey(cardId: string, locale: string): string {
  return `${cardId}\u0000${locale}`;
}

/** Extracts the comparable content fields of an existing Print row. */
function existingPrintContent(row: typeof PokemonPrint.$inferSelect): DesiredPrint {
  return {
    cardId:         row.cardId,
    set:            row.set,
    number:         row.number,
    lang:           row.lang as DesiredPrint['lang'],
    releaseDate:    row.releaseDate,
    rarity:         row.rarity,
    regulationMark: row.regulationMark,
    stamp:          row.stamp,
    edition:        row.edition,
    editionMark:    row.editionMark,
    material:       row.material,
    errorState:     row.errorState,
    serialCode:     row.serialCode,
    printRun:       row.printRun,
    eReaderStrip:   row.eReaderStrip,
    artists:        row.artists,
    illustrationId: row.illustrationId,
    species:        row.species,
    printedText:    row.printedText,
    counterparts:   row.counterparts,
    finishes:       row.finishes,
    image:          row.image,
    finishImages:   row.finishImages,
    pieceGroupId:   row.pieceGroupId,
    pieceFormat:    row.pieceFormat,
    piecePosition:  row.piecePosition,
  };
}

/** Print primary key string used by in-memory diff maps. */
function printKey(cardId: string, set: string, number: string, lang: string): string {
  return [cardId, set, number, lang].join('\u0000');
}

/** Extracts the comparable content fields of an existing rule-conflict row. */
function existingRuleConflictContent(row: typeof CardRuleConflict.$inferSelect): DesiredRuleConflict {
  return {
    cardId:            row.cardId,
    field:             row.field,
    chosenValue:       row.chosenValue ?? null,
    chosenSource:      row.chosenSource,
    conflictingValues: row.conflictingValues,
  };
}

/** Extracts the comparable content fields of an existing Set row. */
function existingSetContent(row: typeof PokemonSet.$inferSelect): DesiredSet {
  return {
    setId:       row.setId,
    code:        row.code,
    type:        row.type,
    name:        row.name,
    printedSize: row.printedSize,
    releaseDate: row.releaseDate,
    langs:       row.langs as DesiredSet['langs'],
    boosters:    row.boosters,
  };
}

/** Extracts the comparable content fields of an existing SetLocalization row. */
function existingSetLocalizationContent(row: typeof PokemonSetLocalization.$inferSelect): DesiredSetLocalization {
  return {
    setId: row.setId,
    lang:  row.lang as DesiredSetLocalization['lang'],
    name:  row.name,
  };
}

/** Extracts the comparable content fields of an existing Species row. */
function existingSpeciesContent(row: typeof PokemonSpecies.$inferSelect): DesiredSpecies {
  return {
    dex:        row.dex,
    name:       row.name,
    generation: row.generation,
    category:   row.category,
    family:     row.family,
    types:      row.types,
  };
}

/** Extracts the comparable content fields of an existing SpeciesForm row. */
function existingSpeciesFormContent(row: typeof PokemonSpeciesForm.$inferSelect): DesiredSpeciesForm {
  return {
    dex:        row.dex,
    id:         row.id,
    name:       row.name,
    category:   row.category,
    generation: row.generation,
  };
}

/** Extracts the comparable content fields of an existing SpeciesLocalization row. */
function existingSpeciesLocalizationContent(
  row: typeof PokemonSpeciesLocalization.$inferSelect,
): DesiredSpeciesLocalization {
  return {
    dex:    row.dex,
    locale: row.locale as DesiredSpeciesLocalization['locale'],
    name:   row.name,
  };
}

/** Error carrying a structured drift report when a formal run is blocked. */
export class ProjectionDriftBlockedError extends Error {
  constructor(
    message: string,
    readonly result: PokemonProjectionResult,
    readonly events: DriftEventInput[],
  ) {
    super(message);
    this.name = 'ProjectionDriftBlockedError';
  }
}

/** Serializes one identity snapshot for history detail storage. */
function baselineSnapshotDetail(snapshot: IdentityBaselineSnapshot): Record<string, unknown> {
  return {
    cardId:          snapshot.cardId,
    slug:            snapshot.slug,
    kind:            snapshot.kind,
    hashInput:       snapshot.hashInput,
    representative:  snapshot.representative,
    sourceKeys:      snapshot.sourceKeys,
    allocationRetry: snapshot.allocationRetry,
  };
}

/** Difference plan between computed desired rows and current database rows. */
interface ProjectionDiff {
  cardCounts:            PokemonProjectionCounts;
  localizationCounts:    PokemonProjectionCounts;
  cardsToInsert:         DesiredCard[];
  cardsToUpdate:         DesiredCard[];
  cardIdsToDelete:       string[];
  localizationsToInsert: DesiredCardLocalization[];
  localizationsToUpdate: DesiredCardLocalization[];
  localizationsToDelete: Array<{ cardId: string, locale: DesiredCardLocalization['locale'] }>;

  printCounts:       PokemonProjectionCounts;
  printsToInsert:    DesiredPrint[];
  printsToUpdate:    DesiredPrint[];
  printKeysToDelete: Array<{ cardId: string, set: string, number: string, lang: DesiredPrint['lang'] }>;

  mappingsToInsert:         Array<typeof CardSourceMapping.$inferInsert>;
  mappingsToUpdate:         Array<{ sourceSetId: string, sourceCardId: string, cardId: string, active: boolean }>;
  ruleConflictsToInsert:    DesiredRuleConflict[];
  ruleConflictsToUpdate:    DesiredRuleConflict[];
  ruleConflictKeysToDelete: Array<{ cardId: string, field: string }>;

  setCounts:                PokemonProjectionCounts;
  setLocalizationCounts:    PokemonProjectionCounts;
  setsToInsert:             DesiredSet[];
  setsToUpdate:             DesiredSet[];
  setIdsToDelete:           string[];
  setLocalizationsToInsert: DesiredSetLocalization[];
  setLocalizationsToUpdate: DesiredSetLocalization[];
  setLocalizationsToDelete: Array<{ setId: string, lang: DesiredSetLocalization['lang'] }>;

  speciesCounts:                PokemonProjectionCounts;
  speciesFormCounts:            PokemonProjectionCounts;
  speciesLocalizationCounts:    PokemonProjectionCounts;
  speciesToInsert:              DesiredSpecies[];
  speciesToUpdate:              DesiredSpecies[];
  speciesDexesToDelete:         number[];
  speciesFormsToInsert:         DesiredSpeciesForm[];
  speciesFormsToUpdate:         DesiredSpeciesForm[];
  speciesFormsToDelete:         Array<{ dex: number, id: string }>;
  speciesLocalizationsToInsert: DesiredSpeciesLocalization[];
  speciesLocalizationsToUpdate: DesiredSpeciesLocalization[];
  speciesLocalizationsToDelete: Array<{ dex: number, locale: DesiredSpeciesLocalization['locale'] }>;
}

/** Computes only-changed-row mutations and counts for one projection. */
function buildDiff(
  computed: ProjectionComputation,
  current: {
    cards:                Array<typeof Card.$inferSelect>;
    localizations:        Array<typeof CardLocalization.$inferSelect>;
    prints:               Array<typeof PokemonPrint.$inferSelect>;
    mappings:             Array<typeof CardSourceMapping.$inferSelect>;
    sets:                 Array<typeof PokemonSet.$inferSelect>;
    setLocalizations:     Array<typeof PokemonSetLocalization.$inferSelect>;
    species:              Array<typeof PokemonSpecies.$inferSelect>;
    speciesForms:         Array<typeof PokemonSpeciesForm.$inferSelect>;
    speciesLocalizations: Array<typeof PokemonSpeciesLocalization.$inferSelect>;
    ruleConflicts:        Array<typeof CardRuleConflict.$inferSelect>;
  },
  onProgress?: LoadProgress,
): ProjectionDiff {
  let progressDone = 0;
  const reportSection = () => {
    progressDone += 1;
    onProgress?.(progressDone, diffSectionCount);
  };
  const cardCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const cardsToInsert: DesiredCard[] = [];
  const cardsToUpdate: DesiredCard[] = [];
  const cardIdsToDelete: string[] = [];
  const existingCards = new Map(current.cards.map(row => [row.cardId, row]));
  const desiredCardIds = new Set(computed.cards.map(card => card.cardId));
  for (const card of computed.cards) {
    const existing = existingCards.get(card.cardId);
    if (!existing) {
      cardsToInsert.push(card);
      cardCounts.inserted++;
    } else if (existing.deletedAt != null || canonicalJson(existingCardContent(existing)) !== canonicalJson(card)) {
      cardsToUpdate.push(card);
      cardCounts.updated++;
    } else {
      cardCounts.unchanged++;
    }
  }
  for (const existing of current.cards) {
    if (desiredCardIds.has(existing.cardId)) continue;
    if (existing.deletedAt == null) {
      cardIdsToDelete.push(existing.cardId);
      cardCounts.deleted++;
    }
  }
  reportSection();

  const localizationCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const localizationsToInsert: DesiredCardLocalization[] = [];
  const localizationsToUpdate: DesiredCardLocalization[] = [];
  const localizationsToDelete: Array<{ cardId: string, locale: DesiredCardLocalization['locale'] }> = [];
  const existingLocalizations = new Map(
    current.localizations.map(row => [localizationKey(row.cardId, row.locale), row]),
  );
  const desiredLocalizationKeys = new Set<string>();
  for (const localization of computed.localizations) {
    const key = localizationKey(localization.cardId, localization.locale);
    desiredLocalizationKeys.add(key);
    const existing = existingLocalizations.get(key);
    if (!existing) {
      localizationsToInsert.push(localization);
      localizationCounts.inserted++;
    } else if (existing.deletedAt != null
      || canonicalJson(existingLocalizationContent(existing)) !== canonicalJson(localization)) {
      localizationsToUpdate.push(localization);
      localizationCounts.updated++;
    } else {
      localizationCounts.unchanged++;
    }
  }
  for (const existing of current.localizations) {
    if (desiredLocalizationKeys.has(localizationKey(existing.cardId, existing.locale))) continue;
    if (existing.deletedAt == null) {
      localizationsToDelete.push({ cardId: existing.cardId, locale: existing.locale });
      localizationCounts.deleted++;
    }
  }
  reportSection();

  const printCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const printsToInsert: DesiredPrint[] = [];
  const printsToUpdate: DesiredPrint[] = [];
  const printKeysToDelete: ProjectionDiff['printKeysToDelete'] = [];
  const existingPrints = new Map(
    current.prints.map(row => [printKey(row.cardId, row.set, row.number, row.lang), row]),
  );
  const desiredPrintKeys = new Set<string>();
  for (const print of computed.prints) {
    const key = printKey(print.cardId, print.set, print.number, print.lang);
    desiredPrintKeys.add(key);
    const existing = existingPrints.get(key);
    if (!existing) {
      printsToInsert.push(print);
      printCounts.inserted++;
    } else if (existing.deletedAt != null
      || canonicalJson(existingPrintContent(existing)) !== canonicalJson(print)) {
      printsToUpdate.push(print);
      printCounts.updated++;
    } else {
      printCounts.unchanged++;
    }
  }
  for (const existing of current.prints) {
    if (desiredPrintKeys.has(printKey(existing.cardId, existing.set, existing.number, existing.lang))) continue;
    if (existing.deletedAt == null) {
      printKeysToDelete.push({
        cardId: existing.cardId,
        set:    existing.set,
        number: existing.number,
        lang:   existing.lang as DesiredPrint['lang'],
      });
      printCounts.deleted++;
    }
  }
  reportSection();

  const mappingsToInsert: ProjectionDiff['mappingsToInsert'] = [];
  const mappingsToUpdate: ProjectionDiff['mappingsToUpdate'] = [];
  const existingMappings = new Map(
    current.mappings.map(row => [`${row.sourceSetId}\u0000${row.sourceCardId}`, row]),
  );
  const desiredMappingKeys = new Set<string>();
  for (const mapping of computed.mappings) {
    const key = `${mapping.sourceSetId}\u0000${mapping.sourceCardId}`;
    desiredMappingKeys.add(key);
    const existing = existingMappings.get(key);
    if (!existing) {
      mappingsToInsert.push({ ...mapping, active: true });
    } else if (existing.cardId !== mapping.cardId || !existing.active) {
      mappingsToUpdate.push({ ...mapping, active: true });
    }
  }
  for (const existing of current.mappings) {
    const key = `${existing.sourceSetId}\u0000${existing.sourceCardId}`;
    if (desiredMappingKeys.has(key)) continue;
    if (existing.active) {
      mappingsToUpdate.push({
        sourceSetId:  existing.sourceSetId,
        sourceCardId: existing.sourceCardId,
        cardId:       existing.cardId,
        active:       false,
      });
    }
  }
  reportSection();

  const ruleConflictsToInsert: DesiredRuleConflict[] = [];
  const ruleConflictsToUpdate: DesiredRuleConflict[] = [];
  const ruleConflictKeysToDelete: ProjectionDiff['ruleConflictKeysToDelete'] = [];
  const existingRuleConflicts = new Map(
    current.ruleConflicts.map(row => [`${row.cardId}\u0000${row.field}`, row]),
  );
  const desiredRuleConflictKeys = new Set<string>();
  for (const conflict of computed.ruleConflicts) {
    const key = `${conflict.cardId}\u0000${conflict.field}`;
    desiredRuleConflictKeys.add(key);
    const existing = existingRuleConflicts.get(key);
    if (!existing) {
      ruleConflictsToInsert.push(conflict);
    } else if (existing.deletedAt != null
      || canonicalJson(existingRuleConflictContent(existing)) !== canonicalJson(conflict)) {
      ruleConflictsToUpdate.push(conflict);
    }
  }
  for (const existing of current.ruleConflicts) {
    if (desiredRuleConflictKeys.has(`${existing.cardId}\u0000${existing.field}`)) continue;
    if (existing.deletedAt == null) {
      ruleConflictKeysToDelete.push({ cardId: existing.cardId, field: existing.field });
    }
  }
  reportSection();

  const setCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const setsToInsert: DesiredSet[] = [];
  const setsToUpdate: DesiredSet[] = [];
  const setIdsToDelete: string[] = [];
  const existingSets = new Map(current.sets.map(row => [row.setId, row]));
  const desiredSetIds = new Set(computed.sets.map(set => set.setId));
  for (const set of computed.sets) {
    const existing = existingSets.get(set.setId);
    if (!existing) {
      setsToInsert.push(set);
      setCounts.inserted++;
    } else if (existing.deletedAt != null || canonicalJson(existingSetContent(existing)) !== canonicalJson(set)) {
      setsToUpdate.push(set);
      setCounts.updated++;
    } else {
      setCounts.unchanged++;
    }
  }
  for (const existing of current.sets) {
    if (desiredSetIds.has(existing.setId)) continue;
    if (existing.deletedAt == null) {
      setIdsToDelete.push(existing.setId);
      setCounts.deleted++;
    }
  }
  reportSection();

  const setLocalizationCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const setLocalizationsToInsert: DesiredSetLocalization[] = [];
  const setLocalizationsToUpdate: DesiredSetLocalization[] = [];
  const setLocalizationsToDelete: Array<{ setId: string, lang: DesiredSetLocalization['lang'] }> = [];
  const existingSetLocalizations = new Map(
    current.setLocalizations.map(row => [localizationKey(row.setId, row.lang), row]),
  );
  const desiredSetLocalizationKeys = new Set<string>();
  for (const localization of computed.setLocalizations) {
    const key = localizationKey(localization.setId, localization.lang);
    desiredSetLocalizationKeys.add(key);
    const existing = existingSetLocalizations.get(key);
    if (!existing) {
      setLocalizationsToInsert.push(localization);
      setLocalizationCounts.inserted++;
    } else if (existing.deletedAt != null
      || canonicalJson(existingSetLocalizationContent(existing)) !== canonicalJson(localization)) {
      setLocalizationsToUpdate.push(localization);
      setLocalizationCounts.updated++;
    } else {
      setLocalizationCounts.unchanged++;
    }
  }
  for (const existing of current.setLocalizations) {
    if (desiredSetLocalizationKeys.has(localizationKey(existing.setId, existing.lang))) continue;
    if (existing.deletedAt == null) {
      setLocalizationsToDelete.push({ setId: existing.setId, lang: existing.lang as DesiredSetLocalization['lang'] });
      setLocalizationCounts.deleted++;
    }
  }
  reportSection();

  const speciesCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const speciesToInsert: DesiredSpecies[] = [];
  const speciesToUpdate: DesiredSpecies[] = [];
  const speciesDexesToDelete: number[] = [];
  const existingSpecies = new Map(current.species.map(row => [row.dex, row]));
  const desiredSpeciesDexes = new Set(computed.species.map(species => species.dex));
  for (const species of computed.species) {
    const existing = existingSpecies.get(species.dex);
    if (!existing) {
      speciesToInsert.push(species);
      speciesCounts.inserted++;
    } else if (existing.deletedAt != null
      || canonicalJson(existingSpeciesContent(existing)) !== canonicalJson(species)) {
      speciesToUpdate.push(species);
      speciesCounts.updated++;
    } else {
      speciesCounts.unchanged++;
    }
  }
  for (const existing of current.species) {
    if (desiredSpeciesDexes.has(existing.dex)) continue;
    if (existing.deletedAt == null) {
      speciesDexesToDelete.push(existing.dex);
      speciesCounts.deleted++;
    }
  }
  reportSection();

  const speciesFormCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const speciesFormsToInsert: DesiredSpeciesForm[] = [];
  const speciesFormsToUpdate: DesiredSpeciesForm[] = [];
  const speciesFormsToDelete: Array<{ dex: number, id: string }> = [];
  const existingSpeciesForms = new Map(
    current.speciesForms.map(row => [localizationKey(String(row.dex), row.id), row]),
  );
  const desiredSpeciesFormKeys = new Set<string>();
  for (const form of computed.speciesForms) {
    const key = localizationKey(String(form.dex), form.id);
    desiredSpeciesFormKeys.add(key);
    const existing = existingSpeciesForms.get(key);
    if (!existing) {
      speciesFormsToInsert.push(form);
      speciesFormCounts.inserted++;
    } else if (existing.deletedAt != null
      || canonicalJson(existingSpeciesFormContent(existing)) !== canonicalJson(form)) {
      speciesFormsToUpdate.push(form);
      speciesFormCounts.updated++;
    } else {
      speciesFormCounts.unchanged++;
    }
  }
  for (const existing of current.speciesForms) {
    if (desiredSpeciesFormKeys.has(localizationKey(String(existing.dex), existing.id))) continue;
    if (existing.deletedAt == null) {
      speciesFormsToDelete.push({ dex: existing.dex, id: existing.id });
      speciesFormCounts.deleted++;
    }
  }
  reportSection();

  const speciesLocalizationCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const speciesLocalizationsToInsert: DesiredSpeciesLocalization[] = [];
  const speciesLocalizationsToUpdate: DesiredSpeciesLocalization[] = [];
  const speciesLocalizationsToDelete: Array<{ dex: number, locale: DesiredSpeciesLocalization['locale'] }> = [];
  const existingSpeciesLocalizations = new Map(
    current.speciesLocalizations.map(row => [localizationKey(String(row.dex), row.locale), row]),
  );
  const desiredSpeciesLocalizationKeys = new Set<string>();
  for (const localization of computed.speciesLocalizations) {
    const key = localizationKey(String(localization.dex), localization.locale);
    desiredSpeciesLocalizationKeys.add(key);
    const existing = existingSpeciesLocalizations.get(key);
    if (!existing) {
      speciesLocalizationsToInsert.push(localization);
      speciesLocalizationCounts.inserted++;
    } else if (existing.deletedAt != null
      || canonicalJson(existingSpeciesLocalizationContent(existing)) !== canonicalJson(localization)) {
      speciesLocalizationsToUpdate.push(localization);
      speciesLocalizationCounts.updated++;
    } else {
      speciesLocalizationCounts.unchanged++;
    }
  }
  for (const existing of current.speciesLocalizations) {
    if (desiredSpeciesLocalizationKeys.has(localizationKey(String(existing.dex), existing.locale))) continue;
    if (existing.deletedAt == null) {
      speciesLocalizationsToDelete.push({
        dex:    existing.dex,
        locale: existing.locale as DesiredSpeciesLocalization['locale'],
      });
      speciesLocalizationCounts.deleted++;
    }
  }
  reportSection();

  return {
    cardCounts,
    localizationCounts,
    cardsToInsert,
    cardsToUpdate,
    cardIdsToDelete,
    localizationsToInsert,
    localizationsToUpdate,
    localizationsToDelete,
    printCounts,
    printsToInsert,
    printsToUpdate,
    printKeysToDelete,
    mappingsToInsert,
    mappingsToUpdate,
    ruleConflictsToInsert,
    ruleConflictsToUpdate,
    ruleConflictKeysToDelete,
    setCounts,
    setLocalizationCounts,
    setsToInsert,
    setsToUpdate,
    setIdsToDelete,
    setLocalizationsToInsert,
    setLocalizationsToUpdate,
    setLocalizationsToDelete,
    speciesCounts,
    speciesFormCounts,
    speciesLocalizationCounts,
    speciesToInsert,
    speciesToUpdate,
    speciesDexesToDelete,
    speciesFormsToInsert,
    speciesFormsToUpdate,
    speciesFormsToDelete,
    speciesLocalizationsToInsert,
    speciesLocalizationsToUpdate,
    speciesLocalizationsToDelete,
  };
}

/** Builds a bounded run-level summary of ordinary content and metadata changes. */
function buildContentChangeSummary(diff: ProjectionDiff): {
  changed:  boolean;
  sections: Array<{ kind: string, counts: PokemonProjectionCounts }>;
  samples:  Array<{ kind: string, change: 'inserted' | 'updated' | 'deleted', identifier: string }>;
} {
  const sections = [
    { kind: 'cards', counts: diff.cardCounts },
    { kind: 'localizations', counts: diff.localizationCounts },
    { kind: 'prints', counts: diff.printCounts },
    { kind: 'sets', counts: diff.setCounts },
    { kind: 'setLocalizations', counts: diff.setLocalizationCounts },
    { kind: 'species', counts: diff.speciesCounts },
    { kind: 'speciesForms', counts: diff.speciesFormCounts },
    { kind: 'speciesLocalizations', counts: diff.speciesLocalizationCounts },
  ];
  const changed = sections.some(section => (
    section.counts.inserted + section.counts.updated + section.counts.deleted > 0
  ));
  const samples: Array<{
    kind:       string;
    change:     'inserted' | 'updated' | 'deleted';
    identifier: string;
  }> = [];
  const sampleLimit = 20;
  const add = (kind: string, change: 'inserted' | 'updated' | 'deleted', identifier: string) => {
    if (samples.length < sampleLimit) samples.push({ kind, change, identifier });
  };

  for (const card of diff.cardsToInsert) add('cards', 'inserted', card.cardId);
  for (const card of diff.cardsToUpdate) add('cards', 'updated', card.cardId);
  for (const cardId of diff.cardIdsToDelete) add('cards', 'deleted', cardId);
  for (const row of diff.localizationsToInsert) add('localizations', 'inserted', `${row.cardId}/${row.locale}`);
  for (const row of diff.localizationsToUpdate) add('localizations', 'updated', `${row.cardId}/${row.locale}`);
  for (const row of diff.localizationsToDelete) add('localizations', 'deleted', `${row.cardId}/${row.locale}`);
  for (const row of diff.printsToInsert) add('prints', 'inserted', `${row.cardId}/${row.set}/${row.lang}/${row.number}`);
  for (const row of diff.printsToUpdate) add('prints', 'updated', `${row.cardId}/${row.set}/${row.lang}/${row.number}`);
  for (const row of diff.printKeysToDelete) add('prints', 'deleted', `${row.cardId}/${row.set}/${row.lang}/${row.number}`);
  for (const row of diff.setsToInsert) add('sets', 'inserted', row.setId);
  for (const row of diff.setsToUpdate) add('sets', 'updated', row.setId);
  for (const setId of diff.setIdsToDelete) add('sets', 'deleted', setId);
  for (const row of diff.setLocalizationsToInsert) add('setLocalizations', 'inserted', `${row.setId}/${row.lang}`);
  for (const row of diff.setLocalizationsToUpdate) add('setLocalizations', 'updated', `${row.setId}/${row.lang}`);
  for (const row of diff.setLocalizationsToDelete) add('setLocalizations', 'deleted', `${row.setId}/${row.lang}`);
  for (const row of diff.speciesToInsert) add('species', 'inserted', String(row.dex));
  for (const row of diff.speciesToUpdate) add('species', 'updated', String(row.dex));
  for (const dex of diff.speciesDexesToDelete) add('species', 'deleted', String(dex));
  for (const row of diff.speciesFormsToInsert) add('speciesForms', 'inserted', `${row.dex}/${row.id}`);
  for (const row of diff.speciesFormsToUpdate) add('speciesForms', 'updated', `${row.dex}/${row.id}`);
  for (const row of diff.speciesFormsToDelete) add('speciesForms', 'deleted', `${row.dex}/${row.id}`);
  for (const row of diff.speciesLocalizationsToInsert) add('speciesLocalizations', 'inserted', `${row.dex}/${row.locale}`);
  for (const row of diff.speciesLocalizationsToUpdate) add('speciesLocalizations', 'updated', `${row.dex}/${row.locale}`);
  for (const row of diff.speciesLocalizationsToDelete) add('speciesLocalizations', 'deleted', `${row.dex}/${row.locale}`);

  return { changed, sections, samples };
}

/** Updates frozen baselines and identity history for one successful formal projection. */
async function applyBaselineAndHistory(
  executor: DbExecutor,
  computed: ProjectionComputation,
  drift:    BaselineDriftResult,
  baselines: ReadonlyArray<typeof CardIdentityBaseline.$inferSelect>,
  current:  { cards: Array<typeof Card.$inferSelect> },
  diff:     ProjectionDiff,
  taskRunId: string,
  now:      Date,
): Promise<void> {
  const baselineRows = drift.baselineInserts.map(({ cardId, snapshot }) => ({
    cardId,
    slug:                 snapshot.slug,
    kind:                 snapshot.kind,
    hashInput:            snapshot.hashInput,
    representativeSetId:  snapshot.representative.setId,
    representativeCardId: snapshot.representative.cardId,
    sourceKeys:           snapshot.sourceKeys,
    minSourceSetId:       snapshot.minSourceKey.setId,
    minSourceCardId:      snapshot.minSourceKey.cardId,
    allocationRetry:      snapshot.allocationRetry,
    algorithmVersion:     snapshot.algorithmVersion,
    createdAt:            now,
    updatedAt:            now,
  }));
  for (const batch of batches(baselineRows)) {
    await executor.insert(CardIdentityBaseline).values(batch).onConflictDoNothing();
  }

  for (const update of drift.baselineUpdates) {
    await executor.update(CardIdentityBaseline)
      .set({
        slug:                 update.after.slug,
        kind:                 update.after.kind,
        hashInput:            update.after.hashInput,
        representativeSetId:  update.after.representative.setId,
        representativeCardId: update.after.representative.cardId,
        sourceKeys:           update.after.sourceKeys,
        minSourceSetId:       update.after.minSourceKey.setId,
        minSourceCardId:      update.after.minSourceKey.cardId,
        allocationRetry:      update.after.allocationRetry,
        algorithmVersion:     update.after.algorithmVersion,
        updatedAt:            now,
      })
      .where(eq(CardIdentityBaseline.cardId, update.cardId));
  }

  const historyRows: Array<typeof CardIdentityHistory.$inferInsert> = [];
  for (const insert of drift.baselineInserts) {
    historyRows.push({
      cardId:         insert.cardId,
      action:         'initial_allocation',
      taskRunId,
      previousCardId: null,
      detail:         baselineSnapshotDetail(insert.snapshot),
      createdAt:      now,
    });
  }
  for (const update of drift.baselineUpdates) {
    historyRows.push({
      cardId:         update.cardId,
      action:         update.reason === 'manual_decision' ? 'manual_decision_updated' : 'source_moved',
      taskRunId,
      previousCardId: null,
      detail:         {
        before:            baselineSnapshotDetail(update.before),
        after:             baselineSnapshotDetail(update.after),
        addedSourceKeys:   update.addedSourceKeys,
        removedSourceKeys: update.removedSourceKeys,
      },
      createdAt: now,
    });
  }

  const baselineIds = new Set(baselines.map(row => row.cardId));
  const currentCards = new Map(current.cards.map(row => [row.cardId, row]));
  for (const identity of computed.cardIdentities) {
    if (!baselineIds.has(identity.cardId)) continue;
    const existingCard = currentCards.get(identity.cardId);
    if (!existingCard || existingCard.deletedAt == null) continue;
    historyRows.push({
      cardId:         identity.cardId,
      action:         'card_restored',
      taskRunId,
      previousCardId: null,
      detail:         { sourceKeys: identity.sourceKeys },
      createdAt:      now,
    });
  }
  for (const removed of drift.removedCards) {
    const existingCard = currentCards.get(removed.cardId);
    if (!existingCard || existingCard.deletedAt != null) continue;
    historyRows.push({
      cardId:         removed.cardId,
      action:         'card_removed',
      taskRunId,
      previousCardId: null,
      detail:         { before: baselineSnapshotDetail(removed.snapshot) },
      createdAt:      now,
    });
  }
  for (const batch of batches(historyRows)) {
    await executor.insert(CardIdentityHistory).values(batch);
  }

  const summary = buildContentChangeSummary(diff);
  if (summary.changed) {
    await executor.insert(CardProjectionChangeHistory).values({
      taskRunId,
      summary:   summary as unknown as Record<string, unknown>,
      createdAt: now,
    }).onConflictDoNothing();
  }
}

/** Marks all pending drift events as superseded after a clean formal projection. */
async function supersedePendingDriftEvents(executor: DbExecutor, now: Date): Promise<void> {
  await executor.update(CardIdentityDriftEvent)
    .set({ status: 'superseded', updatedAt: now })
    .where(eq(CardIdentityDriftEvent.status, 'pending'));
}

/** Persists observed drift events as pending, superseding no-longer-observed pending rows. */
async function syncPendingDriftEvents(
  executor: DbExecutor,
  taskRunId: string,
  events: readonly DriftEventInput[],
  now: Date,
): Promise<void> {
  const uniqueEvents = new Map<string, { event: DriftEventInput, fingerprint: string }>();
  for (const event of events) {
    const fingerprint = computeDriftFingerprint(event);
    if (!uniqueEvents.has(fingerprint)) uniqueEvents.set(fingerprint, { event, fingerprint });
  }
  const fingerprints = [...uniqueEvents.values()].map(entry => entry.fingerprint);
  if (fingerprints.length === 0) {
    await supersedePendingDriftEvents(executor, now);
  } else {
    await executor.update(CardIdentityDriftEvent)
      .set({ status: 'superseded', updatedAt: now })
      .where(and(
        eq(CardIdentityDriftEvent.status, 'pending'),
        notInArray(CardIdentityDriftEvent.fingerprint, fingerprints),
      ));
  }

  for (const { event, fingerprint } of uniqueEvents.values()) {
    await executor.insert(CardIdentityDriftEvent).values({
      cardId:       event.cardId,
      type:         event.type,
      status:       'pending',
      fingerprint,
      taskRunId,
      message:      event.message,
      beforeState:  event.beforeState,
      afterState:   event.afterState,
      sourceKeys:   event.sourceKeys,
      confirmedAt:  null,
      confirmation: null,
      createdAt:    now,
      updatedAt:    now,
    }).onConflictDoUpdate({
      target: CardIdentityDriftEvent.fingerprint,
      set:    {
        cardId:       event.cardId,
        type:         event.type,
        status:       'pending',
        taskRunId,
        message:      event.message,
        beforeState:  event.beforeState,
        afterState:   event.afterState,
        sourceKeys:   event.sourceKeys,
        confirmedAt:  null,
        confirmation: null,
        updatedAt:    now,
      },
    });
  }
}

/** Applies all changed rows inside the caller's transaction. */
async function applyDiff(
  executor: DbExecutor,
  computed: ProjectionComputation,
  diff:     ProjectionDiff,
  now:      Date,
  onProgress?: LoadProgress,
): Promise<void> {
  const writeTotal = [
    diff.cardsToInsert,
    diff.cardsToUpdate,
    diff.cardIdsToDelete,
    diff.localizationsToInsert,
    diff.localizationsToUpdate,
    diff.localizationsToDelete,
    diff.printsToInsert,
    diff.printsToUpdate,
    diff.printKeysToDelete,
    diff.mappingsToInsert,
    diff.mappingsToUpdate,
    diff.ruleConflictsToInsert,
    diff.ruleConflictsToUpdate,
    diff.ruleConflictKeysToDelete,
    computed.newIdentities,
    diff.setsToInsert,
    diff.setsToUpdate,
    diff.setIdsToDelete,
    diff.setLocalizationsToInsert,
    diff.setLocalizationsToUpdate,
    diff.setLocalizationsToDelete,
    diff.speciesToInsert,
    diff.speciesToUpdate,
    diff.speciesDexesToDelete,
    diff.speciesFormsToInsert,
    diff.speciesFormsToUpdate,
    diff.speciesFormsToDelete,
    diff.speciesLocalizationsToInsert,
    diff.speciesLocalizationsToUpdate,
    diff.speciesLocalizationsToDelete,
  ].reduce((sum, rows) => sum + rows.length, 0) + 1;
  let writeDone = 0;
  let lastPublished = 0;
  const step = (count = 1) => {
    writeDone += count;
    if (!onProgress) return;
    const threshold = Math.max(1, Math.ceil(writeTotal / 100));
    if (writeDone === writeTotal || writeDone - lastPublished >= threshold) {
      lastPublished = writeDone;
      onProgress(writeDone, writeTotal);
    }
  };
  onProgress?.(0, writeTotal);

  for (const batch of batches(diff.cardsToInsert)) {
    await executor.insert(Card).values(batch);
    step(batch.length);
  }
  for (const card of diff.cardsToUpdate) {
    await executor.update(Card)
      .set({
        ambit:      card.ambit,
        kind:       card.kind,
        subtype:    card.subtype,
        markers:    card.markers,
        stage:      card.stage,
        level:      card.level,
        hp:         card.hp,
        types:      card.types,
        abilities:  card.abilities,
        attacks:    card.attacks,
        weakness:   card.weakness,
        resistance: card.resistance,
        retreat:    card.retreat,
        updatedAt:  now,
        deletedAt:  null,
      })
      .where(eq(Card.cardId, card.cardId));
    step();
  }
  for (const batch of batches(diff.cardIdsToDelete)) {
    await executor.update(Card)
      .set({ deletedAt: now, updatedAt: now })
      .where(inArray(Card.cardId, batch));
    step(batch.length);
  }

  for (const batch of batches(diff.localizationsToInsert)) {
    await executor.insert(CardLocalization).values(batch);
    step(batch.length);
  }
  for (const localization of diff.localizationsToUpdate) {
    const { cardId, locale, ...values } = localization;
    await executor.update(CardLocalization)
      .set({ ...values, updatedAt: now, deletedAt: null })
      .where(and(eq(CardLocalization.cardId, cardId), eq(CardLocalization.locale, locale)));
    step();
  }
  for (const localization of diff.localizationsToDelete) {
    await executor.update(CardLocalization)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(
        eq(CardLocalization.cardId, localization.cardId),
        eq(CardLocalization.locale, localization.locale),
      ));
    step();
  }

  for (const batch of batches(diff.printsToInsert)) {
    await executor.insert(PokemonPrint).values(batch);
    step(batch.length);
  }
  for (const print of diff.printsToUpdate) {
    const { cardId, set, number, lang, ...values } = print;
    await executor.update(PokemonPrint)
      .set({ ...values, updatedAt: now, deletedAt: null })
      .where(and(
        eq(PokemonPrint.cardId, cardId),
        eq(PokemonPrint.set, set),
        eq(PokemonPrint.number, number),
        eq(PokemonPrint.lang, lang),
      ));
    step();
  }
  for (const key of diff.printKeysToDelete) {
    await executor.update(PokemonPrint)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(
        eq(PokemonPrint.cardId, key.cardId),
        eq(PokemonPrint.set, key.set),
        eq(PokemonPrint.number, key.number),
        eq(PokemonPrint.lang, key.lang),
      ));
    step();
  }

  for (const batch of batches(diff.mappingsToInsert)) {
    await executor.insert(CardSourceMapping).values(batch);
    step(batch.length);
  }
  for (const mapping of diff.mappingsToUpdate) {
    await executor.update(CardSourceMapping)
      .set({ cardId: mapping.cardId, active: mapping.active, updatedAt: now })
      .where(and(
        eq(CardSourceMapping.sourceSetId, mapping.sourceSetId),
        eq(CardSourceMapping.sourceCardId, mapping.sourceCardId),
      ));
    step();
  }

  for (const batch of batches(diff.ruleConflictsToInsert)) {
    await executor.insert(CardRuleConflict).values(batch);
    step(batch.length);
  }
  for (const conflict of diff.ruleConflictsToUpdate) {
    const { cardId, field, ...values } = conflict;
    await executor.update(CardRuleConflict)
      .set({ ...values, updatedAt: now, deletedAt: null })
      .where(and(eq(CardRuleConflict.cardId, cardId), eq(CardRuleConflict.field, field)));
    step();
  }
  for (const key of diff.ruleConflictKeysToDelete) {
    await executor.update(CardRuleConflict)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(CardRuleConflict.cardId, key.cardId), eq(CardRuleConflict.field, key.field)));
    step();
  }

  for (const batch of batches(computed.newIdentities)) {
    await executor.insert(CardIdentityAllocation).values(batch);
    step(batch.length);
  }

  for (const batch of batches(diff.setsToInsert)) {
    await executor.insert(PokemonSet).values(batch);
    step(batch.length);
  }
  for (const set of diff.setsToUpdate) {
    await executor.update(PokemonSet)
      .set({
        code:        set.code,
        type:        set.type,
        name:        set.name,
        printedSize: set.printedSize,
        releaseDate: set.releaseDate,
        langs:       set.langs,
        boosters:    set.boosters,
        updatedAt:   now,
        deletedAt:   null,
      })
      .where(eq(PokemonSet.setId, set.setId));
    step();
  }
  for (const batch of batches(diff.setIdsToDelete)) {
    await executor.update(PokemonSet)
      .set({ deletedAt: now, updatedAt: now })
      .where(inArray(PokemonSet.setId, batch));
    step(batch.length);
  }
  for (const batch of batches(diff.setLocalizationsToInsert)) {
    await executor.insert(PokemonSetLocalization).values(batch);
    step(batch.length);
  }
  for (const localization of diff.setLocalizationsToUpdate) {
    const { setId, lang, ...values } = localization;
    await executor.update(PokemonSetLocalization)
      .set({ ...values, updatedAt: now, deletedAt: null })
      .where(and(eq(PokemonSetLocalization.setId, setId), eq(PokemonSetLocalization.lang, lang)));
    step();
  }
  for (const localization of diff.setLocalizationsToDelete) {
    await executor.update(PokemonSetLocalization)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(
        eq(PokemonSetLocalization.setId, localization.setId),
        eq(PokemonSetLocalization.lang, localization.lang),
      ));
    step();
  }

  for (const batch of batches(diff.speciesToInsert)) {
    await executor.insert(PokemonSpecies).values(batch);
    step(batch.length);
  }
  for (const species of diff.speciesToUpdate) {
    await executor.update(PokemonSpecies)
      .set({
        name:       species.name,
        generation: species.generation,
        category:   species.category,
        family:     species.family,
        types:      species.types,
        updatedAt:  now,
        deletedAt:  null,
      })
      .where(eq(PokemonSpecies.dex, species.dex));
    step();
  }
  for (const batch of batches(diff.speciesDexesToDelete)) {
    await executor.update(PokemonSpecies)
      .set({ deletedAt: now, updatedAt: now })
      .where(inArray(PokemonSpecies.dex, batch));
    step(batch.length);
  }
  for (const batch of batches(diff.speciesFormsToInsert)) {
    await executor.insert(PokemonSpeciesForm).values(batch);
    step(batch.length);
  }
  for (const form of diff.speciesFormsToUpdate) {
    await executor.update(PokemonSpeciesForm)
      .set({
        name:       form.name,
        category:   form.category,
        generation: form.generation,
        updatedAt:  now,
        deletedAt:  null,
      })
      .where(and(eq(PokemonSpeciesForm.dex, form.dex), eq(PokemonSpeciesForm.id, form.id)));
    step();
  }
  for (const form of diff.speciesFormsToDelete) {
    await executor.update(PokemonSpeciesForm)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(PokemonSpeciesForm.dex, form.dex), eq(PokemonSpeciesForm.id, form.id)));
    step();
  }
  for (const batch of batches(diff.speciesLocalizationsToInsert)) {
    await executor.insert(PokemonSpeciesLocalization).values(batch);
    step(batch.length);
  }
  for (const localization of diff.speciesLocalizationsToUpdate) {
    const { dex, locale, ...values } = localization;
    await executor.update(PokemonSpeciesLocalization)
      .set({ ...values, updatedAt: now, deletedAt: null })
      .where(and(
        eq(PokemonSpeciesLocalization.dex, dex),
        eq(PokemonSpeciesLocalization.locale, locale),
      ));
    step();
  }
  for (const localization of diff.speciesLocalizationsToDelete) {
    await executor.update(PokemonSpeciesLocalization)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(
        eq(PokemonSpeciesLocalization.dex, localization.dex),
        eq(PokemonSpeciesLocalization.locale, localization.locale),
      ));
    step();
  }

  await syncCardImageCatalog(
    executor,
    computed.cardImageSourceVariants,
    computed.cardImagePrintTargets,
    now,
  );
  step();

  // Prints inserted or revived during projection start with empty image facts;
  // refresh them from the catalog targets even when no target mapping changed.
  const rewrittenPrintLocators = [...diff.printsToInsert, ...diff.printsToUpdate].map(print => ({
    cardId: print.cardId,
    set:    print.set,
    number: print.number,
    lang:   print.lang,
  }));
  if (rewrittenPrintLocators.length > 0) {
    await syncPrintImageResources(executor, rewrittenPrintLocators, now);
  }
}

/** Builds the persisted task result for one completed or blocked run. */
function buildResult(
  computed: ProjectionComputation,
  diff:     ProjectionDiff,
  dryRun:   boolean,
  drift:    PokemonProjectionDriftSummary,
): PokemonProjectionResult {
  return {
    dryRun,
    sourceCards:          computed.sourceCards,
    sourceSets:           computed.sourceSets,
    sourceSpecies:        computed.sourceSpecies,
    cards:                diff.cardCounts,
    localizations:        diff.localizationCounts,
    prints:               diff.printCounts,
    sets:                 diff.setCounts,
    setLocalizations:     diff.setLocalizationCounts,
    species:              diff.speciesCounts,
    speciesForms:         diff.speciesFormCounts,
    speciesLocalizations: diff.speciesLocalizationCounts,
    identities:           computed.identities,
    conflicts:            {
      total:  computed.ruleConflicts.length,
      groups: computed.conflictGroups,
    },
    drift,
    warnings: computed.warnings,
  };
}

/** Saves or updates one task run history row. */
async function saveRun(
  executor: DbExecutor,
  row: {
    taskRunId:  string;
    dryRun:     boolean;
    status:     'completed' | 'failed';
    result:     PokemonProjectionResult | null;
    error:      string | null;
    startedAt:  Date;
    finishedAt: Date;
    totalMs:    number;
  },
): Promise<void> {
  const values = {
    taskRunId:  row.taskRunId,
    dryRun:     row.dryRun,
    status:     row.status,
    result:     row.result as Record<string, unknown> | null,
    error:      row.error,
    startedAt:  row.startedAt,
    finishedAt: row.finishedAt,
    totalMs:    row.totalMs,
  };
  await executor.insert(CardProjectionRun).values(values).onConflictDoUpdate({
    target: CardProjectionRun.taskRunId,
    set:    {
      dryRun:     values.dryRun,
      status:     values.status,
      result:     values.result,
      error:      values.error,
      startedAt:  values.startedAt,
      finishedAt: values.finishedAt,
      totalMs:    values.totalMs,
    },
  });
}

/** Formats one duration and endpoint pair into run history fields. */
function runTiming(startedAt: Date, finishedAt: Date): { totalMs: number } {
  return { totalMs: Math.max(0, Math.round(finishedAt.getTime() - startedAt.getTime())) };
}

/** Reads persisted projection runs into desktop history tasks, newest first. */
export async function listPokemonProjectionHistory(database: LocalDb): Promise<PokemonProjectionHistoryTask[]> {
  const rows = await database.select({
    taskRunId:  CardProjectionRun.taskRunId,
    dryRun:     CardProjectionRun.dryRun,
    status:     CardProjectionRun.status,
    result:     CardProjectionRun.result,
    error:      CardProjectionRun.error,
    startedAt:  CardProjectionRun.startedAt,
    finishedAt: CardProjectionRun.finishedAt,
    totalMs:    CardProjectionRun.totalMs,
  }).from(CardProjectionRun)
    .orderBy(desc(CardProjectionRun.finishedAt), desc(CardProjectionRun.id));

  return rows.map(row => {
    const startedAt = row.startedAt instanceof Date ? row.startedAt : new Date(row.startedAt);
    const finishedAt = row.finishedAt instanceof Date ? row.finishedAt : new Date(row.finishedAt);
    return {
      taskRunId:  row.taskRunId,
      dryRun:     row.dryRun,
      status:     row.status,
      startedAt:  startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      totalMs:    row.totalMs,
      result:     (row.result ?? null) as PokemonProjectionResult | null,
      error:      row.error,
    };
  });
}

/** Runs one preview or formal projection and records its task history. */
export async function runPokemonProjection(options: PokemonProjectionRunOptions): Promise<PokemonProjectionResult> {
  const startedAt = new Date();
  const progress = createPokemonProjectionProgress(options.onProgress);
  const readTotal = sourceTableCount + stateTableCount;
  const compareTotal = domainTableCount + diffSectionCount;

  /** Loads source tables and persisted projection state under the read progress step. */
  async function loadAll(executor: DbExecutor) {
    const source = await loadSourceRows(executor, done => progress.report('read', done, readTotal));
    const state = await loadProjectionState(
      executor,
      done => progress.report('read', sourceTableCount + done, readTotal),
    );
    return { source, state };
  }

  /** Computes desired domain rows and baseline drift under the compute progress step. */
  function computeAll(
    source: Awaited<ReturnType<typeof loadSourceRows>>,
    state: Awaited<ReturnType<typeof loadProjectionState>>,
  ) {
    let computeDone = 0;
    let computeTotal = 0;
    const computed = computeProjection({
      ...source,
      mappings:       state.mappings,
      identities:     state.identities,
      decisions:      state.decisions,
      ambitDecisions: state.ambitDecisions,
      corrections:    state.corrections,
    }, (done, total) => {
      computeDone = done;
      computeTotal = total + 1;
      progress.report('compute', computeDone, computeTotal);
    });
    const drift = analyzeBaselineDrift({
      identities:               computed.cardIdentities,
      baselines:                state.baselines,
      manualDecisionSourceKeys: computed.manualDecisionSourceKeys,
      movedSourceKeys:          computed.movedSourceKeys,
    });
    computeDone += 1;
    progress.report('compute', computeDone, computeTotal);
    return { computed, drift };
  }

  /** Reads current domain rows and builds the row diff under the compare progress step. */
  async function compareAll(executor: DbExecutor, computed: ProjectionComputation) {
    const current = await loadDomainRows(
      executor,
      done => progress.report('compare', done, compareTotal),
    );
    const diff = buildDiff(
      computed,
      current,
      done => progress.report('compare', domainTableCount + done, compareTotal),
    );
    return { current, diff };
  }

  const recordFailure = async (error: unknown) => {
    const finishedAt = new Date();
    const message = error instanceof Error ? error.message : String(error);
    try {
      await saveRun(options.db, {
        taskRunId: options.taskRunId,
        dryRun:    options.dryRun,
        status:    'failed',
        result:    null,
        error:     message,
        startedAt,
        finishedAt,
        ...runTiming(startedAt, finishedAt),
      });
    } catch {
      // Preserve the original projection failure when history itself cannot be written.
    }
  };

  try {
    if (options.dryRun) {
      const { source, state } = await loadAll(options.db);
      const { computed, drift } = computeAll(source, state);
      const { diff } = await compareAll(options.db, computed);
      progress.report('write', 0, 0);
      const result = buildResult(computed, diff, true, buildDriftSummary(drift.events));
      progress.report('save', 0, 1);
      const finishedAt = new Date();
      await saveRun(options.db, {
        taskRunId: options.taskRunId,
        dryRun:    true,
        status:    'completed',
        result,
        error:     null,
        startedAt,
        finishedAt,
        ...runTiming(startedAt, finishedAt),
      });
      progress.report('save', 1, 1);
      await progress.flush();
      return result;
    }

    return await options.db.transaction(async tx => {
      const { source, state } = await loadAll(tx);
      const { computed, drift } = computeAll(source, state);
      const { current, diff } = await compareAll(tx, computed);
      const driftSummary = buildDriftSummary(drift.events);
      const now = new Date();
      let writeTotal = 1;
      await applyDiff(tx, computed, diff, now, (done, total) => {
        writeTotal = total + 1;
        progress.report('write', done, writeTotal);
      });
      if (drift.blocking) {
        const result = buildResult(computed, diff, false, driftSummary);
        throw new ProjectionDriftBlockedError(
          `检测到 ${driftSummary.total} 项需要人工确认的身份变化，正式投影已停止，未修改本地数据。`,
          result,
          drift.events,
        );
      }
      await applyBaselineAndHistory(
        tx,
        computed,
        drift,
        state.baselines,
        current,
        diff,
        options.taskRunId,
        now,
      );
      progress.report('write', writeTotal, writeTotal);
      await supersedePendingDriftEvents(tx, now);
      const result = buildResult(computed, diff, false, driftSummary);
      progress.report('save', 0, 1);
      const finishedAt = new Date();
      await saveRun(tx, {
        taskRunId: options.taskRunId,
        dryRun:    false,
        status:    'completed',
        result,
        error:     null,
        startedAt,
        finishedAt,
        ...runTiming(startedAt, finishedAt),
      });
      progress.report('save', 1, 1);
      await progress.flush();
      return result;
    });
  } catch (error) {
    await progress.flush().catch(() => {});
    if (error instanceof ProjectionDriftBlockedError) {
      const finishedAt = new Date();
      try {
        await options.db.transaction(async tx => {
          await syncPendingDriftEvents(tx, options.taskRunId, error.events, finishedAt);
          await saveRun(tx, {
            taskRunId: options.taskRunId,
            dryRun:    false,
            status:    'failed',
            result:    error.result,
            error:     error.message,
            startedAt,
            finishedAt,
            ...runTiming(startedAt, finishedAt),
          });
        });
      } catch {
        await recordFailure(error);
      }
      throw error;
    }

    if (!options.dryRun && error instanceof ProjectionIdentityError && error.issues.length > 0) {
      const finishedAt = new Date();
      try {
        await options.db.transaction(async tx => {
          await syncPendingDriftEvents(
            tx,
            options.taskRunId,
            driftEventsFromIssues(error.issues),
            finishedAt,
          );
          await saveRun(tx, {
            taskRunId: options.taskRunId,
            dryRun:    false,
            status:    'failed',
            result:    null,
            error:     error.message,
            startedAt,
            finishedAt,
            ...runTiming(startedAt, finishedAt),
          });
        });
      } catch {
        await recordFailure(error);
      }
      throw error;
    }

    await recordFailure(error);
    throw error;
  }
}
