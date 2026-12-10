import { ORPCError } from '@orpc/server';
import { join } from 'node:path';

import { readYugiohImageOverride } from '../../runtime-config';

/** Resolves the configured game directory. */
export function requireYugiohImageDirectory() {
  const image = readYugiohImageOverride();
  const legacyDirectory = image?.bucketDir ? join(image.bucketDir, 'yugioh') : null;
  const gameDirectory = image?.gameDirectory ?? legacyDirectory;

  if (gameDirectory) {
    return gameDirectory;
  }

  throw new ORPCError('INTERNAL_SERVER_ERROR', {
    message: 'Yu-Gi-Oh! local image bucket directory is not configured.',
  });
}
