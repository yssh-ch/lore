import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { describeZodError } from '../schemas/common.js';
import { type Config, configSchema } from '../schemas/config.js';
import { LoreError } from '../schemas/errors.js';
import { readText } from './files.js';

export const CONFIG_FILE = 'lore.config.yaml';
export const TOPICS_DIR = 'topics';
export const QUESTIONS_DIR = 'questions';
export const TEMPLATES_DIR = 'templates';
export const CACHE_DIR = '.lore';
export const COUNTERS_FILE = 'counters.json';

/** An opened workspace plus the surroundings a command runs in. */
export interface Workspace {
  root: string;
  config: Config;
  env: NodeJS.ProcessEnv;
  now: () => Date;
}

export interface Surroundings {
  cwd: string;
  env: NodeJS.ProcessEnv;
  now: () => Date;
}

/**
 * An environment variable, or undefined when it is empty. Some clients pass on
 * "${LORE_USER:-}" from .mcp.json without expanding it; that counts as unset.
 */
export function setting(value: string | undefined): string | undefined {
  const text = value?.trim() ?? '';
  return text === '' || /^\$\{.*\}$/.test(text) ? undefined : text;
}

/** Nearest directory at or above `cwd` that holds a lore.config.yaml. */
export function findWorkspaceRoot(cwd: string): string | null {
  let directory = resolve(cwd);
  for (;;) {
    if (existsSync(join(directory, CONFIG_FILE))) return directory;
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

export function loadConfig(root: string): Config {
  let data: unknown;
  try {
    data = parse(readText(join(root, CONFIG_FILE)));
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    throw new LoreError('INVALID_INPUT', `${CONFIG_FILE} is not valid YAML: ${reason}`);
  }
  const result = configSchema.safeParse(data);
  if (result.success) return result.data;
  const problems = describeZodError(result.error, data)
    .map(({ field, message }) => `${field || 'file'} ${message}`)
    .join('; ');
  throw new LoreError('INVALID_INPUT', `${CONFIG_FILE} has problems: ${problems}.`);
}

/**
 * The workspace around `cwd`, or the one LORE_WORKSPACE points at. The latter is
 * for people whose AI works in another folder than the team's research.
 */
export function openWorkspace(surroundings: Surroundings): Workspace {
  const elsewhere = setting(surroundings.env.LORE_WORKSPACE);
  const start = elsewhere ? resolve(surroundings.cwd, elsewhere) : surroundings.cwd;
  const root = findWorkspaceRoot(start);
  if (root === null) {
    const hint = elsewhere ? 'Check LORE_WORKSPACE.' : 'Run "lore init" to create one.';
    throw new LoreError(
      'NOT_FOUND',
      `No Lore workspace here: no ${CONFIG_FILE} in ${start} or above. ${hint}`,
    );
  }
  return { root, config: loadConfig(root), env: surroundings.env, now: surroundings.now };
}
