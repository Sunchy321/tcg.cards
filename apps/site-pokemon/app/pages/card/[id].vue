<template>
  <div class="container mx-auto">
    <UCard v-if="!data" class="mx-auto max-w-lg">
      <div class="flex flex-col items-center gap-2 py-8 text-center">
        <UIcon name="lucide:circle-help" class="size-8 text-muted" />
        <h1 class="text-lg font-semibold">{{ $t('pokemon.detail.notFoundTitle') }}</h1>
        <p class="text-sm text-muted">{{ $t('pokemon.detail.notFoundMessage') }}</p>
      </div>
    </UCard>

    <div v-else class="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <!-- Left column: Card image, artist and links -->
      <div class="lg:col-span-3">
        <div class="sticky top-24">
          <UCard>
            <div class="mx-auto w-full max-w-sm">
              <div class="relative">
                <button
                  type="button"
                  class="block w-full cursor-zoom-in rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  :aria-label="$t('pokemon.detail.zoomImage')"
                  @click="viewerOpen = true"
                >
                  <CardImageDisplay
                    :resources="data.images"
                    :finish="selectedFinish"
                    :orientation="displayOrientation"
                    :alt="displayName"
                    :pieces="data.pieces"
                    :mode="pieceViewMode"
                    :selected-piece="currentPiece"
                    loading="eager"
                    @finish-fallback="finishLoadFallback = $event"
                  />
                </button>

                <UButton
                  v-if="landscapeFace"
                  class="absolute top-1/2 right-[5%] -translate-y-1/2 rounded-full"
                  color="neutral"
                  variant="outline"
                  size="sm"
                  square
                  icon="mdi:rotate-right"
                  :aria-label="$t('pokemon.detail.rotateImage')"
                  @click="toggleOrientation"
                />
              </div>

              <p v-if="finishImageMissing" class="mt-2 text-center text-xs text-muted">
                {{ $t('pokemon.detail.finishImageMissing') }}
              </p>

              <div
                v-if="showPieceSelector"
                class="mt-3 flex flex-wrap justify-center gap-1"
                data-piece-selector
              >
                <UButton
                  size="xs"
                  :variant="pieceViewMode === 'full' ? 'solid' : 'outline'"
                  @click="selectFullView"
                >
                  {{ $t('pokemon.detail.pieces.full') }}
                </UButton>
                <UButton
                  v-for="piece in orderedPieces"
                  :key="`${piece.set}:${piece.number}:${piece.lang}:${piece.position}`"
                  size="xs"
                  :variant="pieceViewMode === 'piece' && isCurrentPiece(piece) ? 'solid' : 'outline'"
                  @click="selectPiece(piece)"
                >
                  {{ piecePositionLabel(piece) }}
                </UButton>
              </div>

              <div v-if="finishes.length > 0" class="mt-3 flex flex-wrap justify-center gap-1">
                <UButton
                  size="xs"
                  :variant="selectedFinish == null ? 'solid' : 'outline'"
                  @click="selectFinish(null)"
                >
                  {{ $t('pokemon.detail.defaultImage') }}
                </UButton>
                <UButton
                  v-for="finish in finishes"
                  :key="finish"
                  size="xs"
                  :variant="selectedFinish === finish ? 'solid' : 'outline'"
                  @click="selectFinish(finish)"
                >
                  {{ finishLabel(finish) }}
                </UButton>
              </div>
            </div>

            <p v-if="data.print.artists.length > 0" class="mt-3 text-center text-sm text-muted">
              {{ $t('cardArtistCredit', { name: data.print.artists.join(', ') }) }}
            </p>

            <div class="mt-4 space-y-2">
              <UButton
                v-for="link in data.links"
                :key="link.platform"
                class="w-full"
                variant="outline"
                :to="link.url"
                target="_blank"
                rel="noopener noreferrer"
                icon="lucide:external-link"
              >
                {{ linkLabel(link) }}
              </UButton>

              <div v-if="jsonCardLink || jsonPrintLink" class="flex gap-2">
                <UButton
                  v-if="jsonCardLink"
                  class="min-w-0 flex-1"
                  size="sm"
                  variant="outline"
                  :to="jsonCardLink"
                  target="_blank"
                  rel="noopener noreferrer"
                  icon="lucide:braces"
                >
                  <span class="min-w-0">{{ $t('pokemon.detail.cardJson') }}</span>
                </UButton>
                <UButton
                  v-if="jsonPrintLink"
                  class="min-w-0 flex-1"
                  size="sm"
                  variant="outline"
                  :to="jsonPrintLink"
                  target="_blank"
                  rel="noopener noreferrer"
                  icon="lucide:braces"
                >
                  <span class="min-w-0">{{ $t('pokemon.detail.printJson') }}</span>
                </UButton>
              </div>
            </div>
          </UCard>
        </div>
      </div>

      <!-- Middle column: Card details and wording -->
      <div class="lg:col-span-6">
        <UCard v-if="cardText">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0">
              <h1
                class="text-3xl font-bold"
                :lang="cardText.lang ?? undefined"
              >
                <CardText :text="cardText.name" context="name" />
              </h1>
            </div>
            <div class="flex shrink-0 items-center gap-3">
              <span v-if="cardText.hp !== null" class="text-2xl font-bold tabular-nums">
                HP {{ cardText.hp }}
              </span>
              <div v-if="cardText.types.length > 0" class="flex items-center gap-1 text-2xl">
                <EnergySymbol
                  v-for="(type, index) in cardText.types"
                  :key="`${type}-${index}`"
                  :energy="type"
                  variant="orb"
                />
              </div>
            </div>
          </div>

          <div class="mt-4 flex flex-wrap items-center gap-2">
            <div class="inline-flex">
              <UButton
                size="xs"
                :variant="cardText.mode === 'standard' ? 'solid' : 'outline'"
                class="rounded-r-none"
                @click="textMode = 'standard'"
              >
                {{ $t('pokemon.detail.standardText') }}
              </UButton>
              <UButton
                size="xs"
                :variant="cardText.mode === 'printed' ? 'solid' : 'outline'"
                class="rounded-l-none border-l-0"
                :disabled="!printedTextAvailable"
                :title="!printedTextAvailable ? $t('pokemon.detail.printedTextUnavailable') : undefined"
                @click="textMode = 'printed'"
              >
                {{ $t('pokemon.detail.printedText') }}
              </UButton>
            </div>
          </div>

          <dl class="mt-4 flex flex-wrap gap-x-6 gap-y-3 rounded-md bg-elevated px-4 py-3 text-sm">
            <div class="min-w-0">
              <dt class="text-muted">
                {{ $t('pokemon.detail.classification') }}
              </dt>
              <dd class="mt-1 flex flex-wrap items-center gap-1.5 font-semibold">
                <span>{{ cardLabel('kind', cardText.kind) }}</span>
                <span v-if="cardText.subtype">{{ cardLabel('subtype', cardText.subtype) }}</span>
                <UBadge
                  v-for="marker in cardText.markers"
                  :key="marker"
                  color="neutral"
                  variant="subtle"
                >
                  <CardText :text="marker" context="badge" />
                </UBadge>
              </dd>
            </div>
            <div v-if="cardText.stage">
              <dt class="text-muted">
                {{ $t('pokemon.detail.stage') }}
              </dt>
              <dd class="mt-1 font-semibold">
                {{ cardLabel('stage', cardText.stage) }}
              </dd>
            </div>
            <div v-if="cardText.evolvesFrom">
              <dt class="text-muted">
                {{ $t('pokemon.detail.evolvesFrom') }}
              </dt>
              <dd class="mt-1 font-semibold" :lang="cardText.lang ?? undefined">
                <CardText :text="cardText.evolvesFrom" context="name" />
              </dd>
            </div>
            <div v-if="cardText.level !== null">
              <dt class="text-muted">
                {{ $t('pokemon.detail.level') }}
              </dt>
              <dd class="mt-1 font-semibold tabular-nums">
                {{ cardText.level }}
              </dd>
            </div>
          </dl>

          <p v-if="cardText.mode === 'standard' && !data.localization" class="mt-4 text-sm text-muted">
            {{ $t('pokemon.detail.noText') }}
          </p>

          <div
            v-if="cardText.abilities.length > 0 || cardText.effect.length > 0 || cardText.attacks.length > 0 || cardText.rules.length > 0"
            class="mt-6 space-y-6"
          >
            <section v-if="cardText.abilities.length > 0" class="space-y-3">
              <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
                {{ $t('pokemon.detail.abilities') }}
              </h2>
              <div
                v-for="(ability, index) in cardText.abilities"
                :key="`ability-${index}`"
                class="rounded-lg bg-elevated p-4"
              >
                <p v-if="ability.label" class="text-xs font-semibold uppercase tracking-wide text-muted">
                  <CardText :text="cardLabel('move', ability.label)" />
                </p>
                <h3
                  class="font-semibold"
                  :lang="cardText.lang ?? undefined"
                >
                  <CardText :text="ability.name" />
                </h3>
                <p
                  v-if="ability.text"
                  class="mt-1 leading-relaxed"
                  :lang="cardText.lang ?? undefined"
                >
                  <CardText :text="ability.text" />
                </p>
              </div>
            </section>

            <section v-if="cardText.effect.length > 0" class="space-y-3">
              <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
                {{ $t('pokemon.detail.effect') }}
              </h2>
              <p
                v-for="(line, index) in cardText.effect"
                :key="`effect-${index}`"
                class="rounded-lg bg-elevated p-4 leading-relaxed"
                :lang="cardText.lang ?? undefined"
              >
                <CardText :text="line" context="effect" />
              </p>
            </section>

            <section v-if="cardText.attacks.length > 0" class="space-y-3">
              <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
                {{ $t('pokemon.detail.attacks') }}
              </h2>
              <div
                v-for="(attack, index) in cardText.attacks"
                :key="`attack-${index}`"
                class="rounded-lg border-l-2 border-primary bg-elevated p-4"
              >
                <p v-if="attack.label" class="text-xs font-semibold uppercase tracking-wide text-muted">
                  <CardText :text="cardLabel('move', attack.label)" />
                </p>
                <div class="flex items-start justify-between gap-3">
                  <h3
                    class="min-w-0 font-semibold"
                    :lang="cardText.lang ?? undefined"
                  >
                    <CardText :text="attack.name" />
                  </h3>
                  <div class="flex shrink-0 items-center gap-2">
                    <div v-if="attack.cost.length > 0" class="flex items-center gap-0.5">
                      <CostSymbol
                        v-for="(energy, costIndex) in attack.cost"
                        :key="`${energy}-${costIndex}`"
                        :token="energy"
                      />
                    </div>
                    <span v-if="attack.damage" class="font-semibold tabular-nums">
                      {{ attack.damage }}
                    </span>
                  </div>
                </div>
                <p
                  v-if="attack.text"
                  class="mt-1 leading-relaxed"
                  :lang="cardText.lang ?? undefined"
                >
                  <CardText :text="attack.text" />
                </p>
              </div>
            </section>

            <section v-if="cardText.rules.length > 0" class="space-y-3">
              <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
                {{ $t('pokemon.detail.rules') }}
              </h2>
              <div
                v-for="(rule, index) in cardText.rules"
                :key="`rule-${index}`"
                class="rounded-lg bg-elevated p-4"
              >
                <p v-if="rule.label" class="text-xs font-semibold uppercase tracking-wide text-muted">
                  <CardText :text="rule.label" />
                </p>
                <p
                  class="leading-relaxed"
                  :lang="cardText.lang ?? undefined"
                >
                  <CardText :text="rule.text" />
                </p>
              </div>
            </section>
          </div>

          <dl
            v-if="cardText.weakness.length > 0 || cardText.resistance.length > 0 || cardText.retreat !== null"
            class="mt-6 flex flex-wrap gap-x-6 gap-y-3 rounded-md bg-elevated px-4 py-3 text-base"
          >
            <div v-if="cardText.weakness.length > 0">
              <dt class="text-muted">
                {{ $t('pokemon.detail.weakness') }}
              </dt>
              <dd class="mt-1 flex min-h-6 flex-wrap items-center gap-2 font-semibold">
                <span
                  v-for="(modifier, index) in cardText.weakness"
                  :key="`weakness-${index}`"
                  class="inline-flex items-center gap-1"
                >
                  <EnergySymbol :energy="modifier.type" variant="orb" />
                  <span>{{ modifier.value }}</span>
                </span>
              </dd>
            </div>
            <div v-if="cardText.resistance.length > 0">
              <dt class="text-muted">
                {{ $t('pokemon.detail.resistance') }}
              </dt>
              <dd class="mt-1 flex min-h-6 flex-wrap items-center gap-2 font-semibold">
                <span
                  v-for="(modifier, index) in cardText.resistance"
                  :key="`resistance-${index}`"
                  class="inline-flex items-center gap-1"
                >
                  <EnergySymbol :energy="modifier.type" variant="orb" />
                  <span>{{ modifier.value }}</span>
                </span>
              </dd>
            </div>
            <div v-if="cardText.retreat !== null">
              <dt class="text-muted">
                {{ $t('pokemon.detail.retreat') }}
              </dt>
              <dd
                v-if="cardText.retreat > 0"
                class="mt-1 flex min-h-6 items-center gap-0.5"
                :title="String(cardText.retreat)"
              >
                <EnergySymbol
                  v-for="step in cardText.retreat"
                  :key="step"
                  energy="Colorless"
                  variant="orb"
                />
              </dd>
              <dd v-else class="mt-1 min-h-6 font-semibold tabular-nums">
                0
              </dd>
            </div>
          </dl>

          <section v-if="pokedexEntries.length > 0" class="mt-6 space-y-3">
            <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
              {{ $t('pokemon.detail.pokedex') }}
            </h2>
            <div class="space-y-2">
              <div
                v-for="entry in pokedexEntries"
                :key="entry.dex"
                class="rounded-lg bg-elevated px-4 py-3 text-sm"
              >
                <p class="font-semibold">
                  <span class="font-mono text-muted">#{{ entry.dex }}</span>
                  <span class="ml-2" :lang="cardText.lang ?? undefined">{{ entry.name }}</span>
                  <span v-if="entry.formNames.length > 0" class="ml-2 font-normal text-muted">
                    {{ entry.formNames.join(', ') }}
                  </span>
                </p>
                <p class="mt-1 text-muted">
                  {{ entry.category }}
                </p>
              </div>
            </div>
          </section>

          <section v-if="cardText.flavor" class="mt-6 space-y-3">
            <h2 class="text-sm font-semibold uppercase tracking-wide text-muted">
              {{ $t('pokemon.detail.description') }}
            </h2>
            <p
              class="rounded-lg border-l-2 border-gray-300 bg-elevated p-4 italic leading-relaxed text-muted dark:border-gray-600"
              :lang="data.print.lang"
            >
              <CardText :text="cardText.flavor" context="flavor" />
            </p>
          </section>
        </UCard>
      </div>

      <!-- Right column: Compact print header, languages and versions -->
      <div class="lg:col-span-3">
        <div class="sticky top-24">
          <UCard
            class="overflow-hidden"
            :ui="{
              body:   'p-3 sm:p-4 sm:py-3',
              header: 'bg-slate-800 px-3 py-1.5 text-slate-50 sm:px-4 sm:py-1.5',
            }"
          >
            <template #header>
              <div class="flex items-center gap-2.5">
                <div class="min-w-0 wrap-break-word">
                  <h2 class="text-sm font-semibold leading-snug">
                    {{ setName }}
                    <span v-if="data.set.code && data.set.code !== setName" class="text-xs font-medium text-slate-300">
                      ({{ data.set.code }})
                    </span>
                  </h2>
                  <p class="mt-0.5 text-xs text-slate-300">
                    #{{ data.print.number }} · {{ data.print.rarity ?? '—' }} · {{ printLanguageLabel }}
                  </p>
                  <p v-if="data.print.releaseDate" class="mt-0.5 text-xs text-slate-300">
                    {{ $t('pokemon.detail.release') }}
                    <time :datetime="data.print.releaseDate">{{ data.print.releaseDate }}</time>
                  </p>
                </div>
              </div>
            </template>

            <div class="space-y-4">
              <div class="flex flex-wrap gap-1 border-b pb-4">
                <button
                  v-for="locale in availableLocales"
                  :key="locale"
                  type="button"
                  class="cursor-pointer rounded bg-gray-100 px-1 font-mono text-xs text-gray-600 transition-opacity dark:bg-gray-800 dark:text-gray-400"
                  :class="languageClass(locale)"
                  :title="localeLabel(locale)"
                  :aria-label="localeLabel(locale)"
                  @click="switchLocale(locale)"
                >
                  {{ locale }}
                </button>
              </div>

              <div class="divide-y">
                <div v-for="group in visibleVersionGroups" :key="group.set" class="py-2 first:pt-0">
                  <div
                    class="mb-1 flex cursor-pointer items-center gap-2 hover:opacity-70"
                    @click="selectSetVersion(group)"
                  >
                    <div
                      class="min-w-0 flex-1 truncate"
                      :class="group.set === data.print.set ? 'text-primary' : 'text-gray-500 dark:text-gray-400'"
                    >
                      <span class="text-sm font-semibold">{{ group.setName }}</span>
                      <span
                        v-if="group.setCode && group.setCode !== group.setName"
                        class="ml-1 font-mono text-xs opacity-50"
                      >
                        {{ group.setCode }}
                      </span>
                    </div>
                  </div>
                  <div class="flex flex-wrap gap-x-2 gap-y-0.5">
                    <button
                      v-for="version in group.versions"
                      :key="`${version.set}:${version.number}`"
                      type="button"
                      class="cursor-pointer font-mono text-xs hover:opacity-70"
                      :class="[
                        isCurrentVersion(version)
                          ? 'font-semibold text-primary'
                          : 'text-gray-500 dark:text-gray-400',
                        version.lang !== data.print.lang ? 'opacity-40' : '',
                      ]"
                      @click="selectVersion(version)"
                    >
                      #{{ version.number }}
                    </button>
                  </div>
                </div>
              </div>

              <div v-if="!showAllSets && groupedVersions.length > setsLimit">
                <UButton size="sm" variant="ghost" @click="showAllSets = true">
                  {{ $t('pokemon.detail.showAllSets', { n: groupedVersions.length }) }}
                </UButton>
              </div>
            </div>
          </UCard>
        </div>
      </div>
    </div>

    <CardImageViewer
      v-if="data"
      v-model:open="viewerOpen"
      :resources="data.images"
      :finish="selectedFinish"
      :orientation="displayOrientation"
      :alt="displayName"
      :pieces="data.pieces"
      :mode="pieceViewMode"
      :selected-piece="currentPiece"
      :can-rotate="landscapeFace"
      @toggle-orientation="toggleOrientation"
    />
  </div>
