/** Shares one series catalog between browsing, card details, and date badges. */
export function useHearthstoneSets() {
  const { $orpc } = useNuxtApp();
  return useAsyncData('hearthstone-sets', () => $orpc.hearthstone.set.list(), {
    default:       () => [],
    dedupe:        'defer',
    getCachedData: (key, app, { cause }) => cause === 'initial' ? app.payload.data[key] ?? app.static.data[key] : undefined,
  });
}
