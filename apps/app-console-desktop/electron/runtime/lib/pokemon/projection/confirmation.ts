import { and, desc, eq, inArray } from 'drizzle-orm';

import {
  CardIdentityAllocation,
  CardIdentityBaseline,
  CardIdentityDriftEvent,
  CardIdentityHistory,
  CardSourceMapping,
} from '@tcg-cards/db/schema/local/pokemon';
import type {
  PokemonProjectionDriftConfirmation,
  PokemonProjectionDriftConfirmationCard,
  PokemonProjectionDriftEvent,
  PokemonProjectionIdentityHistoryEntry,
} from '@tcg-cards/model/pokemon/projection';

import type { LocalDb } from '../../hearthstone/hsdata-local-db';
import {
  snapshotFromBaseline,
  snapshotFromIdentity,
  sortSourceKeys,
  type IdentityBaselineSnapshot,
} from './drift';
import {
  allocatePokemonCardId,
  compareCodePoints,
  compareNewCandidates,
  type ProjectionSourceKey,
} from './identity';
import { computeProjection, type ProjectedCardIdentity } from './project';
import { loadProjectionState, loadSourceRows } from './run';

/** Converts a database timestamp value into its ISO string representation. */
function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Maps one persisted drift event row into the desktop contract. */
function mapDriftEventRow(row: typeof CardIdentityDriftEvent.$inferSelect): PokemonProjectionDriftEvent {
  return {
    id:          row.id,
    taskRunId:   row.taskRunId,
    cardId:      row.cardId ?? null,
    type:        row.type,
    status:      row.status,
    message:     row.message,
    beforeState: row.beforeState ?? null,
    afterState:  row.afterState ?? null,
    sourceKeys:  row.sourceKeys,
    confirmedAt: row.confirmedAt ? toIsoString(row.confirmedAt) : null,
    createdAt:   toIsoString(row.createdAt),
    updatedAt:   toIsoString(row.updatedAt),
  };
}

/** Maps one persisted identity history row into the desktop contract. */
function mapHistoryRow(row: typeof CardIdentityHistory.$inferSelect): PokemonProjectionIdentityHistoryEntry {
  return {
    id:             row.id,
    cardId:         row.cardId,
    action:         row.action,
    taskRunId:      row.taskRunId,
    previousCardId: row.previousCardId ?? null,
    detail:         row.detail,
    createdAt:      toIsoString(row.createdAt),
  };
}

/** Lists pending identity drift events awaiting maintainer confirmation, newest first. */
export async function listPendingDriftEvents(database: LocalDb): Promise<PokemonProjectionDriftEvent[]> {
  const rows = await database.select().from(CardIdentityDriftEvent)
    .where(eq(CardIdentityDriftEvent.status, 'pending'))
    .orderBy(desc(CardIdentityDriftEvent.createdAt), desc(CardIdentityDriftEvent.id));
  return rows.map(mapDriftEventRow);
}

/** Lists recent card identity history rows, newest first. */
export async function listIdentityHistory(
  database: LocalDb,
  limit = 100,
): Promise<PokemonProjectionIdentityHistoryEntry[]> {
  const boundedLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
  const rows = await database.select().from(CardIdentityHistory)
    .orderBy(desc(CardIdentityHistory.createdAt), desc(CardIdentityHistory.id))
    .limit(boundedLimit);
  return rows.map(mapHistoryRow);
}

/** Reads a plain record value from stored event state. */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Extracts source card keys embedded in one stored snapshot record. */
function sourceKeysFromState(value: unknown): ProjectionSourceKey[] {
  const record = asRecord(value);
  if (!record || !Array.isArray(record.sourceKeys)) return [];
  return record.sourceKeys.flatMap(entry => {
    const key = asRecord(entry);
    if (!key || typeof key.setId !== 'string' || typeof key.cardId !== 'string') return [];
    return [{ setId: key.setId, cardId: key.cardId }];
  });
}

/** Collects all source card keys associated with one drift event row. */
function driftEventSourceKeys(row: typeof CardIdentityDriftEvent.$inferSelect): ProjectionSourceKey[] {
  const keys = [
    ...row.sourceKeys,
    ...sourceKeysFromState(row.beforeState),
    ...sourceKeysFromState(row.afterState),
  ];
  const unique = new Map<string, ProjectionSourceKey>();
  for (const key of keys) {
    unique.set(`${key.setId}\u0000${key.cardId}`, key);
  }
  return [...unique.values()].map(key => ({ setId: key.setId, cardId: key.cardId }));
}

/** Orders source keys deterministically for comparisons and history detail. */
function canonicalSourceKeys(keys: readonly ProjectionSourceKey[]): ProjectionSourceKey[] {
  return sortSourceKeys(keys).map(key => ({ setId: key.setId, cardId: key.cardId }));
}

