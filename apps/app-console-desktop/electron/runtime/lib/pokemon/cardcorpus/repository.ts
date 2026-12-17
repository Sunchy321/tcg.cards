import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';

/** Directory name of the CardCorpus repository below the configured Pokémon data root. */
export const cardCorpusRepositoryDirectory = 'pokemon-card-dataset';

/** Full Git object identifier accepted for commits and blobs. */
const fullObjectId = /^[0-9a-f]{40,64}$/;

/** One file entry enumerated from a fixed CardCorpus commit. */
export interface CommitFile {
  path:     string;
  objectId: string;
  mode:     string;
}

/** Fixed-commit tree enumeration with direct path lookup for batch reads. */
export interface CommitTree {
  commit: string;
  files:  CommitFile[];
  byPath: ReadonlyMap<string, CommitFile>;
}

/** Internal marker used to keep a missing git executable distinct from repository failures. */
function unavailableGitError() {
  const error = new Error('git unavailable') as NodeJS.ErrnoException;
  error.code = 'GIT_UNAVAILABLE';
  return error;
}

/** Runs one read-only git command inside a repository without optional index locks or prompts. */
function runGit(repoPath: string, args: string[], input?: Buffer): Promise<{ stdout: Buffer, stderr: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['--no-optional-locks', '-C', repoPath, ...args], {
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS:  '0',
        GIT_TERMINAL_PROMPT: '0',
        LC_ALL:              'C',
      },
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.stdin.on('error', () => {});
    child.on('error', error => {
      reject((error as NodeJS.ErrnoException).code === 'ENOENT' ? unavailableGitError() : new Error('Git command failed'));
    });
    child.on('close', code => {
      if (code === 0) {
        resolve({ stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr) });
        return;
      }
      reject(new Error('Git command failed'));
    });
    child.stdin.end(input);
  });
}

/** Converts a git invocation failure into clear product copy without leaking command output. */
function gitFailure(error: unknown, fallback: string): Error {
  if ((error as NodeJS.ErrnoException | null)?.code === 'GIT_UNAVAILABLE') {
    return new Error('无法执行 Git 命令，请确认系统已安装 Git。');
  }
  return new Error(fallback);
}

/** Validates a full hexadecimal commit or object identifier before passing it to git. */
function requireFullObjectId(value: string, message: string): string {
  if (!fullObjectId.test(value)) {
    throw new Error(message);
  }
  return value;
}

/** Locates the CardCorpus worktree below a configured local data root and validates its repository marker. */
export function resolveCardCorpusRepository(rootPath: string): string {
  const root = statSync(rootPath, { throwIfNoEntry: false });
  if (!root?.isDirectory()) {
    throw new Error('宝可梦资料根目录不存在或不是文件夹。');
  }
  const repositoryPath = join(rootPath, cardCorpusRepositoryDirectory);
  const repository = statSync(repositoryPath, { throwIfNoEntry: false });
  if (!repository?.isDirectory()) {
    throw new Error('资料根目录下未找到 pokemon-card-dataset 仓库。');
  }
  if (!statSync(join(repositoryPath, '.git'), { throwIfNoEntry: false })) {
    throw new Error('pokemon-card-dataset 不是有效的 Git 仓库。');
  }
  return repositoryPath;
}

/** Resolves the repository's current HEAD commit as a full identifier without touching the worktree. */
export async function resolveHeadCommit(repoPath: string): Promise<string> {
  let stdout: Buffer;
  try {
    ({ stdout } = await runGit(repoPath, ['rev-parse', '--verify', 'HEAD^{commit}']));
  } catch (error) {
    throw gitFailure(error, '无法读取 CardCorpus 仓库当前提交，请确认仓库已完成初始化。');
  }
  const commit = stdout.toString('utf8').trim();
  if (!fullObjectId.test(commit)) {
    throw new Error('无法读取 CardCorpus 仓库当前提交，请确认仓库已完成初始化。');
  }
  return commit;
}

/** Enumerates every blob in one fixed full commit through git ls-tree. */
export async function readCommitTree(repoPath: string, commit: string): Promise<CommitTree> {
  requireFullObjectId(commit, '读取 CardCorpus 仓库必须使用完整的提交标识。');
  let stdout: Buffer;
  try {
    ({ stdout } = await runGit(repoPath, ['ls-tree', '-r', '-z', '--full-tree', commit]));
  } catch (error) {
    throw gitFailure(error, '无法读取 CardCorpus 仓库文件列表。');
  }
  const files: CommitFile[] = [];
  const byPath = new Map<string, CommitFile>();
  for (const record of stdout.toString('utf8').split('\0')) {
    if (!record) continue;
    const separator = record.indexOf('\t');
    if (separator < 0) {
      throw new Error('无法读取 CardCorpus 仓库文件列表。');
    }
    const [mode, type, objectId] = record.slice(0, separator).split(' ');
    const path = record.slice(separator + 1);
    if (type !== 'blob' || !mode || !objectId || !path) continue;
    const file = { path, objectId, mode };
    files.push(file);
    byPath.set(path, file);
  }
  return { commit, files, byPath };
}

/** Reads multiple commit blobs in one git cat-file batch call keyed by object identifier. */
export async function readBlobs(repoPath: string, objectIds: readonly string[]): Promise<Map<string, Buffer>> {
  const ids = [...new Set(objectIds)];
  for (const id of ids) {
    requireFullObjectId(id, '读取 CardCorpus 仓库必须使用完整的对象标识。');
  }
  if (ids.length === 0) return new Map();

  let stdout: Buffer;
  try {
    ({ stdout } = await runGit(repoPath, ['cat-file', '--batch'], Buffer.from(`${ids.join('\n')}\n`)));
  } catch (error) {
    throw gitFailure(error, '无法读取 CardCorpus 仓库文件内容。');
  }

  const blobs = new Map<string, Buffer>();
  let offset = 0;
  while (offset < stdout.length) {
    const headerEnd = stdout.indexOf(0x0a, offset);
    if (headerEnd < 0) {
      throw new Error('无法读取 CardCorpus 仓库文件内容。');
    }
    const header = stdout.subarray(offset, headerEnd).toString('utf8');
    offset = headerEnd + 1;
    const parts = header.split(' ');
    if (parts[1] === 'missing') {
      throw new Error(`无法读取 CardCorpus 对象 ${parts[0] ?? ''}。`);
    }
    const [objectId, type, sizeText] = parts;
    const size = Number(sizeText);
    if (!objectId || type !== 'blob' || !Number.isSafeInteger(size) || size < 0) {
      throw new Error('无法读取 CardCorpus 仓库文件内容。');
    }
    const content = stdout.subarray(offset, offset + size);
    if (content.length !== size || stdout[offset + size] !== 0x0a) {
      throw new Error('无法读取 CardCorpus 仓库文件内容。');
    }
    offset += size + 1;
    blobs.set(objectId, Buffer.from(content));
  }
  if (blobs.size !== ids.length) {
    throw new Error('无法读取 CardCorpus 仓库文件内容。');
  }
  return blobs;
}
