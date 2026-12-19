import { createHash } from 'node:crypto';

import type {
  PokemonProjectionDriftGroup,
  PokemonProjectionDriftSummary,
  PokemonProjectionDriftType,
} from '@tcg-cards/model/pokemon/projection';

import { canonicalJson } from '../cardcorpus/canonical';
import type { ProjectionIdentityIssue, ProjectionSourceKey } from './identity';
import type { ProjectedCardIdentity } from './project';

/** Version of the frozen identity baseline input and allocation simulation rules. */
export const identityBaselineVersion = 'card-identity-baseline-v1';

const driftSampleLimit = 20;

const driftTypeOrder: readonly PokemonProjectionDriftType[] = [
  'identity_input_changed',
  'slug_changed',
  'kind_changed',
  'member_added',
  'member_removed',
  'members_merged',
  'members_split',
  'manual_decision_invalid',
  'allocation_order_changed',
  'short_code_collision_changed',
  'missing_required_data',
];

/** Frozen identity facts stored for one allocated Card. */
export interface IdentityBaselineSnapshot {
  cardId:           string;
  slug:             string;
  kind:             string;
  hashInput:        string;
  representative:   ProjectionSourceKey;
  sourceKeys:       ProjectionSourceKey[];
  minSourceKey:     ProjectionSourceKey;
  allocationRetry:  number;
  algorithmVersion: string;
}

/** Persisted baseline row shape needed for drift comparison. */
export interface ProjectionBaselineRow {
  cardId:               string;
  slug:                 string;
  kind:                 string;
  hashInput:            string;
  representativeSetId:  string;
  representativeCardId: string;
  sourceKeys:           ProjectionSourceKey[];
  minSourceSetId:       string;
  minSourceCardId:      string;
  allocationRetry:      number;
  algorithmVersion:     string;
}

/** One structured high-risk drift event ready for report grouping and persistence. */
export interface DriftEventInput {
  type:        PokemonProjectionDriftType;
  cardId:      string | null;
  message:     string;
  beforeState: Record<string, unknown> | null;
  afterState:  Record<string, unknown> | null;
  sourceKeys:  ProjectionSourceKey[];
}

/** One baseline update authorized by a manual merge decision or a source address move. */
export interface AuthorizedBaselineUpdate {
  cardId:            string;
  before:            IdentityBaselineSnapshot;
  after:             IdentityBaselineSnapshot;
  reason:            'manual_decision' | 'source_moved';
  addedSourceKeys:   ProjectionSourceKey[];
  removedSourceKeys: ProjectionSourceKey[];
}

/** Complete drift comparison result for one projection calculation. */
export interface BaselineDriftResult {
  blocking:        boolean;
  events:          DriftEventInput[];
  baselineInserts: Array<{ cardId: string, snapshot: IdentityBaselineSnapshot }>;
  baselineUpdates: AuthorizedBaselineUpdate[];
  removedCards:    Array<{ cardId: string, snapshot: IdentityBaselineSnapshot }>;
}

/** Builds a stable identifier for one source card key. */
function sourceKeyIdentifier(key: ProjectionSourceKey): string {
  return `${key.setId}\u0000${key.cardId}`;
}

/** Returns a deterministic copy of source keys sorted by set and card identifier. */
export function sortSourceKeys(keys: readonly ProjectionSourceKey[]): ProjectionSourceKey[] {
  return [...keys].sort((left, right) => (
    (left.setId < right.setId ? -1 : left.setId > right.setId ? 1 : 0)
    || (left.cardId < right.cardId ? -1 : left.cardId > right.cardId ? 1 : 0)
  ));
}

/** Converts one computed identity into its frozen baseline snapshot. */
export function snapshotFromIdentity(identity: ProjectedCardIdentity): IdentityBaselineSnapshot {
  return {
    cardId:           identity.cardId,
    slug:             identity.slug,
    kind:             identity.kind,
    hashInput:        identity.hashInput,
    representative:   identity.representative,
    sourceKeys:       sortSourceKeys(identity.sourceKeys),
    minSourceKey:     identity.minSourceKey,
    allocationRetry:  identity.allocationRetry,
    algorithmVersion: identityBaselineVersion,
  };
}

