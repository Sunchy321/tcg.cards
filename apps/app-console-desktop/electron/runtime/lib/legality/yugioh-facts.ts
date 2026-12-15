import type { Format } from '@tcg-cards/model/yugioh/schema/format';

import type { FormatFacts } from './bulk';

/** Indexes Yu-Gi-Oh! format sets and current banlists for the shared calculator. */
export function yugiohFormatFacts(rows: Pick<Format, 'formatId' | 'sets' | 'banlist'>[]): FormatFacts {
  return {
    formatSets:    Object.fromEntries(rows.map(row => [row.formatId, row.sets])),
    formatBanlist: Object.fromEntries(rows.map(row => [
      row.formatId,
      Object.fromEntries(row.banlist
        .filter(item => item.status !== 'legal')
        .map(item => [item.cardId, item.status])),
    ])),
  };
}
