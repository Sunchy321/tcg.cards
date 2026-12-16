<template>
  <div class="lg:grid lg:grid-cols-[220px_1fr] lg:gap-6 flex flex-col gap-4 lg:items-start">
    <aside class="flex flex-col gap-3 lg:sticky lg:top-[calc(var(--ui-header-height,56px)+1.5rem)]">
      <UCard>
        <template v-if="session.data">
          <div class="flex flex-col gap-3">
            <div class="flex min-w-0 items-center gap-3">
              <UAvatar
                :alt="session.data.user.name ?? session.data.user.email"
                :src="session.data.user.image ?? undefined"
                size="md"
                class="shrink-0"
              />
              <div class="min-w-0">
                <div class="flex min-w-0 items-center gap-1.5">
                  <p class="truncate text-sm font-semibold text-gray-900 dark:text-white">
                    {{ session.data.user.name ?? session.data.user.email }}
                  </p>
                  <span
                    :class="roleInfo.colorClass"
                    class="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-xs font-medium"
                  >
                    {{ roleInfo.label }}
                  </span>
                </div>
                <p class="truncate text-xs text-gray-500 dark:text-gray-400">
                  {{ session.data.user.email }}
                </p>
              </div>
            </div>
            <UButton
              color="error"
              variant="soft"
              icon="lucide:log-out"
              size="sm"
              class="w-full justify-center"
              :loading="loggingOut"
              @click="logout"
            >
              {{ t('settings.logout') }}
            </UButton>
          </div>
        </template>

        <template v-else>
          <SettingsLoginForm
            :error="loginError"
            :loading="loggingIn"
            :authenticate="login"
          />
        </template>
      </UCard>

      <nav class="hidden flex-col gap-0.5 lg:flex">
        <button
          v-for="tab in settingsTabs"
          :key="tab.id"
          class="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors"
          :class="activeTab === tab.id
            ? 'bg-white/20 font-medium text-white'
            : 'text-white/70 hover:bg-white/10 hover:text-white'"
          @click="activeTab = tab.id"
        >
          <UIcon :name="tab.icon" class="shrink-0 text-base" />
          {{ tab.label }}
        </button>
      </nav>
    </aside>

    <div class="-mt-1 lg:hidden">
      <UTabs
        v-model="activeTab"
        :items="settingsTabs.map(tab => ({ value: tab.id, label: tab.label, icon: tab.icon }))"
      />
    </div>

    <div class="flex min-w-0 flex-col gap-4">
      <template v-if="activeTab === 'general'">
        <SettingsCard :title="t('settings.general.$self')">
          <template v-if="globalSyncStatus" #header-extra>
            <SyncStatusBadge :status="globalSyncStatus" />
          </template>
          <SettingsRow :label="t('settings.general.uiLanguage')">
            <USelect
              v-model="appLocale"
              :items="appLocaleItems"
              :aria-label="t('settings.general.uiLanguage')"
              class="w-full sm:w-44"
            />
          </SettingsRow>
          <USeparator />
          <SettingsRow :label="t('settings.general.theme')">
            <USelect
              v-model="themeValue"
              :items="themeItems"
              :aria-label="t('settings.general.theme')"
              class="w-full sm:w-44"
            />
          </SettingsRow>
        </SettingsCard>
      </template>

      <template v-else-if="activeTab === 'account'">
        <template v-if="session.data">
          <SettingsCard :title="t('settings.account')">
            <SettingsRow :label="t('settings.displayName')">
              <div class="flex flex-1 gap-2">
                <UInput
                  v-model="displayName"
                  class="flex-1"
                  :aria-label="t('settings.displayName')"
                  :placeholder="session.data.user.name ?? ''"
                />
                <UButton
                  color="neutral"
                  variant="solid"
                  :loading="updatingName"
                  :disabled="!displayName || displayName === session.data.user.name"
                  @click="updateDisplayName"
                >
                  {{ t('settings.save') }}
                </UButton>
              </div>
            </SettingsRow>

            <USeparator />

            <div class="flex flex-col gap-2">
              <p class="text-sm font-medium text-gray-700 dark:text-gray-300">
                {{ t('settings.changePassword') }}
              </p>
              <UInput
                v-model="currentPassword"
                type="password"
                autocomplete="current-password"
                :aria-label="t('settings.currentPassword')"
                :placeholder="t('settings.currentPassword')"
              />
              <UInput
                v-model="newPassword"
                type="password"
                autocomplete="new-password"
                :aria-label="t('settings.newPassword')"
                :placeholder="t('settings.newPasswordPlaceholder')"
              />
              <UButton
                color="neutral"
                variant="solid"
                class="self-start"
                :loading="updatingPassword"
                :disabled="!currentPassword || !newPassword"
                @click="updatePassword"
              >
                {{ t('settings.changePassword') }}
              </UButton>
            </div>
          </SettingsCard>
        </template>

        <UCard v-else>
          <div class="flex flex-col items-center gap-3 py-8 text-center">
            <UIcon name="lucide:lock" class="text-4xl text-gray-300 dark:text-gray-600" />
            <p class="text-sm text-gray-500 dark:text-gray-400">
              {{ t('settings.loginRequired') }}
            </p>
          </div>
        </UCard>
      </template>

      <template v-else-if="activeTab === 'game'">
        <SettingsCard :title="t('settings.game.$self')">
          <template v-if="gameSyncStatus" #header-extra>
            <SyncStatusBadge :status="gameSyncStatus" />
          </template>

          <SettingsRow :label="t('yugioh.settings.cardLanguage')">
            <USelect
              v-model="gameLocale"
              :items="localeItems"
              :aria-label="t('yugioh.settings.cardLanguage')"
              class="w-full sm:w-56"
            />
          </SettingsRow>

          <USeparator />

          <SettingsRow :label="t('yugioh.settings.searchLayout')">
            <div class="flex items-center gap-2">
              <USelect
                v-model="searchLayoutValue"
                :items="searchLayoutItems"
                :aria-label="t('yugioh.settings.searchLayout')"
                class="w-full sm:w-44"
              />
              <UButton
                v-if="!isSearchLayoutDefault"
                variant="ghost"
                size="xs"
                @click="setSearchLayoutAsDefault"
              >
                {{ t('yugioh.settings.setAsDefault') }}
              </UButton>
              <UButton
                v-else
                variant="ghost"
                size="xs"
                @click="resetSearchLayoutToDefault"
              >
                {{ t('yugioh.settings.resetToDefault') }}
              </UButton>
            </div>
          </SettingsRow>
        </SettingsCard>

        <SettingsCard :title="t('yugioh.settings.sourceOrder')">
          <p class="text-sm text-muted">
            {{ t('yugioh.settings.sourceOrderHelp') }}
          </p>

          <div class="flex w-full min-w-0 flex-col gap-4">
            <section
              v-for="sourceLocale in sourceLocales"
              :key="sourceLocale"
              class="flex w-full min-w-0 flex-col items-start gap-2"
            >
              <h3 class="text-base font-medium text-default">
                {{ t(localeLabelKeys[sourceLocale]) }}
              </h3>
              <VueDraggable
                :model-value="sourceOrderFor(sourceLocale)"
                :animation="150"
                class="flex w-full min-w-0 flex-wrap justify-start gap-3"
                role="group"
                :aria-label="t('yugioh.settings.sourceOrderForLocale', { locale: t(localeLabelKeys[sourceLocale]) })"
                @update:model-value="saveSourceOrder(sourceLocale, $event)"
              >
                <div
                  v-for="(source, index) in sourceOrderFor(sourceLocale)"
                  :key="source"
                  class="flex h-20 w-48 shrink-0 cursor-grab select-none items-center gap-3 rounded-xl border border-muted bg-elevated/50 px-4 transition active:cursor-grabbing"
                >
                  <button
                    type="button"
                    class="source-order-drag-handle flex h-full shrink-0 cursor-grab items-center text-muted active:cursor-grabbing"
                    :aria-label="t('yugioh.settings.sourceItemAriaLabel', { source: sourceLabel(source), position: index + 1 })"
                    @keydown="handleSourceKeydown(sourceLocale, source, $event)"
                  >
                    <UIcon name="lucide:grip-vertical" class="text-xl" aria-hidden="true" />
                  </button>
                  <span class="text-base font-semibold leading-tight text-default">
                    {{ sourceLabel(source) }}
                  </span>
                </div>
              </VueDraggable>
            </section>
          </div>
        </SettingsCard>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { VueDraggable } from 'vue-draggable-plus';