/** Compares two source key lists as sets after deterministic sorting. */
function sameSourceKeys(left: readonly ProjectionSourceKey[], right: readonly ProjectionSourceKey[]): boolean {
  const leftKeys = canonicalSourceKeys(left);
  const rightKeys = canonicalSourceKeys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key, index) => (
    key.setId === rightKeys[index]!.setId && key.cardId === rightKeys[index]!.cardId
  ));
}

/** Compares expected and persisted baseline snapshots for an effective change. */
function snapshotsEqual(left: IdentityBaselineSnapshot, right: IdentityBaselineSnapshot): boolean {
  return left.cardId === right.cardId
    && left.slug === right.slug
    && left.kind === right.kind
    && left.hashInput === right.hashInput
    && left.representative.setId === right.representative.setId
    && left.representative.cardId === right.representative.cardId
    && sameSourceKeys(left.sourceKeys, right.sourceKeys)
    && left.minSourceKey.setId === right.minSourceKey.setId
    && left.minSourceKey.cardId === right.minSourceKey.cardId
    && left.allocationRetry === right.allocationRetry
    && left.algorithmVersion === right.algorithmVersion;
}

/** Serializes one baseline snapshot for immutable history detail storage. */
function snapshotDetail(snapshot: IdentityBaselineSnapshot): Record<string, unknown> {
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

/** Finds the current computed identity referenced by one persisted drift event. */
function resolveEventIdentity(
  row:         typeof CardIdentityDriftEvent.$inferSelect,
  byCardId:    ReadonlyMap<string, ProjectedCardIdentity>,
  identities:  readonly ProjectedCardIdentity[],
): ProjectedCardIdentity {
  if (row.cardId) {
    const direct = byCardId.get(row.cardId);
    if (direct) return direct;
  }
  const eventKeys = new Set(driftEventSourceKeys(row).map(key => `${key.setId}\u0000${key.cardId}`));
  const matches = identities.filter(identity => (
    identity.sourceKeys.some(key => eventKeys.has(`${key.setId}\u0000${key.cardId}`))
  ));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new Error('所选身份变化同时对应多张卡牌，无法直接确认，请刷新后重试。');
  }
  throw new Error('所选身份变化对应的卡牌已不存在，请刷新后重试。');
}

/** One card baseline update planned by a confirmation request. */
interface ConfirmationOperation {
  identity:  ProjectedCardIdentity;
  baseline:  typeof CardIdentityBaseline.$inferSelect;
  before:    IdentityBaselineSnapshot;
  after:     IdentityBaselineSnapshot;
  changed:   boolean;
  oldCardId: string;
  newCardId: string;
}

