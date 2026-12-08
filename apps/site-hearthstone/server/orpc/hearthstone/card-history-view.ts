/** Minimal projection shape needed to detect a paired-card history match. */
interface HistoryProjection {
  pairedCards?: string[];
}

/** Minimal announcement item fields needed to build a page-specific view. */
interface HistoryItem {
  cardId:      string | null;
  type:        string;
  version:     number | null;
  lastVersion: number | null;
  delta:       unknown;
  projection:  HistoryProjection | null;
}

/** Returns the page card id when a paired history item should be shown as that card. */
export function pairedHistoryCardId(item: HistoryItem, pageCardId: string): string | null {
  if (item.cardId == null || item.cardId === pageCardId) {
    return null;
  }
  return item.projection?.pairedCards?.includes(pageCardId) ? pageCardId : null;
}

/**
 * Builds a card-page view for a paired history item. Returns null when the item
 * should keep its authored identity, either because it is not a paired match or
 * because the page card has no revision at the item's current build.
 */
export function withPairedHistoryView<T extends HistoryItem>(
  item: T,
  pageCardId: string,
  pageBuilds: ReadonlySet<number>,
  announcementVersion: number,
  announcementLastVersion: number | null,
): T | null {
  const pairedCardId = pairedHistoryCardId(item, pageCardId);
  if (pairedCardId == null) {
    return null;
  }

  const currentBuild = item.version ?? announcementVersion;
  if (!pageBuilds.has(currentBuild)) {
    return null;
  }
  if (item.type !== 'card_update') {
    return { ...item, cardId: pairedCardId };
  }

  const previousBuild = item.lastVersion ?? announcementLastVersion ?? announcementVersion;
  const delta = item.delta as Record<string, unknown> | null;
  const previous = delta?.prev as { cardId?: string } | undefined;
  return {
    ...item,
    cardId: pairedCardId,
    delta:  {
      ...(delta ?? {}),
      prev: {
        ...(previous ?? {}),
        cardId: pageBuilds.has(previousBuild) ? pairedCardId : (previous?.cardId ?? item.cardId),
      },
    },
  };
}
