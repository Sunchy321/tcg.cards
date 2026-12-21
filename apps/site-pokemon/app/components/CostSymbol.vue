<template>
  <EnergySymbol
    v-if="resolved?.type === 'energy'"
    :energy="resolved.energy"
    variant="orb"
  />
  <span
    v-else-if="resolved?.type === 'plus'"
    class="pokemon-cost-plus"
  >+</span>
  <span v-else-if="resolved?.type === 'text'">{{ resolved.text }}</span>
</template>

<script setup lang="ts">
import { resolveCostSymbol, type CostSymbol } from '~/utils/card-symbol';

defineOptions({ name: 'CostSymbol' });

const props = defineProps<{
  /** One raw attack cost token from card data. */
  token: string;
}>();

const resolved = computed<CostSymbol | null>(() => resolveCostSymbol(props.token));
</script>
