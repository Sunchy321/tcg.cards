import { ORPCError } from '@orpc/server';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readHearthstoneImageOverride } from '../../runtime-config';

/** Complete Hearthstone image settings required by local import workflows. */
export interface HearthstoneImageSettings {
  rendererBaseUrl: string | null;
  gameDirectory:   string | null;
  legacyDirectory: string | null;
}

/** Trims one optional image-setting field into a nullable non-empty string. */
const trimToNull = (value: string | null | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/** Reads the current runtime-injected Hearthstone image settings. */
export const getHearthstoneImageSettings = () => {
  const image = readHearthstoneImageOverride();
  const legacyDirectory = image?.bucketDir ? join(image.bucketDir, 'hearthstone') : null;

  return {
    rendererBaseUrl: trimToNull(image?.rendererBaseUrl),
    gameDirectory:   trimToNull(image?.gameDirectory) ?? legacyDirectory,
    legacyDirectory,
  } satisfies HearthstoneImageSettings;
};

/** Reads a card image from the game directory, then checks the previously configured location. */
export async function readHearthstoneCardImage(...segments: string[]) {
  if (segments.some(segment => segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\'))) {
    throw new Error('Invalid card image path');
  }
  const gameDirectory = requireHearthstoneImageDirectory();
  const { legacyDirectory } = getHearthstoneImageSettings();
  try {
    return await readFile(join(gameDirectory, 'card', ...segments));
  } catch (error) {
    if (legacyDirectory != null && legacyDirectory !== gameDirectory
      && error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return await readFile(join(legacyDirectory, 'card', ...segments));
    }
    throw error;
  }
}

/** Resolves the Hearthstone image directory or raises one RPC error. */
export const requireHearthstoneImageDirectory = () => {
  const image = getHearthstoneImageSettings();

  if (image.gameDirectory != null) {
    return image.gameDirectory;
  }

  throw new ORPCError('INTERNAL_SERVER_ERROR', {
    message: 'Hearthstone image bucket directory is not configured',
  });
};

/** Resolves the configured local renderer base URL or raises one RPC error. */
export const requireHearthstoneImageRendererBaseUrl = () => {
  const image = getHearthstoneImageSettings();

  if (image.rendererBaseUrl != null) {
    return image.rendererBaseUrl;
  }

  throw new ORPCError('INTERNAL_SERVER_ERROR', {
    message: 'Hearthstone image renderer base URL is not configured',
  });
};
