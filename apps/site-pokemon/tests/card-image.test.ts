import { expect, test } from 'bun:test';

import { cardImageKey } from '@tcg-cards/shared/pokemon/card-image';

import {
  cardImagePlaceholderDimensions,
  cardImagePlaceholderUrl,
  resolveCardImageCandidates,
  resolveCardImageSources,
  selectCardImageCandidate,
  selectCardImageSource,
} from '../app/utils/card-image';

const assetBaseUrl = 'https://asset.example';
const defaultSha = 'a'.repeat(64);
const finishSha = 'b'.repeat(64);
const replacementSha = 'c'.repeat(64);
const defaultKey = cardImageKey(defaultSha, 'avif');
const finishKey = cardImageKey(finishSha, 'avif');

test('resolves content-hash paths from different asset bases for all supported formats', () => {
  const sha = 'd'.repeat(64);
  for (const format of ['avif', 'png', 'jpeg', 'webp'] as const) {
    const key = cardImageKey(sha, format);
    const extension = format === 'jpeg' ? 'jpg' : format;
    const [source] = resolveCardImageSources('https://asset.example/cards/', { defaultKey: key });

    expect(source).toBe(`https://asset.example/cards/pokemon/card/${sha.slice(0, 2)}/${sha}.${extension}`);
    expect(resolveCardImageSources('http://localhost:8889', { defaultKey: key })[0])
      .toBe(`http://localhost:8889/pokemon/card/${sha.slice(0, 2)}/${sha}.${extension}`);
    expect(source).not.toContain('cardcorpus');
  }
});

test('prefers the requested finish and falls back to the same print default', () => {
  const resources = {
    defaultKey,
    finishKeys: { reverse_cosmos_holo: finishKey },
  };

  expect(resolveCardImageSources(assetBaseUrl, resources, 'reverse_cosmos_holo')).toEqual([
    `https://asset.example/pokemon/card/${finishKey}`,
    `https://asset.example/pokemon/card/${defaultKey}`,
    cardImagePlaceholderUrl,
  ]);
  expect(resolveCardImageSources(assetBaseUrl, resources)).toEqual([
    `https://asset.example/pokemon/card/${defaultKey}`,
    cardImagePlaceholderUrl,
  ]);
  expect(resolveCardImageSources(assetBaseUrl, resources, 'unknown_finish')).toEqual([
    `https://asset.example/pokemon/card/${defaultKey}`,
    cardImagePlaceholderUrl,
  ]);
});

test('shows finish-only images for their finish and the placeholder for missing images', () => {
  const finishOnly = { finishKeys: { reverse_cosmos_holo: finishKey } };

  expect(resolveCardImageSources(assetBaseUrl, finishOnly, 'reverse_cosmos_holo')).toEqual([
    `https://asset.example/pokemon/card/${finishKey}`,
    cardImagePlaceholderUrl,
  ]);
  expect(resolveCardImageSources(assetBaseUrl, finishOnly)).toEqual([cardImagePlaceholderUrl]);
  expect(resolveCardImageSources(assetBaseUrl, null)).toEqual([cardImagePlaceholderUrl]);
  expect(resolveCardImageSources(assetBaseUrl, { defaultKey: null })).toEqual([cardImagePlaceholderUrl]);
});

test('skips malformed keys and duplicate finish/default URLs', () => {
  expect(resolveCardImageSources(assetBaseUrl, { defaultKey: '../escape.avif' })).toEqual([cardImagePlaceholderUrl]);
  expect(resolveCardImageSources(assetBaseUrl, {
    defaultKey,
    finishKeys: { reverse_cosmos_holo: defaultKey },
  }, 'reverse_cosmos_holo')).toEqual([
    `https://asset.example/pokemon/card/${defaultKey}`,
    cardImagePlaceholderUrl,
  ]);
});

test('load failures advance through fallback sources and settle on the placeholder', () => {
  const sources = resolveCardImageSources(assetBaseUrl, {
    defaultKey,
    finishKeys: { reverse_cosmos_holo: finishKey },
  }, 'reverse_cosmos_holo');
  const [finishUrl, defaultUrl] = sources;

  expect(selectCardImageSource(sources, new Set())).toBe(finishUrl);
  expect(selectCardImageSource(sources, new Set([finishUrl!]))).toBe(defaultUrl);
  expect(selectCardImageSource(sources, new Set([finishUrl!, defaultUrl!]))).toBe(cardImagePlaceholderUrl);
  expect(selectCardImageSource(sources, new Set(sources))).toBe(cardImagePlaceholderUrl);
});

test('keeps stored dimensions alongside each image candidate', () => {
  const resources = {
    defaultKey,
    defaultDimensions: { width: 745, height: 1040 },
    finishKeys:        { reverse_cosmos_holo: finishKey },
    finishDimensions:  { reverse_cosmos_holo: { width: 1040, height: 745 } },
  };
  const candidates = resolveCardImageCandidates(assetBaseUrl, resources, 'reverse_cosmos_holo');

  expect(candidates).toEqual([
    {
      url:        `https://asset.example/pokemon/card/${finishKey}`,
      dimensions: { width: 1040, height: 745 },
    },
    {
      url:        `https://asset.example/pokemon/card/${defaultKey}`,
      dimensions: { width: 745, height: 1040 },
    },
    { url: cardImagePlaceholderUrl, dimensions: cardImagePlaceholderDimensions },
  ]);
  expect(selectCardImageCandidate(candidates, new Set([candidates[0]!.url]))).toEqual(candidates[1]!);
  expect(selectCardImageCandidate(candidates, new Set(candidates.map(candidate => candidate.url))))
    .toEqual(candidates[2]!);
});

test('replacing a ready image changes the resolved content-hash path', () => {
  const before = resolveCardImageSources(assetBaseUrl, { defaultKey })[0];
  const after = resolveCardImageSources(assetBaseUrl, {
    defaultKey: cardImageKey(replacementSha, 'avif'),
  })[0];

  expect(before).not.toBe(after);
  expect(after).toBe(`https://asset.example/pokemon/card/${cardImageKey(replacementSha, 'avif')}`);
});
