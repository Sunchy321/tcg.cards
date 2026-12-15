import type { YugiohLocale } from '@tcg-cards/model/user-config';
import { yugiohSourceOrderFor } from '@tcg-cards/model/user-config';

/** Carries one source row used to build the displayed card text. */
type CardLocalizationRow = {
  locale:              string;
  source:              string;
  name:                string | null;
  rubyName?:           string | null;
  typeline?:           string | null;
  text?:               string | null;
  pendulumText?:       string | null;
};

/** Holds the user's preferred source sequence for supported card languages. */
type SourceOrders = Partial<Record<YugiohLocale, string[]>>;

/** Selects one language and fills its missing text fields by source priority. */
export function pickCardLocalization(
  rows: readonly CardLocalizationRow[],
  preferred: YugiohLocale,
  sourceOrders: SourceOrders = {},
  preferredSource?: string,
) {
  const locales: YugiohLocale[] = [...new Set<YugiohLocale>([preferred, 'ja', 'en'])];

  for (const locale of locales) {
    const localeRows = rows.filter(row => row.locale === locale);
    if (!localeRows.some(row => hasText(row.name))) {
      continue;
    }

    const configuredOrder = yugiohSourceOrderFor(locale, sourceOrders);
    const sourceOrder = locale === preferred && preferredSource !== undefined
      ? [preferredSource, ...configuredOrder.filter(source => source !== preferredSource)]
      : configuredOrder;
    const sourceIndex = new Map(sourceOrder.map((source, index) => [source, index]));
    const orderedRows = localeRows
      .map((row, index) => ({ row, index, priority: sourceIndex.get(row.source) ?? Number.MAX_SAFE_INTEGER }))
      .sort((left, right) => left.priority - right.priority || left.index - right.index)
      .map(entry => entry.row);
    const pickText = (field: keyof CardLocalizationRow) =>
      orderedRows.find(row => hasText(row[field]))?.[field] ?? null;
    const namedRow = orderedRows.find(row => hasText(row.name));

    if (!namedRow) {
      continue;
    }

    const result: CardLocalizationRow = {
      ...namedRow,
      locale,
      source: namedRow.source,
      name:   pickText('name') as string,
    };

    for (const field of ['rubyName', 'typeline', 'text', 'pendulumText'] as const) {
      if (localeRows.some(row => field in row)) {
        result[field] = pickText(field) as string | null;
      }
    }

    return result;
  }
}

/** Recognizes non-empty localized values. */
function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Converts upstream HTML line breaks into plain-text line breaks. */
export function normalizeCardText(value: string | null | undefined) {
  return value?.replace(/<br\s*\/?>/gi, '\n') ?? value;
}

const linkArrowMasks = [
  { direction: 'top-left', mask: 0x040 },
  { direction: 'top', mask: 0x080 },
  { direction: 'top-right', mask: 0x100 },
  { direction: 'left', mask: 0x008 },
  { direction: 'right', mask: 0x020 },
  { direction: 'bottom-left', mask: 0x001 },
  { direction: 'bottom', mask: 0x002 },
  { direction: 'bottom-right', mask: 0x004 },
] as const;

/** Decodes monster stats and Link arrows without treating arrow masks as defense. */
export function cardStats(card: {
  typeMain: readonly string[] | null;
  typeSub:  readonly string[] | null;
  level:    number | null;
  attack:   number | null;
  defense:  number | null;
}) {
  if (!card.typeMain?.includes('monster')) {
    return {};
  }

  const typeSub = card.typeSub ?? [];
  const stats: {
    attack?: number | string;
    defense?: number | string;
    level?: number;
    rank?: number;
    link?: number;
    linkArrows?: Array<(typeof linkArrowMasks)[number]['direction']>;
    scales?: [number, number];
  } = {};
  const isLink = typeSub.includes('link');

  if (card.attack != null) {
    stats.attack = card.attack < 0 ? '?' : card.attack;
  }

  if (!isLink && card.defense != null) {
    stats.defense = card.defense < 0 ? '?' : card.defense;
  }

  if (card.level != null) {
    // The low byte is the level, rank, or rating. The next two bytes store pendulum scales.
    const value = card.level & 0xff;

    if (isLink) {
      stats.link = value;
      stats.linkArrows = linkArrowMasks
        .filter(({ mask }) => ((card.defense ?? 0) & mask) !== 0)
        .map(({ direction }) => direction);
    } else if (typeSub.includes('xyz')) {
      stats.rank = value;
    } else {
      stats.level = value;
    }

    if (typeSub.includes('pendulum')) {
      stats.scales = [(card.level >>> 24) & 0xff, (card.level >>> 16) & 0xff];
    }
  }

  return stats;
}
