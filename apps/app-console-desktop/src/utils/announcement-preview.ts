/** Holds one locally loaded preview for a specific card, side and language. */
export interface SidePreview {
  cardId:    string;
  side:      string;
  lang:      string;
  hash:      string;
  category:  string;
  template:  string;
  base64:    string;
  mimeType?: string;
  /** Whether the image is a transient preview or a persisted storage image. */
  source:    'preview' | 'storage';
}

/** Merges successfully loaded previews without discarding unaffected cards, sides or languages. */
export function mergePreviews(current: SidePreview[], replacements: SidePreview[]) {
  const merged = new Map(current.map(preview => [`${preview.cardId}\0${preview.side}\0${preview.lang}`, preview]));

  for (const preview of replacements) {
    merged.set(`${preview.cardId}\0${preview.side}\0${preview.lang}`, preview);
  }

  return [...merged.values()];
}

/** Selects the requested card, language, and side, preferring Chinese then English for all languages. */
export function selectPreview(previews: SidePreview[], side: string, lang: string, cardId?: string) {
  const sidePreviews = previews.filter(preview =>
    preview.side === side && (cardId == null || preview.cardId === cardId),
  );

  if (lang !== 'all') {
    return sidePreviews.find(preview => preview.lang === lang);
  }

  return sidePreviews.find(preview => preview.lang === 'zhs')
    ?? sidePreviews.find(preview => preview.lang === 'en');
}
