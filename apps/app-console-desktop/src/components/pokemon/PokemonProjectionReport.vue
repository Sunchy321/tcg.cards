<template>
  <div class="space-y-4">
    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div
        v-for="metric in metrics"
        :key="metric.label"
        class="rounded-lg border border-default p-3"
      >
        <div class="text-xs text-muted">{{ metric.label }}</div>
        <div class="mt-1 text-xl font-semibold tabular-nums">{{ metric.value }}</div>
      </div>
    </div>

    <div v-if="(result.drift?.total ?? 0) > 0" class="space-y-3">
      <UAlert
        color="error"
        variant="soft"
        icon="i-lucide-shield-alert"
        :description="result.dryRun
          ? '以下身份变化会阻止正式执行，请先确认相关变化后再正式投影。'
          : '检测到需要人工确认的身份变化，正式投影已停止，未修改已有资料。'"
      />
      <div
        v-for="group in result.drift?.groups ?? []"
        :key="group.type"
        class="rounded-lg border border-default p-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium">{{ driftLabel(group.type) }}</span>
          <UBadge :label="`${group.total} 项`" color="error" variant="soft" size="xs" />
        </div>
        <ul v-if="group.samples.length > 0" class="mt-2 space-y-1 text-xs text-muted">
          <li
            v-for="(sample, index) in group.samples"
            :key="`${group.type}:${sample.cardId ?? ''}:${index}`"
            class="flex flex-wrap gap-x-2 gap-y-0.5"
          >
            <span v-if="sample.cardId" class="text-default">卡牌 {{ sample.cardId }}</span>
            <span v-if="sample.cardId">·</span>
            <span>{{ sample.message }}</span>
          </li>
        </ul>
      </div>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-default text-left text-xs text-muted">
            <th class="px-3 py-2 font-normal">资料</th>
            <th class="px-3 py-2 text-right font-normal">新增</th>
            <th class="px-3 py-2 text-right font-normal">更新</th>
            <th class="px-3 py-2 text-right font-normal">移除</th>
            <th class="px-3 py-2 text-right font-normal">未变化</th>
          </tr>
        </thead>
        <tbody>
          <tr class="border-b border-default last:border-b-0">
            <td class="px-3 py-2 font-medium">卡牌</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.cards.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.cards.updated }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.cards.deleted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.cards.unchanged }}</td>
          </tr>
          <tr class="border-b border-default">
            <td class="px-3 py-2 font-medium">语言文本</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.localizations.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.localizations.updated }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.localizations.deleted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.localizations.unchanged }}</td>
          </tr>
          <tr>
            <td class="px-3 py-2 font-medium">印刷版本</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.prints?.inserted ?? 0 }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.prints?.updated ?? 0 }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.prints?.deleted ?? 0 }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.prints?.unchanged ?? 0 }}</td>
          </tr>
          <tr class="border-b border-default">
            <td class="px-3 py-2 font-medium">系列</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.sets.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.sets.updated }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.sets.deleted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.sets.unchanged }}</td>
          </tr>
          <tr class="border-b border-default">
            <td class="px-3 py-2 font-medium">系列名称</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.setLocalizations.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.setLocalizations.updated }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.setLocalizations.deleted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.setLocalizations.unchanged }}</td>
          </tr>
          <tr class="border-b border-default">
            <td class="px-3 py-2 font-medium">物种</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.species.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.species.updated }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.species.deleted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.species.unchanged }}</td>
          </tr>
          <tr class="border-b border-default">
            <td class="px-3 py-2 font-medium">形态</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesForms.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesForms.updated }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesForms.deleted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesForms.unchanged }}</td>
          </tr>
          <tr>
            <td class="px-3 py-2 font-medium">物种名称</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesLocalizations.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesLocalizations.updated }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesLocalizations.deleted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ result.speciesLocalizations.unchanged }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="(result.conflicts?.total ?? 0) > 0" class="space-y-3">
      <div class="text-sm font-medium">多语言规则冲突</div>
      <div
        v-for="group in result.conflicts?.groups ?? []"
        :key="group.field"
        class="rounded-lg border border-default p-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium">{{ conflictLabel(group.field) }}</span>
          <UBadge :label="`${group.total} 条`" color="warning" variant="soft" size="xs" />
        </div>
        <ul v-if="group.samples.length > 0" class="mt-2 space-y-1 text-xs text-muted">
          <li
            v-for="(sample, index) in group.samples"
            :key="`${group.field}:${sample.cardId}:${index}`"
            class="flex flex-wrap gap-x-2 gap-y-0.5"
          >
            <span class="text-default">卡牌 {{ sample.cardId }}</span>
            <span>·</span>
            <span>{{ sample.message }}</span>
          </li>
        </ul>
      </div>
    </div>

    <div v-if="result.warnings.length > 0" class="space-y-3">
      <div class="text-sm font-medium">数据提示</div>
      <div
        v-for="group in result.warnings"
        :key="group.type"
        class="rounded-lg border border-default p-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium">{{ warningLabel(group.type) }}</span>
          <UBadge :label="`${group.total} 条`" color="warning" variant="soft" size="xs" />
        </div>
        <ul v-if="group.samples.length > 0" class="mt-2 space-y-1 text-xs text-muted">
          <li
            v-for="(sample, index) in group.samples"
            :key="`${group.type}:${index}`"
            class="flex flex-wrap gap-x-2 gap-y-0.5"
          >
            <span class="text-default">来源记录 {{ sample.recordId }}</span>
            <span>·</span>
            <span>{{ sample.message }}</span>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { PokemonProjectionResult } from '@tcg-cards/model/pokemon/projection';
import {
  pokemonProjectionConflictLabel as conflictLabel,
  pokemonProjectionDriftLabel as driftLabel,
  pokemonProjectionWarningLabel as warningLabel,
} from '~/utils/pokemon-projection';

const props = defineProps<{
  result: PokemonProjectionResult;
}>();

const metrics = computed(() => [
  { label: '来源卡牌', value: props.result.sourceCards },
  { label: '卡牌身份', value: props.result.identities.total },
  { label: '新增身份', value: props.result.identities.allocated },
  { label: '沿用身份', value: props.result.identities.retained },
  { label: '印刷版本', value: props.result.prints ? countTotal(props.result.prints) : 0 },
  { label: '系列', value: countTotal(props.result.sets) },
  { label: '物种', value: countTotal(props.result.species) },
  { label: '形态', value: countTotal(props.result.speciesForms) },
]);

/** Returns the total number of resulting rows for one change group. */
function countTotal(counts: { inserted: number, updated: number, unchanged: number }): number {
  return counts.inserted + counts.updated + counts.unchanged;
}
</script>
