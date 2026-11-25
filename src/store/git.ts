import { spawnSync } from 'node:child_process';
import { debug } from './log.js';

export interface GitResult {
  ok: boolean;
  /** Exit code; null when git could not run or was stopped. */
  code: number | null;
  /** Output exactly as git printed it. */
  raw: string;
  stdout: string;
  stderr: string;
}

/** Thin wrapper over the git binary. `ok` is false when git fails or is not installed. */
export function git(
  cwd: string,
  env: NodeJS.ProcessEnv,
  args: string[],
  options: { input?: string; timeout?: number } = {},
): GitResult {
  const started = performance.now();
  const result = spawnSync('git', args, {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
    ...options,
  });
  const raw = result.stdout ?? '';
  const took = Math.round(performance.now() - started);
  debug(env, `git ${args.join(' ')} (exit ${result.status}, ${took}ms)`);
  return {
    ok: result.status === 0,
    code: result.status,
    raw,
    stdout: raw.trim(),
    stderr: (result.stderr || (result.error?.message ?? '')).trim(),
  };
}

export function gitConfigValue(
  cwd: string,
  env: NodeJS.ProcessEnv,
  key: 'user.name' | 'user.email',
): string | null {
  const result = git(cwd, env, ['config', '--get', key]);
  return result.ok && result.stdout !== '' ? result.stdout : null;
}

export function isInsideGitRepo(cwd: string, env: NodeJS.ProcessEnv): boolean {
  const result = git(cwd, env, ['rev-parse', '--is-inside-work-tree']);
  return result.ok && result.stdout === 'true';
}

/** Top folder of the repository, or null outside of one. */
export function repositoryRoot(cwd: string, env: NodeJS.ProcessEnv): string | null {
  const result = git(cwd, env, ['rev-parse', '--show-toplevel']);
  return result.ok ? result.stdout : null;
}

export function currentBranch(cwd: string, env: NodeJS.ProcessEnv): string | null {
  const result = git(cwd, env, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  return result.ok && result.stdout !== '' ? result.stdout : null;
}

export function initGitRepo(cwd: string, env: NodeJS.ProcessEnv, branch: string): boolean {
  return git(cwd, env, ['init', '--quiet', `--initial-branch=${branch}`]).ok;
}

/** A file git could not merge, with the blob of each side: 1 common base, 2 HEAD, 3 incoming. */
export interface UnmergedFile {
  path: string;
  blobs: { 1?: string; 2?: string; 3?: string };
}

/** Files with merge conflicts, as paths relative to `cwd`. */
export function unmergedFiles(cwd: string, env: NodeJS.ProcessEnv): UnmergedFile[] {
  const files = new Map<string, UnmergedFile>();
  for (const entry of git(cwd, env, ['ls-files', '-u', '-z']).raw.split('\0')) {
    const match = /^\d+ ([0-9a-f]+) ([123])\t(.+)$/s.exec(entry);
    if (!match) continue;
    const [, blob = '', stage, path = ''] = match;
    const file = files.get(path) ?? { path, blobs: {} };
    file.blobs[Number(stage) as 1 | 2 | 3] = blob;
    files.set(path, file);
  }
  return [...files.values()];
}

export function mergeBase(
  cwd: string,
  env: NodeJS.ProcessEnv,
  a: string,
  b: string,
): string | null {
  const result = git(cwd, env, ['merge-base', a, b]);
  return result.ok ? result.stdout : null;
}

export function readBlob(cwd: string, env: NodeJS.ProcessEnv, blob: string): string {
  return git(cwd, env, ['cat-file', 'blob', blob]).raw.replace(/\r\n/g, '\n');
}

/** Files and their blobs below a directory of a ref. Empty when the ref does not exist. */
export function filesAt(
  cwd: string,
  env: NodeJS.ProcessEnv,
  ref: string,
  directory: string,
): Map<string, string> {
  const { raw } = git(cwd, env, ['ls-tree', '-r', '-z', ref, '--', `${directory}/`]);
  const files = raw.split('\0').flatMap((entry): [string, string][] => {
    const match = /^\d+ blob ([0-9a-f]+)\t(.+)$/s.exec(entry);
    return match ? [[match[2] ?? '', match[1] ?? '']] : [];
  });
  return new Map(files);
}

/** `git add` paths, including deletions. */
export function stage(cwd: string, env: NodeJS.ProcessEnv, paths: string[]): boolean {
  return paths.length === 0 || git(cwd, env, ['add', '--all', '--', ...paths]).ok;
}
