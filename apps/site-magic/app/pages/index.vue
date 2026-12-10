<template>
  <div class="grid grid-cols-3 gap-4 mt-8">
    <!-- Left column: Advanced search -->
    <div class="flex flex-col gap-2 justify-start items-center">
      <NuxtLink
        to="/search/advanced"
        class="entry-link"
      >
        <UIcon name="lucide:sliders-horizontal" class="text-md shrink-0" />
        <span>{{ $t('magic.search.advanced.$self') }}</span>
      </NuxtLink>
    </div>
    <div class="flex flex-col gap-2 justify-start items-center">
      <NuxtLink
        to="/format/standard"
        class="entry-link"
      >
        <UIcon name="lucide:layout-list" class="text-md shrink-0" />
        <span>{{ $t('magic.format.$self') }}</span>
      </NuxtLink>
      <NuxtLink
        to="/set"
        class="entry-link"
      >
        <UIcon name="lucide:library" class="text-md shrink-0" />
        <span>{{ $t('magic.set.$self') }}</span>
      </NuxtLink>
    </div>
    <div class="flex flex-col gap-2 justify-start items-center">
       <NuxtLink
        to="/announcement"
        class="entry-link"
      >
        <UIcon name="lucide:megaphone" class="text-md shrink-0" />
        <span>{{ $t('magic.announcement.$self') }}</span>
      </NuxtLink>
      <NuxtLink
        to="/document/comprehensive-rules"
        class="entry-link"
      >
        <UIcon name="lucide:book" class="text-md shrink-0" />
        <span>{{ $t('magic.rule.$self') }}</span>
      </NuxtLink>
    </div>
  </div>
</template>

<script setup lang="ts">
const { setActions } = useActions();
const actionMeta = getMagicActionMeta();
const actions = useMagicActions();

definePageMeta({
  layout:  'entry',
  title:   'Magic: the Gathering',
  actions: [actionMeta.random],
});

const { t } = useI18n();

useTitle(t('magic.$self'));

setActions([actions.random]);
</script>
