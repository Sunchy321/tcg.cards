import { existsSync } from 'node:fs';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import type {
  DownloadTargetResult,
  Format,
  Workspace,
  WorkspacePrint,
  WorkspaceTarget,
  WorkspaceQuery,
} from '@tcg-cards/model/pokemon/card-image';
import {
  AssetImage,
  CardCorpusMetadata,
  CardImageAssociation,
  CardImageSourceFile,
  CardImageTarget,
  CardLocalization,
  Print as PokemonPrint,
} from '@tcg-cards/db/schema/local/pokemon';

import type { LocalDb } from '../../local-db';
import {
  cardImageFilePath,
  prepareCardImageRoot,
  requirePokemonCardImageRoot,
  resolvePokemonCardImageRoot,
} from './paths';
import { downloadSourceImage } from './pipeline';
import { createCardImageRepository } from './repository';
import {
  CardImageSourceError,
  readCardImageDataUrl,
  type ImageFetcher,
} from './source';

/** Reads the CardCorpus picture URL template from imported dataset metadata. */
export async function readCardCorpusPictureTemplate(executor: LocalDb): Promise<string | null> {
  const [row] = await executor.select({ data: CardCorpusMetadata.data })
    .from(CardCorpusMetadata)
    .where(eq(CardCorpusMetadata.kind, 'index'))
    .limit(1);
  if (!row) return null;
  const data = row.data as Record<string, unknown>;
  const pictures = data.pictures;
  if (!pictures || typeof pictures !== 'object' || Array.isArray(pictures)) return null;
  const pictureRecord = pictures as Record<string, unknown>;
  const template = pictureRecord.sized;
  if (typeof template !== 'string' || !template.includes('{width}') || !template.includes('{id}')) {
    return null;
  }
  const widths = pictureRecord.widths;
  if (Array.isArray(widths) && !widths.includes(960)) return null;
  return template;
}

/** Builds the comparison key for one projected Print slot. */
function printSlotKey(
  cardId: string | null,
  set: string | null,
  number: string | null,
  lang: string | null,
): string {
  return `${cardId ?? ''}\u0000${set ?? ''}\u0000${number ?? ''}\u0000${lang ?? ''}`;
}

/** Returns one localized card name when the matching locale exists. */
function localizedName(
  names: ReadonlyMap<string, string>,
  cardId: string,
  lang: string,
): string | null {
  return names.get(`${cardId}\u0000${lang}`) ?? null;
}

/** Orders default slots before finish slots and finish slots by their source code. */
function compareWorkspaceTargets(left: WorkspaceTarget, right: WorkspaceTarget): number {
  if (left.slotKind !== right.slotKind) {
    return left.slotKind === 'default' ? -1 : right.slotKind === 'default' ? 1 : 0;
  }
  return (left.finish ?? '').localeCompare(right.finish ?? '');
}

