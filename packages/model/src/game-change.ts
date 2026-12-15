/** Per-change-type entry of a game's status declaration: allowed statuses and the fallback status. */
export interface ChangeStatusByTypeEntry<Status extends string> {
  statuses: Status[];
  default:  Status | null;
}

/** A game's full status declaration, keyed by game change type. */
export type ChangeStatusByTypeMap<Type extends string, Status extends string> = Record<Type, ChangeStatusByTypeEntry<Status>>;

// Only translate historical game statuses. Event types and source fields also use underscores.
const legacyStatuses = new Map([
  ['game_changer', 'game-changer'],
  ['banned_as_commander', 'banned-as-commander'],
  ['banned_as_companion', 'banned-as-companion'],
  ['banned_in_bo1', 'banned-in-bo1'],
  ['banned_in_card_pool', 'banned-in-card-pool'],
  ['banned_in_deck', 'banned-in-deck'],
  ['semi_limited', 'semi-limited'],
  ['text_fix', 'text-fix'],
  ['text_adjust', 'text-adjust'],
  ['banned_as_leader', 'banned-as-leader'],
]);

/** Reads status values from older exports and bookmarked searches. */
export function canonicalGameStatus(value: string): string {
  return legacyStatuses.get(value) ?? value;
}