</template>

<script setup lang="ts">
import { useI18n } from '#imports';
import type { LocationQueryRaw } from 'vue-router';
import { locale as localeSchema, type Locale } from '#model/pokemon/schema/basic';
import type { CardLink, CardPiece, PrintVersionSummary } from '@tcg-cards/model/pokemon/detail';
import { comparePrintNumber, selectPrintForLocale } from '@tcg-cards/shared/pokemon/print-selection';
import {
  buildCardTextView,
  buildPokedexEntries,
  hasPrintedText,
  type CardTextMode,
} from '~/utils/card-text';
import { cardLabelKey, type CardLabelCategory } from '~/utils/card-label';
import {
  cardDetailRequestKey,
  hasFinishImage,
  keepFinishForPrint,
  resolveRequestedFinish,
} from '~/utils/card-finish';
import type { CardImageOrientation } from '~/utils/card-image';
import {
  findCurrentPiece,
  isBreakStage,
  pieceGroupKey,
  piecePositionI18nKey,
  sortPieces,
  type CardPieceViewMode,
} from '~/utils/card-piece';

/** One set group of print versions shown in the right column. */
interface VersionGroup {
  set:            string;
  setName:        string;
  setCode:        string | null;
  setReleaseDate: string | null;
  versions:       PrintVersionSummary[];
}

