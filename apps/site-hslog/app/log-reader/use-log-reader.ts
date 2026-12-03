import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { GameBoundary, LogStream } from './parser';
import type {
  ReaderAnalysisFilters,
  ReaderAnalysisSummary,
  ReaderCsvExport,
  ReaderEntityHistory,
  ReaderEntitySearch,
  ReaderEventDetail,
  ReaderStreamPage,
} from './protocol';
import { deleteSavedLog, readSavedLog, writeSavedLog } from './saved-log';
import { createReaderWorkerClient } from './worker-client';

/** Tracks one imported file while its contents remain inside the Worker. */
export interface ReaderFileState extends ReaderFileSummary {
  status: 'loading' | 'ready' | 'error';
}

/** Describes the public file metadata passed from the Worker. */
interface ReaderFileSummary {
  id:          string;
  name:        string;
  size:        number;
  lineCount:   number;
  buildNumber: string | null;
  games:       GameBoundary[];
}

const pageSize = 160;
const historyPageSize = 200;

/** Identifies a user-visible problem while saving, restoring, or clearing the selected log. */
export type ReaderPersistenceNoticeKind = 'restore' | 'save' | 'clear';

/** Carries a storage notice to the page without exposing browser error details. */
export interface ReaderPersistenceNotice {
  kind: ReaderPersistenceNoticeKind;
}

