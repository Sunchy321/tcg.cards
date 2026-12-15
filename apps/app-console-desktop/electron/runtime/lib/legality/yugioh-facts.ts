import type { Format, FormatBanlistEntry } from '@tcg-cards/model/yugioh/schema/format';

import type { FormatFacts } from './bulk';

/** Encodes a materialized banlist entry as the status string read by the announcement rule. */
export function encodeYugiohBanlistStatus(item: Pick<FormatBanlistEntry, 'status' | 'score'>) {
  if (item.status !== 'score') {
    return item.status;
  }
  return item.score == null ? 'score' : `score:${item.score}`;
}

/** Indexes Yu-Gi-Oh! format sets and current banlists for the shared calculator. */
export function yugiohFormatFacts(rows: Pick<Format, 'formatId' | 'sets' | 'banlist'>[]): FormatFacts {
  return {
    formatSets:    Object.fromEntries(rows.map(row => [row.formatId, row.sets])),
    formatBanlist: Object.fromEntries(rows.map(row => [
      row.formatId,
      Object.fromEntries(row.banlist
        .filter(item => item.status !== 'legal')
        .map(item => [item.cardId, encodeYugiohBanlistStatus(item)])),
    ])),
  };
}
