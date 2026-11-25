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
    const [maya] = (await makeTeam('maya')) as [Clone];
    expect(await maya.sync()).toMatchObject({
      status: 'up_to_date',
      ok: true,
      commit: null,
      sent: 0,
      message: 'Everything is up to date.',
    });
  });

  it('a new workspace: first commit, then a remote that is still empty', async () => {
    const base = tempDir();
    const root = join(base, 'maya');
    mkdirSync(root);
    const maya = new Clone(root, 'maya');
    await maya.lore('init');
    await maya.lore('new', 'Alpha', '--summary', 'S.');
    expect(await maya.json('sync')).toMatchObject({
      status: 'no_remote',
      ok: true,
      commit: { subject: 'lore: create alpha (maya)' },
      message: expect.stringContaining('There is no remote "origin" to sync with yet.'),
    });
    expect(maya.git('status', '--porcelain')).toBe('');
    await maya.lore('new', 'Beta', '--summary', 'S.');
    await maya.json('sync');

    const remote = join(base, 'remote.git');
    execFileSync('git', ['init', '--quiet', '--bare', remote], { env: cleanEnv() });
    maya.git('remote', 'add', 'origin', remote);
    expect(await maya.sync()).toMatchObject({ status: 'synced', sent: 2 });
    // Plain git now knows where to pull from, too.
    expect(maya.git('rev-parse', '--abbrev-ref', '@{upstream}').trim()).toBe('origin/main');
  });

  it('a workspace set up by init alone', async () => {
    const maya = new Clone(tempDir(), 'maya');
    await maya.lore('init');
    expect((await maya.json('sync')).commit.subject).toBe('lore: set up workspace (maya)');
  });

  it('offline: the work is committed and sent later', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const remote = maya.git('remote', 'get-url', 'origin').trim();
    renameSync(remote, `${remote}.away`);
    await maya.lore('ask', 'alpha', 'Offline?');
    const result = await troubledSync(maya);
    expect(result).toMatchObject({ status: 'offline', ok: false, sent: 0 });
    expect(result.commit.subject).toBe('lore: ask alpha (maya)');
    expect(result.message).toContain('Your work is safe on this computer');
    // Everything keeps working, and more work adds up.
    await maya.lore('ask', 'beta', 'Still offline?');
    expect((await troubledSync(maya)).status).toBe('offline');
    renameSync(`${remote}.away`, remote);
    expect(await maya.sync()).toMatchObject({ status: 'synced', sent: 2, commit: null });
    await priya.sync();
    expect(priya.questionFiles()).toEqual(['alpha/Q-0001', 'beta/Q-0002']);
  });

  it('auto_push off: receives, but sends nothing', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const config = `${maya.read('lore.config.yaml')}sync:\n  auto_push: false\n`;
    maya.write('lore.config.yaml', config);
    await priya.lore('ask', 'alpha', 'From priya.');
    await priya.sync();
    await maya.lore(...finding('alpha', 'Mine.'));
    const result = await maya.sync();
    expect(result).toMatchObject({ status: 'not_pushed', ok: true, sent: 0 });
    expect(result.received.questions).toEqual(['Q-0001']);
    expect(result.message).toContain('auto_push is off');
    expect((await priya.sync()).received.commits).toBe(0);
    expect(await maya.sync()).toMatchObject({ status: 'not_pushed', commit: null });
  });

  it('a remote that refuses', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    const remote = maya.git('remote', 'get-url', 'origin').trim();
    const hook = join(remote, 'hooks/pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "protected branch" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    await maya.lore('ask', 'alpha', 'Why?');
    const result = await troubledSync(maya);
    expect(result).toMatchObject({ status: 'push_refused', ok: false, sent: 0 });
    expect(result.message).toContain('did not accept your work');
    expect(result.commit).not.toBeNull();
  });

  it('someone who only reads can sync without being a member', async () => {
    const [maya, reader] = (await makeTeam('maya', 'visitor')) as [Clone, Clone];
    await maya.lore(...finding('alpha', 'News.'));
    await maya.sync();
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
    const maya = new Clone(root, 'maya');
    await maya.lore('init');
    execFileSync('rm', ['-rf', join(root, '.git')]);
    expect((await failSync(maya)).message).toContain('git init');
  });

  it('on another branch, so that branch never ends up on main', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    maya.git('switch', '--quiet', '-c', 'experiment');
    await maya.lore(...finding('alpha', 'Experimental.'));
    const before = head(maya);
    const error = await failSync(maya);
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toContain('on branch "experiment", but this workspace syncs "main"');
    expect(head(maya)).toBe(before);
    expect((await priya.sync()).received.commits).toBe(0);
    maya.git('switch', '--quiet', '--detach');
    expect((await failSync(maya)).message).toContain('not on a branch');
  });

  it('in the middle of a rebase or merge', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    for (const clone of [maya, priya]) {
      clone.write('topics/beta.md', clone.read('topics/beta.md').replace('S', clone.user));
      clone.write('topics/beta.md', clone.read('topics/beta.md').replace('second', clone.user));
      clone.commit();
    }
    await maya.sync();
    priya.git('fetch', '--quiet');
    expect(priya.tryGit('rebase', 'origin/main')).toBe(false);
    const error = await failSync(priya);
    expect(error).toMatchObject({
      code: 'SYNC_CONFLICT',
      message: expect.stringContaining('A git rebase is in progress'),
    });
    priya.git('rebase', '--abort');
    expect(priya.tryGit('merge', 'origin/main')).toBe(false);
    expect((await failSync(priya)).message).toContain('A git merge is in progress');
  });

  it('when a commit hook objects', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    const hook = join(maya.root, '.git/hooks/pre-commit');
    writeFileSync(hook, '#!/bin/sh\necho "not on fridays" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    await maya.lore('ask', 'alpha', 'Why?');
    expect((await failSync(maya)).message).toBe('git did not accept the commit: not on fridays');
  });
});

