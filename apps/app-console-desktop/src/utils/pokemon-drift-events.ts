import type {
  PokemonProjectionDriftConfirmation,
  PokemonProjectionDriftEvent,
  PokemonProjectionIdentityHistoryEntry,
  PokemonSourceKey,
} from '@tcg-cards/model/pokemon/projection';

import { formatPokemonSourceKey } from './pokemon-identity-decision';

/** Bounded number of pending drift events displayed in the desktop list. */
export const driftEventDisplayLimit = 100;

/** One maintainer-facing detail line describing part of a drift change. */
export interface DriftDetailItem {
  label:  string;
  detail: string;
}

/** Returns whether one drift event can be confirmed by recomputing its card identity. */
export function isDriftEventConfirmable(event: PokemonProjectionDriftEvent): boolean {
  return event.cardId != null && event.beforeState != null && event.afterState != null;
}

/** Narrows a persisted event list to items that support direct baseline confirmation. */
export function confirmableDriftEvents(events: readonly PokemonProjectionDriftEvent[]): PokemonProjectionDriftEvent[] {
  return events.filter(isDriftEventConfirmable);
}

/** Keeps only selected IDs that still reference a confirmable event in the current list. */
export function selectedConfirmableEventIds(
  events:   readonly PokemonProjectionDriftEvent[],
  selected: readonly string[],
): string[] {
  const confirmable = new Set(confirmableDriftEvents(events).map(event => event.id));
  return [...new Set(selected)].filter(id => confirmable.has(id));
}

/** Toggles one confirmable event in the selection, ignoring non-confirmable rows. */
export function toggleDriftEventSelection(
  selected: readonly string[],
  event:    PokemonProjectionDriftEvent,
): string[] {
  if (!isDriftEventConfirmable(event)) {
    return [...selected];
  }
  const next = new Set(selected);
  if (next.has(event.id)) {
    next.delete(event.id);
  } else {
    next.add(event.id);
  }
  return [...next];
}

/** Returns whether every confirmable event in the list is currently selected. */
export function areAllConfirmableEventsSelected(
  events:   readonly PokemonProjectionDriftEvent[],
  selected: readonly string[],
): boolean {
  const confirmable = confirmableDriftEvents(events);
  if (confirmable.length === 0) return false;
  const selectedIds = new Set(selected);
  return confirmable.every(event => selectedIds.has(event.id));
}

/** Toggles selection of all confirmable events while leaving non-confirmable rows untouched. */
export function toggleAllConfirmableEvents(
  events:   readonly PokemonProjectionDriftEvent[],
  selected: readonly string[],
): string[] {
  const confirmable = confirmableDriftEvents(events);
  if (areAllConfirmableEventsSelected(events, selected)) {
    const confirmableIds = new Set(confirmable.map(event => event.id));
    return selected.filter(id => !confirmableIds.has(id));
  }
  const next = new Set(selected);
  for (const event of confirmable) {
    next.add(event.id);
  }
  return [...next];
}

/** Returns a bounded prefix of drift events for display. */
export function boundedDriftEvents(
  events: readonly PokemonProjectionDriftEvent[],
  limit = driftEventDisplayLimit,
): PokemonProjectionDriftEvent[] {
  return events.slice(0, Math.max(0, limit));
}

/** Maps one card kind to maintainer-facing copy. */
export function pokemonCardKindLabel(kind: string | null | undefined): string {
  if (kind === 'pokemon') return '宝可梦';
  if (kind === 'trainer') return '训练家';
  if (kind === 'energy') return '能量';
  if (kind === 'card') return '卡牌';
  return '卡牌';
}

/** Reads a plain record from unknown stored state. */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Reads a string field from unknown stored state. */
function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Reads a numeric field from unknown stored state. */
function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Reads a persisted source key field from unknown stored state. */
function asSourceKey(value: unknown): PokemonSourceKey | null {
  const record = asRecord(value);
  if (!record) return null;
  const setId = asString(record.setId);
  const cardId = asString(record.cardId);
  if (!setId || !cardId) return null;
  return { setId, cardId };
}

/** Reads a persisted source key list from unknown stored state. */
function asSourceKeys(value: unknown): PokemonSourceKey[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(asSourceKey)
    .filter((key): key is PokemonSourceKey => key !== null);
}

/** Compares two source key lists as sets and returns added and removed members. */
function diffSourceKeys(
  before: readonly PokemonSourceKey[],
  after:  readonly PokemonSourceKey[],
): { added: PokemonSourceKey[], removed: PokemonSourceKey[] } {
  const keyId = (key: PokemonSourceKey) => `${key.setId}\u0000${key.cardId}`;
  const beforeIds = new Set(before.map(keyId));
  const afterIds = new Set(after.map(keyId));
  return {
    added:   after.filter(key => !beforeIds.has(keyId(key))),
    removed: before.filter(key => !afterIds.has(keyId(key))),
  };
}

