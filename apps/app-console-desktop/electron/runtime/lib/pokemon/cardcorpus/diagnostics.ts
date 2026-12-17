import type { CardCorpusDiagnosticGroup, CardCorpusDiagnosticSample } from '@tcg-cards/db/schema/local/pokemon';

/** Maximum number of samples retained for one diagnostic type. */
export const diagnosticSampleLimit = 20;

/** Collects warning totals and bounded samples grouped by diagnostic type. */
export class DiagnosticCollector {
  private readonly groups = new Map<string, CardCorpusDiagnosticGroup>();

  /** Records one warning and retains the first samples for its type. */
  add(type: string, sample: CardCorpusDiagnosticSample): void {
    const group = this.groups.get(type) ?? { type, total: 0, samples: [] };
    group.total++;
    if (group.samples.length < diagnosticSampleLimit) {
      group.samples.push(sample);
    }
    this.groups.set(type, group);
  }

  /** Returns every recorded diagnostic group in first-seen order. */
  list(): CardCorpusDiagnosticGroup[] {
    return [...this.groups.values()];
  }
}
