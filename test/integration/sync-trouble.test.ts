import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanEnv, cli, tempDir } from '../helpers.js';
import { Clone, makeTeam } from '../team.js';

const lintErrors = async (clone: Clone) => (await clone.json('lint')).errors;

const finding = (slug: string, text: string) => [
  ...['finding', slug, text, '--confidence', 'high', '--source', `https://example.com/${slug}`],
];

/** Run `lore sync` and expect it to fail with an error. */
async function failSync(
  clone: Clone,
  ...args: string[]
): Promise<{ code: string; message: string }> {
  const { code, out } = await cli(clone.root, ['sync', '--json', ...args], { user: clone.user });
  expect(code).toBe(1);
  return JSON.parse(out).error;
}

/** Run `lore sync` and expect a result that reports trouble. */
async function troubledSync(clone: Clone) {
  const { code, out } = await cli(clone.root, ['sync', '--json'], { user: clone.user });
  expect(code).toBe(1);
  return JSON.parse(out);
}

const head = (clone: Clone) => clone.git('rev-parse', 'HEAD').trim();

describe('when there is nothing or no one to sync with', () => {
  it('up to date', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    expect(await userA.sync()).toMatchObject({
      status: 'up_to_date',
      ok: true,
      commit: null,
      sent: 0,
      message: 'Everything is up to date.',
    });
  });

  it('a new workspace: first commit, then a remote that is still empty', async () => {
    const base = tempDir();
    const root = join(base, 'user-a');
    mkdirSync(root);
    const userA = new Clone(root, 'user-a');
    await userA.lore('init');
    await userA.lore('new', 'Alpha', '--summary', 'S.');
    expect(await userA.json('sync')).toMatchObject({
      status: 'no_remote',
      ok: true,
      commit: { subject: 'lore: create alpha (user-a)' },
      message: expect.stringContaining('There is no remote "origin" to sync with yet.'),
    });
    expect(userA.git('status', '--porcelain')).toBe('');
    await userA.lore('new', 'Beta', '--summary', 'S.');
    await userA.json('sync');

    const remote = join(base, 'remote.git');
    execFileSync('git', ['init', '--quiet', '--bare', remote], { env: cleanEnv() });
    userA.git('remote', 'add', 'origin', remote);
    expect(await userA.sync()).toMatchObject({ status: 'synced', sent: 2 });
    // Plain git now knows where to pull from, too.
    expect(userA.git('rev-parse', '--abbrev-ref', '@{upstream}').trim()).toBe('origin/main');
  });

  it('a workspace set up by init alone', async () => {
    const userA = new Clone(tempDir(), 'user-a');
    await userA.lore('init');
    expect((await userA.json('sync')).commit.subject).toBe('lore: set up workspace (user-a)');
  });

  it('offline: the work is committed and sent later', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    const remote = userA.git('remote', 'get-url', 'origin').trim();
    renameSync(remote, `${remote}.away`);
    await userA.lore('ask', 'alpha', 'Offline?');
    const result = await troubledSync(userA);
    expect(result).toMatchObject({ status: 'offline', ok: false, sent: 0 });
    expect(result.commit.subject).toBe('lore: ask alpha (user-a)');
    expect(result.message).toContain('Your work is safe on this computer');
    // Everything keeps working, and more work adds up.
    await userA.lore('ask', 'beta', 'Still offline?');
    expect((await troubledSync(userA)).status).toBe('offline');
    renameSync(`${remote}.away`, remote);
    expect(await userA.sync()).toMatchObject({ status: 'synced', sent: 2, commit: null });
    await userB.sync();
    expect(userB.questionFiles()).toEqual(['alpha/Q-0001', 'beta/Q-0002']);
  });

  it('auto_push off: receives, but sends nothing', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    const config = `${userA.read('lore.config.yaml')}sync:\n  auto_push: false\n`;
    userA.write('lore.config.yaml', config);
    await userB.lore('ask', 'alpha', 'From user-b.');
    await userB.sync();
    await userA.lore(...finding('alpha', 'Mine.'));
    const result = await userA.sync();
    expect(result).toMatchObject({ status: 'not_pushed', ok: true, sent: 0 });
    expect(result.received.questions).toEqual(['Q-0001']);
    expect(result.message).toContain('auto_push is off');
    expect((await userB.sync()).received.commits).toBe(0);
    expect(await userA.sync()).toMatchObject({ status: 'not_pushed', commit: null });
  });

  it('a remote that refuses', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    const remote = userA.git('remote', 'get-url', 'origin').trim();
    const hook = join(remote, 'hooks/pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "protected branch" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    await userA.lore('ask', 'alpha', 'Why?');
    const result = await troubledSync(userA);
    expect(result).toMatchObject({ status: 'push_refused', ok: false, sent: 0 });
    expect(result.message).toContain('did not accept your work');
    expect(result.commit).not.toBeNull();
  });

  it('someone who only reads can sync without being a member', async () => {
    const [userA, reader] = (await makeTeam('user-a', 'visitor')) as [Clone, Clone];
    await userA.lore(...finding('alpha', 'News.'));
    await userA.sync();
    const { code, out } = await cli(reader.root, ['sync', '--json']);
    expect(code).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ status: 'synced', received: { topics: ['alpha'] } });
    expect(reader.read('topics/alpha.md')).toContain('News.');
    // But a commit must have a name on it.
    reader.write('topics/alpha.md', `${reader.read('topics/alpha.md')}\n`);
    const commit = await cli(reader.root, ['sync', '--json']);
    expect(JSON.parse(commit.out).error.message).toContain('does not know who you are');
  });
});

