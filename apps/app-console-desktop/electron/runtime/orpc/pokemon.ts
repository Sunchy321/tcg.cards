import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import {
  cleanupInput as cleanupInputSchema,
  cleanupResult as cleanupResultSchema,
  cleanupScan as cleanupScanSchema,
  downloadDiskStatus as downloadDiskStatusSchema,
  downloadOptions as downloadOptionsSchema,
  downloadPreflight as downloadPreflightSchema,
  downloadScope as downloadScopeSchema,
  downloadSettings as downloadSettingsSchema,
  downloadSettingsUpdate as downloadSettingsUpdateSchema,
  downloadTargetResult as downloadTargetResultSchema,
  fileWorkspace as fileWorkspaceSchema,
  manualHistoryItem as manualHistoryItemSchema,
  manualHistoryQuery as manualHistoryQuerySchema,
  manualHistoryRestoreInput as manualHistoryRestoreInputSchema,
  manualImageResult as manualImageResultSchema,
  manualImageUploadInput as manualImageUploadInputSchema,
  review as cardImageReviewSchema,
  reviewResolutionInput as cardImageReviewResolutionInputSchema,
  reviewWorkspace as cardImageReviewWorkspaceSchema,
  sourceRedownloadInput as sourceRedownloadInputSchema,
  sourceRedownloadResult as sourceRedownloadResultSchema,
  workspace as cardImageWorkspaceSchema,
  workspaceQuery as cardImageWorkspaceQuerySchema,
} from '@tcg-cards/model/pokemon/card-image';
import { cardCorpusImportHistoryTask as cardCorpusImportHistoryTaskSchema } from '@tcg-cards/model/pokemon/cardcorpus-import';
import {
  pokemonContentCorrection as pokemonContentCorrectionSchema,
  pokemonContentCorrectionDraft as pokemonContentCorrectionDraftSchema,
} from '@tcg-cards/model/pokemon/content-correction';
import {
  pokemonAmbitDecision as pokemonAmbitDecisionSchema,
  pokemonAmbitDecisionDraft as pokemonAmbitDecisionDraftSchema,
  pokemonIdentityDecision as pokemonIdentityDecisionSchema,
  pokemonIdentityDecisionDraft as pokemonIdentityDecisionDraftSchema,
  pokemonProjectionDriftConfirmation as pokemonProjectionDriftConfirmationSchema,
  pokemonProjectionDriftEvent as pokemonProjectionDriftEventSchema,
  pokemonProjectionHistoryTask as pokemonProjectionHistoryTaskSchema,
  pokemonProjectionIdentityHistoryEntry as pokemonProjectionIdentityHistoryEntrySchema,
} from '@tcg-cards/model/pokemon/projection';
import { pokemonPublishState as pokemonPublishStateSchema } from '@tcg-cards/model/pokemon/publish';
import { pokemonSearchPublishHistoryEntry as pokemonSearchPublishHistoryEntrySchema } from '@tcg-cards/model/pokemon/search-publish';

