/** The three independent stores that activate a game's search release. */
export const SEARCH_ACTIVATION_UNIT_KEYS = ['postgres', 'd1', 'local'] as const;

/** One independent activation unit key. */
export type SearchActivationUnitKey = (typeof SEARCH_ACTIVATION_UNIT_KEYS)[number];

/** One store activation unit; failures must not roll back or block other units. */
export interface SearchActivationUnit {
  key:   SearchActivationUnitKey;
  label: string;
  activate(): Promise<Record<string, unknown> | undefined>;
}

/** Recorded result of one activation unit. */
export interface SearchActivationUnitOutcome {
  key:        SearchActivationUnitKey;
  label:      string;
  status:     'completed' | 'failed';
  result:     Record<string, unknown>;
  error:      string | null;
  durationMs: number;
}

/** Complete report of one activation run; completed units stay active after failures. */
export interface SearchActivationReport {
  units:     SearchActivationUnitOutcome[];
  completed: SearchActivationUnitKey[];
  failed:    SearchActivationUnitKey[];
}

/** Optional observers for one activation run. */
export interface SearchActivationOptions {
  /** Receives each unit outcome as soon as that unit finishes. */
  onOutcome?: (outcome: SearchActivationUnitOutcome) => Promise<void> | void;
  /** Returns an error to abort with when a unit failure must not be contained (for task boundaries). */
  interrupt?: (error: unknown) => Error | null;
}

/**
 * Runs each storage activation unit independently within its own store.
 * A failed unit is recorded and does not undo completed units or prevent later
 * units from activating; only a malformed unit plan is rejected up front.
 */
export async function runSearchActivationUnits(
  units: readonly SearchActivationUnit[],
  options: SearchActivationOptions = {},
): Promise<SearchActivationReport> {
  const seen = new Set<SearchActivationUnitKey>();
  for (const unit of units) {
    if (seen.has(unit.key)) {
      throw new Error('搜索发布计划包含重复的激活单元，请重新发起发布。');
    }
    seen.add(unit.key);
  }

  const outcomes: SearchActivationUnitOutcome[] = [];
  for (const unit of units) {
    const startedAt = Date.now();
    let outcome: SearchActivationUnitOutcome;
    try {
      const result = await unit.activate();
      outcome = {
        key:        unit.key,
        label:      unit.label,
        status:     'completed',
        result:     result ?? {},
        error:      null,
        durationMs: Math.max(0, Date.now() - startedAt),
      };
    } catch (error) {
      const interruption = options.interrupt?.(error);
      if (interruption) throw interruption;
      outcome = {
        key:        unit.key,
        label:      unit.label,
        status:     'failed',
        result:     {},
        error:      error instanceof Error ? error.message : String(error),
        durationMs: Math.max(0, Date.now() - startedAt),
      };
    }
    outcomes.push(outcome);
    await options.onOutcome?.(outcome);
  }

  return {
    units:     outcomes,
    completed: outcomes.filter(outcome => outcome.status === 'completed').map(outcome => outcome.key),
    failed:    outcomes.filter(outcome => outcome.status === 'failed').map(outcome => outcome.key),
  };
}