import type { YugiohConfig, YugiohLocale } from '@tcg-cards/model/user-config';
import { yugiohDefaultSourceOrders, yugiohLocale, yugiohSourceOrderFor } from '@tcg-cards/model/user-config';

import type { SearchLayout } from '~/utils/search-results';

definePageMeta({ layout: 'main' });

const { t, locale, setLocale, availableLocales } = useI18n();
const toast = useToast();
const appConfig = useAppConfig();
const route = useRoute();
const router = useRouter();
const session = authClient.useSession();

useTitle(() => t('settings.$self'));

const roleInfo = computed(() => {
  const role = session.value.data?.user.role ?? 'user';
  const gameAdminRole = `admin/${appConfig.gameId as string}`;
  if (role === 'owner') {
    return { label: t('settings.role.owner'), colorClass: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' };
  }
  if (role === 'admin') {
    return { label: t('settings.role.admin'), colorClass: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' };
  }
  if (role === gameAdminRole) {
    return { label: t('settings.role.gameAdmin'), colorClass: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300' };
  }
  return { label: t('settings.role.user'), colorClass: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' };
});

const activeTab = computed({
  get: () => ['general', 'account', 'game'].includes(String(route.query.tab)) ? route.query.tab as string : 'general',
  set: (value: 'general' | 'account' | 'game') => router.replace({ query: { ...route.query, tab: value } }),
});

const settingsTabs = computed(() => [
  { id: 'general' as const, label: t('settings.general.$self'), icon: 'lucide:sliders-horizontal' },
  { id: 'account' as const, label: t('settings.account'), icon: 'lucide:user' },
  { id: 'game' as const, label: t('settings.game.$self'), icon: 'lucide:gamepad-2' },
]);

const { config: globalConfig, setConfig: setGlobalConfig, syncStatus: globalSyncStatus } = useGlobalConfig();
const { config: gameConfig, setConfig: setGameConfig, syncStatus: gameSyncStatus } = useUserConfig<YugiohConfig>();

const appLocale = computed({
  get: () => globalConfig.value.lang,
  set: value => setGlobalConfig('lang', value),
});

watch(globalConfig, config => {
  if (config.lang !== locale.value) {
    setLocale(config.lang);
  }
}, { immediate: true });

const appLocaleItems = computed(() => availableLocales.map(code => ({
  value: code,
  label: t(`locale.${code}`),
})));

const colorMode = useColorMode();
const themeValue = computed({
  get: () => globalConfig.value.theme,
  set: (value: 'light' | 'dark' | 'auto') => {
    colorMode.preference = value === 'auto' ? 'system' : value;
    setGlobalConfig('theme', value);
  },
});

watch(() => globalConfig.value.theme, value => {
  colorMode.preference = value === 'auto' ? 'system' : value;
}, { immediate: true });

const themeItems = computed(() => [
  { value: 'light', label: t('settings.general.themeLight') },
  { value: 'dark', label: t('settings.general.themeDark') },
  { value: 'auto', label: t('settings.general.themeAuto') },
]);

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

const localeItems = computed(() => yugiohLocale.options.map(code => ({
  value: code,
  label: t(localeLabelKeys[code]),
})));

const gameLocale = computed<YugiohLocale>({
  get: () => gameConfig.value.locale,
  set: value => setGameConfig('locale', value),
});

const searchLayoutItems = computed(() => [
  { value: 'grid', label: t('yugioh.settings.searchLayoutGrid') },
  { value: 'list', label: t('yugioh.settings.searchLayoutList') },
  { value: 'table', label: t('yugioh.settings.searchLayoutTable') },
]);

const searchLayoutValue = computed<SearchLayout>({
  get: () => gameConfig.value.searchLayout,
  set: value => setGameConfig('searchLayout', value),
});

const isSearchLayoutDefault = computed(() =>
  gameConfig.value.searchLayout === globalConfig.value.searchLayout);

/** Saves the current game search layout as the shared default. */
function setSearchLayoutAsDefault() {
  setGlobalConfig('searchLayout', gameConfig.value.searchLayout);
}

/** Restores the game search layout from the shared default. */
function resetSearchLayoutToDefault() {
  setGameConfig('searchLayout', globalConfig.value.searchLayout);
}

const sourceLocales = computed(() => {
  const locales = yugiohLocale.options.filter(code => yugiohDefaultSourceOrders[code].length > 1);
  return locales.sort((left, right) => Number(right === 'en') - Number(left === 'en'));
});

/** Returns the saved order followed by any source options added later. */
const sourceOrderFor = (sourceLocale: YugiohLocale): string[] => {
  return yugiohSourceOrderFor(sourceLocale, gameConfig.value.sourceOrder);
};

const sourceLabelKeys: Record<string, string> = {
  '':        'yugioh.settings.sourceStandard',
  cnocg:     'yugioh.settings.sourceCnocg',
  md:        'yugioh.settings.sourceMasterDuel',
  ygopro:    'yugioh.settings.sourceYgopro',
  nwbbs:     'yugioh.settings.sourceNwbbs',
  babelcdb:  'yugioh.settings.sourceBabelcdb',
};

/** Returns the localized display name for a translation source. */
function sourceLabel(source: string): string {
  const key = sourceLabelKeys[source];
  return key ? t(key) : source;
}

/** Saves the reordered source list for one card language. */
function saveSourceOrder(sourceLocale: YugiohLocale, order: string[]) {
  setGameConfig('sourceOrder', {
    ...gameConfig.value.sourceOrder,
    [sourceLocale]: order,
  });
}

/** Moves one source tile by one position. */
function moveSource(sourceLocale: YugiohLocale, source: string, direction: -1 | 1) {
  const order = [...sourceOrderFor(sourceLocale)];
  const index = order.indexOf(source);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= order.length) {
    return;
  }

  order.splice(index, 1);
  order.splice(targetIndex, 0, source);
  saveSourceOrder(sourceLocale, order);
}

/** Reorders source tiles with arrow keys for keyboard users. */
function handleSourceKeydown(sourceLocale: YugiohLocale, source: string, event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    moveSource(sourceLocale, source, -1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    moveSource(sourceLocale, source, 1);
  }
}

const loginError = ref<string | null>(null);
const loggingIn = ref(false);

/** Authenticates a user with the supplied email and password. */
async function login(credentials: { email: string; password: string }): Promise<boolean> {
  if (!credentials.email || !credentials.password) {
    return false;
  }

  loggingIn.value = true;
  loginError.value = null;

  try {
    const { error } = await authClient.signIn.email(credentials);
    if (error) {
      loginError.value = t('settings.loginFailed');
      return false;
    }

    toast.add({ title: t('settings.loginSuccess'), color: 'success' });
    return true;
  } catch {
    loginError.value = t('settings.loginFailed');
    return false;
  } finally {
    loggingIn.value = false;
  }
}

const displayName = ref(session.value.data?.user.name ?? '');
const updatingName = ref(false);
const currentPassword = ref('');
const newPassword = ref('');
const updatingPassword = ref(false);

watch(() => session.value.data?.user.name, name => {
  if (name) {
    displayName.value = name;
  }
});

/** Saves the signed-in user's display name. */
async function updateDisplayName() {
  updatingName.value = true;
  const { error } = await authClient.updateUser({ name: displayName.value });
  updatingName.value = false;

  if (error) {
    toast.add({ title: t('settings.updateFailed'), color: 'error' });
    return;
  }

  toast.add({ title: t('settings.updateSuccess'), color: 'success' });
}

/** Changes the signed-in user's password without revoking other sessions. */
async function updatePassword() {
  updatingPassword.value = true;
  const { error } = await authClient.changePassword({
    currentPassword: currentPassword.value,
    newPassword:     newPassword.value,
    revokeOtherSessions: false,
  });
  updatingPassword.value = false;

  if (error) {
    toast.add({ title: t('settings.updateFailed'), color: 'error' });
    return;
  }

  currentPassword.value = '';
  newPassword.value = '';
  toast.add({ title: t('settings.passwordUpdated'), color: 'success' });
}

const loggingOut = ref(false);

/** Ends the current session and refreshes the account panel. */
async function logout() {
  loggingOut.value = true;
  await authClient.signOut();
  loggingOut.value = false;
  toast.add({ title: t('settings.logoutSuccess'), color: 'success' });
}
</script>
