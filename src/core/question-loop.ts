import { LoreError } from '../schemas/errors.js';
import {
  type AcknowledgeInput,
  type AskInput,
  acknowledgeInputSchema,
  askInputSchema,
  type ListQuestionsInput,
  listQuestionsInputSchema,
  type ResolveInput,
  resolveInputSchema,
} from '../schemas/inputs.js';
import type { QuestionStatus } from '../schemas/question.js';
import { questionPath, readFileText, saveDoc } from '../store/documents.js';
import { parseMarkdown, withBody, withScalars } from '../store/frontmatter.js';
import { TEMPLATES_DIR, type Workspace } from '../store/workspace.js';
import { QUESTION_TEMPLATE } from '../templates/question.js';
import { localDate, localTimestamp } from './dates.js';
import { currentMember } from './identity.js';
import { slugify } from './ids.js';
import { indexAfterWrite } from './indexing.js';
import { parseInput } from './input.js';
import { parseBody, plainText } from './markdown.js';
import { createNumbered } from './numbering.js';
import {
  byUrgency,
  isPending,
  loadQuestions,
  type Question,
  type QuestionSummary,
  summarizeQuestion,
  toQuestion,
} from './questions.js';
import { isStale } from './staleness.js';
import { fillTemplate } from './template.js';
import { at, plural } from './text.js';
import {
  assertOwner,
  isOwnedBy,
  loadTopics,
  requireTopic,
  summarize,
  type Topic,
  type TopicSummary,
} from './topics.js';

// ---------------------------------------------------------------- asking

export interface AskResult {
  message: string;
  id: string;
  topic: string;
  /** Who will be shown the question. */
  owner: string;
  path: string;
  warnings: string[];
}

/** Any member may ask about any topic. Writes a file of its own, never the topic. */
export function askQuestion(ws: Workspace, input: AskInput): AskResult {
  const { slug, text, context, priority } = parseInput(askInputSchema, input);
  const topic = requireTopic(ws, slug);
  const member = currentMember(ws);
  const template = readFileText(ws.root, `${TEMPLATES_DIR}/question.md`) ?? QUESTION_TEMPLATE;
  const body = context === '' ? text : `${text}\n\nContext: ${context}`;

  const { id, path } = createNumbered(ws, slug, (newId) => {
    const filled = fillTemplate(template, {
      id: newId,
      topic: slug,
      asked_by: member.handle,
      asked_at: localTimestamp(ws.now()),
      priority,
      text: body,
    });
    const doc = parseMarkdown(filled);
    const { problems } = toQuestion({ path: questionPath(slug, newId), stem: newId, doc });
    if (problems.length > 0) {
      const reasons = problems.map(({ field, message }) => `${field} ${message}`.trim()).join('; ');
      throw new LoreError(
        'INVALID_INPUT',
        `${TEMPLATES_DIR}/question.md has problems: ${reasons}.`,
      );
    }
    return filled;
  });
  const { title, owner } = topic.frontmatter;
  return {
    message: `Asked ${id} on "${title}". ${sentOnSync(owner)}`,
    id,
    topic: slug,
    owner,
    path,
    warnings: indexAfterWrite(ws, path),
  };
}

// ---------------------------------------------------------------- listing

export interface ListQuestionsResult {
  message: string;
  questions: QuestionSummary[];
}

export function listQuestions(ws: Workspace, input: ListQuestionsInput = {}): ListQuestionsResult {
  const { mine, slug, status } = parseInput(listQuestionsInputSchema, input);
  if (slug !== undefined) requireTopic(ws, slug);
  const owned = mine ? ownedTopics(ws) : null;

  const questions = loadQuestions(ws, slug)
    .filter((question) => (status ? question.status === status : isPending(question.status)))
    .filter(({ folder }) => owned === null || owned.has(folder))
    .map((question) => summarizeQuestion(ws, question))
    .sort(byUrgency);
  const kind = status ?? 'pending';
  const message = questions.length
    ? plural(questions.length, `${kind} question`)
    : `No ${kind} questions.`;
  return { message, questions };
}

function ownedTopics(ws: Workspace): Map<string, Topic> {
  const { handle } = currentMember(ws);
  const owned = loadTopics(ws).filter((topic) => isOwnedBy(topic, handle));
  return new Map(owned.map((topic) => [topic.stem, topic]));
}

// ---------------------------------------------------------------- answering

export interface QuestionUpdateResult {
  message: string;
  id: string;
  topic: string;
  status: QuestionStatus;
  path: string;
  warnings: string[];
}

/** The owner has seen a question and plans to address it. */
export function acknowledgeQuestion(ws: Workspace, input: AcknowledgeInput): QuestionUpdateResult {
  const { id } = parseInput(acknowledgeInputSchema, input);
  const { question } = requireOwnQuestion(ws, id, 'acknowledge');
  if (question.status === 'acknowledged') {
    return updated(ws, question, 'acknowledged', `${id} was already acknowledged.`);
  }
  assertUnresolved(question, id);
  saveDoc(ws.root, question.path, withScalars(question.doc.raw, { status: 'acknowledged' }));
  return updated(
    ws,
    question,
    'acknowledged',
    `Acknowledged ${id}. ${sentOnSync(asker(question))}`,
  );
}

