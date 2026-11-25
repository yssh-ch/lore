import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { currentBranch, type GitResult, git, gitConfigValue, isInsideGitRepo } from './git.js';

/** Someone to record as the author when git itself does not know. */
export interface Author {
  name: string;
  email: string;
}

export interface FileChange {
  /** Path relative to the workspace, with forward slashes. */
  path: string;
  kind: 'created' | 'updated' | 'deleted';
}

export interface LogEntry {
  hash: string;
  date: string;
  author: string;
  subject: string;
}

export type FetchResult =
  | { status: 'fetched' }
  /** The remote answered but does not have the branch yet. */
  | { status: 'missing' }
  | { status: 'unreachable'; reason: string };

/** A network command that has not finished by now is treated as offline. */
const NETWORK_TIMEOUT = 120_000;

/** The git operations that sync is made of. Paths are relative to the workspace root. */
export class Repository {
  private identity: string[] | null = null;
  private prefix: string | null = null;

  constructor(
    private readonly root: string,
    private readonly env: NodeJS.ProcessEnv,
    private readonly remote: string,
    private readonly branch: string,
    private readonly author: Author | null,
  ) {}

  /** Options that name the author, for whatever git's own configuration lacks. */
  private identityOptions(): string[] {
    const { author, env, root } = this;
    if (!author) return [];
    const missing = (key: 'name' | 'email') =>
      !env[`GIT_AUTHOR_${key.toUpperCase()}`] && !gitConfigValue(root, env, `user.${key}`);
    this.identity ??= (['name', 'email'] as const)
      .filter(missing)
      .flatMap((key) => ['-c', `user.${key}=${author[key]}`]);
    return this.identity;
  }

  private run(args: string[], options: { input?: string; timeout?: number } = {}): GitResult {
    const env = {
      ...this.env,
      // Never stop for an editor, never read a file name as a pattern, speak plain English.
      GIT_EDITOR: 'true',
      GIT_SEQUENCE_EDITOR: 'true',
      GIT_LITERAL_PATHSPECS: '1',
      LC_ALL: 'C',
    };
    return git(this.root, env, args, options);
  }

  /** Run a command on a list of files, however long or oddly named. */
  private runOn(files: string[], args: string[]): GitResult {
    const input = files.map((file) => `${file}\0`).join('');
    return this.run([...args, '--pathspec-from-file=-', '--pathspec-file-nul'], { input });
  }

  get upstream(): string {
    return `refs/remotes/${this.remote}/${this.branch}`;
  }

  exists(): boolean {
    return isInsideGitRepo(this.root, this.env);
  }

  currentBranch(): string | null {
    return currentBranch(this.root, this.env);
  }

  hasRemote(): boolean {
    return this.remoteUrl() !== null;
  }

  /** Address of the remote as git has it, which may hold a password. */
  remoteUrl(): string | null {
    const result = this.run(['remote', 'get-url', this.remote]);
    return result.ok ? result.stdout : null;
  }

  /** Where the workspace is within its repository: "" or "research/". */
  folder(): string {
    this.prefix ??= this.run(['rev-parse', '--show-prefix']).stdout;
    return this.prefix;
  }

  /** A rebase or merge that was started and not finished, by us or by hand. */
  unfinished(): 'rebase' | 'merge' | null {
    const names = ['rebase-merge', 'rebase-apply', 'MERGE_HEAD'];
    const { stdout } = this.run(['rev-parse', ...names.flatMap((name) => ['--git-path', name])]);
    const present = stdout
      .split('\n')
      .map((path) => path !== '' && existsSync(resolve(this.root, path)));
    if (present[0] || present[1]) return 'rebase';
    return present[2] ? 'merge' : null;
  }

