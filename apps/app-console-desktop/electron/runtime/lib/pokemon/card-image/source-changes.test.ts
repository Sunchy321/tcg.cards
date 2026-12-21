import { afterEach, describe, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';

import type { Review } from '@tcg-cards/model/pokemon/card-image';

import type { ManualHistoryWrite } from './manual';
import {
  downloadSourceImage,
  type AssetRecord,
  type Repository,
  type SourceFileRecord,
} from './pipeline';
import { writeCardImageFile } from './source';
import {
  CardImageReviewError,
  bindDownloadedSource,
  reconcileSourceTransitions,
  resolveReview,
  type AssociationWrite,
  type ReviewUpdate,
  type ReviewWrite,
  type SourceAssetState,
  type SourceChangeContext,
  type SourceChangeRepository,
  type SourceTargetState,
} from './source-changes';

const template = 'https://img.example/s1/{width}/{id}.avif';
const now = new Date('2026-12-21T00:00:00Z');
const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

/** Builds a 32-character lowercase picture id filled with one character. */
function picture(character: string): string {
  return character.repeat(32);
}

/** Builds a stable local asset key label for deterministic state tests. */
function keyOf(label: string): string {
  return `asset-${label}`;
}

/** Builds one valid AVIF payload with a distinct color for pipeline tests. */
async function makeAvif(background: string): Promise<Uint8Array> {
  const buffer = await sharp({
    create: { width: 8, height: 8, channels: 3, background },
  }).avif().toBuffer();
  return new Uint8Array(buffer);
}

/** One in-memory target row used by source-change state tests. */
interface MemoryTarget {
  id:              string;
  active:          boolean;
  sourcePictureId: string | null;
  slotKind:        'source' | 'default' | 'finish';
  finish:          string | null;
  printCardId:     string | null;
  printSet:        string | null;
  printNumber:     string | null;
  printLang:       string | null;
  sourceSetId:     string;
  sourceCardId:    string;
  sourceVariantId: string;
}

/** One in-memory association row storing manual and accepted source keys. */
interface MemoryAssociation {
  manualAssetKey:  string | null;
  sourcePictureId: string | null;
}

/** Creates an in-memory repository and mutable stores for deterministic review tests. */
function createWorld() {
  const targets = new Map<string, MemoryTarget>();
  const associations = new Map<string, MemoryAssociation>();
  const sourceAssets = new Map<string, SourceAssetState>();
  const readyKeys = new Set<string>();
  const reviews: Review[] = [];
  const history: ManualHistoryWrite[] = [];
  const pipelineFiles = new Map<string, SourceFileRecord>();
  const pipelineAssets = new Map<string, AssetRecord>();

  /** Copies one review so callers cannot mutate stored state by reference. */
  function cloneReview(review: Review): Review {
    return {
      ...review,
      candidates:       [...review.candidates],
      resolutionDetail: { ...review.resolutionDetail },
    };
  }

  const repository: SourceChangeRepository = {
    async getTarget(targetId: string): Promise<SourceTargetState | null> {
      const target = targets.get(targetId);
      if (!target) {
        return null;
      }
      const association = associations.get(targetId);
      return {
        ...target,
        manualAssetKey:             association?.manualAssetKey ?? null,
        associationSourcePictureId: association?.sourcePictureId ?? null,
      };
    },

    async getTargets(targetIds: readonly string[]): Promise<SourceTargetState[]> {
      const states: SourceTargetState[] = [];
      for (const targetId of targetIds) {
        const target = targets.get(targetId);
        if (!target) {
          continue;
        }
        const association = associations.get(targetId);
        states.push({
          ...target,
          manualAssetKey:             association?.manualAssetKey ?? null,
          associationSourcePictureId: association?.sourcePictureId ?? null,
        });
      }
      return states;
    },

    async getSourceAssets(sourcePictureIds: readonly string[]): Promise<Map<string, SourceAssetState>> {
      const assets = new Map<string, SourceAssetState>();
      for (const sourcePictureId of sourcePictureIds) {
        const asset = sourceAssets.get(sourcePictureId);
        if (asset) {
          assets.set(sourcePictureId, { ...asset });
        }
      }
      return assets;
    },

    async getSourceAsset(sourcePictureId: string): Promise<SourceAssetState | null> {
      const asset = sourceAssets.get(sourcePictureId);
      return asset ? { ...asset } : null;
    },

    async getReview(reviewId: string): Promise<Review | null> {
      const review = reviews.find(row => row.id === reviewId);
      return review ? cloneReview(review) : null;
    },

    async listReviews(targetId: string): Promise<Review[]> {
      return reviews
        .filter(review => review.targetId === targetId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
        .map(cloneReview);
    },

    async insertReview(write: ReviewWrite): Promise<Review> {
      const review: Review = {
        id:                       randomUUID(),
        targetId:                 write.targetId,
        kind:                     write.kind,
        status:                   'pending',
        currentAssetKey:          write.currentAssetKey,
        currentSourcePictureId:   write.currentSourcePictureId,
        candidateSourcePictureId: write.candidateSourcePictureId,
        candidateAssetKey:        write.candidateAssetKey,
        candidates:               [...write.candidates],
        resolution:               null,
        resolutionDetail:         {},
        resolvedAt:               null,
        createdAt:                write.at.toISOString(),
        updatedAt:                write.at.toISOString(),
      };
      reviews.push(review);
      return cloneReview(review);
    },

    async updateReview(reviewId: string, update: ReviewUpdate): Promise<Review> {
      const index = reviews.findIndex(review => review.id === reviewId);
      if (index < 0) {
        throw new Error('Missing review.');
      }
      const current = reviews[index]!;
      const updated: Review = { ...current, updatedAt: update.updatedAt.toISOString() };
      if (update.currentAssetKey !== undefined) {
        updated.currentAssetKey = update.currentAssetKey;
      }
      if (update.currentSourcePictureId !== undefined) {
        updated.currentSourcePictureId = update.currentSourcePictureId;
      }
      if (update.candidateAssetKey !== undefined) {
        updated.candidateAssetKey = update.candidateAssetKey;
      }
      if (update.candidates !== undefined) {
        updated.candidates = [...update.candidates];
      }
      if (update.status !== undefined) {
        updated.status = update.status;
      }
      if (update.resolution !== undefined) {
        updated.resolution = update.resolution;
      }
      if (update.resolutionDetail !== undefined) {
        updated.resolutionDetail = { ...update.resolutionDetail };
      }
      if (update.resolvedAt !== undefined) {
        updated.resolvedAt = update.resolvedAt ? update.resolvedAt.toISOString() : null;
      }
      reviews[index] = updated;
      return cloneReview(updated);
    },

    async supersedePendingReviews(targetIds: readonly string[], at: Date): Promise<void> {
      const ids = new Set(targetIds);
      for (const review of reviews) {
        if (ids.has(review.targetId) && review.status === 'pending') {
          review.status = 'superseded';
          review.updatedAt = at.toISOString();
        }
      }
    },

    async setAssociationSource(
      targetId: string,
      sourcePictureId: string,
      _at: Date,
    ): Promise<void> {
      const existing = associations.get(targetId);
      associations.set(targetId, {
        manualAssetKey: existing?.manualAssetKey ?? null,
        sourcePictureId,
      });
    },

    async setAssociationManualSource(input: AssociationWrite): Promise<void> {
      associations.set(input.targetId, {
        manualAssetKey:  input.manualAssetKey,
        sourcePictureId: input.sourcePictureId,
      });
    },

    async insertManualHistory(write: ManualHistoryWrite): Promise<void> {
      history.push({ ...write, createdAt: new Date(write.createdAt) });
    },

    async assignImageToTarget(input): Promise<void> {
      if (input.manualAssetKey != null || input.sourcePictureId != null) {
        associations.set(input.toTargetId, {
          manualAssetKey:  input.manualAssetKey,
          sourcePictureId: input.sourcePictureId,
        });
      }
      associations.delete(input.fromTargetId);
      for (const entry of history) {
        if (entry.targetId === input.fromTargetId) {
          entry.targetId = input.toTargetId;
        }
      }
      const old = targets.get(input.fromTargetId);
      if (old) {
        old.active = false;
        old.sourcePictureId = null;
        old.slotKind = 'source';
        old.finish = null;
        old.printCardId = null;
        old.printSet = null;
        old.printNumber = null;
        old.printLang = null;
      }
      for (const review of reviews) {
        if (review.id === input.reviewId || review.status !== 'pending') continue;
        const onOldTarget = review.targetId === input.fromTargetId;
        const competingCandidate = review.kind === 'association_ambiguous'
          && review.candidates.some(candidate => candidate.targetId === input.toTargetId);
        if (!onOldTarget && !competingCandidate) continue;
        review.status = 'superseded';
        review.updatedAt = input.at.toISOString();
      }
      if (input.manualAssetKey != null) {
        for (const review of reviews) {
          if (review.targetId !== input.toTargetId || review.status !== 'pending') continue;
          review.currentAssetKey = input.manualAssetKey;
          review.updatedAt = input.at.toISOString();
        }
      }
    },
  };

  /** Builds the download pipeline repository backed by the same in-memory source mappings. */
  function pipelineRepository(): Repository {
    return {
      async findSourceFile(sourcePictureId: string): Promise<SourceFileRecord | null> {
        return pipelineFiles.get(sourcePictureId) ?? null;
      },

      async saveSourceImage(asset, sourceFile) {
        pipelineAssets.set(asset.key, asset);
        pipelineFiles.set(sourceFile.sourcePictureId, {
          sourcePictureId: sourceFile.sourcePictureId,
          assetKey:        sourceFile.assetKey,
          sourceUrl:       sourceFile.sourceUrl,
          format:          sourceFile.format,
          sha256:          sourceFile.sha256,
          byteSize:        sourceFile.byteSize,
        });
        sourceAssets.set(sourceFile.sourcePictureId, {
          key:      sourceFile.assetKey,
          byteSize: sourceFile.byteSize,
        });
      },
    };
  }

  return {
    targets,
    associations,
    sourceAssets,
    readyKeys,
    reviews,
    history,
    repository,
    pipelineRepository,
    pipelineFiles,
    pipelineAssets,
  };
}

/** Registers one target row, optionally with an active association. */
function addTarget(
  world: ReturnType<typeof createWorld>,
  overrides: Partial<MemoryTarget> = {},
  association?: Partial<MemoryAssociation>,
): MemoryTarget {
  const id = overrides.id ?? randomUUID();
  const target: MemoryTarget = {
    id,
    active:          true,
    sourcePictureId: null,
    slotKind:        'default',
    finish:          null,
    printCardId:     'pikachu--abcd',
    printSet:        'english/base-set',
    printNumber:     '025/165',
    printLang:       'en',
    sourceSetId:     'english/base-set',
    sourceCardId:    '025',
    sourceVariantId: 'non-holo',
    ...overrides,
  };
  world.targets.set(id, target);
  if (association) {
    world.associations.set(id, {
      manualAssetKey:  association.manualAssetKey ?? null,
      sourcePictureId: association.sourcePictureId ?? null,
    });
  }
  return target;
}

/** Registers one mapped source image and marks its asset file ready when requested. */
function seedSource(
  world: ReturnType<typeof createWorld>,
  sourcePictureId: string,
  assetKey: string,
  ready = true,
): void {
  world.sourceAssets.set(sourcePictureId, { key: assetKey, byteSize: 100 });
  if (ready) {
    world.readyKeys.add(assetKey);
  }
}

/** Builds a deterministic review context backed by in-memory file readiness markers. */
function stateContext(world: ReturnType<typeof createWorld>): SourceChangeContext {
  return {
    repository:  world.repository,
    imageRoot:   null,
    now:         () => now,
    isFileReady: async key => world.readyKeys.has(key),
  };
}

/** Updates one target's latest source and reconciles that projection transition. */
async function applySourceChange(
  world: ReturnType<typeof createWorld>,
  context: SourceChangeContext,
  targetId: string,
  nextSourcePictureId: string | null,
): Promise<void> {
  const target = world.targets.get(targetId);
  if (!target) {
    throw new Error('Missing target.');
  }
  const previousSourcePictureId = target.sourcePictureId;
  target.sourcePictureId = nextSourcePictureId;
  await reconcileSourceTransitions(context, [{
    targetId,
    previousSourcePictureId,
    nextSourcePictureId,
  }], now);
}

describe('Pokémon card image source changes', () => {
  test('keeps source A until replacement B is ready, survives a failed attempt, and switches after retry', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-source-change-'));
    roots.push(root);
    const world = createWorld();
    const target = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      sourcePictureId: picture('a'),
    });
    const bytesA = await makeAvif('#aa0000');
    const shaA = createHash('sha256').update(bytesA).digest('hex');
    const writtenA = await writeCardImageFile({
      root,
      sha256: shaA,
      format: 'avif',
      bytes:  bytesA,
    });
    seedSource(world, picture('a'), writtenA.key, true);
    const context: SourceChangeContext = {
      repository: world.repository,
      imageRoot:  root,
      now:        () => now,
    };

    await applySourceChange(world, context, target.id, picture('b'));

    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('a'),
    });
    expect(world.sourceAssets.has(picture('b'))).toBe(false);
    expect(world.reviews).toHaveLength(0);

    // The first replacement attempt fails before persistence, leaving A displayed.
    let served = false;
    const failingFetcher = async () => new Response('unavailable', { status: 503 });
    await expect(downloadSourceImage({
      imageRoot:  root,
      template,
      repository: world.pipelineRepository(),
      fetcher:    failingFetcher,
    }, picture('b'))).rejects.toMatchObject({ code: 'DOWNLOAD_HTTP_ERROR' });
    expect(world.associations.get(target.id)?.sourcePictureId).toBe(picture('a'));
    expect(world.sourceAssets.has(picture('b'))).toBe(false);

    // A successful retry saves B and binding switches the accepted source.
    const bytesB = await makeAvif('#00bb00');
    const successFetcher = async () => {
      served = true;
      return new Response(Uint8Array.from(bytesB), { status: 200 });
    };
    const downloaded = await downloadSourceImage({
      imageRoot:  root,
      template,
      repository: world.pipelineRepository(),
      fetcher:    successFetcher,
      now:        () => now,
    }, picture('b'));
    expect(served).toBe(true);
    expect(downloaded.status).toBe('downloaded');
    await bindDownloadedSource(context, picture('b'), [target.id], now);
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('b'),
    });
    expect(world.sourceAssets.get(picture('b'))).toEqual({
      key:      downloaded.assetKey,
      byteSize: bytesB.byteLength,
    });
  });

  test('switches automatically during projection sync when the replacement is already locally ready', async () => {
    const world = createWorld();
    const target = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      sourcePictureId: picture('a'),
    });
    seedSource(world, picture('a'), keyOf('a'), true);
    seedSource(world, picture('b'), keyOf('b'), true);
    const context = stateContext(world);

    await applySourceChange(world, context, target.id, picture('b'));

    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('b'),
    });
    expect(world.reviews).toHaveLength(0);
  });

  test('keeps the manual image on source update, reveals a ready candidate review, and can keep the manual image', async () => {
    const world = createWorld();
    const target = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    const context = stateContext(world);

    await applySourceChange(world, context, target.id, picture('b'));

    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    expect(world.reviews).toHaveLength(1);
    const pending = world.reviews[0]!;
    expect(pending).toMatchObject({
      kind:                     'source_update_conflict',
      status:                   'pending',
      currentAssetKey:          keyOf('manual'),
      currentSourcePictureId:   picture('a'),
      candidateSourcePictureId: picture('b'),
      candidateAssetKey:        null,
    });

    await expect(resolveReview(context, {
      reviewId:   pending.id,
      resolution: 'keep_manual',
    })).rejects.toMatchObject({ code: 'SOURCE_NOT_READY' });
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });

    // Completing B's download reveals the candidate preview without replacing the manual image.
    seedSource(world, picture('b'), keyOf('b'), true);
    await bindDownloadedSource(context, picture('b'), [target.id], now);
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    expect(world.reviews[0]).toMatchObject({
      status:            'pending',
      candidateAssetKey: keyOf('b'),
    });

    const resolved = await resolveReview(context, {
      reviewId:   pending.id,
      resolution: 'keep_manual',
    });
    expect(resolved).toMatchObject({
      status:     'resolved',
      resolution: 'keep_manual',
      resolvedAt: now.toISOString(),
    });
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('b'),
    });
    expect(world.history).toHaveLength(0);
  });

  test('adopts the ready source image in place of the manual override with restore history', async () => {
    const world = createWorld();
    const target = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    seedSource(world, picture('b'), keyOf('b'), true);
    const context = stateContext(world);

    await applySourceChange(world, context, target.id, picture('b'));
    const pending = world.reviews[0]!;
    expect(pending.candidateAssetKey).toBe(keyOf('b'));

    const resolved = await resolveReview(context, {
      reviewId:   pending.id,
      resolution: 'use_source',
    });
    expect(resolved).toMatchObject({
      status:     'resolved',
      resolution: 'use_source',
      resolvedAt: now.toISOString(),
    });
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('b'),
    });
    expect(world.history).toHaveLength(1);
    expect(world.history[0]).toMatchObject({
      targetId:                target.id,
      action:                  'restore_source',
      printCardId:             target.printCardId,
      printSet:                target.printSet,
      printNumber:             target.printNumber,
      printLang:               target.printLang,
      sourceSetId:             target.sourceSetId,
      sourceCardId:            target.sourceCardId,
      sourceVariantId:         target.sourceVariantId,
      previousAssetKey:        keyOf('manual'),
      previousManualAssetKey:  keyOf('manual'),
      previousSourcePictureId: picture('a'),
      assetKey:                null,
      sourcePictureId:         picture('b'),
      createdAt:               now,
    });
  });

  test('keeps the current image when the source is withdrawn and opens a withdrawal review', async () => {
    const world = createWorld();
    const sourceTarget = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      sourcePictureId: picture('a'),
    });
    const manualTarget = addTarget(world, {
      sourcePictureId: picture('a'),
      printNumber:     '026/165',
    }, {
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    const emptyTarget = addTarget(world, {
      sourcePictureId: picture('a'),
      printNumber:     '027/165',
    });
    seedSource(world, picture('a'), keyOf('a'), true);
    const context = stateContext(world);

    await applySourceChange(world, context, sourceTarget.id, null);
    await applySourceChange(world, context, manualTarget.id, null);
    await applySourceChange(world, context, emptyTarget.id, null);

    expect(world.associations.get(sourceTarget.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('a'),
    });
    expect(world.associations.get(manualTarget.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    expect(world.associations.has(emptyTarget.id)).toBe(false);
    expect(world.reviews).toHaveLength(2);
    const sourceReview = world.reviews.find(review => review.targetId === sourceTarget.id)!;
    expect(sourceReview).toMatchObject({
      kind:                     'source_withdrawn',
      status:                   'pending',
      currentAssetKey:          keyOf('a'),
      currentSourcePictureId:   picture('a'),
      candidateSourcePictureId: null,
      candidateAssetKey:        null,
    });
    const manualReview = world.reviews.find(review => review.targetId === manualTarget.id)!;
    expect(manualReview).toMatchObject({
      kind:                   'source_withdrawn',
      currentAssetKey:        keyOf('manual'),
      currentSourcePictureId: picture('a'),
    });

    const kept = await resolveReview(context, {
      reviewId:   sourceReview.id,
      resolution: 'keep_current',
    });
    expect(kept).toMatchObject({
      status:     'resolved',
      resolution: 'keep_current',
      resolvedAt: now.toISOString(),
    });
    expect(world.associations.get(sourceTarget.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('a'),
    });

    // A later replacement source switches the withdrawn target once ready.
    seedSource(world, picture('c'), keyOf('c'), true);
    await applySourceChange(world, context, sourceTarget.id, picture('c'));
    expect(world.associations.get(sourceTarget.id)?.sourcePictureId).toBe(picture('c'));
    expect(world.reviews).toHaveLength(2);
  });

  test('supersedes earlier update reviews and ignores stale download results across consecutive updates', async () => {
    const world = createWorld();
    const target = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    const context = stateContext(world);

    await applySourceChange(world, context, target.id, picture('b'));
    const firstReview = world.reviews[0]!;
    await applySourceChange(world, context, target.id, picture('c'));

    const updatedFirst = world.reviews.find(review => review.id === firstReview.id)!;
    expect(updatedFirst.status).toBe('superseded');
    const pendingReviews = world.reviews.filter(review => review.status === 'pending');
    expect(pendingReviews).toHaveLength(1);
    const secondReview = pendingReviews[0]!;
    expect(secondReview).toMatchObject({
      kind:                     'source_update_conflict',
      candidateSourcePictureId: picture('c'),
      candidateAssetKey:        null,
    });
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });

    // A late B download result must not touch the newer C review or the association.
    seedSource(world, picture('b'), keyOf('b'), true);
    await bindDownloadedSource(context, picture('b'), [target.id], now);
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    expect(world.reviews.find(review => review.id === firstReview.id)?.status).toBe('superseded');
    expect(world.reviews.find(review => review.id === secondReview.id)).toMatchObject({
      status:            'pending',
      candidateAssetKey: null,
    });

    await expect(resolveReview(context, {
      reviewId:   firstReview.id,
      resolution: 'keep_manual',
    })).rejects.toBeInstanceOf(CardImageReviewError);
    await expect(resolveReview(context, {
      reviewId:   firstReview.id,
      resolution: 'keep_manual',
    })).rejects.toMatchObject({ code: 'REVIEW_NOT_PENDING' });

    seedSource(world, picture('c'), keyOf('c'), true);
    await bindDownloadedSource(context, picture('c'), [target.id], now);
    expect(world.reviews.find(review => review.id === secondReview.id)?.candidateAssetKey).toBe(keyOf('c'));
    const resolved = await resolveReview(context, {
      reviewId:   secondReview.id,
      resolution: 'use_source',
    });
    expect(resolved).toMatchObject({ status: 'resolved', resolution: 'use_source' });
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('c'),
    });
    expect(world.history).toHaveLength(1);
    expect(world.history[0]).toMatchObject({
      action:          'restore_source',
      sourcePictureId: picture('c'),
    });
  });

  test('does not switch to an intermediate source and ignores stale bindings after consecutive updates', async () => {
    const world = createWorld();
    const target = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      sourcePictureId: picture('a'),
    });
    seedSource(world, picture('a'), keyOf('a'), true);
    const context = stateContext(world);

    await applySourceChange(world, context, target.id, picture('b'));
    expect(world.associations.get(target.id)?.sourcePictureId).toBe(picture('a'));

    // B's file becomes available without a binding, then projection moves to C.
    seedSource(world, picture('b'), keyOf('b'), true);
    await applySourceChange(world, context, target.id, picture('c'));
    expect(world.associations.get(target.id)?.sourcePictureId).toBe(picture('a'));

    await bindDownloadedSource(context, picture('b'), [target.id], now);
    expect(world.associations.get(target.id)?.sourcePictureId).toBe(picture('a'));

    await bindDownloadedSource(context, picture('a'), [target.id], now);
    expect(world.associations.get(target.id)?.sourcePictureId).toBe(picture('a'));

    seedSource(world, picture('c'), keyOf('c'), true);
    await bindDownloadedSource(context, picture('c'), [target.id], now);
    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('c'),
    });
    expect(world.reviews).toHaveLength(0);
  });

  test('rejects a stale review resolution without changing the newer source choice', async () => {
    const world = createWorld();
    const target = addTarget(world, {
      sourcePictureId: picture('a'),
    }, {
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    seedSource(world, picture('b'), keyOf('b'), true);
    const context = stateContext(world);

    await applySourceChange(world, context, target.id, picture('b'));
    const pending = world.reviews[0]!;

    // Simulate a newer projection update that has not yet superseded this row.
    world.targets.get(target.id)!.sourcePictureId = picture('c');

    await expect(resolveReview(context, {
      reviewId:   pending.id,
      resolution: 'keep_manual',
    })).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    await expect(resolveReview(context, {
      reviewId:   pending.id,
      resolution: 'use_source',
    })).rejects.toMatchObject({ code: 'REVIEW_STALE' });

    expect(world.associations.get(target.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    expect(world.reviews[0]).toMatchObject({ status: 'pending', resolution: null });
    expect(world.history).toHaveLength(0);
  });

  test('assigns an ambiguous old image, moves history and supersedes competing reviews', async () => {
    const world = createWorld();
    const oldTarget = addTarget(world, {
      active:       false,
      slotKind:     'source',
      finish:       null,
      printCardId:  null,
      printSet:     null,
      printNumber:  null,
      printLang:    null,
      sourceCardId: '025',
    }, {
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    const rivalTarget = addTarget(world, {
      active:       false,
      slotKind:     'source',
      finish:       null,
      printCardId:  null,
      printSet:     null,
      printNumber:  null,
      printLang:    null,
      sourceCardId: '026',
    }, {
      manualAssetKey: keyOf('rival'),
    });
    const chosen = addTarget(world, {
      id:              'chosen-target',
      slotKind:        'default',
      finish:          null,
      printNumber:     '026/165',
      sourcePictureId: picture('b'),
      sourceCardId:    '026',
      sourceVariantId: 'non-holo',
    });
    const candidates = [{
      targetId:    chosen.id,
      printCardId: chosen.printCardId,
      printSet:    chosen.printSet,
      printNumber: chosen.printNumber,
      printLang:   chosen.printLang as 'en',
      slotKind:    'default' as const,
      finish:      null,
    }];
    const mainReview = await world.repository.insertReview({
      targetId:                 oldTarget.id,
      kind:                     'association_ambiguous',
      currentAssetKey:          keyOf('manual'),
      currentSourcePictureId:   picture('a'),
      candidateSourcePictureId: null,
      candidateAssetKey:        null,
      candidates,
      at:                       now,
    });
    const rivalReview = await world.repository.insertReview({
      targetId:                 rivalTarget.id,
      kind:                     'association_ambiguous',
      currentAssetKey:          keyOf('rival'),
      currentSourcePictureId:   null,
      candidateSourcePictureId: null,
      candidateAssetKey:        null,
      candidates,
      at:                       now,
    });
    await world.repository.insertManualHistory({
      targetId:                oldTarget.id,
      action:                  'upload',
      printCardId:             null,
      printSet:                null,
      printNumber:             null,
      printLang:               null,
      sourceSetId:             oldTarget.sourceSetId,
      sourceCardId:            oldTarget.sourceCardId,
      sourceVariantId:         oldTarget.sourceVariantId,
      previousAssetKey:        null,
      previousManualAssetKey:  null,
      previousSourcePictureId: null,
      assetKey:                keyOf('manual'),
      sourcePictureId:         null,
      createdAt:               now,
    });
    const context = stateContext(world);

    const resolved = await resolveReview(context, {
      reviewId:          mainReview.id,
      resolution:        'assign_target',
      candidateTargetId: chosen.id,
    });

    expect(resolved).toMatchObject({
      status:           'resolved',
      resolution:       'assign_target',
      resolvedAt:       now.toISOString(),
      resolutionDetail: {
        candidateTargetId: chosen.id,
        previousTargetId:  oldTarget.id,
        manualAssetKey:    keyOf('manual'),
        sourcePictureId:   picture('a'),
      },
    });
    expect(world.associations.get(chosen.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: picture('a'),
    });
    expect(world.associations.has(oldTarget.id)).toBe(false);
    expect(world.targets.get(oldTarget.id)).toMatchObject({
      active:          false,
      slotKind:        'source',
      printCardId:     null,
      printNumber:     null,
      sourcePictureId: null,
    });
    expect(world.history).toHaveLength(1);
    expect(world.history[0]).toMatchObject({
      targetId: chosen.id,
      action:   'upload',
    });
    expect(world.reviews.find(review => review.id === rivalReview.id)).toMatchObject({
      status: 'superseded',
    });
  });

  test('rejects an ambiguous assignment when the chosen print changed or no candidate is given', async () => {
    const world = createWorld();
    const oldTarget = addTarget(world, {
      active:      false,
      slotKind:    'source',
      finish:      null,
      printCardId: null,
      printSet:    null,
      printNumber: null,
      printLang:   null,
    }, {
      manualAssetKey: keyOf('manual'),
    });
    const chosen = addTarget(world, {
      id:          'chosen-target',
      printNumber: '026/165',
    });
    const review = await world.repository.insertReview({
      targetId:                 oldTarget.id,
      kind:                     'association_ambiguous',
      currentAssetKey:          keyOf('manual'),
      currentSourcePictureId:   null,
      candidateSourcePictureId: null,
      candidateAssetKey:        null,
      candidates:               [{
        targetId:    chosen.id,
        printCardId: chosen.printCardId,
        printSet:    chosen.printSet,
        printNumber: chosen.printNumber,
        printLang:   chosen.printLang as 'en',
        slotKind:    'default',
        finish:      null,
      }],
      at: now,
    });
    const context = stateContext(world);

    await expect(resolveReview(context, {
      reviewId:   review.id,
      resolution: 'assign_target',
    })).rejects.toMatchObject({ code: 'CANDIDATE_REQUIRED' });
    await expect(resolveReview(context, {
      reviewId:          review.id,
      resolution:        'assign_target',
      candidateTargetId: randomUUID(),
    })).rejects.toMatchObject({ code: 'INVALID_CANDIDATE' });

    // A later projection moved the chosen Print slot, so the queued review is stale.
    world.targets.get(chosen.id)!.printNumber = '027/165';
    await expect(resolveReview(context, {
      reviewId:          review.id,
      resolution:        'assign_target',
      candidateTargetId: chosen.id,
    })).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    expect(world.associations.get(oldTarget.id)).toEqual({
      manualAssetKey:  keyOf('manual'),
      sourcePictureId: null,
    });
    expect(world.associations.has(chosen.id)).toBe(false);
    expect(world.reviews[0]).toMatchObject({ status: 'pending', resolution: null });
  });
});
