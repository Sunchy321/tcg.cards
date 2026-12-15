import { announcementRuleId, config, printRuleList, ruleStatuses, type AnnouncementRule, type Config, type Game, type PrintRule, type Rule } from '@tcg-cards/model/legality/config';
import type { Condition } from '@tcg-cards/model/legality/condition';
import { formatStatusReferences, validateCondition, validatePrintCondition } from './condition';
import { assertUniqueRuleSlugs } from './slug';

/** Validates a complete configuration against available formats and game statuses. */
export function parseConfig(value: unknown, selectedGame: Game, availableFormats: string[]): Config {
  const parsed = config.parse(value);
  const normalizedRules = [...parsed.rules];
  if (!normalizedRules.some((item): item is AnnouncementRule => 'kind' in item && item.kind === 'announcement')) {
    normalizedRules.push({ id: announcementRuleId, slug: 'announcement', kind: 'announcement' });
  }
  const normalized = { ...parsed, rules: normalizedRules };
  const normalizedAnnouncementRules = normalized.rules.filter((item): item is AnnouncementRule => 'kind' in item && item.kind === 'announcement');
  assertUniqueRuleSlugs([...normalized.overallRules, ...normalized.rules].map(item => item.slug));
  const allowedFormats = new Set(availableFormats);
  const allowedStatuses: ReadonlySet<string> = new Set(ruleStatuses[selectedGame]);

  if (new Set(normalized.formats).size !== normalized.formats.length || normalized.formats.some(format => !allowedFormats.has(format))) {
    throw new Error('Selected formats contain an unknown or duplicate format');
  }

  if (normalizedAnnouncementRules.length !== 1 || normalizedAnnouncementRules[0]!.id !== announcementRuleId) {
    throw new Error('The announcement rule must be the single fixed rule for each game');
  }
  const keywords = normalized.formatKeywords ?? [];
  if (selectedGame !== 'magic' && keywords.length > 0) {
    throw new Error('Special format keywords are available only for Magic');
  }
  const keywordNames = new Set<string>();
  for (const item of keywords) {
    if (keywordNames.has(item.keyword)) {
      throw new Error('Format keywords must be unique');
    }
    keywordNames.add(item.keyword);
    if (new Set(item.formats).size !== item.formats.length || item.formats.some(format => !allowedFormats.has(format))) {
      throw new Error(`Format keyword contains an unknown or duplicate format: ${item.keyword}`);
    }
  }

  const ruleIds = new Set<string>();
  const dependencyGraph = new Map(normalized.formats.map(format => [format, new Set<string>()]));
  for (const item of [...normalized.overallRules, ...normalized.rules]) {
    if (ruleIds.has(item.id)) {
      throw new Error('Rule IDs must be unique');
    }
    ruleIds.add(item.id);
    if ('kind' in item) {
      continue;
    }
    if (!allowedStatuses.has(item.status)) {
      throw new Error(`Status is not available for ${selectedGame}: ${item.status}`);
    }
    if (new Set(item.cardIds).size !== item.cardIds.length) {
      throw new Error('Rule card IDs must be unique');
    }
    const formatSpecificRule = 'formats' in item ? item as Rule : null;
    if (item.payload.condition) {
      const pennyListAllowed = formatSpecificRule?.formats.length === 1 && formatSpecificRule.formats[0] === 'penny';
      validateCondition(
        item.payload.condition,
        selectedGame,
        'card',
        formatSpecificRule != null,
        formatSpecificRule != null,
        pennyListAllowed,
        formatSpecificRule?.status === 'derived',
      );
      if (formatSpecificRule) {
        const targets = formatStatusReferences(item.payload.condition);
        const appliesTo = formatSpecificRule.formats.length === 0 ? normalized.formats : formatSpecificRule.formats;
        for (const target of targets) {
          if (!allowedFormats.has(target) || !normalized.formats.includes(target)) {
            throw new Error(`Cross-format condition references an unknown or unselected format: ${target}`);
          }
          if (appliesTo.includes(target)) {
            throw new Error(`Cross-format condition cannot reference its own format: ${target}`);
          }
          for (const source of appliesTo) {
            dependencyGraph.get(source)?.add(target);
          }
        }
        validateFormatStatuses(item.payload.condition, allowedStatuses, selectedGame);
      }
    }
  }

  for (const item of normalized.rules) {
    if ('kind' in item) {
      continue;
    }
    if (new Set(item.formats).size !== item.formats.length || item.formats.some(format => !allowedFormats.has(format))) {
      throw new Error('Rule formats contain an unknown or duplicate format');
    }
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (format: string) => {
    if (visiting.has(format)) {
      throw new Error(`Cross-format conditions contain a cycle at ${format}`);
    }
    if (visited.has(format)) {
      return;
    }
    visiting.add(format);
    for (const dependency of dependencyGraph.get(format) ?? []) {
      visit(dependency);
    }
    visiting.delete(format);
    visited.add(format);
  };
  for (const format of normalized.formats) {
    visit(format);
  }

  return normalized;
}

/** Rejects invalid Magic statuses anywhere in a cross-format condition tree. */
function validateFormatStatuses(node: Condition, allowedStatuses: ReadonlySet<string>, selectedGame: Game): void {
  if (node.kind === 'formatStatus') {
    if (!allowedStatuses.has(node.status)) {
      throw new Error(`Status is not available for ${selectedGame}: ${node.status}`);
    }
    return;
  }
  if (node.kind === 'and' || node.kind === 'or') {
    for (const child of node.children) {
      validateFormatStatuses(child, allowedStatuses, selectedGame);
    }
    return;
  }
  if (node.kind === 'not' || node.kind === 'anyPrint' || node.kind === 'allPrint') {
    validateFormatStatuses(node.child, allowedStatuses, selectedGame);
  }
}

/** Validates ordered Magic print rules against registered print facts and formats. */
export function parsePrintRules(value: unknown, selectedGame: Game, availableFormats?: string[]): PrintRule[] {
  if (selectedGame !== 'magic') {
    throw new Error('Print rules are only available for Magic');
  }

  const compatibleValue = Array.isArray(value)
    ? value.map(rule => rule && typeof rule === 'object' && !('mode' in rule) ? { ...rule, mode: 'overall' } : rule)
    : value;
  const parsed = printRuleList.parse(compatibleValue);
  assertUniqueRuleSlugs(parsed.map(item => item.slug));
  const ids = new Set<string>();
  const formats = availableFormats ? new Set(availableFormats) : undefined;

  for (const item of parsed) {
    if (ids.has(item.id)) {
      throw new Error('Print rule IDs must be unique');
    }
    ids.add(item.id);
    if (item.mode === 'format' && formats && !formats.has(item.format)) {
      throw new Error(`Print rule contains an unknown format: ${item.format}`);
    }
    if (item.payload.condition) {
      validatePrintCondition(item.payload.condition, selectedGame);
    }
  }

  return parsed;
}
