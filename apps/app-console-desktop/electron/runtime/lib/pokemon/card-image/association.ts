import type {
  DesiredCardImagePrintTarget,
  DesiredCardImageSourceVariant,
} from '../projection/project';

/** Source locator identifying one materialized source variant target. */
type SourceLocator = Pick<
  DesiredCardImageSourceVariant,
  'sourceSetId' | 'sourceCardId' | 'variantId'
>;

/** Materials facts for one projected or previously materialized source variant. */
export interface VariantFacts {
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

/** Locators and latest source picture id for one desired surface target row. */
export interface DesiredTargetFacts {
  sourceSetId:     string;
  sourceCardId:    string;
  sourceVariantId: string;
  slotKind:        'source' | 'default' | 'finish';
  finish:          string | null;
  printCardId:     string | null;
  printSet:        string | null;
  printNumber:     string | null;
  printLang:       string | null;
  sourcePictureId: string | null;
}

/** Existing target row facts plus image evidence used to decide association handling. */
export interface ExistingTargetFacts extends DesiredTargetFacts {
  id:                         string;
  active:                     boolean;
  manualAssetKey:             string | null;
  associationSourcePictureId: string | null;
  hasHistory:                 boolean;
  hasPendingAmbiguityReview:  boolean;
}

/** One existing target paired with the desired target row that owns its identity. */
export interface MatchedTarget {
  targetId: string;
  existing: ExistingTargetFacts;
  desired:  DesiredTargetFacts;
}

/** One existing target whose print ownership needs maintainer confirmation. */
export interface AmbiguousTarget {
  targetId:               string;
  existing:               ExistingTargetFacts;
  candidates:             DesiredTargetFacts[];
  preserveExistingReview: boolean;
}

/** Complete association reconciliation plan derived from one catalog snapshot. */
export interface AssociationPlan {
  matched:     MatchedTarget[];
  reassigned:  MatchedTarget[];
  deactivated: ExistingTargetFacts[];
  ambiguous:   AmbiguousTarget[];
  inserted:    DesiredTargetFacts[];
}

/** Builds a stable locator key for one source variant or target row. */
export function sourceLocatorKey(setId: string, cardId: string, variantId: string): string {
  return `${setId}\u0000${cardId}\u0000${variantId}`;
}

/** Builds the locator key for one desired target row. */
export function desiredTargetKey(target: Pick<DesiredTargetFacts, 'sourceSetId' | 'sourceCardId' | 'sourceVariantId'>): string {
  return sourceLocatorKey(target.sourceSetId, target.sourceCardId, target.sourceVariantId);
}

/** Builds the locator key for one source variant fact row. */
function variantLocatorKey(variant: SourceLocator): string {
  return sourceLocatorKey(variant.sourceSetId, variant.sourceCardId, variant.variantId);
}

/** Materializes desired target rows from source variants and projected print slots. */
export function buildDesiredTargetRows(
  variants: readonly DesiredCardImageSourceVariant[],
  printTargets: readonly DesiredCardImagePrintTarget[],
): DesiredTargetFacts[] {
  const bySource = new Map<string, DesiredCardImagePrintTarget>();
  for (const target of printTargets) {
    bySource.set(
      sourceLocatorKey(target.sourceSetId, target.sourceCardId, target.sourceVariantId),
      target,
    );
  }

  const rows: DesiredTargetFacts[] = [];
  for (const variant of variants) {
    const key = variantLocatorKey(variant);
    const mapped = bySource.get(key);
    rows.push({
      sourceSetId:     variant.sourceSetId,
      sourceCardId:    variant.sourceCardId,
      sourceVariantId: variant.variantId,
      slotKind:        mapped?.slotKind ?? 'source',
      finish:          mapped?.finish ?? null,
      printCardId:     mapped?.printCardId ?? null,
      printSet:        mapped?.printSet ?? null,
      printNumber:     mapped?.printNumber ?? null,
      printLang:       mapped?.printLang ?? null,
      sourcePictureId: variant.sourcePictureId,
    });
  }
  return rows;
}

/** Reports whether an existing target has image association or manual history worth confirming. */
function hasImageEvidence(target: ExistingTargetFacts): boolean {
  return target.manualAssetKey != null
    || target.associationSourcePictureId != null
    || target.hasHistory;
}

/**
 * Reports whether a desired print slot is compatible with one orphaned existing
 * target using the previous Print coordinates and source variant characteristics,
 * deliberately excluding the old card/variant id and Print number that renumbering,
 * splitting or merging can change.
 */
function matchesOrphan(
  orphan: ExistingTargetFacts,
  desired: DesiredTargetFacts,
  oldVariant: VariantFacts | undefined,
  desiredVariant: VariantFacts | undefined,
): boolean {
  if (orphan.printCardId == null || orphan.slotKind === 'source') return false;
  if (desired.printCardId == null || desired.slotKind === 'source') return false;
  if (!oldVariant || !desiredVariant) return false;
  if (orphan.printCardId !== desired.printCardId) return false;
  if (orphan.printSet !== desired.printSet) return false;
  if (orphan.printLang !== desired.printLang) return false;
  if (orphan.slotKind !== desired.slotKind) return false;
  if ((orphan.finish ?? null) !== (desired.finish ?? null)) return false;
  if (oldVariant.language !== desiredVariant.language) return false;
  if (oldVariant.finish !== desiredVariant.finish) return false;
  if (oldVariant.isDefaultVariant !== desiredVariant.isDefaultVariant) return false;
  return oldVariant.splitKey === desiredVariant.splitKey;
}

/**
 * Plans how existing target rows move onto the newly projected source variants and
 * Print slots. Identical source locators always keep their target id. Orphans with
 * a unique compatible desired slot transfer in place, leaving multiple matches,
 * collisions, or competing orphans for maintainer confirmation. Orphans without
 * image evidence simply retire instead of creating confirmation noise.
 */
export function planCardImageAssociations(input: {
  desiredVariants:  readonly VariantFacts[];
  desiredTargets:   readonly DesiredTargetFacts[];
  existingVariants: readonly VariantFacts[];
  existingTargets:  readonly ExistingTargetFacts[];
}): AssociationPlan {
  const desiredByKey = new Map(input.desiredTargets.map(target => [desiredTargetKey(target), target]));
  const existingVariantByKey = new Map(input.existingVariants.map(variant => [variantLocatorKey(variant), variant]));
  const desiredVariantByKey = new Map(input.desiredVariants.map(variant => [variantLocatorKey(variant), variant]));
  const directExistingByKey = new Map<string, ExistingTargetFacts>();
  const matched: MatchedTarget[] = [];

  for (const existing of input.existingTargets) {
    const key = sourceLocatorKey(existing.sourceSetId, existing.sourceCardId, existing.sourceVariantId);
    const desired = desiredByKey.get(key);
    if (!desired) continue;
    directExistingByKey.set(key, existing);
    matched.push({ targetId: existing.id, existing, desired });
  }

  const orphanCandidates = new Map<string, DesiredTargetFacts[]>();
  const candidateClaimCount = new Map<string, number>();
  for (const existing of input.existingTargets) {
    const key = sourceLocatorKey(existing.sourceSetId, existing.sourceCardId, existing.sourceVariantId);
    if (directExistingByKey.has(key)) continue;
    if (existing.hasPendingAmbiguityReview) {
      orphanCandidates.set(existing.id, []);
      continue;
    }
    const oldVariant = existingVariantByKey.get(key);
    const candidates = input.desiredTargets.filter(desired => matchesOrphan(
      existing,
      desired,
      oldVariant,
      desiredVariantByKey.get(desiredTargetKey(desired)),
    ));
    orphanCandidates.set(existing.id, candidates);
    for (const candidate of candidates) {
      const candidateKey = desiredTargetKey(candidate);
      candidateClaimCount.set(candidateKey, (candidateClaimCount.get(candidateKey) ?? 0) + 1);
    }
  }

  const reassigned: MatchedTarget[] = [];
  const deactivated: ExistingTargetFacts[] = [];
  const ambiguous: AmbiguousTarget[] = [];
  const reassignedDesiredKeys = new Set<string>();

  for (const existing of input.existingTargets) {
    const key = sourceLocatorKey(existing.sourceSetId, existing.sourceCardId, existing.sourceVariantId);
    if (directExistingByKey.has(key)) continue;

    const candidates = orphanCandidates.get(existing.id) ?? [];
    if (existing.hasPendingAmbiguityReview) {
      ambiguous.push({
        targetId:               existing.id,
        existing,
        candidates:             [],
        preserveExistingReview: true,
      });
      continue;
    }

    if (candidates.length === 0) {
      deactivated.push(existing);
      continue;
    }

    if (candidates.length === 1) {
      const candidate = candidates[0]!;
      const candidateKey = desiredTargetKey(candidate);
      const uniquelyClaimed = !directExistingByKey.has(candidateKey)
        && (candidateClaimCount.get(candidateKey) ?? 0) === 1;
      if (uniquelyClaimed) {
        reassigned.push({ targetId: existing.id, existing, desired: candidate });
        reassignedDesiredKeys.add(candidateKey);
        continue;
      }
    }

    if (hasImageEvidence(existing)) {
      ambiguous.push({
        targetId:               existing.id,
        existing,
        candidates,
        preserveExistingReview: false,
      });
      continue;
    }
    deactivated.push(existing);
  }

  const inserted = input.desiredTargets.filter(desired => {
    const key = desiredTargetKey(desired);
    return !directExistingByKey.has(key) && !reassignedDesiredKeys.has(key);
  });

  return { matched, reassigned, deactivated, ambiguous, inserted };
}
