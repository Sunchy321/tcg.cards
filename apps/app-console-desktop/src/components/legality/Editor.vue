<template>
  <div class="desktop-page min-h-full space-y-6 p-5">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-xl font-semibold text-highlighted">{{ title }}可用性</h1>
        <p class="mt-1 text-sm text-muted">选择要展示的赛制，按顺序设置卡牌状态，并试算结果。</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-if="game === 'magic'"
          label="印张规则"
          icon="i-lucide-layers-3"
          color="neutral"
          variant="soft"
          :disabled="loading"
          to="/magic/legality/prints"
        />
        <UButton
          v-if="game === 'magic'"
          label="赛制词配置"
          icon="i-lucide-tags"
          color="neutral"
          variant="soft"
          :disabled="loading"
          @click="openFormatKeywords"
        />
        <UButton
          v-if="game === 'magic'"
          label="对照例外"
          icon="i-lucide-scale"
          color="neutral"
          variant="soft"
          :disabled="loading"
          @click="comparisonExceptionsOpen = true"
        />
        <UButton
          v-if="game === 'hearthstone'"
          label="对照例外"
          icon="i-lucide-scale"
          color="neutral"
          variant="soft"
          :disabled="loading"
          @click="poolComparisonOpen = true"
        />
        <UButton
          v-if="game === 'hearthstone'"
          label="卡牌名单"
          icon="i-lucide-list-checks"
          color="neutral"
          variant="soft"
          :disabled="loading"
          @click="poolManagerOpen = true"
        />
        <UButton
          v-if="game === 'hearthstone'"
          label="派生关系"
          icon="i-lucide-git-fork"
          color="neutral"
          variant="soft"
          to="/hearthstone/derivation"
        />
        <UButton
          label="赛制配置"
          icon="i-lucide-list-filter"
          color="neutral"
          variant="soft"
          :disabled="loading"
          @click="openFormats"
        />
        <UButton
          v-if="bulkTaskType"
          :label="bulkButtonLabel"
          icon="i-lucide-calculator"
          color="primary"
          :loading="bulkStarting"
          :disabled="loading || bulkStarting"
          @click="onBulkButtonClick"
        />
        <UButton label="单卡试算" icon="i-lucide-flask-conical" color="neutral" variant="soft" :disabled="loading" @click="trialOpen = true" />
        <UButton label="保存" icon="i-lucide-save" :loading="saving" :disabled="loading || !dirty" @click="save" />
      </div>
    </header>

    <div v-if="bulkPanelVisible" class="space-y-4">
      <TaskController
        ref="bulkController"
        title="全量可用性计算"
        :operations="[]"
        @completed="onBulkCompleted"
        @status-change="onBulkStatusChange"
        @snapshot="onBulkSnapshot"
      >
        <p class="text-sm text-muted">按已保存的规则重新计算全部卡牌。</p>
      </TaskController>

      <UCard v-if="bulkReport" class="space-y-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">最近一次计算</h2>
            <span class="text-sm text-muted">耗时 {{ elapsedLabel(bulkReport.elapsedMs) }}</span>
          </div>
        </template>

        <div class="grid gap-3 text-sm sm:grid-cols-2">
          <div class="rounded-lg border border-default px-3 py-2">
            <div class="text-muted">已计算卡牌</div>
            <div class="mt-1 text-lg font-semibold">{{ bulkReport.cardsComputed.toLocaleString() }}</div>
          </div>
          <div v-if="game === 'magic'" class="rounded-lg border border-default px-3 py-2">
            <div class="text-muted">已检查印张</div>
            <div class="mt-1 text-lg font-semibold">{{ bulkReport.printsComputed.toLocaleString() }}</div>
          </div>
          <div class="rounded-lg border border-default px-3 py-2">
            <div class="text-muted">状态有变化的卡牌</div>
            <div class="mt-1 text-lg font-semibold">{{ bulkReport.cardsChanged.toLocaleString() }}</div>
          </div>
          <div v-if="game === 'magic'" class="rounded-lg border border-default px-3 py-2">
            <div class="text-muted">状态有变化的印张</div>
            <div class="mt-1 text-lg font-semibold">{{ bulkReport.printsChanged.toLocaleString() }}</div>
          </div>
        </div>

        <UAlert
          v-if="bulkReport.pennyList"
          color="neutral"
          variant="soft"
          title="Penny 名单"
          :description="`本次使用 ${bulkReport.pennyList.fileName}，有 ${bulkReport.pennyList.unmatchedCount.toLocaleString()} 个名称未匹配。`"
        />
        <UAlert
          v-if="bulkReport.unusedMechanics?.length"
          color="warning"
          variant="soft"
          title="有战棋机制已开启，但尚未配置可用性规则"
          :description="unusedMechanicsDescription(bulkReport.unusedMechanics)"
        />
        <DerivationWarnings
          v-if="bulkReport.missingDerivationRelations?.length"
          :relations="bulkReport.missingDerivationRelations"
          :format-name="derivationFormatName"
          :card-names="cardNames"
        />

        <div v-if="hasBulkReportItems" class="grid gap-3 border-t border-default pt-4 sm:grid-cols-2 xl:grid-cols-3">
          <UFormField label="赛制">
            <USelect v-model="reportFormatFilter" :items="reportFormatFilterOptions" value-key="value" aria-label="按赛制筛选报告" size="sm" class="w-full" />
          </UFormField>
          <UFormField v-if="game === 'magic' && hasComparisonDifferences" label="本站状态">
            <USelect v-model="reportComputedStatusFilter" :items="reportComputedStatusFilterOptions" value-key="value" aria-label="按本站状态筛选差异" size="sm" class="w-full" />
          </UFormField>
          <UFormField v-if="game === 'magic' && hasComparisonDifferences" label="Scryfall 状态">
            <USelect v-model="reportScryfallStatusFilter" :items="reportScryfallStatusFilterOptions" value-key="value" aria-label="按 Scryfall 状态筛选差异" size="sm" class="w-full" />
          </UFormField>
        </div>

        <section v-if="game === 'magic' && bulkReport.comparison" class="space-y-3 border-t border-default pt-4">
          <div>
            <h3 class="font-semibold">本地 Scryfall 对照</h3>
            <p class="mt-1 text-xs text-muted">只检查已选择赛制；没有来源状态的项目单独统计。</p>
          </div>
          <div class="grid gap-2 text-sm sm:grid-cols-2 xl:grid-cols-5">
            <div class="rounded-lg border border-default px-3 py-2">
              <div class="text-muted">有来源状态</div>
              <div class="mt-1 text-lg font-semibold">{{ bulkReport.comparison.covered.toLocaleString() }}</div>
            </div>
            <div class="rounded-lg border border-default px-3 py-2">
              <div class="text-muted">无对照</div>
              <div class="mt-1 text-lg font-semibold">{{ bulkReport.comparison.missing.toLocaleString() }}</div>
            </div>
            <div class="rounded-lg border border-default px-3 py-2">
              <div class="text-muted">状态相同</div>
              <div class="mt-1 text-lg font-semibold">{{ bulkReport.comparison.same.toLocaleString() }}</div>
            </div>
            <div class="rounded-lg border border-default px-3 py-2">
              <div class="text-muted">例外已说明</div>
              <div class="mt-1 text-lg font-semibold">{{ bulkReport.comparison.explained.length.toLocaleString() }}</div>
            </div>
            <div class="rounded-lg border border-default px-3 py-2">
              <div class="text-muted">待处理差异</div>
              <div class="mt-1 text-lg font-semibold">{{ bulkReport.comparison.unresolved.length.toLocaleString() }}</div>
            </div>
          </div>

          <UAlert
            v-if="bulkReport.comparison.unresolved.length > 0"
            color="error"
            variant="soft"
            title="本次计算仍有差异需要处理"
            :description="`${bulkReport.comparison.unresolved.length.toLocaleString()} 项状态不一致且没有匹配的例外。本站仍保存计算结果。`"
          />
          <UAlert
            v-else-if="bulkReport.comparison.covered + bulkReport.comparison.missing > 0"
            color="success"
            variant="soft"
            title="对照通过"
            description="已检查的项目没有待处理差异；无来源状态的项目已单独统计。"
          />
          <UAlert
            v-else
            color="neutral"
            variant="soft"
            title="没有可核对的项目"
            description="先选择参与计算的赛制，再运行全量计算。"
          />

          <div v-if="bulkReport.comparison.unresolved.length > 0" class="space-y-2">
            <p v-if="unresolvedRows.length === 0" class="rounded-lg border border-dashed border-default px-3 py-4 text-center text-sm text-muted">当前筛选条件下没有待处理差异。</p>
            <div v-else class="max-h-80 divide-y divide-default overflow-y-auto rounded-lg border border-default">
              <div
                v-for="difference in unresolvedPage.rows"
                :key="`${difference.cardId}:${difference.formatId}`"
                class="flex flex-wrap items-center gap-3 px-3 py-2 text-sm"
              >
                <div class="min-w-48 flex-1">
                  <div class="font-medium">{{ difference.cardName }}</div>
                  <div class="text-muted">{{ difference.formatName }} · 本站 {{ statusName(difference.computedStatus) }} · Scryfall {{ statusName(difference.scryfallStatus) }}</div>
                </div>
                <div class="flex gap-2">
                  <UButton label="单卡试算" icon="i-lucide-flask-conical" color="neutral" variant="soft" size="xs" @click="openTrialForCard(difference.cardId)" />
                  <UButton label="添加例外" icon="i-lucide-plus" color="neutral" variant="soft" size="xs" @click="addExceptionForDifference(difference)" />
                </div>
              </div>
            </div>
            <div v-if="unresolvedRows.length > 0" class="flex items-center justify-between text-sm">
              <span class="text-muted">共 {{ unresolvedRows.length.toLocaleString() }} 条<span v-if="unresolvedRows.length > reportPageSize"> · 第 {{ unresolvedPage.page }} / {{ unresolvedPage.pageCount }} 页</span></span>
              <div class="flex gap-2">
                <UButton v-if="unresolvedRows.length > reportPageSize" label="上一页" size="xs" color="neutral" variant="soft" :disabled="unresolvedPage.page <= 1" @click="unresolvedPageNumber--" />
                <UButton v-if="unresolvedRows.length > reportPageSize" label="下一页" size="xs" color="neutral" variant="soft" :disabled="unresolvedPage.page >= unresolvedPage.pageCount" @click="unresolvedPageNumber++" />
              </div>
            </div>
          </div>

          <div v-if="bulkReport.comparison.explained.length > 0" class="space-y-2">
            <h4 class="text-sm font-medium">已说明的差异</h4>
            <p v-if="explainedRows.length === 0" class="rounded-lg border border-dashed border-default px-3 py-4 text-center text-sm text-muted">当前筛选条件下没有已说明的差异。</p>
            <div v-else class="max-h-64 divide-y divide-default overflow-y-auto rounded-lg border border-default">
              <div
                v-for="difference in explainedPage.rows"
                :key="`${difference.cardId}:${difference.formatId}`"
                class="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <div class="min-w-48 flex-1">
                  <div class="font-medium">{{ difference.cardName }}</div>
                  <div class="text-muted">{{ difference.formatName }} · 本站 {{ statusName(difference.computedStatus) }} · Scryfall {{ statusName(difference.scryfallStatus) }}</div>
                </div>
                <UButton label="单卡试算" icon="i-lucide-flask-conical" color="neutral" variant="soft" size="xs" @click="openTrialForCard(difference.cardId)" />
              </div>
            </div>
            <div v-if="explainedRows.length > 0" class="flex items-center justify-between text-sm">
              <span class="text-muted">共 {{ explainedRows.length.toLocaleString() }} 条<span v-if="explainedRows.length > reportPageSize"> · 第 {{ explainedPage.page }} / {{ explainedPage.pageCount }} 页</span></span>
              <div class="flex gap-2">
                <UButton v-if="explainedRows.length > reportPageSize" label="上一页" size="xs" color="neutral" variant="soft" :disabled="explainedPage.page <= 1" @click="explainedPageNumber--" />
                <UButton v-if="explainedRows.length > reportPageSize" label="下一页" size="xs" color="neutral" variant="soft" :disabled="explainedPage.page >= explainedPage.pageCount" @click="explainedPageNumber++" />
              </div>
            </div>
          </div>
        </section>

        <section v-if="bulkReport.missingReleases?.length" class="space-y-2">
          <h4 class="text-sm font-medium">缺少发售资料（{{ bulkReport.missingReleases.length }} 张）</h4>
          <div class="max-h-64 divide-y divide-default overflow-y-auto rounded-lg border border-default">
            <div v-for="card in bulkReport.missingReleases" :key="card.cardId" class="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <span>{{ card.cardName }}</span>
              <UButton label="单卡试算" color="neutral" variant="soft" size="xs" @click="openTrialForCard(card.cardId)" />
            </div>
          </div>
        </section>

        <UAlert
          v-if="bulkReport.fallbackWarnings.length > 0"
          color="warning"
          variant="soft"
          title="部分卡牌采用了默认状态"
          :description="`本次计算中有 ${bulkReport.fallbackWarnings.length.toLocaleString()} 项没有命中已配置规则，结果标为不可用。`"
        />
        <p v-else class="text-sm text-muted">所有已计算赛制都命中了已配置规则。</p>

        <div v-if="bulkReport.fallbackWarnings.length > 0" class="space-y-2">
          <p v-if="fallbackRows.length === 0" class="rounded-lg border border-dashed border-default px-3 py-4 text-center text-sm text-muted">当前筛选条件下没有兜底警告。</p>
          <div v-else class="max-h-80 divide-y divide-default overflow-y-auto rounded-lg border border-default">
            <div
              v-for="warning in fallbackPage.rows"
              :key="`${warning.cardId}:${warning.formatId}`"
              class="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <div class="min-w-48 flex-1">
                <div class="font-medium">{{ warning.cardName }}</div>
                <div class="text-muted">{{ warning.formatName }}</div>
              </div>
              <UButton label="单卡试算" icon="i-lucide-flask-conical" color="neutral" variant="soft" size="xs" @click="openTrialForCard(warning.cardId)" />
            </div>
          </div>
          <div v-if="fallbackRows.length > 0" class="flex items-center justify-between text-sm">
            <span class="text-muted">共 {{ fallbackRows.length.toLocaleString() }} 条<span v-if="fallbackRows.length > reportPageSize"> · 第 {{ fallbackPage.page }} / {{ fallbackPage.pageCount }} 页</span></span>
            <div class="flex gap-2">
              <UButton v-if="fallbackRows.length > reportPageSize" label="上一页" size="xs" color="neutral" variant="soft" :disabled="fallbackPage.page <= 1" @click="fallbackPageNumber--" />
              <UButton v-if="fallbackRows.length > reportPageSize" label="下一页" size="xs" color="neutral" variant="soft" :disabled="fallbackPage.page >= fallbackPage.pageCount" @click="fallbackPageNumber++" />
            </div>
          </div>
        </div>

        <div class="flex justify-end border-t border-default pt-3">
          <UButton label="重新计算" icon="i-lucide-calculator" @click="startBulkCalculation" />
        </div>
      </UCard>
    </div>

    <HearthstonePoolComparison
      v-if="game === 'hearthstone'"
      v-model:open="poolComparisonOpen"
      :report="bulkPanelVisible ? bulkReport?.hearthstoneComparison : undefined"
      :formats="formats"
      :names="cardNames"
      :status-name="statusName"
      @resolve="poolComparisonCardIds = $event"
    />

    <UAlert v-if="error" color="error" variant="soft" title="操作未完成" :description="error" />
    <div v-if="loading" class="flex justify-center py-12">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-muted" />
    </div>

    <template v-else>
      <div class="space-y-5">
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-48">
                <h2 class="font-semibold">状态规则</h2>
                <p class="mt-1 text-xs text-muted">整体规则优先；各组内按顺序判断。</p>
              </div>
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-if="game === 'yugioh' && pendingReleaseRules.length"
                  label="添加地区发售规则"
                  icon="i-lucide-calendar-plus"
                  color="neutral"
                  variant="soft"
                  size="sm"
                  @click="addReleaseRules"
                />
                <UButton label="添加整体规则" icon="i-lucide-plus" color="warning" size="sm" @click="addOverallRule" />
                <UButton label="添加赛制规则" icon="i-lucide-plus" color="info" size="sm" @click="addRule" />
              </div>
            </div>
          </template>
          <div class="space-y-3">
            <VueDraggable v-model="orderedRules" handle=".drag-handle" :animation="150" class="space-y-2" @move="canMoveRule">
              <div
                v-for="item in orderedRules"
                :key="`${item.kind}:${item.rule.id}`"
                :data-rule-kind="item.kind"
                class="flex items-start gap-2 rounded-lg border p-2.5"
                :class="item.kind === 'overall' ? 'border-warning/40 bg-warning/5' : 'border-info/30 bg-info/5'"
              >
                <div class="flex shrink-0 items-center">
                  <button
                    type="button"
                    class="drag-handle cursor-grab text-muted"
                    :aria-label="item.kind === 'overall' ? '拖动整体规则' : item.kind === 'announcement' ? '拖动禁限规则' : '拖动赛制规则'"
                  >
                    <UIcon name="i-lucide-grip-vertical" class="size-4" />
                  </button>
                </div>

                <UBadge
                  class="mt-0.5 shrink-0"
                  :label="item.kind === 'overall' ? '整体' : item.kind === 'announcement' ? '禁限' : '赛制'"
                  :color="item.kind === 'overall' ? 'warning' : 'info'"
                  variant="soft"
                  size="sm"
                />

                <div class="min-w-0 flex-1 space-y-3">
                  <div class="flex flex-wrap items-center gap-3">
                    <UFormField class="w-52 shrink-0">
                      <UInput v-model="item.rule.slug" aria-label="规则标识" placeholder="rule-name" size="sm" class="w-full" />
                    </UFormField>
                    <USelectMenu
                      v-if="item.kind === 'format'"
                      v-model="item.rule.formats"
                      :items="formatOptions"
                      value-key="value"
                      multiple
                      placeholder="所有赛制"
                      aria-label="适用赛制"
                      size="sm"
                      class="w-48 shrink-0"
                    />

                    <p v-if="item.kind === 'announcement'" class="min-w-48 flex-1 text-sm leading-6 text-highlighted">读取当前赛制的公告禁限状态。</p>
                    <div v-else class="flex min-w-48 flex-1 items-center justify-end gap-2">
                      <UButton
                        :label="editingConditions.has(item.rule.id) ? '折叠编辑' : '编辑条件'"
                        :icon="editingConditions.has(item.rule.id) ? 'i-lucide-chevron-up' : 'i-lucide-pencil'"
                        color="neutral"
                        variant="link"
                        size="xs"
                        class="shrink-0"
                        @click="toggleConditionEditor(item.rule.id)"
                      />
                    </div>

                    <USelect
                      v-if="item.kind === 'overall' || item.kind === 'format'"
                      v-model="item.rule.status"
                      :items="statusOptions"
                      value-key="value"
                      :aria-label="item.kind === 'overall' ? '整体状态' : '结果状态'"
                      size="sm"
                      class="w-36 shrink-0"
                    />
                  </div>

                  <div v-if="(item.kind === 'overall' || item.kind === 'format') && editingConditions.has(item.rule.id)" class="space-y-2 border-t border-default/70 pt-3">
                    <p class="text-sm leading-6 text-highlighted">{{ conditionDescription(item.rule.payload.condition) }}</p>
                    <div class="flex justify-end">
                      <UButton
                        v-if="!item.rule.payload.condition"
                        label="添加条件"
                        icon="i-lucide-plus"
                        color="neutral"
                        variant="soft"
                        size="xs"
                        @click="item.rule.payload.condition = { kind: 'compare', field: 'card.id', operator: 'eq', value: '' }"
                      />
                      <UButton v-else label="移除条件" color="neutral" variant="ghost" size="xs" @click="delete item.rule.payload.condition" />
                    </div>
                    <ConditionEditor
                      v-if="item.rule.payload.condition"
                      :model-value="item.rule.payload.condition"
                      :fields="fields"
                      :format-allowed="item.kind === 'format'"
                      :format-status-allowed="game !== 'yugioh' && item.kind === 'format'"
                      :print-allowed="game !== 'yugioh'"
                      :penny-list-allowed="item.kind === 'format' && item.rule.formats.length === 1 && item.rule.formats[0] === 'penny'"
                      :classification-pools="ruleClassificationPools"
                      :mechanic-allowed="game === 'hearthstone' && item.kind === 'format' && (item.rule.formats.length === 0 || item.rule.formats.includes('battlegrounds'))"
                      :derivation-allowed="game === 'hearthstone' && item.kind === 'format' && item.rule.status === 'derived'"
                      :formats="item.kind === 'format' ? dependencyFormats(item.rule) : []"
                      :statuses="statusOptions"
                      :search="search"
                      :resolve="resolve"
                      @update:model-value="item.rule.payload.condition = $event"
                    />
                  </div>
                </div>
                <UButton
                  v-if="item.kind === 'overall' || item.kind === 'format'"
                  icon="i-lucide-trash-2"
                  :aria-label="item.kind === 'overall' ? '删除整体规则' : '删除赛制规则'"
                  color="error"
                  variant="ghost"
                  size="xs"
                  class="shrink-0"
                  @click="requestDelete(item)"
                />
              </div>
            </VueDraggable>

            <div class="flex items-center gap-2 rounded-lg border border-default bg-default p-2.5">
              <div class="flex shrink-0 flex-col items-center gap-1">
                <UIcon name="i-lucide-grip-vertical" class="size-4 text-dimmed" aria-hidden="true" />
              </div>
              <UBadge label="默认" color="neutral" variant="soft" size="sm" />
              <div class="flex min-w-0 flex-1 items-center gap-3">
                <p class="min-w-0 flex-1 text-sm text-muted">没有规则适用时，结果标为不可用。</p>
                <USelect model-value="unavailable" :items="statusOptions" value-key="value" aria-label="默认结果状态" size="sm" class="w-36 shrink-0" disabled />
              </div>
            </div>
          </div>
        </UCard>
      </div>
    </template>

    <UModal v-model:open="deleteConfirmOpen" title="确认删除规则" class="sm:max-w-sm">
      <template #body>
        <p>{{ deleteTarget?.kind === 'overall' ? '确定删除这条整体规则吗？' : '确定删除这条赛制规则吗？' }}删除后点击“保存”生效。</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="cancelDelete" />
          <UButton label="删除" color="error" @click="confirmDelete" />
        </div>
      </template>
    </UModal>

    <ClassificationPoolManager
      v-if="game === 'hearthstone'"
      v-model:open="poolManagerOpen"
      :pools="classificationPools"
      :config="form"
      :saved-config="persistedConfig"
      :search="search"
      :resolve="resolve"
      @update:pools="classificationPools = $event"
    />

    <UModal
      :open="comparisonExceptionsOpen"
      title="Scryfall 对照例外"
      class="sm:max-w-3xl"
      :dismissible="!comparisonExceptionsSaving"
      @update:open="comparisonExceptionsOpen = $event"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm text-muted">只认可指定本站状态与 Scryfall 状态同时出现的差异；条件用于选择适用的卡牌。</p>
          <UAlert v-if="comparisonExceptionsError" color="error" variant="soft" title="对照例外未能保存" :description="comparisonExceptionsError" />
          <div v-if="comparisonExceptions.length" class="space-y-3">
            <div
              v-for="(item, index) in comparisonExceptions"
              :key="item.id"
              class="space-y-3 rounded-lg border border-default p-3"
            >
              <div class="flex flex-wrap items-center gap-3">
                <UFormField class="min-w-48 flex-1">
                  <UInput v-model="item.slug" aria-label="规则标识" placeholder="rule-name" class="w-full" />
                </UFormField>
                <UFormField label="本站状态" class="min-w-36 flex-1">
                  <USelect v-model="item.computedStatus" :items="statusOptions" value-key="value" class="w-full" />
                </UFormField>
                <UFormField label="Scryfall 状态" class="min-w-36 flex-1">
                  <USelect v-model="item.scryfallStatus" :items="scryfallStatusOptions" value-key="value" class="w-full" />
                </UFormField>
                <UButton
                  icon="i-lucide-trash-2"
                  :aria-label="`删除第 ${index + 1} 条对照例外`"
                  color="error"
                  variant="ghost"
                  size="xs"
                  @click="removeComparisonException(item.id)"
                />
              </div>
              <UFormField label="适用赛制">
                <USelectMenu
                  :model-value="item.formats ?? []"
                  :items="formatOptions"
                  value-key="value"
                  multiple
                  placeholder="所有赛制"
                  class="w-full"
                  @update:model-value="item.formats = $event"
                />
              </UFormField>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <UButton
                  :label="editingComparisonExceptions.has(item.id) ? '收起条件' : '编辑条件'"
                  :icon="editingComparisonExceptions.has(item.id) ? 'i-lucide-chevron-up' : 'i-lucide-pencil'"
                  color="neutral"
                  variant="link"
                  size="xs"
                  @click="toggleComparisonExceptionEditor(item.id)"
                />
              </div>
              <div v-if="editingComparisonExceptions.has(item.id)" class="space-y-2 border-t border-default/70 pt-3">
                <p class="text-sm text-muted">{{ conditionDescription(item.payload.condition) }}</p>
                <div class="flex justify-end">
                  <UButton
                    v-if="!item.payload.condition"
                    label="添加条件"
                    icon="i-lucide-plus"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    @click="item.payload.condition = { kind: 'compare', field: 'card.id', operator: 'eq', value: '' }"
                  />
                  <UButton v-else label="移除条件" color="neutral" variant="ghost" size="xs" @click="delete item.payload.condition" />
                </div>
                <ConditionEditor
                  v-if="item.payload.condition"
                  :model-value="item.payload.condition"
                  :fields="fields"
                  :format-allowed="true"
                  :format-status-allowed="false"
                  :classification-pools="classificationPools"
                  :formats="[]"
                  :statuses="statusOptions"
                  :search="search"
                  :resolve="resolve"
                  @update:model-value="item.payload.condition = $event"
                />
              </div>
            </div>
          </div>
          <p v-else class="py-3 text-center text-sm text-muted">还没有添加对照例外。</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-between gap-2">
          <UButton label="添加例外" icon="i-lucide-plus" color="neutral" variant="soft" :disabled="comparisonExceptionsSaving" @click="addComparisonException" />
          <UButton label="保存例外" :loading="comparisonExceptionsSaving" :disabled="comparisonExceptionsSaving || !comparisonExceptionsDirty" @click="saveComparisonExceptions" />
        </div>
      </template>
    </UModal>

    <UModal
      :open="formatKeywordsOpen"
      title="公告赛制词"
      class="sm:max-w-2xl"
      :dismissible="!formatKeywordsSaving"
      @update:open="handleFormatKeywordsOpenUpdate"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm text-muted">设置公告中使用的词名和适用赛制。保存后，可在公告管理中应用公告以更新赛制状态。</p>
          <UAlert v-if="formatKeywordsError" color="error" variant="soft" title="赛制词未能保存" :description="formatKeywordsError" />
          <div class="space-y-2">
            <div
              v-for="(item, index) in form.formatKeywords ?? []"
              :key="index"
              class="flex flex-wrap items-end gap-3 rounded-lg border border-default p-3"
            >
              <UFormField label="词名" class="w-48 shrink-0">
                <UInput v-model="item.keyword" placeholder="#standard" class="w-full" />
              </UFormField>
              <UFormField label="适用赛制" class="min-w-64 flex-1">
                <USelectMenu
                  v-model="item.formats"
                  :items="formatOptions"
                  value-key="value"
                  multiple
                  placeholder="选择赛制"
                  class="w-full"
                />
              </UFormField>
              <UButton
                icon="i-lucide-trash-2"
                :aria-label="`删除赛制词 ${item.keyword}`"
                color="error"
                variant="ghost"
                size="xs"
                @click="removeFormatKeyword(index)"
              />
            </div>
            <p v-if="(form.formatKeywords ?? []).length === 0" class="py-3 text-center text-sm text-muted">还没有添加赛制词。</p>
            <p class="text-xs text-muted">目标赛制留空时，该词不会展开到任何赛制。</p>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-between gap-2">
          <UButton label="添加赛制词" icon="i-lucide-plus" color="neutral" variant="soft" :disabled="formatKeywordsSaving" @click="addFormatKeyword" />
          <UButton label="保存并关闭" :loading="formatKeywordsSaving" :disabled="formatKeywordsSaving" @click="closeFormatKeywords" />
        </div>
      </template>
    </UModal>

    <UModal
      :open="formatsOpen"
      title="赛制配置"
      class="sm:max-w-2xl"
      :dismissible="!formatsSaving"
      @update:open="handleFormatsOpenUpdate"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm text-muted">选择要展示并参与试算的赛制。</p>
          <div class="flex justify-end gap-2">
            <UButton label="全选" color="neutral" variant="soft" size="sm" :disabled="!formats.length || formatsSaving" @click="selectAllFormats" />
            <UButton label="全不选" color="neutral" variant="soft" size="sm" :disabled="!formats.length || formatsSaving" @click="clearFormats" />
          </div>
          <div v-if="formats.length" class="grid gap-2 sm:grid-cols-2">
            <label v-for="format in formats" :key="format.formatId" class="flex items-center gap-2 rounded-lg border border-default px-3 py-2 text-sm">
              <input type="checkbox" :checked="form.formats.includes(format.formatId)" :disabled="formatsSaving" @change="toggleFormat(format.formatId)" >
              {{ format.name }}
            </label>
          </div>
          <p v-else class="text-sm text-muted">当前没有可选赛制。</p>
          <p class="text-xs text-muted">已选择 {{ form.formats.length }} 项</p>
          <UAlert v-if="formatsError" color="error" variant="soft" title="赛制配置未能保存" :description="formatsError" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton label="保存并关闭" :loading="formatsSaving" :disabled="formatsSaving" @click="closeFormats" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="trialOpen" title="单卡试算" class="sm:max-w-2xl">
      <template #body>
        <div class="space-y-4">
          <UFormField label="选择卡牌">
            <CardSearchSelect v-model="cardId" placeholder="搜索卡牌" :search="search" :resolve="resolve" />
          </UFormField>
          <p v-if="previewing" role="status" class="text-sm text-muted">正在试算…</p>
          <UAlert v-if="previewError" color="error" variant="soft" title="试算未完成" :description="previewError" />
          <div v-if="result" class="space-y-2">
            <UAlert
              v-if="result.pennyList"
              color="neutral"
              variant="soft"
              title="Penny 名单"
              :description="`本次使用 ${result.pennyList.fileName}，有 ${result.pennyList.unmatchedCount.toLocaleString()} 个名称未匹配。`"
            />
            <UAlert
              v-if="result.unusedMechanics?.length"
              color="warning"
              variant="soft"
              title="有战棋机制已开启，但尚未配置可用性规则"
              :description="unusedMechanicsDescription(result.unusedMechanics)"
            />
            <DerivationWarnings
              v-if="result.missingDerivationRelations?.length"
              :relations="result.missingDerivationRelations"
              :format-name="derivationFormatName"
              :card-names="cardNames"
            />
            <div v-if="typeof result.legalities === 'string'" class="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
              <span>卡牌状态</span>
              <span class="flex flex-wrap items-center justify-end gap-2">
                <UBadge :label="`整体 · ${statusName(result.legalities)}`" :color="statusColor(result.legalities)" variant="soft" />
                <span class="text-xs text-muted">{{ previewRuleLabel(result.ruleMatchTrace.overall) }}</span>
              </span>
            </div>
            <div v-else class="flex items-center justify-between gap-2 rounded-lg border border-default px-3 py-2 text-sm">
              <span>卡牌状态</span>
              <span class="text-muted">按赛制计算</span>
            </div>
            <div v-if="typeof result.legalities !== 'string'" class="space-y-1.5">
              <div v-for="(status, formatId) in result.legalities" :key="formatId" class="flex items-center justify-between gap-3 rounded-lg border border-default px-3 py-2 text-sm">
                <span class="min-w-0">
                  <span class="block">{{ formatName(formatId) }}</span>
                  <span class="block text-xs text-muted">{{ previewRuleLabel(result.ruleMatchTrace.formats[String(formatId)]) }}</span>
                </span>
                <span class="flex items-center gap-2">
                  <UBadge :label="previewStatusName(formatId, status)" :color="status === 'legal' ? 'success' : status === 'unavailable' ? 'neutral' : 'warning'" variant="soft" />
                  <UIcon v-if="result.fallbackFormats.includes(String(formatId))" name="i-lucide-triangle-alert" class="text-amber-600" title="没有规则命中" />
                </span>
              </div>
              <p v-if="Object.keys(result.legalities).length === 0" class="text-sm text-muted">请先选择参与计算的赛制。</p>
            </div>
            <div v-if="game === 'magic'" class="space-y-2 border-t border-default pt-3">
              <h3 class="text-sm font-medium">印张状态</h3>
              <div v-if="result.prints.length" class="space-y-1.5">
                <div v-for="print in result.prints" :key="`${print.set}:${print.number}:${print.lang}:${print.source}`" class="flex items-start justify-between gap-3 rounded-lg border border-default px-3 py-2 text-sm">
                  <span class="min-w-0 truncate">{{ print.set }} #{{ print.number }} · {{ print.lang }}</span>
                  <div class="flex flex-wrap justify-end gap-1.5">
                    <UBadge v-if="typeof print.legalities === 'string'" :label="`整体 · ${statusName(print.legalities)}`" :color="statusColor(print.legalities)" variant="soft" />
                    <template v-else-if="Object.keys(print.legalities).length">
                      <UBadge v-for="(status, formatId) in print.legalities" :key="formatId" :label="`${formatName(formatId)} · ${statusName(status)}`" :color="statusColor(status)" variant="soft" />
                    </template>
                    <UBadge v-else-if="form.formats.length === 0" label="未选择赛制" color="neutral" variant="soft" />
                    <UBadge v-else label="正常" color="success" variant="soft" />
                  </div>
                </div>
              </div>
              <p v-else class="text-sm text-muted">这张牌没有印张记录。</p>
            </div>
          </div>
          <p v-else-if="!previewing && !previewError" class="text-sm text-muted">选择卡牌后查看当前规则的计算结果。</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton label="关闭" color="neutral" variant="soft" @click="trialOpen = false" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { VueDraggable, type MoveEvent } from 'vue-draggable-plus';

