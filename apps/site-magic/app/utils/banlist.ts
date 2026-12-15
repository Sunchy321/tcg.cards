import { banlistStatusOrder } from './ban-history';

const sourceOrder = [null, 'ante', 'legendary', 'conspiracy', 'unfinity', 'offensive'];

export const compareBanlistStatuses = byPriority(banlistStatusOrder);

/** Game Changer facets in their fixed display order. */
export const gameChangerFacets = [
  'disruption',
  'tutor',
  'resource-advantage',
  'permanent-fast-mana',
  'combo-piece',
] as const;

const compareFacets = byPriority(['', ...gameChangerFacets]);

/** Sort keys shared by the format snapshot and timeline. */
interface BanlistCard {
  cardId: string;
  status: string;
  facet?: string;
  score?: number;
  group?: string;
}

/** Compares identifiers independently of the display language. */
function compareIds(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Places unlisted values after the fixed priorities, grouped by their exact identifiers. */
function byPriority(order: readonly string[]) {
  const ranks = new Map(order.map((value, index) => [value, index]));

  return (a: string, b: string) =>
    (ranks.get(a) ?? order.length) - (ranks.get(b) ?? order.length) || compareIds(a, b);
}

/** Keeps ordinary cards and named groups in the format page's source order. */
export function compareBanlistGroups(a?: string, b?: string) {
  return sourceOrder.indexOf(a ?? null) - sourceOrder.indexOf(b ?? null);
}

/** Orders cards within a snapshot or a single day of the timeline. */
export function compareBanlistEntries(a: BanlistCard, b: BanlistCard) {
  return compareBanlistStatuses(a.status, b.status)
    || compareFacets(a.facet ?? '', b.facet ?? '')
    || (b.score ?? 0) - (a.score ?? 0)
    || compareBanlistGroups(a.group, b.group)
    || compareIds(a.cardId, b.cardId);
}
