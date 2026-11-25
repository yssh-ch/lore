import type { Member } from '../schemas/config.js';
import { LoreError } from '../schemas/errors.js';
import { type SyncInput, syncInputSchema } from '../schemas/inputs.js';
import { readFileText } from '../store/documents.js';
import { allLines, type FileChange, lastLine, Repository } from '../store/repository.js';
import {
  CONFIG_FILE,
  COUNTERS_FILE,
  QUESTIONS_DIR,
  TEMPLATES_DIR,
  TOPICS_DIR,
  type Workspace,
} from '../store/workspace.js';
import { INSTRUCTION_PATHS, isOwnSetupFile, MCP_PATH, SKILL_PATH } from './agent-setup.js';
import { commitMessage, subjectLine } from './commit-message.js';
import { currentMember } from './identity.js';
import { updateIndex } from './indexing.js';
import { parseInput } from './input.js';
import {
  findCollisions,
  type Renumbered,
  renumberCollisions,
  settleNumberConflicts,
} from './numbering.js';
import { findSecrets } from './secrets.js';
import { plural } from './text.js';

/** What Lore itself writes. Nothing else in the repository is ever committed by sync. */
const LORE_PATHS = [
  TOPICS_DIR,
  QUESTIONS_DIR,
  'suggestions',
  'digests',
  TEMPLATES_DIR,
  COUNTERS_FILE,
  CONFIG_FILE,
  '.gitattributes',
  '.gitignore',
];

/** Someone else may publish between our fetch and our push. */
const MAX_ATTEMPTS = 5;

/**
 * - `synced`: teammates' work is here and ours is on the remote
 * - `up_to_date`: there was nothing to exchange
 * - `not_pushed`: teammates' work is here; `sync.auto_push` keeps ours local
 * - `no_remote`: there is no remote to exchange with yet
 * - `offline`: the remote could not be reached
 * - `push_refused`: the remote did not accept our work
 */
export type SyncStatus =
  | 'synced'
  | 'up_to_date'
  | 'not_pushed'
  | 'no_remote'
  | 'offline'
  | 'push_refused';

export interface SyncResult {
  message: string;
  status: SyncStatus;
  /** False when work that should have been exchanged was not. */
  ok: boolean;
  /** The commit made of pending changes, if there were any. */
  commit: { hash: string; subject: string; files: string[] } | null;
  /** Commits sent to the remote. */
  sent: number;
  /** What teammates changed. */
  received: { commits: number; topics: string[]; questions: string[] };
  /** Questions whose number was already taken. */
  renumbered: Renumbered[];
  warnings: string[];
}

/**
 * Commit pending Lore changes, then exchange work with the team: fetch, replay
 * local commits on top, settle question numbers, reindex and push (spec 5.4).
 */
export function commitAndSync(ws: Workspace, input: SyncInput = {}): SyncResult {
  const { message } = parseInput(syncInputSchema, input);
  const member = memberIfKnown(ws);
  const { remote, branch } = ws.config.sync;
  const repo = new Repository(ws.root, ws.env, remote, branch, member && authorOf(member));
  assertReady(ws, repo);

  const result: SyncResult = {
    message: '',
    status: 'up_to_date',
    ok: true,
    commit: commitPending(ws, repo, message),
    sent: 0,
    received: { commits: 0, topics: [], questions: [] },
    renumbered: [],
    warnings: [],
  };
  const reason = exchange(ws, repo, member, result);
  try {
    updateIndex(ws);
  } catch (error) {
    const why = error instanceof Error ? error.message.split('\n')[0] : String(error);
    result.warnings.push(`The search index was not updated (${why}). Run "lore reindex".`);
  }
  result.ok = result.status !== 'offline' && result.status !== 'push_refused';
  result.message = summarize(ws, result, reason);
  return result;
}

function memberIfKnown(ws: Workspace): Member | null {
  try {
    return currentMember(ws);
  } catch (error) {
    // Someone who only reads may sync without being a member.
    if (error instanceof LoreError) return null;
    throw error;
  }
}

const authorOf = ({ handle, name, email }: Member) => ({
  name,
  email: email ?? `${handle}@lore.invalid`,
});

function assertReady(ws: Workspace, repo: Repository): void {
  const { branch } = ws.config.sync;
  if (!repo.exists()) {
    throw new LoreError(
      'INVALID_INPUT',
      'This workspace is not a git repository yet. Run "git init" first.',
    );
  }
  const unfinished = repo.unfinished();
  if (unfinished) {
    throw new LoreError(
      'SYNC_CONFLICT',
      `A git ${unfinished} is in progress. Finish it ("git ${unfinished} --continue") or cancel it ("git ${unfinished} --abort"), then sync again.`,
    );
  }
  const current = repo.currentBranch();
  if (current !== branch) {
    const where = current === null ? 'not on a branch' : `on branch "${current}"`;
    throw new LoreError(
      'INVALID_INPUT',
      `You are ${where}, but this workspace syncs "${branch}". Run "git switch ${branch}", or change sync.branch in ${CONFIG_FILE}.`,
    );
  }
}