import type { AnnouncementRule, Config, Game, OverallRule, Rule } from '@tcg-cards/model/legality/config';
import { scryfallStatus } from '@tcg-cards/model/legality/comparison';
import type { ComparisonDifference, ComparisonException, ComparisonReport } from '@tcg-cards/model/legality/comparison';
import { battlegroundsTrinketPool, magicBanGroupLabels, type Condition, type Field } from '@tcg-cards/model/legality/condition';
import { battlegroundsMechanics } from '@tcg-cards/model/hearthstone/schema/announcement';
import type { PoolComparisonReport } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import type { MissingDerivationRelation } from '@tcg-cards/model/hearthstone/schema/legality';
import { legalityStatus } from '@tcg-cards/model/magic/schema/legality';
import { releaseRules } from '@tcg-cards/shared/yugioh/releases';
import { zeroPointCard } from '@tcg-cards/model/yugioh/schema/announcement';
import { cardTypeLabel } from '@tcg-cards/shared/yugioh/card-type';
import { classificationPoolMissingMessage, derivationConditionMessage } from '@tcg-cards/shared/legality/condition';
import { assertUniqueRuleSlugs, uniqueRuleSlug } from '@tcg-cards/shared/legality/slug';
import type { TaskPageSnapshot, TaskRunStatus } from '@tcg-cards/model/task';

