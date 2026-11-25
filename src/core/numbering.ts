import {
  createDoc,
  ensureLines,
  questionPath,
  readFileText,
  removeDoc,
  saveDoc,
} from '../store/documents.js';
import { parseMarkdown, withScalars } from '../store/frontmatter.js';
import {
  filesAt,
  mergeBase,
  readBlob,
  stage,
  type UnmergedFile,
  unmergedFiles,
} from '../store/git.js';
import { COUNTERS_FILE, QUESTIONS_DIR, type Workspace } from '../store/workspace.js';
import { loadQuestions, type Question, toQuestion } from './questions.js';

/**
 * Question numbers are sequential per workspace. Clones that work at the same
 * time can hand out the same number; whoever publishes second is renumbered,
 * because teammates may already refer to the question that arrived first.
 */

/** Git's built-in union driver keeps both sides' lines, so the counter never conflicts. */
export const COUNTERS_ATTRIBUTE = `${COUNTERS_FILE} merge=union`;

export const questionId = (number: number) => `Q-${String(number).padStart(4, '0')}`;

const numberOf = (id: string) => Number(/^Q-(\d+)$/.exec(id)?.[1] ?? 0);

/** The highest number ever handed out. A merged counter file may hold several lines. */
function readCounter(ws: Workspace): number {
  return highest(readFileText(ws.root, COUNTERS_FILE) ?? '');
}

function highest(counters: string): number {
  const numbers = [...counters.matchAll(/"question"\s*:\s*(\d+)/g)].map((match) =>
    Number(match[1]),
  );
  return Math.max(0, ...numbers);
}

const counterText = (number: number) => `${JSON.stringify({ question: number })}\n`;

function saveCounter(ws: Workspace, number: number): void {
  if (readFileText(ws.root, COUNTERS_FILE) === null) {
    ensureLines(ws.root, '.gitattributes', [COUNTERS_ATTRIBUTE]);
  }
  saveDoc(ws.root, COUNTERS_FILE, counterText(number));
}

/** The counter only grows, so a deleted question's number is not used again. */
function lastNumber(ws: Workspace): number {
  const used = loadQuestions(ws).flatMap(({ stem, frontmatter }) => [
    numberOf(stem),
    numberOf(frontmatter?.id ?? ''),
  ]);
  return Math.max(readCounter(ws), ...used);
}

/** Write a new question under the next free number. `text` gets its id. */
export function createNumbered(
  ws: Workspace,
  slug: string,
  text: (id: string) => string,
): { id: string; path: string } {
  for (let number = lastNumber(ws) + 1; ; number++) {
    const id = questionId(number);
    const path = questionPath(slug, id);
    if (!createDoc(ws.root, path, text(id))) continue; // another process was faster
    saveCounter(ws, number);
    return { id, path };
  }
}

export interface Renumbered {
  from: string;
  to: string;
  topic: string;
  path: string;
}

/**
 * Give questions that share a number distinct ones, after a merge. A published
 * question keeps its number; among the rest, the one asked first does.
 */
export function renumberDuplicates(ws: Workspace): Renumbered[] {
  const published = publishedQuestions(ws);
  const groups = new Map<string, Question[]>();
  for (const question of loadQuestions(ws)) {
    if (question.problems.length > 0 && question.frontmatter === null) continue;
    const id = question.frontmatter?.id ?? question.stem;
    groups.set(id, [...(groups.get(id) ?? []), question]);
  }
  return [...groups].flatMap(([from, questions]) =>
    questions
      .sort(
        (a, b) =>
          Number(published.has(b.path)) - Number(published.has(a.path)) ||
          askedAt(a) - askedAt(b) ||
          (a.path < b.path ? -1 : 1),
      )
      .slice(1)
      .map((question) => {
        const { id, path } = createNumbered(ws, question.folder, (newId) =>
          withScalars(question.doc.raw, { id: newId }),
        );
        removeDoc(ws.root, question.path);
        return { from, to: id, topic: question.folder, path };
      }),
  );
}

/** A question that is not published yet, in a file whose name was taken meanwhile. */
export interface Collision {
  path: string;
  /** The local question as it was before the rebase. */
  text: string;
  /** The question that was published under the same number. */
  published: string;
}

