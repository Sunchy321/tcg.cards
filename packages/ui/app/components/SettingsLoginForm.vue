<template>
  <form class="flex flex-col gap-2" @submit.prevent="submit">
    <p class="mb-0.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
      {{ t('settings.login') }}
    </p>
    <UInput
      v-model="email"
      type="email"
      size="sm"
      autocomplete="email"
      required
      :aria-label="t('settings.email')"
      :placeholder="t('settings.emailPlaceholder')"
    />
    <UInput
      v-model="password"
      type="password"
      size="sm"
      autocomplete="current-password"
      required
      :aria-label="t('settings.password')"
      :placeholder="t('settings.passwordPlaceholder')"
    />
    <UAlert
      v-if="error"
      color="error"
      variant="soft"
      :description="error"
      class="py-1.5 text-xs"
    />
    <UButton
      type="submit"
      color="primary"
      size="sm"
      class="w-full justify-center"
      :loading="loading"
    >
      {{ t('settings.login') }}
    </UButton>
    <NuxtLink
      to="/register"
      class="pt-0.5 text-center text-xs text-gray-400 transition hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-300"
    >
      {{ t('settings.createAccount') }} →
    </NuxtLink>
  </form>
</template>

<script setup lang="ts">
const props = defineProps<{
  error:        string | null;
  loading:      boolean;
  authenticate: (credentials: { email: string, password: string }) => Promise<boolean>;
}>();

const { t } = useI18n();
const email = ref('');
const password = ref('');

/** Submits credentials and clears the fields after a successful login. */
async function submit() {
  const succeeded = await props.authenticate({ email: email.value, password: password.value });
  if (succeeded) {
    email.value = '';
    password.value = '';
  }
}
</script>