describe('refusing to start', () => {
  it('outside a git repository', async () => {
    const root = tempDir();
    const userA = new Clone(root, 'user-a');
    await userA.lore('init');
    execFileSync('rm', ['-rf', join(root, '.git')]);
    expect((await failSync(userA)).message).toContain('git init');
  });

  it('on another branch, so that branch never ends up on main', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    userA.git('switch', '--quiet', '-c', 'experiment');
    await userA.lore(...finding('alpha', 'Experimental.'));
    const before = head(userA);
    const error = await failSync(userA);
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toContain('on branch "experiment", but this workspace syncs "main"');
    expect(head(userA)).toBe(before);
    expect((await userB.sync()).received.commits).toBe(0);
    userA.git('switch', '--quiet', '--detach');
    expect((await failSync(userA)).message).toContain('not on a branch');
  });

  it('in the middle of a rebase or merge', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    for (const clone of [userA, userB]) {
      clone.write('topics/beta.md', clone.read('topics/beta.md').replace('S', clone.user));
      clone.write('topics/beta.md', clone.read('topics/beta.md').replace('second', clone.user));
      clone.commit();
    }
    await userA.sync();
    userB.git('fetch', '--quiet');
    expect(userB.tryGit('rebase', 'origin/main')).toBe(false);
    const error = await failSync(userB);
    expect(error).toMatchObject({
      code: 'SYNC_CONFLICT',
      message: expect.stringContaining('A git rebase is in progress'),
    });
    userB.git('rebase', '--abort');
    expect(userB.tryGit('merge', 'origin/main')).toBe(false);
    expect((await failSync(userB)).message).toContain('A git merge is in progress');
  });

  it('when a commit hook objects', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    const hook = join(userA.root, '.git/hooks/pre-commit');
    writeFileSync(hook, '#!/bin/sh\necho "not on fridays" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    await userA.lore('ask', 'alpha', 'Why?');
    expect((await failSync(userA)).message).toBe('git did not accept the commit: not on fridays');
  });
});

