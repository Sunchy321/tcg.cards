import type {
  DownloadCoverage,
  DownloadPreview,
  DownloadScope,
  DownloadSlotScope,
  DownloadStatusFilter,
  SlotKind,
} from '@tcg-cards/model/pokemon/card-image';

/** Fallback per-image estimate used before any local card image file exists. */
export const defaultAverageCardImageBytes = 64 * 1024;

/** Filter values with every optional scope field resolved to a concrete default. */
export interface NormalizedDownloadScope {
  langs:              string[];
  sets:               string[];
  releaseDateFrom:    string | null;
  releaseDateTo:      string | null;
  slotScope:          DownloadSlotScope;
  includeUnprojected: boolean;
  statuses:           DownloadStatusFilter[];
}

/** One active card-image target with the facts needed to classify and filter it. */
export interface DownloadTargetRecord {
  targetId:                   string;
  slotKind:                   SlotKind;
  finish:                     string | null;
  language:                   string | null;
  setId:                      string;
  releaseDate:                string | null;
  /** Stable Print locator shared by the default and finish slots of one print. */
  printKey:                   string | null;
  sourcePictureId:            string | null;
  associationSourcePictureId: string | null;
  sourceReady:                boolean;
  /** Whether the currently associated file is locally present. */
  displayReady:               boolean;
  /** Content-addressed key of the currently displayed file, used to detect shared defaults. */
  displayAssetKey:            string | null;
  downloadFailed:             boolean;
}

/** Fields needed to apply language, set, date, slot and projection filters. */
export type DownloadScopeTarget = Pick<
  DownloadTargetRecord,
  'slotKind' | 'language' | 'setId' | 'releaseDate'
>;

/** Derived per-target state used by the download status filter. */
export type DownloadTargetStatus = 'no_source' | 'missing' | 'update' | 'failed' | 'ready';

/** Selected download scope with unique sources, target bindings and coverage facts. */
export interface DownloadPlan {
  preview:           DownloadPreview;
  coverage:          DownloadCoverage;
  sourceIds:         string[];
  targetIdsBySource: Map<string, string[]>;
}

/** Resolves optional scope fields into a complete filter value. */
export function normalizeDownloadScope(scope: DownloadScope): NormalizedDownloadScope {
  return {
    langs:              [...(scope.langs ?? [])],
    sets:               [...(scope.sets ?? [])],
    releaseDateFrom:    scope.releaseDateFrom ?? null,
    releaseDateTo:      scope.releaseDateTo ?? null,
    slotScope:          scope.slotScope ?? 'all',
    includeUnprojected: scope.includeUnprojected ?? false,
    statuses:           scope.statuses ? [...scope.statuses] : ['missing', 'update', 'failed'],
  };
}

/** Classifies one target into a single download status. */
export function classifyDownloadTarget(target: DownloadTargetRecord): DownloadTargetStatus {
  const sourceId = target.sourcePictureId;
  if (sourceId == null) return 'no_source';

  if (target.downloadFailed && !target.sourceReady) return 'failed';

  const accepted = target.associationSourcePictureId;
  if (accepted != null && accepted !== sourceId) return 'update';

  if (accepted === sourceId && target.sourceReady) return 'ready';

  return 'missing';
}

/** Reports whether one target passes language, set, date, slot and projection filters. */
export function matchesDownloadScopeFilters(
  target: DownloadScopeTarget,
  scope: NormalizedDownloadScope,
): boolean {
  if (!scope.includeUnprojected && target.slotKind === 'source') return false;
  if (scope.slotScope === 'default' && target.slotKind !== 'default') return false;
  if (scope.slotScope === 'finish' && target.slotKind !== 'finish') return false;

  if (scope.langs.length > 0 && (target.language == null || !scope.langs.includes(target.language))) {
    return false;
  }
  if (scope.sets.length > 0 && !scope.sets.includes(target.setId)) return false;

  if (scope.releaseDateFrom != null) {
    if (target.releaseDate == null || target.releaseDate < scope.releaseDateFrom) return false;
  }
  if (scope.releaseDateTo != null) {
    if (target.releaseDate == null || target.releaseDate > scope.releaseDateTo) return false;
  }

  return true;
}

/** Reports whether one target belongs to the coverage scope, which ignores slot and status filters. */
export function matchesCoverageFilters(
  target: DownloadScopeTarget,
  scope: NormalizedDownloadScope,
): boolean {
  return matchesDownloadScopeFilters(target, { ...scope, slotScope: 'all' });
}

/** Selects scope-matching targets, keeping no-source targets visible for preflight counts. */
export function selectDownloadTargets(
  targets: readonly DownloadTargetRecord[],
  scope: NormalizedDownloadScope,
): DownloadTargetRecord[] {
  const selected: DownloadTargetRecord[] = [];
  for (const target of targets) {
    if (!matchesDownloadScopeFilters(target, scope)) continue;
    const status = classifyDownloadTarget(target);
    if (status === 'no_source') {
      selected.push(target);
      continue;
    }
    if (status === 'ready') continue;
    if (!scope.statuses.includes(status)) continue;
    selected.push(target);
  }
  return selected;
}

