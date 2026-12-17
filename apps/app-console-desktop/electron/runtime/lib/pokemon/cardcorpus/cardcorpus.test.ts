import { afterEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { readManifest } from './manifest';
import { readBlobs, readCommitTree, resolveHeadCommit } from './repository';
import { inspectCardCorpus } from './state';

const roots: string[] = [];

/** Runs one git command against a test repository and exposes failures directly. */
function git(repo: string, args: string[]): string {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env:      { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || `git ${args.join(' ')} failed`);
  }
  return result.stdout.trim();
}

/** Creates a temporary data root removed after the test. */
function createRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'ptcg-cardcorpus-'));
  roots.push(root);
  return root;
}

/** Writes one repository file, creating its parent directories. */
function writeFile(repo: string, path: string, content: string): void {
  const target = join(repo, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
}

/** Initializes a real temporary git repository below the data root with the supplied files committed. */
function createRepository(root: string, files: Record<string, string>, message = 'initial'): string {
  const repo = join(root, 'pokemon-card-dataset');
  mkdirSync(repo, { recursive: true });
  git(repo, ['init', '-q']);
  git(repo, ['config', 'user.name', 'CardCorpus Test']);
  git(repo, ['config', 'user.email', 'cardcorpus@example.com']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  for (const [path, content] of Object.entries(files)) {
    writeFile(repo, path, content);
  }
  commitAll(repo, message);
  return repo;
}

/** Commits the current worktree state as one new revision. */
function commitAll(repo: string, message: string): string {
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '--allow-empty', '-m', message]);
  return git(repo, ['rev-parse', 'HEAD']);
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('CardCorpus fixed-commit repository reader', () => {
  test('enumerates and batch reads one commit while ignoring worktree edits and later HEAD moves', async () => {
    const root = createRoot();
    const manifestText = JSON.stringify({ name: 'CardCorpus', version: '2.0.0' });
    const repo = createRepository(root, {
      'v1/index.json':           manifestText,
      'v1/sets/alpha.json':      '{"set":"alpha"}',
      'v1/cards/alpha/001.json': '{"card":"001"}',
    });
    const commit1 = await resolveHeadCommit(repo);
    expect(commit1).toBe(git(repo, ['rev-parse', 'HEAD']));
    expect(commit1).toMatch(/^[0-9a-f]{40}$/);

    const tree1 = await readCommitTree(repo, commit1);
    expect(tree1.files.map(file => file.path)).toEqual([
      'v1/cards/alpha/001.json',
      'v1/index.json',
      'v1/sets/alpha.json',
    ]);
    expect(tree1.byPath.get('v1/index.json')?.mode).toBe('100644');
    const blobs1 = await readBlobs(repo, tree1.files.map(file => file.objectId));
    expect(blobs1.get(tree1.byPath.get('v1/index.json')!.objectId)?.toString('utf8')).toBe(manifestText);
    expect(blobs1.get(tree1.byPath.get('v1/sets/alpha.json')!.objectId)?.toString('utf8')).toBe('{"set":"alpha"}');

    // Worktree edits must not affect HEAD inspection or fixed-commit reads.
    writeFile(repo, 'v1/index.json', JSON.stringify({ name: 'CardCorpus', version: '9.0.0' }));
    writeFile(repo, 'v1/sets/alpha.json', '{"set":"modified"}');
    writeFile(repo, 'v1/untracked.json', '{}');
    const statusBefore = git(repo, ['status', '--porcelain']);
    const state = await inspectCardCorpus(root);
    expect(state).toMatchObject({ status: 'ready', commit: commit1, schemaVersion: '2.0.0', message: null });
    expect((await readCommitTree(repo, commit1)).files.map(file => file.path)).toEqual(tree1.files.map(file => file.path));
    expect(await readManifest(repo, commit1)).toMatchObject({ version: '2.0.0' });
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(commit1);
    expect(git(repo, ['status', '--porcelain'])).toBe(statusBefore);

    // A later commit moves HEAD but fixed-commit reads still return the original tree and manifest.
    rmSync(join(repo, 'v1/untracked.json'));
    writeFile(repo, 'v1/index.json', JSON.stringify({ name: 'CardCorpus', version: '2.1.0' }));
    const commit2 = commitAll(repo, 'second');
    expect(commit2).not.toBe(commit1);
    expect(await resolveHeadCommit(repo)).toBe(commit2);
    expect((await readCommitTree(repo, commit1)).files.map(file => file.path)).toEqual(tree1.files.map(file => file.path));
    expect(await readManifest(repo, commit1)).toMatchObject({ version: '2.0.0' });
    expect(await readManifest(repo, commit2)).toMatchObject({ version: '2.1.0' });
    expect(await inspectCardCorpus(root)).toMatchObject({ status: 'ready', commit: commit2, schemaVersion: '2.1.0' });
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(commit2);

    await expect(readCommitTree(repo, commit1.slice(0, 12))).rejects.toThrow('完整');
  });
});

describe('CardCorpus local repository inspection', () => {
  test('reports unconfigured, invalid and missing repository states distinctly', async () => {
    expect(await inspectCardCorpus(null)).toEqual({
      dataDir:       null,
      status:        'unconfigured',
      message:       null,
      commit:        null,
      schemaVersion: null,
    });

    const missingRoot = createRoot();
    const missingState = await inspectCardCorpus(join(missingRoot, 'not-found'));
    expect(missingState.status).toBe('error');
    expect(missingState.message).toContain('资料根目录');

    const rootWithoutRepository = createRoot();
    const noRepository = await inspectCardCorpus(rootWithoutRepository);
    expect(noRepository.status).toBe('error');
    expect(noRepository.message).toContain('未找到 pokemon-card-dataset');

    const rootWithPlainFolder = createRoot();
    mkdirSync(join(rootWithPlainFolder, 'pokemon-card-dataset'), { recursive: true });
    const notRepository = await inspectCardCorpus(rootWithPlainFolder);
    expect(notRepository.status).toBe('error');
    expect(notRepository.message).toContain('不是有效的 Git 仓库');
  });

  test('handles missing manifest, malformed manifest and incompatible major versions', async () => {
    const missingManifestRoot = createRoot();
    createRepository(missingManifestRoot, { 'v1/sets/alpha.json': '{}' });
    const missingManifest = await inspectCardCorpus(missingManifestRoot);
    expect(missingManifest.status).toBe('error');
    expect(missingManifest.message).toContain('缺少清单文件');

    const malformedRoot = createRoot();
    createRepository(malformedRoot, { 'v1/index.json': '{broken' });
    const malformed = await inspectCardCorpus(malformedRoot);
    expect(malformed.status).toBe('error');
    expect(malformed.message).toContain('无法解析');

    const invalidVersionRoot = createRoot();
    createRepository(invalidVersionRoot, { 'v1/index.json': JSON.stringify({ version: 'next' }) });
    expect((await inspectCardCorpus(invalidVersionRoot)).message).toContain('格式无效');

    const incompatibleRoot = createRoot();
    createRepository(incompatibleRoot, { 'v1/index.json': JSON.stringify({ version: '3.0.0' }) });
    const incompatible = await inspectCardCorpus(incompatibleRoot);
    expect(incompatible.status).toBe('error');
    expect(incompatible.message).toContain('3.0.0');
    expect(incompatible.message).toContain('不兼容');

    const olderMajorRoot = createRoot();
    createRepository(olderMajorRoot, { 'v1/index.json': JSON.stringify({ version: '1.9.9' }) });
    expect((await inspectCardCorpus(olderMajorRoot)).status).toBe('error');

    const compatibleRoot = createRoot();
    const compatibleRepo = createRepository(compatibleRoot, {
      'v1/index.json': JSON.stringify({ version: '2.7.3', extra: 'kept' }),
    });
    const compatible = await inspectCardCorpus(compatibleRoot);
    expect(compatible).toMatchObject({ status: 'ready', schemaVersion: '2.7.3' });
    expect((await readManifest(compatibleRepo, compatible.commit!)).extra).toBe('kept');
  });
});