/** Loads prints with their default and finish image targets for the desktop card-image page. */
export async function readCardImageWorkspace(
  executor: LocalDb,
  query: WorkspaceQuery = {},
): Promise<Workspace> {
  const imageRoot = resolvePokemonCardImageRoot();
  const template = await readCardCorpusPictureTemplate(executor).catch(() => null);

  const conditions = [isNull(PokemonPrint.deletedAt)];
  if (query.lang) conditions.push(eq(PokemonPrint.lang, query.lang as typeof PokemonPrint.$inferSelect.lang));
  if (query.set) conditions.push(eq(PokemonPrint.set, query.set));
  if (query.number) {
    conditions.push(sql`${PokemonPrint.number} ilike ${`%${query.number}%`}`);
  }

  const prints = await executor.select({
    cardId:      PokemonPrint.cardId,
    set:         PokemonPrint.set,
    number:      PokemonPrint.number,
    lang:        PokemonPrint.lang,
    releaseDate: PokemonPrint.releaseDate,
    rarity:      PokemonPrint.rarity,
  }).from(PokemonPrint)
    .where(and(...conditions))
    .orderBy(PokemonPrint.set, PokemonPrint.number, PokemonPrint.lang, PokemonPrint.cardId)
    .limit(query.limit ?? 20);

  if (prints.length === 0) {
    return {
      imageRootConfigured:     imageRoot != null,
      sourceTemplateAvailable: template != null,
      prints:                  [],
    };
  }

  const cardIds = [...new Set(prints.map(row => row.cardId))];
  const nameRows = await executor.select({
    cardId: CardLocalization.cardId,
    locale: CardLocalization.locale,
    name:   CardLocalization.name,
  }).from(CardLocalization)
    .where(and(
      inArray(CardLocalization.cardId, cardIds),
      isNull(CardLocalization.deletedAt),
    ));
  const names = new Map(nameRows.map(row => [`${row.cardId}\u0000${row.locale}`, row.name]));

  const targets = await executor.select().from(CardImageTarget)
    .where(and(
      eq(CardImageTarget.active, true),
      inArray(CardImageTarget.printCardId, cardIds),
    ));
  const targetIds = targets.map(row => row.id);
  const associations = targetIds.length === 0
    ? []
    : await executor.select().from(CardImageAssociation)
      .where(inArray(CardImageAssociation.targetId, targetIds));
  const associationByTarget = new Map(associations.map(row => [row.targetId, row]));

  const sourcePictureIds = [...new Set([
    ...targets.map(row => row.sourcePictureId),
    ...associations.map(row => row.sourcePictureId),
  ].filter((value): value is string => value != null))];
  const sourceFiles = sourcePictureIds.length === 0
    ? []
    : await executor.select({
      sourcePictureId: CardImageSourceFile.sourcePictureId,
      assetKey:        CardImageSourceFile.assetKey,
    }).from(CardImageSourceFile)
      .where(inArray(CardImageSourceFile.sourcePictureId, sourcePictureIds));
  const sourceFileByPicture = new Map(sourceFiles.map(row => [row.sourcePictureId, row.assetKey]));

  const displayKeys = new Set<string>();
  for (const association of associations) {
    if (association.manualAssetKey) displayKeys.add(association.manualAssetKey);
    if (association.sourcePictureId) {
      const key = sourceFileByPicture.get(association.sourcePictureId);
      if (key) displayKeys.add(key);
    }
  }
  const assets = displayKeys.size === 0
    ? []
    : await executor.select({
      key:      AssetImage.key,
      format:   AssetImage.format,
      byteSize: AssetImage.byteSize,
    }).from(AssetImage)
      .where(inArray(AssetImage.key, [...displayKeys]));
  const assetByKey = new Map(assets.map(row => [row.key, row]));

  const targetsByPrint = new Map<string, WorkspaceTarget[]>();
  for (const target of targets) {
    const association = associationByTarget.get(target.id);
    const displayKey = association?.manualAssetKey
      ?? (association?.sourcePictureId
        ? sourceFileByPicture.get(association.sourcePictureId) ?? null
        : null);
    const asset = displayKey ? assetByKey.get(displayKey) : undefined;
    const ready = Boolean(
      imageRoot
      && displayKey
      && asset
      && existsSync(cardImageFilePath(imageRoot, displayKey)),
    );
    const previewDataUrl = ready && imageRoot && displayKey && asset
      ? await readCardImageDataUrl(imageRoot, displayKey, asset.format as Format)
      : null;
    const sourceAssetKey = target.sourcePictureId
      ? sourceFileByPicture.get(target.sourcePictureId) ?? null
      : null;
    const sourceReady = Boolean(
      imageRoot
      && sourceAssetKey
      && existsSync(cardImageFilePath(imageRoot, sourceAssetKey)),
    );
    const view: WorkspaceTarget = {
      targetId:        target.id,
      slotKind:        target.slotKind,
      finish:          target.finish,
      sourcePictureId: target.sourcePictureId,
      ready:           ready && previewDataUrl != null,
      hasManual:       Boolean(association?.manualAssetKey),
      resourceKey:     displayKey ?? null,
      previewDataUrl:  previewDataUrl ?? null,
      sourceReady,
    };
    const key = printSlotKey(target.printCardId, target.printSet, target.printNumber, target.printLang);
    const list = targetsByPrint.get(key) ?? [];
    list.push(view);
    targetsByPrint.set(key, list);
  }

  const views: WorkspacePrint[] = prints.map(print => {
    const key = printSlotKey(print.cardId, print.set, print.number, print.lang);
    const printTargets = (targetsByPrint.get(key) ?? []).sort(compareWorkspaceTargets);
    return {
      cardId:      print.cardId,
      cardName:    localizedName(names, print.cardId, print.lang),
      set:         print.set,
      number:      print.number,
      lang:        print.lang,
      releaseDate: print.releaseDate,
      rarity:      print.rarity,
      targets:     printTargets,
    };
  });

  return {
    imageRootConfigured:     imageRoot != null,
    sourceTemplateAvailable: template != null,
    prints:                  views,
  };
}

