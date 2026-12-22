import { eq } from 'drizzle-orm';

import type { Format } from '@tcg-cards/model/pokemon/card-image';
import {
  AssetImage,
  CardImageSourceFile,
} from '@tcg-cards/db/schema/local/pokemon';

import type { LocalDb } from '../../local-db';
import type {
  AssetRecord,
  Repository,
  SourceFileRecord,
  SourceFileWrite,
} from './pipeline';
import { syncPrintImageResourcesForSource } from './print-resources';

type TransactionDb = Parameters<Parameters<LocalDb['transaction']>[0]>[0];
type DbExecutor = LocalDb | TransactionDb;

/** Creates a Drizzle-backed repository for the card-image download pipeline. */
export function createCardImageRepository(executor: DbExecutor): Repository {
  return {
    async findSourceFile(sourcePictureId: string): Promise<SourceFileRecord | null> {
      const [row] = await executor.select({
        sourcePictureId: CardImageSourceFile.sourcePictureId,
        assetKey:        CardImageSourceFile.assetKey,
        sourceUrl:       CardImageSourceFile.sourceUrl,
        format:          AssetImage.format,
        sha256:          AssetImage.sha256,
        byteSize:        AssetImage.byteSize,
      }).from(CardImageSourceFile)
        .innerJoin(AssetImage, eq(CardImageSourceFile.assetKey, AssetImage.key))
        .where(eq(CardImageSourceFile.sourcePictureId, sourcePictureId))
        .limit(1);
      if (!row) return null;
      return {
        sourcePictureId: row.sourcePictureId,
        assetKey:        row.assetKey,
        sourceUrl:       row.sourceUrl,
        format:          row.format as Format,
        sha256:          row.sha256,
        byteSize:        row.byteSize,
      };
    },

    async saveSourceImage(asset: AssetRecord, sourceFile: SourceFileWrite): Promise<void> {
      const now = sourceFile.downloadedAt;
      await executor.insert(AssetImage).values({
        key:        asset.key,
        format:     asset.format,
        source:     asset.source,
        sha256:     asset.sha256,
        width:      asset.width,
        height:     asset.height,
        byteSize:   asset.byteSize,
        verifiedAt: asset.verifiedAt,
        createdAt:  now,
        updatedAt:  now,
      }).onConflictDoUpdate({
        target: AssetImage.key,
        set:    {
          format:     asset.format,
          source:     asset.source,
          sha256:     asset.sha256,
          width:      asset.width,
          height:     asset.height,
          byteSize:   asset.byteSize,
          verifiedAt: asset.verifiedAt,
          updatedAt:  now,
        },
      });

      await executor.insert(CardImageSourceFile).values({
        sourcePictureId: sourceFile.sourcePictureId,
        assetKey:        sourceFile.assetKey,
        sourceUrl:       sourceFile.sourceUrl,
        downloadedAt:    sourceFile.downloadedAt,
        createdAt:       now,
        updatedAt:       now,
      }).onConflictDoUpdate({
        target: CardImageSourceFile.sourcePictureId,
        set:    {
          assetKey:     sourceFile.assetKey,
          sourceUrl:    sourceFile.sourceUrl,
          downloadedAt: sourceFile.downloadedAt,
          updatedAt:    now,
        },
      });

      await syncPrintImageResourcesForSource(executor, sourceFile.sourcePictureId, now);
    },
  };
}
