import type { Format } from '@tcg-cards/model/pokemon/card-image';

/** Width requested from the CardCorpus sized-picture endpoint. */
export const cardCorpusImageWidth = 960;

/** Folder under the asset root holding Pokémon card images. */
export const cardImageFolder = 'pokemon/card';

const sha256Pattern = /^[0-9a-f]{64}$/;
const cardCorpusPictureIdPattern = /^[0-9a-f]{32}$/;

/** Canonical filename extension for a validated image format. */
export function cardImageExtension(format: Format): string {
  return format === 'jpeg' ? 'jpg' : format;
}

/** MIME type used to preview a local image file. */
export function cardImageMimeType(format: Format): string {
  switch (format) {
  case 'avif': return 'image/avif';
  case 'png': return 'image/png';
  case 'jpeg': return 'image/jpeg';
  case 'webp': return 'image/webp';
  }
}

/** Canonical format inferred from a stored filename extension. */
export function cardImageFormatFromExtension(extension: string): Format | null {
  const normalized = extension.toLowerCase().replace(/^\./, '');
  if (normalized === 'avif') return 'avif';
  if (normalized === 'png') return 'png';
  if (normalized === 'jpg' || normalized === 'jpeg') return 'jpeg';
  if (normalized === 'webp') return 'webp';
  return null;
}

/** Whether a value is a lowercase 64-digit SHA-256 digest. */
export function isCardImageSha256(value: string): boolean {
  return sha256Pattern.test(value);
}

/** Content-addressed key relative to the Pokémon card image root. */
export function cardImageKey(sha256: string, format: Format): string {
  if (!isCardImageSha256(sha256)) {
    throw new Error('Card image digest must be 64 lowercase hexadecimal characters.');
  }
  return `${sha256.slice(0, 2)}/${sha256}.${cardImageExtension(format)}`;
}

/** Splits one image key into path segments while rejecting traversal segments. */
export function cardImageKeySegments(key: string): string[] {
  const segments = key.split('/');
  if (segments.length !== 2) {
    throw new Error('Card image key must contain an index folder and a filename.');
  }
  const [prefix, file] = segments;
  if (!prefix || !file || !/^[0-9a-f]{2}$/.test(prefix) || !/^[0-9a-f]{64}\.(?:avif|png|jpg|webp)$/.test(file)) {
    throw new Error('Card image key is invalid.');
  }
  return segments;
}

/** Public asset address for one content-addressed card image key. */
export function cardImageUrl(assetBaseUrl: string, key: string): string {
  const segments = cardImageKeySegments(key);
  const base = assetBaseUrl.replace(/\/+$/, '');
  return `${base}/${cardImageFolder}/${segments.join('/')}`;
}

/** Expands the CardCorpus picture URL template for one source picture id at the requested width. */
export function cardCorpusPictureUrl(
  template: string,
  pictureId: string,
  width: number = cardCorpusImageWidth,
): string {
  if (!cardCorpusPictureIdPattern.test(pictureId)) {
    throw new Error('CardCorpus picture id must be 32 lowercase hexadecimal characters.');
  }
  if (!Number.isInteger(width) || width <= 0) {
    throw new Error('CardCorpus picture width must be a positive integer.');
  }
  if (!template.includes('{width}') || !template.includes('{id}')) {
    throw new Error('CardCorpus picture URL template must contain {width} and {id}.');
  }
  return template
    .replaceAll('{width}', String(width))
    .replaceAll('{id}', pictureId);
}
