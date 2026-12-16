import {
  buildAdvancedSearchDSL,
  createAdvancedSearchState,
  parseAdvancedSearchDSL,
} from '~/utils/advanced-search';
import type {
  AdvancedSearchParseResult,
  AdvancedSearchState,
} from '~/utils/advanced-search';

/** Holds advanced filter state, its generated DSL, and synchronization with the search box. */
export function useAdvancedSearch() {
  const searchInput = useSearchInput();
  const state = ref<AdvancedSearchState>(createAdvancedSearchState());
  const preserved = ref<string[]>([]);
  const dsl = computed(() => buildAdvancedSearchDSL(state.value, preserved.value));

  watch(dsl, value => {
    searchInput.value = value;
  });

  /** Clears every filter value and any preserved DSL term. */
  function reset() {
    state.value = createAdvancedSearchState();
    preserved.value = [];
    searchInput.value = '';
  }

  /** Replaces form state from one existing query and returns the parse result. */
  function load(text: string): AdvancedSearchParseResult {
    const fresh = createAdvancedSearchState();
    const result = parseAdvancedSearchDSL(text, fresh);
    state.value = fresh;
    preserved.value = result.preserved;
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
