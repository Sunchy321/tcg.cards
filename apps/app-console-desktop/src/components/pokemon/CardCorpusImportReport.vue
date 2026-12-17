<template>
  <div class="space-y-4">
    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-default text-left text-xs text-muted">
            <th class="px-3 py-2 font-normal">资料</th>
            <th class="px-3 py-2 font-normal">状态</th>
            <th class="px-3 py-2 text-right font-normal">新增</th>
            <th class="px-3 py-2 text-right font-normal">更新</th>
            <th class="px-3 py-2 text-right font-normal">移除</th>
            <th class="px-3 py-2 text-right font-normal">未变化</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="table in tables" :key="table.table" class="border-b border-default last:border-b-0">
            <td class="px-3 py-2">
              <span class="font-medium">{{ table.label }}</span>
            </td>
            <td class="px-3 py-2">
              <UBadge
                :label="statusLabel(table.status)"
                :color="statusColor(table.status)"
                variant="soft"
                size="xs"
              />
            </td>
            <td class="px-3 py-2 text-right tabular-nums">{{ table.counts.inserted }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ table.counts.updated }}</td>
            <td
              class="px-3 py-2 text-right tabular-nums"
              :class="table.counts.deleted > 0 ? 'bg-warning/10 font-semibold text-warning' : ''"
            >
              {{ table.counts.deleted }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">{{ table.counts.unchanged }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="failedTables.length > 0"
      class="space-y-1 rounded-lg border border-error/30 bg-error/5 p-3 text-sm text-error"
    >
      <div v-for="table in failedTables" :key="table.table">
        {{ table.label }}：{{ table.error ?? '执行失败' }}
      </div>
    </div>

    <div v-if="diagnosticTables.length > 0" class="space-y-3">
      <div class="text-sm font-medium">数据提示</div>
      <div
        v-for="table in diagnosticTables"
        :key="table.table"
        class="rounded-lg border border-default p-3"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium">{{ table.label }}</span>
          <UBadge
            v-for="group in table.diagnostics"
            :key="group.type"
            :label="`${diagnosticLabel(group.type)} ${group.total} 条`"
            color="warning"
            variant="soft"
            size="xs"
          />
        </div>
        <div v-for="group in table.diagnostics" :key="group.type" class="mt-2 space-y-1">
          <div class="text-xs text-muted">
            {{ diagnosticLabel(group.type) }}：共 {{ group.total }} 条<template v-if="group.samples.length < group.total">，仅显示前 {{ group.samples.length }} 条</template>
          </div>
          <ul class="space-y-1 text-xs">
            <li
              v-for="(sample, index) in group.samples"
              :key="`${group.type}:${index}`"
              class="flex flex-wrap gap-x-2 gap-y-0.5"
            >
              <span class="break-all font-mono text-muted">{{ sample.file }}</span>
              <span class="text-muted">·</span>
              <span class="break-all font-mono">{{ sample.recordId }}</span>
              <span class="text-muted">—</span>
              <span class="break-words">{{ sample.reason }}</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { CardCorpusImportHistoryTask } from '@tcg-cards/model/pokemon/cardcorpus-import';
import {
  cardCorpusDiagnosticLabel,
  cardCorpusResultStatusColor,
  cardCorpusResultStatusLabel,
  sortCardCorpusImportTables,
} from '~/utils/cardcorpus-import';

const props = defineProps<{
  task: CardCorpusImportHistoryTask;
}>();

const tables = computed(() => sortCardCorpusImportTables(props.task.tables));
const failedTables = computed(() => tables.value.filter(table => table.error != null));
const diagnosticTables = computed(() => tables.value.filter(table => table.diagnostics.length > 0));
const statusLabel = cardCorpusResultStatusLabel;
const statusColor = cardCorpusResultStatusColor;
const diagnosticLabel = cardCorpusDiagnosticLabel;
</script>
