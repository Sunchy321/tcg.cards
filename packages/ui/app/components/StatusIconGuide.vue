<template>
  <UCard class="w-full" :aria-label="$t('statusGuide.title')">
    <div class="space-y-6">
      <section v-for="(groupStatuses, group) in groups" :key="group" :aria-labelledby="`status-guide-${group}`">
        <h2 :id="`status-guide-${group}`" class="mb-3 text-lg font-semibold">
          {{ $t(`statusGuide.groups.${group}`) }}
        </h2>
        <dl class="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
          <div v-for="status in groupStatuses" :key="status" class="rounded-md border border-default p-3">
            <dt class="flex items-center gap-2 font-semibold">
              <StatusIcon :game="game" :status="status" />
              {{ $t(`${statusKey(status)}.name`) }}
            </dt>
            <dd class="mt-1 text-sm leading-relaxed text-muted">
              {{ $t(`${statusKey(status)}.description`) }}
              <slot v-if="status === 'score'" name="scores">
                <ul class="mt-2 flex flex-wrap items-center gap-2">
                  <li v-for="score in 10" :key="score" class="flex">
                    <StatusIcon :game="game" status="score" :score="score" :label="$t('statusGuide.scoreValue', { score })" />
                  </li>
                </ul>
              </slot>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </UCard>
</template>

<script setup lang="ts">
import { statusTones } from '../utils/status-colors';
import { yugiohCopyLimits } from '../utils/status-digits';

const props = defineProps<{
  game?:       string;
  statuses:    readonly string[];
  legality:    readonly string[];
  cardUpdates: readonly string[];
}>();

/** Copy limits have game-specific names and deck construction rules. */
function statusKey(status: string) {
  return props.game === 'yugioh' && yugiohCopyLimits.has(status)
    ? `statusGuide.yugioh.${status}`
    : `statusGuide.statuses.${status}`;
}

const groups = computed(() => {
  const visible: readonly string[] = props.game === 'yugioh'
    ? props.statuses
    : Object.keys(statusTones).filter(status => props.statuses.includes(status));
  const legality = new Set(props.legality);
  const cardUpdates = new Set(props.cardUpdates);

  // Unknown is the generic fallback for every status, including card updates.
  cardUpdates.delete('unknown');

  const sections = {
    legality:    visible.filter(status => legality.has(status)),
    cardUpdates: visible.filter(status => !legality.has(status) && cardUpdates.has(status)),
    other:       visible.filter(status => !legality.has(status) && !cardUpdates.has(status)),
  };

  return Object.fromEntries(Object.entries(sections).filter(([, statuses]) => statuses.length > 0));
});

const { t } = useI18n();

useTitle(() => t('statusGuide.title'));
</script>
