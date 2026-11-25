import { userInfo } from 'node:os';
import { basename, resolve } from 'node:path';
import { handleSchema } from '../schemas/common.js';
import { configSchema, memberSchema } from '../schemas/config.js';
import { LoreError } from '../schemas/errors.js';
import { type InitInput, initInputSchema } from '../schemas/inputs.js';
import { createDoc, ensureLines } from '../store/documents.js';
import { inlineYaml } from '../store/frontmatter.js';
import { currentBranch, gitConfigValue, initGitRepo, isInsideGitRepo } from '../store/git.js';
import {
  CACHE_DIR,
  CONFIG_FILE,
  findWorkspaceRoot,
  loadConfig,
  QUESTIONS_DIR,
  type Surroundings,
  setting,
  TEMPLATES_DIR,
  TOPICS_DIR,
} from '../store/workspace.js';
import { CONFIG_TEMPLATE } from '../templates/config.js';
import { QUESTION_TEMPLATE } from '../templates/question.js';
import { TOPIC_TEMPLATE } from '../templates/topic.js';
import { slugify } from './ids.js';
import { parseInput } from './input.js';
import { COUNTERS_ATTRIBUTE } from './numbering.js';

export interface InitResult {
  message: string;
  root: string;
  workspace: string;
  /** Handle of the member added to a new config. */
  handle: string | null;
  created: string[];
  updated: string[];
  kept: string[];
  warnings: string[];
}

/** Scaffold a workspace. Safe to run again: existing files are kept as they are. */
export function initWorkspace(surroundings: Surroundings, input: InitInput = {}): InitResult {
  const { workspace, handle } = parseInput(initInputSchema, input);
  const { env } = surroundings;
  const root = resolve(surroundings.cwd);

  const enclosing = findWorkspaceRoot(root);
  if (enclosing !== null && enclosing !== root) {
    throw new LoreError(
      'INVALID_INPUT',
      `${root} is already inside the Lore workspace at ${enclosing}.`,
    );
  }

  const result: InitResult = {
    message: '',
    root,
    workspace: '',
    handle: null,
    created: [],
    updated: [],
    kept: [],
    warnings: [],
  };
  const create = (path: string, text: string) => {
    (createDoc(root, path, text) ? result.created : result.kept).push(path);
  };
  const ensure = (path: string, lines: string[]) => {
    result[ensureLines(root, path, lines)].push(path);
  };

  if (!isInsideGitRepo(root, env)) {
    if (initGitRepo(root, env, 'main')) result.created.push('.git/');
    else result.warnings.push('This is not a git repository yet. Run "git init" before syncing.');
  }

  if (enclosing === null) {
    const name = gitConfigValue(root, env, 'user.name');
    const member = handle ?? defaultHandle(env, name);
    create(
      CONFIG_FILE,
      renderConfig({
        workspace: workspace ?? (slugify(basename(root)) || 'lore'),
        handle: member,
        name: name ?? member,
        email: validEmail(gitConfigValue(root, env, 'user.email')),
        branch: acceptedBranch(currentBranch(root, env)),
      }),
    );
    result.handle = member;
  } else {
    result.kept.push(CONFIG_FILE);
  }
  result.workspace = loadConfig(root).workspace;

  create(`${TOPICS_DIR}/.gitkeep`, '');
  create(`${QUESTIONS_DIR}/.gitkeep`, '');
  create(`${TEMPLATES_DIR}/topic.md`, TOPIC_TEMPLATE);
  create(`${TEMPLATES_DIR}/question.md`, QUESTION_TEMPLATE);
  ensure('.gitignore', [`${CACHE_DIR}/`]);
  ensure('.gitattributes', [
    `${TOPICS_DIR}/** text eol=lf`,
    `${QUESTIONS_DIR}/** text eol=lf`,
    `${CONFIG_FILE} text eol=lf`,
    COUNTERS_ATTRIBUTE,
  ]);

  result.message =
    result.created.length + result.updated.length === 0
      ? `Workspace "${result.workspace}" is already set up. Nothing changed.`
      : `Workspace "${result.workspace}" is ready in ${root}.`;
  return result;
}

function defaultHandle(env: NodeJS.ProcessEnv, gitName: string | null): string {
  const requested = handleSchema.safeParse(setting(env.LORE_USER)?.replace(/^@/, '').toLowerCase());
  if (requested.success) return requested.data;
  const candidates = [gitName?.trim().split(/\s+/)[0], systemUser()];
  for (const candidate of candidates) {
    const handle = slugify(candidate ?? '').slice(0, 39);
    if (handle) return handle;
  }
  return 'me';
}

function systemUser(): string {
  try {
    return userInfo().username;
  } catch {
    return '';
  }
}

function acceptedBranch(branch: string | null): string {
  const result = configSchema.safeParse({ workspace: 'w', members: [], sync: { branch } });
  return result.success ? result.data.sync.branch : 'main';
}

/** Git allows addresses such as "me@laptop", which the config schema does not. */
function validEmail(email: string | null): string | null {
  return memberSchema.shape.email.safeParse(email).success ? email : null;
}

function renderConfig(values: {
  workspace: string;
  handle: string;
  name: string;
  email: string | null;
  branch: string;
}): string {
  const members = [
    `  - handle: ${inlineYaml(values.handle)}`,
    `    name: ${inlineYaml(values.name)}`,
    ...(values.email ? [`    email: ${inlineYaml(values.email)}`] : []),
  ].join('\n');
  const fields: Record<string, string> = {
    workspace: inlineYaml(values.workspace),
    members,
    branch: inlineYaml(values.branch),
  };
  return CONFIG_TEMPLATE.replace(/\{\{(\w+)\}\}/g, (_, name: string) => fields[name] ?? '');
}
