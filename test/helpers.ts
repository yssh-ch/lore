import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';
import { runCli } from '../src/cli/program.js';
import { openWorkspace, type Workspace } from '../src/core/index.js';

export const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));

/** The day the fixtures treat as today. */
export const TODAY = '2026-11-25';
export const now = () => new Date(`${TODAY}T10:00:00Z`);

/** An environment in which git knows nothing about whoever runs the tests. */
export function cleanEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: tmpdir(),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    // The fixtures are not part of the repository that Lore itself is in.
    GIT_CEILING_DIRECTORIES: [tmpdir(), FIXTURES].join(delimiter),
    ...extra,
  };
}

export function tempDir(): string {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'lore-test-')));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** A throwaway copy of a fixture workspace. */
export function copyFixture(name: 'workspace' | 'bad-workspace'): string {
  const directory = tempDir();
  cpSync(join(FIXTURES, name), directory, { recursive: true });
  return directory;
}

export function openAs(root: string, user: string, when: () => Date = now): Workspace {
  return openWorkspace({ cwd: root, env: cleanEnv({ LORE_USER: user }), now: when });
}

export interface CliRun {
  code: number;
  out: string;
  err: string;
}

export async function cli(
  cwd: string,
  argv: string[],
  options: {
    user?: string;
    env?: NodeJS.ProcessEnv;
    now?: () => Date;
    edit?: (path: string) => void;
    input?: string;
    stopped?: (soFar: () => string) => Promise<void>;
  } = {},
): Promise<CliRun> {
  let out = '';
  let err = '';
  const code = await runCli(argv, {
    version: '0.0.0-test',
    cwd,
    env: cleanEnv({ ...(options.user ? { LORE_USER: options.user } : {}), ...options.env }),
    now: options.now ?? now,
    stdout: { write: (text) => (out += text) },
    stderr: { write: (text) => (err += text) },
    edit: options.edit ?? null,
    readInput: async () => options.input ?? null,
    stopped: async () => options.stopped?.(() => out),
  });
  return { code, out, err };
}
