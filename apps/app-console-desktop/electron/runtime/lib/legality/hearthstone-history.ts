import type { PoolAnnouncementSources } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import { legality } from '@tcg-cards/model/hearthstone/schema/legality';
import type { Condition } from '@tcg-cards/model/legality/condition';
import type { Config } from '@tcg-cards/model/legality/config';

/** One imported Hearthstone patch with a known effective date. */
export type HearthstonePatchOption = {
  buildNumber: number;
  releaseDate: string | null;
};

/** Selects the latest patch with entity data at a format's termination date. */
export function selectHearthstoneTerminalPatch(
  deathdate: string,
  patches: HearthstonePatchOption[],
): HearthstonePatchOption | null {
  const candidates = patches.filter(patch => patch.releaseDate != null && patch.releaseDate <= deathdate);
  return candidates.sort((left, right) => right.releaseDate!.localeCompare(left.releaseDate!) || right.buildNumber - left.buildNumber)[0] ?? null;
}

/** Returns the newest build that has completed its Hearthstone entity import. */
export function latestImportedBuildNumber(patches: { buildNumber: number }[]): number | undefined {
  return patches.reduce<number | undefined>((latest, patch) => latest == null || patch.buildNumber > latest
    ? patch.buildNumber
    : latest, undefined);
}

/** One authored card change or mechanic toggle for Battlegrounds. */
type BattlegroundsReplayItem = {
  order:         number;
  type:          string;
  effectiveDate: string | null;
  format:        string | null;
  status:        string | null;
  cardId:        string | null;
  group?:        string | null;
  ruleId?:       string | null;
};

/** A dated announcement grouping Battlegrounds changes. */
type BattlegroundsReplayAnnouncement = {
  id:            string;
  date:          string;
  effectiveDate: string | null;
  version?:      number | null;
  items:         BattlegroundsReplayItem[];
};

/** Replays effective Battlegrounds card changes and mechanic toggles independently. */
export function replayBattlegroundsAnnouncements(input: {
  equivalentCardIds?: ReadonlyMap<string, readonly string[]>;
  today:              string;
  formatCutoff?:      string;
  announcements:      BattlegroundsReplayAnnouncement[];
}): { banlist: { cardId: string, status: string }[], enabledMechanics: ReadonlySet<string>, warnings: string[], cardSources: PoolAnnouncementSources } {
  const cutoff = input.formatCutoff ?? input.today;
  const events = input.announcements.flatMap(announcement => announcement.items.flatMap(item => {
    if (item.format !== 'battlegrounds' || (item.type !== 'card_change' && item.type !== 'rule_change')) {
      return [];
    }
    const effectiveDate = item.effectiveDate ?? announcement.effectiveDate ?? announcement.date;
    return effectiveDate <= cutoff ? [{ announcement, item, effectiveDate }] : [];
  })).sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate)
    || left.announcement.date.localeCompare(right.announcement.date)
    || left.announcement.id.localeCompare(right.announcement.id)
    || left.item.order - right.item.order);

  const statuses = new Map<string, string>();
  const cardSources: PoolAnnouncementSources = new Map();
  const enabledMechanics = new Set<string>();
  const warnings: string[] = [];
  /** Cards each group's authored entries have touched, used by `#full` bulk resets. */
  const groupMembers = new Map<string, Set<string>>();
  for (const { announcement, item, effectiveDate } of events) {
    if (item.type === 'rule_change') {
      const toggle = item.ruleId?.match(/^(.+):(on|off)$/);
      if (toggle?.[2] === 'on') {
        enabledMechanics.add(toggle[1]!);
      } else if (toggle?.[2] === 'off') {
        enabledMechanics.delete(toggle[1]!);
        // Switching a mechanic off closes its content: every card its groups authored
        // so far becomes unavailable until a later entry re-lists it.
        for (const group of mechanicGroups(toggle[1]!)) {
          for (const cardId of groupMembers.get(group) ?? []) {
            statuses.set(cardId, 'unavailable');
            cardSources.set(cardId, { id: announcement.id, effectiveDate, version: announcement.version ?? undefined });
          }
        }
      }
      continue;
    }
    if (item.status == null || !legality.safeParse(item.status).success) {
      warnings.push(`公告“${announcement.date}”中卡牌 ${item.cardId} 的状态无法用于可用性计算。`);
      continue;
    }
    if (item.cardId === '#full') {
      // `#full` resets the whole group: every card the group's earlier entries touched
      // takes the item's status, and later entries in the same announcement re-open
      // whatever the new season keeps.
      if (item.group == null || item.group.length === 0) {
        warnings.push(`公告“${announcement.date}”的整组调整缺少分组，未应用。`);
        continue;
      }
      for (const cardId of groupMembers.get(item.group) ?? []) {
        statuses.set(cardId, item.status);
        cardSources.set(cardId, { id: announcement.id, effectiveDate, version: announcement.version ?? undefined });
      }
      continue;
    }
    if (item.cardId == null || item.cardId.length === 0 || item.cardId.startsWith('#') || item.cardId.startsWith('@')) {
      warnings.push(`公告“${announcement.date}”的战棋卡牌调整缺少有效卡牌，未应用。`);
      continue;
    }
    for (const cardId of input.equivalentCardIds?.get(item.cardId) ?? [item.cardId]) {
      statuses.set(cardId, item.status);
      cardSources.set(cardId, { id: announcement.id, effectiveDate, version: announcement.version ?? undefined });
      if (item.group != null && item.group.length > 0) {
        const members = groupMembers.get(item.group) ?? new Set<string>();
        members.add(cardId);
        groupMembers.set(item.group, members);
      }
    }
  }

  return {
    banlist: [...statuses].map(([cardId, status]) => ({ cardId, status })).sort((left, right) => left.cardId.localeCompare(right.cardId)),
    enabledMechanics,
    warnings,
    cardSources,
  };
}