import CardSearchSelect from '~/components/hearthstone/CardSearchSelect.vue';
import ClassificationPoolManager from '~/components/legality/ClassificationPoolManager.vue';
import ConditionEditor from '~/components/legality/ConditionEditor.vue';
import DerivationWarnings from '~/components/legality/DerivationWarnings.vue';
import HearthstonePoolComparison from '~/components/legality/HearthstonePoolComparison.vue';
import { poolMemberConditionLabel } from '~/components/legality/pool-condition';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { getDesktopTaskSnapshot, orpc, startDesktopTask } from '~/lib/orpc';
import { pageSlice, reportPageSize } from './report-pagination';

/** One card returned by the existing local search. */
type CardSearchResult = {
  cardId: string;
  nameEn: string | null;
  nameZh: string | null;
  set:    string | null;
  type:   string | null;
};

/** The readable name of an already selected card. */
type ResolvedCardName = Pick<CardSearchResult, 'cardId' | 'nameEn' | 'nameZh'>;

/** One printing's state returned by the single-card trial. */
type PreviewPrint = { set: string, number: string, lang: string, source: string, legalities: string | Record<string, string> };

/** Identifies the rule source shown beside one single-card status. */
type PreviewRuleMatch = { source: 'overall' | 'format' | 'announcement' | 'default', slug: string };

