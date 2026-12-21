<template>
  <span class="whitespace-pre-line" :lang="lang"><template v-for="(segment, index) in segments" :key="index"><template v-if="segment.type === 'text'">{{ segment.text }}</template><EnergySymbol v-else :energy="segment.energy" variant="default" inline /></template></span>
</template>

<script setup lang="ts">
import { splitCardText } from '~/utils/card-symbol';

defineOptions({ name: 'CardText' });

const props = withDefaults(defineProps<{
  text:  string;
  lang?: string | null;
}>(), {
  lang: null,
});

const segments = computed(() => splitCardText(props.text));
</script>
