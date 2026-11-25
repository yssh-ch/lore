import { readDoc } from '../store/documents.js';
import type { FileChange } from '../store/repository.js';
import { CONFIG_FILE, QUESTIONS_DIR, TOPICS_DIR, type Workspace } from '../store/workspace.js';
import { toQuestion } from './questions.js';

interface Described {
  action: string;
  /** Slug of the topic the change is about, if it is about one. */
  topic: string | null;
  path: string;
}

/** Most telling first: what a commit on one topic is named after when it does several things. */
const ACTIONS = [
  'create',
  'update',
  'answer',
  'close',
  'acknowledge',
  'ask',
  'edit question on',
  'delete question on',
  'delete',
];

export interface CommitMessage {
  subject: string;
  body: string;
}

/**
 * The standard commit message (spec 5.4): `lore: <action> <topic> (<user>)`,
 * with one line per file below it. A message from the caller takes the place of
 * action and topic.
 */
export function commitMessage(
  ws: Workspace,
  changes: FileChange[],
  user: string,
  message = '',
): CommitMessage {
  const described = changes.map((change) => describe(ws, change));
  const [headline = '', ...rest] = message.trim().split('\n');
  const list = described.map(({ action, path }) => `- ${action.replace(/ on$/, '')} ${path}`);
  return {
    subject: subjectLine(tidy(headline, user) || summarize(changes, described), user),
    body: [rest.join('\n').trim(), list.join('\n')].filter(Boolean).join('\n\n'),
  };
}

export const subjectLine = (what: string, user: string | null) =>
  `lore: ${what}${user ? ` (${user})` : ''}`;

/** People and AIs may already have written the prefix or the name. */
function tidy(headline: string, user: string): string {
  const text = headline.trim().replace(/^lore:\s*/i, '');
  return text.endsWith(`(${user})`) ? text.slice(0, -user.length - 2).trim() : text;
}

function describe(ws: Workspace, { path, kind }: FileChange): Described {
  const [directory, name = '', file] = path.split('/');
  if (directory === TOPICS_DIR && file === undefined && name.endsWith('.md')) {
    const action = { created: 'create', updated: 'update', deleted: 'delete' }[kind];
    return { action, topic: name.replace(/\.md$/, ''), path };
  }
  if (directory === QUESTIONS_DIR && file?.endsWith('.md')) {
    return { action: questionAction(ws, path, kind), topic: name, path };
  }
  const action = { created: 'add', updated: 'update', deleted: 'delete' }[kind];
  return { action, topic: null, path };
}

function questionAction(ws: Workspace, path: string, kind: FileChange['kind']): string {
  if (kind === 'created') return 'ask';
  const stored = kind === 'updated' && readDoc(ws.root, path);
  if (!stored) return 'delete question on';
  const { status } = toQuestion(stored);
  return {
    open: 'edit question on',
    acknowledged: 'acknowledge',
    answered: 'answer',
    wontfix: 'close',
  }[status];
}

function summarize(changes: FileChange[], described: Described[]): string {
  const about = described.filter(({ topic }) => topic !== null);
  const topics = [...new Set(about.map(({ topic }) => topic))];
  const actions = ACTIONS.filter((action) => about.some((change) => change.action === action));
  if (topics.length === 0) {
    const fresh = changes.some(({ path, kind }) => path === CONFIG_FILE && kind === 'created');
    return fresh ? 'set up workspace' : 'update workspace';
  }
  const action = topics.length === 1 || actions.length === 1 ? actions[0] : 'update';
  return `${action} ${topics.length <= 3 ? topics.join(', ') : `${topics.length} topics`}`;
}
