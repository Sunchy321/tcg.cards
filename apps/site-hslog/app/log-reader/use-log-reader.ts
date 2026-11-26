import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { GameBoundary, LogStream } from './parser';
import type {
  ReaderFileSummary,
  ReaderStreamPage,
} from './protocol';
import { createReaderWorkerClient } from './worker-client';

/** Tracks one imported file while its contents remain inside the Worker. */
export interface ReaderFileState extends ReaderFileSummary {
  status: 'loading' | 'ready' | 'error';
}

const pageSize = 160;

/** Owns imported file selection, game selection, and stream paging. */
export function useLogReader() {
  const client = createReaderWorkerClient();
  const files = shallowRef<ReaderFileState[]>([]);
  const activeFileId = ref<string | null>(null);
  const selectedGameIndex = ref<number | null>(null);
  const selectedStream = ref<LogStream>('GameState');
  const currentPage = ref(0);
  const page = shallowRef<ReaderStreamPage | null>(null);
  const isLoadingPage = ref(false);
  const hasUnsupportedFiles = ref(false);
  let pageRequestSequence = 0;

  const activeFile = computed(() => files.value.find(file => file.id === activeFileId.value) ?? null);
  const activeGame = computed(() => activeFile.value?.games.find(game => game.index === selectedGameIndex.value) ?? null);
  const pageCount = computed(() => Math.max(1, Math.ceil((page.value?.total ?? 0) / pageSize)));

  /** Replaces one file's state without mutating the displayed file list. */
  function updateFile(fileId: string, update: (file: ReaderFileState) => ReaderFileState): void {
    files.value = files.value.map(file => file.id === fileId ? update(file) : file);
  }

  /** Reads a Worker page only when the active file has finished parsing. */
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

      if (requestSequence !== pageRequestSequence || response.type !== 'page-read') {
        return;
      }

      page.value = response.page;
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

  /** Adds selected Power.log files and parses them one at a time. */
  async function addFiles(selectedFiles: FileList | File[]): Promise<void> {
    const allFiles = Array.from(selectedFiles);
    const logFiles = allFiles.filter(file => /\.(?:log|txt)$/i.test(file.name));

    hasUnsupportedFiles.value = logFiles.length !== allFiles.length;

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

      files.value = [...files.value, initialState];
      activeFileId.value = fileId;
      selectedGameIndex.value = null;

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

        updateFile(fileId, () => ({
          ...response.summary,
          status: 'ready',
        }));

        if (activeFileId.value === fileId) {
          selectedGameIndex.value = response.summary.games[0]?.index ?? null;
        }
      } catch {
        updateFile(fileId, current => ({ ...current, status: 'error' }));
      }
    }
  }

  /** Selects a file and resets the view to its first segment. */
  function selectFile(fileId: string | null): void {
    activeFileId.value = fileId;
    selectedGameIndex.value = files.value.find(file => file.id === fileId)?.games[0]?.index ?? null;
    currentPage.value = 0;
  }

  /** Selects one game boundary and returns to its first page. */
  function selectGame(game: GameBoundary): void {
    selectedGameIndex.value = game.index;
    currentPage.value = 0;
  }

  /** Selects a log stream and returns to its first page. */
  function selectStream(stream: LogStream): void {
    selectedStream.value = stream;
    currentPage.value = 0;
  }

  /** Moves to the adjacent page when that page exists. */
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

  onBeforeUnmount(() => {
    client.dispose();
  });

  return {
    files,
    activeFile,
    activeFileId,
    activeGame,
    selectedGameIndex,
    selectedStream,
    currentPage,
    page,
    pageCount,
    isLoadingPage,
    hasUnsupportedFiles,
    addFiles,
    selectFile,
    selectGame,
    selectStream,
    movePage,
  };
}
