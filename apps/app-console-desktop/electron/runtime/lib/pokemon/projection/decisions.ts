import { asc, eq } from 'drizzle-orm';

import { CardIdentityDecision } from '@tcg-cards/db/schema/local/pokemon';
import type {
  PokemonIdentityDecision,
  PokemonIdentityDecisionDraft,
  PokemonSourceKey,
} from '@tcg-cards/model/pokemon/projection';

import type { LocalDb } from '../../hearthstone/hsdata-local-db';

/** Normalized decision fields ready for database writes. */
interface NormalizedDecisionDraft {
  kind:       PokemonIdentityDecisionDraft['kind'];
  sourceKeys: PokemonSourceKey[];
  value:      string | null;
  targetKey:  PokemonSourceKey | null;
  note:       string | null;
}

/** Trims one source card key while preserving its full set identifier and number. */
function normalizeSourceKey(key: PokemonSourceKey): PokemonSourceKey {
  return { setId: key.setId.trim(), cardId: key.cardId.trim() };
}

/** Validates and trims one decision draft with maintainer-facing errors. */
export function normalizeIdentityDecisionDraft(input: PokemonIdentityDecisionDraft): NormalizedDecisionDraft {
  const sourceKeys = input.sourceKeys.map(normalizeSourceKey);
  if (sourceKeys.length === 0) {
    throw new Error('请至少填写一张来源卡。');
  }
  const seen = new Set<string>();
  for (const key of sourceKeys) {
    const identifier = `${key.setId}\u0000${key.cardId}`;
    if (!key.setId || !key.cardId) {
      throw new Error('来源卡的系列和卡号都不能为空。');
    }
    if (seen.has(identifier)) {
      throw new Error('来源卡不能重复填写。');
    }
    seen.add(identifier);
  }
  const targetKey = input.targetKey ? normalizeSourceKey(input.targetKey) : null;
  if (targetKey && (!targetKey.setId || !targetKey.cardId)) {
    throw new Error('目标来源卡的系列和卡号都不能为空。');
  }
  const note = input.note?.trim() ? input.note.trim() : null;

  if (input.kind === 'manual_label' || input.kind === 'trusted_english_name') {
    if (targetKey != null) {
      throw new Error('该决定类型不需要填写目标来源卡。');
    }
    const value = input.value?.trim() ?? '';
    if (!value) {
      throw new Error(input.kind === 'manual_label' ? '请填写区分标识。' : '请填写可信英文名。');
    }
    return { kind: input.kind, sourceKeys, value, targetKey: null, note };
  }

  if (input.value != null) {
    throw new Error('该决定类型不需要填写标识内容。');
  }

  if (input.kind === 'assignment') {
    if (targetKey == null) {
      throw new Error('归属决定需要指定目标来源卡。');
    }
    return { kind: input.kind, sourceKeys, value: null, targetKey, note };
  }

  if (input.kind === 'force_merge') {
    const distinct = new Set([
      ...sourceKeys.map(key => `${key.setId}\u0000${key.cardId}`),
      ...(targetKey ? [`${targetKey.setId}\u0000${targetKey.cardId}`] : []),
    ]);
    if (distinct.size < 2) {
      throw new Error('强制合并至少需要两张不同的来源卡。');
    }
    return { kind: input.kind, sourceKeys, value: null, targetKey, note };
  }

  if (targetKey != null) {
    throw new Error('禁止合并不需要填写目标来源卡。');
  }
  if (sourceKeys.length < 2) {
    throw new Error('禁止合并至少需要两张不同的来源卡。');
  }
  return { kind: input.kind, sourceKeys, value: null, targetKey: null, note };
}

/** Maps one persisted decision row into the shared desktop contract. */
function mapDecisionRow(row: typeof CardIdentityDecision.$inferSelect): PokemonIdentityDecision {
  return {
    id:         row.id,
    kind:       row.kind,
    sourceKeys: row.sourceKeys,
    value:      row.value,
    targetKey:  row.targetKey ?? null,
    enabled:    row.enabled,
    note:       row.note,
    createdAt:  row.createdAt.toISOString(),
    updatedAt:  row.updatedAt.toISOString(),
  };
}

/** Lists all manual identity decisions in stable creation order. */
export async function listIdentityDecisions(database: LocalDb): Promise<PokemonIdentityDecision[]> {
  const rows = await database.select().from(CardIdentityDecision)
    .orderBy(asc(CardIdentityDecision.createdAt), asc(CardIdentityDecision.id));
  return rows.map(mapDecisionRow);
}

/** Creates one enabled manual identity decision. */
export async function createIdentityDecision(
  database: LocalDb,
  input:    PokemonIdentityDecisionDraft,
): Promise<PokemonIdentityDecision> {
  const draft = normalizeIdentityDecisionDraft(input);
  const [row] = await database.insert(CardIdentityDecision).values({
    ...draft,
    enabled: true,
  }).returning();
  return mapDecisionRow(row!);
}

/** Updates one manual identity decision's content while preserving its enabled state. */
export async function updateIdentityDecision(
  database: LocalDb,
  id:       string,
  input:    PokemonIdentityDecisionDraft,
): Promise<PokemonIdentityDecision> {
  const draft = normalizeIdentityDecisionDraft(input);
  const [row] = await database.update(CardIdentityDecision)
    .set({ ...draft, updatedAt: new Date() })
    .where(eq(CardIdentityDecision.id, id))
    .returning();
  if (!row) {
    throw new Error('人工身份决定不存在。');
  }
  return mapDecisionRow(row);
}

/** Enables or disables one manual identity decision. */
export async function setIdentityDecisionEnabled(
  database: LocalDb,
  id:       string,
  enabled:  boolean,
): Promise<PokemonIdentityDecision> {
  const [row] = await database.update(CardIdentityDecision)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(CardIdentityDecision.id, id))
    .returning();
  if (!row) {
    throw new Error('人工身份决定不存在。');
  }
  return mapDecisionRow(row);
}
