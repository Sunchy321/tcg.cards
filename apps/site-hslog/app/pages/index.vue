<template>
  <div
    class="reader-page min-h-dvh flex flex-col"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <header class="reader-header flex flex-wrap items-center gap-3 border-b px-4 py-3 sm:px-6">
      <div class="flex min-w-0 items-center gap-3">
        <span class="brand-mark flex size-9 shrink-0 items-center justify-center rounded-md font-extrabold">HS</span>
        <div class="min-w-0">
          <h1 class="truncate text-sm font-semibold sm:text-base">{{ t('title') }}</h1>
          <p class="log-mono text-xs text-[var(--hslog-text-faint)]">{{ t('subtitle') }}</p>
        </div>
      </div>

      <div class="ml-auto flex flex-wrap items-center gap-2">
        <div class="hidden max-w-64 min-w-0 truncate rounded-full border px-3 py-1.5 text-xs text-[var(--hslog-text-muted)] sm:block">
          {{ activeFile?.name ?? t('noFiles') }}
        </div>
        <select
          v-if="files.length"
          v-model="activeFileId"
          class="reader-select max-w-48"
          :aria-label="t('openFiles')"
          @change="selectFile(activeFileId)"
        >
          <option
            v-for="file in files"
            :key="file.id"
            :value="file.id"
          >
            {{ file.name }}{{ file.status === 'loading' ? ` · ${t('loading')}` : '' }}
          </option>
        </select>
        <select
          class="reader-select"
          :value="locale"
          :aria-label="t('language')"
          @change="changeLocale"
        >
          <option value="en">English</option>
          <option value="zhs">简体中文</option>
        </select>
        <UButton
          icon="lucide:folder-open"
          color="primary"
          variant="solid"
          @click="openFilePicker"
        >
          {{ t('openFiles') }}
        </UButton>
      </div>
    </header>

    <main class="flex min-h-0 flex-1 flex-col">
      <input
        ref="fileInput"
        class="hidden"
        type="file"
        accept=".log,.txt"
        multiple
        @change="onFileInputChange"
      >

      <div
        v-if="isDragging"
        class="drop-overlay fixed inset-3 z-50 flex items-center justify-center rounded-xl border-2 border-dashed text-lg font-semibold"
      >
        {{ t('dropFiles') }}
      </div>

      <section
        v-if="!files.length"
        class="flex flex-1 items-center justify-center px-4 py-10"
      >
        <div class="empty-panel w-full max-w-2xl rounded-xl border px-6 py-12 text-center sm:px-12">
          <div class="empty-icon mx-auto mb-5 flex size-14 items-center justify-center rounded-xl">
            <UIcon name="lucide:file-code-2" class="size-7" />
          </div>
          <h2 class="text-lg font-semibold">{{ t('emptyTitle') }}</h2>
          <p class="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--hslog-text-muted)]">
            {{ t('emptyDescription') }}
          </p>
          <p class="mt-3 text-xs text-[var(--hslog-text-faint)]">
            {{ t('localNotice') }}
          </p>
          <button
            type="button"
            class="drop-zone mt-7 inline-flex min-h-24 w-full items-center justify-center rounded-lg border border-dashed px-5 text-sm transition"
            @click="openFilePicker"
          >
            {{ t('dropFiles') }}
          </button>
        </div>
      </section>

      <section v-else class="flex min-h-0 flex-1 flex-col px-3 py-3 sm:px-5">
        <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs text-[var(--hslog-text-faint)]">
              {{ t('gameCount', { count: actualGameCount }) }}
              <span v-if="activeFile" class="px-1">·</span>
              <span v-if="activeFile?.buildNumber">{{ t('build', { number: activeFile.buildNumber }) }}</span>
              <span v-else>{{ t('unknownBuild') }}</span>
            </p>
            <h2 class="mt-1 truncate text-sm font-semibold sm:text-base">
              {{ activeFile?.name }}
            </h2>
          </div>
          <p v-if="hasUnsupportedFiles" class="text-xs text-red-300">
            {{ t('unsupportedFiles') }}
          </p>
          <p v-else-if="activeFile?.status === 'error'" class="text-xs text-red-300">
            {{ t('readFailed') }}
          </p>
        </div>

        <div class="game-tabs flex shrink-0 gap-1 overflow-x-auto border-b pb-2">
          <button
            v-for="(game, position) in activeFile?.games ?? []"
            :key="game.index"
            type="button"
            class="game-tab shrink-0 rounded-md px-3 py-2 text-xs transition"
            :class="{ selected: selectedGameIndex === game.index }"
            @click="selectGame(game)"
          >
            {{ game.preamble ? t('partialLog') : t('game', { number: gameNumber(position) }) }}
          </button>
        </div>

        <div class="stream-tabs flex shrink-0 gap-2 py-3">
          <button
            type="button"
            class="stream-tab flex items-center gap-2 rounded-md border px-3 py-2 text-xs transition"
            :class="{ selected: selectedStream === 'GameState' }"
            @click="selectStream('GameState')"
          >
            <span>{{ t('gameState') }}</span>
            <span class="count-pill">{{ activeGame?.lineCounts.GameState ?? 0 }}</span>
          </button>
          <button
            type="button"
            class="stream-tab flex items-center gap-2 rounded-md border px-3 py-2 text-xs transition"
            :class="{ selected: selectedStream === 'PowerTaskList' }"
            @click="selectStream('PowerTaskList')"
          >
            <span>{{ t('powerTaskList') }}</span>
            <span class="count-pill">{{ activeGame?.lineCounts.PowerTaskList ?? 0 }}</span>
          </button>
        </div>

        <section class="log-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border">
          <div class="log-panel-header flex items-center justify-between border-b px-3 py-2">
            <span class="log-mono text-xs text-[var(--hslog-blue)]">{{ selectedStream }}</span>
            <span class="text-xs text-[var(--hslog-text-faint)]">
              {{ t('lines', { count: page?.total ?? 0 }) }}
            </span>
          </div>

          <div v-if="activeFile?.status === 'loading'" class="flex flex-1 items-center justify-center text-sm text-[var(--hslog-text-muted)]">
            {{ t('loadingFile', { name: activeFile.name }) }}
          </div>
          <div v-else-if="isLoadingPage" class="flex flex-1 items-center justify-center text-sm text-[var(--hslog-text-muted)]">
            {{ t('loadingPage') }}
          </div>
          <div v-else-if="activeFile?.status === 'error'" class="flex flex-1 items-center justify-center text-sm text-red-300">
            {{ t('readFailed') }}
          </div>
          <div v-else-if="!page?.rows.length" class="flex flex-1 items-center justify-center text-sm text-[var(--hslog-text-faint)]">
            {{ t('emptyStream') }}
          </div>
          <div v-else class="min-h-0 flex-1 overflow-auto">
            <div
              v-for="row in page.rows"
              :key="row.lineIndex"
              class="log-row grid min-w-max grid-cols-[4rem_7rem_1fr] gap-3 px-3 py-1.5"
            >
              <span class="log-mono text-right text-[11px] text-[var(--hslog-text-faint)]">{{ row.lineIndex + 1 }}</span>
              <time class="log-mono text-[11px] text-[var(--hslog-text-muted)]">{{ row.timestamp }}</time>
              <code class="log-mono whitespace-pre text-xs">{{ row.rawLine }}</code>
            </div>
          </div>

          <div class="flex shrink-0 items-center justify-between border-t px-3 py-2">
            <span class="hidden text-xs text-[var(--hslog-text-faint)] sm:inline">{{ t('localNotice') }}</span>
            <div class="ml-auto flex items-center gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                :disabled="currentPage <= 0 || isLoadingPage"
                @click="movePage(-1)"
              >
                {{ t('previous') }}
              </UButton>
              <span class="min-w-24 text-center text-xs text-[var(--hslog-text-muted)]">
                {{ t('page', { current: currentPage + 1, total: pageCount }) }}
              </span>
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                :disabled="currentPage + 1 >= pageCount || isLoadingPage"
                @click="movePage(1)"
              >
                {{ t('next') }}
              </UButton>
            </div>
          </div>
        </section>
      </section>
    </main>

  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useLogReader } from '~/log-reader/use-log-reader';

