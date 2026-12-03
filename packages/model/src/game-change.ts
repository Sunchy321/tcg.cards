/** Per-change-type entry of a game's status declaration: allowed statuses and the fallback status. */
export interface ChangeStatusByTypeEntry<Status extends string> {
  statuses: Status[];
  default:  Status | null;
}

/** A game's full status declaration, keyed by game change type. */
export type ChangeStatusByTypeMap<Type extends string, Status extends string> = Record<Type, ChangeStatusByTypeEntry<Status>>;
