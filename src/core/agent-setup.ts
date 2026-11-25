import { LoreError } from '../schemas/errors.js';
import { createDoc, readFileText, saveDoc } from '../store/documents.js';
import { isInsideGitRepo, repositoryRoot } from '../store/git.js';
import type { Workspace } from '../store/workspace.js';
import {
  MCP_SERVER,
  SKILL,
  SKILL_MARK,
  SNIPPET,
  SNIPPET_END,
  SNIPPET_START,
} from '../templates/agent.js';

export const SKILL_PATH = '.claude/skills/lore/SKILL.md';
export const MCP_PATH = '.mcp.json';
export const INSTRUCTION_PATHS = ['CLAUDE.md', 'AGENTS.md'];

export interface SetupFile {
  path: string;
  action: 'created' | 'updated' | 'kept';
  /** Why a file was kept, when that needs saying. */
  note: string;
}

export interface InstallResult {
  message: string;
  files: SetupFile[];
  warnings: string[];
}

/**
 * Set up AI assistants for a workspace: instructions for any assistant, the MCP
 * server and a skill for Claude Code. Safe to run again after an update; what
 * people wrote themselves is kept.
 */
export function installAgentInstructions(ws: Workspace): InstallResult {
  // Check everything first, so that a problem leaves no half-done setup.
  const plans = [...INSTRUCTION_PATHS.map((path) => planSnippet(ws, path)), planMcp(ws)];
  const files = [...plans.map((write) => write()), installSkill(ws)];

  const warnings: string[] = [];
  const shared = files
    .filter(({ action }) => action === 'updated')
    .map(({ path }) => path)
    .filter((path) => !isOwnSetupFile(path, readFileText(ws.root, path) ?? ''));
  if (shared.length > 0) {
    warnings.push(
      `${shared.join(', ')} already existed. Commit the change yourself: "lore sync" leaves it to you.`,
    );
  }
  const repository = isInsideGitRepo(ws.root, ws.env) ? repositoryRoot(ws.root, ws.env) : null;
  if (repository !== null && repository !== ws.root) {
    warnings.push(
      `This workspace is inside a larger repository. Start your AI in ${ws.root}, or set LORE_WORKSPACE to it.`,
    );
  }
  const changed = files.some(({ action }) => action !== 'kept');
  const message = changed
    ? 'AI assistants are set up for this workspace. Share it with "lore sync".'
    : 'AI assistants are already set up. Nothing changed.';
  return { message, files, warnings };
}

// ---------------------------------------------------------------- CLAUDE.md, AGENTS.md

/** Check the file now; the returned function writes it. */
function planSnippet(ws: Workspace, path: string): () => SetupFile {
  const text = readFileText(ws.root, path);
  if (text !== null && importsOther(path, text)) return () => kept(path, 'imports the other file');
  if (text !== null) withSnippet(path, text);
  // Read again: when one file is a link to the other, its block is in place by now.
  return () => installSnippet(ws, path, readFileText(ws.root, path));
}

const importsOther = (path: string, text: string) =>
  INSTRUCTION_PATHS.some(
    (other) => other !== path && text.split('\n').some((line) => line.trim() === `@${other}`),
  );

function installSnippet(ws: Workspace, path: string, text: string | null): SetupFile {
  if (text === null) {
    createDoc(ws.root, path, `${SNIPPET}\n`);
    return { path, action: 'created', note: '' };
  }
  const updated = withSnippet(path, text);
  if (updated === text) return kept(path);
  saveDoc(ws.root, path, updated);
  return { path, action: 'updated', note: '' };
}

/** The text with our block replaced, or added at the end. Everything else stays. */
function withSnippet(path: string, text: string): string {
  // The opening line may have been written by another version of Lore.
  const start = text.search(/^<!-- lore:start\b.*-->$/m);
  if (start === -1) {
    if (text.includes(SNIPPET_END)) throw brokenMarkers(path);
    const gap = text === '' ? '' : text.endsWith('\n') ? '\n' : '\n\n';
    return `${text}${gap}${SNIPPET}\n`;
  }
  const end = text.indexOf(SNIPPET_END, start);
  if (end === -1) throw brokenMarkers(path);
  return text.slice(0, start) + SNIPPET + text.slice(end + SNIPPET_END.length);
}

const brokenMarkers = (path: string) =>
  new LoreError(
    'INVALID_INPUT',
    `${path} has only one of the lines "${SNIPPET_START}" and "${SNIPPET_END}". Restore the other or remove it, then run this again.`,
  );

// ---------------------------------------------------------------- .mcp.json

/** Check .mcp.json now; the returned function writes it. */
function planMcp(ws: Workspace): () => SetupFile {
  const path = MCP_PATH;
  const text = readFileText(ws.root, path);
  if (text === null) {
    return () => {
      createDoc(ws.root, path, json({ mcpServers: { lore: MCP_SERVER } }));
      return { path, action: 'created', note: '' };
    };
  }
  const config = parseObject(path, text);
  const servers = config.mcpServers ?? {};
  if (!isObject(servers))
    throw new LoreError('INVALID_INPUT', `${path}: mcpServers must be an object.`);
  if ('lore' in servers) return () => kept(path, 'already has a server called lore');
  return () => {
    saveDoc(ws.root, path, json({ ...config, mcpServers: { ...servers, lore: MCP_SERVER } }));
    return { path, action: 'updated', note: '' };
  };
}

function parseObject(path: string, text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = text.trim() === '' ? {} : JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new LoreError(
      'INVALID_INPUT',
      `${path} is not valid JSON: ${reason}. Nothing was changed.`,
    );
  }
  if (!isObject(value)) throw new LoreError('INVALID_INPUT', `${path} must hold a JSON object.`);
  return value;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// ---------------------------------------------------------------- skill

function installSkill(ws: Workspace): SetupFile {
  const path = SKILL_PATH;
  const text = readFileText(ws.root, path);
  if (text === null) {
    createDoc(ws.root, path, SKILL);
    return { path, action: 'created', note: '' };
  }
  if (text === SKILL) return kept(path);
  if (!text.includes(SKILL_MARK)) return kept(path, 'has been rewritten by hand');
  saveDoc(ws.root, path, SKILL);
  return { path, action: 'updated', note: '' };
}

const kept = (path: string, note = ''): SetupFile => ({ path, action: 'kept', note });

/**
 * Whether a file holds what this setup writes and nothing else, so that `lore
 * sync` may share it. A file that people wrote in is theirs to commit.
 */
export function isOwnSetupFile(path: string, text: string): boolean {
  if (path === SKILL_PATH) return text === SKILL;
  if (path === MCP_PATH) return text === json({ mcpServers: { lore: MCP_SERVER } });
  return INSTRUCTION_PATHS.includes(path) && text === `${SNIPPET}\n`;
}
