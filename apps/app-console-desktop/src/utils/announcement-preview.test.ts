import { expect, test } from 'bun:test';

import { mergePreviews, selectPreview, type SidePreview } from './announcement-preview';

const preview = (cardId: string, side: string, lang = 'en'): SidePreview => ({
  cardId, side, lang, hash: '', category: '', template: '', base64: '', source: 'storage',
});

test('keeps previews for different cards on the same side and language', () => {
  const merged = mergePreviews([preview('CORE_A', 'curr')], [preview('A', 'curr')]);

  expect(merged.map(item => item.cardId)).toEqual(['CORE_A', 'A']);
  expect(selectPreview(merged, 'curr', 'en', 'A')?.cardId).toBe('A');
  expect(selectPreview(merged, 'curr', 'en')?.cardId).toBe('CORE_A');
});