/** Estimates added disk usage from the ready-file average and pending unique sources. */
export function estimateDownloadBytes(
  downloadSourceCount: number,
  averageBytes: number,
): number {
  if (downloadSourceCount <= 0) return 0;
  const perImage = averageBytes > 0 ? averageBytes : defaultAverageCardImageBytes;
  return Math.ceil(downloadSourceCount * perImage);
}

/** Aggregates target and unique-source counts for the download preflight preview. */
export function summarizeDownloadTargets(
  targets: readonly DownloadTargetRecord[],
  averageBytes: number,
): DownloadPreview {
  const sourced = targets.filter((target): target is DownloadTargetRecord & { sourcePictureId: string } => (
    target.sourcePictureId != null
  ));
  const uniqueSources = new Set(sourced.map(target => target.sourcePictureId));
  const existingSources = new Set(
    sourced.filter(target => target.sourceReady).map(target => target.sourcePictureId),
  );
  const downloadSourceCount = uniqueSources.size - existingSources.size;

  return {
    targetCount:              targets.length,
    noSourceTargetCount:      targets.length - sourced.length,
    sourcedTargetCount:       sourced.length,
    notDownloadedTargetCount: sourced.filter(target => !target.sourceReady).length,
    uniqueSourceCount:        uniqueSources.size,
    existingSourceCount:      existingSources.size,
    downloadSourceCount,
    estimatedBytes:           estimateDownloadBytes(downloadSourceCount, averageBytes),
  };
}

/**
 * Summarizes default, finish, displayable and deduplicated source coverage.
 * Default and finish ratios count ready target associations; a finish slot
 * sharing or falling back to its print's default file is displayable but not
 * an independent finish image.
 */
export function summarizeDownloadCoverage(
  targets: readonly DownloadTargetRecord[],
): DownloadCoverage {
  const defaultReadyByPrint = new Map<string, boolean>();
  const defaultAssetByPrint = new Map<string, string | null>();
  for (const target of targets) {
    if (target.slotKind !== 'default') {
      continue;
    }
    const key = target.printKey ?? target.targetId;
    defaultReadyByPrint.set(key, target.displayReady);
    defaultAssetByPrint.set(key, target.displayReady ? target.displayAssetKey : null);
  }

  let defaultCovered = 0;
  let defaultTotal = 0;
  let finishCovered = 0;
  let finishTotal = 0;
  let displayableCovered = 0;
  let displayableTotal = 0;

  for (const target of targets) {
    if (target.slotKind === 'default') {
      defaultTotal++;
      if (target.displayReady) {
        defaultCovered++;
      }
    } else if (target.slotKind === 'finish') {
      finishTotal++;
      const defaultAssetKey = defaultAssetByPrint.get(target.printKey ?? '') ?? null;
      const sharesDefaultFile = defaultAssetKey != null
        && target.displayAssetKey === defaultAssetKey;
      if (target.displayReady && target.displayAssetKey != null && !sharesDefaultFile) {
        finishCovered++;
      }
    } else {
      continue;
    }

    displayableTotal++;
    const fallsBackToDefault = target.slotKind === 'finish'
      && (defaultReadyByPrint.get(target.printKey ?? '') ?? false);
    if (target.displayReady || fallsBackToDefault) {
      displayableCovered++;
    }
  }

  const sourceReady = new Map<string, boolean>();
  for (const target of targets) {
    if (target.sourcePictureId == null) {
      continue;
    }
    sourceReady.set(
      target.sourcePictureId,
      target.sourceReady || (sourceReady.get(target.sourcePictureId) ?? false),
    );
  }
  let sourceCovered = 0;
  for (const ready of sourceReady.values()) {
    if (ready) {
      sourceCovered++;
    }
  }

  return {
    defaultImages:     { covered: defaultCovered, total: defaultTotal },
    finishImages:      { covered: finishCovered, total: finishTotal },
    displayableImages: { covered: displayableCovered, total: displayableTotal },
    uniqueSources:     { covered: sourceCovered, total: sourceReady.size },
  };
}

/** Builds the preview, coverage and unique-source execution plan for one download scope. */
export function buildDownloadPlan(
  targets: readonly DownloadTargetRecord[],
  scope: NormalizedDownloadScope,
  averageBytes: number,
): DownloadPlan {
  const selected = selectDownloadTargets(targets, scope);
  const preview = summarizeDownloadTargets(selected, averageBytes);
  const coverageTargets = targets.filter(target => matchesCoverageFilters(target, scope));
  const coverage = summarizeDownloadCoverage(coverageTargets);
  const targetIdsBySource = new Map<string, string[]>();

  for (const target of selected) {
    if (target.sourcePictureId == null) continue;
    const list = targetIdsBySource.get(target.sourcePictureId) ?? [];
    list.push(target.targetId);
    targetIdsBySource.set(target.sourcePictureId, list);
  }

  return {
    preview,
    coverage,
    sourceIds: [...targetIdsBySource.keys()].sort(),
    targetIdsBySource,
  };
}