const { setActions } = useActions();
const actionMeta = getPokemonActionMeta();
const actions = usePokemonActions();

definePageMeta({
  layout:  'main',
  actions: [actionMeta.random],
});

setActions([actions.random]);

const { $orpc } = useNuxtApp();

const route = useRoute('card-id');
const router = useRouter();
const gameLocale = useGameLocale();
const { t, te } = useI18n();

const query = computed(() => {
  const rawLocale = typeof route.query.locale === 'string'
    ? localeSchema.safeParse(route.query.locale).data
    : undefined;
  const set = typeof route.query.set === 'string' && route.query.set.length > 0
    ? route.query.set
    : undefined;
  const number = typeof route.query.number === 'string' && route.query.number.length > 0
    ? route.query.number
    : undefined;
  const locale = rawLocale ?? localeSchema.safeParse(gameLocale.value).data ?? 'en';
  const input: Parameters<typeof $orpc.pokemon.card.fuzzy>[0] = {
    cardId: route.params.id as string,
    locale,
  };
  if (set != null) input.set = set;
  if (number != null) input.number = number;
  return input;
});

const queryLocale = computed(() => query.value.locale);

const setsLimit = 10;
const showAllSets = ref(false);
const viewerOpen = ref(false);

const { public: { assetBaseUrl } } = useRuntimeConfig();

