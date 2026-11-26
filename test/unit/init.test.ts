import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { initWorkspace, lintWorkspace, openWorkspace } from '../../src/core/index.js';
import { type InitInput, LoreError } from '../../src/schemas/index.js';
import { loadConfig } from '../../src/store/workspace.js';
import { cleanEnv, now, tempDir } from '../helpers.js';

const init = (
  cwd: string,
  env: NodeJS.ProcessEnv = { LORE_USER: 'user-a' },
  input: InitInput = {},
) => initWorkspace({ cwd, env: cleanEnv(env), now }, input);

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, env: cleanEnv(), encoding: 'utf8' });

describe('lore init', () => {
  it('scaffolds an empty directory into a workspace that lints clean', () => {
    const root = join(tempDir(), 'My Team');
    mkdirSync(root);
    const result = init(root);
    expect(result.created).toEqual([
      '.git/',
      'lore.config.yaml',
      'topics/.gitkeep',
      'questions/.gitkeep',
      'templates/topic.md',
      'templates/question.md',
      '.gitignore',
      '.gitattributes',
    ]);
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toBe('.lore/\n');
    expect(loadConfig(root)).toMatchObject({
      workspace: 'my-team',
      members: [{ handle: 'user-a', name: 'user-a' }],
      stale_after_days: 60,
      sync: { remote: 'origin', branch: 'main', auto_push: true },
    });
    const ws = openWorkspace({ cwd: root, env: cleanEnv({ LORE_USER: 'user-a' }), now });
    expect(lintWorkspace(ws)).toMatchObject({ ok: true, issues: [] });
  });

  it('works from any directory below the root', () => {
    const root = tempDir();
    init(root);
    expect(openWorkspace({ cwd: join(root, 'topics'), env: cleanEnv(), now }).root).toBe(root);
  });

  it('changes nothing when run again', () => {
    const root = tempDir();
    init(root);
    const config = join(root, 'lore.config.yaml');
    writeFileSync(config, readFileSync(config, 'utf8').replace('60', '30'));
    const again = init(root, { LORE_USER: 'someone-else' });
    expect(again).toMatchObject({ created: [], updated: [], handle: null });
    expect(again.message).toContain('already set up');
    expect(loadConfig(root)).toMatchObject({
      stale_after_days: 30,
      members: [{ handle: 'user-a' }],
    });
  });

  it('fits into an existing repository without overwriting anything', () => {
    const root = tempDir();
    git(root, 'init', '--quiet', '--initial-branch=trunk');
    writeFileSync(join(root, '.gitignore'), 'node_modules/');
    mkdirSync(join(root, 'templates'));
    writeFileSync(join(root, 'templates/topic.md'), 'ours');
    const result = init(root);
    expect(result.created).not.toContain('.git/');
    expect(result.updated).toEqual(['.gitignore']);
    expect(result.kept).toEqual(['templates/topic.md']);
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toBe('node_modules/\n.lore/\n');
    expect(readFileSync(join(root, 'templates/topic.md'), 'utf8')).toBe('ours');
    expect(loadConfig(root).sync.branch).toBe('trunk');
  });

  it('takes the first member from git', () => {
    const root = tempDir();
    git(root, 'init', '--quiet');
    git(root, 'config', 'user.name', 'User-B "B" Example: lead');
    git(root, 'config', 'user.email', 'user-b@example.com');
    expect(init(root, {}).handle).toBe('user-b');
    expect(loadConfig(root).members).toEqual([
      { handle: 'user-b', name: 'User-B "B" Example: lead', email: 'user-b@example.com' },
    ]);
  });

  it('leaves out a git email that is not a real address', () => {
    const root = tempDir();
    git(root, 'init', '--quiet');
    git(root, 'config', 'user.name', 'User-B');
    git(root, 'config', 'user.email', 'user-b@laptop');
    init(root, {});
    expect(loadConfig(root).members).toEqual([{ handle: 'user-b', name: 'User-B' }]);
  });

  it('accepts a handle and a workspace name', () => {
    const root = tempDir();
    init(root, {}, { handle: 'data_team', workspace: 'Acme: research' });
    expect(loadConfig(root)).toMatchObject({
      workspace: 'Acme: research',
      members: [{ handle: 'data_team' }],
    });
  });

  it('keeps LORE_USER as the handle, so the person is recognized right away', () => {
    const root = tempDir();
    expect(init(root, { LORE_USER: 'data_team' }).handle).toBe('data_team');
  });

  it('finds some handle even when nothing identifies the person', () => {
    expect(init(tempDir(), {}).handle).toMatch(/^[a-z0-9]/);
  });

  it('refuses to nest a workspace inside another', () => {
    const root = tempDir();
    init(root);
    const inner = join(root, 'topics');
    expect(() => init(inner)).toThrow(LoreError);
    expect(existsSync(join(inner, 'lore.config.yaml'))).toBe(false);
  });

  it('still works when git is not installed', () => {
    const root = tempDir();
    const result = init(root, { LORE_USER: 'user-a', PATH: '/nonexistent' });
    expect(result.warnings).toEqual([expect.stringContaining('git init')]);
    expect(loadConfig(root).members).toEqual([{ handle: 'user-a', name: 'user-a' }]);
  });
});

describe('a broken config', () => {
  it.each([
    ['workspace: [unclosed', 'not valid YAML'],
    ['members: []\n', 'workspace is required'],
    ['workspace: w\nmembers:\n  - handle: Not Valid\n    name: N\n', 'members.0.handle must be'],
    ['', 'has problems'],
  ])('%j is explained', (text, reason) => {
    const root = tempDir();
    writeFileSync(join(root, 'lore.config.yaml'), text);
    expect(() => openWorkspace({ cwd: root, env: cleanEnv(), now })).toThrow(reason);
  });

  it('a missing workspace points to lore init', () => {
    expect(() => openWorkspace({ cwd: tempDir(), env: cleanEnv(), now })).toThrow('lore init');
  });
});