/** Options for one single-target source download through the desktop runtime. */
export interface DownloadTargetOptions {
  db:         LocalDb;
  targetId:   string;
  fetcher?:   ImageFetcher;
  timeoutMs?: number;
  imageRoot?: string;
  template?:  string;
  now?:       () => Date;
}

/**
 * Downloads one target's current source image and binds it to the target
 * without requiring a full projection. A manual override or a newer source
 * selection that arrived during the request is preserved; the downloaded
 * file remains traceable through its source mapping.
 */
export async function downloadCardImageForTarget(
  options: DownloadTargetOptions,
): Promise<DownloadTargetResult> {
  const [target] = await options.db.select({
    id:              CardImageTarget.id,
    active:          CardImageTarget.active,
    sourcePictureId: CardImageTarget.sourcePictureId,
  }).from(CardImageTarget)
    .where(eq(CardImageTarget.id, options.targetId))
    .limit(1);
  if (!target || !target.active) {
    throw new CardImageSourceError('TARGET_NOT_FOUND', '找不到要下载的卡图。');
  }
  if (!target.sourcePictureId) {
    throw new CardImageSourceError('SOURCE_MISSING', '来源没有提供正面图。');
  }

  const template = options.template ?? await readCardCorpusPictureTemplate(options.db);
  if (!template) {
    throw new CardImageSourceError('TEMPLATE_MISSING', '请先导入 CardCorpus 资料以获取图片地址。');
  }
  let imageRoot: string;
  try {
    imageRoot = options.imageRoot ?? requirePokemonCardImageRoot();
  } catch {
    throw new CardImageSourceError('ROOT_UNCONFIGURED', '请先在设置中配置图片根目录。');
  }
  await prepareCardImageRoot(imageRoot);

  const result = await downloadSourceImage({
    imageRoot,
    template,
    repository: createCardImageRepository(options.db),
    fetcher:    options.fetcher,
    timeoutMs:  options.timeoutMs,
    now:        options.now,
  }, target.sourcePictureId);

  const now = (options.now ?? (() => new Date()))();
  await options.db.transaction(async tx => {
    const [current] = await tx.select({
      active:          CardImageTarget.active,
      sourcePictureId: CardImageTarget.sourcePictureId,
    }).from(CardImageTarget)
      .where(eq(CardImageTarget.id, options.targetId))
      .limit(1);
    if (!current || !current.active || current.sourcePictureId !== target.sourcePictureId) {
      return;
    }
    const [association] = await tx.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, options.targetId))
      .limit(1);
    if (association?.manualAssetKey) return;
    if (association) {
      if (association.sourcePictureId !== target.sourcePictureId) {
        await tx.update(CardImageAssociation)
          .set({ sourcePictureId: target.sourcePictureId, updatedAt: now })
          .where(eq(CardImageAssociation.targetId, options.targetId));
      }
      return;
    }
    await tx.insert(CardImageAssociation).values({
      targetId:        options.targetId,
      sourcePictureId: target.sourcePictureId,
      createdAt:       now,
      updatedAt:       now,
    });
  });

  return { targetId: options.targetId, status: result.status };
}