import { resolvePath } from '../lib/game-paths';
import {
  previewCardImageDownload,
  readCardImageDownloadDiskStatus,
  readCardImageDownloadOptions,
  readCardImageDownloadSettings,
  updateCardImageDownloadSettings,
} from '../lib/pokemon/card-image/download';
import {
  cleanupCardImageFiles,
  readCardImageFileWorkspace,
  redownloadCardImageSource,
  CardImageFileError,
  runFullCardImageFileCheck,
  scanCardImageCleanup,
} from '../lib/pokemon/card-image/file-management';
import {
  CardImageManualError,
  listManualHistory,
  restoreHistoryImage,
  restoreSourceImage,
  uploadManualImage,
} from '../lib/pokemon/card-image/manual';
import { createManualCardImageRepository } from '../lib/pokemon/card-image/manual-repository';
import { prepareCardImageRoot, resolvePokemonCardImageRoot, requirePokemonCardImageRoot } from '../lib/pokemon/card-image/paths';
import { CardImageSourceError } from '../lib/pokemon/card-image/source';
import {
  CardImageReviewError,
  resolveReview,
} from '../lib/pokemon/card-image/source-changes';
import {
  createSourceChangeRepository,
  readCardImageReviews,
} from '../lib/pokemon/card-image/source-changes-repository';
import { downloadCardImageForTarget, readCardImageWorkspace } from '../lib/pokemon/card-image/workspace';
import { listCardCorpusImportHistory } from '../lib/pokemon/cardcorpus/history';
import {
  createAmbitDecision,
  deleteAmbitDecision,
  listAmbitDecisions,
  setAmbitDecisionEnabled,
  updateAmbitDecision,
} from '../lib/pokemon/projection/ambit-decisions';
import {
  createContentCorrection,
  listContentCorrections,
  setContentCorrectionEnabled,
  updateContentCorrection,
} from '../lib/pokemon/projection/corrections';
import {
  createIdentityDecision,
  listIdentityDecisions,
  setIdentityDecisionEnabled,
  updateIdentityDecision,
} from '../lib/pokemon/projection/decisions';
import {
  confirmDriftEvents,
  listIdentityHistory,
  listPendingDriftEvents,
} from '../lib/pokemon/projection/confirmation';
import { listPokemonProjectionHistory } from '../lib/pokemon/projection/run';
import { getIncompletePokemonPublishBatch, listPokemonPublishBatches } from '../lib/pokemon/publish';
import { listPokemonSearchPublishHistory } from '../lib/search-publication/pokemon-history';
import { getPokemonPublishTarget } from '../lib/pokemon/publish-target';
import { getLocalDb } from '../lib/local-db';
import { readLocalDatabaseUrl } from '../runtime-config';
import { inspectCardCorpus, readLatestImportAt } from '../lib/pokemon/cardcorpus/state';
import { os } from './index';

const cardCorpusState = z.strictObject({
  dataDir:       z.string().nullable(),
  status:        z.enum(['unconfigured', 'ready', 'error']),
  message:       z.string().nullable(),
  commit:        z.string().nullable(),
  schemaVersion: z.string().nullable(),
  lastImportAt:  z.string().nullable(),
});

/** Reads the configured local CardCorpus repository summary and latest import time. */
const getDataState = os.output(cardCorpusState).handler(async () => {
  const dataDir = resolvePath('pokemon.data');
  const state = await inspectCardCorpus(dataDir);
  return {
    ...state,
    lastImportAt: await readLatestImportAt(),
  };
});

/** Lists persisted CardCorpus import tasks grouped with per-item statistics, newest first. */
const listImportHistory = os.output(z.array(cardCorpusImportHistoryTaskSchema)).handler(async () => (
  listCardCorpusImportHistory()
));

/** Lists persisted Pokémon projection task history, newest first. */
const listProjectionHistory = os.output(z.array(pokemonProjectionHistoryTaskSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listPokemonProjectionHistory(getLocalDb());
});

/** Lists manual identity decisions for the desktop editing page. */
const listIdentityDecisionsProcedure = os.output(z.array(pokemonIdentityDecisionSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listIdentityDecisions(getLocalDb());
});

/** Creates one manual identity decision. */
const createIdentityDecisionProcedure = os
  .input(pokemonIdentityDecisionDraftSchema)
  .output(pokemonIdentityDecisionSchema)
  .handler(async ({ input }) => createIdentityDecision(getLocalDb(), input));

/** Updates one manual identity decision while preserving its enabled state. */
const updateIdentityDecisionProcedure = os
  .input(z.strictObject({ id: z.uuid(), ...pokemonIdentityDecisionDraftSchema.shape }))
  .output(pokemonIdentityDecisionSchema)
  .handler(async ({ input }) => {
    const { id, ...draft } = input;
    return updateIdentityDecision(getLocalDb(), id, draft);
  });

