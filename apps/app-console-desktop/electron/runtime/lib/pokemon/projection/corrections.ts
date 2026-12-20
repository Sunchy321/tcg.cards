import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { CardContentCorrection } from '@tcg-cards/db/schema/local/pokemon';
import type {
  PokemonContentCorrection,
  PokemonContentCorrectionDraft,
  PokemonContentCorrectionField,
} from '@tcg-cards/model/pokemon/content-correction';

import type { LocalDb } from '../../hearthstone/hsdata-local-db';

const nonEmptyText = z.string().refine(value => value.trim().length > 0);

const sourceSpeciesValue = z.strictObject({
  id:    z.int().min(1),
  forms: z.array(z.string()).optional(),
});

const abilityValue = z.strictObject({
  label: z.string().nullable().optional(),
  name:  z.string().optional(),
  text:  z.string().optional(),
});

const attackValue = z.strictObject({
  label:  z.string().nullable().optional(),
  cost:   z.array(z.string()).optional(),
  name:   z.string().optional(),
  damage: z.string().optional(),
  text:   z.string().optional(),
});

const ruleValue = z.strictObject({
  label: z.string().nullable().optional(),
  text:  z.string().optional(),
});

const modifierValue = z.strictObject({
  type:  z.string().optional(),
  value: z.string().optional(),
});

/** Field-specific value schemas matching the source structures read by projection. */
const fieldValueSchemas = {
  'card.name':           nonEmptyText,
  'card.englishName':    nonEmptyText,
  'card.cardType':       z.enum(['pokemon', 'trainer', 'energy', 'card']),
  'card.rarity':         z.string().nullable(),
  'card.regulationMark': nonEmptyText,
  'card.number.printed': nonEmptyText,
  'card.number.short':   nonEmptyText,
  'card.releaseDate':    z.string().regex(/^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$/),
  'card.artists':        z.array(nonEmptyText),
  'card.illustrationId': nonEmptyText.nullable(),
  'card.species':        z.array(sourceSpeciesValue),
  'text.name':           z.string(),
  'text.kind':           z.enum(['pokemon', 'trainer', 'energy', 'card']),
  'text.subtype':        z.string().nullable(),
  'text.markers':        z.array(z.string()),
  'text.stage':          z.string().nullable(),
  'text.level':          z.int().nullable(),
  'text.evolvesFrom':    z.string().nullable(),
  'text.hp':             z.int().nullable(),
  'text.types':          z.array(z.string()),
  'text.abilities':      z.array(abilityValue),
  'text.attacks':        z.array(attackValue),
  'text.effect':         z.array(z.string()),
  'text.rules':          z.array(ruleValue),
  'text.weakness':       z.array(modifierValue),
  'text.resistance':     z.array(modifierValue),
  'text.retreat':        z.int().nonnegative().nullable(),
  'text.flavor':         z.string().nullable(),
} satisfies Record<PokemonContentCorrectionField, z.ZodType>;

/** Maintainer-facing field labels used in correction validation errors. */
function fieldLabel(field: PokemonContentCorrectionField): string {
  switch (field) {
  case 'card.name': return '卡牌名称';
  case 'card.englishName': return '英文名称';
  case 'card.cardType': return '卡牌类型';
  case 'card.rarity': return '稀有度';
  case 'card.regulationMark': return '规制标记';
  case 'card.number.printed': return '印刷编号';
  case 'card.number.short': return '编号';
  case 'card.releaseDate': return '发行日期';
  case 'card.artists': return '画师';
  case 'card.illustrationId': return '插画标识';
  case 'card.species': return '物种';
  case 'text.name': return '卡文名称';
  case 'text.kind': return '卡文类型';
  case 'text.subtype': return '卡文副类型';
  case 'text.markers': return '卡文标记';
  case 'text.stage': return '进化阶段';
  case 'text.level': return '等级';
  case 'text.evolvesFrom': return '进化自';
  case 'text.hp': return 'HP';
  case 'text.types': return '属性';
  case 'text.abilities': return '特性';
  case 'text.attacks': return '招式';
  case 'text.effect': return '效果';
  case 'text.rules': return '规则';
  case 'text.weakness': return '弱点';
  case 'text.resistance': return '抵抗力';
  case 'text.retreat': return '撤退费用';
  case 'text.flavor': return '风味文字';
  }
}

/** Normalized correction fields ready for database writes. */
export interface NormalizedContentCorrectionDraft {
  sourceSetId:  string;
  sourceCardId: string;
  field:        PokemonContentCorrectionField;
  value:        unknown;
  basis:        string;
}