describe('conflicts', () => {
  /** Both change the same line of a topic; user-a publishes first. */
  async function conflict(): Promise<[Clone, Clone]> {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    const topic = userA.read('topics/alpha.md').replace('co_owners: []', 'co_owners: [user-b]');
    userA.write('topics/alpha.md', topic);
    await userA.sync();
    await userB.sync();
    await userA.lore(...finding('alpha', "User A's finding."));
    await userB.lore(...finding('alpha', "User B's finding."));
    await userA.sync();
    return [userA, userB];
  }

  it('say who changed what, and leave everything as it was', async () => {
    const [, userB] = await conflict();
    await userB.lore('ask', 'beta', 'Unrelated.');
    userB.write('scratch.txt', 'untracked');
    const files = ['topics/alpha.md', 'questions/beta/Q-0001.md', 'scratch.txt'];
    const before = files.map((file) => userB.read(file));

    const error = await failSync(userB);
    expect(error.code).toBe('SYNC_CONFLICT');
    expect(error.message).toMatch(
      /^You and a teammate changed the same place in topics\/alpha\.md \(last changed by User A on \d{4}-\d\d-\d\d\)\. Nothing is lost:/,
    );
    expect(error.message).toContain('git pull --rebase origin main');
    expect(files.map((file) => userB.read(file))).toEqual(before);
    expect(userB.git('status')).not.toContain('in progress');
    expect(userB.subjects(1)).toEqual(['lore: update alpha, beta (user-b)']);
    expect(await lintErrors(userB)).toBe(0);
    // Asking again gives the same answer rather than a worse state.
    expect((await failSync(userB)).message).toBe(error.message);
  });

  it('can be resolved by following the message', async () => {
    const [userA, userB] = await conflict();
    const { message } = await failSync(userB);
    const pull = /run "git (pull --rebase origin main)"/.exec(message)?.[1]?.split(' ') ?? [];
    expect(userB.tryGit(...pull)).toBe(false);
    userB.write(
      'topics/alpha.md',
      userB.read('topics/alpha.md').replace(/^(<{7}|={7}|>{7}).*\n/gm, ''),
    );
    userB.git('add', 'topics/alpha.md');
    expect(userB.tryGit('rebase', '--continue')).toBe(true);
    expect((await userB.sync()).status).toBe('synced');
    await userA.sync();
    for (const clone of [userA, userB]) {
      expect(clone.read('topics/alpha.md')).toContain("User A's finding.");
      expect(clone.read('topics/alpha.md')).toContain("User B's finding.");
    }
  });

  it('stay resolved when they were resolved with a merge commit', async () => {
    const [userA, userB] = await conflict();
    await failSync(userB);
    expect(userB.tryGit('merge', '--quiet', 'origin/main')).toBe(false);
    userB.write(
      'topics/alpha.md',
      userA.read('topics/alpha.md').replace('User A', 'User A and User B'),
    );
    userB.git('add', 'topics/alpha.md');
    userB.git('commit', '--quiet', '--no-edit');
    expect((await userB.sync()).status).toBe('synced');
    await userA.sync();
    expect(userA.read('topics/alpha.md')).toContain("User A and User B's finding.");
  });

  it('with questions that collide at the same time lose nothing either', async () => {
    const [userA, userB] = await conflict();
    await userA.lore('ask', 'beta', 'From user-a.');
    await userA.sync();
    await userB.lore('ask', 'beta', 'From user-b.');
    const error = await failSync(userB);
    expect(error.message).toContain('topics/alpha.md');
    expect(error.message).not.toContain('Q-0001');
    expect(userB.read('questions/beta/Q-0001.md')).toContain('From user-b.');
  });

  it('that git itself cannot get past stop the sync instead of retrying forever', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore('ask', 'alpha', 'From user-a.');
    await userB.lore('ask', 'alpha', 'From user-b.');
    await userB.lore('ask', 'beta', 'Something else.');
    await userA.sync();
    // Numbering settles this conflict, but git then refuses to continue, every time.
    const hook = join(userB.root, '.git/hooks/prepare-commit-msg');
    writeFileSync(
      hook,
      '#!/bin/sh\n[ -d "$(git rev-parse --git-path rebase-merge)" ] || exit 0\necho "disk is full" >&2\nexit 1\n',
    );
    chmodSync(hook, 0o755);
    const error = await failSync(userB);
    expect(error.code).toBe('SYNC_CONFLICT');
    expect(error.message).toContain('disk is full');
    expect(error.message).toContain('your files are as they were');
    expect(userB.git('status')).not.toContain('in progress');
    expect(userB.read('questions/alpha/Q-0001.md')).toContain('From user-b.');
    // Once the cause is gone, the same work goes through.
    rmSync(hook);
    expect((await userB.sync()).renumbered).toMatchObject([{ from: 'Q-0001', to: 'Q-0003' }]);
  });

  it('that git reports without starting a rebase are passed on', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    userA.write('notes.txt', 'tracked by user-a');
    userA.commit('notes');
    await userA.sync();
    userB.write('notes.txt', 'in the way');
    await userB.lore('ask', 'alpha', 'Why?');
    const error = await failSync(userB);
    expect(error.code).toBe('SYNC_CONFLICT');
    expect(userB.read('notes.txt')).toBe('in the way');
    expect(userB.git('status')).not.toContain('in progress');
  });
});
