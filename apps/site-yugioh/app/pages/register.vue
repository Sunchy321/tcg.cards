<template>
  <AccountRegisterForm
    :error="registrationError"
    :loading="registering"
    :submit-registration="register"
  />
</template>

<script setup lang="ts">
definePageMeta({ layout: 'main' });

const { t } = useI18n();
const toast = useToast();
const router = useRouter();
const session = authClient.useSession();

useTitle(() => t('settings.register'));

watchEffect(() => {
  if (session.value.data != null) {
    router.replace('/settings');
  }
});

const registrationError = ref<string | null>(null);
const registering = ref(false);

/** Creates an account with the submitted profile and credentials. */
async function register(credentials: { name: string; email: string; password: string }) {
  registering.value = true;
  registrationError.value = null;

  try {
    const { error } = await authClient.signUp.email(credentials);
    if (error) {
      registrationError.value = t('settings.registerFailed');
      return;
    }

    toast.add({ title: t('settings.registerSuccess'), color: 'success' });
    await router.push('/settings');
  } catch {
    registrationError.value = t('settings.registerFailed');
  } finally {
    registering.value = false;
  }
}
</script>
