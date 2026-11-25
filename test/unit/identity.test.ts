import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { currentMember } from '../../src/core/identity.js';
import { openWorkspace } from '../../src/store/workspace.js';
import { cleanEnv, copyFixture, now } from '../helpers.js';

function whoIs(env: NodeJS.ProcessEnv, git: Record<string, string> = {}): string {
  const root = copyFixture('workspace');
  execFileSync('git', ['init', '--quiet'], { cwd: root, env: cleanEnv() });
  for (const [key, value] of Object.entries(git)) {
    execFileSync('git', ['config', key, value], { cwd: root, env: cleanEnv() });
  }
  return currentMember(openWorkspace({ cwd: root, env: cleanEnv(env), now })).handle;
}

describe('currentMember', () => {
  it('uses LORE_USER first', () => {
    expect(whoIs({ LORE_USER: 'priya' }, { 'user.name': 'Maya Okafor' })).toBe('priya');
    expect(whoIs({ LORE_USER: ' @Priya ' })).toBe('priya');
  });

  it('falls back to the git user name, matched by name or handle', () => {
    expect(whoIs({}, { 'user.name': 'maya okafor' })).toBe('maya');
    expect(whoIs({}, { 'user.name': 'omar' })).toBe('omar');
  });

  it('falls back to the git email', () => {
    expect(whoIs({}, { 'user.name': 'M.', 'user.email': 'LIN@example.com' })).toBe('lin');
  });

  it('rejects an unknown LORE_USER instead of falling back', () => {
    expect(() => whoIs({ LORE_USER: 'zoe' }, { 'user.name': 'Maya Okafor' })).toThrow(
      /LORE_USER is "zoe", which is not a member/,
    );
  });

  it('explains what to do when nothing matches', () => {
    expect(() => whoIs({})).toThrow(/Set LORE_USER to your handle/);
    expect(() => whoIs({}, { 'user.name': 'Stranger' })).toThrow(/Set LORE_USER/);
  });
});