/** Rule matches returned with the single-card trial result. */
type PreviewRuleMatchTrace = { overall: PreviewRuleMatch | null, formats: Record<string, PreviewRuleMatch> };

/** One card and format that used the configured default result. */
type BulkFallbackWarning = { cardId: string, cardName: string, formatId: string, formatName: string };

/** Summary and warnings saved when a complete calculation finishes. */
type BulkReport = {
  cardsComputed:               number;
  printsComputed:              number;
  cardsChanged:                number;
  printsChanged:               number;
  elapsedMs:                   number;
  databaseCalls:               number;
  missingReleases?:            { cardId: string, cardName: string }[];
  fallbackWarnings:            BulkFallbackWarning[];
  unusedMechanics?:            string[];
  missingDerivationRelations?: MissingDerivationRelation[];
  comparison?:                 ComparisonReport;
  hearthstoneComparison?:      PoolComparisonReport;
  pennyList?:                  { fileName: string, unmatchedCount: number } | null;
};

type OrderedRule
  = | { kind: 'overall', rule: OverallRule }
    | { kind: 'format', rule: Rule }
    | { kind: 'announcement', rule: AnnouncementRule };
type DeleteTarget = { kind: 'overall', id: string } | { kind: 'format', id: string };

/** Name resolution accepts at most 50 card IDs per request. */
const cardNameResolutionBatchSize = 50;

