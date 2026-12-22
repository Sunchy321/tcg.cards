<template>
  <div class="grid grid-cols-3 gap-4 mt-8">
    <div
      v-for="entry in entries"
      :key="entry.label"
      class="flex flex-col gap-2 justify-start items-center"
    >
      <NuxtLink
        v-if="'to' in entry && entry.to"
        :to="entry.to"
        class="entry-link"
      >
        <UIcon :name="entry.icon" class="text-md shrink-0" />
        <span>{{ $t(entry.label) }}</span>
      </NuxtLink>
      <button
        v-else
        type="button"
        disabled
        class="entry-link"
      >
        <UIcon :name="entry.icon" class="text-md shrink-0" />
        <span>{{ $t(entry.label) }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
const { setActions } = useActions();
const actionMeta = getPokemonActionMeta();
const actions = usePokemonActions();

definePageMeta({
  layout:  'entry',
  actions: [actionMeta.random],
});

setActions([actions.random]);

const { t } = useI18n();
useTitle(() => t('pokemon.$self'));

const entries = [
  { icon: 'lucide:sliders-horizontal', label: 'pokemon.advanced', to: '/search?advanced=1' },
  { icon: 'lucide:library', label: 'pokemon.sets' },
  { icon: 'lucide:megaphone', label: 'pokemon.news' },
];
</script>