/** Owns local file selection, filtering, event details, and export requests. */
export function useLogReader() {
  const client = createReaderWorkerClient();
  const files = shallowRef<ReaderFileState[]>([]);
  const isRestoringSavedFile = ref(true);
  const hasSavedLog = ref(false);
  const persistenceNotice = shallowRef<ReaderPersistenceNotice | null>(null);
  const activeFileId = ref<string | null>(null);
  const selectedGameIndex = ref<number | null>(null);
  const selectedStream = ref<LogStream>('GameState');
  const selectedEventIndex = ref<number | null>(null);
  const selectedEntityUid = ref<number | null>(null);
  const currentPage = ref(0);
  const page = shallowRef<ReaderStreamPage | null>(null);
  const analysis = shallowRef<ReaderAnalysisSummary | null>(null);
  const eventDetail = shallowRef<ReaderEventDetail | null>(null);
  const entityHistory = shallowRef<ReaderEntityHistory | null>(null);
  const entitySearch = shallowRef<ReaderEntitySearch>({ entities: [], total: 0 });
  const csvExport = shallowRef<ReaderCsvExport | null>(null);
  const filters = shallowRef<ReaderAnalysisFilters>({
    query:         '',
    entityUid:     null,
    tagQuery:      '',
    noise:         'all',
    onlyUnmatched: false,
  });
  const isLoadingPage = ref(false);
  const isLoadingAnalysis = ref(false);
  const isLoadingEvent = ref(false);
  const isLoadingHistory = ref(false);
  const isExporting = ref(false);
  const hasUnsupportedFiles = ref(false);
  const sourceFiles = new Map<string, File>();
  let persistenceQueue: Promise<void> = Promise.resolve();
  let persistenceSequence = 0;
  let pageRequestSequence = 0;
  let analysisRequestSequence = 0;
  let eventRequestSequence = 0;
  let historyRequestSequence = 0;
  let searchRequestSequence = 0;
  let exportRequestSequence = 0;

  const activeFile = computed(() => files.value.find(file => file.id === activeFileId.value) ?? null);
  const activeGame = computed(() => activeFile.value?.games.find(game => game.index === selectedGameIndex.value) ?? null);
  const pageCount = computed(() => Math.max(1, Math.ceil((page.value?.total ?? 0) / pageSize)));

  /** Invalidates pending reads and removes data belonging to the previous selection. */
  function clearSelectionData(): void {
    pageRequestSequence++;
    analysisRequestSequence++;
    eventRequestSequence++;
    historyRequestSequence++;
    searchRequestSequence++;
    exportRequestSequence++;
    page.value = null;
    analysis.value = null;
    eventDetail.value = null;
    entityHistory.value = null;
    entitySearch.value = { entities: [], total: 0 };
    csvExport.value = null;
    isLoadingPage.value = false;
    isLoadingAnalysis.value = false;
    isLoadingEvent.value = false;
    isLoadingHistory.value = false;
    isExporting.value = false;
  }

  /** Replaces one file's state without mutating the displayed file list. */
  function updateFile(fileId: string, update: (file: ReaderFileState) => ReaderFileState): void {
    files.value = files.value.map(file => file.id === fileId ? update(file) : file);
  }

  /** Reports a storage problem using a stable, localized notice category. */
  function reportPersistenceNotice(kind: ReaderPersistenceNoticeKind): void {
    persistenceNotice.value = { kind };
  }

  /** Replaces the current browser copy and keeps storage work in selection order. */
  function saveSelectedFile(file: File): void {
    const sequence = ++persistenceSequence;
    const task = persistenceQueue.catch(() => undefined).then(async () => {
      try {
        await writeSavedLog(file);

        if (sequence === persistenceSequence) {
          hasSavedLog.value = true;
          persistenceNotice.value = null;
        }
      } catch {
        try {
          await deleteSavedLog();
        } catch {
          // A failed write must not restore the previous selection on the next visit.
        }

        if (sequence === persistenceSequence) {
          hasSavedLog.value = false;
          reportPersistenceNotice('save');
        }
      }
    });
    persistenceQueue = task;
  }

  /** Removes the browser copy without closing files in the current session. */
  async function forgetSavedLog(): Promise<void> {
    const sequence = ++persistenceSequence;
    persistenceQueue = persistenceQueue.catch(() => undefined).then(async () => {
      try {
        await deleteSavedLog();

        if (sequence === persistenceSequence) {
          hasSavedLog.value = false;
          persistenceNotice.value = null;
        }
      } catch {
        if (sequence === persistenceSequence) {
          reportPersistenceNotice('clear');
        }
      }
    });

    await persistenceQueue;
  }

  /** Reads a page of raw lines from the active file and stream. */
  async function loadPage(): Promise<void> {
    const file = activeFile.value;
    const gameIndex = selectedGameIndex.value;
    pageRequestSequence++;
    const requestSequence = pageRequestSequence;

    if (!file || file.status !== 'ready' || gameIndex === null) {
      page.value = null;
      isLoadingPage.value = false;
      return;
    }

    isLoadingPage.value = true;

    try {
      const response = await client.send({
        type:      'read-page',
        requestId: crypto.randomUUID(),
        fileId:    file.id,
        gameIndex,
        stream:    selectedStream.value,
        offset:    currentPage.value * pageSize,
        limit:     pageSize,
      });

      if (requestSequence === pageRequestSequence && response.type === 'page-read') {
        page.value = response.page;
      }
    } catch {
      if (requestSequence === pageRequestSequence) {
        page.value = null;
      }
    } finally {
      if (requestSequence === pageRequestSequence) {
        isLoadingPage.value = false;
      }
    }
  }

  /** Reads the filtered event and operation summaries for the selected game. */
  async function loadAnalysis(): Promise<void> {
    const file = activeFile.value;
    const gameIndex = selectedGameIndex.value;
    analysisRequestSequence++;
    const requestSequence = analysisRequestSequence;

    if (!file || file.status !== 'ready' || gameIndex === null) {
      analysis.value = null;
      eventDetail.value = null;
      isLoadingAnalysis.value = false;
      return;
    }

    isLoadingAnalysis.value = true;

    try {
      const response = await client.send({
        type:      'read-analysis',
        requestId: crypto.randomUUID(),
        fileId:    file.id,
        gameIndex,
        stream:    selectedStream.value,
        filters:   filters.value,
      });

      if (requestSequence !== analysisRequestSequence || response.type !== 'analysis-read') {
        return;
      }

      analysis.value = response.analysis;
      if (selectedEventIndex.value === null) {
        selectedEventIndex.value = response.analysis.events[0]?.index ?? null;
      }
    } catch {
      if (requestSequence === analysisRequestSequence) {
        analysis.value = null;
      }
    } finally {
      if (requestSequence === analysisRequestSequence) {
        isLoadingAnalysis.value = false;
      }
    }
  }

  /** Reads the selected event, its visible changes, and its raw source lines. */
  async function loadEvent(): Promise<void> {
    const file = activeFile.value;
    const eventIndex = selectedEventIndex.value;
    eventRequestSequence++;
    const requestSequence = eventRequestSequence;

    if (!file || file.status !== 'ready' || eventIndex === null) {
      eventDetail.value = null;
      isLoadingEvent.value = false;
      return;
    }

    isLoadingEvent.value = true;

    try {
      const response = await client.send({
        type:      'read-event',
        requestId: crypto.randomUUID(),
        fileId:    file.id,
        stream:    selectedStream.value,
        eventIndex,
        filters:   filters.value,
      });

      if (requestSequence === eventRequestSequence && response.type === 'event-read') {
        eventDetail.value = response.detail;
      }
    } catch {
      if (requestSequence === eventRequestSequence) {
        eventDetail.value = null;
      }
    } finally {
      if (requestSequence === eventRequestSequence) {
        isLoadingEvent.value = false;
      }
    }
  }

  /** Reads one page of tag history for the selected entity. */
  async function loadEntityHistory(limit = historyPageSize): Promise<void> {
    const file = activeFile.value;
    const entityUid = selectedEntityUid.value;
    historyRequestSequence++;
    const requestSequence = historyRequestSequence;

    if (!file || file.status !== 'ready' || entityUid === null) {
      entityHistory.value = null;
      isLoadingHistory.value = false;
      return;
    }

    isLoadingHistory.value = true;

    try {
      const response = await client.send({
        type:      'read-entity-history',
        requestId: crypto.randomUUID(),
        fileId:    file.id,
        stream:    selectedStream.value,
        entityUid,
        offset:    0,
        limit,
        filters:   filters.value,
      });

      if (requestSequence === historyRequestSequence && response.type === 'entity-history-read') {
        entityHistory.value = response.history;
      }
    } catch {
      if (requestSequence === historyRequestSequence) {
        entityHistory.value = null;
      }
    } finally {
      if (requestSequence === historyRequestSequence) {
        isLoadingHistory.value = false;
      }
    }
  }

  /** Searches the selected game for entities matching the input text. */
  async function searchEntities(query: string): Promise<void> {
    const file = activeFile.value;
    const gameIndex = selectedGameIndex.value;
    searchRequestSequence++;
    const requestSequence = searchRequestSequence;

    if (!file || file.status !== 'ready' || gameIndex === null || !query.trim()) {
      entitySearch.value = { entities: [], total: 0 };
      return;
    }

    try {
      const response = await client.send({
        type:      'search-entities',
        requestId: crypto.randomUUID(),
        fileId:    file.id,
        gameIndex,
        stream:    selectedStream.value,
        query,
      });

      if (requestSequence === searchRequestSequence && response.type === 'entities-searched') {
        entitySearch.value = response.result;
      }
    } catch {
      if (requestSequence === searchRequestSequence) {
        entitySearch.value = { entities: [], total: 0 };
      }
    }
  }

  /** Requests the filtered CSV for the active file and stream. */
  async function exportCsv(): Promise<ReaderCsvExport | null> {
    const file = activeFile.value;

    if (!file || file.status !== 'ready') {
      return null;
    }

    exportRequestSequence++;
    const requestSequence = exportRequestSequence;
    isExporting.value = true;

    try {
      const response = await client.send({
        type:      'export-csv',
        requestId: crypto.randomUUID(),
        fileId:    file.id,
        stream:    selectedStream.value,
        filters:   filters.value,
      });

      if (requestSequence === exportRequestSequence && response.type === 'csv-exported') {
        csvExport.value = response.result;
        return response.result;
      }

      return null;
    } catch {
      return null;
    } finally {
      if (requestSequence === exportRequestSequence) {
        isExporting.value = false;
      }
    }
  }

  /** Applies reader filters without mutating an in-flight Worker request. */
  function setFilters(update: Partial<ReaderAnalysisFilters>): void {
    filters.value = { ...filters.value, ...update };
  }

  /** Adds selected Power.log files and parses them one at a time. */
  async function addFilesInternal(selectedFiles: File[], persistSelection: boolean): Promise<void> {
    const logFiles = selectedFiles.filter(file => /\.(?:log|txt)$/i.test(file.name));
    hasUnsupportedFiles.value = logFiles.length !== selectedFiles.length;

    for (const file of logFiles) {
      const fileId = crypto.randomUUID();
      const initialState: ReaderFileState = {
        id:          fileId,
        name:        file.name,
        size:        file.size,
        lineCount:   0,
        buildNumber: null,
        games:       [],
        status:      'loading',
      };

      sourceFiles.set(fileId, file);
      files.value = [...files.value, initialState];
      activeFileId.value = fileId;
      selectedGameIndex.value = null;
      selectedEventIndex.value = null;
      selectedEntityUid.value = null;
      clearSelectionData();

      if (persistSelection) {
        saveSelectedFile(file);
      }

      try {
        const response = await client.send({
          type:      'parse-file',
          requestId: crypto.randomUUID(),
          fileId,
          name:      file.name,
          size:      file.size,
          file,
        });

        if (response.type !== 'file-parsed') {
          throw new Error('Unexpected Worker response');
        }

        updateFile(fileId, () => ({ ...response.summary, status: 'ready' }));
        if (activeFileId.value === fileId) {
          selectedGameIndex.value = response.summary.games.find(game => !game.preamble)?.index
            ?? response.summary.games[0]?.index
            ?? null;
        }
      } catch {
        updateFile(fileId, current => ({ ...current, status: 'error' }));
      }
    }
  }

  /** Restores the selected log copy before accepting new files. */
  async function restoreSavedFile(): Promise<void> {
    try {
      const file = await readSavedLog();

      if (file) {
        hasSavedLog.value = true;
        await addFilesInternal([file], false);
      }
    } catch {
      reportPersistenceNotice('restore');
    } finally {
      isRestoringSavedFile.value = false;
    }
  }

  const restorePromise = restoreSavedFile();

  /** Adds new files after the previous selection has finished restoring. */
  async function addFiles(selectedFiles: FileList | File[]): Promise<void> {
    const filesToAdd = Array.from(selectedFiles);
    await restorePromise;
    await addFilesInternal(filesToAdd, true);
  }

  /** Selects a file and resets its game, event, and entity views. */
  function selectFile(fileId: string | null): void {
    clearSelectionData();
    activeFileId.value = fileId;
    selectedGameIndex.value = files.value.find(file => file.id === fileId)?.games.find(game => !game.preamble)?.index
      ?? files.value.find(file => file.id === fileId)?.games[0]?.index
      ?? null;
    selectedEventIndex.value = null;
    selectedEntityUid.value = null;
    entitySearch.value = { entities: [], total: 0 };
    currentPage.value = 0;
    filters.value = { ...filters.value, entityUid: null };

    const sourceFile = fileId ? sourceFiles.get(fileId) : undefined;

    if (sourceFile) {
      saveSelectedFile(sourceFile);
    }
  }

  /** Selects one game boundary and clears event-specific selections. */
  function selectGame(game: GameBoundary): void {
    clearSelectionData();
    selectedGameIndex.value = game.index;
    selectedEventIndex.value = null;
    selectedEntityUid.value = null;
    entitySearch.value = { entities: [], total: 0 };
    currentPage.value = 0;
    filters.value = { ...filters.value, entityUid: null };
  }

  /** Selects a log stream and returns both reading views to their first page. */
  function selectStream(stream: LogStream): void {
    clearSelectionData();
    selectedStream.value = stream;
    selectedEventIndex.value = null;
    selectedEntityUid.value = null;
    entitySearch.value = { entities: [], total: 0 };
    currentPage.value = 0;
    filters.value = { ...filters.value, entityUid: null };
  }

  /** Selects one event in the current timeline. */
  function selectEvent(eventIndex: number): void {
    selectedEventIndex.value = eventIndex;
  }

  /** Opens one entity history and filters the timeline to that entity. */
  function selectEntity(entityUid: number): void {
    selectedEntityUid.value = entityUid;
    filters.value = { ...filters.value, entityUid };
    entitySearch.value = { entities: [], total: 0 };
  }

  /** Clears the active entity focus while leaving the history panel closed. */
  function clearEntityFocus(): void {
    selectedEntityUid.value = null;
    filters.value = { ...filters.value, entityUid: null };
  }

  /** Moves to the adjacent raw-line page when that page exists. */
  function movePage(direction: -1 | 1): void {
    const nextPage = currentPage.value + direction;

    if (nextPage < 0 || nextPage >= pageCount.value) {
      return;
    }

    currentPage.value = nextPage;
  }

  watch([activeFileId, selectedGameIndex, selectedStream, currentPage], () => {
    void loadPage();
  });

  watch([activeFileId, selectedGameIndex, selectedStream, filters], () => {
    void loadAnalysis();
  });

  watch([activeFileId, selectedEventIndex, selectedStream, filters], () => {
    void loadEvent();
  });

  watch([activeFileId, selectedEntityUid, selectedStream, filters], () => {
    void loadEntityHistory();
  });

  onBeforeUnmount(() => {
    client.dispose();
  });

  return {
    files,
    isRestoringSavedFile,
    hasSavedLog,
    persistenceNotice,
    activeFile,
    activeFileId,
    activeGame,
    selectedGameIndex,
    selectedStream,
    selectedEventIndex,
    selectedEntityUid,
    currentPage,
    page,
    analysis,
    eventDetail,
    entityHistory,
    entitySearch,
    csvExport,
    filters,
    pageCount,
    isLoadingPage,
    isLoadingAnalysis,
    isLoadingEvent,
    isLoadingHistory,
    isExporting,
    hasUnsupportedFiles,
    addFiles,
    forgetSavedLog,
    loadEntityHistory,
    searchEntities,
    exportCsv,
    setFilters,
    selectFile,
    selectGame,
    selectStream,
    selectEvent,
    selectEntity,
    clearEntityFocus,
    movePage,
  };
}
