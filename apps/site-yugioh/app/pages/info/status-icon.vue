<template>
  <StatusIconGuide game="yugioh" :statuses="statuses" :legality="legality" :card-updates="[]">
    <template #scores>
      <div v-for="group in scoreGroups" :key="group.name" class="mt-2">
        <div class="text-xs font-medium">{{ group.name }}</div>
        <ul class="mt-1 flex flex-wrap items-center gap-2">
          <li v-for="score in group.scores" :key="score" class="flex">
            <StatusIcon
              game="yugioh"
              status="score"
              :score="score"
              :score-scale="group.scale"
              :label="$t('statusGuide.scoreValue', { score })"
            />
          </li>
        </ul>
      </div>
    </template>
  </StatusIconGuide>
</template>

<script setup lang="ts">
import { genesysScale, restrictionIcons } from '~/utils/banlist';

definePageMeta({ layout: 'main' });

const scoreGroups = [
  { name: 'Genesys', scores: [0, ...genesysScale.map(stop => stop.points)], scale: genesysScale },
  { name: 'Trinity', scores: [0, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], scale: undefined },
];

const legality = Object.values(restrictionIcons);
const statuses = [...legality, 'unknown', 'format_birth', 'format_death'];
</script>