const asyncDataKey = () => cardDetailRequestKey(query.value);

// The reactive key changes only for card, locale, set and number; finish stays client state.
const { data } = await useAsyncData(
  asyncDataKey,
  () => $orpc.pokemon.card.fuzzy(query.value),
);

const finishes = computed(() => data.value?.print.finishes ?? []);
const selectedFinish = computed(() => resolveRequestedFinish(route.query.finish, finishes.value));

const pieceViewMode = ref<CardPieceViewMode>('full');
const orderedPieces = computed(() => sortPieces(data.value?.pieces ?? []));
const showPieceSelector = computed(() => orderedPieces.value.length > 1);
const currentPiece = computed<CardPiece | null>(() => {
  if (!data.value) return null;
  return findCurrentPiece(orderedPieces.value, data.value.print);
});
const currentPieceGroupKey = computed(() => pieceGroupKey(orderedPieces.value));

/** Whether the displayed face is a landscape card such as BREAK or a LEGEND piece. */
const landscapeFace = computed(() => {
  if (isBreakStage(data.value?.card.stage)) {
    return true;
  }
  if (pieceViewMode.value === 'piece') {
    return currentPiece.value?.format === 'legend'
      || data.value?.print.pieceFormat === 'legend';
  }
  const pieces = orderedPieces.value;
  if (pieces.length > 1) {
    return pieces[0]!.format === 'legend';
  }
  return data.value?.print.pieceFormat === 'legend';
});

