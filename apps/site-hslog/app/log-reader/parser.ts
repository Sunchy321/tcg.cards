import { analyzePowerLog, type PowerLogAnalysis } from './analysis';

/** Identifies one of the two Power.log game-state streams. */
export type LogStream = 'GameState' | 'PowerTaskList';

/** Describes one recognized Power.log record without copying its raw text. */
export interface ParsedLogLine {
  lineIndex: number;
  gameIndex: number;
  stream:    LogStream;
  timestamp: string;
  method:    string;
  entityId?: number;
  cardId?:   string;
}

/** Marks the source line range for one game or a leading partial log. */
export interface GameBoundary {
  index:            number;
  startLine:        number;
  endLineExclusive: number;
  preamble:         boolean;
  lineCounts:       Record<LogStream, number>;
}

/** Holds the raw lines and metadata needed by the local reader. */
export interface ParsedPowerLog {
  lineCount:   number;
  lines:       string[];
  buildNumber: string | null;
  games:       GameBoundary[];
  streams:     Record<LogStream, ParsedLogLine[]>;
  analysis:    PowerLogAnalysis;
}

/** Holds one supported log header while the parser locates file metadata. */
interface LogRecord {
  lineIndex: number;
  timestamp: string;
  source:    string;
  method:    string;
  payload:   string;
}

const logLinePattern = /^\S\s+(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?\s+([^\s.]+)\.(\w+)\(\) - ?(.*)$/;
const buildNumberPattern = /\bBuildNumber=(\d+)\b/;
const cardIdPattern = /\bCardID=([^\s,]+)/;
const entityIdPattern = /\b(?:Creating\s+ID|EntityID|ID|id)=(\d+)/;

/** Reads timestamped records while retaining the original source line indexes. */
function readLogRecord(raw: string, lineIndex: number): LogRecord | null {
  const match = logLinePattern.exec(raw);

  if (!match) {
    return null;
  }

  const [, hour, minute, second, fraction, source, method, payload] = match;

  return {
    lineIndex,
    timestamp: `${hour!}:${minute!}:${second!}${fraction ? `.${fraction}` : ''}`,
    source:    source!,
    method:    method!,
    payload:   payload!,
  };
}

/** Finds game starts in the preferred stream and uses the other stream as a fallback. */
function findGameStarts(records: LogRecord[]): number[] {
  const gameStateStarts = records
    .filter(record => record.source === 'GameState'
      && record.method === 'DebugPrintPower'
      && record.payload.trimStart().startsWith('CREATE_GAME'))
    .map(record => record.lineIndex);

  if (gameStateStarts.length > 0) {
    return gameStateStarts;
  }

  return records
    .filter(record => record.source === 'PowerTaskList'
      && record.method === 'DebugPrintPower'
      && record.payload.trimStart().startsWith('CREATE_GAME'))
    .map(record => record.lineIndex);
}

/** Creates game ranges and preserves any records before the first game marker. */
function createGameBoundaries(starts: number[], lineCount: number): GameBoundary[] {
  if (starts.length === 0) {
    return [{
      index:            0,
      startLine:        0,
      endLineExclusive: lineCount,
      preamble:         true,
      lineCounts:       {
        GameState:     0,
        PowerTaskList: 0,
      },
    }];
  }

  const games: GameBoundary[] = [];
  const hasPreamble = starts[0]! > 0;

  if (hasPreamble) {
    games.push({
      index:            0,
      startLine:        0,
      endLineExclusive: starts[0]!,
      preamble:         true,
      lineCounts:       {
        GameState:     0,
        PowerTaskList: 0,
      },
    });
  }

  for (let index = 0; index < starts.length; index++) {
    const startLine = starts[index]!;
    const endLineExclusive = starts[index + 1] ?? lineCount;

    games.push({
      index:      games.length,
      startLine,
      endLineExclusive,
      preamble:   false,
      lineCounts: {
        GameState:     0,
        PowerTaskList: 0,
      },
    });
  }

  return games;
}

/** Assigns each parsed record to the game range that contains its source line. */
function assignGameIndexes(records: LogRecord[], games: GameBoundary[]): ParsedLogLine[] {
  let gamePosition = 0;
  const parsed: ParsedLogLine[] = [];

  for (const record of records) {
    while (gamePosition + 1 < games.length
      && record.lineIndex >= games[gamePosition]!.endLineExclusive) {
      gamePosition++;
    }

    const entry: ParsedLogLine = {
      lineIndex: record.lineIndex,
      gameIndex: games[gamePosition]!.index,
      stream:    record.source === 'GameState' ? 'GameState' : 'PowerTaskList',
      timestamp: record.timestamp,
      method:    record.method,
    };
    const entityId = entityIdPattern.exec(record.payload)?.[1];
    const cardId = cardIdPattern.exec(record.payload)?.[1];

    if (entityId) {
      entry.entityId = Number(entityId);
    }

    if (cardId) {
      entry.cardId = cardId;
    }

    parsed.push(entry);
  }

  return parsed;
}

/** Parses a local Power.log into file metadata and its two ordered streams. */
export function parsePowerLog(text: string): ParsedPowerLog {
  const lines = text.split(/\r?\n/);
  const records: LogRecord[] = [];
  let buildNumber: string | null = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const record = readLogRecord(lines[lineIndex]!, lineIndex);

    if (!record) {
      continue;
    }

    if (buildNumber === null && record.method === 'DebugPrintGame') {
      buildNumber = buildNumberPattern.exec(record.payload)?.[1] ?? null;
    }

    if (record.method === 'DebugPrintPower'
      && (record.source === 'GameState' || record.source === 'PowerTaskList')) {
      records.push(record);
    }
  }

  const games = createGameBoundaries(findGameStarts(records), lines.length);
  const parsedLines = assignGameIndexes(records, games);

  for (const line of parsedLines) {
    games[line.gameIndex]!.lineCounts[line.stream]++;
  }

  return {
    lineCount: lines.length,
    lines,
    buildNumber,
    games,
    streams:   {
      GameState:     parsedLines.filter(line => line.stream === 'GameState'),
      PowerTaskList: parsedLines.filter(line => line.stream === 'PowerTaskList'),
    },
    analysis: analyzePowerLog(lines, games),
  };
}
