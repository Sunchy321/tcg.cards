<template>
  <div class="mx-auto w-full max-w-md">
    <UCard>
      <template #header>
        <div class="flex items-center gap-3">
          <UButton
            icon="lucide:arrow-left"
            color="neutral"
            variant="ghost"
            size="sm"
            class="-ml-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
            to="/settings"
          />
          <h2 class="text-lg font-semibold text-gray-900 dark:text-white">
            {{ t('settings.register') }}
          </h2>
        </div>
      </template>

      <form class="flex flex-col gap-4" @submit.prevent="submit">
        <div class="flex flex-col gap-1.5">
          <label for="account-register-name" class="text-sm font-medium text-gray-700 dark:text-gray-300">
            {{ t('settings.displayName') }}
          </label>
          <UInput
            id="account-register-name"
            v-model="name"
            autocomplete="name"
            required
            :aria-label="t('settings.displayName')"
            :placeholder="t('settings.namePlaceholder')"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="account-register-email" class="text-sm font-medium text-gray-700 dark:text-gray-300">
            {{ t('settings.email') }}
          </label>
          <UInput
            id="account-register-email"
            v-model="email"
            type="email"
            autocomplete="email"
            required
            :aria-label="t('settings.email')"
            :placeholder="t('settings.emailPlaceholder')"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="account-register-password" class="text-sm font-medium text-gray-700 dark:text-gray-300">
            {{ t('settings.password') }}
          </label>
          <UInput
            id="account-register-password"
            v-model="password"
            type="password"
            autocomplete="new-password"
            required
            minlength="8"
            :aria-label="t('settings.password')"
            :placeholder="t('settings.newPasswordPlaceholder')"
          />
        </div>

        <UAlert
          v-if="error"
          color="error"
          variant="soft"
          :description="error"
        />

        <UButton
          type="submit"
          color="primary"
          class="w-full justify-center"
          :loading="loading"
        >
          {{ t('settings.register') }}
        </UButton>

        <p class="text-center text-sm text-gray-400 dark:text-gray-500">
          {{ t('settings.alreadyHaveAccount') }}
          <NuxtLink
            to="/settings"
            class="text-gray-600 underline underline-offset-2 transition hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
          >
            {{ t('settings.login') }}
          </NuxtLink>
        </p>
      </form>
    </UCard>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{
  error:              string | null;
  loading:            boolean;
  submitRegistration: (credentials: { name: string, email: string, password: string }) => Promise<void>;
}>();

const { t } = useI18n();
const name = ref('');
const email = ref('');
const password = ref('');

/** Sends account details to the site that owns registration. */
async function submit() {
  await props.submitRegistration({ name: name.value, email: email.value, password: password.value });
}
</script>
