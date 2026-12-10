// Advanced search puts these controls next to each other in both old and new links.
const advancedFilters = /(?:^|\s)lang:(?:zhs|en|ja) field:(?:name|card_text|pendulum_text|number)(?:\s|$)/;

// Synchronizes typed keywords with the shared search box and hides generated filters.
export function useSearchInput() {
  const route = useRoute();
  const input = useState('search-input', () => '');

  watch(
    () => [route.path, route.query.q] as const,
    ([path, query]) => {
      if (path === '/search') {
        const q = typeof query === 'string' ? query : '';
        input.value = advancedFilters.test(q) ? '' : q;
      }
    },
    { immediate: true },
  );

  return input;
}
