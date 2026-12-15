import { canonicalGameStatus } from '@tcg-cards/model/game-change';

/** Reads an explicit status or defaults a bare format to legal. */
export function parseFormatFilter(value: string) {
  const [format = '', status = 'legal'] = value.split('=');
  return { format, status: canonicalGameStatus(status) };
}