/** Enables or disables one manual identity decision. */
const setIdentityDecisionEnabledProcedure = os
  .input(z.strictObject({ id: z.uuid(), enabled: z.boolean() }))
  .output(pokemonIdentityDecisionSchema)
  .handler(async ({ input }) => setIdentityDecisionEnabled(getLocalDb(), input.id, input.enabled));

/** Lists manual card ambit decisions for the desktop editing page. */
const listAmbitDecisionsProcedure = os.output(z.array(pokemonAmbitDecisionSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listAmbitDecisions(getLocalDb());
});

/** Creates one manual card ambit decision. */
const createAmbitDecisionProcedure = os
  .input(pokemonAmbitDecisionDraftSchema)
  .output(pokemonAmbitDecisionSchema)
  .handler(async ({ input }) => createAmbitDecision(getLocalDb(), input));

/** Updates one manual card ambit decision while preserving its enabled state. */
const updateAmbitDecisionProcedure = os
  .input(z.strictObject({ id: z.uuid(), ...pokemonAmbitDecisionDraftSchema.shape }))
  .output(pokemonAmbitDecisionSchema)
  .handler(async ({ input }) => {
    const { id, ...draft } = input;
    return updateAmbitDecision(getLocalDb(), id, draft);
  });

/** Enables or disables one manual card ambit decision. */
const setAmbitDecisionEnabledProcedure = os
  .input(z.strictObject({ id: z.uuid(), enabled: z.boolean() }))
  .output(pokemonAmbitDecisionSchema)
  .handler(async ({ input }) => setAmbitDecisionEnabled(getLocalDb(), input.id, input.enabled));

/** Deletes one manual card ambit decision. */
const deleteAmbitDecisionProcedure = os
  .input(z.strictObject({ id: z.uuid() }))
  .output(z.strictObject({ deleted: z.boolean() }))
  .handler(async ({ input }) => {
    await deleteAmbitDecision(getLocalDb(), input.id);
    return { deleted: true };
  });

/** Lists manual content corrections for service consumers. */
const listContentCorrectionsProcedure = os.output(z.array(pokemonContentCorrectionSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listContentCorrections(getLocalDb());
});

/** Creates one manual content correction with its required basis note. */
const createContentCorrectionProcedure = os
  .input(pokemonContentCorrectionDraftSchema)
  .output(pokemonContentCorrectionSchema)
  .handler(async ({ input }) => createContentCorrection(getLocalDb(), input));

/** Updates one manual content correction while preserving its enabled state. */
const updateContentCorrectionProcedure = os
  .input(z.strictObject({ id: z.uuid(), ...pokemonContentCorrectionDraftSchema.shape }))
  .output(pokemonContentCorrectionSchema)
  .handler(async ({ input }) => {
    const { id, ...draft } = input;
    return updateContentCorrection(getLocalDb(), id, draft);
  });

/** Enables or disables one manual content correction. */
const setContentCorrectionEnabledProcedure = os
  .input(z.strictObject({ id: z.uuid(), enabled: z.boolean() }))
  .output(pokemonContentCorrectionSchema)
  .handler(async ({ input }) => setContentCorrectionEnabled(getLocalDb(), input.id, input.enabled));

/** Lists pending identity drift events awaiting maintainer confirmation. */
const listDriftEventsProcedure = os.output(z.array(pokemonProjectionDriftEventSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listPendingDriftEvents(getLocalDb());
});

/** Confirms selected drift events and updates the affected card baselines and cardIds. */
const confirmDriftEventsProcedure = os
  .input(z.strictObject({ eventIds: z.array(z.uuid()).min(1) }))
  .output(pokemonProjectionDriftConfirmationSchema)
  .handler(async ({ input }) => confirmDriftEvents(getLocalDb(), input.eventIds));

/** Lists recent card identity change history rows. */
const listIdentityHistoryProcedure = os
  .input(z.strictObject({ limit: z.int().min(1).max(200).default(100) }))
  .output(z.array(pokemonProjectionIdentityHistoryEntrySchema))
  .handler(async ({ input }) => {
    if (!readLocalDatabaseUrl()) return [];
    return listIdentityHistory(getLocalDb(), input.limit);
  });