const orientationOverride = ref<CardImageOrientation | null>(null);
const displayOrientation = computed<CardImageOrientation>(() => {
  if (!landscapeFace.value) {
    return 'portrait';
  }
  return orientationOverride.value ?? 'landscape';
});

/** Switches the displayed card between its landscape face and portrait display. */
function toggleOrientation() {
  if (!landscapeFace.value) {
    return;
  }
  orientationOverride.value = displayOrientation.value === 'landscape' ? 'portrait' : 'landscape';
}

/** Whether one piece in the toggle matches the print selected in the page URL. */
function isCurrentPiece(piece: CardPiece): boolean {
  return currentPiece.value != null
    && currentPiece.value.set === piece.set
    && currentPiece.value.number === piece.number
    && currentPiece.value.lang === piece.lang;
}

/** Translation label for one piece position, keeping the position number when unknown. */
function piecePositionLabel(piece: CardPiece): string {
  const key = piecePositionI18nKey(piece.format, piece.position);
  return key != null && te(key) ? t(key) : `#${piece.position}`;
}

/** Shows the complete assembled card without changing the selected print. */
function selectFullView() {
  pieceViewMode.value = 'full';
}

/** Selects one piece print and shows it alone while keeping its supported finish. */
async function selectPiece(piece: CardPiece) {
  pieceViewMode.value = 'piece';
  const current = data.value;
  if (!current) return;
  if (
    current.print.set === piece.set
    && current.print.number === piece.number
    && current.print.lang === piece.lang
  ) {
    return;
  }
  const version = current.versions.find(item =>
    item.set === piece.set && item.number === piece.number && item.lang === piece.lang);
  await router.replace({
    query: printQuery({
      set:    piece.set,
      number: piece.number,
    }, version?.finishes ?? []),
  });
}

