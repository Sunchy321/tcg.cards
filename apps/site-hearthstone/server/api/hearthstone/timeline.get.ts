import { timeline, timelineAssetKey } from '@tcg-cards/model/hearthstone/schema/timeline';

/** Reads and validates a timeline from the configured asset service. */
async function fetchTimeline(url: string) {
  return timeline.parse(await $fetch(url, { timeout: 3000, retry: 0 }));
}

const readCachedTimeline = defineCachedFunction(fetchTimeline, { name: 'hearthstone-timeline', maxAge: 60 });

export default defineEventHandler(async event => {
  const { public: { assetBaseUrl } } = useRuntimeConfig(event);
  const url = new URL(timelineAssetKey, `${String(assetBaseUrl).replace(/\/+$/, '')}/`).toString();
  const snapshot = await (import.meta.dev ? fetchTimeline(url) : readCachedTimeline(url));
  setResponseHeader(event, 'Cache-Control', 'public, max-age=60');
  return snapshot;
});