/** Reads the desktop card-image workspace for the selected print filter. */
const getCardImageWorkspace = os
  .input(cardImageWorkspaceQuerySchema.optional())
  .output(cardImageWorkspaceSchema)
  .handler(async ({ input }) => readCardImageWorkspace(getLocalDb(), input ?? {}));

/** Downloads one target's current source image and binds it when no manual override exists. */
const downloadCardImageTarget = os
  .input(z.strictObject({ targetId: z.uuid() }))
  .output(downloadTargetResultSchema)
  .handler(async ({ input }) => {
    try {
      return await downloadCardImageForTarget({ db: getLocalDb(), targetId: input.targetId });
    } catch (error) {
      if (error instanceof CardImageSourceError) {
        throw new ORPCError('BAD_REQUEST', { message: error.message });
      }
      throw new ORPCError('INTERNAL_SERVER_ERROR', { message: '下载卡图失败，请稍后重试。' });
    }
  });

/** Maps a manual card-image failure onto one stable desktop RPC error. */
function toCardImageManualError(error: unknown): unknown {
  if (error instanceof ORPCError) {
    return error;
  }
  if (error instanceof CardImageManualError || error instanceof CardImageSourceError) {
    return new ORPCError('BAD_REQUEST', { message: error.message });
  }
  return new ORPCError('INTERNAL_SERVER_ERROR', { message: '操作卡图失败，请稍后重试。' });
}

/** Resolves the image root required before writing or checking manual image files. */
async function requireManualCardImageRoot(): Promise<string> {
  let imageRoot: string;
  try {
    imageRoot = requirePokemonCardImageRoot();
  } catch {
    throw new CardImageManualError('ROOT_UNCONFIGURED', '请先在设置中配置图片根目录。');
  }
  await prepareCardImageRoot(imageRoot);
  return imageRoot;
}

/** Uploads one original image file as a manual image for the selected target. */
const uploadCardImageManual = os
  .input(manualImageUploadInputSchema)
  .output(manualImageResultSchema)
  .handler(async ({ input }) => {
    try {
      const imageRoot = await requireManualCardImageRoot();
      const bytes = new Uint8Array(Buffer.from(input.bytesBase64, 'base64'));
      return await uploadManualImage({
        repository: createManualCardImageRepository(getLocalDb()),
        imageRoot,
      }, input.targetId, bytes);
    } catch (error) {
      throw toCardImageManualError(error);
    }
  });

/** Removes a manual override from one target and displays its ready source image again. */
const restoreCardImageSource = os
  .input(z.strictObject({ targetId: z.uuid() }))
  .output(manualImageResultSchema)
  .handler(async ({ input }) => {
    try {
      const imageRoot = await requireManualCardImageRoot();
      return await restoreSourceImage({
        repository: createManualCardImageRepository(getLocalDb()),
        imageRoot,
      }, input.targetId);
    } catch (error) {
      throw toCardImageManualError(error);
    }
  });

/** Lists manual image history for one target, including cleared-file availability. */
const listCardImageManualHistoryProcedure = os
  .input(manualHistoryQuerySchema)
  .output(z.array(manualHistoryItemSchema))
  .handler(async ({ input }) => {
    try {
      return await listManualHistory({
        repository: createManualCardImageRepository(getLocalDb()),
        imageRoot:  resolvePokemonCardImageRoot(),
      }, input.targetId);
    } catch (error) {
      throw toCardImageManualError(error);
    }
  });

/** Restores one still-available historical manual image back onto its target. */
const restoreCardImageHistory = os
  .input(manualHistoryRestoreInputSchema)
  .output(manualImageResultSchema)
  .handler(async ({ input }) => {
    try {
      const imageRoot = await requireManualCardImageRoot();
      return await restoreHistoryImage({
        repository: createManualCardImageRepository(getLocalDb()),
        imageRoot,
      }, input.targetId, input.historyId);
    } catch (error) {
      throw toCardImageManualError(error);
    }
  });