/** Confirms selected drift events, updating affected card baselines and recomputing cardIds. */
export async function confirmDriftEvents(
  database: LocalDb,
  eventIds: readonly string[],
): Promise<PokemonProjectionDriftConfirmation> {
  const uniqueEventIds = [...new Set(eventIds)];
  if (uniqueEventIds.length === 0) {
    throw new Error('请选择要确认的身份变化。');
  }

  return await database.transaction(async tx => {
    const eventRows = await tx.select().from(CardIdentityDriftEvent)
      .where(inArray(CardIdentityDriftEvent.id, uniqueEventIds));
    if (eventRows.length !== uniqueEventIds.length) {
      throw new Error('部分身份变化不存在，请刷新后重试。');
    }
    if (eventRows.some(row => row.status !== 'pending')) {
      throw new Error('所选身份变化已处理或已失效，请刷新后重试。');
    }
    if (eventRows.some(row => row.cardId == null || row.beforeState == null || row.afterState == null)) {
      throw new Error('所选身份变化无法直接确认，请先修正来源资料或人工身份决定。');
    }

    const source = await loadSourceRows(tx);
    const state = await loadProjectionState(tx);
    const computed = computeProjection({
      ...source,
      mappings:    state.mappings,
      identities:  state.identities,
      decisions:   state.decisions,
      corrections: state.corrections,
    });
    const identityByCardId = new Map(computed.cardIdentities.map(identity => [identity.cardId, identity]));

    // Multiple selected event types can describe the same card, so confirmations
    // are grouped by the card identity each event resolves to.
    const identityKeyByEvent = new Map<string, string>();
    const selectedIdentityByKey = new Map<string, ProjectedCardIdentity>();
    for (const row of eventRows) {
      const identity = resolveEventIdentity(row, identityByCardId, computed.cardIdentities);
      identityKeyByEvent.set(row.id, identity.cardId);
      selectedIdentityByKey.set(identity.cardId, identity);
    }

    const baselineByCardId = new Map(state.baselines.map(row => [row.cardId, row]));
    const operations: Array<Omit<ConfirmationOperation, 'after' | 'changed' | 'newCardId'>> = [];
    for (const identity of selectedIdentityByKey.values()) {
      const baseline = baselineByCardId.get(identity.cardId);
      if (!baseline) {
        throw new Error('所选卡牌的身份基线缺失，请重新执行投影后再试。');
      }
      operations.push({
        identity,
        baseline,
        before:    snapshotFromBaseline(baseline),
        oldCardId: identity.cardId,
      });
    }

    const occupied = new Set<string>();
    for (const row of state.identities) occupied.add(row.cardId);
    for (const row of state.baselines) occupied.add(row.cardId);
    for (const row of state.mappings) occupied.add(row.cardId);
    for (const identity of computed.cardIdentities) occupied.add(identity.cardId);
    for (const operation of operations) occupied.delete(operation.oldCardId);

    const orderedOperations = [...operations].sort((left, right) => compareNewCandidates(
      {
        key:          left.identity.cardId,
        slug:         left.identity.slug,
        kind:         left.identity.kind,
        hashInput:    left.identity.hashInput,
        minSourceKey: left.identity.minSourceKey,
      },
      {
        key:          right.identity.cardId,
        slug:         right.identity.slug,
        kind:         right.identity.kind,
        hashInput:    right.identity.hashInput,
        minSourceKey: right.identity.minSourceKey,
      },
    ));

    const planned: ConfirmationOperation[] = orderedOperations.map(operation => {
      const identity = operation.identity;
      if (!identity.slug) {
        throw new Error('所选卡牌缺少可信英文名称，无法重算卡牌标识。');
      }
      let allocation: { cardId: string, retry: number };
      if (identity.kind === 'pokemon') {
        allocation = allocatePokemonCardId(identity.slug, identity.hashInput, occupied);
      } else {
        if (occupied.has(identity.slug)) {
          throw new Error(`卡牌名称“${identity.slug}”对应多张不同卡牌，需要先补充人工身份决定。`);
        }
        allocation = { cardId: identity.slug, retry: 0 };
      }
      occupied.add(allocation.cardId);

      const after: IdentityBaselineSnapshot = {
        ...snapshotFromIdentity(identity),
        cardId:          allocation.cardId,
        sourceKeys:      canonicalSourceKeys(identity.sourceKeys),
        allocationRetry: allocation.retry,
      };
      return {
        ...operation,
        after,
        newCardId: allocation.cardId,
        changed:   !snapshotsEqual(operation.before, after),
      };
    });

    const now = new Date();
    const confirmationTaskRunId = [...eventRows]
      .sort((left, right) => (
        new Date(toIsoString(right.createdAt)).getTime() - new Date(toIsoString(left.createdAt)).getTime()
      ))[0]!.taskRunId;

    const keyChangeOperations = planned.filter(operation => operation.oldCardId !== operation.newCardId);
    const oldAllocationRows = keyChangeOperations.length > 0
      ? await tx.select().from(CardIdentityAllocation)
        .where(inArray(CardIdentityAllocation.cardId, keyChangeOperations.map(operation => operation.oldCardId)))
      : [];
    const allocationCreatedAtByCardId = new Map(
      oldAllocationRows.map(row => [row.cardId, row.createdAt]),
    );

    if (keyChangeOperations.length > 0) {
      const oldKeys = keyChangeOperations.map(operation => operation.oldCardId);
      await tx.delete(CardIdentityBaseline).where(inArray(CardIdentityBaseline.cardId, oldKeys));
      await tx.delete(CardIdentityAllocation).where(inArray(CardIdentityAllocation.cardId, oldKeys));
    }

    for (const operation of planned) {
      if (!operation.changed) continue;
      if (operation.oldCardId === operation.newCardId) {
        await tx.update(CardIdentityBaseline)
          .set({
            slug:                 operation.after.slug,
            kind:                 operation.after.kind,
            hashInput:            operation.after.hashInput,
            representativeSetId:  operation.after.representative.setId,
            representativeCardId: operation.after.representative.cardId,
            sourceKeys:           operation.after.sourceKeys,
            minSourceSetId:       operation.after.minSourceKey.setId,
            minSourceCardId:      operation.after.minSourceKey.cardId,
            allocationRetry:      operation.after.allocationRetry,
            algorithmVersion:     operation.after.algorithmVersion,
            updatedAt:            now,
          })
          .where(eq(CardIdentityBaseline.cardId, operation.oldCardId));
        continue;
      }
      await tx.insert(CardIdentityBaseline).values({
        cardId:               operation.newCardId,
        slug:                 operation.after.slug,
        kind:                 operation.after.kind,
        hashInput:            operation.after.hashInput,
        representativeSetId:  operation.after.representative.setId,
        representativeCardId: operation.after.representative.cardId,
        sourceKeys:           operation.after.sourceKeys,
        minSourceSetId:       operation.after.minSourceKey.setId,
        minSourceCardId:      operation.after.minSourceKey.cardId,
        allocationRetry:      operation.after.allocationRetry,
        algorithmVersion:     operation.after.algorithmVersion,
        createdAt:            operation.baseline.createdAt,
        updatedAt:            now,
      });
    }

    for (const operation of planned) {
      if (operation.oldCardId === operation.newCardId) {
        await tx.update(CardIdentityAllocation)
          .set({
            slug:                 operation.after.slug,
            kind:                 operation.after.kind,
            hashInput:            operation.after.hashInput,
            representativeSetId:  operation.after.representative.setId,
            representativeCardId: operation.after.representative.cardId,
            sourceKeys:           operation.after.sourceKeys,
          })
          .where(eq(CardIdentityAllocation.cardId, operation.oldCardId));
        continue;
      }
      await tx.insert(CardIdentityAllocation).values({
        cardId:               operation.newCardId,
        slug:                 operation.after.slug,
        kind:                 operation.after.kind,
        hashInput:            operation.after.hashInput,
        representativeSetId:  operation.after.representative.setId,
        representativeCardId: operation.after.representative.cardId,
        sourceKeys:           operation.after.sourceKeys,
        createdAt:            allocationCreatedAtByCardId.get(operation.oldCardId) ?? now,
      });
    }

    // Re-point each persisted source mapping row by its source key so simultaneous
    // cardId swaps cannot overwrite mappings that another update already rewrote.
    const mappingTargetByOldId = new Map(
      planned.map(operation => [operation.oldCardId, operation.newCardId]),
    );
    for (const mapping of state.mappings) {
      const target = mappingTargetByOldId.get(mapping.cardId);
      if (!target || target === mapping.cardId) continue;
      await tx.update(CardSourceMapping)
        .set({ cardId: target, updatedAt: now })
        .where(and(
          eq(CardSourceMapping.sourceSetId, mapping.sourceSetId),
          eq(CardSourceMapping.sourceCardId, mapping.sourceCardId),
        ));
    }

    const historyRows: Array<typeof CardIdentityHistory.$inferInsert> = [];
    for (const operation of planned) {
      if (!operation.changed) continue;
      const relatedEvents = eventRows.filter(row => (
        identityKeyByEvent.get(row.id) === operation.identity.cardId
      ));
      const detail = {
        before:          snapshotDetail(operation.before),
        after:           snapshotDetail(operation.after),
        confirmedEvents: relatedEvents.map(row => ({
          id:      row.id,
          type:    row.type,
          message: row.message,
        })),
      };
      historyRows.push({
        cardId:         operation.newCardId,
        action:         'baseline_confirmed',
        taskRunId:      confirmationTaskRunId,
        previousCardId: null,
        detail,
        createdAt:      now,
      });
      if (operation.oldCardId !== operation.newCardId) {
        historyRows.push({
          cardId:         operation.newCardId,
          action:         'card_id_changed',
          taskRunId:      confirmationTaskRunId,
          previousCardId: operation.oldCardId,
          detail,
          createdAt:      now,
        });
      }
    }
    if (historyRows.length > 0) {
      await tx.insert(CardIdentityHistory).values(historyRows);
    }

    const operationByOldId = new Map(planned.map(operation => [operation.oldCardId, operation]));
    for (const row of eventRows) {
      const identityKey = identityKeyByEvent.get(row.id)!;
      const operation = operationByOldId.get(identityKey);
      if (!operation) continue;
      await tx.update(CardIdentityDriftEvent)
        .set({
          status:       'confirmed',
          confirmedAt:  now,
          confirmation: {
            previousCardId: operation.oldCardId,
            cardId:         operation.newCardId,
            cardIdChanged:  operation.oldCardId !== operation.newCardId,
            slug:           operation.after.slug,
          },
          updatedAt: now,
        })
        .where(eq(CardIdentityDriftEvent.id, row.id));
    }

    const updatedCards: PokemonProjectionDriftConfirmationCard[] = planned
      .map(operation => ({
        previousCardId: operation.oldCardId,
        cardId:         operation.newCardId,
        slug:           operation.after.slug,
        kind:           operation.after.kind,
        sourceKeys:     canonicalSourceKeys(operation.after.sourceKeys),
        cardIdChanged:  operation.oldCardId !== operation.newCardId,
      }))
      .sort((left, right) => (
        compareCodePoints(left.cardId, right.cardId)
        || compareCodePoints(left.previousCardId, right.previousCardId)
      ));

    return {
      confirmedEvents: eventRows.length,
      updatedCards,
    };
  });
}
