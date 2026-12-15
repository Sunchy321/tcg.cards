<template>
  <div class="container mx-auto">
    <div v-if="card" class="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <UCard class="lg:col-span-3">
        <img
          v-if="imageUrl && failedImage !== imageUrl"
          :src="imageUrl"
          :alt="name"
          class="mx-auto h-auto w-full max-w-72 rounded-md"
          @error="failedImage = imageUrl"
        >
        <div v-else class="mx-auto flex aspect-59/86 w-full max-w-72 flex-col items-center justify-center gap-2 rounded-md bg-elevated px-4 text-center text-sm text-muted">
          <UIcon name="lucide:image-off" class="size-7" />
          <span>暂无卡图</span>
        </div>
        <div v-if="officialLink || ygocdbLink || ygoprodeckLink || jsonCardLink" class="mt-4 space-y-2">
          <UButton
            v-if="officialLink"
            class="w-full"
            variant="outline"
            :to="officialLink"
            target="_blank"
            rel="noopener noreferrer"
          >
            <template #leading>
              <UIcon name="i-simple-icons-konami" class="size-4" />
            </template>
            官方数据库
          </UButton>
          <UButton
            v-if="ygocdbLink"
            class="w-full"
            variant="outline"
            :to="ygocdbLink"
            target="_blank"
            rel="noopener noreferrer"
          >
            <template #leading>
              <UIcon name="lucide:book-open" class="size-4" />
            </template>
            YGOCDB
          </UButton>
          <UButton
            v-if="ygoprodeckLink"
            class="w-full"
            variant="outline"
            :to="ygoprodeckLink"
            target="_blank"
            rel="noopener noreferrer"
          >
            <template #leading>
              <UIcon name="lucide:database" class="size-4" />
            </template>
            YGOPRODeck
          </UButton>
          <UButton
            v-if="jsonCardLink"
            class="w-full"
            size="sm"
            variant="outline"
            :to="jsonCardLink"
            target="_blank"
            rel="noopener noreferrer"
            icon="lucide:braces"
          >
            Card JSON
          </UButton>
        </div>
      </UCard>

      <UCard class="lg:col-span-6">
        <div class="space-y-5">
          <div>
            <div class="flex items-start justify-between gap-3">
              <h1 class="min-w-0 text-3xl font-bold" :lang="contentLang">{{ name }}</h1>
              <img
                v-if="attributeInfo"
                :src="attributeInfo.src"
                :alt="attributeInfo.label"
                :title="attributeInfo.label"
                class="size-8 shrink-0 object-contain"
              >
            </div>
            <p v-if="cardClassification" :lang="contentLang" class="mt-2 text-muted">{{ cardClassification }}</p>
            <p v-if="fallbackLocale" class="mt-2 text-sm text-muted">
              当前显示{{ $t(`locale.${fallbackLocale}`) }}卡文
            </p>
          </div>

          <dl v-if="stats.length || card.password" class="flex flex-wrap gap-x-6 gap-y-3 rounded-md bg-elevated px-4 py-3 text-sm">
            <div v-for="{ label, value } in stats" :key="label">
              <dt class="text-muted">{{ label }}</dt>
              <dd class="mt-1 flex items-center gap-2 font-semibold tabular-nums">
                <span>{{ value }}</span>
                <div
                  v-if="label === '连接值' && linkArrowDirections.length"
                  role="img"
                  :aria-label="`连接箭头：${linkArrowDescription}`"
                  class="grid grid-cols-[repeat(3,1rem)] grid-rows-[repeat(3,1rem)] text-base leading-none [grid-template-areas:'leftUp_up_rightUp'_'left_center_right'_'leftDown_down_rightDown']"
                >
                  <span
                    v-for="arrow in linkArrowSlots"
                    :key="arrow.direction"
                    :style="{ gridArea: arrow.area }"
                    class="flex items-center justify-center"
                    :class="linkArrowDirections.includes(arrow.direction) ? 'text-primary' : 'text-muted opacity-20'"
                  >{{ arrow.glyph }}</span>
                </div>
              </dd>
            </div>
            <div v-if="card.password">
              <dt class="text-muted">卡片密码</dt>
              <dd class="mt-1 font-mono font-semibold">{{ card.password }}</dd>
            </div>
          </dl>

          <section v-if="card.pendulumText">
            <h2 class="mb-2 font-semibold">灵摆效果</h2>
            <p :lang="contentLang" class="whitespace-pre-line rounded-md border-l-2 border-primary bg-elevated p-4 leading-relaxed">{{ card.pendulumText }}</p>
          </section>
          <p
            v-if="card.text"
            :lang="contentLang"
            class="whitespace-pre-line rounded-md border-l-2 border-primary bg-elevated p-4 leading-relaxed"
          >{{ card.text }}</p>
          <p v-if="!card.text && !card.pendulumText" class="text-sm text-muted">暂无卡文</p>

          <section v-if="legalityRows.length" aria-labelledby="card-legality-title">
            <h2 id="card-legality-title" class="mb-2 font-semibold">{{ t('yugioh.detail.formatLegality') }}</h2>
            <div class="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
              <div
                v-for="entry in legalityRows"
                :key="entry.formatId"
                class="flex items-center justify-between gap-2"
              >
                <NuxtLink
                  v-if="entry.formatId !== 'all-formats'"
                  :to="'/format/' + entry.formatId"
                  class="min-w-0 truncate text-muted hover:underline"
                >{{ entry.formatLabel }}</NuxtLink>
                <span v-else class="min-w-0 truncate text-muted">{{ entry.formatLabel }}</span>
                <span
                  class="inline-flex w-32 shrink-0 flex-row-reverse items-center justify-start gap-1 whitespace-nowrap text-right scheme-light dark:scheme-dark"
                  :style="{ color: entry.color }"
                >
                  <StatusIcon
                    game="yugioh"
                    :status="entry.display.icon"
                    :score="entry.display.score"
                    :score-scale="entry.display.scale"
                  />
                  <span>{{ entry.display.label }}</span>
                </span>
              </div>
            </div>
          </section>
        </div>
      </UCard>

      <aside class="lg:col-span-3">
        <div class="lg:sticky lg:top-24">
          <UCard
            class="overflow-hidden"
            :ui="{
              body:   'p-3 sm:p-4 sm:py-3',
              header: 'bg-slate-800 px-3 py-1.5 text-slate-50 sm:px-4 sm:py-1.5',
            }"
          >
            <template #header>
              <div class="flex items-center gap-2.5">
                <UIcon name="i:yugioh-logo" class="size-5 shrink-0 text-white" aria-hidden="true" />
                <p class="text-xs text-slate-300">
                  #{{ card.password ?? card.id }} · {{ t('yugioh.detail.cardLanguage') }} · {{ localeLabel(displayedLocale) }}
                </p>
              </div>
            </template>

            <div class="space-y-4">
              <div class="space-y-1 border-b border-default pb-4">
                <div
                  role="group"
                  :aria-label="t('yugioh.detail.cardLanguage')"
                  class="flex flex-wrap gap-1"
                >
                  <button
                    v-for="option in card.localizationOptions"
                    :key="option.locale"
                    type="button"
                    class="flex cursor-pointer gap-1 transition-opacity"
                    :class="displayedLocale === option.locale ? 'opacity-100 hover:opacity-70' : 'opacity-50 hover:opacity-80'"
                    :aria-label="localeLabel(option.locale)"
                    :aria-pressed="displayedLocale === option.locale"
                    :title="localeLabel(option.locale)"
                    @click="changeLocale(option.locale)"
                  >
                    <span class="rounded bg-gray-100 px-1 font-mono text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                      {{ option.locale }}
                    </span>
                  </button>
                </div>

                <div
                  v-if="availableSources.length"
                  role="group"
                  :aria-label="t('yugioh.detail.translationSource')"
                  class="flex flex-wrap gap-1"
                >
                  <button
                    v-for="source in availableSources"
                    :key="source || 'standard'"
                    type="button"
                    class="rounded bg-indigo-100 px-1 font-mono text-xs text-indigo-700 transition-opacity dark:bg-indigo-950/60 dark:text-indigo-300"
                    :class="activeSource === source ? 'opacity-100 hover:opacity-70' : 'opacity-50 hover:opacity-80'"
                    :aria-label="sourceLabel(source)"
                    :aria-pressed="activeSource === source"
                    @click="changeSource(source)"
                  >
                    {{ source || 'std' }}
                  </button>
                </div>
              </div>
            </div>
          </UCard>

          <UCard v-if="card.history.length" class="mt-4 overflow-hidden" :ui="{ body: 'p-3 sm:p-4 sm:py-3' }">
            <div class="-mx-3 mb-2 border-b border-default px-3 pb-2 sm:-mx-4 sm:px-4">
              <h2 class="flex items-center gap-2 text-base font-semibold">
                <UIcon name="lucide:list-plus" class="size-5 shrink-0" aria-hidden="true" />
                {{ t('yugioh.detail.changeHistory') }}
              </h2>
            </div>
            <ul class="grid grid-cols-[max-content_minmax(0,1fr)_max-content] gap-x-2.5 gap-y-1 text-base/5">
              <li
                v-for="change in historyEntries"
                :key="change.formatId + change.announcementId + change.effectiveDate"
                class="col-span-3 grid grid-cols-subgrid items-center"
              >
                <UTooltip :text="change.label">
                  <span class="inline-flex items-center gap-1" role="img" :aria-label="change.label">
                    <StatusIcon game="yugioh" :status="change.before.icon" :score="change.before.score" :score-scale="change.before.scale" />
                    <UIcon name="lucide:arrow-right" class="size-3.5 text-muted" aria-hidden="true" />
                    <StatusIcon game="yugioh" :status="change.after.icon" :score="change.after.score" :score-scale="change.after.scale" />
                  </span>
                </UTooltip>
                <NuxtLink :to="'/format/' + change.formatId" class="min-w-0 text-muted wrap-anywhere hover:underline">
                  {{ change.formatName }}
                </NuxtLink>
                <UTooltip :text="change.title" :ui="{ content: 'h-auto max-w-xs py-1', text: 'whitespace-normal' }">
                  <NuxtLink
                    :to="'/announcement/' + change.announcementId"
                    target="_blank"
                    rel="noopener"
                    :aria-label="change.effectiveDate + ' · ' + change.title"
                    class="inline-flex rounded-sm focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <UBadge size="sm" color="neutral" variant="subtle" class="whitespace-nowrap tabular-nums hover:ring-1 hover:ring-current">
                      <time :datetime="change.effectiveDate">{{ change.effectiveDate }}</time>
                    </UBadge>
                  </NuxtLink>
                </UTooltip>
              </li>
            </ul>
          </UCard>
        </div>
      </aside>
    </div>

    <PlaceholderPage
      v-else-if="error"
      :title="error.statusCode === 404 ? '找不到这张卡牌' : '暂时无法查看卡牌'"
      :description="error.statusCode === 404 ? undefined : '请稍后重试。'"
      icon="lucide:layers"
      back-to="/search"
      back-label="返回卡牌搜索"
    />
    <UCard v-else aria-busy="true">
      <USkeleton class="h-8 w-48" />
      <USkeleton class="mt-4 h-24 w-full" />
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { displayRestriction } from '~/utils/banlist';
import { legalityEntries } from '~/utils/legality';
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';
import { statusCopyLimit } from '@tcg-cards/ui/app/utils/status-digits';
import type { YugiohConfig, YugiohLocale } from '@tcg-cards/model/user-config';
import { yugiohDefaultSourceOrders, yugiohLocale } from '@tcg-cards/model/user-config';