const props = defineProps<{
  game:    Game;
  title:   string;
  search:  (query: string, format: string) => Promise<CardSearchResult[]>;
  resolve: (ids: string[]) => Promise<ResolvedCardName[]>;
}>();

const api = computed(() => props.game === 'magic' ? orpc.magic.legality : props.game === 'hearthstone' ? orpc.hearthstone.legality : orpc.yugioh.legality);
const form = reactive<Config>({ formats: [], overallRules: [], rules: [], formatKeywords: [] });
const orderedRules = computed<OrderedRule[]>({
  get: () => [
    ...form.overallRules.map(rule => ({ kind: 'overall' as const, rule })),
    ...form.rules.map(rule => 'kind' in rule
      ? { kind: 'announcement' as const, rule }
      : { kind: 'format' as const, rule }),
  ],
  set: items => {
    form.overallRules = items.filter((item): item is Extract<OrderedRule, { kind: 'overall' }> => item.kind === 'overall').map(item => item.rule);
    form.rules = items
      .filter((item): item is Exclude<OrderedRule, { kind: 'overall' }> => item.kind !== 'overall')
      .map(item => item.rule);
  },
});
const formats = ref<{ formatId: string, name: string }[]>([]);
const statuses = ref<string[]>([]);
const fields = ref<Field[]>([]);
const classificationPools = ref<Array<{ id: string, name: string, cardIds: string[] }>>([]);
const ruleClassificationPools = computed(() => props.game === 'hearthstone'
  ? [...classificationPools.value, battlegroundsTrinketPool]
  : classificationPools.value);
const poolManagerOpen = ref(false);
const editingConditions = ref(new Set<string>());
const cardNames = ref<Record<string, string>>({});
const pendingCardNames = new Set<string>();
const saved = ref('');
const persistedConfig = computed<Config>(() => saved.value ? JSON.parse(saved.value) as Config : form);
const savedFormats = ref<string[]>([]);
const savedFormatKeywords = ref<Config['formatKeywords']>([]);
const loading = ref(true);
const saving = ref(false);
const formatsSaving = ref(false);
const formatKeywordsSaving = ref(false);
const formatsOpen = ref(false);
const formatKeywordsOpen = ref(false);
const comparisonExceptionsOpen = ref(false);
const poolComparisonOpen = ref(false);
const poolComparisonCardIds = ref<string[]>([]);
const comparisonExceptions = ref<ComparisonException[]>([]);
const comparisonExceptionsSaved = ref('[]');
const printRuleSlugs = ref<string[]>([]);
const editingComparisonExceptions = ref(new Set<string>());
const comparisonExceptionsSaving = ref(false);
const trialOpen = ref(false);
const deleteConfirmOpen = ref(false);
const deleteTarget = ref<DeleteTarget | null>(null);
const error = ref('');
const formatsError = ref('');
const formatKeywordsError = ref('');
const comparisonExceptionsError = ref('');
const cardId = ref('');
const previewing = ref(false);
const previewError = ref('');
const result = ref<{
  legalities:                  string | Record<string, string>;
  fallbackFormats:             string[];
  ruleMatchTrace:              PreviewRuleMatchTrace;
  unusedMechanics?:            string[];
  missingDerivationRelations?: MissingDerivationRelation[];
  pennyList?:                  { fileName: string, unmatchedCount: number } | null;
  prints:                      PreviewPrint[];
} | null>(null);
const bulkReport = ref<BulkReport | null>(null);
const bulkPanelVisible = ref(false);
const bulkStarting = ref(false);
const bulkTaskActive = ref(false);
const allReportFilterValue = '__all_report_items__';
const reportFormatFilter = ref(allReportFilterValue);
const reportComputedStatusFilter = ref(allReportFilterValue);
const reportScryfallStatusFilter = ref(allReportFilterValue);
const unresolvedPageNumber = ref(1);
const explainedPageNumber = ref(1);
const fallbackPageNumber = ref(1);
const unresolvedRows = computed(() => filterComparisonRows(bulkReport.value?.comparison?.unresolved ?? []));
const explainedRows = computed(() => filterComparisonRows(bulkReport.value?.comparison?.explained ?? []));
const fallbackRows = computed(() => (bulkReport.value?.fallbackWarnings ?? []).filter(item => reportFormatFilter.value === allReportFilterValue || item.formatId === reportFormatFilter.value));
const unresolvedPage = computed(() => pageSlice(unresolvedRows.value, unresolvedPageNumber.value));
const explainedPage = computed(() => pageSlice(explainedRows.value, explainedPageNumber.value));
const fallbackPage = computed(() => pageSlice(fallbackRows.value, fallbackPageNumber.value));
const hasComparisonDifferences = computed(() => (bulkReport.value?.comparison?.unresolved.length ?? 0) + (bulkReport.value?.comparison?.explained.length ?? 0) > 0);
const hasBulkReportItems = computed(() => hasComparisonDifferences.value || (bulkReport.value?.fallbackWarnings.length ?? 0) > 0);
const reportFormatFilterOptions = computed(() => {
  const report = bulkReport.value;
  const formatNames = new Map<string, string>();
  for (const item of [
    ...(report?.comparison?.unresolved ?? []),
    ...(report?.comparison?.explained ?? []),
    ...(report?.fallbackWarnings ?? []),
  ]) {
    formatNames.set(item.formatId, item.formatName);
  }

  return [
    { label: '全部赛制', value: allReportFilterValue },
    ...[...formatNames.entries()]
      .sort(([, left], [, right]) => left.localeCompare(right, 'zh-CN'))
      .map(([value, label]) => ({ label, value })),
  ];
});
const bulkController = ref<{
  attach(snapshot: TaskPageSnapshot): void;
  execute(operation: TaskOperation): Promise<void>;
  currentTaskRunId: string | null;
  reset(): void;
} | null>(null);
let previewVersion = 0;

const labels: Record<string, string> = {
  'legal':               '可用', 'banned':              '禁用', 'unavailable':         '不可用', 'restricted':          '限制', 'suspended':           '暂停',
  'banned-as-commander': '指挥官禁用', 'banned-as-companion': '行侣禁用', 'banned-in-bo1':       '单局禁用',
  'game-changer':        '主宰牌', 'score':               '计分', 'banned-in-card-pool': '牌池禁用', 'banned-in-deck':      '牌组禁用', 'minor':               '次要',
  'derived':             '可派生',
  'cosmetic':            '仅外观',
};
const yugiohLabels: Record<string, string> = {
  'banned':       '禁止',
  'limited':      '限制',
  'semi-limited': '准限制',
  'legal':        '无限制',
  'unavailable':  '不可用',
  'score':        '积分',
};

const dirty = computed(() => JSON.stringify(form) !== saved.value);

onBeforeRouteLeave(destination => {
  if (destination.path === '/hearthstone/derivation' && !loading.value && dirty.value) {
    return window.confirm('可用性规则还有未保存的修改。仍要前往派生关系吗？');
  }
  return true;
});
const bulkButtonLabel = computed(() => {
  if (bulkPanelVisible.value) {
    return '收起计算面板';
  }
  if (bulkTaskActive.value) {
    return '查看进度';
  }
  if (bulkReport.value) {
    return '查看报告';
  }
  return '全量计算';
});
const formatSelectionDirty = computed(() => JSON.stringify(form.formats) !== JSON.stringify(savedFormats.value));
const formatKeywordsDirty = computed(() => JSON.stringify(form.formatKeywords ?? []) !== JSON.stringify(savedFormatKeywords.value));
const comparisonExceptionsDirty = computed(() => JSON.stringify(comparisonExceptions.value) !== comparisonExceptionsSaved.value);
const statusOptions = computed(() => statuses.value.map(status => ({ label: statusName(status), value: status })));
const scryfallStatusOptions = scryfallStatus.options.map(status => ({ label: statusName(status), value: status }));
const reportComputedStatusFilterOptions = computed(() => [{ label: '全部状态', value: allReportFilterValue }, ...statusOptions.value]);
const reportScryfallStatusFilterOptions = [{ label: '全部状态', value: allReportFilterValue }, ...scryfallStatusOptions];
const formatOptions = computed(() => formats.value.map(format => ({ label: format.name, value: format.formatId })));

