/** Builds a deterministic slug for an existing rule that has no saved slug yet. */
export function defaultRuleSlug(id: string): string {
  return `rule-${id.replaceAll('-', '').toLowerCase()}`;
}

/** Builds an unused default slug for one newly created rule. */
export function uniqueRuleSlug(id: string, existingSlugs: Iterable<string>): string {
  const existing = new Set(existingSlugs);
  const base = defaultRuleSlug(id);
  let candidate = base;
  let suffix = 2;
  while (existing.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

/** Identifies a rule slug the editor can correct. */
export class RuleSlugValidationError extends Error {}

/** Rejects invalid or duplicate slugs in one game's rule configuration. */
export function assertUniqueRuleSlugs(slugs: Iterable<string>): void {
  const seen = new Set<string>();
  for (const slug of slugs) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      throw new RuleSlugValidationError('规则标识只能包含小写字母、数字和连字符');
    }
    if (seen.has(slug)) {
      throw new RuleSlugValidationError(`规则标识「${slug}」已在当前游戏中使用。`);
    }
    seen.add(slug);
  }
}