const randomAction = getYugiohRandomAction();

definePageMeta({
  layout:    'main',
  titleType: 'input',
  title:     '卡牌详情',
  actions:   [randomAction],
});

const { setActions } = useActions();
setActions([useYugiohRandomAction()]);

const route = useRoute();
const router = useRouter();
const preferredLocale = useGameLocale();
const { t } = useI18n();
const { config: gameConfig } = useUserConfig<YugiohConfig>();
const sourceOrders = ref<YugiohConfig['sourceOrder']>({});
const { public: { assetBaseUrl } } = useRuntimeConfig();
const locale = computed(() =>
  yugiohLocale.safeParse(route.query.locale).data
  ?? yugiohLocale.safeParse(preferredLocale.value).data
  ?? yugiohLocale.enum.ja,
);
const selectedSource = computed(() => typeof route.query.source === 'string' ? route.query.source : undefined);
const path = computed(() => `/api/yugioh/cards/${encodeURIComponent(String(route.params.id))}` as const);
const requestQuery = computed(() => ({
  locale: locale.value,
  source: selectedSource.value,
  sourceOrder: JSON.stringify(sourceOrders.value),
}));

onMounted(() => {
  sourceOrders.value = gameConfig.value.sourceOrder;
});

const { data: card, error } = await useFetch(path, { query: requestQuery });
const historyEntries = computed(() => card.value?.history.map(change => {
  const before = displayRestriction(change.formatId, change.previous, change.previousScore, true);
  const after = displayRestriction(change.formatId, change.status, change.score);
  return { ...change, before, after, label: before.label + ' → ' + after.label };
}));
const legalityRows = computed(() => legalityEntries(card.value?.legalities, card.value?.formatNames ?? {}).map(entry => {
  const { icon, score, scale } = entry.display;
  return {
    ...entry,
    formatLabel: entry.formatId === 'all-formats' ? t('yugioh.detail.allFormats') : entry.formatName,
    color: statusColors(icon, score, statusCopyLimit('yugioh', icon), scale).ink,
  };
}));
const requestEvent = useRequestEvent();