// ---------------------------------------------------------------- commit

function commitPending(ws: Workspace, repo: Repository, message: string): SyncResult['commit'] {
  const changes = [...repo.changes(LORE_PATHS), ...ownSetupFiles(ws, repo)];
  if (changes.length === 0) return null;
  const { handle } = currentMember(ws); // a commit must be attributed
  const files = changes.map(({ path }) => path);
  refuseSecrets(ws, files);
  const { subject, body } = commitMessage(ws, changes, handle, message);
  return { ...commit(repo, files, subject, body), files };
}

/** Files that `lore install-agent-instructions` wrote from top to bottom. */
function ownSetupFiles(ws: Workspace, repo: Repository): FileChange[] {
  return repo
    .changes([...INSTRUCTION_PATHS, MCP_PATH, SKILL_PATH])
    .filter(({ path }) => isOwnSetupFile(path, readFileText(ws.root, path) ?? ''));
}

function commit(
  repo: Repository,
  files: string[],
  subject: string,
  body: string,
): { hash: string; subject: string } {
  const result = repo.commit(files, subject, body);
  if (!result.ok) {
    throw new LoreError(
      'INVALID_INPUT',
      `git did not accept the commit: ${lastLine(result.stderr || result.stdout)}`,
    );
  }
  return { hash: short(repo.commitAt('HEAD')), subject };
}

const short = (hash: string | null) => (hash ?? '').slice(0, 10);

/** Secrets are stopped before they enter history (spec 14). */
function refuseSecrets(ws: Workspace, files: string[]): void {
  const found = files.flatMap((file) =>
    findSecrets(readFileText(ws.root, file) ?? '').map(
      ({ line, name }) => `${file}:${line} (${name})`,
    ),
  );
  if (found.length === 0) return;
  throw new LoreError(
    'INVALID_INPUT',
    `Nothing was committed, because this looks like a secret: ${found.join(', ')}. Remove it, and revoke it if anyone else has seen it.`,
  );
}

// ---------------------------------------------------------------- exchange

/** Exchange commits with the remote, recording the outcome. Returns why it fell short, if it did. */
function exchange(
  ws: Workspace,
  repo: Repository,
  member: Member | null,
  result: SyncResult,
): string {
  const start = repo.commitAt('HEAD');
  if (!repo.hasRemote()) {
    result.renumbered.push(...renumber(ws, repo, member, []));
    result.status = 'no_remote';
    return '';
  }
  let refused: { upstream: string | null; reason: string } | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const fetched = repo.fetch();
    if (fetched.status === 'unreachable') {
      result.status = 'offline';
      return fetched.reason;
    }
    const upstream = fetched.status === 'missing' ? null : repo.commitAt(repo.upstream);
    if (refused && refused.upstream === upstream) break; // not a race: it will not change its mind

    receive(ws, repo, member, upstream, result);
    recordReceived(repo, start, upstream, result);
    if (result.commit && upstream !== null) {
      // Replaying gave the commit a new hash; report the one teammates will see.
      const hash = repo.findCommit(upstream, result.commit.subject) ?? repo.commitAt('HEAD');
      result.commit.hash = short(hash);
    }

    const head = repo.commitAt('HEAD');
    const ahead = head === null ? 0 : upstream === null ? 1 : repo.countCommits(upstream, head);
    if (ahead === 0) {
      result.status = result.received.commits > 0 ? 'synced' : 'up_to_date';
      return '';
    }
    if (!ws.config.sync.auto_push) {
      result.status = 'not_pushed';
      return '';
    }
    const pushed = repo.push(upstream === null);
    if (pushed.ok) {
      result.sent = upstream === null ? repo.countAll() : ahead;
      result.status = 'synced';
      return '';
    }
    refused = { upstream, reason: lastLine(pushed.stderr) };
  }
  result.status = 'push_refused';
  return refused?.reason ?? '';
}

