import { normalizePokemonIdentifier } from './tokens';

/** Canonical piece format stored for a print. */
export type PokemonPieceFormat = 'legend' | 'v_union';

/** Inclusive start and exclusive end bounds for a partial or complete release date. */
export type PokemonReleaseDateBounds = {
  start:        string;
  endExclusive: string;
  precision:    'year' | 'month' | 'day';
};

/** Pads a numeric date part to two digits. */
function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Formats one year as a four-digit date prefix. */
function yearText(value: number): string {
  return String(value).padStart(4, '0');
}

/** Reports whether a Gregorian calendar year is a leap year. */
function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** Returns the number of days in one month of the Gregorian calendar. */
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }

  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Parses a release-date query with year, month, or day precision into date range bounds. */
export function parsePokemonReleaseDate(value: string): PokemonReleaseDateBounds | null {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value.trim());
  if (match == null) {
    return null;
  }

  const year = Number(match[1]);
  if (year < 1) {
    return null;
  }

  if (match[2] == null) {
    return {
      start:        `${yearText(year)}-01-01`,
      endExclusive: `${yearText(year + 1)}-01-01`,
      precision:    'year',
    };
  }

  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    return null;
  }

  if (match[3] == null) {
    return {
      start:        `${yearText(year)}-${pad2(month)}-01`,
      endExclusive: month === 12
        ? `${yearText(year + 1)}-01-01`
        : `${yearText(year)}-${pad2(month + 1)}-01`,
      precision: 'month',
    };
  }

  const day = Number(match[3]);
  if (day < 1 || day > daysInMonth(year, month)) {
    return null;
  }

  const endExclusive = day < daysInMonth(year, month)
    ? `${yearText(year)}-${pad2(month)}-${pad2(day + 1)}`
    : month === 12
      ? `${yearText(year + 1)}-01-01`
      : `${yearText(year)}-${pad2(month + 1)}-01`;

  return {
    start:     `${yearText(year)}-${pad2(month)}-${pad2(day)}`,
    endExclusive,
    precision: 'day',
  };
}

/** Normalizes a piece-format query or stored value to its canonical storage value. */
export function normalizePokemonPieceFormat(value: string): PokemonPieceFormat | null {
  const normalized = normalizePokemonIdentifier(value);

  if (normalized === 'legend') {
    return 'legend';
  }

  if (normalized === 'v-union') {
    return 'v_union';
  }

  return null;
}

/** Parses a positive Pokédex number or returns null when the value is not a number. */
export function parsePokemonSpeciesDex(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const dex = Number(trimmed);
  if (!Number.isSafeInteger(dex) || dex < 1) {
    return null;
  }

  return dex;
}