watch([reportFormatFilter, reportComputedStatusFilter, reportScryfallStatusFilter], () => {
  unresolvedPageNumber.value = 1;
  explainedPageNumber.value = 1;
  fallbackPageNumber.value = 1;
});

const comparisonLabels: Record<Extract<Condition, { kind: 'compare' }>['operator'], string> = {
  eq:              '等于', ne:              '不等于', in:              '属于', notIn:           '不属于', contains:        '包含', notContains:     '不包含',
  lt:              '早于', lte:             '不晚于', gt:              '晚于', gte:             '不早于',
  lteToday:        '已发行', gtToday:         '尚未发行', inFormatSets:    '属于当前赛制', notInFormatSets: '不属于当前赛制',
};

const bulkTaskType = computed<string | null>(() => props.game === 'magic' ? 'magic_legality_compute' : props.game === 'hearthstone' ? 'hearthstone_legality_compute' : 'yugioh_legality_compute');
const bulkOperation = computed<TaskOperation>(() => ({
  key:      'compute',
  label:    '全量计算',
  icon:     'i-lucide-calculator',
  taskType: bulkTaskType.value ?? '',
  create:   async () => {
    return startDesktopTask(bulkTaskType.value ?? '', {});
  },
}));

const valueLabels: Record<string, string> = {
  common: '普通', uncommon: '非普通', rare: '稀有', mythic: '秘稀', epic: '史诗', legendary: '传说',
};

/** Formats one comparison value without exposing stored field paths. */
function readableValue(field: string, value: string): string {
  if (!value) {
    return '待填写';
  }
  if (field === 'card.id') {
    return cardNames.value[value] ?? '已选卡牌';
  }
  if (field === 'card.collectible' || field === 'card.skill') {
    return value === 'true' ? '是' : '否';
  }
  if (field === 'card.banGroup') {
    return magicBanGroupLabels[value] ?? '已选禁牌类别';
  }
  if (field === 'card.typeMain' || field === 'card.typeSub') {
    return cardTypeLabel(field, value);
  }
  return valueLabels[value] ?? value;
}

/** Describes unused mechanics with localized names and a count for other toggles. */
function unusedMechanicsDescription(mechanics: string[]): string {
  const names: string[] = battlegroundsMechanics.filter(option => mechanics.includes(option.value)).map(option => option.label);
  const otherCount = mechanics.length - names.length;
  if (otherCount > 0) {
    names.push(`${otherCount} 项其他机制`);
  }
  return names.join('、');
}

/** Describes nested conditions in the same order they are evaluated. */
function conditionDescription(node: Condition | undefined): string {
  if (!node) {
    return '所有卡牌';
  }
  if (node.kind === 'and' || node.kind === 'or') {
    return `（${node.children.map(conditionDescription).join(node.kind === 'and' ? '，并且' : '，或者')}）`;
  }
  if (node.kind === 'not') {
    return `排除${conditionDescription(node.child)}`;
  }
  if (node.kind === 'anyPrint') {
    return `存在印张满足${conditionDescription(node.child)}`;
  }
  if (node.kind === 'allPrint') {
    return `每个印张都满足${conditionDescription(node.child)}`;
  }
  if (node.kind === 'formatStatus') {
    return `${formatName(node.format)}状态为${statusName(node.status)}`;
  }
  if (node.kind === 'pennyList') {
    return '卡牌在 Penny 名单中';
  }
  if (node.kind === 'poolMember') {
    return `卡牌属于名单“${poolMemberConditionLabel(node, ruleClassificationPools.value)}”`;
  }
  if (node.kind === 'mechanicEnabled') {
    const mechanic = battlegroundsMechanics.find(option => option.value === node.mechanic);
    return `${mechanic?.label ?? '战棋机制'}已开启`;
  }
  if (node.kind === 'derivable') {
    return '可在对局中生成';
  }
  const field = fields.value.find(item => item.id === node.field)?.label ?? '所选内容';
  const comparison = comparisonLabels[node.operator];
  if (['lteToday', 'gtToday', 'inFormatSets', 'notInFormatSets'].includes(node.operator)) {
    return `${field}${comparison}`;
  }
  const value = Array.isArray(node.value) ? node.value.map(item => readableValue(node.field, item)).join('、') : readableValue(node.field, node.value);
  return `${field}${comparison}${value}`;
}

/** Finds card identities that need readable names in condition summaries. */
function conditionCardIds(node: Condition | undefined): string[] {
  if (!node) {
    return [];
  }
  if (node.kind === 'and' || node.kind === 'or') {
    return node.children.flatMap(conditionCardIds);
  }
  if (node.kind === 'not' || node.kind === 'anyPrint' || node.kind === 'allPrint') {
    return conditionCardIds(node.child);
  }
  if (node.kind !== 'compare') {
    return [];
  }
  return node.field === 'card.id' ? (Array.isArray(node.value) ? node.value : [node.value]).filter(Boolean) : [];
}

/** Lists other selected formats that a rule can safely read directly. */
function dependencyFormats(rule: Rule) {
  const appliesTo = rule.formats.length > 0 ? rule.formats : form.formats;
  return formats.value.filter(format => !appliesTo.includes(format.formatId));
}

/** Expands or collapses one rule's condition editor. */
function toggleConditionEditor(id: string) {
  const next = new Set(editingConditions.value);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  editingConditions.value = next;
}

/** Returns the product label for one status. */
function statusName(status: string) {
  if (props.game === 'hearthstone' && status === 'banned-in-deck') {
    return '构筑禁用';
  }
  if (props.game === 'yugioh') {
    const base = legalityStatus(status);
    if (base === 'score') {
      const points = status.split(':')[1];
      return points ? `${points} 分` : yugiohLabels.score!;
    }
    return yugiohLabels[base] ?? status;
  }
  return labels[legalityStatus(status)] ?? status;
}

/** Shows unrestricted card status as zero points in Yu-Gi-Oh! points formats. */
function previewStatusName(formatId: string | number, status: string) {
  if (props.game === 'yugioh' && zeroPointCard(String(formatId), legalityStatus(status))) {
    return '0 分';
  }
  return statusName(status);
}

/** Describes the configured rule or default that produced one preview status. */
function previewRuleLabel(match: PreviewRuleMatch | null | undefined): string {
  if (match == null) {
    return '规则信息不可用';
  }
  if (match.source === 'default') {
    return '默认结果（没有规则命中）';
  }
  if (match.source === 'announcement') {
    return '赛制禁限状态';
  }

  return `${match.source === 'overall' ? '整体规则' : '赛制规则'} · ${match.slug}`;
}

/** Filters comparison rows by the selected format and both sides of their status pair. */
function filterComparisonRows(rows: ComparisonDifference[]): ComparisonDifference[] {
  return rows.filter(item => (reportFormatFilter.value === allReportFilterValue || item.formatId === reportFormatFilter.value)
    && (reportComputedStatusFilter.value === allReportFilterValue || item.computedStatus === reportComputedStatusFilter.value)
    && (reportScryfallStatusFilter.value === allReportFilterValue || item.scryfallStatus === reportScryfallStatusFilter.value));
}

/** Chooses a status color for the single-card result. */
function statusColor(status: string) {
  if (status === 'legal') {
    return 'success';
  }
  if (status === 'unavailable') {
    return 'neutral';
  }
  return 'warning';
}

/** Displays the scope of a saved relation in calculation warnings. */
function derivationFormatName(format: string | null): string {
  return format == null ? '所有赛制' : formats.value.find(item => item.formatId === format)?.name ?? '赛制已不存在';
}

/** Formats a task duration in seconds or minutes for the report. */
function elapsedLabel(milliseconds: number): string {
  const seconds = milliseconds / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)} 秒`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes} 分 ${remainingSeconds} 秒`;
}

/** Stores the completed report emitted by the desktop task controller. */
function onBulkCompleted(snapshot: TaskPageSnapshot) {
  bulkTaskActive.value = false;
  if (snapshot.result) {
    setBulkReport(snapshot.result as unknown as BulkReport);
  }
}

/** Replaces the displayed report and resets each detail list to its first page. */
function setBulkReport(report: BulkReport | null) {
  bulkReport.value = report;
  reportFormatFilter.value = allReportFilterValue;
  reportComputedStatusFilter.value = allReportFilterValue;
  reportScryfallStatusFilter.value = allReportFilterValue;
  unresolvedPageNumber.value = 1;
  explainedPageNumber.value = 1;
  fallbackPageNumber.value = 1;
}

/** Keeps the top action in sync with the attached calculation task. */
function onBulkStatusChange(status: TaskRunStatus) {
  bulkTaskActive.value = !['completed', 'failed', 'canceled', 'abandoned'].includes(status);
}