/** Groups whose authored entries belong to a mechanic toggle key. */
function mechanicGroups(mechanic: string): string[] {
  // Announcement groups name their mechanic as `bg_<key>`; quest rewards use the bare key.
  return [`bg_${mechanic}`, mechanic];
}

/** Reads the mechanic names referenced anywhere in a rule condition. */
function mechanicReferences(condition: Condition | undefined): string[] {
  switch (condition?.kind) {
  case 'mechanicEnabled':
    return [condition.mechanic];
  case 'and':
  case 'or':
    return condition.children.flatMap(mechanicReferences);
  case 'not':
    return mechanicReferences(condition.child);
  default:
    return [];
  }
}

/** Lists enabled mechanics that no rule reads in the selected Battlegrounds format. */
export function unusedBattlegroundsMechanics(config: Config, enabled?: ReadonlySet<string>): string[] {
  if (enabled == null || !config.formats.includes('battlegrounds')) {
    return [];
  }
  const referenced = new Set(config.rules.flatMap(rule => {
    if ('kind' in rule || (rule.formats.length > 0 && !rule.formats.includes('battlegrounds'))) {
      return [];
    }
    return mechanicReferences(rule.payload.condition);
  }));
  return [...enabled].filter(mechanic => !referenced.has(mechanic)).sort();
}

/** Overlays replayed Battlegrounds changes on the format's saved baseline statuses. */
export function mergeBattlegroundsBanlist(
  baseline: { cardId: string, status: string }[],
  replayed: { cardId: string, status: string }[],
): { cardId: string, status: string }[] {
  const statuses = new Map(baseline.map(item => [item.cardId, item.status]));
  for (const item of replayed) {
    statuses.set(item.cardId, item.status);
  }
  return [...statuses].map(([cardId, status]) => ({ cardId, status })).sort((left, right) => left.cardId.localeCompare(right.cardId));
}