const { t, locale, setLocale } = useI18n();

useHead(() => ({
  title: t('title'),
}));

const {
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
} = useLogReader();

const fileInput = ref<HTMLInputElement | null>(null);
const isDragging = ref(false);
const dragDepth = ref(0);

const actualGameCount = computed(() => activeFile.value?.games.filter(game => !game.preamble).length ?? 0);

/** Returns the displayed number for a non-preamble game segment. */
function gameNumber(position: number): number {
  return (activeFile.value?.games.slice(0, position + 1) ?? []).filter(game => !game.preamble).length;
}

/** Opens the multi-file picker. */
function openFilePicker(): void {
  fileInput.value?.click();
}

/** Adds the supported files selected in the file picker. */
function onFileInputChange(event: Event): void {
  const input = event.target as HTMLInputElement;

  if (input.files?.length) {
    void addFiles(input.files);
  }

  input.value = '';
}

/** Updates the visible locale after a language choice. */
function changeLocale(event: Event): void {
  const select = event.target as HTMLSelectElement;

  if (select.value === 'en' || select.value === 'zhs') {
    void setLocale(select.value);
  }
}

/** Tracks nested drag events so the drop target stays visible while hovered. */
function onDragEnter(): void {
  dragDepth.value++;
  isDragging.value = true;
}

/** Hides the drop target after the pointer leaves the page. */
function onDragLeave(): void {
  dragDepth.value = Math.max(0, dragDepth.value - 1);
  isDragging.value = dragDepth.value > 0;
}

/** Imports every supported local file dropped onto the reader. */
function onDrop(event: DragEvent): void {
  dragDepth.value = 0;
  isDragging.value = false;

  if (event.dataTransfer?.files.length) {
    void addFiles(event.dataTransfer.files);
  }
}

definePageMeta({
  layout: false,
});
</script>
