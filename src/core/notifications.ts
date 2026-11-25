import type { Member } from '../schemas/config.js';
import { topicPath } from '../store/documents.js';
import { Repository } from '../store/repository.js';
import type { Workspace } from '../store/workspace.js';
import { localDate, shiftDate } from './dates.js';
import type { DigestResult } from './digest.js';
import {
  byUrgency,
  isPending,
  loadQuestions,
  type QuestionSummary,
  summarizeQuestion,
} from './questions.js';
import { findSecrets } from './secrets.js';
import { isStale, lastReviewed } from './staleness.js';
import { plural } from './text.js';
import { loadTopics, type Topic } from './topics.js';

/** What people are told about (spec Section 13), and in which words. Sending is in notify.ts. */

export type NotificationKind =
  | 'new_question'
  | 'overdue_question'
  | 'stale_topic'
  | 'answered_question';

export interface Notification {
  /** The same for as long as the occasion lasts, so that it is told only once. */
  key: string;
  kind: NotificationKind;
  /** Handle of the person it is for; "" when nobody looks after the topic. */
  to: string;
  /** Whether that person does not want it. */
  muted: boolean;
  /** When it came about, if that is known. */
  at: Date | null;
  /** Slug of the topic, and id of the question if it is about one. */
  topic: string;
  question: string | null;
  /** One line, marked up for Slack. */
  text: string;
}

/** What people read first. */
const ORDER: NotificationKind[] = [
  'overdue_question',
  'new_question',
  'answered_question',
  'stale_topic',
];