if (requestEvent && error.value) {
  setResponseStatus(requestEvent, error.value.statusCode ?? 500);
}

const name = computed(() => card.value?.name ?? card.value?.password ?? card.value?.id ?? '卡牌详情');
const fallbackLocale = computed(() => {
  const actual = card.value?.locale ?? undefined;
  return actual && actual !== locale.value ? actual : undefined;
});
const displayedLocale = computed(() => card.value?.locale ?? locale.value);

/** Maps card display locales to the official database's supported request locales. */
const officialLocale: Record<string, string> = {
  zhs: 'cn',
  ja:  'ja',
  en:  'en',
  ae:  'en',
  ko:  'ko',
  fr:  'fr',
  de:  'de',
  it:  'it',
  es:  'es',
  pt:  'pt',
};
const cardCode = computed(() => card.value?.password ?? card.value?.id);
const officialLink = computed(() => {
  const cid = card.value?.cid;
  if (cid == null) {
    return null;
  }
  const params = new URLSearchParams({
    ope:            '2',
    cid:            String(cid),
    request_locale: officialLocale[displayedLocale.value] ?? 'ja',
  });
  return `https://www.db.yugioh-card.com/yugiohdb/card_search.action?${params.toString()}`;
});
const ygocdbLink = computed(() => cardCode.value
  ? `https://ygocdb.com/card/${encodeURIComponent(cardCode.value)}`
  : null);