/** Tracks the latest task so its progress and report restore when the page reopens. */
function onBulkSnapshot(snapshot: TaskPageSnapshot) {
  if (snapshot.pageTask.kind !== 'attached' || snapshot.pageTask.taskType !== bulkTaskType.value) {
    return;
  }
  window.localStorage.setItem(`console-desktop-legality:${props.game}`, snapshot.pageTask.taskRunId);
  bulkTaskActive.value = !['completed', 'failed', 'canceled', 'abandoned'].includes(snapshot.pageTask.status);
  if (snapshot.result) {
    setBulkReport(snapshot.result as unknown as BulkReport);
  }
}

/** Starts a calculation or shows the current progress or report. */
async function onBulkButtonClick() {
  if (bulkStarting.value || !bulkTaskType.value) {
    return;
  }
  if (bulkPanelVisible.value) {
    bulkPanelVisible.value = false;
    return;
  }
  if (bulkTaskActive.value) {
    bulkPanelVisible.value = true;
    await restoreBulkTask(true);
    return;
  }
  if (bulkReport.value) {
    bulkPanelVisible.value = true;
    await restoreBulkTask(true);
    return;
  }

  await startBulkCalculation();
}

/** Starts a fresh calculation and shows its controller above the rules. */
async function startBulkCalculation() {
  if (bulkStarting.value || !bulkTaskType.value) {
    return;
  }
  setBulkReport(null);
  window.localStorage.removeItem(`console-desktop-legality:${props.game}`);
  bulkStarting.value = true;
  bulkPanelVisible.value = true;
  try {
    await nextTick();
    const controller = bulkController.value;
    if (controller == null) {
      bulkPanelVisible.value = false;
      error.value = '无法打开计算进度，请重试。';
      return;
    }
    controller.reset();
    await controller.execute(bulkOperation.value);
    if (!controller.currentTaskRunId) {
      bulkPanelVisible.value = false;
    }
  } finally {
    bulkStarting.value = false;
  }
}

/** Reattaches the latest game-specific calculation after navigation or a reopen. */
async function restoreBulkTask(openController = false) {
  if (!bulkTaskType.value) {
    return;
  }
  const taskRunId = window.localStorage.getItem(`console-desktop-legality:${props.game}`);
  if (!taskRunId) {
    return;
  }
  try {
    const snapshot = await getDesktopTaskSnapshot(taskRunId);
    if (snapshot?.pageTask.kind !== 'attached' || snapshot.pageTask.taskType !== bulkTaskType.value) {
      return;
    }
    onBulkSnapshot(snapshot);
    if (openController) {
      bulkPanelVisible.value = true;
      await nextTick();
      bulkController.value?.attach(snapshot);
    }
  } catch {
    // A missing task snapshot must not prevent editing saved rules.
  }
}

/** Returns the localized name of one format. */
function formatName(id: string | number) {
  return formats.value.find(format => format.formatId === id)?.name ?? String(id);
}

/** Returns slugs already used across the legality configuration. */
function configuredRuleSlugs(): string[] {
  return [
    ...form.overallRules.map(rule => rule.slug),
    ...form.rules.map(rule => rule.slug),
    ...comparisonExceptions.value.map(item => item.slug),
    ...printRuleSlugs.value,
  ];
}

/** Opens the single-card trial for one card from the calculation report. */
function openTrialForCard(id: string) {
  cardId.value = id;
  previewError.value = '';
  trialOpen.value = true;
}

/** Adds or opens an exact card/status exception from one unresolved difference. */
function addExceptionForDifference(difference: ComparisonDifference) {
  const existing = comparisonExceptions.value.find(item => {
    const condition = item.payload.condition;
    return item.computedStatus === difference.computedStatus
      && item.scryfallStatus === difference.scryfallStatus
      && ((item.formats ?? []).length === 0 || item.formats?.includes(difference.formatId))
      && condition?.kind === 'compare'
      && condition.field === 'card.id'
      && condition.operator === 'eq'
      && condition.value === difference.cardId;
  });
  const id = crypto.randomUUID();
  const exception = existing ?? {
    id,
    slug:           uniqueRuleSlug(id, configuredRuleSlugs()),
    computedStatus: difference.computedStatus as ComparisonException['computedStatus'],
    scryfallStatus: difference.scryfallStatus as ComparisonException['scryfallStatus'],
    formats:        [difference.formatId],
    payload:        { condition: { kind: 'compare' as const, field: 'card.id', operator: 'eq' as const, value: difference.cardId } },
  };
  if (!existing) {
    comparisonExceptions.value.push(exception);
  }
  const editing = new Set(editingComparisonExceptions.value);
  editing.add(exception.id);
  editingComparisonExceptions.value = editing;
  comparisonExceptionsError.value = '';
  comparisonExceptionsOpen.value = true;
}

/** Adds an unrestricted exception for the maintainer to configure. */
function addComparisonException() {
  const id = crypto.randomUUID();
  const exception: ComparisonException = {
    id,
    slug:           uniqueRuleSlug(id, configuredRuleSlugs()),
    computedStatus: 'legal',
    scryfallStatus: 'unavailable',
    formats:        [],
    payload:        {},
  };
  comparisonExceptions.value.push(exception);
  const editing = new Set(editingComparisonExceptions.value);
  editing.add(exception.id);
  editingComparisonExceptions.value = editing;
}

/** Removes one unsaved comparison exception. */
function removeComparisonException(id: string) {
  comparisonExceptions.value = comparisonExceptions.value.filter(item => item.id !== id);
  const editing = new Set(editingComparisonExceptions.value);
  editing.delete(id);
  editingComparisonExceptions.value = editing;
}

/** Expands or collapses one exception's condition editor. */
function toggleComparisonExceptionEditor(id: string) {
  const editing = new Set(editingComparisonExceptions.value);
  if (editing.has(id)) {
    editing.delete(id);
  } else {
    editing.add(id);
  }
  editingComparisonExceptions.value = editing;
}

/** Saves only the Scryfall comparison exceptions. */
async function saveComparisonExceptions() {
  if (props.game !== 'magic' || comparisonExceptionsSaving.value) {
    return;
  }

  comparisonExceptionsSaving.value = true;
  comparisonExceptionsError.value = '';
  try {
    assertUniqueRuleSlugs(configuredRuleSlugs());
    const value = await orpc.magic.legality.saveComparisonExceptions(comparisonExceptions.value);
    comparisonExceptions.value = value;
    comparisonExceptionsSaved.value = JSON.stringify(value);
    comparisonExceptionsOpen.value = false;
  } catch (cause) {
    comparisonExceptionsError.value = cause instanceof Error ? cause.message : '无法保存对照例外';
  } finally {
    comparisonExceptionsSaving.value = false;
  }
}

/** Toggles a format in the overall result. */
function toggleFormat(id: string) {
  form.formats = form.formats.includes(id) ? form.formats.filter(value => value !== id) : [...form.formats, id];
}

/** Selects every format available to this game. */
function selectAllFormats() {
  form.formats = formats.value.map(format => format.formatId);
}

/** Clears the selected format scope. */
function clearFormats() {
  form.formats = [];
}

/** Adds a uniquely named keyword with no target formats selected. */
function addFormatKeyword() {
  const keywords = form.formatKeywords ??= [];
  const existing = new Set(keywords.map(item => item.keyword));
  let suffix = 1;
  while (existing.has(`#custom-${suffix}`)) {
    suffix += 1;
  }
  keywords.push({ keyword: `#custom-${suffix}`, formats: [] });
}

/** Removes one keyword definition from the unsaved configuration. */
function removeFormatKeyword(index: number) {
  form.formatKeywords?.splice(index, 1);
}

/** Copies keyword data out of Vue's reactive proxies as plain values. */
function copyFormatKeywords(keywords: Config['formatKeywords']): NonNullable<Config['formatKeywords']> {
  return (keywords ?? []).map(item => ({ keyword: item.keyword, formats: [...item.formats] }));
}

/** Opens the keyword editor and clears any previous save error. */
function openFormatKeywords() {
  formatKeywordsError.value = '';
  formatKeywordsOpen.value = true;
}

/** Intercepts every dialog close path so keyword changes are saved first. */
function handleFormatKeywordsOpenUpdate(open: boolean) {
  if (open) {
    formatKeywordsOpen.value = true;
    return;
  }

  void closeFormatKeywords();
}

/** Saves only the keyword list, then closes the dialog on success. */
async function closeFormatKeywords() {
  if (formatKeywordsSaving.value) {
    return;
  }

  formatKeywordsError.value = '';
  if (!formatKeywordsDirty.value) {
    formatKeywordsOpen.value = false;
    return;
  }

  formatKeywordsSaving.value = true;
  try {
    const value = await api.value.saveFormatKeywords({ formatKeywords: form.formatKeywords ?? [] });
    form.formatKeywords = value.formatKeywords;
    savedFormatKeywords.value = copyFormatKeywords(value.formatKeywords);

    const savedConfig = JSON.parse(saved.value) as Config;
    savedConfig.formatKeywords = value.formatKeywords;
    saved.value = JSON.stringify(savedConfig);
    formatKeywordsOpen.value = false;
  } catch {
    formatKeywordsError.value = '请检查词名和适用赛制后重试。';
  } finally {
    formatKeywordsSaving.value = false;
  }
}