/** Everything that people should have been told by now, whether or not they were. */
export function findOccasions(ws: Workspace): Notification[] {
  const words = new Words(ws);
  const topics = new Map(loadTopics(ws).map((topic) => [topic.stem, topic]));
  const questions = loadQuestions(ws)
    .map((question) => summarizeQuestion(ws, question))
    .sort(byUrgency);
  return [
    ...questions.flatMap((question) =>
      aboutQuestion(ws, topics.get(question.topic) ?? null, question, words),
    ),
    ...[...topics.values()].flatMap((topic) => staleness(ws, topic, words)),
  ].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

function staleness(ws: Workspace, { stem, frontmatter }: Topic, words: Words): Notification[] {
  if (!isStale(frontmatter, ws.config, localDate(ws.now()))) return [];
  const reviewed = lastReviewed(frontmatter);
  const since =
    frontmatter.status === 'stale'
      ? frontmatter.updated
      : reviewed && shiftDate(reviewed, ws.config.stale_after_days + 1);
  return ownersOf(ws, frontmatter).map((to) => ({
    key: `stale ${stem} ${reviewed ?? ''} ${to}`,
    kind: 'stale_topic',
    to,
    muted: isMuted(ws, to, stem),
    at: since ? new Date(`${since}T00:00:00`) : null,
    topic: stem,
    question: null,
    text: words.stale(stem, frontmatter.title, reviewed),
  }));
}

function aboutQuestion(
  ws: Workspace,
  topic: Topic | null,
  question: QuestionSummary,
  words: Words,
): Notification[] {
  const { id, status, asked_by, asked_at, answered_at, age_days } = question;
  const slug = question.topic;
  const title = topic?.frontmatter.title ?? null;
  const looking = topic ? [topic.frontmatter.owner, ...topic.frontmatter.co_owners] : [];
  const asked = asked_at === null ? null : new Date(asked_at);
  const tell = (
    kind: NotificationKind,
    name: string,
    people: string[],
    at: Date | null,
    text: string,
  ): Notification[] =>
    people.map((to) => ({
      key: `${name} ${id} ${asked_at ?? ''} ${to}`,
      kind,
      to,
      muted: isMuted(ws, to, slug),
      at,
      topic: slug,
      question: id,
      text,
    }));

  if (!isPending(status)) {
    // Whoever looks after the topic answered it themselves, or saw it answered.
    const member = ws.config.members.some(({ handle }) => handle === asked_by);
    if (!member || looking.includes(asked_by)) return [];
    const when = answered_at === null ? null : new Date(answered_at);
    const text = words.answered(slug, title, question);
    return tell('answered_question', 'answered', [asked_by], when, text);
  }

  const owners = ownersOf(ws, topic?.frontmatter ?? null).filter(
    (handle) => handle === '' || handle !== asked_by,
  );
  const { question_sla_days } = ws.config;
  if (age_days !== null && asked !== null && age_days > question_sla_days) {
    const late = new Date(asked.getTime() + (question_sla_days + 1) * 86_400_000);
    const text = words.overdue(slug, title, question);
    return tell('overdue_question', 'overdue', owners, late, text);
  }
  if (status !== 'open') return [];
  return tell('new_question', 'new', owners, asked, words.asked(slug, title, question));
}

/** Members who look after a topic; "" stands for nobody. */
function ownersOf(ws: Workspace, topic: { owner: string; co_owners: string[] } | null): string[] {
  const members = new Set(ws.config.members.map(({ handle }) => handle));
  const owners = topic ? [topic.owner, ...topic.co_owners] : [];
  const present = [...new Set(owners)].filter((handle) => members.has(handle));
  return present.length > 0 ? present : [''];
}

function isMuted(ws: Workspace, handle: string, slug: string): boolean {
  const muted = ws.config.notifications.mute[handle];
  return muted === 'all' || (muted?.includes(slug) ?? false);
}

// ---------------------------------------------------------------- words

/** More than this in one message, and people stop reading. */
const PER_MESSAGE = 10;

/** One message for one person, with everything that is new for them. */
export function messageFor(ws: Workspace, to: string, notifications: Notification[]): string {
  const member = ws.config.members.find(({ handle }) => handle === to);
  const name = member ? mention(member) : 'Nobody looks after these';
  const shown = notifications.slice(0, PER_MESSAGE).map(({ text }) => `• ${text}`);
  const rest = notifications.length - shown.length;
  return [
    `*${name}* (${clean(ws.config.workspace)})`,
    ...shown,
    ...(rest > 0 ? [`…and ${rest} more. \`lore attention\` shows what waits for you.`] : []),
  ].join('\n');
}

/** A weekly digest, short enough to be read in a channel. */
export function digestMessage(ws: Workspace, digest: DigestResult): string {
  const words = new Words(ws);
  const titles = new Map(loadTopics(ws).map(({ stem, frontmatter }) => [stem, frontmatter.title]));
  const section = (title: string, lines: string[]) =>
    lines.length === 0
      ? []
      : [
          '',
          `*${title}*`,
          ...lines.slice(0, PER_MESSAGE).map((line) => `• ${line}`),
          ...(lines.length > PER_MESSAGE ? [`…and ${lines.length - PER_MESSAGE} more`] : []),
        ];
  return [
    `*${clean(ws.config.workspace)}: ${digest.heading}*, ${digest.since} to ${digest.until}`,
    ...section(
      'New topics',
      digest.new_topics.map(
        ({ slug, title, owner, summary }) =>
          `${words.topic(slug, title)} by ${words.person(owner)}${summary ? `: ${brief(summary)}` : ''}`,
      ),
    ),
    ...section(
      'Updated topics',
      digest.updated_topics.map(
        ({ slug, title, owner, changes }) =>
          `${words.topic(slug, title)} by ${words.person(owner)}${changes.length > 0 ? `, ${plural(changes.length, 'change')}` : ''}`,
      ),
    ),
    ...section(
      'Unanswered questions',
      digest.unanswered_questions.map(({ id, topic, age_days, text }) => {
        const late = (age_days ?? 0) > ws.config.question_sla_days;
        const waiting = late ? `, waiting ${plural(age_days ?? 0, 'day')}` : '';
        return `${clean(id)} on ${words.topic(topic, titles.get(topic) ?? null)}${waiting}: "${brief(text)}"`;
      }),
    ),
  ].join('\n');
}

const mention = ({ slack, name }: Member) => (slack ? `<@${slack}>` : clean(name));

/**
 * Text from others, as it may go into a message. Slack reads "<...>" as links and
 * mentions, so text must not be able to make one; and a secret stays where it is.
 */
function clean(text: string): string {
  if (findSecrets(text).length > 0) return '(hidden, because it looks like it holds a secret)';
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/** The beginning of a longer text. */
function brief(text: string): string {
  if (findSecrets(text).length > 0) return clean(text);
  const line = text.replace(/\s+/g, ' ').trim();
  return clean(line.length <= 200 ? line : `${line.slice(0, 199).trimEnd()}…`);
}

class Words {
  private readonly names: Map<string, string>;
  private readonly address: string | null;

  constructor(ws: Workspace) {
    this.names = new Map(ws.config.members.map(({ handle, name }) => [handle, name]));
    this.address = linkTemplate(ws);
  }

  /** A topic's title, leading to it where possible. Without a title, there is no such topic. */
  topic(slug: string, title: string | null): string {
    if (title === null) return `${clean(slug) || 'a topic'} (not found)`;
    const label = clean(title).replaceAll('|', '/');
    if (this.address === null) return `${label} (${clean(topicPath(slug))})`;
    const path = topicPath(slug).split('/').map(encodeURIComponent).join('/');
    const url = this.address
      .replaceAll('{slug}', encodeURIComponent(slug))
      .replaceAll('{path}', path);
    return `<${url}|${label}>`;
  }

  person(handle: string): string {
    return clean(this.names.get(handle) ?? (handle ? `@${handle}` : 'no one'));
  }

  asked(slug: string, title: string | null, { id, asked_by, priority, text }: QuestionSummary) {
    const urgent = priority === 'high' ? ', high priority' : '';
    return `New question on ${this.topic(slug, title)} from ${this.person(asked_by)}: "${brief(text)}" (${clean(id)}${urgent})`;
  }

  overdue(slug: string, title: string | null, { id, asked_by, age_days, text }: QuestionSummary) {
    return `Waiting ${plural(age_days ?? 0, 'day')}: ${clean(id)} on ${this.topic(slug, title)} from ${this.person(asked_by)}: "${brief(text)}"`;
  }

  answered(slug: string, title: string | null, question: QuestionSummary): string {
    const about = `your question ${clean(question.id)} on ${this.topic(slug, title)}`;
    if (question.status === 'answered') {
      const where = question.answered_in ? `, in "${clean(question.answered_in)}"` : '';
      return `Answered: ${about}${where}`;
    }
    const reason = /^Won't fix \([^)]*\): (.+)$/m.exec(question.text)?.[1];
    return `Closed without an answer: ${about}${reason ? `. "${brief(reason)}"` : ''}`;
  }

  stale(slug: string, title: string, reviewed: string | null): string {
    const when = reviewed ? `last reviewed ${reviewed}` : 'never reviewed';
    return `Stale: ${this.topic(slug, title)}, ${when}. If it still holds: \`lore review ${clean(slug)}\``;
  }
}

// ---------------------------------------------------------------- links

/** Where files are shown, on the hosts whose addresses we know. */
const HOSTS = new Map([
  ['github.com', 'blob'],
  ['gitlab.com', '-/blob'],
  ['bitbucket.org', 'src'],
]);

/** "https://host/team/repo.git", "ssh://git@host/team/repo" or "git@host:team/repo". */
const REMOTE =
  /^(?:(?:https?|ssh):\/\/)?(?:[^@/\s]*@)?([a-z.]+)(?::\d+(?=\/))?[:/]([\w.-]+(?:\/[\w.-]+)+)\/?$/i;

/**
 * Where links lead: `notifications.link`, or the file on the remote's website.
 * Only the host and the name of the repository are used of the remote's address,
 * which may hold a password.
 */
export function linkTemplate(ws: Workspace): string | null {
  const { link } = ws.config.notifications;
  if (link) return link;
  const { remote, branch } = ws.config.sync;
  const repo = new Repository(ws.root, ws.env, remote, branch, null);
  const address = (repo.exists() ? repo.remoteUrl() : null) ?? '';
  const [, host = '', name = ''] = REMOTE.exec(address) ?? [];
  const view = HOSTS.get(host.toLowerCase());
  if (view === undefined) return null;
  const folder = encodeURI(repo.folder());
  return `https://${host.toLowerCase()}/${name.replace(/\.git$/, '')}/${view}/${encodeURI(branch)}/${folder}{path}`;
}
