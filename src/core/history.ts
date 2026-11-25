import { LoreError } from '../schemas/errors.js';
import { type HistoryInput, historyInputSchema } from '../schemas/inputs.js';
import { type LogEntry, Repository } from '../store/repository.js';
import type { Workspace } from '../store/workspace.js';
import { parseInput } from './input.js';
import { plural } from './text.js';
import { requireTopic } from './topics.js';

export interface HistoryResult {
  message: string;
  slug: string;
  /** Commits that changed the topic, newest first. */
  entries: LogEntry[];
}

/** Who changed a topic and when, from git. */
export function topicHistory(ws: Workspace, input: HistoryInput): HistoryResult {
  const { slug, limit } = parseInput(historyInputSchema, input);
  const { path } = requireTopic(ws, slug);
  const { remote, branch } = ws.config.sync;
  const repo = new Repository(ws.root, ws.env, remote, branch, null);
  if (!repo.exists()) {
    throw new LoreError('INVALID_INPUT', 'This workspace is not a git repository yet.');
  }
  const entries = repo.commitAt('HEAD') === null ? [] : repo.log(path, limit);
  const message = entries.length
    ? `${plural(entries.length, 'commit')} changed ${path}.`
    : `${path} has not been committed yet.`;
  return { message, slug, entries };
}