/** Converts one persisted baseline row into its snapshot shape. */
export function snapshotFromBaseline(row: ProjectionBaselineRow): IdentityBaselineSnapshot {
  return {
    cardId:           row.cardId,
    slug:             row.slug,
    kind:             row.kind,
    hashInput:        row.hashInput,
    representative:   { setId: row.representativeSetId, cardId: row.representativeCardId },
    sourceKeys:       sortSourceKeys(row.sourceKeys),
    minSourceKey:     { setId: row.minSourceSetId, cardId: row.minSourceCardId },
    allocationRetry:  row.allocationRetry,
    algorithmVersion: row.algorithmVersion,
  };
}

/** Keeps structured before/after state free of runtime-only fields. */
function eventState(snapshot: IdentityBaselineSnapshot): Record<string, unknown> {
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

/** Compares recomputed card identities against frozen baselines. */
export function analyzeBaselineDrift(input: {
  identities:               readonly ProjectedCardIdentity[];
  baselines:                readonly ProjectionBaselineRow[];
  manualDecisionSourceKeys: readonly ProjectionSourceKey[];
  movedSourceKeys:          readonly Array<{ from: ProjectionSourceKey, to: ProjectionSourceKey }>;
}): BaselineDriftResult {
  const baselineById = new Map(input.baselines.map(row => [row.cardId, row]));
  const currentIds = new Set(input.identities.map(identity => identity.cardId));
  const manualKeys = new Set(input.manualDecisionSourceKeys.map(sourceKeyIdentifier));
  const movedTargetByFrom = new Map(
    input.movedSourceKeys.map(entry => [sourceKeyIdentifier(entry.from), sourceKeyIdentifier(entry.to)]),
  );

  const events: DriftEventInput[] = [];
  const baselineInserts: BaselineDriftResult['baselineInserts'] = [];
  const baselineUpdates: BaselineDriftResult['baselineUpdates'] = [];

  for (const identity of input.identities) {
    const baseline = baselineById.get(identity.cardId);
    if (!baseline) {
      baselineInserts.push({ cardId: identity.cardId, snapshot: snapshotFromIdentity(identity) });
      continue;
    }

    const before = snapshotFromBaseline(baseline);
    const after = snapshotFromIdentity(identity);
    const beforeStates = eventState(before);
    const afterStates = eventState(after);
    const beforeKeys = new Map(baseline.sourceKeys.map(key => [sourceKeyIdentifier(key), key]));
    const afterKeys = new Map(identity.sourceKeys.map(key => [sourceKeyIdentifier(key), key]));
    const added = [...afterKeys.entries()]
      .filter(([identifier]) => !beforeKeys.has(identifier))
      .map(([, key]) => key);
    const removed = [...beforeKeys.entries()]
      .filter(([identifier]) => !afterKeys.has(identifier))
      .map(([, key]) => key);

    const unauthorizedAdded = added.filter(key => {
      const identifier = sourceKeyIdentifier(key);
      if (manualKeys.has(identifier)) return false;
      return !removed.some(removedKey => movedTargetByFrom.get(sourceKeyIdentifier(removedKey)) === identifier);
    });
    const unauthorizedRemoved = removed.filter(key => {
      const identifier = sourceKeyIdentifier(key);
      if (manualKeys.has(identifier)) return false;
      const target = movedTargetByFrom.get(identifier);
      return !(target && afterKeys.has(target));
    });

    let emitted = false;
    const pushEvent = (
      type:       PokemonProjectionDriftType,
      message:    string,
      sourceKeys: ProjectionSourceKey[] = identity.sourceKeys,
    ) => {
      emitted = true;
      events.push({
        type,
        cardId:      identity.cardId,
        message,
        beforeState: beforeStates,
        afterState:  afterStates,
        sourceKeys,
      });
    };

    if (identity.hashInput !== baseline.hashInput) {
      pushEvent('identity_input_changed', '卡牌的规则资料发生变化，需要确认后才能更新身份。');
    }
    if (identity.slug !== baseline.slug) {
      pushEvent('slug_changed', '卡牌的英文名称标识发生变化，需要确认后才能更新身份。');
    }
    if (identity.kind !== baseline.kind) {
      pushEvent('kind_changed', '卡牌类型发生变化，需要确认后才能更新身份。');
    }
    if (unauthorizedAdded.length > 0) {
      pushEvent('member_added', '已有卡牌增加了新的来源成员，需要确认后再合并。', unauthorizedAdded);
    }
    if (unauthorizedRemoved.length > 0) {
      pushEvent('member_removed', '已有卡牌移除了来源成员，需要确认后再拆分。', unauthorizedRemoved);
    }

    const slugOrInputChanged = identity.slug !== baseline.slug || identity.hashInput !== baseline.hashInput;
    const minSourceChanged = identity.minSourceKey.setId !== baseline.minSourceSetId
      || identity.minSourceKey.cardId !== baseline.minSourceCardId;
    const authorizedMembershipOnly = unauthorizedAdded.length === 0
      && unauthorizedRemoved.length === 0
      && (added.length > 0 || removed.length > 0);
    const sortKeyChanged = slugOrInputChanged || (minSourceChanged && !authorizedMembershipOnly);
    if (sortKeyChanged) {
      pushEvent('allocation_order_changed', '首次分配顺序发生变化，需要确认后重新核对卡牌标识。');
    }
    const retryChanged = identity.allocationRetry !== baseline.allocationRetry;
    const simulatedChangedWithoutSortKey = !sortKeyChanged && identity.simulatedCardId !== baseline.cardId;
    if (retryChanged || simulatedChangedWithoutSortKey) {
      pushEvent('short_code_collision_changed', '同名卡牌的短码碰撞重试顺序发生变化，需要确认后重新核对卡牌标识。');
    }
    if (baseline.algorithmVersion !== identityBaselineVersion) {
      pushEvent('allocation_order_changed', '身份分配规则版本发生变化，需要确认后重新核对卡牌标识。');
    }

    if (emitted) continue;
    if (added.length === 0 && removed.length === 0) continue;

    const movedRelated = added.some(key => {
      const identifier = sourceKeyIdentifier(key);
      return [...removed].some(removedKey => movedTargetByFrom.get(sourceKeyIdentifier(removedKey)) === identifier);
    }) || removed.some(key => movedTargetByFrom.has(sourceKeyIdentifier(key)));
    baselineUpdates.push({
      cardId:            identity.cardId,
      before,
      after,
      reason:            movedRelated ? 'source_moved' : 'manual_decision',
      addedSourceKeys:   added,
      removedSourceKeys: removed,
    });
  }

  const removedCards = input.baselines
    .filter(row => !currentIds.has(row.cardId))
    .map(row => ({ cardId: row.cardId, snapshot: snapshotFromBaseline(row) }));

  return {
    blocking: events.length > 0,
    events,
    baselineInserts,
    baselineUpdates,
    removedCards,
  };
}

/** Converts structured blocking issues into drift events. */
export function driftEventsFromIssues(issues: readonly ProjectionIdentityIssue[]): DriftEventInput[] {
  return issues.map(issue => ({
    type:        issue.type,
    cardId:      issue.cardId ?? null,
    message:     issue.message,
    beforeState: issue.beforeState ?? null,
    afterState:  issue.afterState ?? null,
    sourceKeys:  issue.sourceKeys ?? [],
  }));
}

/** Computes a stable fingerprint for one drift event so repeated runs reuse the same row. */
export function computeDriftFingerprint(event: DriftEventInput): string {
  return createHash('sha256').update(canonicalJson({
    cardId:      event.cardId,
    type:        event.type,
    message:     event.message,
    beforeState: event.beforeState,
    afterState:  event.afterState,
    sourceKeys:  event.sourceKeys,
  }), 'utf8').digest('hex');
}

/** Groups drift events into the bounded summary persisted in task results. */
export function buildDriftSummary(events: readonly DriftEventInput[]): PokemonProjectionDriftSummary {
  const groups = new Map<PokemonProjectionDriftType, PokemonProjectionDriftGroup>();
  for (const event of events) {
    let group = groups.get(event.type);
    if (!group) {
      group = { type: event.type, total: 0, samples: [] };
      groups.set(event.type, group);
    }
    group.total++;
    if (group.samples.length < driftSampleLimit) {
      group.samples.push({ cardId: event.cardId, message: event.message });
    }
  }
  return {
    blocking: events.length > 0,
    total:    events.length,
    groups:   [...groups.values()].sort((left, right) => (
      driftTypeOrder.indexOf(left.type) - driftTypeOrder.indexOf(right.type)
    )),
  };
}