watch(currentPieceGroupKey, (next, previous) => {
  if (next !== previous) {
    pieceViewMode.value = 'full';
  }
});

watch(
  () => [
    data.value?.card.cardId,
    data.value?.print.set,
    data.value?.print.number,
    data.value?.print.lang,
    pieceViewMode.value,
    currentPieceGroupKey.value,
  ],
  () => {
    orientationOverride.value = null;
  },
);
const finishLoadFallback = ref(false);
const finishImageMissing = computed(() =>
  data.value != null
  && selectedFinish.value != null
  && (finishLoadFallback.value
    || !hasFinishImage(String(assetBaseUrl), data.value.images, selectedFinish.value)),
);

/** Removes the finish query parameter so the print's default image is shown. */
async function clearFinishQuery() {
  if (route.query.finish == null) {
    return;
  }
  const nextQuery = { ...route.query };
  delete nextQuery.finish;
  await router.replace({ query: nextQuery });
}

/** Selects one finish in the URL without triggering a detail request. */
async function selectFinish(finish: string | null) {
  if (finish == null) {
    await clearFinishQuery();
    return;
  }
  if (!finishes.value.includes(finish) || route.query.finish === finish) {
    return;
  }
  await router.replace({
    query: {
      ...route.query,
      finish,
    },
  });
}