/** The owner has answered a question in the topic, or says why it will not be answered. */
export function resolveQuestion(ws: Workspace, input: ResolveInput): QuestionUpdateResult {
  const { id, status, answered_in, reason } = parseInput(resolveInputSchema, input);
  const { question, topic, handle } = requireOwnQuestion(ws, id, 'resolve');
  assertUnresolved(question, id);

  if (status === 'wontfix') {
    const { doc } = question;
    const note = `Won't fix (${localDate(ws.now())}, ${at(handle)}): ${reason}`;
    const raw = withBody(doc, `${doc.body.trimEnd()}\n\n${note}\n`);
    saveDoc(ws.root, question.path, withScalars(raw, { status }));
    return updated(
      ws,
      question,
      status,
      `Closed ${id} without an answer. ${sentOnSync(asker(question))}`,
    );
  }
  const where = answered_in ?? '';
  const headings = headingsOf(topic);
  if (!headings.some((heading) => pointsAt(where, heading))) {
    throw new LoreError(
      'INVALID_INPUT',
      `"${where}" is not a heading in ${topic.path}, so ${at(asker(question))} could not find the answer. Headings: ${headings.join(', ')}.`,
    );
  }
  saveDoc(
    ws.root,
    question.path,
    withScalars(question.doc.raw, {
      status,
      answered_in: where,
      answered_at: localTimestamp(ws.now()),
    }),
  );
  return updated(
    ws,
    question,
    status,
    `Resolved ${id}: answered in "${where}". ${sentOnSync(asker(question))}`,
  );
}

const asker = ({ frontmatter }: Question) => frontmatter?.asked_by ?? '';

/** Nothing reaches a teammate before a sync, so never let the AI say that it has. */
const sentOnSync = (handle: string) => `${at(handle)} sees it after the next sync.`;

function requireOwnQuestion(
  ws: Workspace,
  id: string,
  action: string,
): { question: Question; topic: Topic; handle: string } {
  const found = loadQuestions(ws).filter(
    ({ stem, frontmatter }) => (frontmatter?.id ?? stem) === id || stem === id,
  );
  const [question] = found;
  if (!question) throw new LoreError('NOT_FOUND', `There is no question ${id}.`);
  if (found.length > 1) {
    throw new LoreError(
      'INVALID_INPUT',
      `${id} is used by more than one question: ${found.map(({ path }) => path).join(', ')}. "lore sync" gives them different numbers.`,
    );
  }
  const topic = requireTopic(ws, question.folder);
  const member = currentMember(ws);
  assertOwner(topic, member, `${action} questions on "${topic.stem}"`);
  if (question.frontmatter === null) {
    throw new LoreError(
      'INVALID_INPUT',
      `${question.path} cannot be changed until its frontmatter is fixed. "lore lint" shows what is wrong.`,
    );
  }
  return { question, topic, handle: member.handle };
}

function assertUnresolved({ status, frontmatter }: Question, id: string): void {
  if (isPending(status)) return;
  const how = status === 'answered' ? `answered in "${frontmatter?.answered_in}"` : 'closed';
  throw new LoreError('INVALID_INPUT', `${id} is already ${how}.`);
}

function updated(
  ws: Workspace,
  { path, folder, stem, frontmatter }: Question,
  status: QuestionStatus,
  message: string,
): QuestionUpdateResult {
  return {
    message,
    id: frontmatter?.id ?? stem,
    topic: folder,
    status,
    path,
    warnings: indexAfterWrite(ws, path),
  };
}

/** Headings of a topic, without the confidence tags and footnotes a finding carries. */
function headingsOf(topic: Topic): string[] {
  return parseBody(topic.doc.body)
    .filter((node) => node.type === 'heading')
    .map((node) =>
      plainText(node)
        .replace(/\[\^[^\]]*\]|\((?:high|medium|low|unverified|unsourced)\)/gi, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((heading) => heading !== '');
}

/** "Findings", "#findings" and "Findings, 2026-11-25" all point at "Findings". */
function pointsAt(reference: string, heading: string): boolean {
  const [wanted, actual] = [slugify(reference), slugify(heading)];
  return actual !== '' && (wanted === actual || wanted.startsWith(`${actual}-`));
}

// ---------------------------------------------------------------- attention

export interface AttentionQuestion extends QuestionSummary {
  topic_title: string;
}

export interface AttentionResult {
  message: string;
  user: string;
  /** Questions on the caller's topics that still need an answer, most pressing first. */
  pending_questions: AttentionQuestion[];
  /** The caller's topics that should be re-verified or archived, oldest review first. */
  stale_topics: TopicSummary[];
  /** Suggestions arrive with a later milestone; always empty until then. */
  suggestions: never[];
}

/** What is waiting for the caller, to show at the start of a session. */
export function getMyAttention(ws: Workspace): AttentionResult {
  const { handle } = currentMember(ws);
  const owned = ownedTopics(ws);
  const today = localDate(ws.now());

  const pending_questions = [...owned.values()]
    .flatMap((topic) =>
      loadQuestions(ws, topic.stem)
        .filter(({ status }) => isPending(status))
        .map((question) => ({
          ...summarizeQuestion(ws, question),
          topic_title: topic.frontmatter.title,
        })),
    )
    .sort(byUrgency);
  const stale_topics = [...owned.values()]
    .filter(({ frontmatter }) => isStale(frontmatter, ws.config, today))
    .map((topic) => summarize(ws, topic))
    .sort((a, b) => ((a.reviewed ?? '') < (b.reviewed ?? '') ? -1 : 1));

  return {
    message: attentionMessage(pending_questions, stale_topics),
    user: handle,
    pending_questions,
    stale_topics,
    suggestions: [],
  };
}

function attentionMessage(questions: AttentionQuestion[], stale: TopicSummary[]): string {
  const fresh = questions.filter(({ status }) => status === 'open').length;
  const seen = questions.length - fresh;
  const parts = [
    ...(fresh ? [plural(fresh, 'new question')] : []),
    ...(seen ? [plural(seen, 'acknowledged question')] : []),
    ...(stale.length ? [plural(stale.length, 'stale topic')] : []),
  ];
  return parts.length ? `Waiting for you: ${parts.join(', ')}.` : 'Nothing needs you right now.';
}
