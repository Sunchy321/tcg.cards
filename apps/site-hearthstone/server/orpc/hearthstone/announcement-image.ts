import { and, eq, inArray, sql } from 'drizzle-orm';

import { TAG_ID } from '@tcg-cards/model/hearthstone/constant/tag';
import { hasMechanic } from '@tcg-cards/shared/hearthstone/card-image-variant';
import { computeRenderHash } from '@tcg-cards/shared/hearthstone/render-hash';
import { sortGlow } from '@tcg-cards/shared/hearthstone/glow';

import type { RenderModel } from '@tcg-cards/model/hearthstone/schema/entity';
import type { GlowEntry } from '@tcg-cards/model/hearthstone/schema/announcement';
import type { Locale } from '#model/hearthstone/schema/basic';

import { db } from '#db/db';
import { Entity, EntityLocalization } from '#schema/shared/hearthstone';

/** Identifies the rendered asset for one side of a card change. */
export interface AnnouncementItemImage {
  side:     string;
  hash:     string;
  category: 'base' | 'glow';
  template: string;
  premium:  'normal' | 'golden';
}

export interface AnnouncementImageItem {
  id:                      string;
  type:                    string;
  cardId:                  string | null;
  format:                  string | null;
  version:                 number | null;
  lastVersion:             number | null;
  delta:                   { prev?: Record<string, unknown>, curr?: Record<string, unknown> } | null;
  glow:                    GlowEntry[] | null;
  announcementVersion:     number;
  announcementLastVersion: number | null;
}

/** Resolves the render hash for each renderable side of card-level announcement items. */
export async function resolveAnnouncementItemImages(
  items: AnnouncementImageItem[],
  lang: Locale,
): Promise<Map<string, AnnouncementItemImage[]>> {
  const result = new Map<string, AnnouncementItemImage[]>();
  const cardIds = [...new Set(items.flatMap(item => [
    item.cardId,
    // The previous side may point at a different version of the same card.
    (item.delta?.prev?.cardId as string | undefined) ?? null,
  ]).filter((id): id is string => !!id))];
  if (cardIds.length === 0) return result;

  const rows = await db.select({
    cardId:      EntityLocalization.cardId,
    version:     sql<number[]>`coalesce(${EntityLocalization.version} & ${Entity.version}, ${EntityLocalization.version})`,
    renderModel: EntityLocalization.renderModel,
    mechanics:   Entity.mechanics,
  })
    .from(EntityLocalization)
    .leftJoin(Entity, and(
      eq(Entity.cardId, EntityLocalization.cardId),
      eq(Entity.revisionHash, EntityLocalization.revisionHash),
      sql`${Entity.version} && ${EntityLocalization.version}`,
    ))
    .where(and(inArray(EntityLocalization.cardId, cardIds), eq(EntityLocalization.lang, lang)));

  const byCard = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byCard.get(row.cardId) ?? [];
    list.push(row);
    byCard.set(row.cardId, list);
  }

  /** Resolves the model and its premium tag from the same historical revision. */
  const revisionAt = (cardId: string, build: number) => {
    const candidates = byCard.get(cardId) ?? [];
    return candidates.find(row => row.version.includes(build));
  };

  const templateOf = (format: string | null) => format === 'battlegrounds' ? 'battlegrounds' : 'normal';
  const mergedOf = (model: RenderModel, delta?: Record<string, unknown>) => ({ ...model, ...(delta ?? {}) }) as RenderModel;

  for (const item of items) {
    if (!item.cardId) continue;
    const template = templateOf(item.format);
    const sides: AnnouncementItemImage[] = [];

    /** Uses the same premium tag as the renderer when selecting the Battlegrounds asset. */
    const addSide = (side: string, model: RenderModel, mechanics: typeof rows[number]['mechanics'], category: AnnouncementItemImage['category']) => {
      const premium = template === 'battlegrounds' && hasMechanic(mechanics ?? {}, String(TAG_ID.PREMIUM))
        ? 'golden'
        : 'normal';
      sides.push({ side, hash: computeRenderHash(model), category, template, premium });
    };

    if (item.type === 'card_change') {
      const build = item.version ?? item.announcementVersion;
      const revision = revisionAt(item.cardId, build);
      if (revision?.renderModel) {
        addSide('base', mergedOf(revision.renderModel, item.delta?.curr), revision.mechanics, 'base');
      }
    } else if (item.type === 'card_update') {
      const currBuild = item.version ?? item.announcementVersion;
      const prevBuild = item.lastVersion ?? item.announcementLastVersion ?? item.announcementVersion;
      // A delta.prev.cardId overrides the "before" card for a different-card comparison.
      const prev = revisionAt((item.delta?.prev?.cardId as string | undefined) ?? item.cardId, prevBuild);
      if (prev?.renderModel) {
        addSide('prev', mergedOf(prev.renderModel, item.delta?.prev), prev.mechanics, 'base');
      }
      const curr = revisionAt(item.cardId, currBuild);
      if (curr?.renderModel) {
        // A delta.curr.cardId override is ignored; the curr card is item.cardId.
        const merged = { ...mergedOf(curr.renderModel, item.delta?.curr), cardId: item.cardId };
        const hasGlow = item.glow != null && item.glow.length > 0;
        if (hasGlow) merged.glow = sortGlow(item.glow!);
        addSide('curr', merged, curr.mechanics, hasGlow ? 'glow' : 'base');
      }
    }

    result.set(item.id, sides);
  }

  return result;
}
