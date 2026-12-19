<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between">
        <span class="font-medium">投影历史</span>
        <UButton
          label="刷新"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="ghost"
          :loading="props.loading"
          @click="emit('refresh')"
        />
      </div>
    </template>

    <UAlert
      v-if="props.error"
      color="error"
      variant="soft"
      icon="i-lucide-circle-alert"
      :description="props.error"
    />

    <div v-if="props.loading && props.tasks.length === 0" class="flex justify-center py-8">
      <UIcon name="i-lucide-loader-2" class="size-5 animate-spin text-muted" />
    </div>
    <div v-else-if="props.tasks.length === 0" class="py-8 text-center text-sm text-muted">
      暂无投影记录
    </div>
    <div v-else class="space-y-2">
      <div
        v-for="task in props.tasks"
        :key="task.taskRunId"
        class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border p-3"
        :class="task.taskRunId === props.selectedTaskRunId ? 'border-primary/60 bg-primary/5' : 'border-default'"
      >
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="text-sm font-medium">{{ formatImportTime(task.finishedAt, '时间未知') }}</span>
          <UBadge
            :label="modeLabel(task.dryRun)"
            :color="modeColor(task.dryRun)"
            variant="soft"
            size="xs"
          />
          <UBadge
            :label="statusLabel(task.status)"
            :color="statusColor(task.status)"
            variant="soft"
            size="xs"
          />
        </div>
        <div v-if="task.result" class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <span>卡牌 {{ changeSummary(task.result.cards) }}</span>
          <span>语言文本 {{ changeSummary(task.result.localizations) }}</span>
          <span v-if="task.result.prints">印刷版本 {{ changeSummary(task.result.prints) }}</span>
          <span v-if="(task.result.conflicts?.total ?? 0) > 0">规则冲突 {{ task.result.conflicts.total }}</span>
          <span v-if="(task.result.drift?.total ?? 0) > 0">身份变化 {{ task.result.drift.total }}</span>
          <span>系列 {{ changeSummary(task.result.sets) }}</span>
          <span>物种 {{ changeSummary(task.result.species) }}</span>
          <span>形态 {{ changeSummary(task.result.speciesForms) }}</span>
        </div>
        <div class="ml-auto flex items-center gap-3">
          <span class="text-xs text-muted tabular-nums">总耗时 {{ formatDuration(task.totalMs) }}</span>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            :label="task.taskRunId === props.selectedTaskRunId ? '当前查看' : '查看结果'"
            :disabled="task.taskRunId === props.selectedTaskRunId"
            @click="emit('select', task.taskRunId)"
          />
        </div>
      </div>
    </div>
  </UCard>
</template>

<script setup lang="ts">
import type { PokemonProjectionHistoryTask } from '@tcg-cards/model/pokemon/projection';
import { formatDuration, formatImportTime } from '~/utils/cardcorpus-import';
import {
  pokemonProjectionChangeSummary as changeSummary,
  pokemonProjectionModeColor as modeColor,
  pokemonProjectionModeLabel as modeLabel,
  pokemonProjectionStatusColor as statusColor,
  pokemonProjectionStatusLabel as statusLabel,
} from '~/utils/pokemon-projection';

const props = defineProps<{
  tasks:             PokemonProjectionHistoryTask[];
  loading:           boolean;
  error:             string;
  selectedTaskRunId: string | null;
}>();

const emit = defineEmits<{
  refresh: [];
  select:  [taskRunId: string];
}>();
</script>
