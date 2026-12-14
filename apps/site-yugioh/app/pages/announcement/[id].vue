<template>
  <div class="mx-auto max-w-275 px-4 pt-6 pb-10 sm:pt-8">
    <NuxtLink to="/announcement" class="mb-4 inline-flex items-center gap-2 rounded-md text-sm font-medium text-white/80 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
      <UIcon name="lucide:arrow-left" class="size-4" aria-hidden="true" />
      返回公告列表
    </NuxtLink>

    <div v-if="pending" class="flex justify-center rounded-2xl bg-white py-16 dark:bg-gray-900" role="status">
      <UIcon name="lucide:loader-circle" class="size-6 animate-spin text-primary-500" aria-label="正在加载公告" />
    </div>

    <div v-else-if="!notice" class="rounded-2xl bg-white px-5 py-16 text-center text-gray-500 dark:bg-gray-900 dark:text-gray-400">
      未找到公告
    </div>

    <UCard v-else :ui="{ root: 'overflow-hidden rounded-2xl', body: 'p-0 sm:p-0' }">
      <header class="border-b border-gray-200 px-5 py-6 sm:px-8 sm:py-7 dark:border-gray-800">
        <div class="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-4 sm:grid-cols-[5rem_minmax(0,1fr)] sm:gap-6">
          <time :datetime="notice.date" :aria-label="notice.date" class="mt-1 flex flex-col items-center border-r border-gray-200 pr-3 tabular-nums sm:pr-5 dark:border-gray-800">
            <span class="text-3xl font-medium leading-none tracking-tight text-gray-700 sm:text-4xl dark:text-gray-200">{{ notice.date.slice(8, 10) }}</span>
            <span class="mt-2 text-[10px] font-medium text-gray-400 sm:text-xs dark:text-gray-500">{{ notice.date.slice(0, 7).replace('-', '.') }}</span>
          </time>
          <div class="min-w-0">
            <h1 class="text-xl leading-snug font-semibold tracking-tight wrap-anywhere text-gray-800 sm:text-2xl dark:text-gray-100">{{ notice.name }}</h1>
            <div class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span class="inline-flex rounded-md bg-blue-100 px-2 py-0.5 text-[11px] leading-4 font-medium text-blue-800 dark:bg-blue-900 dark:text-blue-200">{{ notice.sourceLabel }}</span>
              <UButton
                v-for="(link, index) in notice.link"
                :key="`${link.url}-${index}`"
                :to="link.url"
                target="_blank"
                color="neutral"
                variant="ghost"
                size="xs"
                trailing-icon="lucide:arrow-up-right"
              >{{ link.label?.trim() || '查看原文' }}</UButton>
            </div>
          </div>
        </div>
      </header>

      <div class="space-y-8 px-5 py-6 sm:px-8 sm:py-8">
        <section v-for="section in notice.sections" :key="section.format">
          <h2 class="mb-5 flex items-center gap-4 text-lg font-semibold tracking-tight text-gray-800 dark:text-gray-100">
            <span class="shrink-0">{{ section.name }}</span>
            <span class="h-px flex-1 bg-gray-100 dark:bg-gray-800" aria-hidden="true" />
            <time :datetime="notice.effectiveDate" class="text-xs font-medium text-muted">默认生效日 {{ notice.effectiveDate }}</time>
          </h2>
          <h3 class="mb-3 text-xs font-semibold tracking-wide text-gray-500 dark:text-gray-400">{{ section.format === 'trinity' ? '禁卡与积分变更' : notice.points ? '积分变更' : '禁限变更' }}</h3>
          <p v-if="!section.items.length" class="py-8 text-center text-sm text-muted">本期无变化</p>
          <AnnouncementEntries v-else announcement :format="section.format" :items="section.items" />
        </section>
        <details v-if="notice.mode === 'full' || notice.entries.length !== notice.sections[0]?.items.length">
          <summary class="mb-3 cursor-pointer font-semibold">{{ notice.sections[0]?.name }} {{ notice.mode === 'full' ? '完整卡表' : '公告条目' }}（{{ notice.entries.length }}）</summary>
          <AnnouncementEntries announcement :format="notice.format" :items="notice.entries" />
        </details>
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'main', title: '公告详情' });

const route = useRoute();
const locale = useGameLocale();
const path = computed(() => `/api/yugioh/announcements/${encodeURIComponent(String(route.params.id))}` as const);
const { data: notice, pending, error } = await useFetch(path, { query: { locale } });
if (error.value && error.value.statusCode !== 404) {
  throw createError(error.value);
}
if (import.meta.server && error.value?.statusCode === 404) {
  setResponseStatus(404);
}
useHead({ title: () => notice.value?.name });
</script>
