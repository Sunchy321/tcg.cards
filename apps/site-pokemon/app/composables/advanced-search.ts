import {
  buildAdvancedSearchDSL,
  createAdvancedSearchState,
  parseAdvancedSearchDSL,
} from '~/utils/advanced-search';
import type {
  PokemonAdvancedParseResult,
  PokemonAdvancedSearchState,
} from '~/utils/advanced-search';

/** Holds advanced filter state, its generated DSL, and synchronization with the search box. */
export function useAdvancedSearch() {
  const searchInput = useSearchInput();
  const state = ref<PokemonAdvancedSearchState>(createAdvancedSearchState());
  const preserved = ref<string[]>([]);
  const internalSync = ref(false);

  watch(
    searchInput,
    value => {
      if (internalSync.value) {
        internalSync.value = false;
        return;
      }

      const fresh = createAdvancedSearchState();
      const result = parseAdvancedSearchDSL(value ?? '', fresh);
      state.value = fresh;
      preserved.value = result.preserved;
    },
    { immediate: true },
  );

  const dsl = computed(() => buildAdvancedSearchDSL(state.value, preserved.value));

  watch(
    state,
    newState => {
      const next = buildAdvancedSearchDSL(newState, preserved.value);
      if (next !== (searchInput.value ?? '')) {
        internalSync.value = true;
        searchInput.value = next;
      }
    },
    { deep: true },
  );

  /** Clears every filter value and any preserved DSL term. */
  function reset() {
    state.value = createAdvancedSearchState();
    preserved.value = [];
    if ((searchInput.value ?? '') !== '') {
      internalSync.value = true;
      searchInput.value = '';
    }
  }

  /** Replaces form state from one existing query and returns the parse result. */
  function load(text: string): PokemonAdvancedParseResult {
    const fresh = createAdvancedSearchState();
    const result = parseAdvancedSearchDSL(text, fresh);
    state.value = fresh;
    preserved.value = result.preserved;
    if (searchInput.value !== text) {
      internalSync.value = true;
      searchInput.value = text;
    }
    return result;
  }

  return {
    state,
    dsl,
    preserved,
    reset,
    load,
  };
}
