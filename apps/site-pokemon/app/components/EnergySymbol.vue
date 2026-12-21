<template>
  <span
    v-if="info"
    class="pokemon-symbol"
    :class="[
      `pokemon-symbol--${variant}`,
      { 'pokemon-symbol--inline': inline },
    ]"
    role="img"
    :aria-label="label"
    :title="label"
  >{{ info.token }}</span>
  <span v-else>{{ energy }}</span>
</template>

<script setup lang="ts">
import { findEnergySymbol, type EnergySymbolInfo } from '~/utils/card-symbol';

const props = withDefaults(defineProps<{
  /** Energy name or Sigilora single-letter code. */
  energy:   string;
  variant?: 'orb' | 'default';
  inline?:  boolean;
}>(), {
  variant: 'orb',
  inline:  false,
});

const { t, te } = useI18n();

const info = computed<EnergySymbolInfo | null>(() => findEnergySymbol(props.energy));

const label = computed(() => {
  if (!info.value) return props.energy;
  const key = `pokemon.energy.${info.value.name.toLowerCase()}`;
  return te(key) ? t(key) : info.value.name;
});
</script>
