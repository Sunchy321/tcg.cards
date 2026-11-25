/** English Scryfall printing data needed to choose an EC comparison value. */
type ComparisonPrint = {
  set:             string;
  collectorNumber: string;
  releasedAt:      string;
  games:           string[];
  finishes:        string[];
  digital:         boolean;
  legalities:      Record<string, string>;
};

/** Chooses the consistent Scryfall status from EC's preferred printing evidence. */
export function oldSchoolComparisonStatus(
  prints: ComparisonPrint[],
  baseSets: ReadonlySet<string>,
): string | undefined {
  const preferred = prints.filter(print => !print.digital
    && print.games.includes('paper')
    && print.finishes.includes('nonfoil')
    && (baseSets.has(print.set) || isNamedPromo(print)));

  // Original EC printings and later versions can carry different Scryfall values.
  const evidence = preferred.length > 0 ? preferred : prints;
  const status = evidence[0]?.legalities.oldschool;
  return status && evidence.every(print => print.legalities.oldschool === status) ? status : undefined;
}

/** Matches the original printings of the three promos named in EC's rules. */
function isNamedPromo(print: ComparisonPrint): boolean {
  return (print.set === 'phpr' && print.releasedAt === '1994-11-01'
    && (print.collectorNumber === '1' || print.collectorNumber === '2'))
  || (print.set === 'pdrc' && print.releasedAt === '1994-07-15' && print.collectorNumber === '1');
}