/** Validates and trims one correction draft with maintainer-facing errors. */
export function normalizeContentCorrectionDraft(
  input: PokemonContentCorrectionDraft,
): NormalizedContentCorrectionDraft {
  const sourceSetId = input.sourceSetId.trim();
  const sourceCardId = input.sourceCardId.trim();
  if (!sourceSetId || !sourceCardId) {
    throw new Error('来源卡的系列和卡号都不能为空。');
  }
  const basis = input.basis.trim();
  if (!basis) {
    throw new Error('请填写补录或修正的依据说明。');
  }
  if (!(input.field in fieldValueSchemas)) {
    throw new Error('不支持的修正字段。');
  }
  const parsed = fieldValueSchemas[input.field].safeParse(input.value);
  if (!parsed.success) {
    throw new Error(`字段“${fieldLabel(input.field)}”的修正值格式不正确。`);
  }
  return {
    sourceSetId,
    sourceCardId,
    field: input.field,
    value: parsed.data,
    basis,
  };
}

/** Converts a database timestamp value into its ISO string representation. */
function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Maps one persisted correction row into the shared service contract. */
function mapCorrectionRow(row: typeof CardContentCorrection.$inferSelect): PokemonContentCorrection {
  return {
    id:           row.id,
    sourceSetId:  row.sourceSetId,
    sourceCardId: row.sourceCardId,
    field:        row.field as PokemonContentCorrectionField,
    value:        row.value as PokemonContentCorrection['value'],
    basis:        row.basis,
    enabled:      row.enabled,
    createdAt:    toIsoString(row.createdAt),
    updatedAt:    toIsoString(row.updatedAt),
  };
}

/** Lists all manual content corrections in stable creation order. */
export async function listContentCorrections(database: LocalDb): Promise<PokemonContentCorrection[]> {
  const rows = await database.select().from(CardContentCorrection)
    .orderBy(asc(CardContentCorrection.createdAt), asc(CardContentCorrection.id));
  return rows.map(mapCorrectionRow);
}

/** Creates one enabled correction for a source card field. */
export async function createContentCorrection(
  database: LocalDb,
  input:    PokemonContentCorrectionDraft,
): Promise<PokemonContentCorrection> {
  const draft = normalizeContentCorrectionDraft(input);
  const existing = await database.select({ id: CardContentCorrection.id }).from(CardContentCorrection)
    .where(and(
      eq(CardContentCorrection.sourceSetId, draft.sourceSetId),
      eq(CardContentCorrection.sourceCardId, draft.sourceCardId),
      eq(CardContentCorrection.field, draft.field),
    ));
  if (existing.length > 0) {
    throw new Error('该来源卡的此字段已有补录或修正记录，请修改已有记录。');
  }
  const [row] = await database.insert(CardContentCorrection).values({
    ...draft,
    enabled: true,
  }).returning();
  return mapCorrectionRow(row!);
}

/** Updates one correction's target, field, value or basis while preserving its enabled state. */
export async function updateContentCorrection(
  database: LocalDb,
  id:       string,
  input:    PokemonContentCorrectionDraft,
): Promise<PokemonContentCorrection> {
  const draft = normalizeContentCorrectionDraft(input);
  const [existing] = await database.select().from(CardContentCorrection)
    .where(eq(CardContentCorrection.id, id));
  if (!existing) {
    throw new Error('人工内容补录/修正记录不存在。');
  }
  const conflicts = await database.select({ id: CardContentCorrection.id }).from(CardContentCorrection)
    .where(and(
      eq(CardContentCorrection.sourceSetId, draft.sourceSetId),
      eq(CardContentCorrection.sourceCardId, draft.sourceCardId),
      eq(CardContentCorrection.field, draft.field),
    ));
  if (conflicts.some(row => row.id !== id)) {
    throw new Error('该来源卡的此字段已有补录或修正记录，请修改已有记录。');
  }
  const [row] = await database.update(CardContentCorrection)
    .set({ ...draft, updatedAt: new Date() })
    .where(eq(CardContentCorrection.id, id))
    .returning();
  return mapCorrectionRow(row!);
}

/** Enables or disables one content correction. */
export async function setContentCorrectionEnabled(
  database: LocalDb,
  id:       string,
  enabled:  boolean,
): Promise<PokemonContentCorrection> {
  const [row] = await database.update(CardContentCorrection)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(CardContentCorrection.id, id))
    .returning();
  if (!row) {
    throw new Error('人工内容补录/修正记录不存在。');
  }
  return mapCorrectionRow(row);
}