/** Builds maintainer-facing diff lines from before and after persisted states. */
export function driftEventDetailItems(event: PokemonProjectionDriftEvent): DriftDetailItem[] {
  const before = asRecord(event.beforeState);
  const after = asRecord(event.afterState);
  if (!before || !after) {
    return [];
  }

  const items: DriftDetailItem[] = [];
  const beforeCardId = asString(before.cardId);
  const afterCardId = asString(after.cardId);
  if (beforeCardId !== afterCardId) {
    items.push({ label: '卡牌标识', detail: `${beforeCardId ?? '—'} → ${afterCardId ?? '—'}` });
  }

  const beforeSlug = asString(before.slug);
  const afterSlug = asString(after.slug);
  if (beforeSlug !== afterSlug) {
    items.push({ label: '英文名称标识', detail: `${beforeSlug ?? '—'} → ${afterSlug ?? '—'}` });
  }

  const beforeKind = asString(before.kind);
  const afterKind = asString(after.kind);
  if (beforeKind !== afterKind) {
    items.push({
      label:  '卡牌类型',
      detail: `${pokemonCardKindLabel(beforeKind)} → ${pokemonCardKindLabel(afterKind)}`,
    });
  }

  if (before.hashInput !== after.hashInput) {
    items.push({ label: '规则资料', detail: '规则资料发生变化，确认后将采用当前资料。' });
  }

  const beforeRepresentative = asSourceKey(before.representative);
  const afterRepresentative = asSourceKey(after.representative);
  const beforeRepresentativeText = beforeRepresentative ? formatPokemonSourceKey(beforeRepresentative) : null;
  const afterRepresentativeText = afterRepresentative ? formatPokemonSourceKey(afterRepresentative) : null;
  if (beforeRepresentativeText !== afterRepresentativeText) {
    items.push({
      label:  '代表来源',
      detail: `${beforeRepresentativeText ?? '—'} → ${afterRepresentativeText ?? '—'}`,
    });
  }

  const membership = diffSourceKeys(asSourceKeys(before.sourceKeys), asSourceKeys(after.sourceKeys));
  if (membership.added.length > 0 || membership.removed.length > 0) {
    const parts: string[] = [];
    if (membership.added.length > 0) {
      parts.push(`新增 ${membership.added.map(formatPokemonSourceKey).join('、')}`);
    }
    if (membership.removed.length > 0) {
      parts.push(`移除 ${membership.removed.map(formatPokemonSourceKey).join('、')}`);
    }
    items.push({ label: '来源成员', detail: parts.join('；') });
  }

  const beforeRetry = asNumber(before.allocationRetry);
  const afterRetry = asNumber(after.allocationRetry);
  if (beforeRetry !== afterRetry) {
    items.push({
      label:  '同名卡标识顺位',
      detail: `${beforeRetry ?? '—'} → ${afterRetry ?? '—'}`,
    });
  }

  return items;
}

/** Maps one identity history action to maintainer-facing copy. */
export function identityHistoryActionLabel(action: string): string {
  switch (action) {
  case 'initial_allocation': return '首次分配';
  case 'manual_decision_updated': return '人工决定更新';
  case 'source_moved': return '来源地址变更';
  case 'baseline_confirmed': return '已确认身份变化';
  case 'card_id_changed': return '卡牌标识变更';
  case 'card_removed': return '卡牌移除';
  case 'card_restored': return '卡牌恢复';
  default: return '身份记录';
  }
}

/** Summarizes one history snapshot pair without exposing internal fields. */
function snapshotChangeSummary(before: Record<string, unknown>, after: Record<string, unknown>): string {
  const parts: string[] = [];
  const beforeCardId = asString(before.cardId);
  const afterCardId = asString(after.cardId);
  if (beforeCardId !== afterCardId) {
    parts.push(`卡牌标识 ${beforeCardId ?? '—'} → ${afterCardId ?? '—'}`);
  }
  const beforeSlug = asString(before.slug);
  const afterSlug = asString(after.slug);
  if (beforeSlug !== afterSlug) {
    parts.push(`英文名称标识 ${beforeSlug ?? '—'} → ${afterSlug ?? '—'}`);
  }
  const beforeKind = asString(before.kind);
  const afterKind = asString(after.kind);
  if (beforeKind !== afterKind) {
    parts.push(`卡牌类型 ${pokemonCardKindLabel(beforeKind)} → ${pokemonCardKindLabel(afterKind)}`);
  }
  if (before.hashInput !== after.hashInput) {
    parts.push('规则资料已更新');
  }
  const membership = diffSourceKeys(asSourceKeys(before.sourceKeys), asSourceKeys(after.sourceKeys));
  if (membership.added.length > 0 || membership.removed.length > 0) {
    parts.push('来源成员已更新');
  }
  return parts.length > 0 ? parts.join('；') : '身份资料已确认。';
}

/** Summarizes one identity history row for the desktop history list. */
export function identityHistorySummary(entry: PokemonProjectionIdentityHistoryEntry): string {
  const detail = asRecord(entry.detail) ?? {};
  const before = asRecord(detail.before);
  const after = asRecord(detail.after);
  if (before && after) {
    return snapshotChangeSummary(before, after);
  }
  if (entry.action === 'initial_allocation') {
    const slug = asString(detail.slug);
    return slug ? `英文名称标识 ${slug}` : '首次分配卡牌标识。';
  }
  if (entry.action === 'card_removed') {
    return '卡牌已从当前投影中移除。';
  }
  if (entry.action === 'card_restored') {
    return '卡牌已恢复到当前投影。';
  }
  return entry.previousCardId
    ? `卡牌标识 ${entry.previousCardId} → ${entry.cardId}`
    : '身份记录已更新。';
}

/** Formats a confirmation result into one concise business summary. */
export function driftConfirmationSummary(result: PokemonProjectionDriftConfirmation): string {
  const changed = result.updatedCards.filter(card => card.cardIdChanged);
  if (changed.length === 0) {
    return `已确认 ${result.confirmedEvents} 项身份变化。`;
  }
  const changes = changed
    .map(card => `${card.previousCardId} → ${card.cardId}`)
    .join('；');
  return `已确认 ${result.confirmedEvents} 项身份变化，更新卡牌标识：${changes}。`;
}
