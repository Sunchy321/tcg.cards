<template>
  <span class="whitespace-pre-line" :lang="lang">
    <template v-for="(segment, index) in segments" :key="index">
      <template v-if="segment.type === 'text'">{{ segment.text }}</template>
      <span v-else-if="segment.type === 'separator'" class="font-mono text-transparent tracking-[-1ch]">-</span>
      <EnergySymbol v-else-if="segment.type === 'symbol'" :energy="segment.energy" variant="default" inline />
      <span
        v-else-if="preview"
        class="pokemon-symbol pokemon-mark"
        :class="{ 'pokemon-mark--logo': context !== 'inline' }"
      >{{ segment.mark }}</span>
      <template v-else>{{ segment.mark }}</template>
    </template>
  </span>
</template>

<script setup lang="ts">
import { splitCardText, type MarkContext } from '~/utils/card-symbol';

defineOptions({ name: 'CardText' });

const props = withDefaults(defineProps<{
  text:     string;
  lang?:    string | null;
  context?: MarkContext;
}>(), {
  lang:    null,
  context: 'inline',
});

const preview = import.meta.dev;
const segments = computed(() => splitCardText(
  props.text,
  preview || props.context === 'inline' ? props.context : undefined,
));
</script>
