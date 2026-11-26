import { parsePowerLog, type LogStream, type ParsedLogLine, type ParsedPowerLog } from './parser';
import type {
  ReaderWorkerRequest,
  ReaderWorkerResponse,
} from './protocol';

/** Keeps one parsed file and its per-game stream indexes in Worker memory. */
interface WorkerDocument {
  parsed:      ParsedPowerLog;
  linesByGame: Map<number, Record<LogStream, ParsedLogLine[]>>;
}

const documents = new Map<string, WorkerDocument>();

/** Groups the two streams by game so later page reads stay small. */
function indexLinesByGame(parsed: ParsedPowerLog): Map<number, Record<LogStream, ParsedLogLine[]>> {
  const linesByGame = new Map<number, Record<LogStream, ParsedLogLine[]>>();

  for (const game of parsed.games) {
    linesByGame.set(game.index, {
      GameState:     [],
      PowerTaskList: [],
    });
  }

  for (const stream of ['GameState', 'PowerTaskList'] as const) {
    for (const line of parsed.streams[stream]) {
      linesByGame.get(line.gameIndex)?.[stream].push(line);
    }
  }

  return linesByGame;
}

/** Reads a file and keeps its raw lines and parsed model inside the Worker. */
async function parseFile(request: Extract<ReaderWorkerRequest, { type: 'parse-file' }>): Promise<void> {
  const text = await request.file.text();
  const parsed = parsePowerLog(text);
  const document: WorkerDocument = {
    parsed,
    linesByGame: indexLinesByGame(parsed),
  };

  documents.set(request.fileId, document);

  const summary = {
    id:          request.fileId,
    name:        request.name,
    size:        request.size,
    lineCount:   parsed.lineCount,
    buildNumber: parsed.buildNumber,
    games:       parsed.games,
  };

  self.postMessage({
    type:      'file-parsed',
    requestId: request.requestId,
    summary,
  } satisfies ReaderWorkerResponse);
}

/** Sends only the requested records back to the UI thread. */
function readPage(request: Extract<ReaderWorkerRequest, { type: 'read-page' }>): void {
  const document = documents.get(request.fileId);

  if (!document) {
    self.postMessage({
      type:      'error',
      requestId: request.requestId,
      fileId:    request.fileId,
      code:      'file-not-found',
    } satisfies ReaderWorkerResponse);
    return;
  }

  const lines = document.linesByGame.get(request.gameIndex)?.[request.stream] ?? [];
  const pageLines = lines.slice(request.offset, request.offset + request.limit);
  const rows = pageLines.map(line => ({
    ...line,
    rawLine: document.parsed.lines[line.lineIndex] ?? '',
  }));

  self.postMessage({
    type:      'page-read',
    requestId: request.requestId,
    page:      {
      fileId:    request.fileId,
      gameIndex: request.gameIndex,
      stream:    request.stream,
      offset:    request.offset,
      total:     lines.length,
      rows,
    },
  } satisfies ReaderWorkerResponse);
}

/** Routes one UI request to the matching local parser operation. */
async function handleRequest(request: ReaderWorkerRequest): Promise<void> {
  try {
    if (request.type === 'parse-file') {
      await parseFile(request);
      return;
    }

    readPage(request);
  } catch {
    self.postMessage({
      type:      'error',
      requestId: request.requestId,
      fileId:    request.fileId,
      code:      'read-failed',
    } satisfies ReaderWorkerResponse);
  }
}

self.addEventListener('message', (event: MessageEvent<ReaderWorkerRequest>) => {
  void handleRequest(event.data);
});
