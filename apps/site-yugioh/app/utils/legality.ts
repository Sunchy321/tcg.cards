import { isGenesys, restrictionLabels, zeroPointCard } from '@tcg-cards/model/yugioh/schema/announcement';
import { formatGroups } from '@tcg-cards/model/yugioh/schema/format';
import { genesysScale, restrictionIcons } from './banlist';

const legalityIcons: Record<string, string> = {
  ...restrictionIcons,
  unavailable: 'unavailable',
};

const legalityLabels: Record<string, string> = {
  ...restrictionLabels,
  legal:        '无限制',
  unavailable: '不可用',
};

/** Reads a stored format legality, including encoded points such as `score:1.5`. */
export function decodeLegality(value: string) {
  const [status = '', rawScore] = value.split(':');
  const score = status === 'score' && rawScore != null && rawScore !== '' ? Number(rawScore) : undefined;
  return {
    status,
    score: score != null && Number.isFinite(score) ? score : undefined,
  };
}

/** Resolves a stored legality to the shared icon, points scale, and display label. */
export function displayLegality(formatId: string | undefined, value: string) {
  const decoded = decodeLegality(value);
  let status = decoded.status;
  let score = decoded.score;
  if (zeroPointCard(formatId, status)) {
    status = 'score';
    score = 0;
  }

  const scale = isGenesys(formatId) ? genesysScale : undefined;
  return {
    status,
    score,
    scale,
    icon: legalityIcons[status] ?? 'unknown',
    label: status === 'score'
      ? score == null ? '积分' : score + ' 分'
      : legalityLabels[status] ?? status,
  };
}

const formatOrder = new Map<string, number>(
  formatGroups.flatMap(group => [...group]).map((formatId, index) => [formatId, index]),
);

/** Orders format IDs in the same groups used by the format selector. */
export function orderedFormats(formats: readonly string[]) {
  return formats.toSorted((left, right) => {
    const leftIndex = formatOrder.get(left);
    const rightIndex = formatOrder.get(right);
    if (leftIndex != null && rightIndex != null) {
      return leftIndex - rightIndex;
    }
    if (leftIndex != null) {
      return -1;
    }
    if (rightIndex != null) {
      return 1;
    }
    return left.localeCompare(right);
  });
}

/** One display row for a card's stored format legality. */
export type LegalityEntry = {
  formatId:   string;
  formatName: string;
  value:      string;
  display:    ReturnType<typeof displayLegality>;
};

/** Expands an overall status string or a per-format map into ordered display rows. */
export function legalityEntries(
  legalities: string | Record<string, string> | null | undefined,
  formatNames: Record<string, string> = {},
): LegalityEntry[] {
  if (typeof legalities === 'string') {
    return legalities === ''
      ? []
      : [{ formatId: 'all-formats', formatName: '', value: legalities, display: displayLegality(undefined, legalities) }];
  }
  if (legalities == null) {
    return [];
  }

  const formatIds = orderedFormats(Object.entries(legalities)
    .filter(([, value]) => value !== '')
    .map(([formatId]) => formatId));
  return formatIds.map(formatId => {
    const value = legalities[formatId]!;
    return {
      formatId,
      formatName: formatNames[formatId] ?? formatId,
      value,
      display: displayLegality(formatId, value),
    };
  });
}
