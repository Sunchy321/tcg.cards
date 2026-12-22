import { asc, eq } from 'drizzle-orm';

import { CardAmbitDecision } from '@tcg-cards/db/schema/local/pokemon';
import type {
  PokemonAmbitDecision,
  PokemonAmbitDecisionDraft,
  PokemonAmbitDecisionValue,
  PokemonSourceKey,
} from '@tcg-cards/model/pokemon/projection';

import type { LocalDb } from '../../local-db';

/** Normalized decision fields ready for database writes. */
interface NormalizedAmbitDecisionDraft {
  cardId:     string | null;
  sourceKeys: PokemonSourceKey[] | null;
  value:      PokemonAmbitDecisionValue;
  note:       string | null;
}

/** Trims one source card key while preserving its full set identifier and number. */
function normalizeSourceKey(key: PokemonSourceKey): PokemonSourceKey {
  return { setId: key.setId.trim(), cardId: key.cardId.trim() };
}

/** Rejects every ambit except the two values Pokémon maintainers can choose. */
function normalizeAmbitDecisionValue(value: string): PokemonAmbitDecisionValue {
  if (value !== 'primary' && value !== 'full') {
    throw new Error('收录范围只能设置为常规或全部。');
  }
  return value;
}

/** Validates and trims one decision draft with maintainer-facing errors. */
export function normalizeAmbitDecisionDraft(input: PokemonAmbitDecisionDraft): NormalizedAmbitDecisionDraft {
  const declaresCard = input.cardId != null;
  const declaresSource = input.sourceKeys != null;
  if (declaresCard && declaresSource) {
    throw new Error('决定目标只能填写卡牌标识或来源卡，不能同时填写。');
  }
  if (!declaresCard && !declaresSource) {
    throw new Error('请填写卡牌标识，或至少填写一张来源卡。');
  }

  const value = normalizeAmbitDecisionValue(input.value);
  const note = input.note?.trim() ? input.note.trim() : null;

  if (declaresCard) {
    const cardId = input.cardId!.trim();
    if (!cardId) {
      throw new Error('卡牌标识不能为空。');
    }
    return { cardId, sourceKeys: null, value, note };
  }

  const sourceKeys = input.sourceKeys!.map(normalizeSourceKey);
  if (sourceKeys.length === 0) {
    throw new Error('请至少填写一张来源卡。');
  }
  const seen = new Set<string>();
  for (const key of sourceKeys) {
    if (!key.setId || !key.cardId) {
      throw new Error('来源卡的系列和卡号都不能为空。');
    }
    const identifier = `${key.setId}\u0000${key.cardId}`;
    if (seen.has(identifier)) {
      throw new Error('来源卡不能重复填写。');
    }
    seen.add(identifier);
  }
  return { cardId: null, sourceKeys, value, note };
}

/** Maps one persisted decision row into the shared desktop contract. */
function mapAmbitDecisionRow(row: typeof CardAmbitDecision.$inferSelect): PokemonAmbitDecision {
  return {
    id:         row.id,
    cardId:     row.cardId,
    sourceKeys: row.sourceKeys,
    value:      normalizeAmbitDecisionValue(row.value),
    enabled:    row.enabled,
    note:       row.note,
    createdAt:  row.createdAt.toISOString(),
    updatedAt:  row.updatedAt.toISOString(),
  };
}

/** Lists all card ambit decisions in stable creation order. */
export async function listAmbitDecisions(database: LocalDb): Promise<PokemonAmbitDecision[]> {
  const rows = await database.select().from(CardAmbitDecision)
    .orderBy(asc(CardAmbitDecision.createdAt), asc(CardAmbitDecision.id));
  return rows.map(mapAmbitDecisionRow);
}

/** Creates one card ambit decision with the requested enabled state. */
export async function createAmbitDecision(
  database: LocalDb,
  input:    PokemonAmbitDecisionDraft,
): Promise<PokemonAmbitDecision> {
  const draft = normalizeAmbitDecisionDraft(input);
  const [row] = await database.insert(CardAmbitDecision).values({
    ...draft,
    enabled: input.enabled ?? true,
  }).returning();
  return mapAmbitDecisionRow(row!);
}

/** Updates one card ambit decision's content while preserving its enabled state. */
export async function updateAmbitDecision(
  database: LocalDb,
  id:       string,
  input:    PokemonAmbitDecisionDraft,
): Promise<PokemonAmbitDecision> {
  const draft = normalizeAmbitDecisionDraft(input);
  const [row] = await database.update(CardAmbitDecision)
    .set({ ...draft, updatedAt: new Date() })
    .where(eq(CardAmbitDecision.id, id))
    .returning();
  if (!row) {
    throw new Error('收录范围决定不存在。');
  }
  return mapAmbitDecisionRow(row);
}

/** Enables or disables one card ambit decision. */
export async function setAmbitDecisionEnabled(
  database: LocalDb,
  id:       string,
  enabled:  boolean,
): Promise<PokemonAmbitDecision> {
  const [row] = await database.update(CardAmbitDecision)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(CardAmbitDecision.id, id))
    .returning();
  if (!row) {
    throw new Error('收录范围决定不存在。');
  }
  return mapAmbitDecisionRow(row);
}

/** Deletes one card ambit decision permanently after allowing later projection to restore defaults. */
export async function deleteAmbitDecision(database: LocalDb, id: string): Promise<void> {
  const rows = await database.delete(CardAmbitDecision)
    .where(eq(CardAmbitDecision.id, id))
    .returning({ id: CardAmbitDecision.id });
  if (rows.length === 0) {
    throw new Error('收录范围决定不存在。');
  }
}
