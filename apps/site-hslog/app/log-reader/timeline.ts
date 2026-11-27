/** Identifies one row that can be grouped under a turn heading. */
export interface TurnTimelineRow {
  gameIndex: number;
  turn:      number;
}

/** Holds consecutive rows belonging to one game and turn. */
export interface TurnTimelineSection<T extends TurnTimelineRow> {
  key:       string;
  gameIndex: number;
  turn:      number;
  items:     T[];
}

/** Groups adjacent timeline rows by turn and starts a fresh section for each game. */
export function groupTimelineByTurn<T extends TurnTimelineRow>(rows: T[]): TurnTimelineSection<T>[] {
  const sections: TurnTimelineSection<T>[] = [];

  for (const row of rows) {
    let section = sections.at(-1);

    if (!section || section.gameIndex !== row.gameIndex || section.turn !== row.turn) {
      section = {
        key:       `${row.gameIndex}:${row.turn}:${sections.length}`,
        gameIndex: row.gameIndex,
        turn:      row.turn,
        items:     [],
      };
      sections.push(section);
    }

    section.items.push(row);
  }

  return sections;
}
