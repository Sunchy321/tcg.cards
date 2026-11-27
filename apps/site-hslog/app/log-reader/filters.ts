import { isCoreTag, type PowerChange } from './analysis';
import type { ReaderAnalysisFilters } from './protocol';

/** Matches a tag against comma- or space-separated inclusion and exclusion prefixes. */
export function matchesTagQuery(tag: string, query: string): boolean {
  const tokens = query.split(/[,\s]+/).filter(Boolean);
  const included = tokens.filter(token => !token.startsWith('!')).map(token => token.toLowerCase());
  const excluded = tokens.filter(token => token.startsWith('!')).map(token => token.slice(1).toLowerCase());
  const value = tag.toLowerCase();

  if (excluded.some(token => value.startsWith(token))) {
    return false;
  }

  return included.length === 0 || included.some(token => value.startsWith(token));
}

/** Hides numeric and internal tags when the selected noise mode requests it. */
export function passesNoiseFilter(tag: string, noise: ReaderAnalysisFilters['noise']): boolean {
  if (noise === 'core') {
    return isCoreTag(tag);
  }

  if (noise === 'noscript') {
    return !/^\d+$/.test(tag) && !['SPAWN_TIME_COUNT', 'TAG_NOT_SET', 'ENTITY_ID'].includes(tag);
  }

  return true;
}

/** Applies entity, tag, noise, and stream-match filters to one change. */
export function passesChange(change: Pick<PowerChange, 'entityUid' | 'tag' | 'matchedIndex'>, filters: ReaderAnalysisFilters): boolean {
  if (filters.entityUid != null && filters.entityUid !== change.entityUid) {
    return false;
  }

  if (!passesNoiseFilter(change.tag, filters.noise) || !matchesTagQuery(change.tag, filters.tagQuery)) {
    return false;
  }

  return !filters.onlyUnmatched || change.matchedIndex < 0;
}
