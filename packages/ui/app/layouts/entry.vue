<template>
  <MainLayout>
    <div class="flex items-center mt-60 justify-center">
      <slot name="input">
        <UInput
          v-model="searchInput"
          :disabled="!hasSearch"
          class="entry-search w-[90%] overflow-hidden rounded-md md:w-[75%]"
          size="xl"
          :aria-label="$t('searchBox.label')"
          @keydown.enter="doSearch"
        >
          <template #trailing>
            <UButton
              icon="lucide:search"
              :disabled="!hasSearch"
              variant="ghost"
              color="neutral"
              size="sm"
              :aria-label="$t('searchBox.label')"
              @click="doSearch"
            />
          </template>
        </UInput>
      </slot>
    </div>

    <div class="flex-1 container w-[90%] md:w-[75%] mx-auto px-4">
      <slot />
    </div>
  </MainLayout>
</template>

<script setup lang="ts">
import MainLayout from './main.vue';

const router = useRouter();
const hasSearch = router.getRoutes().some(item => item.path === '/search');
const searchInput = useSearchInput();

// Runs a search when the shared entry input contains a query.
const doSearch = () => {
  const q = searchInput.value.trim();
  if (!q) return;

  router.push({ path: `/search`, query: { q } });
};
</script>

<style>
@reference "tailwindcss";

.entry-search {
  border: 1px solid var(--color-entry-search-ring);
  background: var(--color-entry-search-bg, #fff);
  box-shadow: 0 20px 60px var(--color-entry-search-shadow, rgb(0 0 0 / 0.3));
  color: var(--color-entry-search-text, #000);
}

.entry-search input {
  background: var(--color-entry-search-bg, var(--ui-bg));
  color: var(--color-entry-search-text, var(--ui-text-highlighted));
}

.entry-search input:focus {
  --tw-ring-color: var(--color-entry-search-focus-ring, var(--ui-primary));
}

.entry-link {
  @apply flex w-full appearance-none items-center gap-3 rounded-lg bg-white/10 px-1 py-1 text-white ring-1 ring-white/10 transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white;
  color-scheme: only light;
}
</style>
