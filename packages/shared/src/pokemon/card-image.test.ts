import { describe, expect, test } from 'bun:test';

import {
  cardCorpusImageWidth,
  cardCorpusPictureUrl,
  cardImageExtension,
  cardImageKey,
  cardImageKeySegments,
  cardImageMimeType,
  cardImageUrl,
} from './card-image';

const sha = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
const pictureId = '0123456789abcdef0123456789abcdef';

describe('Pokémon card image addressing', () => {
  test('derives content-addressed keys, extensions and mime types per format', () => {
    expect(cardImageKey(sha, 'avif')).toBe(`ab/${sha}.avif`);
    expect(cardImageKey(sha, 'jpeg')).toBe(`ab/${sha}.jpg`);
    expect(cardImageExtension('png')).toBe('png');
    expect(cardImageMimeType('avif')).toBe('image/avif');
    expect(cardImageMimeType('jpeg')).toBe('image/jpeg');
    expect(cardImageKeySegments(`ab/${sha}.webp`)).toEqual(['ab', `${sha}.webp`]);
    expect(() => cardImageKey('not-a-digest', 'avif')).toThrow();
    expect(() => cardImageKeySegments(`../${sha}.avif`)).toThrow();
  });

  test('builds public asset URLs from the configured base and rejects malformed keys', () => {
    expect(cardImageUrl('https://asset.example/', `ab/${sha}.avif`))
      .toBe(`https://asset.example/pokemon/card/ab/${sha}.avif`);
    expect(() => cardImageUrl('https://asset.example', 'large/a.png')).toThrow();
  });

  test('expands the CardCorpus template at the 960 tier only', () => {
    const template = 'https://img.example/s1/{width}/{id}.avif';
    expect(cardCorpusImageWidth).toBe(960);
    expect(cardCorpusPictureUrl(template, pictureId)).toBe(`https://img.example/s1/960/${pictureId}.avif`);
    expect(() => cardCorpusPictureUrl('https://img.example/{id}.avif', pictureId)).toThrow();
    expect(() => cardCorpusPictureUrl(template, 'short')).toThrow();
  });
});
