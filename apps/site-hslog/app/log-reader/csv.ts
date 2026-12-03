import type { StreamAnalysis } from './analysis';
import { passesChange } from './filters';
import type { ReaderAnalysisFilters, ReaderCsvExport } from './protocol';

/** Escapes one cell using standard quoted CSV field rules. */
function csvField(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Formats a Power.log timestamp to the millisecond precision used by exports. */
function formatEventTime(timestamp: string): string {
  const [whole, fraction = ''] = timestamp.split('.');
  const milliseconds = Math.round(Number(`0.${fraction}`) * 1000);
  return `${whole}.${String(milliseconds).padStart(3, '0').slice(-3)}`;
}

/** Exports the selected stream with the original reader's columns and filters. */
export function createChangesCsv(analysis: StreamAnalysis, fileName: string, filters: ReaderAnalysisFilters): ReaderCsvExport {
  const rows: unknown[][] = [['game', 'event', 'time', 'entity_id', 'entity_name', 'card_id', 'tag', 'old', 'new', 'kind', 'has_pt']];

  for (const change of analysis.changes) {
    if (!passesChange(change, filters)) {
      continue;
    }

    const entity = analysis.entities.find(candidate => candidate.uid === change.entityUid);
    const event = analysis.events[change.eventIndex];
    rows.push([
      change.entityUid > 0 ? Math.floor(change.entityUid / 1_000_000) + 1 : '',
      change.eventIndex + 1,
      event ? formatEventTime(event.timestamp) : '',
      entity?.id ?? '',
      entity?.name ?? '',
      entity?.cardId ?? '',
      change.tag,
      change.known ? change.oldValue : '',
      change.value,
      change.kind,
      change.matchedIndex >= 0 ? '1' : '0',
    ]);
  }

  const csv = `\ufeff${rows.map(row => row.map(csvField).join(',')).join('\r\n')}`;

  return {
    filename: `${fileName.replace(/\.[^.]+$/, '') || 'power'}-changes.csv`,
    csv,
    rowCount: rows.length - 1,
  };
}
