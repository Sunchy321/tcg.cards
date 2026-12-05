export default defineNuxtPlugin(() => {
  const router = useRouter();
  const title = useTitle();
  const titleType = useTitleType();

  router.beforeEach((to, from) => {
    const toParams: Record<string, unknown> = to.params;
    const fromParams: Record<string, unknown> = from.params;
    const param = to.meta.titleParam;
    const value = param == null ? undefined : toParams[param];
    const keepTitle = param != null && param === from.meta.titleParam
      && typeof value === 'string' && value === fromParams[param];
    if (to.meta.title != null || !keepTitle) {
      title.value = to.meta.title ?? '';
    }
    titleType.value = to.meta.titleType ?? 'text';
  });

  // initialize
  const route = useRoute();
  title.value = route.meta.title ?? '';
  titleType.value = route.meta.titleType ?? 'text';
});