/**
 * Collisions are settled around a rebase rather than inside it. Commits that
 * touch a local question again would otherwise be replayed onto the published
 * question with the same file name, and git may merge that without a conflict.
 *
 *   1. findCollisions, after a fetch: note the local questions
 *   2. rebase; on a conflict, settleNumberConflicts takes the published side
 *   3. renumberCollisions: put the published files back exactly as they were
 *      and write the local questions under new numbers
 */
export function findCollisions(ws: Workspace): Collision[] {
  const upstream = upstreamRef(ws);
  const base = mergeBase(ws.root, ws.env, 'HEAD', upstream);
  if (base === null) return [];
  const before = filesAt(ws.root, ws.env, base, QUESTIONS_DIR);
  const published = filesAt(ws.root, ws.env, upstream, QUESTIONS_DIR);
  const local = filesAt(ws.root, ws.env, 'HEAD', QUESTIONS_DIR);

  return [...local].flatMap(([path, blob]) => {
    const other = published.get(path);
    if (before.has(path) || other === undefined || other === blob) return [];
    const text = readBlob(ws.root, ws.env, blob);
    const taken = readBlob(ws.root, ws.env, other);
    return areDifferentQuestions(path, text, taken) ? [{ path, text, published: taken }] : [];
  });
}

/**
 * Settle the conflicts that numbering causes while a rebase is under way, and
 * stage the result. Returns the paths that need a person.
 */
export function settleNumberConflicts(ws: Workspace, collisions: Collision[]): string[] {
  const taken = new Map(collisions.map(({ path, published }) => [path, published]));
  return unmergedFiles(ws.root, ws.env)
    .filter(({ path, blobs }) => {
      const published = taken.get(path);
      if (published !== undefined) saveDoc(ws.root, path, published);
      else if (path === COUNTERS_FILE) mergeCounter(ws, blobs);
      else return true;
      stage(ws.root, ws.env, [path]);
      return false;
    })
    .map(({ path }) => path);
}

/** After the rebase: every question ends up with a number of its own. */
export function renumberCollisions(ws: Workspace, collisions: Collision[]): Renumbered[] {
  for (const { path, published } of collisions) saveDoc(ws.root, path, published);
  const moved = collisions.map(({ path, text }) => {
    const [, topic = '', from = ''] = /^[^/]+\/(.+)\/([^/]+)\.md$/.exec(path) ?? [];
    const created = createNumbered(ws, topic, (id) => withScalars(text, { id }));
    return { from, to: created.id, topic, path: created.path };
  });
  return [...moved, ...renumberDuplicates(ws)];
}

function mergeCounter(ws: Workspace, blobs: UnmergedFile['blobs']): void {
  const sides = [blobs[2], blobs[3]].map((blob) =>
    blob ? highest(readBlob(ws.root, ws.env, blob)) : 0,
  );
  saveDoc(ws.root, COUNTERS_FILE, counterText(Math.max(...sides)));
}

const upstreamRef = ({ config }: Workspace) =>
  `refs/remotes/${config.sync.remote}/${config.sync.branch}`;

/** Question files on the remote branch, as far as the last fetch knows. */
function publishedQuestions(ws: Workspace): Map<string, string> {
  return filesAt(ws.root, ws.env, upstreamRef(ws), QUESTIONS_DIR);
}

/** False when they are versions of one question, whatever its status, or cannot be read. */
function areDifferentQuestions(path: string, a: string, b: string): boolean {
  const key = (raw: string) => {
    const { frontmatter, doc } = toQuestion({ path, stem: '', doc: parseMarkdown(raw) });
    if (frontmatter === null) return null;
    return [frontmatter.asked_by, frontmatter.asked_at, doc.body.trim().split('\n')[0]].join('|');
  };
  const [first, second] = [key(a), key(b)];
  return first !== null && second !== null && first !== second;
}

const askedAt = ({ frontmatter }: Question) =>
  frontmatter ? Date.parse(frontmatter.asked_at) : Number.POSITIVE_INFINITY;
