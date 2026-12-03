<template>
  <details class="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">
    <summary class="cursor-pointer font-medium text-highlighted">有 {{ relations.length }} 条派生关系缺少最新版本的卡牌</summary>
    <ul class="mt-2 max-h-48 space-y-1 overflow-auto text-muted">
      <li v-for="(relation, index) in relations" :key="index">
        {{ cardNames[relation.sourceCardId] ?? relation.sourceCardId }} →
        {{ cardNames[relation.targetCardId] ?? relation.targetCardId }} · {{ formatName(relation.formatId) }}
        <span class="text-warning">（{{ missingCards(relation) }}）</span>
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import type { MissingDerivationRelation } from '@tcg-cards/model/hearthstone/schema/legality';

defineProps<{
  relations:  MissingDerivationRelation[];
  formatName: (format: string | null) => string;
  cardNames:  Record<string, string>;
}>();

/** Describes which card or cards were missing from the current version. */
function missingCards(relation: MissingDerivationRelation): string {
  if (relation.missingSource && relation.missingTarget) {
    return '来源卡牌和衍生卡牌均缺失';
  }
  return relation.missingSource ? '缺少来源卡牌' : '缺少衍生卡牌';
}
</script>