const ygoprodeckLink = computed(() => {
  const password = card.value?.password;
  return password
    ? `https://ygoprodeck.com/card/?search=${encodeURIComponent(password)}`
    : null;
});
const metadataLocale = computed((): 'zhs' | 'en' | 'ja' => {
  const actual = card.value?.locale ?? locale.value;
  return actual === 'en' || actual === 'ja' ? actual : 'zhs';
});
const attributeBits: Record<number, readonly [string, string, string, string]> = {
  1:  ['earth', '地属性', 'EARTH', '地属性'],
  2:  ['water', '水属性', 'WATER', '水属性'],
  4:  ['fire', '炎属性', 'FIRE', '炎属性'],
  8:  ['wind', '风属性', 'WIND', '風属性'],
  16: ['light', '光属性', 'LIGHT', '光属性'],
  32: ['dark', '暗属性', 'DARK', '闇属性'],
  64: ['divine', '神属性', 'DIVINE', '神属性'],
};
const cardClassification = computed(() => card.value?.typeline ?? null);
const attributeInfo = computed(() => {
  const attribute = card.value?.attribute;
  const data = attribute == null ? undefined : attributeBits[attribute];
  if (!data) {
    return null;
  }

  const [code, zhs, en, ja] = data;
  const label = metadataLocale.value === 'en' ? en : metadataLocale.value === 'ja' ? ja : zhs;
  return { src: `/yugioh-icons/attribute-${code}-jp.png`, label };
});
const availableSources = computed(() => {
  const sources = card.value?.localizationOptions.find(option => option.locale === displayedLocale.value)?.sources ?? [];
  const sourceLocale = yugiohLocale.safeParse(displayedLocale.value).data;
  const displayOrder = sourceLocale ? yugiohDefaultSourceOrders[sourceLocale] : [];
  const sourceRank = new Map(displayOrder.map((source, index) => [source, index]));

  return [...sources].sort((left, right) =>
    (sourceRank.get(left) ?? Number.MAX_SAFE_INTEGER) - (sourceRank.get(right) ?? Number.MAX_SAFE_INTEGER)
    || left.localeCompare(right),
  );
});
const linkArrowSlots = [
  { direction: 'top-left', glyph: '↖', area: 'leftUp' },
  { direction: 'top', glyph: '↑', area: 'up' },
  { direction: 'top-right', glyph: '↗', area: 'rightUp' },
  { direction: 'left', glyph: '←', area: 'left' },
  { direction: 'right', glyph: '→', area: 'right' },
  { direction: 'bottom-left', glyph: '↙', area: 'leftDown' },
  { direction: 'bottom', glyph: '↓', area: 'down' },
  { direction: 'bottom-right', glyph: '↘', area: 'rightDown' },
] as const;
const linkArrowNames: Record<(typeof linkArrowSlots)[number]['direction'], string> = {
  'top-left': '左上',
  top: '上',
  'top-right': '右上',
  left: '左',
  right: '右',
  'bottom-left': '左下',
  bottom: '下',
  'bottom-right': '右下',
};
const linkArrowDirections = computed(() => card.value?.stats?.linkArrows ?? []);
const linkArrowDescription = computed(() =>
  linkArrowDirections.value.map(direction => linkArrowNames[direction]).join('、'),
);
const activeSource = computed(() => {
  const requested = selectedSource.value;
  if (requested !== undefined && availableSources.value.includes(requested)) {
    return requested;
  }
  return card.value?.source ?? availableSources.value[0] ?? '';
});
const jsonCardLink = computed(() => {
  const cardId = card.value?.id;
  if (!cardId) {
    return undefined;
  }
  const params = new URLSearchParams({
    locale: displayedLocale.value,
    source: activeSource.value,
  });
  return `/api/yugioh/cards/${encodeURIComponent(cardId)}?${params.toString()}`;
});
const contentLang = computed(() => {
  const actual = card.value?.locale;
  return actual === 'zhs' ? 'zh-Hans' : actual ?? undefined;
});
const imageUrl = computed(() => {
  const image = card.value?.image;
  if (!image) {
    return null;
  }

  const base = assetBaseUrl.replace(/\/+$/, '');
  const version = image.version ? `?v=${image.version}` : '';
  return `${base}/${image.key}${version}`;
});
const failedImage = ref<string | null>(null);