/** Clears a finish that the current print no longer supports. */
function dropUnsupportedFinish() {
  const requested = route.query.finish;
  if (typeof requested !== 'string' || requested.length === 0 || !data.value) {
    return;
  }
  if (!data.value.print.finishes.includes(requested)) {
    void clearFinishQuery();
  }
}

watch(
  () => [
    data.value?.print.set,
    data.value?.print.number,
    data.value?.print.lang,
  ],
  dropUnsupportedFinish,
  { flush: 'post' },
);

onMounted(dropUnsupportedFinish);

/** Display label for one finish code, falling back to the raw code when unknown. */
function finishLabel(finish: string): string {
  const key = `pokemon.finish.${finish}`;
  return te(key) ? t(key) : finish;
}

const displayName = computed(() => (
  data.value?.localization?.name ?? data.value?.card.cardId ?? (route.params.id as string)
));

useTitle(() => data.value?.localization?.name ?? (route.params.id as string));

const textMode = ref<CardTextMode>('standard');
const printedTextAvailable = computed(() => data.value != null && hasPrintedText(data.value));
const activeTextMode = computed<CardTextMode>(() =>
  textMode.value === 'printed' && printedTextAvailable.value ? 'printed' : 'standard');
const cardText = computed(() =>
  data.value ? buildCardTextView(data.value, activeTextMode.value) : null);

watch(printedTextAvailable, available => {
  if (!available && textMode.value === 'printed') {
    textMode.value = 'standard';
  }
});

const pokedexEntries = computed(() => {
  if (!data.value || !cardText.value) return [];
  const preferredLocales = [cardText.value.lang, query.value.locale, 'en']
    .filter((locale): locale is string => locale != null);
  return buildPokedexEntries(data.value.species, data.value.print.species, preferredLocales);
});

const setName = computed(() => {
  const set = data.value?.set;
  if (!set) return '';
  return set.localization.find(item => item.lang === query.value.locale)?.name
    ?? set.localization.find(item => item.lang === data.value?.print.lang)?.name
    ?? set.localization.find(item => item.lang === 'en')?.name
    ?? set.name;
});

/** Translates known classification and move labels, keeping unknown source values. */
function cardLabel(category: CardLabelCategory, value: string): string {
  const key = cardLabelKey(category, value);
  return key != null && te(key) ? t(key) : value;
}

/** Resolves a display name for one card language. */
function localeLabel(code: string): string {
  const localeKey = `locale.${code}`;
  if (te(localeKey)) return t(localeKey);
  const langKey = `lang.${code}`;
  return te(langKey) ? t(langKey) : code;
}

const printLanguageLabel = computed(() => {
  const lang = data.value?.print.lang;
  if (!lang) return '—';
  return localeLabel(lang);
});

const availableLocales = computed<Locale[]>(() =>
  data.value?.locales.map(item => item.locale) ?? [],
);

const currentSetLocaleSet = computed(() => new Set(
  (data.value?.versions ?? [])
    .filter(version => version.set === data.value?.print.set)
    .map(version => version.lang),
));

