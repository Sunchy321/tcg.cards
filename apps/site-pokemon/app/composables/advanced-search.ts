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
  let syncingFromInput = false;
  let syncingFromForm = false;

  /** Replaces form state from one search box value without normalizing the box text back. */
  function applyInputValue(value: string): PokemonAdvancedParseResult {
    const fresh = createAdvancedSearchState();
    const result = parseAdvancedSearchDSL(value, fresh);
    syncingFromInput = true;
    try {
      state.value = fresh;
      preserved.value = result.preserved;
    } finally {
      syncingFromInput = false;
    }
    return result;
  }

  watch(
    searchInput,
    value => {
      if (syncingFromForm) {
        return;
      }

      applyInputValue(value ?? '');
    },
    { immediate: true, flush: 'sync' },
  );

  const dsl = computed(() => buildAdvancedSearchDSL(state.value, preserved.value));

  watch(
    [state, preserved],
    () => {
      if (syncingFromInput) {
        return;
      }

      const next = dsl.value;
      if (next !== (searchInput.value ?? '')) {
        syncingFromForm = true;
        try {
          searchInput.value = next;
        } finally {
          syncingFromForm = false;
        }
      }
    },
    { deep: true, flush: 'sync' },
  );

  /** Clears every filter value and any preserved DSL term. */
  function reset() {
    syncingFromInput = true;
    try {
      state.value = createAdvancedSearchState();
      preserved.value = [];
    } finally {
      syncingFromInput = false;
    }
    if ((searchInput.value ?? '') !== '') {
      syncingFromForm = true;
      try {
        searchInput.value = '';
      } finally {
        syncingFromForm = false;
      }
    }
  }

  /** Replaces form state from one existing query and returns the parse result. */
  function load(text: string): PokemonAdvancedParseResult {
    const result = applyInputValue(text);
    if (searchInput.value !== text) {
      syncingFromForm = true;
      try {
        searchInput.value = text;
      } finally {
        syncingFromForm = false;
      }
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
