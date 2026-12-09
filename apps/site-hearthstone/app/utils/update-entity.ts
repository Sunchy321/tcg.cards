import { TAG_ID } from '@tcg-cards/model/hearthstone/constant/tag';
import type { ImageCategory } from '@tcg-cards/model/hearthstone/schema/data/image';

/** Holds the asset lookup metadata for one displayed card image. */
export interface AnnouncementSide {
  side:     string;
  hash:     string;
  category: ImageCategory;
  template: string;
  premium?: 'normal' | 'golden';
}

export interface UpdateSourceItem {
  id:                 string;
  type:               string;
  format:             string | null;
  status:             string | null;
  cardId:             string | null;
  relatedCards:       string[];
  relatedCardNames:   string[];
  relatedCardHashes:  (string | null)[];
  relatedCardGolden?: boolean[];
  cardName:           string | null;
  images:             AnnouncementSide[];
}

export interface EntityUpdate {
  /** The parent card id when this update comes from a parent item; null for the entity's own update. */
  parentId:   string | null;
  parentName: string | null;
  images:     AnnouncementSide[];
  /** The original change shown for a related card, independent of the main card's combined status. */
  change?:    Pick<UpdateSourceItem, 'type' | 'status'>;
}

export interface UpdateEntity {
  id:      string;
  type:    string;
  name:    string | null;
  status:  string | null;
  updates: EntityUpdate[];
}

/** Statuses that count as significant modifications when aggregating an entity. */
const SIGNIFICANT = new Set(['buff', 'nerf', 'rework', 'revert', 'tweak']);

/** Passes the premium tag expected by CardImage for Battlegrounds artwork. */
export function announcementImageMechanics(image?: Pick<AnnouncementSide, 'template' | 'premium'> | null) {
  if (image?.template === 'battlegrounds' && image.premium === 'golden') {
    return { [TAG_ID.PREMIUM]: true };
  }
  return undefined;
}

/** Combines a set of statuses into one display status. */
export function combineStatus(statuses: (string | null)[]): string | null {
  const distinct = [...new Set(statuses.filter((v): v is string => !!v))];
  if (distinct.length === 0) return null;
  if (distinct.length === 1) return distinct[0] ?? null;

  const significant = distinct.filter(status => SIGNIFICANT.has(status));
  if (significant.length === 1) return significant[0] ?? null;
  if (significant.length >= 2) return significant.includes('rework') ? 'rework' : 'tweak';
  return 'tweak';
}

function relatedIndex(cards: string[], id: string): number {
  return cards.indexOf(id);
}

/**
 * Groups card-level announcement items into display entities. An item whose
 * `cardId` carries related cards is demoted to a parent and embedded under each
 * related card; an item without related cards becomes its own entity.
 */
export function transformUpdate(items: UpdateSourceItem[]): UpdateEntity[] {
  const entityIds: string[] = [];
  for (const item of items) {
    const refs = item.relatedCards.length > 0 ? item.relatedCards : (item.cardId ? [item.cardId] : []);
    for (const ref of refs) {
      if (ref && !entityIds.includes(ref)) entityIds.push(ref);
    }
  }

  return entityIds.map(id => {
    const contributing = items.filter(item => item.cardId === id || item.relatedCards.includes(id));
    const own = contributing.find(item => item.cardId === id);

    const name = own?.cardName
      ?? contributing.map(item => {
        const idx = relatedIndex(item.relatedCards, id);
        return idx !== -1 ? item.relatedCardNames[idx] ?? null : null;
      }).find(v => !!v) ?? null;

    const type = own?.type ?? contributing[0]?.type ?? 'card_update';
    const status = own ? own.status : combineStatus(contributing.map(item => item.status));

    const updates: EntityUpdate[] = [];
    if (own) {
      updates.push({ parentId: null, parentName: null, images: own.images });
    } else {
      const image = contributing.map(item => {
        const idx = relatedIndex(item.relatedCards, id);
        return { hash: item.relatedCardHashes[idx], golden: item.relatedCardGolden?.[idx] };
      }).find(image => !!image.hash);
      const template = contributing.some(item => item.format === 'battlegrounds') ? 'battlegrounds' : 'normal';
      if (image?.hash) {
        const premium = image.golden ? 'golden' : 'normal';
        updates.push({
          parentId:   null,
          parentName: null,
          images:     [{ side: 'main', hash: image.hash, category: 'base', template, premium }],
        });
      }
    }

    for (const item of contributing) {
      if (item.cardId === id) continue;
      updates.push({
        parentId:   item.cardId,
        parentName: item.cardName,
        images:     item.images,
        change:     { type: item.type, status: item.status },
      });
    }

    return { id, type, name, status, updates };
  });
}

/** Groups card changes for display and keeps each scoring item intact. */
export function buildUpdateCells<T extends UpdateSourceItem>(items: T[]) {
  const groupedItems: T[] = [];
  const individualItems: T[] = [];
  for (const item of items) {
    if (item.status !== 'score' && (item.type === 'card_change' || item.type === 'card_update')) {
      groupedItems.push(item);
    } else {
      individualItems.push(item);
    }
  }

  return [
    ...transformUpdate(groupedItems).map(entity => ({ entity, item: null })),
    ...individualItems.map(item => ({ entity: null, item })),
  ];
}