/** Lists pending card-image reviews with comparison previews for maintainer confirmation. */
const getCardImageReviews = os
  .output(cardImageReviewWorkspaceSchema)
  .handler(async () => readCardImageReviews(getLocalDb()));

/** Applies one maintainer decision to a pending card-image review. */
const resolveCardImageReview = os
  .input(cardImageReviewResolutionInputSchema)
  .output(cardImageReviewSchema)
  .handler(async ({ input }) => {
    try {
      return await getLocalDb().transaction(async tx => resolveReview({
        repository: createSourceChangeRepository(tx),
        imageRoot:  resolvePokemonCardImageRoot(),
      }, input));
    } catch (error) {
      if (error instanceof ORPCError) {
        throw error;
      }
      if (error instanceof CardImageReviewError || error instanceof CardImageSourceError) {
        throw new ORPCError('BAD_REQUEST', { message: error.message });
      }
      throw new ORPCError('INTERNAL_SERVER_ERROR', { message: '处理待确认事项失败，请稍后重试。' });
    }
  });

/** Reads filter choices and configured download prerequisites for batch card downloads. */
const getCardImageDownloadOptions = os
  .output(downloadOptionsSchema)
  .handler(async () => readCardImageDownloadOptions(getLocalDb()));

/** Computes preflight counts and target-volume space facts for one download scope. */
const previewCardImageDownloadProcedure = os
  .input(downloadScopeSchema)
  .output(downloadPreflightSchema)
  .handler(async ({ input }) => previewCardImageDownload(getLocalDb(), input));

/** Reads the persisted concurrency and disk-reserve preferences for downloads. */
const getCardImageDownloadSettings = os
  .output(downloadSettingsSchema)
  .handler(async () => readCardImageDownloadSettings(getLocalDb()));

/** Saves adjustable concurrency and disk-reserve preferences for downloads. */
const updateCardImageDownloadSettingsProcedure = os
  .input(downloadSettingsUpdateSchema)
  .output(downloadSettingsSchema)
  .handler(async ({ input }) => updateCardImageDownloadSettings(getLocalDb(), input));

/** Reads free space on the configured card image volume against the saved reserve. */
const getCardImageDownloadDiskStatus = os
  .output(downloadDiskStatusSchema)
  .handler(async () => readCardImageDownloadDiskStatus(getLocalDb()));

/** Maps a card-image file-management failure onto one stable desktop RPC error. */
function toCardImageFileError(error: unknown): unknown {
  if (error instanceof ORPCError) {
    return error;
  }
  if (error instanceof CardImageFileError || error instanceof CardImageSourceError) {
    return new ORPCError('BAD_REQUEST', { message: error.message });
  }
  return new ORPCError('INTERNAL_SERVER_ERROR', { message: '操作卡图文件失败，请稍后重试。' });
}

/** Reads file usage and fast check results for the file management page. */
const getCardImageFileWorkspace = os
  .output(fileWorkspaceSchema)
  .handler(async () => readCardImageFileWorkspace({
    db:        getLocalDb(),
    imageRoot: resolvePokemonCardImageRoot(),
  }));

/** Runs the manual full SHA-256 and decode check over local card image files. */
const runCardImageFileCheckProcedure = os
  .output(fileWorkspaceSchema)
  .handler(async () => runFullCardImageFileCheck({
    db:        getLocalDb(),
    imageRoot: resolvePokemonCardImageRoot(),
  }));

/** Scans unreferenced local card image files eligible for manual cleanup. */
const scanCardImageCleanupProcedure = os
  .output(cleanupScanSchema)
  .handler(async () => {
    try {
      return await scanCardImageCleanup({
        db:        getLocalDb(),
        imageRoot: resolvePokemonCardImageRoot(),
      });
    } catch (error) {
      throw toCardImageFileError(error);
    }
  });

