import { LoreError } from '../schemas/errors.js';
import { type DigestInput, type NotifyInput, notifyInputSchema } from '../schemas/inputs.js';
import { readFileText, saveDoc } from '../store/documents.js';
import { postToSlack } from '../store/slack.js';
import { CACHE_DIR, CONFIG_FILE, setting, type Workspace } from '../store/workspace.js';
import { type DigestResult, makeDigest } from './digest.js';
import { parseInput } from './input.js';
import {
  digestMessage,
  findOccasions,
  messageFor,
  type Notification,
  type NotificationKind,
} from './notifications.js';
import { plural } from './text.js';

export interface NotifyMessage {
  /** Handle of the person, or "" for topics nobody looks after. */
  to: string;
  about: { kind: NotificationKind; topic: string; question: string | null }[];
  text: string;
  sent: boolean;
}

/**
 * - `sent`: everyone was told
 * - `nothing_new`: there was nothing to tell
 * - `dry_run`: this is what would be sent
 * - `failed`: some or all messages did not arrive; the next run tries again
 */
export type NotifyStatus = 'sent' | 'nothing_new' | 'dry_run' | 'failed';

export interface NotifyResult {
  message: string;
  status: NotifyStatus;
  ok: boolean;
  messages: NotifyMessage[];
  warnings: string[];
}

/** Where a computer remembers what it has told people, so that they hear it once. */
const TOLD_FILE = `${CACHE_DIR}/notified.json`;

/**
 * Tell people in Slack what is new for them: questions on their topics, questions
 * that wait too long, topics that went stale, and answers to what they asked.
 *
 * What was told is remembered. Without such a memory, only what came about lately
 * is told, so that a first run does not repeat the past.
 */
export async function notify(ws: Workspace, input: NotifyInput = {}): Promise<NotifyResult> {
  const { since, dry_run } = parseInput(notifyInputSchema, input);
  const webhook = dry_run ? null : requireWebhook(ws);
  const warnings: string[] = [];

  const told = readTold(ws, warnings);
  const earliest = ws.now().getTime() - milliseconds(since);
  const occasions = findOccasions(ws);
  const isNew = ({ key, at }: Notification) =>
    told === null ? at !== null && at.getTime() >= earliest : !told.has(key);
  const fresh = occasions.filter((occasion) => !occasion.muted && isNew(occasion));

  const messages = [...new Set(fresh.map(({ to }) => to))].sort(nobodyLast).map((to) => {
    const own = fresh.filter((occasion) => occasion.to === to);
    const about = own.map(({ kind, topic, question }) => ({ kind, topic, question }));
    return { own, message: { to, about, text: messageFor(ws, to, own), sent: false } };
  });
  const result: NotifyResult = {
    message: '',
    status: 'nothing_new',
    ok: true,
    messages: messages.map(({ message }) => message),
    warnings,
  };
  const people = messages.length === 1 ? '1 person' : `${messages.length} people`;

  if (webhook === null) {
    result.status = 'dry_run';
    result.message = messages.length === 0 ? NOTHING : `Would tell ${people}. Nothing was sent.`;
    return result;
  }
  const missed = new Set<string>();
  let reason: string | null = null;
  for (const { own, message } of messages) {
    reason ??= await postToSlack(ws.env, webhook, message.text);
    // When one does not arrive, the others would not either.
    if (reason !== null) for (const { key } of own) missed.add(key);
    message.sent = reason === null;
  }
  // Also what was muted or is too long ago: it is not news any more.
  remember(
    ws,
    occasions.map(({ key }) => key).filter((key) => !missed.has(key)),
    warnings,
  );

  const sent = messages.filter(({ message }) => message.sent).length;
  if (reason !== null) {
    result.status = 'failed';
    result.ok = false;
    result.message = `${reason}. ${sent} of ${plural(messages.length, 'message')} sent; the next run tries the rest again.`;
  } else if (messages.length > 0) {
    result.status = 'sent';
    result.message = `Told ${people} in Slack.`;
  } else {
    result.message = NOTHING;
  }
  return result;
}

const NOTHING = 'Nothing new to tell anyone.';

const nobodyLast = (a: string, b: string) =>
  Number(a === '') - Number(b === '') || (a < b ? -1 : 1);

// ---------------------------------------------------------------- digest

export interface SendDigestResult extends DigestResult {
  status: NotifyStatus;
  ok: boolean;
}

/** Post a digest to Slack. One without any content is not sent. */
export async function sendDigest(
  ws: Workspace,
  input: DigestInput = {},
): Promise<SendDigestResult> {
  const webhook = requireWebhook(ws);
  const digest = makeDigest(ws, input);
  const { new_topics, updated_topics, unanswered_questions } = digest;
  if (new_topics.length + updated_topics.length + unanswered_questions.length === 0) {
    const message = 'Nothing happened, so no digest was sent.';
    return { ...digest, message, status: 'nothing_new', ok: true };
  }
  const reason = await postToSlack(ws.env, webhook, digestMessage(ws, digest));
  return reason === null
    ? { ...digest, message: `Sent to Slack. ${digest.message}`, status: 'sent', ok: true }
    : { ...digest, message: `${reason}. The digest was not sent.`, status: 'failed', ok: false };
}

// ---------------------------------------------------------------- settings and memory

/**
 * The address to post to. Only Slack's own hosts, so that a changed config cannot
 * send a team's questions elsewhere, and this computer, to try things out.
 */
function requireWebhook(ws: Workspace): string {
  const address = setting(ws.env.LORE_SLACK_WEBHOOK) ?? ws.config.notifications.slack_webhook;
  if (!address) {
    throw new LoreError(
      'INVALID_INPUT',
      'There is no Slack webhook to send to. Set LORE_SLACK_WEBHOOK to its address; docs/notifications.md says how to get one.',
    );
  }
  const { protocol, hostname } = URL.canParse(address)
    ? new URL(address)
    : { protocol: '', hostname: '' };
  const slack = protocol === 'https:' && /^hooks\.slack(?:-gov)?\.com$/.test(hostname);
  const here = /^https?:$/.test(protocol) && ['127.0.0.1', 'localhost'].includes(hostname);
  if (!slack && !here) {
    throw new LoreError(
      'INVALID_INPUT',
      `The Slack webhook must be an address at https://hooks.slack.com. Check LORE_SLACK_WEBHOOK and ${CONFIG_FILE}.`,
    );
  }
  return address;
}

/** What people were told before; null when nothing is remembered. */
function readTold(ws: Workspace, warnings: string[]): Set<string> | null {
  const text = readFileText(ws.root, TOLD_FILE);
  if (text === null) return null;
  try {
    const { told } = JSON.parse(text) as { told: unknown };
    if (Array.isArray(told)) return new Set(told.map(String));
  } catch {
    // Handled like any other content we do not know.
  }
  warnings.push(`${TOLD_FILE} could not be read, so only what is recent counts as new.`);
  return null;
}

function remember(ws: Workspace, told: string[], warnings: string[]): void {
  try {
    saveDoc(ws.root, TOLD_FILE, `${JSON.stringify({ told: [...told].sort() }, null, 1)}\n`);
  } catch (error) {
    const why = error instanceof Error ? error.message.split('\n')[0] : String(error);
    warnings.push(`${TOLD_FILE} could not be written (${why}), so this may be told again.`);
  }
}

function milliseconds(span: string): number {
  const [, count = '0', unit = 'd'] = /^(\d+)([hdw])$/.exec(span) ?? [];
  const hours = { h: 1, d: 24, w: 168 }[unit as 'h' | 'd' | 'w'];
  return Number(count) * hours * 3_600_000;
}
