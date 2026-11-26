import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { cleanEnv, cli, now, openAs, tempDir } from './helpers.js';

/** One person's clone of a shared workspace. */
export class Clone {
  constructor(
    readonly root: string,
    readonly user: string,
  ) {}

  private gitEnv(): NodeJS.ProcessEnv {
    return cleanEnv({
      LORE_USER: this.user,
      GIT_AUTHOR_NAME: this.user,
      GIT_AUTHOR_EMAIL: `${this.user}@example.com`,
      GIT_COMMITTER_NAME: this.user,
      GIT_COMMITTER_EMAIL: `${this.user}@example.com`,
      GIT_EDITOR: 'true',
    });
  }

  /** Run git and expect it to succeed. */
  git(...args: string[]): string {
    return execFileSync('git', args, {
      cwd: this.root,
      env: this.gitEnv(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  tryGit(...args: string[]): boolean {
    return spawnSync('git', args, { cwd: this.root, env: this.gitEnv() }).status === 0;
  }

  /** Run a lore command and expect it to succeed. */
  async lore(...args: string[]): Promise<string> {
    const { code, out, err } = await cli(this.root, args, { user: this.user });
    expect(code, `lore ${args.join(' ')}\n${out}${err}`).toBe(0);
    return out;
  }

  // biome-ignore lint/suspicious/noExplicitAny: shape differs per command
  async json(...args: string[]): Promise<any> {
    return JSON.parse(await this.lore(...args, '--json'));
  }

  get ws() {
    return openAs(this.root, this.user, now);
  }

  read(path: string): string {
    return readFileSync(join(this.root, path), 'utf8');
  }

  write(path: string, text: string): void {
    mkdirSync(join(this.root, path, '..'), { recursive: true });
    writeFileSync(join(this.root, path), text);
  }

  /** Question files as "topic/Q-0001". */
  questionFiles(): string[] {
    return readdirSync(join(this.root, 'questions'), { recursive: true })
      .map((path) => String(path).replaceAll('\\', '/'))
      .filter((path) => path.endsWith('.md'))
      .map((path) => path.replace(/\.md$/, ''))
      .sort();
  }

  commit(message = 'work'): void {
    this.git('add', '--all');
    if (!this.tryGit('diff', '--cached', '--quiet')) this.git('commit', '--quiet', '-m', message);
  }

  /** Share and receive work with plain git, expecting no conflict at all. */
  plainSync(): void {
    this.commit();
    this.git('pull', '--quiet', '--rebase', 'origin', 'main');
    this.git('push', '--quiet', 'origin', 'HEAD:main');
  }

  /** `lore sync`, expected to succeed and to leave nothing behind. */
  // biome-ignore lint/suspicious/noExplicitAny: parsed JSON
  async sync(message?: string): Promise<any> {
    const result = await this.json('sync', ...(message ? ['-m', message] : []));
    expect(this.git('status', '--porcelain', '--', 'topics', 'questions')).toBe('');
    expect(this.git('status')).not.toContain('in progress');
    expect(this.git('symbolic-ref', '--short', 'HEAD').trim()).toBe('main');
    return result;
  }

  subjects(count = 20): string[] {
    return this.git('log', `--max-count=${count}`, '--format=%s').trim().split('\n');
  }
}

const CONFIG = `workspace: acme-research
members:
  - handle: user-a
    name: User A
  - handle: user-b
    name: User B
  - handle: user-d
    name: User D
`;

/** A bare remote and one clone per person, with user-a's topics "alpha" and "beta" in it. */
export async function makeTeam(...users: string[]): Promise<Clone[]> {
  const base = tempDir();
  const remote = join(base, 'remote.git');
  const env = cleanEnv();
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', remote], { env });

  const clone = (user: string) => {
    const root = join(base, user);
    execFileSync('git', ['clone', '--quiet', remote, root], { env, stdio: 'ignore' });
    return new Clone(root, user);
  };
  const userA = clone('user-a');
  userA.git('symbolic-ref', 'HEAD', 'refs/heads/main');
  await userA.lore('init');
  userA.write('lore.config.yaml', CONFIG);
  await userA.lore('new', 'Alpha', '--summary', 'The first topic.');
  await userA.lore('new', 'Beta', '--summary', 'The second topic.');
  userA.commit('set up the workspace');
  userA.git('push', '--quiet', '--set-upstream', 'origin', 'main');
  return users.map((user) => (user === 'user-a' ? userA : clone(user)));
}
