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
        <div class="hidden max-w-64 truncate rounded-full border px-3 py-1.5 text-xs text-[var(--hslog-text-muted)] sm:block">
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

    <main v-if="!files.length" class="flex flex-1 items-center justify-center px-4 py-10">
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
    </main>

    <main v-else class="reader-workspace flex min-h-0 flex-1 flex-col gap-3 px-3 py-3 sm:px-5">
      <section class="reader-controls rounded-xl border p-3 sm:p-4">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs text-[var(--hslog-text-faint)]">
              {{ t('gameCount', { count: actualGameCount }) }}
              <span class="px-1">·</span>
              <span v-if="activeFile?.buildNumber">{{ t('build', { number: activeFile.buildNumber }) }}</span>
              <span v-else>{{ t('unknownBuild') }}</span>
              <span v-if="activeGame" class="px-1">·</span>
              <span v-if="activeGame">{{ t('lines', { count: activeGame.lineCounts.GameState + activeGame.lineCounts.PowerTaskList }) }}</span>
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

        <div class="game-tabs mt-3 flex gap-1 overflow-x-auto border-b pb-2">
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

        <div class="reader-filter-grid mt-3">
          <label class="reader-field">
            <span>{{ t('search') }}</span>
            <input v-model="searchText" type="search" :placeholder="t('searchPlaceholder')">
          </label>
          <div class="entity-search-wrap">
            <label class="reader-field">
              <span>{{ t('focusEntity') }}</span>
              <input v-model="entityQuery" type="search" :placeholder="t('entityPlaceholder')">
            </label>
            <div v-if="entitySearch.total" class="entity-search-results">
              <button
                v-for="entity in entitySearch.entities"
                :key="entity.uid"
                type="button"
                class="entity-search-option"
                @click="chooseEntity(entity.uid)"
              >
                <span>{{ entity.name || entity.cardId || t('unknownEntity', { id: entity.id }) }}</span>
                <span class="log-mono text-xs text-[var(--hslog-text-faint)]">#{{ entity.id }}</span>
              </button>
            </div>
              <p v-else-if="entityQuery.trim().length >= 2 && !entitySearch.total && selectedEntityUid === null" class="entity-search-empty">
              {{ t('noEntitiesMatch') }}
            </p>
          </div>
          <label class="reader-field">
            <span>{{ t('tagFilter') }}</span>
            <input v-model="tagQuery" type="search" :placeholder="t('tagFilterPlaceholder')">
          </label>
          <label class="reader-field">
            <span>{{ t('noiseFilter') }}</span>
            <select v-model="noiseMode">
              <option value="all">{{ t('allTags') }}</option>
              <option value="noscript">{{ t('hideScriptData') }}</option>
              <option value="core">{{ t('coreTagsOnly') }}</option>
            </select>
          </label>
        </div>

        <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          <label class="reader-check">
            <input v-model="onlyUnmatched" type="checkbox">
            <span>{{ t('onlyUnmatched') }}</span>
          </label>
          <label class="reader-check">
            <input v-model="showMatches" type="checkbox">
            <span>{{ t('showMatches') }}</span>
          </label>
          <div class="ml-auto flex items-center gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              icon="lucide:download"
              :loading="isExporting"
              :disabled="activeFile?.status !== 'ready'"
              @click="downloadCsv"
            >
              {{ isExporting ? t('exporting') : t('exportCsv') }}
            </UButton>
          </div>
        </div>

        <div class="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hslog-line)] pt-3">
          <div class="stream-tabs flex gap-2">
            <button
              v-for="stream in streams"
              :key="stream"
              type="button"
              class="stream-tab flex items-center gap-2 rounded-md border px-3 py-2 text-xs transition"
              :class="{ selected: selectedStream === stream }"
              @click="chooseStream(stream)"
            >
              <span>{{ stream === 'GameState' ? t('gameState') : t('powerTaskList') }}</span>
              <span class="count-pill">{{ activeGame?.lineCounts[stream] ?? 0 }}</span>
            </button>
          </div>
          <p v-if="analysis" class="text-xs text-[var(--hslog-text-faint)]">
            {{ t('comparisonSummary', { matched: analysis.comparison.matched, gsOnly: analysis.comparison.gsOnly, ptOnly: analysis.comparison.ptOnly }) }}
          </p>
        </div>
      </section>

      <section class="reader-analysis-grid min-h-0 flex-1" :class="{ 'has-entity-panel': entityHistory }">
        <aside class="reader-pane timeline-pane flex min-h-0 flex-col overflow-hidden rounded-xl border">
          <div class="reader-pane-header flex items-center justify-between gap-3 border-b px-3 py-3">
            <div class="flex min-w-0 items-center gap-2">
              <h3 class="text-sm font-semibold">{{ t('timeline') }}</h3>
              <span class="count-pill">{{ visibleTimelineCount }}/{{ viewMode === 'group' ? analysis?.totalGroups ?? 0 : analysis?.totalEvents ?? 0 }}</span>
            </div>
            <div class="reader-segment flex shrink-0 items-center rounded-md p-0.5">
              <button type="button" :class="{ selected: viewMode === 'group' }" @click="viewMode = 'group'">
                {{ t('operations') }}
              </button>
              <button type="button" :class="{ selected: viewMode === 'event' }" @click="viewMode = 'event'">
                {{ t('events') }}
              </button>
            </div>
          </div>

          <div v-if="activeFile?.status === 'loading'" class="reader-empty flex flex-1 items-center justify-center px-5 text-center text-sm">
            {{ t('loadingFile', { name: activeFile?.name ?? '' }) }}
          </div>
          <div v-else-if="isLoadingAnalysis && !analysis" class="reader-empty flex flex-1 items-center justify-center px-5 text-center text-sm">
            {{ t('loadingPage') }}
          </div>
          <div v-else-if="viewMode === 'group' && analysis?.groups.length" class="min-h-0 flex-1 overflow-auto p-2">
            <section v-for="section in operationSections" :key="section.key" class="timeline-turn-section">
              <h4 class="timeline-turn-heading">{{ timelineTurnLabel(section.turn) }}</h4>
              <button
                v-for="group in section.items"
                :key="group.index"
                type="button"
                class="timeline-item w-full rounded-lg border px-3 py-3 text-left transition"
                :class="{ selected: group.eventIndices.includes(selectedEventIndex ?? -1) }"
                @click="selectTimelineGroup(group)"
              >
                <span class="timeline-marker log-mono">{{ String(group.index + 1).padStart(2, '0') }}</span>
                <span class="timeline-content">
                  <span v-if="group.step" class="block truncate text-xs text-[var(--hslog-text-faint)]">{{ group.step }}</span>
                  <span class="mt-1 block truncate text-sm font-medium">
                    {{ groupTitle(group) }}
                  </span>
                  <span class="mt-1 flex items-center gap-2 text-xs text-[var(--hslog-text-faint)]">
                    <span>{{ t('eventCount', { count: group.eventIndices.length }) }}</span>
                    <span>·</span>
                    <span>{{ t('changeCount', { count: group.changeCount }) }}</span>
                    <span class="ml-auto log-mono">{{ eventTime(group.startEvent) }}</span>
                  </span>
                </span>
              </button>
            </section>
          </div>
          <div v-else-if="viewMode === 'event' && analysis?.events.length" class="min-h-0 flex-1 overflow-auto p-2">
            <section v-for="section in eventSections" :key="section.key" class="timeline-turn-section">
              <h4 class="timeline-turn-heading">{{ timelineTurnLabel(section.turn) }}</h4>
              <button
                v-for="event in section.items"
                :key="event.index"
                type="button"
                class="timeline-item w-full rounded-lg border px-3 py-3 text-left transition"
                :class="{ selected: selectedEventIndex === event.index }"
                @click="selectEvent(event.index)"
              >
                <span class="timeline-marker log-mono">{{ String(event.index + 1).padStart(2, '0') }}</span>
                <span class="timeline-content">
                  <span v-if="event.step" class="block truncate text-xs text-[var(--hslog-text-faint)]">{{ event.step }}</span>
                  <span class="mt-1 block truncate text-sm font-medium">
                    {{ eventTitle(event) }}
                  </span>
                  <span class="mt-1 flex items-center gap-2 text-xs text-[var(--hslog-text-faint)]">
                    <span>{{ t('changeCount', { count: event.changeIndices.length }) }}</span>
                    <span class="ml-auto log-mono">{{ event.timestamp.slice(0, 12) }}</span>
                  </span>
                </span>
              </button>
            </section>
          </div>
          <div v-else class="reader-empty flex flex-1 items-center justify-center px-5 text-center text-sm">
            {{ isLoadingAnalysis ? t('loadingPage') : t('noTimelineMatches') }}
          </div>
        </aside>

        <section class="reader-pane detail-pane flex min-h-0 flex-col overflow-hidden rounded-xl border">
          <template v-if="eventDetail">
            <div class="reader-pane-header border-b px-4 py-3">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 class="text-sm font-semibold">{{ eventTitle(eventDetail.event) }}</h3>
                <span class="detail-badge">{{ t('eventNumber', { number: eventDetail.event.index + 1 }) }}</span>
                <span class="detail-badge log-mono">{{ eventDetail.event.timestamp.slice(0, 12) }}</span>
                <span class="detail-badge">{{ eventDetail.event.turn ? t('turn', { number: eventDetail.event.turn }) : t('opening') }}</span>
                <span v-if="eventDetail.event.count" class="detail-badge">Count={{ eventDetail.event.count }}</span>
                <span v-if="eventDetail.event.taskListId != null" class="detail-badge">
                  {{ t('taskList', { id: eventDetail.event.taskListId }) }}
                  <span v-if="eventDetail.event.taskCount != null"> · {{ t('taskCount', { count: eventDetail.event.taskCount }) }}</span>
                </span>
                <span v-if="eventDetail.event.step" class="detail-badge">{{ eventDetail.event.step }}</span>
                <span class="detail-badge">{{ t('changeCount', { count: eventDetail.totalChanges }) }}</span>
              </div>
              <div v-if="selectedGroupEvents.length > 1" class="mt-3 flex items-center justify-between gap-2">
                <span class="text-xs text-[var(--hslog-text-faint)]">
                  {{ t('eventsInOperation', { count: selectedGroupEvents.length }) }}
                </span>
                <div class="event-strip flex gap-1">
                  <button
                    v-for="event in selectedGroupEvents"
                    :key="event.index"
                    type="button"
                    :class="{ selected: event.index === selectedEventIndex }"
                    :title="`${event.timestamp.slice(0, 12)} · ${t('changeCount', { count: event.changeIndices.length })}`"
                    @click="selectEvent(event.index)"
                  >
                    {{ event.index + 1 }}
                  </button>
                </div>
              </div>
            </div>

            <div class="reader-detail-tabs flex shrink-0 gap-1 border-b px-3 pt-2">
              <button type="button" :class="{ selected: detailTab === 'structure' }" @click="detailTab = 'structure'">
                {{ t('eventStructure') }}
              </button>
              <button type="button" :class="{ selected: detailTab === 'changes' }" @click="detailTab = 'changes'">
                {{ t('changesTab') }}
              </button>
              <button type="button" :class="{ selected: detailTab === 'snapshot' }" @click="detailTab = 'snapshot'">
                {{ t('snapshotTab') }}
              </button>
              <button type="button" :class="{ selected: detailTab === 'comparison' }" @click="detailTab = 'comparison'">
                {{ t('comparisonTab') }}
              </button>
              <button type="button" :class="{ selected: detailTab === 'raw' }" @click="detailTab = 'raw'">
                {{ t('rawEventTab') }}
              </button>
              <button type="button" :class="{ selected: detailTab === 'all' }" @click="detailTab = 'all'">
                {{ t('allLinesTab') }}
              </button>
            </div>

            <div v-if="detailTab === 'structure'" class="min-h-0 flex-1 overflow-auto p-3">
              <div v-if="eventTreeRows.length" class="event-tree">
                <div
                  v-for="node in eventTreeRows"
                  :key="`${node.lineIndex}-${node.kind}`"
                  class="event-tree-row"
                  :style="{ paddingLeft: `${node.depth * 18 + 8}px` }"
                >
                  <span class="tree-branch" />
                  <span class="tree-kind">{{ nodeLabel(node) }}</span>
                  <button
                    v-if="node.entityUid != null"
                    class="entity-link"
                    type="button"
                    @click="selectEntity(node.entityUid)"
                  >
                    {{ entityLabelByUid(node.entityUid) }}
                  </button>
                  <span v-if="node.cardId" class="log-mono text-xs text-[var(--hslog-text-faint)]">{{ node.cardId }}</span>
                  <span v-for="tag in visibleNodeTags(node)" :key="`${tag.tag}-${tag.value}`" class="tree-tag">
                    <span class="log-mono">{{ tag.tag }}</span><span>=</span><span>{{ tag.value }}</span>
                  </span>
                  <span class="ml-auto log-mono text-[10px] text-[var(--hslog-text-faint)]">{{ node.lineIndex + 1 }}</span>
                </div>
              </div>
              <p v-else class="reader-empty flex h-full min-h-40 items-center justify-center text-sm">
                {{ t('noChanges') }}
              </p>
            </div>

            <div v-else-if="detailTab === 'changes'" class="min-h-0 flex-1 overflow-auto">
              <table v-if="eventDetail.changes.length" class="change-table w-full border-collapse text-left">
                <thead>
                  <tr>
                    <th>{{ t('line') }}</th>
                    <th>{{ t('entity') }}</th>
                    <th>{{ t('tag') }}</th>
                    <th>{{ t('oldValue') }}</th>
                    <th>{{ t('newValue') }}</th>
                    <th v-if="showMatches">{{ t('matchStatus') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="change in eventDetail.changes" :key="change.index">
                    <td class="log-mono text-[var(--hslog-text-faint)]">{{ change.lineIndex + 1 }}</td>
                    <td>
                      <button class="entity-link truncate" type="button" @click="selectEntity(change.entityUid)">
                        {{ entityLabel(change.entity) }}
                      </button>
                    </td>
                    <td class="log-mono tag-cell">{{ change.tag }}</td>
                    <td class="old-value">{{ change.known ? change.oldValue : '—' }}</td>
                    <td class="new-value">{{ change.value }}</td>
                    <td v-if="showMatches">
                      <span class="match-dot" :class="change.matched ? 'is-matched' : 'is-local'">
                        {{ change.matched ? t('matchedBoth') : t('onlyThisStream') }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-else class="reader-empty flex h-full min-h-40 items-center justify-center px-5 text-center text-sm">
                {{ t('noChanges') }}
              </div>
            </div>

            <div v-else-if="detailTab === 'snapshot'" class="min-h-0 flex-1 overflow-auto p-3">
              <div class="snapshot-players">
                <section v-for="player in eventDetail.snapshot.players" :key="player.playerId" class="snapshot-player">
                  <header class="snapshot-player-header">
                    <span>{{ player.name ?? t('player', { number: player.playerId }) }}</span>
                    <span v-if="player.name != null">{{ t('player', { number: player.playerId }) }}</span>
                  </header>

                  <section class="snapshot-area">
                    <h4 class="snapshot-area-title">{{ t('snapshotHero') }}</h4>
                    <div v-if="player.hero" class="snapshot-card-row">
                      <span class="snapshot-card-name">{{ snapshotCardLabel(player.hero) }}</span>
                      <span class="snapshot-card-stats">
                        <span v-if="player.hero.health != null">{{ t('snapshotHealth') }} {{ player.hero.health }}</span>
                        <span v-if="player.hero.armor != null">{{ t('snapshotArmor') }} {{ player.hero.armor }}</span>
                      </span>
                    </div>
                    <p v-else class="snapshot-empty">{{ t('snapshotEmpty') }}</p>
                  </section>

                  <section class="snapshot-area">
                    <h4 class="snapshot-area-title">{{ t('snapshotMinions') }} <span>{{ player.minions.length }}</span></h4>
                    <div v-if="player.minions.length" class="snapshot-card-list">
                      <div v-for="minion in player.minions" :key="minion.entityId" class="snapshot-card-chip">
                        <span class="snapshot-card-name">{{ snapshotCardLabel(minion) }}</span>
                        <span class="snapshot-card-stats">
                          <span v-if="minion.attack != null">{{ t('snapshotAttack') }} {{ minion.attack }}</span>
                          <span v-if="minion.health != null">{{ t('snapshotHealth') }} {{ minion.health }}</span>
                        </span>
                      </div>
                    </div>
                    <p v-else class="snapshot-empty">{{ t('snapshotEmpty') }}</p>
                  </section>

                  <section class="snapshot-area">
                    <h4 class="snapshot-area-title">{{ t('snapshotWeapon') }}</h4>
                    <div v-if="player.weapon" class="snapshot-card-row">
                      <span class="snapshot-card-name">{{ snapshotCardLabel(player.weapon) }}</span>
                      <span class="snapshot-card-stats">
                        <span v-if="player.weapon.attack != null">{{ t('snapshotAttack') }} {{ player.weapon.attack }}</span>
                        <span v-if="player.weapon.durability != null">{{ t('snapshotDurability') }} {{ player.weapon.durability }}</span>
                      </span>
                    </div>
                    <p v-else class="snapshot-empty">{{ t('snapshotEmpty') }}</p>
                  </section>

                  <section
v-for="zone in [
                    { key: 'hand', label: t('snapshotHand'), value: player.hand },
                    { key: 'secrets', label: t('snapshotSecrets'), value: player.secrets },
                    { key: 'deck', label: t('snapshotDeck'), value: player.deck },
                    { key: 'graveyard', label: t('snapshotGraveyard'), value: player.graveyard },
                  ]" :key="zone.key" class="snapshot-area">
                    <h4 class="snapshot-area-title">
                      <span>{{ zone.label }}</span>
                      <span>{{ zone.value.total }}</span>
                    </h4>
                    <div v-if="zone.value.cards.length" class="snapshot-card-list">
                      <span v-for="card in zone.value.cards" :key="card.entityId" class="snapshot-card-chip">
                        {{ snapshotCardLabel(card) }}
                      </span>
                    </div>
                    <div v-if="zone.value.unknownCount" class="snapshot-hidden-count">
                      {{ t('snapshotHiddenCount', { count: zone.value.unknownCount }) }}
                    </div>
                    <p v-if="!zone.value.total" class="snapshot-empty">{{ t('snapshotEmpty') }}</p>
                  </section>
                </section>
              </div>
            </div>

            <div v-else-if="detailTab === 'comparison'" class="min-h-0 flex-1 overflow-auto p-4">
              <div v-if="analysis" class="comparison-card rounded-lg border p-4">
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <p class="text-sm font-semibold">{{ t('comparisonTab') }}</p>
                    <p class="mt-1 text-xs text-[var(--hslog-text-faint)]">{{ t('comparisonSummary', { matched: analysis.comparison.matched, gsOnly: analysis.comparison.gsOnly, ptOnly: analysis.comparison.ptOnly }) }}</p>
                  </div>
                  <span class="match-summary">{{ Math.round(analysis.comparison.matched / Math.max(analysis.comparison.gsTotal, 1) * 100) }}%</span>
                </div>
              </div>
              <h4 class="mt-5 text-xs font-semibold uppercase tracking-wide text-[var(--hslog-text-faint)]">
                {{ t('onlyThisStream') }}
              </h4>
              <table v-if="unmatchedChanges.length" class="change-table mt-2 w-full border-collapse text-left">
                <thead>
                  <tr>
                    <th>{{ t('line') }}</th>
                    <th>{{ t('entity') }}</th>
                    <th>{{ t('tag') }}</th>
                    <th>{{ t('oldValue') }}</th>
                    <th>{{ t('newValue') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="change in unmatchedChanges" :key="change.index">
                    <td class="log-mono text-[var(--hslog-text-faint)]">{{ change.lineIndex + 1 }}</td>
                    <td><button class="entity-link" type="button" @click="selectEntity(change.entityUid)">{{ entityLabel(change.entity) }}</button></td>
                    <td class="log-mono tag-cell">{{ change.tag }}</td>
                    <td class="old-value">{{ change.known ? change.oldValue : '—' }}</td>
                    <td class="new-value">{{ change.value }}</td>
                  </tr>
                </tbody>
              </table>
              <p v-else class="mt-3 text-sm text-[var(--hslog-text-faint)]">{{ t('noChanges') }}</p>
            </div>

            <div v-else-if="detailTab === 'raw'" class="min-h-0 flex-1 overflow-auto">
              <div v-if="eventDetail.rawRows.length" class="raw-lines">
                <div v-for="row in eventDetail.rawRows" :key="row.lineIndex" class="raw-line">
                  <span class="raw-line-number log-mono">{{ row.lineIndex + 1 }}</span>
                  <code>{{ row.rawLine }}</code>
                </div>
              </div>
              <p v-else class="reader-empty flex h-full min-h-40 items-center justify-center text-sm">
                {{ t('noRawLines') }}
              </p>
              <p v-if="eventDetail.clipped" class="border-t border-[var(--hslog-line)] px-4 py-2 text-xs text-[var(--hslog-text-faint)]">
                {{ t('clippedLines', { count: eventDetail.rawRows.length }) }}
              </p>
            </div>

            <div v-else class="min-h-0 flex flex-1 flex-col overflow-hidden">
              <div class="log-panel-header flex items-center justify-between border-b px-3 py-2">
                <span class="log-mono text-xs text-[var(--hslog-blue)]">{{ selectedStream === 'GameState' ? t('gameState') : t('powerTaskList') }}</span>
                <span class="text-xs text-[var(--hslog-text-faint)]">{{ t('lines', { count: page?.total ?? 0 }) }}</span>
              </div>
              <div v-if="isLoadingPage" class="reader-empty flex flex-1 items-center justify-center text-sm">
                {{ t('loadingPage') }}
              </div>
              <div v-else-if="!page?.rows.length" class="reader-empty flex flex-1 items-center justify-center text-sm">
                {{ t('emptyStream') }}
              </div>
              <div v-else class="min-h-0 flex-1 overflow-auto">
                <div v-for="row in page.rows" :key="row.lineIndex" class="log-row grid min-w-max grid-cols-[4rem_7rem_1fr] gap-3 px-3 py-1.5">
                  <span class="log-mono text-right text-[11px] text-[var(--hslog-text-faint)]">{{ row.lineIndex + 1 }}</span>
                  <time class="log-mono text-[11px] text-[var(--hslog-text-muted)]">{{ row.timestamp }}</time>
                  <code class="log-mono whitespace-pre text-xs">{{ row.rawLine }}</code>
                </div>
              </div>
              <div class="flex shrink-0 items-center justify-between border-t border-[var(--hslog-line)] px-3 py-2">
                <span class="text-xs text-[var(--hslog-text-faint)]">{{ t('localNotice') }}</span>
                <div class="ml-auto flex items-center gap-2">
                  <UButton color="neutral" variant="ghost" size="xs" :disabled="currentPage <= 0 || isLoadingPage" @click="movePage(-1)">
                    {{ t('previous') }}
                  </UButton>
                  <span class="min-w-24 text-center text-xs text-[var(--hslog-text-muted)]">
                    {{ t('page', { current: currentPage + 1, total: pageCount }) }}
                  </span>
                  <UButton color="neutral" variant="ghost" size="xs" :disabled="currentPage + 1 >= pageCount || isLoadingPage" @click="movePage(1)">
                    {{ t('next') }}
                  </UButton>
                </div>
              </div>
            </div>
          </template>
          <div v-else class="reader-empty flex flex-1 items-center justify-center px-5 text-center text-sm">
            {{ isLoadingAnalysis || isLoadingEvent ? t('loadingPage') : t('eventDetails') }}
          </div>
        </section>

        <aside v-if="entityHistory" class="reader-pane entity-pane flex min-h-0 flex-col overflow-hidden rounded-xl border">
          <div class="reader-pane-header flex items-start justify-between gap-2 border-b px-3 py-3">
            <div class="min-w-0">
              <p class="text-xs text-[var(--hslog-text-faint)]">{{ t('entityProfile') }}</p>
              <h3 class="mt-1 truncate text-sm font-semibold">{{ entityLabel(entityHistory.entity) }}</h3>
              <p class="mt-1 log-mono text-xs text-[var(--hslog-text-faint)]">{{ t('entityId', { id: entityHistory.entity.id }) }}</p>
            </div>
            <button class="icon-button" type="button" :aria-label="t('close')" @click="closeEntityPanel">
              <UIcon name="lucide:x" class="size-4" />
            </button>
          </div>
          <div class="entity-meta px-3 py-3 text-xs">
            <p v-if="entityHistory.entity.cardId"><span>{{ t('cardId') }}</span> <code>{{ entityHistory.entity.cardId }}</code></p>
            <p v-if="entityHistory.entity.player"><span>{{ t('player', { number: entityHistory.entity.player }) }}</span></p>
            <p v-if="entityHistory.entity.zone"><span>{{ t('zone', { value: entityHistory.entity.zone }) }}</span></p>
            <p v-if="entityHistory.entity.cardType"><span>{{ t('cardType', { value: entityHistory.entity.cardType }) }}</span></p>
            <p v-if="entityHistory.entity.controller != null"><span>{{ t('controller', { number: entityHistory.entity.controller }) }}</span></p>
          </div>
          <div class="entity-actions flex flex-wrap gap-2 px-3 pb-3">
            <UButton size="xs" color="primary" variant="soft" @click="focusEntity">
              {{ t('focusEntity') }}
            </UButton>
            <UButton size="xs" color="neutral" variant="ghost" @click="clearEntityFocus">
              {{ t('clearFocus') }}
            </UButton>
            <UButton size="xs" color="neutral" variant="ghost" @click="selectFirstEntityChange">
              {{ t('firstChange') }}
            </UButton>
          </div>
          <div class="flex min-h-0 flex-1 flex-col border-t border-[var(--hslog-line)]">
            <div class="reader-pane-header flex items-center justify-between px-3 py-2">
              <h4 class="text-xs font-semibold">{{ t('entityHistory') }}</h4>
              <span class="count-pill">{{ entityHistory.total }}</span>
            </div>
            <div v-if="isLoadingHistory" class="reader-empty flex flex-1 items-center justify-center text-sm">
              {{ t('loadingPage') }}
            </div>
            <div v-else-if="!entityHistory.changes.length" class="reader-empty flex flex-1 items-center justify-center px-4 text-center text-sm">
              {{ t('noEntityHistory') }}
            </div>
            <div v-else class="min-h-0 flex-1 overflow-auto">
              <button
                v-for="change in entityHistory.changes"
                :key="change.index"
                type="button"
                class="entity-history-row w-full text-left"
                :class="{ hit: selectedEventIndex === change.eventIndex }"
                @click="selectEvent(change.eventIndex)"
              >
                <span class="flex items-center justify-between gap-2">
                  <span class="text-xs font-medium">{{ t('eventNumber', { number: change.eventIndex + 1 }) }}</span>
                  <span class="log-mono text-[10px] text-[var(--hslog-text-faint)]">{{ eventTime(change.eventIndex) }}</span>
                </span>
                <span class="mt-1 block log-mono text-xs text-[var(--hslog-blue)]">{{ change.tag }}</span>
                <span class="mt-1 block truncate text-xs">
                  <span class="old-value">{{ change.known ? change.oldValue : '—' }}</span>
                  <span class="px-1 text-[var(--hslog-text-faint)]">→</span>
                  <span class="new-value">{{ change.value }}</span>
                </span>
              </button>
            </div>
            <div v-if="entityHistory.total > entityHistory.changes.length" class="border-t border-[var(--hslog-line)] p-2">
              <UButton class="w-full justify-center" size="xs" color="neutral" variant="ghost" @click="showAllHistory">
                {{ t('showAllChanges', { count: entityHistory.total }) }}
              </UButton>
            </div>
          </div>
        </aside>
      </section>

      <footer class="flex items-center justify-between gap-3 px-1 text-xs text-[var(--hslog-text-faint)]">
        <span>{{ t('localNotice') }}</span>
        <span>{{ analysis ? t('lines', { count: activeFile?.lineCount ?? 0 }) : '' }}</span>
      </footer>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { PowerNode } from '~/log-reader/analysis';
import { matchesTagQuery, passesNoiseFilter } from '~/log-reader/filters';
import type { LogStream } from '~/log-reader/parser';
import type { ReaderEntitySummary, ReaderEventSummary, ReaderOperationSummary } from '~/log-reader/protocol';
import { groupTimelineByTurn } from '~/log-reader/timeline';
import { useLogReader } from '~/log-reader/use-log-reader';

const { t, locale, setLocale } = useI18n();
const toast = useToast();

useHead(() => ({ title: t('title') }));

const {
  files,
  activeFile,
  activeFileId,
  activeGame,
  selectedGameIndex,
  selectedStream,
  selectedEntityUid,
  selectedEventIndex,
  currentPage,
  page,
  analysis,
  eventDetail,
  entityHistory,
  entitySearch,
  pageCount,
  isLoadingPage,
  isLoadingAnalysis,
  isLoadingEvent,
  isLoadingHistory,
  isExporting,
  hasUnsupportedFiles,
  addFiles,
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
} = useLogReader();

const streams: LogStream[] = ['GameState', 'PowerTaskList'];
const fileInput = ref<HTMLInputElement | null>(null);
const isDragging = ref(false);
const dragDepth = ref(0);
const searchText = ref('');
const entityQuery = ref('');
const tagQuery = ref('');
const noiseMode = ref<'all' | 'noscript' | 'core'>('all');
const onlyUnmatched = ref(false);
const showMatches = ref(true);
const viewMode = ref<'group' | 'event'>('group');
const detailTab = ref<'structure' | 'changes' | 'snapshot' | 'comparison' | 'raw' | 'all'>('structure');
let filterTimer: ReturnType<typeof setTimeout> | undefined;
let entitySearchTimer: ReturnType<typeof setTimeout> | undefined;

const actualGameCount = computed(() => activeFile.value?.games.filter(game => !game.preamble).length ?? 0);
const selectedGroup = computed(() => analysis.value?.groups.find(group => group.eventIndices.includes(selectedEventIndex.value ?? -1)) ?? null);
const selectedGroupEvents = computed(() => selectedGroup.value?.eventIndices
  .map(index => analysis.value?.events.find(event => event.index === index))
  .filter((event): event is ReaderEventSummary => Boolean(event)) ?? []);
const visibleTimelineCount = computed(() => viewMode.value === 'group' ? analysis.value?.groups.length ?? 0 : analysis.value?.events.length ?? 0);
const operationSections = computed(() => groupTimelineByTurn(analysis.value?.groups ?? []));
const eventSections = computed(() => groupTimelineByTurn(analysis.value?.events ?? []));
const unmatchedChanges = computed(() => eventDetail.value?.changes.filter(change => !change.matched) ?? []);
const eventTreeRows = computed(() => flattenVisibleNodes(eventDetail.value?.nodes ?? []));

/** Returns the displayed number for a non-preamble game segment. */
function gameNumber(position: number): number {
  return (activeFile.value?.games.slice(0, position + 1) ?? []).filter(game => !game.preamble).length;
}

/** Opens the multi-file picker. */
function openFilePicker(): void {
  fileInput.value?.click();
}

/** Adds every supported local file selected in the picker. */
function onFileInputChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  if (input.files?.length) {
    void addFiles(input.files);
    resetEntitySearch();
  }
  input.value = '';
}

/** Updates the interface language after a language choice. */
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
    resetEntitySearch();
  }
}

/** Clears the entity search results after a file or stream changes. */
function resetEntitySearch(): void {
  entityQuery.value = '';
}

/** Selects one stream and clears a search that may refer to another stream. */
function chooseStream(stream: LogStream): void {
  selectStream(stream);
  resetEntitySearch();
}

/** Applies the visible filter controls after a short typing pause. */
function applyFilters(): void {
  setFilters({
    query:         searchText.value,
    tagQuery:      tagQuery.value,
    noise:         noiseMode.value,
    onlyUnmatched: onlyUnmatched.value,
  });
}

/** Selects one group and opens its first visible event. */
function selectTimelineGroup(group: ReaderOperationSummary): void {
  const firstEvent = group.eventIndices.find(index => analysis.value?.events.some(event => event.index === index));
  if (firstEvent != null) {
    selectEvent(firstEvent);
  }
}

/** Returns the entity label for a card or game action. */
function entityLabel(entity: ReaderEntitySummary | null | undefined): string {
  if (!entity) {
    return '';
  }

  return entity.name || entity.cardId || t('unknownEntity', { id: entity.id });
}

/** Returns the latest name or card ID known by the selected event. */
function snapshotCardLabel(card: { entityId: number, name: string | null, cardId: string | null }): string {
  return card.name ?? card.cardId ?? t('unknownEntity', { id: card.entityId });
}

/** Returns an entity label from the active game's analysis. */
function entityLabelByUid(uid: number | null): string {
  if (uid == null) {
    return '';
  }

  const entity = analysis.value?.entities.find(candidate => candidate.uid === uid);
  return entity ? entityLabel(entity) : '';
}

/** Converts a log action into short, player-facing timeline text. */
function actionLabel(action: string): string {
  if (action === 'PLAY') {
    return t('actionPlay');
  }
  if (action === 'ATTACK') {
    return t('actionAttack');
  }
  if (action === 'DECK_ACTION') {
    return t('actionDeck');
  }
  return t('actionOther');
}

/** Returns the action and entity label shown in the timeline. */
function actionTitle(action: ReaderEventSummary['topAction'] | ReaderOperationSummary['primary']): string {
  if (!action) {
    return t('actionOther');
  }

  const entity = entityLabelByUid(action.entityUid);
  return [actionLabel(action.blockType), entity].filter(Boolean).join(' · ');
}

/** Returns a compact event title for the timeline. */
function eventTitle(event: ReaderEventSummary): string {
  return event.topAction ? actionTitle(event.topAction) : t('eventNumber', { number: event.index + 1 });
}

/** Returns a compact operation title for the timeline. */
function groupTitle(group: ReaderOperationSummary): string {
  return group.primary ? actionTitle(group.primary) : t('operationNumber', { number: group.index + 1 });
}

/** Returns the event time used by the entity history panel. */
function eventTime(eventIndex: number): string {
  return analysis.value?.events.find(event => event.index === eventIndex)?.timestamp.slice(0, 12) ?? '';
}

/** Returns the localized label used for a turn timeline separator. */
function timelineTurnLabel(turn: number): string {
  return turn ? t('turn', { number: turn }) : t('opening');
}

/** Flattens visible event nodes while preserving their indentation depth. */
function flattenVisibleNodes(nodes: PowerNode[]): PowerNode[] {
  const visible: PowerNode[] = [];
  const visibleChanges = new Set(eventDetail.value?.changes.map(change => change.index) ?? []);

  /** Flattens only nodes that remain visible after the current tag filters. */
  function visit(children: PowerNode[]): void {
    for (const node of children) {
      const changeVisible = node.changeIndices.some(index => visibleChanges.has(index));
      const isStructure = node.kind !== 'tag' || changeVisible;

      if (isStructure) {
        visible.push(node);
      }

      visit(node.children);
    }
  }

  visit(nodes);
  return visible;
}

/** Returns the text for an event tree node in the current language. */
function nodeLabel(node: PowerNode): string {
  switch (node.kind) {
  case 'game':
    return t('nodeGame');
  case 'entity':
    return node.label || t('entity');
  case 'block':
    return actionLabel(node.blockType);
  case 'tag':
    return `${node.tag} = ${node.value}`;
  case 'create':
    return t('nodeCreate');
  case 'update':
    return t('nodeUpdate');
  case 'show':
    return t('nodeShow');
  case 'hide':
    return t('nodeHide');
  case 'change':
    return t('nodeTransform');
  case 'meta':
    return node.label || t('nodeMetadata');
  case 'sub':
    return t('nodeSpell');
  }
}

/** Keeps nested tags aligned with the active tag and noise filters. */
function visibleNodeTags(node: PowerNode): PowerNode['tags'] {
  return node.tags.filter(tag => {
    if (!passesNoiseFilter(tag.tag, noiseMode.value) || !matchesTagQuery(tag.tag, tagQuery.value)) {
      return false;
    }

    return eventDetail.value?.changes.some(change => change.entityUid === node.entityUid
      && change.tag === tag.tag && change.value === tag.value) ?? false;
  });
}

/** Selects an entity from the local search results. */
function chooseEntity(uid: number): void {
  const entity = entitySearch.value.entities.find(candidate => candidate.uid === uid);
  if (entity) {
    entityQuery.value = `${entityLabel(entity)} #${entity.id}`;
    selectEntity(uid);
  }
}

/** Opens the selected entity's history and applies its timeline focus. */
function focusEntity(): void {
  if (entityHistory.value) {
    setFilters({ entityUid: entityHistory.value.entity.uid });
  }
}

/** Closes the entity history and removes its timeline focus. */
function closeEntityPanel(): void {
  clearEntityFocus();
  entityQuery.value = '';
}

/** Opens the first visible tag change for the selected entity. */
function selectFirstEntityChange(): void {
  const firstChange = entityHistory.value?.changes[0];
  if (firstChange) {
    selectEvent(firstChange.eventIndex);
  }
}

/** Loads the complete visible history after the first history page. */
function showAllHistory(): void {
  if (entityHistory.value) {
    void loadEntityHistory(entityHistory.value.total);
  }
}

/** Downloads the CSV returned by the local Worker. */
async function downloadCsv(): Promise<void> {
  const result = await exportCsv();
  if (!result) {
    toast.add({ title: t('exportFailed'), color: 'error' });
    return;
  }

  const url = URL.createObjectURL(new Blob([result.csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = result.filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
  toast.add({ title: t('exported', { count: result.rowCount }), color: 'success' });
}

watch([searchText, tagQuery, noiseMode, onlyUnmatched], () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(applyFilters, 160);
});

watch(entityQuery, () => {
  clearTimeout(entitySearchTimer);
  entitySearchTimer = setTimeout(() => {
    void searchEntities(entityQuery.value);
  }, 200);
});

onBeforeUnmount(() => {
  clearTimeout(filterTimer);
  clearTimeout(entitySearchTimer);
});

definePageMeta({ layout: false });
</script>
