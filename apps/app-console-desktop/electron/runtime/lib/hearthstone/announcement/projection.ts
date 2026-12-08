import { inArray } from 'drizzle-orm';

import { Entity } from '@tcg-cards/db/schema/local/hearthstone';

import type { LocalDb } from '../hsdata-local-db';
import type { CardVariants } from './card-variants';

/** Stored fields that determine which formats and cards a change affects. */
type ProjectionItem = {
  id:           string;
  type:         string;
  format:       string | null;
  cardId:       string | null;
  setId:        string | null;
  relatedCards: string[];
  projection:   Partial<{ formats: string[], cards: string[], pairedCards: string[] }> | null;
};

/** Compares projection membership without depending on stored array ordering. */
function hasSameMembers(stored: string[] | undefined, expected: string[]): boolean {
  const values = Array.isArray(stored) ? stored : [];
  if (values.length !== expected.length) {
    return false;
  }
  const members = new Set(values);
  return expected.every(value => members.has(value));
}

/** Derives the changed projections from authored entries and the cards in affected sets. */
export function getProjectionUpdates(
  items: ProjectionItem[],
  cardsBySet: ReadonlyMap<string, Iterable<string>>,
  cardVariants?: CardVariants,
) {
  return items.flatMap(item => {
    const formats = item.format === 'constructed' ? ['standard', 'wild'] : item.format ? [item.format] : [];
    const cards = new Set<string>();
    if (item.cardId) {
      cards.add(item.cardId);
    }
    if (item.type === 'set_change' && item.setId) {
      for (const card of cardsBySet.get(item.setId) ?? []) {
        cards.add(card);
      }
    }
    for (const card of item.relatedCards) {
      cards.add(card);
    }

    // Paired versions cover the card-page history; the other projection keys
    // keep the change's own format and card scope untouched.
    const pairedCards = new Set<string>();
    if (item.cardId && (item.type === 'card_change' || item.type === 'card_update')) {
      for (const variant of cardVariants?.get(item.cardId) ?? []) {
        if (variant !== item.cardId) {
          pairedCards.add(variant);
        }
      }
    }
    const paired = [...pairedCards];

    const projection = {
      formats,
      cards: [...cards],
      ...(paired.length > 0 ? { pairedCards: paired } : {}),
    };
    if (
      hasSameMembers(item.projection?.formats, formats)
      && hasSameMembers(item.projection?.cards, projection.cards)
      && hasSameMembers(item.projection?.pairedCards, paired)
    ) {
      return [];
    }
    return [{ id: item.id, projection }];
  });
}

/** Loads the active cards for set changes from the same snapshot as the announcement items. */
export async function readProjectionUpdates(
  db: Pick<LocalDb, 'selectDistinct'>,
  items: ProjectionItem[],
  cardVariants?: CardVariants,
) {
  const setIds = new Set<string>();
  for (const item of items) {
    if (item.type === 'set_change' && item.setId) {
      setIds.add(item.setId);
    }
  }

  const cardsBySet = new Map<string, Set<string>>();
  if (setIds.size > 0) {
    const entities = await db.selectDistinct({ setId: Entity.set, cardId: Entity.cardId })
      .from(Entity)
      .where(inArray(Entity.set, [...setIds]));
    for (const { setId, cardId } of entities) {
      if (setId && cardId) {
        const cards = cardsBySet.get(setId) ?? new Set<string>();
        cards.add(cardId);
        cardsBySet.set(setId, cards);
      }
    }
  }

  return getProjectionUpdates(items, cardsBySet, cardVariants);
}