/** Put local commits on top of the fetched branch and give every question its own number. */
function receive(
  ws: Workspace,
  repo: Repository,
  member: Member | null,
  upstream: string | null,
  result: SyncResult,
): void {
  // Also true right after someone resolved a conflict by hand: replaying their
  // commits would only bring the conflict back.
  if (upstream === null || repo.isAncestor(upstream, 'HEAD')) {
    result.renumbered.push(...renumber(ws, repo, member, []));
    return;
  }
  const collisions = findCollisions(ws);
  const stash = repo.stashTop();
  let step = repo.rebase();
  let stoppedAt: string | null | undefined;
  while (!step.ok) {
    if (repo.unfinished() !== 'rebase') {
      throw new LoreError(
        'SYNC_CONFLICT',
        `git could not add your work to your teammates': ${lastLine(step.stderr)}. Nothing was changed.`,
      );
    }
    const commit = repo.commitAt('REBASE_HEAD');
    if (commit === stoppedAt) throw stopForFailure(repo, step.stderr);
    stoppedAt = commit;
    const conflicts = settleNumberConflicts(ws, collisions);
    if (conflicts.length > 0) throw stopForConflict(ws, repo, upstream, conflicts);
    step = repo.continueRebase();
  }
  if (repo.stashTop() !== stash) {
    result.warnings.push(
      'Your uncommitted changes to other files could not be put back after the update. They are safe in git\'s stash: run "git stash pop".',
    );
  }
  result.renumbered.push(...renumber(ws, repo, member, collisions));
}

/** Say what happened, to whom, and what to do. */
function stopForConflict(
  ws: Workspace,
  repo: Repository,
  upstream: string,
  files: string[],
): LoreError {
  const state = undo(repo);
  const described = files.map((file) => {
    const change = repo.lastChange('HEAD', upstream, file);
    return change ? `${file} (last changed by ${change.author} on ${change.date})` : file;
  });
  const { remote, branch } = ws.config.sync;
  return new LoreError(
    'SYNC_CONFLICT',
    `You and a teammate changed the same place in ${described.join(' and ')}. ${state} ` +
      `To combine them: run "git pull --rebase ${remote} ${branch}", edit the places marked <<<<<<<, ` +
      `"git add" the files, run "git rebase --continue", then sync again.`,
  );
}

/** Git stopped at the same commit twice with nothing left to settle: trying again will not help. */
function stopForFailure(repo: Repository, stderr: string): LoreError {
  const state = undo(repo);
  return new LoreError(
    'SYNC_CONFLICT',
    `git could not add your work to your teammates': ${allLines(stderr)}. ${state}`,
  );
}

/** Put everything back as it was before the update, and say so. */
function undo(repo: Repository): string {
  return repo.abortRebase().ok
    ? 'Nothing is lost: your work is committed on this computer, and your files are as they were.'
    : 'The update could not be undone; run "git rebase --abort" to get your files back.';
}

function renumber(
  ws: Workspace,
  repo: Repository,
  member: Member | null,
  collisions: ReturnType<typeof findCollisions>,
): Renumbered[] {
  const renumbered = renumberCollisions(ws, collisions);
  if (renumbered.length === 0) return [];
  const files = repo.changes([QUESTIONS_DIR, COUNTERS_FILE, '.gitattributes']);
  const moves = renumbered.map(({ from, to, topic }) => `${from} to ${to} on ${topic}`);
  const [only] = moves;
  const what = moves.length === 1 ? `renumber ${only}` : `renumber ${moves.length} questions`;
  commit(
    repo,
    files.map(({ path }) => path),
    subjectLine(what, member?.handle ?? null),
    moves.length === 1 ? '' : moves.map((move) => `- ${move}`).join('\n'),
  );
  return renumbered;
}

function recordReceived(
  repo: Repository,
  start: string | null,
  upstream: string | null,
  result: SyncResult,
): void {
  if (start === null || upstream === null) return;
  const commits = repo.countCommits(start, upstream);
  if (commits === 0) return;
  const files = repo.changedByOthers(start, upstream, [TOPICS_DIR, QUESTIONS_DIR]);
  const names = (pattern: RegExp) => [
    ...new Set(files.flatMap((file) => pattern.exec(file)?.[1] ?? [])),
  ];
  result.received = {
    commits,
    topics: names(/^topics\/([^/]+)\.md$/),
    questions: names(/^questions\/[^/]+\/([^/]+)\.md$/),
  };
}

// ---------------------------------------------------------------- reporting

function summarize(ws: Workspace, result: SyncResult, reason: string): string {
  const { commit: made, received, sent } = result;
  const { remote } = ws.config.sync;
  const saved = made ? `Committed ${made.hash}. ` : '';
  switch (result.status) {
    case 'up_to_date':
      return `${saved}Everything is up to date.`;
    case 'no_remote':
      return `${saved}There is no remote "${remote}" to sync with yet.`;
    case 'offline':
      return `${saved}Could not reach ${remote}: ${reason}. Your work is safe on this computer; sync again when you are connected.`;
    case 'push_refused':
      return `${saved}${remote} did not accept your work: ${reason}. It is safe on this computer.`;
    case 'not_pushed':
      return `${saved}Received ${plural(received.commits, 'commit')}. Your work stays on this computer, because sync.auto_push is off.`;
    case 'synced':
      return `Synced: sent ${plural(sent, 'commit')}, received ${plural(received.commits, 'commit')}.`;
  }
}
