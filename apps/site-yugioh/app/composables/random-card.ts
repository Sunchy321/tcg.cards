/** Defines the random card action shared by Yu-Gi-Oh! headers. */
export function getYugiohRandomAction() {
  return { id: 'random', icon: 'lucide:shuffle', label: '随机卡牌' };
}

/** Opens a freshly selected card and reports failures without leaving the current page. */
export function useYugiohRandomAction() {
  const router = useRouter();
  const toast = useToast();
  let pending = false;

  return {
    ...getYugiohRandomAction(),
    handler: async () => {
      if (pending) {
        return;
      }

      pending = true;
      const currentRoute = router.currentRoute.value;

      try {
        const id = await $fetch('/api/yugioh/random-card');

        if (router.currentRoute.value === currentRoute) {
          await router.push(`/cards/${encodeURIComponent(id)}`);
        }
      } catch {
        if (router.currentRoute.value === currentRoute) {
          toast.add({ title: '暂时无法随机选卡', description: '请稍后重试。', color: 'error' });
        }
      } finally {
        pending = false;
      }
    },
  };
}
