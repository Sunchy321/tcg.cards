import { z } from 'zod';

import { readBlobs, readCommitTree } from './repository';
import type { CommitTree } from './repository';

/** Repository-relative location of the CardCorpus static data manifest. */
export const cardCorpusManifestPath = 'v1/index.json';

/** Structural major version supported by this desktop build; minor and patch changes remain compatible. */
export const supportedCardCorpusMajorVersion = 2;

/** One catalog declaration used to discover the set listings to import. */
export const manifestCatalog = z.looseObject({
  id:           z.string().trim().min(1),
  name:         z.string().optional(),
  language:     z.string().optional(),
  languages:    z.array(z.string()).optional(),
  setCount:     z.int().nonnegative().optional(),
  cardCount:    z.int().nonnegative().optional(),
  variantCount: z.int().nonnegative().optional(),
});

/** Minimal manifest identity schema retaining unknown fields for later source models. */
export const manifest = z.looseObject({
  version:  z.string().trim().min(1),
  catalogs: z.array(manifestCatalog).optional(),
  counts:   z.record(z.string(), z.int().nonnegative()).optional(),
});

/** Source manifest identity parsed from the repository. */
export type Manifest = z.infer<typeof manifest>;
export type ManifestCatalog = z.infer<typeof manifestCatalog>;

/** Parsed three-part structure version from the manifest. */
export interface StructureVersion {
  major: number;
  minor: number;
  patch: number;
}

/** Parses a semver-shaped structure version, allowing prerelease/build suffixes. */
export function parseStructureVersion(value: string): StructureVersion | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(value.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

/** Rejects a structure version whose major version differs from the supported CardCorpus schema. */
export function requireCompatibleStructureVersion(value: string): StructureVersion {
  const parsed = parseStructureVersion(value);
  if (!parsed) {
    throw new Error('CardCorpus 清单文件中的结构版本格式无效。');
  }
  if (parsed.major !== supportedCardCorpusMajorVersion) {
    throw new Error(`CardCorpus 结构版本 ${value} 不兼容，当前仅支持 ${supportedCardCorpusMajorVersion}.x 版本。`);
  }
  return parsed;
}

/** Reads and validates the manifest using an already enumerated fixed-commit tree. */
export async function readManifestFromTree(repoPath: string, tree: CommitTree): Promise<Manifest> {
  const entry = tree.byPath.get(cardCorpusManifestPath);
  if (!entry) {
    throw new Error(`CardCorpus 仓库缺少清单文件 ${cardCorpusManifestPath}。`);
  }
  const content = (await readBlobs(repoPath, [entry.objectId])).get(entry.objectId);
  if (!content) {
    throw new Error('无法读取 CardCorpus 清单文件。');
  }
  let input: unknown;
  try {
    input = JSON.parse(content.toString('utf8'));
  } catch {
    throw new Error('CardCorpus 清单文件无法解析。');
  }
  const parsed = manifest.safeParse(input);
  if (!parsed.success) {
    throw new Error('CardCorpus 清单文件缺少有效的结构版本。');
  }
  requireCompatibleStructureVersion(parsed.data.version);
  return parsed.data;
}

/** Reads and validates the manifest from one fixed full commit without consulting the worktree. */
export async function readManifest(repoPath: string, commit: string): Promise<Manifest> {
  const tree = await readCommitTree(repoPath, commit);
  return readManifestFromTree(repoPath, tree);
}