describe('conflicts', () => {
  /** Both change the same line of a topic; maya publishes first. */
  async function conflict(): Promise<[Clone, Clone]> {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const topic = maya.read('topics/alpha.md').replace('co_owners: []', 'co_owners: [priya]');
    maya.write('topics/alpha.md', topic);
    await maya.sync();
    await priya.sync();
    await maya.lore(...finding('alpha', "Maya's finding."));
    await priya.lore(...finding('alpha', "Priya's finding."));
    await maya.sync();
    return [maya, priya];
  }

  it('say who changed what, and leave everything as it was', async () => {
    const [, priya] = await conflict();
    await priya.lore('ask', 'beta', 'Unrelated.');
    priya.write('scratch.txt', 'untracked');
    const files = ['topics/alpha.md', 'questions/beta/Q-0001.md', 'scratch.txt'];
    const before = files.map((file) => priya.read(file));

    const error = await failSync(priya);
    expect(error.code).toBe('SYNC_CONFLICT');
    expect(error.message).toMatch(
      /^You and a teammate changed the same place in topics\/alpha\.md \(last changed by Maya Okafor on \d{4}-\d\d-\d\d\)\. Nothing is lost:/,
    );
    expect(error.message).toContain('git pull --rebase origin main');
    expect(files.map((file) => priya.read(file))).toEqual(before);
    expect(priya.git('status')).not.toContain('in progress');
    expect(priya.subjects(1)).toEqual(['lore: update alpha, beta (priya)']);
    expect(await lintErrors(priya)).toBe(0);
    // Asking again gives the same answer rather than a worse state.
    expect((await failSync(priya)).message).toBe(error.message);
  });

  it('can be resolved by following the message', async () => {
    const [maya, priya] = await conflict();
    const { message } = await failSync(priya);
    const pull = /run "git (pull --rebase origin main)"/.exec(message)?.[1]?.split(' ') ?? [];
    expect(priya.tryGit(...pull)).toBe(false);
    priya.write(
      'topics/alpha.md',
      priya.read('topics/alpha.md').replace(/^(<{7}|={7}|>{7}).*\n/gm, ''),
    );
    priya.git('add', 'topics/alpha.md');
    expect(priya.tryGit('rebase', '--continue')).toBe(true);
    expect((await priya.sync()).status).toBe('synced');
    await maya.sync();
    for (const clone of [maya, priya]) {
      expect(clone.read('topics/alpha.md')).toContain("Maya's finding.");
      expect(clone.read('topics/alpha.md')).toContain("Priya's finding.");
    }
  });

  it('stay resolved when they were resolved with a merge commit', async () => {
    const [maya, priya] = await conflict();
    await failSync(priya);
    expect(priya.tryGit('merge', '--quiet', 'origin/main')).toBe(false);
    priya.write('topics/alpha.md', maya.read('topics/alpha.md').replace('Maya', 'Maya and Priya'));
    priya.git('add', 'topics/alpha.md');
    priya.git('commit', '--quiet', '--no-edit');
    expect((await priya.sync()).status).toBe('synced');
    await maya.sync();
    expect(maya.read('topics/alpha.md')).toContain("Maya and Priya's finding.");
  });

  it('with questions that collide at the same time lose nothing either', async () => {
    const [maya, priya] = await conflict();
    await maya.lore('ask', 'beta', 'From maya.');
    await maya.sync();
    await priya.lore('ask', 'beta', 'From priya.');
    const error = await failSync(priya);
    expect(error.message).toContain('topics/alpha.md');
    expect(error.message).not.toContain('Q-0001');
    expect(priya.read('questions/beta/Q-0001.md')).toContain('From priya.');
  });

  it('that git itself cannot get past stop the sync instead of retrying forever', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore('ask', 'alpha', 'From maya.');
    await priya.lore('ask', 'alpha', 'From priya.');
    await priya.lore('ask', 'beta', 'Something else.');
    await maya.sync();
    // Numbering settles this conflict, but git then refuses to continue, every time.
    const hook = join(priya.root, '.git/hooks/prepare-commit-msg');
    writeFileSync(
      hook,
      '#!/bin/sh\n[ -d "$(git rev-parse --git-path rebase-merge)" ] || exit 0\necho "disk is full" >&2\nexit 1\n',
    );
    chmodSync(hook, 0o755);
    const error = await failSync(priya);
    expect(error.code).toBe('SYNC_CONFLICT');
    expect(error.message).toContain('disk is full');
    expect(error.message).toContain('your files are as they were');
    expect(priya.git('status')).not.toContain('in progress');
    expect(priya.read('questions/alpha/Q-0001.md')).toContain('From priya.');
    // Once the cause is gone, the same work goes through.
    rmSync(hook);
    expect((await priya.sync()).renumbered).toMatchObject([{ from: 'Q-0001', to: 'Q-0003' }]);
  });

  it('that git reports without starting a rebase are passed on', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    maya.write('notes.txt', 'tracked by maya');
    maya.commit('notes');
    await maya.sync();
    priya.write('notes.txt', 'in the way');
    await priya.lore('ask', 'alpha', 'Why?');
    const error = await failSync(priya);
    expect(error.code).toBe('SYNC_CONFLICT');
    expect(priya.read('notes.txt')).toBe('in the way');
    expect(priya.git('status')).not.toContain('in progress');
  });
});
