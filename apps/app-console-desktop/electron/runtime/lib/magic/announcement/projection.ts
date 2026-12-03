import { magicFormatKeywordMap } from './data/format-keywords';

/** Maps configured announcement keywords to their target format ids. */
export type FormatKeywordMap = Readonly<Record<string, readonly string[]>>;

/** One resolved target format and the temporal behavior selected by the authored prefix. */
export interface FormatTarget {
  formatId:     string;
  carryForward: boolean;
}

/** Return the configured `#name` key for either alias prefix; literal format ids have no key. */
export function formatKeywordKey(format: string | null): string | null {
  if (format == null) {
    return null;
  }
  if (format.startsWith('#')) {
    return format;
  }
  return format.startsWith('@') ? `#${format.slice(1)}` : null;
}

/** Whether the selector is an alias rather than a literal format id. */
export function isFormatKeyword(format: string | null): boolean {
  return formatKeywordKey(format) != null;
}

/** Resolve aliases from their existing `#name` configuration and retain prefix timing semantics. */
export function resolveFormatTargets(format: string | null, keywords: FormatKeywordMap = magicFormatKeywordMap): FormatTarget[] {
  if (format == null) {
    return [];
  }
  const key = formatKeywordKey(format);
  if (key != null) {
    const carryForward = format.startsWith('@');
    return (keywords[key] ?? []).map(formatId => ({ formatId, carryForward }));
  }
  return [{ formatId: format, carryForward: false }];
}

/** Expand a selector to target format ids; literal format ids pass through unchanged. */
export function resolveFormats(format: string | null, keywords: FormatKeywordMap = magicFormatKeywordMap): string[] {
  return resolveFormatTargets(format, keywords).map(target => target.formatId);
}

/** Parse an authored banlist copy reference without treating malformed references as groups. */
export function cloneSourceFormats(cardId: string): string[] | null {
  if (!cardId.startsWith('#{clone')) {
    return null;
  }
  const match = /^#\{clone:([^{}]+)\}$/.exec(cardId);
  if (match == null) {
    throw new Error(`禁排表复制写法无效：${cardId}`);
  }
  const formats = match[1]!.split(',').map(id => id.trim());
  if (formats.some(id => id.length === 0) || new Set(formats).size !== formats.length) {
    throw new Error(`禁排表来源赛制无效或重复：${cardId}`);
  }
  return formats;
}

/** A # cardId other than a clone reference addresses a sentinel group. */
export function isSentinelCardId(cardId: string): boolean {
  return cardId.startsWith('#') && !cardId.startsWith('#{clone');
}