const localeLabelKeys: Record<YugiohLocale, string> = {
  zhs: 'locale.zhs',
  ja:  'locale.ja',
  en:  'locale.en',
  ae:  'locale.en:asia',
  ko:  'locale.ko',
  fr:  'locale.fr',
  de:  'locale.de',
  it:  'locale.it',
  es:  'locale.es',
  pt:  'locale.pt',
};

const sourceLabelKeys: Record<string, string> = {
  '':       'yugioh.settings.sourceStandard',
  cnocg:    'yugioh.settings.sourceCnocg',
  md:       'yugioh.settings.sourceMasterDuel',
  ygopro:   'yugioh.settings.sourceYgopro',
  nwbbs:    'yugioh.settings.sourceNwbbs',
  babelcdb: 'yugioh.settings.sourceBabelcdb',
};

/** Returns the localized display name for a supported card language. */
function localeLabel(value: string): string {
  const locale = yugiohLocale.safeParse(value).data;
  return locale ? t(localeLabelKeys[locale]) : value;
}

/** Returns the localized display name for a translation source. */
function sourceLabel(value: string): string {
  const key = sourceLabelKeys[value];
  return key ? t(key) : value;
}

/** Selects a language for this card without changing the saved preference. */
function changeLocale(value: string) {
  const locale = yugiohLocale.safeParse(value).data;
  if (!locale) {
    return;
  }

  void router.replace({
    query: {
      ...route.query,
      locale,
      source: undefined,
    },
  });
}

/** Selects a translation source for this card and keeps it in the URL. */
function changeSource(value: string) {
  void router.replace({
    query: {
      ...route.query,
      locale: displayedLocale.value,
      source: value,
    },
  });
}

const stats = computed(() => {
  const values = card.value?.stats;
  return [
    { label: '星级', value: values?.level },
    { label: '阶级', value: values?.rank },
    { label: '攻击力', value: values?.attack },
    { label: values?.link != null ? '连接值' : '守备力', value: values?.link ?? values?.defense },
    { label: '灵摆刻度', value: values?.scales?.join(' / ') },
  ].filter(item => item.value != null);
});

useHead({ title: name });
</script>
