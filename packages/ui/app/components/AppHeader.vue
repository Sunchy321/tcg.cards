<template>
  <div>
    <UHeader
      class="bg-white/10 backdrop-blur-md border-b border-white/20"
      :title="title"
      :toggle="false"
      :ui="{
        left: 'lg:flex-none',
        center: 'flex flex-1',
        right: 'lg:flex-none'
      }"
    >
      <template #title>
        <Icon
          :name="appIcon"
          :size="32"
          class="text-white"
        />
        </template>

      <template v-if="titleType === 'input'">
          <UInput
            v-model="searchInput"
            class="ml-3 min-w-0 flex-1"
            size="xl"
            :aria-label="$t('searchBox.label')"
            :ui="{ base: 'font-semibold text-white bg-transparent ring-white focus:ring-white w-full' }"
            @keydown.enter="commitSearch"
          />
      </template>
      <span v-else class="ml-3 font-semibold text-white text-lg flex-1">{{ title }}</span>

      <template #right>
        <div class="flex items-center gap-2">
          <template
            v-for="p in params"
            :key="p.id"
          >
            <USelect
              v-if="p.type === 'select'"
              :model-value="(paramValues[p.id] as string | null) ?? undefined"
              :items="paramItems[p.id]"
              size="md"
              class="w-40"
              trailing-icon=""
              :ui="{ base: 'text-white bg-white/10 hover:bg-white/20 border-white/20 ring-white/20', content: 'min-w-fit' }"
              @update:model-value="p.onChange"
            />
            <UButton
              v-else-if="p.type === 'switch'"
              :icon="p.icon"
              :color="(paramValues[p.id] as boolean) ? 'success' : 'neutral'"
              :variant="(paramValues[p.id] as boolean) ? 'solid' : 'ghost'"
              size="md"
              :class="(paramValues[p.id] as boolean) ? 'text-white hover:opacity-90' : 'text-white hover:bg-white/20'"
              @click="p.onChange(!(paramValues[p.id] as boolean))"
            />
          </template>

          <UButton
            v-for="action in actionMeta"
            :key="action.id"
            :icon="action.icon"
            :aria-label="action.label"
            :title="action.label"
            color="neutral"
            variant="ghost"
            class="text-white hover:bg-white/20 hover:text-white"
            @click="getHandler(action.id)()"
          />

          <AppHeaderLocale
            v-if="appConfig.gameId && (appConfig.locales?.length ?? 0) > 1"
            ref="headerLocaleRef"
          />

          <UButton
            icon="lucide:settings"
            :to="hasSettings ? '/settings' : undefined"
            :disabled="!hasSettings"
            color="neutral"
            variant="ghost"
            class="text-white hover:bg-white/20 hover:text-white"
            :aria-label="$t('header.settings')"
          />

          <UColorModeButton class="text-white hover:bg-white/20 hover:text-white" />

          <slot name="right-end" />
        </div>
      </template>
    </UHeader>
    <div id="subheader-portal" class="sticky top-(--ui-header-height) z-40" />
  </div>
</template>

<script setup lang="ts">
const appConfig = useAppConfig();
const router = useRouter();
const route = useRoute();
const hasSettings = router.getRoutes().some(item => item.path === '/settings');
const title = useTitle();
const titleType = useTitleType();
const { getParams, paramItems, paramValues } = useParams();
const { getActions } = useActions();
const searchInput = useSearchInput();
const appIcon = appConfig.appIcon ?? 'i:logo';

const params = getParams();

const actionMeta = computed(() => route.meta.actions ?? []);

const actions = getActions();

const headerLocaleRef = useTemplateRef('headerLocaleRef');

const getHandler = (id: string) => {
  const action = actions.value.find(a => a.id === id);
  return action?.handler ?? (() => {});
};

// Opens the search page with the current keyword and card language.
const commitSearch = () => {
  router.push({
    path:  `/search`,
    query: { q: searchInput.value, lang: headerLocaleRef.value?.gameLocale },
  });
};
</script>