/** Removes selected unreferenced local card image files after rechecking references. */
const cleanupCardImageFilesProcedure = os
  .input(cleanupInputSchema)
  .output(cleanupResultSchema)
  .handler(async ({ input }) => {
    try {
      return await cleanupCardImageFiles({
        db:        getLocalDb(),
        imageRoot: resolvePokemonCardImageRoot(),
      }, input);
    } catch (error) {
      throw toCardImageFileError(error);
    }
  });

/** Redownloads one corrupted or missing source image from CardCorpus. */
const redownloadCardImageSourceProcedure = os
  .input(sourceRedownloadInputSchema)
  .output(sourceRedownloadResultSchema)
  .handler(async ({ input }) => {
    try {
      return await redownloadCardImageSource({
        db:        getLocalDb(),
        imageRoot: resolvePokemonCardImageRoot(),
      }, input);
    } catch (error) {
      throw toCardImageFileError(error);
    }
  });

/** Recent domain publish batches and unfinished work for one configured target. */
const getPublishStateProcedure = os
  .input(z.strictObject({ target: z.string().trim().min(1).optional() }))
  .output(pokemonPublishStateSchema)
  .handler(async ({ input }) => {
    if (!readLocalDatabaseUrl() || getPokemonPublishTarget(input.target) == null) {
      return { incomplete: null, batches: [] };
    }
    return {
      incomplete: await getIncompletePokemonPublishBatch(input.target),
      batches:    await listPokemonPublishBatches(20, input.target),
    };
  });

/** Lists persisted Pokémon remote search library runs, newest first. */
const listSearchPublishHistoryProcedure = os
  .output(z.array(pokemonSearchPublishHistoryEntrySchema))
  .handler(async () => {
    if (!readLocalDatabaseUrl()) return [];
    return listPokemonSearchPublishHistory(getLocalDb());
  });

/** Desktop procedures for the Pokémon CardCorpus data source and projection. */
export const pokemonRouter = {
  getDataState,
  listImportHistory,
  listProjectionHistory,
  getPublishState:                 getPublishStateProcedure,
  listSearchPublishHistory:        listSearchPublishHistoryProcedure,
  getCardImageWorkspace,
  downloadCardImageTarget,
  uploadCardImageManual,
  restoreCardImageSource,
  listCardImageManualHistory:      listCardImageManualHistoryProcedure,
  restoreCardImageHistory,
  getCardImageReviews,
  resolveCardImageReview,
  getCardImageDownloadOptions,
  getCardImageDownloadSettings,
  updateCardImageDownloadSettings: updateCardImageDownloadSettingsProcedure,
  getCardImageDownloadDiskStatus,
  previewCardImageDownload:        previewCardImageDownloadProcedure,
  getCardImageFileWorkspace,
  runCardImageFileCheck:           runCardImageFileCheckProcedure,
  scanCardImageCleanup:            scanCardImageCleanupProcedure,
  cleanupCardImageFiles:           cleanupCardImageFilesProcedure,
  redownloadCardImageSource:       redownloadCardImageSourceProcedure,
  listIdentityDecisions:           listIdentityDecisionsProcedure,
  createIdentityDecision:          createIdentityDecisionProcedure,
  updateIdentityDecision:          updateIdentityDecisionProcedure,
  setIdentityDecisionEnabled:      setIdentityDecisionEnabledProcedure,
  listAmbitDecisions:              listAmbitDecisionsProcedure,
  createAmbitDecision:             createAmbitDecisionProcedure,
  updateAmbitDecision:             updateAmbitDecisionProcedure,
  setAmbitDecisionEnabled:         setAmbitDecisionEnabledProcedure,
  deleteAmbitDecision:             deleteAmbitDecisionProcedure,
  listContentCorrections:          listContentCorrectionsProcedure,
  createContentCorrection:         createContentCorrectionProcedure,
  updateContentCorrection:         updateContentCorrectionProcedure,
  setContentCorrectionEnabled:     setContentCorrectionEnabledProcedure,
  listDriftEvents:                 listDriftEventsProcedure,
  confirmDriftEvents:              confirmDriftEventsProcedure,
  listIdentityHistory:             listIdentityHistoryProcedure,
};
