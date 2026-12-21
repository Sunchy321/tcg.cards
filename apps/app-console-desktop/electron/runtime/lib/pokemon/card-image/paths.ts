import { existsSync } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { cardImageKeySegments } from '@tcg-cards/shared/pokemon/card-image';

import { resolvePath } from '../../game-paths';

/** Resolves the Pokémon card image root from the shared asset-root configuration. */
export function resolvePokemonCardImageRoot(): string | null {
  const leaf = resolvePath('pokemon.image.card');
  if (leaf) return leaf;

  const gameRoot = resolvePath('pokemon.image');
  if (gameRoot) return join(gameRoot, 'card');

  const assetRoot = resolvePath('asset');
  return assetRoot ? join(assetRoot, 'pokemon', 'card') : null;
}

/** Requires a configured Pokémon card image root or reports the missing folder. */
export function requirePokemonCardImageRoot(): string {
  const root = resolvePokemonCardImageRoot();
  if (!root) {
    throw new Error('请先在设置中配置图片根目录。');
  }
  return root;
}

/** Ensures the configured root exists before writing content-addressed files. */
export async function prepareCardImageRoot(root: string): Promise<void> {
  await mkdir(root, { recursive: true });
}

/** Resolves one validated content-addressed key to its absolute local path. */
export function cardImageFilePath(root: string, key: string): string {
  return join(root, ...cardImageKeySegments(key));
}

/** Fast existence and size check for one local card image file. */
export async function isCardImageFileReady(root: string, key: string, byteSize?: number): Promise<boolean> {
  try {
    const info = await stat(cardImageFilePath(root, key));
    return info.isFile() && (byteSize == null || info.size === byteSize);
  } catch {
    return false;
  }
}

/** Synchronous existence check used by read-only workspace queries. */
export function cardImageFileExists(root: string, key: string): boolean {
  return existsSync(cardImageFilePath(root, key));
}
