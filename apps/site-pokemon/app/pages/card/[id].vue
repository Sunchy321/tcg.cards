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
              <CardImage
                :resources="data.images"
                :alt="displayName"
                loading="eager"
              />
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

      <!-- Middle column: Card name and standard text -->
      <div class="lg:col-span-6">
        <UCard>
          <h1
            class="text-3xl font-bold"
            :lang="data.localization?.locale"
          >
            {{ displayName }}
          </h1>
          <p v-if="fallbackLanguageLabel" class="mt-2 text-sm text-muted">
            {{ $t('pokemon.detail.showingLanguage', { language: fallbackLanguageLabel }) }}
          </p>

          <div v-if="data.localization" class="mt-6 space-y-6">
            <section v-if="abilities.length > 0" class="space-y-4">
              <div
                v-for="(ability, index) in abilities"
                :key="`ability-${index}`"
                class="rounded-lg bg-elevated p-4"
              >
                <p v-if="ability.label" class="text-xs font-semibold uppercase tracking-wide text-muted">
                  {{ ability.label }}
                </p>
                <h2
                  class="font-semibold"
                  :lang="data.localization.locale"
                >
                  {{ ability.name }}
                </h2>
                <p
                  v-if="ability.text"
                  class="mt-1 whitespace-pre-line leading-relaxed"
                  :lang="data.localization.locale"
                >
                  {{ ability.text }}
                </p>
              </div>
            </section>

            <section v-if="attacks.length > 0" class="space-y-4">
              <div
                v-for="(attack, index) in attacks"
                :key="`attack-${index}`"
                class="rounded-lg border-l-2 border-primary bg-elevated p-4"
              >
                <div class="flex items-baseline justify-between gap-3">
                  <h2
                    class="font-semibold"
                    :lang="data.localization.locale"
                  >
                    {{ attack.name }}
                  </h2>
                  <span v-if="attack.damage" class="shrink-0 font-semibold tabular-nums">
                    {{ attack.damage }}
                  </span>
                </div>
                <p
                  v-if="attack.text"
                  class="mt-1 whitespace-pre-line leading-relaxed"
                  :lang="data.localization.locale"
                >
                  {{ attack.text }}
                </p>
              </div>
            </section>

            <section v-if="data.localization.effect.length > 0" class="space-y-2">
              <p
                v-for="(line, index) in data.localization.effect"
                :key="`effect-${index}`"
                class="whitespace-pre-line rounded-lg bg-elevated p-4 leading-relaxed"
                :lang="data.localization.locale"
              >
                {{ line }}
              </p>
            </section>

            <section v-if="data.localization.rules.length > 0" class="space-y-2">
              <div
                v-for="(rule, index) in data.localization.rules"
                :key="`rule-${index}`"
                class="rounded-lg bg-elevated p-4"
              >
                <p v-if="rule.label" class="text-xs font-semibold uppercase tracking-wide text-muted">
                  {{ rule.label }}
                </p>
                <p
                  class="whitespace-pre-line leading-relaxed"
                  :lang="data.localization.locale"
                >
                  {{ rule.text }}
                </p>
              </div>
            </section>
          </div>

          <p v-else class="mt-4 text-sm text-muted">
            {{ $t('pokemon.detail.noText') }}
          </p>
        </UCard>
      </div>

      <!-- Right column: Set, number, rarity and print language -->
      <div class="lg:col-span-3">
        <div class="sticky top-24">
          <UCard>
            <dl class="space-y-3 text-sm">
              <div>
                <dt class="text-muted">{{ $t('pokemon.detail.set') }}</dt>
                <dd class="mt-0.5 font-semibold">
                  {{ setName }}
                  <span v-if="data.set.code && data.set.code !== setName" class="font-mono text-xs text-muted">
                    ({{ data.set.code }})
                  </span>
                </dd>
              </div>
              <div>
                <dt class="text-muted">{{ $t('pokemon.detail.number') }}</dt>
                <dd class="mt-0.5 font-mono font-semibold">{{ data.print.number }}</dd>
              </div>
              <div>
                <dt class="text-muted">{{ $t('pokemon.detail.rarity') }}</dt>
                <dd class="mt-0.5 font-semibold">{{ data.print.rarity ?? '—' }}</dd>
              </div>
              <div>
                <dt class="text-muted">{{ $t('pokemon.detail.printLanguage') }}</dt>
                <dd class="mt-0.5 font-semibold">{{ printLanguageLabel }}</dd>
              </div>
            </dl>
          </UCard>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { locale as localeSchema } from '#model/pokemon/schema/basic';
import type { CardLink } from '@tcg-cards/model/pokemon/detail';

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

const asyncDataKey = () => [
  'pokemon-card-fuzzy',
  query.value.cardId,
  query.value.locale,
  query.value.set ?? '',
  query.value.number ?? '',
].join(':');

const { data } = await useAsyncData(
  asyncDataKey,
  () => $orpc.pokemon.card.fuzzy(query.value),
  { watch: [query] },
);

const displayName = computed(() => (
  data.value?.localization?.name ?? data.value?.card.cardId ?? (route.params.id as string)
));

useTitle(() => data.value?.localization?.name ?? (route.params.id as string));

const abilities = computed(() => {
  const localization = data.value?.localization;
  if (!localization) return [];
  return localization.abilities.map((entry, index) => ({
    label: data.value?.card.abilities[index]?.label ?? null,
    name:  entry.name,
    text:  entry.text,
  })).filter(entry => entry.name.length > 0 || (entry.text?.length ?? 0) > 0);
});

const attacks = computed(() => {
  const localization = data.value?.localization;
  if (!localization) return [];
  return localization.attacks.map((entry, index) => ({
    name:   entry.name,
    text:   entry.text,
    damage: data.value?.card.attacks[index]?.damage ?? null,
  })).filter(entry => entry.name.length > 0 || (entry.text?.length ?? 0) > 0);
});

const setName = computed(() => {
  const set = data.value?.set;
  if (!set) return '';
  return set.localization.find(item => item.lang === query.value.locale)?.name
    ?? set.localization.find(item => item.lang === data.value?.print.lang)?.name
    ?? set.localization.find(item => item.lang === 'en')?.name
    ?? set.name;
});

const fallbackLanguageLabel = computed(() => {
  const actual = data.value?.localization?.locale;
  if (!actual || actual === query.value.locale) return null;
  const key = `locale.${actual}`;
  return te(key) ? t(key) : actual;
});

const printLanguageLabel = computed(() => {
  const lang = data.value?.print.lang;
  if (!lang) return '—';
  const key = `locale.${lang}`;
  return te(key) ? t(key) : lang;
});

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
