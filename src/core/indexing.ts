import { LoreError } from '../schemas/errors.js';
import {
  hashDoc,
  listQuestionPaths,
  listTopicPaths,
  readDoc,
  type StoredDoc,
  statDoc,
} from '../store/documents.js';
import {
  type FileStamp,
  type IndexChangeSet,
  type IndexedDoc,
  SearchIndex,
} from '../store/search-index.js';
import type { Workspace } from '../store/workspace.js';
import { toQuestion } from './questions.js';
import { plural } from './text.js';

export interface ReindexResult {
  message: string;
  topics: number;
  questions: number;
}

/** Rebuild the index from the files. */
export function reindex(ws: Workspace): ReindexResult {
  const index = SearchIndex.create(ws.root);
  try {
    refresh(ws, index);
    const topics = index.topicCount();
    const questions = index.known().size - topics;
    return {
      message: `Indexed ${plural(topics, 'topic')} and ${plural(questions, 'question')}.`,
      topics,
      questions,
    };
  } finally {
    index.close();
  }
}

export interface IndexChanges {
  updated: string[];
  removed: string[];
}

/** Bring the index in line with the files, touching only those whose hash changed. */
export function updateIndex(ws: Workspace): IndexChanges {
  const index = SearchIndex.open(ws.root);
  try {
    return refresh(ws, index);
  } finally {
    index.close();
  }
}

/**
 * Index a file that was just written. The write already succeeded and the index
 * is disposable, so a failure here is a warning rather than an error.
 */
export function indexAfterWrite(ws: Workspace, path: string): string[] {
  try {
    const index = SearchIndex.open(ws.root);
    try {
      refresh(ws, index, path);
    } finally {
      index.close();
    }
    return [];
  } catch (error) {
    return [`The search index was not updated (${reason(error)}). Run "lore reindex".`];
  }
}

/** Run a query against an index that reflects the files as they are now. */
export function withFreshIndex<T>(ws: Workspace, query: (index: SearchIndex) => T): T {
  let index: SearchIndex | undefined;
  try {
    index = SearchIndex.open(ws.root);
    refresh(ws, index);
  } catch (error) {
    index?.close();
    throw new LoreError(
      'STALE_INDEX',
      `The search index could not be updated (${reason(error)}). Run "lore reindex".`,
    );
  }
  try {
    return query(index);
  } finally {
    index.close();
  }
}

/**
 * A file is read again only when its size or modification time differs from
 * when it was indexed, and reindexed only when its hash does. `written` was
 * just changed by us, so it is always read.
 */
function refresh(ws: Workspace, index: SearchIndex, written?: string): IndexChanges {
  const known = index.known();
  const paths = workspacePaths(ws);
  const changes: IndexChangeSet = { upserts: [], deletes: [], stamps: [] };
  const updated: string[] = [];
  const present = new Set<string>();

  for (const path of paths) {
    const stamp = statDoc(ws.root, path);
    const before = known.get(path);
    if (stamp && before && path !== written) {
      if (before.mtime === stamp.mtime && before.size === stamp.size) {
        present.add(path);
        continue;
      }
    }
    const hash = stamp && hashDoc(ws.root, path);
    if (!stamp || !hash) continue;
    const settled = { ...stamp, mtime: settledTime(stamp) };
    if (before?.hash === hash) {
      present.add(path);
      changes.stamps.push({ path, ...settled });
      continue;
    }
    const stored = readDoc(ws.root, path);
    if (!stored) continue;
    present.add(path);
    changes.upserts.push({ ...toIndexed(stored, hash), ...settled });
    updated.push(path);
  }
  changes.deletes = [...known.keys()].filter((path) => !present.has(path));
  if (changes.upserts.length + changes.deletes.length + changes.stamps.length > 0) {
    index.apply(changes);
  }
  return { updated, removed: changes.deletes };
}

/**
 * A file changed moments ago may change again without its stamp changing, so
 * its time is not trusted: 0 makes the next refresh read it again.
 */
function settledTime({ mtime }: FileStamp): number {
  return Math.abs(Date.now() - mtime) < 2000 ? 0 : mtime;
}

function workspacePaths(ws: Workspace): string[] {
  return [...listTopicPaths(ws.root), ...listQuestionPaths(ws.root)];
}

function toIndexed({ path, stem, doc, ...rest }: StoredDoc, hash: string): IndexedDoc {
  const topic = path.startsWith('topics/');
  const { title, summary, tags } = doc.data;
  return {
    path,
    kind: topic ? 'topic' : 'question',
    key: topic ? stem : (toQuestion({ path, stem, doc, ...rest }).frontmatter?.id ?? stem),
    hash,
    frontmatter: doc.data,
    title: topic ? text(title, stem) : '',
    summary: topic ? text(summary) : '',
    tags: topic && Array.isArray(tags) ? tags.map((tag) => text(tag)).join(' ') : '',
    // The template's hints are the same in every topic and say nothing about it.
    body: doc.body.replace(/<!--[\s\S]*?-->/g, ''),
  };
}

const text = (value: unknown, fallback = '') =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;

const reason = (error: unknown) =>
  error instanceof Error ? error.message.split('\n')[0] : String(error);