/** Styles one compact language chip by active, current-set and other-set availability. */
function languageClass(locale: Locale): string {
  if (queryLocale.value === locale) return 'opacity-100 hover:opacity-70';
  if (currentSetLocaleSet.value.has(locale)) return 'opacity-50 hover:opacity-80';
  return 'opacity-20 hover:opacity-40';
}

/** Orders set groups by release date descending with missing dates last. */
function compareSetRelease(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return left < right ? 1 : -1;
}

const groupedVersions = computed<VersionGroup[]>(() => {
  const groups = new Map<string, VersionGroup>();
  for (const version of data.value?.versions ?? []) {
    let group = groups.get(version.set);
    if (!group) {
      group = {
        set:            version.set,
        setName:        version.setName ?? version.set,
        setCode:        version.setCode,
        setReleaseDate: version.setReleaseDate,
        versions:       [],
      };
      groups.set(version.set, group);
    }
    if (!group.versions.some(item => item.number === version.number)) {
      group.versions.push(version);
    }
  }
  return [...groups.values()]
    .sort((left, right) =>
      compareSetRelease(left.setReleaseDate, right.setReleaseDate)
      || left.set.localeCompare(right.set),
    )
    .map(group => ({
      ...group,
      versions: [...group.versions].sort((left, right) => comparePrintNumber(left.number, right.number)),
    }));
});

const visibleVersionGroups = computed(() =>
  showAllSets.value ? groupedVersions.value : groupedVersions.value.slice(0, setsLimit),
);

/** Whether a version row identifies the print currently shown. */
function isCurrentVersion(version: PrintVersionSummary): boolean {
  return data.value?.print.set === version.set && data.value?.print.number === version.number;
}

/** Navigates to the preferred version in one set group. */
async function selectSetVersion(group: VersionGroup) {
  const candidate = group.versions.find(version => version.lang === queryLocale.value)
    ?? group.versions[0];
  if (!candidate) return;
  await selectVersion(candidate);
}

/** Builds query parameters for another print while keeping a finish it still supports. */
function printQuery(
  next: { locale?: Locale, set: string, number: string },
  finishes: readonly string[],
): LocationQueryRaw {
  const nextQuery: LocationQueryRaw = { ...route.query, ...next };
  const nextFinish = keepFinishForPrint(selectedFinish.value, finishes);
  if (nextFinish != null) {
    nextQuery.finish = nextFinish;
  } else {
    delete nextQuery.finish;
  }
  return nextQuery;
}

/** Navigates to one explicit print while keeping the preferred text language and supported finish. */
async function selectVersion(version: PrintVersionSummary) {
  if (isCurrentVersion(version)) return;
  await router.replace({
    query: printQuery({
      set:    version.set,
      number: version.number,
    }, version.finishes),
  });
}

/** Switches the requested language and selects its matched print on the same card. */
async function switchLocale(targetLocale: Locale) {
  const current = data.value;
  if (!current) return;
  const matched = selectPrintForLocale(current.print, current.versions, targetLocale);
  if (!matched) return;
  if (
    targetLocale === queryLocale.value
    && matched.set === current.print.set
    && matched.number === current.print.number
  ) {
    return;
  }
  await router.replace({
    query: printQuery({
      locale: targetLocale,
      set:    matched.set,
      number: matched.number,
    }, matched.finishes),
  });
}

const linkLabel = (link: CardLink) => {
  const key = `pokemon.detail.links.${link.platform}`;
  return te(key) ? t(key) : link.platform;
};

const jsonCardLink = computed(() => {
  const localization = data.value?.localization;
  if (!data.value || !localization) return null;
  const params = new URLSearchParams({
    cardId: data.value.card.cardId,
    locale: localization.locale,
  });
  return `/api/pokemon/card?${params.toString()}`;
});

const jsonPrintLink = computed(() => {
  if (!data.value) return null;
  const params = new URLSearchParams({
    cardId: data.value.card.cardId,
    set:    data.value.print.set,
    number: data.value.print.number,
    lang:   data.value.print.lang,
  });
  return `/api/pokemon/print?${params.toString()}`;
});
</script>