  /** Commit a ref points at, or null. */
  commitAt(ref: string): string | null {
    const result = this.run(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return result.ok ? result.stdout : null;
  }

  isAncestor(ancestor: string, descendant: string): boolean {
    return this.run(['merge-base', '--is-ancestor', ancestor, descendant]).ok;
  }

  /** Number of commits in `to` that are not in `from`. */
  countCommits(from: string, to: string): number {
    const result = this.run(['rev-list', '--count', `${from}..${to}`]);
    return result.ok ? Number(result.stdout) : 0;
  }

  /** Newest commit after `from` with this subject, or null. */
  findCommit(from: string, subject: string): string | null {
    const { stdout } = this.run(['log', '--format=%H%x1f%s', `${from}..HEAD`]);
    const line = stdout.split('\n').find((entry) => entry.endsWith(`\x1f${subject}`));
    return line?.split('\x1f')[0] ?? null;
  }

  countAll(): number {
    const result = this.run(['rev-list', '--count', 'HEAD']);
    return result.ok ? Number(result.stdout) : 0;
  }

  /** Uncommitted changes below the given paths. */
  changes(paths: string[]): FileChange[] {
    const prefix = this.folder();
    const { raw } = this.run([
      ...['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'],
      ...['--', ...paths],
    ]);
    return raw.split('\0').flatMap((entry): FileChange[] => {
      const match = /^(..) (.+)$/s.exec(entry);
      if (!match?.[1] || !match[2]) return [];
      const [, state, path] = match;
      const kind = /[?A]/.test(state) ? 'created' : state.includes('D') ? 'deleted' : 'updated';
      // Added and then removed again before any commit: nothing to record.
      if (state === 'AD') return [];
      return [{ path: path.slice(prefix.length), kind }];
    });
  }

  /** Commit exactly these files, leaving anything else that is staged as it is. */
  commit(files: string[], subject: string, body: string): GitResult {
    // `git add` does not know a file whose deletion is already staged; unstage it first.
    if (this.commitAt('HEAD') !== null) this.runOn(files, ['reset', '--quiet']);
    const added = this.runOn(files, ['add', '--all']);
    if (!added.ok) return added;
    const message = body === '' ? ['-m', subject] : ['-m', subject, '-m', body];
    return this.runOn(files, [
      ...this.identityOptions(),
      'commit',
      '--quiet',
      '--only',
      ...message,
    ]);
  }

  fetch(): FetchResult {
    const ref = `refs/heads/${this.branch}`;
    const options = { timeout: NETWORK_TIMEOUT };
    const args = ['fetch', '--quiet', this.remote, `+${ref}:${this.upstream}`];
    const fetched = this.run(args, options);
    if (fetched.ok) return { status: 'fetched' };
    const listed = this.run(['ls-remote', '--exit-code', '--heads', this.remote, ref], options);
    if (listed.code === 2) return { status: 'missing' };
    return { status: 'unreachable', reason: lastLine(fetched.stderr) };
  }

  /** Replay local commits on top of the fetched branch. Other uncommitted work is set aside. */
  rebase(): GitResult {
    return this.run([
      ...this.identityOptions(),
      ...['rebase', '--quiet', '--autostash', this.upstream],
    ]);
  }

  continueRebase(): GitResult {
    return this.run([...this.identityOptions(), 'rebase', '--continue']);
  }

  abortRebase(): GitResult {
    return this.run(['rebase', '--abort']);
  }

  push(first: boolean): GitResult {
    const target = `HEAD:refs/heads/${this.branch}`;
    const args = ['push', '--quiet', ...(first ? ['--set-upstream'] : []), this.remote, target];
    return this.run(args, { timeout: NETWORK_TIMEOUT });
  }

  /** Files below the given paths that `theirs` changed since it parted from `ours`. */
  changedByOthers(ours: string, theirs: string, paths: string[]): string[] {
    const { raw } = this.run([
      ...['diff', '--name-only', '--no-renames', '--relative', '-z', `${ours}...${theirs}`],
      ...['--', ...paths],
    ]);
    return raw.split('\0').filter(Boolean);
  }

  /** Who last changed a file in `to` but not in `from`. */
  lastChange(from: string, to: string, path: string): { author: string; date: string } | null {
    const { stdout } = this.run([
      ...['log', '-1', '--format=%an%x00%as', `${from}..${to}`],
      ...['--', path],
    ]);
    const [author, date] = stdout.split('\0');
    return author && date ? { author, date } : null;
  }

  /** Where autostash keeps work it could not put back, if it has any. */
  stashTop(): string | null {
    return this.commitAt('refs/stash');
  }

  /** Commits that touched a file, newest first. */
  log(path: string, limit: number): LogEntry[] {
    const { raw } = this.run([
      ...['log', `--max-count=${limit}`, '-z', '--format=%h%x1f%aI%x1f%an%x1f%s'],
      ...['--', path],
    ]);
    return raw.split('\0').flatMap((entry) => {
      const [hash, date, author, subject] = entry.trim().split('\x1f');
      return hash && date && author !== undefined && subject !== undefined
        ? [{ hash, date, author, subject }]
        : [];
    });
  }
}

/** The line of git's output that says what went wrong, without its prefix. */
export function lastLine(stderr: string): string {
  const lines = meaningful(stderr);
  const line =
    lines.find((text) => /^(fatal|error):/.test(text)) ?? lines.at(-1) ?? 'no reason given';
  return plain(line);
}

/** Everything git and its hooks had to say, as one sentence. */
export function allLines(stderr: string): string {
  return meaningful(stderr).slice(0, 5).map(plain).join('; ') || 'no reason given';
}

const meaningful = (stderr: string) =>
  stderr.split('\n').filter((line) => line.trim() && !/^(hint|remote):/.test(line));

const plain = (line: string) =>
  line
    .replace(/^(fatal|error): /, '')
    .replace(/\.$/, '')
    .trim();