/** Opens the format dialog and clears any previous save error. */
function openFormats() {
  formatsError.value = '';
  formatsOpen.value = true;
}

/** Intercepts every dialog close path so format changes are saved first. */
function handleFormatsOpenUpdate(open: boolean) {
  if (open) {
    formatsOpen.value = true;
    return;
  }

  void closeFormats();
}

/** Saves only the selected formats, then closes the dialog on success. */
async function closeFormats() {
  if (formatsSaving.value) {
    return;
  }

  formatsError.value = '';
  if (!formatSelectionDirty.value) {
    formatsOpen.value = false;
    return;
  }

  formatsSaving.value = true;
  try {
    const value = await api.value.saveFormats({ formats: form.formats });
    savedFormats.value = [...value.formats];

    const savedConfig = JSON.parse(saved.value) as Config;
    savedConfig.formats = [...value.formats];
    saved.value = JSON.stringify(savedConfig);
    formatsOpen.value = false;
  } catch {
    formatsError.value = '请重试；当前选择仍保留在窗口中。';
  } finally {
    formatsSaving.value = false;
  }
}

/** Keeps overall rules above format rules while allowing each group to reorder internally. */
function canMoveRule(event: MoveEvent) {
  const draggedKind = event.dragged.dataset.ruleKind;
  const draggedIsOverall = draggedKind === 'overall';
  const draggedIsFormat = draggedKind === 'format' || draggedKind === 'announcement';
  if (!draggedIsOverall && !draggedIsFormat) {
    return false;
  }

  const related = event.related.closest<HTMLElement>('[data-rule-kind]');
  const relatedKind = related?.dataset.ruleKind;
  const relatedIsOverall = relatedKind === 'overall';
  const relatedIsFormat = relatedKind === 'format' || relatedKind === 'announcement';
  if ((draggedIsOverall && relatedIsOverall) || (draggedIsFormat && relatedIsFormat)) {
    return true;
  }
  if (draggedIsOverall && relatedIsFormat) {
    return event.willInsertAfter === false;
  }
  if (draggedIsFormat && relatedIsOverall) {
    return event.willInsertAfter === true;
  }
  if (!related && event.related === event.to) {
    return draggedIsFormat || form.rules.length === 0;
  }

  return false;
}

const pendingReleaseRules = computed(() => {
  if (props.game !== 'yugioh') {
    return [];
  }
  const existing = new Set([...form.overallRules, ...form.rules].map(rule => rule.id));
  const slugs = configuredRuleSlugs();
  return releaseRules().filter(rule => !existing.has(rule.id)).map(rule => ({
    ...rule,
    slug: slugs.includes(rule.slug) ? uniqueRuleSlug(rule.id, slugs) : rule.slug,
  }));
});

/** Inserts editable regional exclusions ahead of the default grant and announcement. */
function addReleaseRules() {
  form.rules.unshift(...pendingReleaseRules.value);
}

/** Adds a rule applying to all cards and formats. */
function addRule() {
  const id = crypto.randomUUID();
  form.rules.push({ id, slug: uniqueRuleSlug(id, configuredRuleSlugs()), formats: [], cardIds: [], status: 'legal', payload: {} });
}

/** Adds an overall state rule that takes precedence over format rules. */
function addOverallRule() {
  const id = crypto.randomUUID();
  form.overallRules.push({ id, slug: uniqueRuleSlug(id, configuredRuleSlugs()), cardIds: [], status: 'unavailable', payload: {} });
}

/** Removes one rule without affecting the fixed fallback. */
function removeRule(id: string) {
  form.rules = form.rules.filter(rule => 'kind' in rule || rule.id !== id);
}

/** Removes one overall state rule. */
function removeOverallRule(id: string) {
  form.overallRules = form.overallRules.filter(rule => rule.id !== id);
}

/** Opens a confirmation dialog for one rule. */
function requestDelete(item: OrderedRule) {
  if (item.kind !== 'overall' && item.kind !== 'format') {
    return;
  }
  deleteTarget.value = { kind: item.kind, id: item.rule.id };
  deleteConfirmOpen.value = true;
}

/** Removes the confirmed rule from the unsaved configuration. */
function confirmDelete() {
  const target = deleteTarget.value;
  if (target?.kind === 'overall') {
    removeOverallRule(target.id);
  } else if (target) {
    removeRule(target.id);
  }
  cancelDelete();
}

/** Closes the confirmation dialog without deleting. */
function cancelDelete() {
  deleteConfirmOpen.value = false;
  deleteTarget.value = null;
}

/** Loads selectable values and the game's saved rules. */
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [data, savedExceptions, savedPrintRules, poolData] = await Promise.all([
      api.value.load(),
      props.game === 'magic' ? orpc.magic.legality.loadComparisonExceptions() : Promise.resolve([]),
      props.game === 'magic' ? orpc.magic.legality.loadPrintRules() : Promise.resolve([]),
      props.game === 'hearthstone' ? orpc.hearthstone.legality.loadClassificationPools() : Promise.resolve({ pools: [] }),
    ]);
    formats.value = data.formats;
    statuses.value = data.statuses;
    fields.value = data.fields;
    classificationPools.value = poolData.pools;
    form.formats = data.config.formats;
    savedFormats.value = [...data.config.formats];
    form.overallRules = data.config.overallRules;
    form.rules = data.config.rules;
    form.formatKeywords = data.config.formatKeywords ?? [];
    savedFormatKeywords.value = copyFormatKeywords(form.formatKeywords);
    saved.value = JSON.stringify(form);
    comparisonExceptions.value = savedExceptions;
    comparisonExceptionsSaved.value = JSON.stringify(savedExceptions);
    printRuleSlugs.value = savedPrintRules.map(rule => rule.slug);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法读取配置';
  } finally {
    loading.value = false;
  }
}

/** Saves the current ordered rules after server validation. */
async function save() {
  saving.value = true;
  error.value = '';
  try {
    assertUniqueRuleSlugs(configuredRuleSlugs());
    const value = await api.value.save({
      formats:        form.formats,
      overallRules:   form.overallRules,
      rules:          form.rules,
      formatKeywords: form.formatKeywords,
    });
    form.formatKeywords = value.formatKeywords ?? [];
    savedFormatKeywords.value = copyFormatKeywords(form.formatKeywords);
    saved.value = JSON.stringify(value);
    savedFormats.value = [...value.formats];
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法保存配置';
  } finally {
    saving.value = false;
  }
}

/** Recalculates with the unsaved form and discards older network replies. */
async function preview() {
  const version = ++previewVersion;
  result.value = null;
  previewError.value = '';
  if (!cardId.value) {
    previewing.value = false;
    return;
  }
  previewing.value = true;
  try {
    const value = await api.value.preview({
      cardId: cardId.value,
      config: {
        formats:        form.formats,
        overallRules:   form.overallRules,
        rules:          form.rules,
        formatKeywords: form.formatKeywords,
      },
    });
    if (version === previewVersion) {
      result.value = value;
    }
  } catch (cause) {
    if (version === previewVersion) {
      previewError.value = cause instanceof Error && [classificationPoolMissingMessage, derivationConditionMessage].includes(cause.message)
        ? cause.message
        : '无法完成试算，请检查当前规则后重试。';
    }
  } finally {
    if (version === previewVersion) {
      previewing.value = false;
    }
  }
}

watch([form, cardId, classificationPools, trialOpen], () => {
  if (trialOpen.value) {
    void preview();
  } else {
    previewVersion += 1;
    result.value = null;
    previewing.value = false;
  }
}, { deep: true });
const derivationWarningCardIds = computed(() => [
  ...(bulkReport.value?.missingDerivationRelations ?? []),
  ...(result.value?.missingDerivationRelations ?? []),
].flatMap(relation => [relation.sourceCardId, relation.targetCardId]));

watch([form, comparisonExceptions, derivationWarningCardIds, poolComparisonCardIds], async () => {
  const formatRules = form.rules.filter((rule): rule is Rule => !('kind' in rule));
  const ids = [...new Set([
    ...form.overallRules.flatMap(rule => conditionCardIds(rule.payload.condition)),
    ...formatRules.flatMap(rule => conditionCardIds(rule.payload.condition)),
    ...comparisonExceptions.value.flatMap(item => conditionCardIds(item.payload.condition)),
    ...derivationWarningCardIds.value,
    ...poolComparisonCardIds.value,
  ])];
  const missing = ids.filter(id => !cardNames.value[id] && !pendingCardNames.has(id));
  if (missing.length === 0) {
    return;
  }
  missing.forEach(id => pendingCardNames.add(id));
  try {
    const resolvedNames: Record<string, string> = {};
    for (let offset = 0; offset < missing.length; offset += cardNameResolutionBatchSize) {
      try {
        const resolved = await props.resolve(missing.slice(offset, offset + cardNameResolutionBatchSize));
        for (const card of resolved) {
          resolvedNames[card.cardId] = card.nameZh ?? card.nameEn ?? card.cardId;
        }
      } catch {
        // One failed lookup batch must not hide names resolved by the other batches.
      }
    }
    cardNames.value = { ...cardNames.value, ...resolvedNames };
  } catch {
    // Rule editing remains available when name lookup fails.
  } finally {
    missing.forEach(id => pendingCardNames.delete(id));
  }
}, { deep: true });
onMounted(() => {
  void load();
  void restoreBulkTask();
});
</script>
