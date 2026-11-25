import type { z } from 'zod';
import { type Confidence, describeZodError, type FieldProblem } from '../schemas/common.js';
import type { Member } from '../schemas/config.js';
import { LoreError } from '../schemas/errors.js';
import {
  type AddFindingInput,
  addFindingInputSchema,
  type CreateTopicInput,
  createTopicInputSchema,
  type ListTopicsInput,
  listTopicsInputSchema,
  type ReadTopicInput,
  type ReviewTopicInput,
  readTopicInputSchema,
  reviewTopicInputSchema,
} from '../schemas/inputs.js';
import {
  type TopicFrontmatter,
  type TopicStatus,
  topicFrontmatterSchema,
} from '../schemas/topic.js';
import {
  createDoc,
  listTopicPaths,
  readDoc,
  type StoredDoc,
  saveDoc,
  topicPath,
} from '../store/documents.js';
import { parseMarkdown, withBody, withScalars } from '../store/frontmatter.js';
import { TEMPLATES_DIR, type Workspace } from '../store/workspace.js';
import { TOPIC_TEMPLATE } from '../templates/topic.js';
import { localDate } from './dates.js';
import { findingLines, lacksSource, resolveSources, type SourceRef } from './findings.js';
import { currentMember } from './identity.js';
import { newTopicId, slugify } from './ids.js';
import { indexAfterWrite } from './indexing.js';
import { parseInput } from './input.js';
import { appendFootnote, appendListItem, prependListItem } from './markdown.js';
import {
  byUrgency,
  countQuestions,
  isPending,
  loadQuestions,
  type QuestionCounts,
  type QuestionSummary,
  summarizeQuestion,
  unanswered,
} from './questions.js';
import { isStale, shownStatus } from './staleness.js';
import { fillTemplate } from './template.js';
import { at, plural } from './text.js';

export interface Topic extends StoredDoc {
  /**
   * Frontmatter as far as it could be read. Invalid fields hold a neutral
   * fallback, so one broken field never hides a topic; `problems` lists them.
   */
  frontmatter: TopicFrontmatter;
  problems: FieldProblem[];
}

export interface TopicSummary {
  slug: string;
  title: string;
  owner: string;
  co_owners: string[];
  /** Status to show: "stale" wins over the stored status. */
  status: TopicStatus;
  stale: boolean;
  tags: string[];
  created: string | null;
  updated: string | null;
  reviewed: string | null;
  summary: string;
  open_questions: number;
  path: string;
  /** Set when the file needs fixing; `lore lint` explains. */
  has_problems: boolean;
}

// ---------------------------------------------------------------- reading

export function loadTopics(ws: Workspace): Topic[] {
  return listTopicPaths(ws.root).flatMap((path) => {
    const stored = readDoc(ws.root, path);
    return stored ? [toTopic(stored)] : [];
  });
}

export function requireTopic(ws: Workspace, slug: string): Topic {
  const stored = readDoc(ws.root, topicPath(slug));
  if (!stored) {
    throw new LoreError('NOT_FOUND', `There is no topic "${slug}". "lore list" shows all topics.`);
  }
  return toTopic(stored);
}

function toTopic(stored: StoredDoc): Topic {
  const { data, error, hasFrontmatter } = stored.doc;
  const result = topicFrontmatterSchema.safeParse(data);
  if (result.success && error === null) {
    return { ...stored, frontmatter: result.data, problems: [] };
  }
  const problems: FieldProblem[] =
    error !== null
      ? [{ field: '', missing: false, message: error }]
      : !hasFrontmatter
        ? [{ field: '', missing: true, message: 'frontmatter is missing' }]
        : result.success
          ? []
          : describeZodError(result.error, data);
  return { ...stored, frontmatter: salvage(data, stored.stem), problems };
}

/** Frontmatter as far as it can be read, with neutral fallbacks for invalid fields. */
export function readFrontmatter(data: Record<string, unknown>, stem: string): TopicFrontmatter {
  const result = topicFrontmatterSchema.safeParse(data);
  return result.success ? result.data : salvage(data, stem);
}

function salvage(data: Record<string, unknown>, stem: string): TopicFrontmatter {
  const { shape } = topicFrontmatterSchema;
  const pick = <T>(key: keyof typeof shape, fallback: T): T => {
    const result = shape[key].safeParse(data[key]);
    return result.success ? (result.data as T) : fallback;
  };
  return {
    ...data,
    id: pick('id', ''),
    title: pick('title', stem),
    slug: pick('slug', stem),
    owner: pick('owner', ''),
    co_owners: pick<string[]>('co_owners', []),
    status: pick<TopicStatus>('status', 'draft'),
    tags: pick<string[]>('tags', []),
    created: pick('created', null),
    updated: pick('updated', ''),
    reviewed: pick('reviewed', null),
    summary: pick('summary', ''),
    related: pick<string[]>('related', []),
  };
}

/** Summary of one topic file, or null when it does not exist. */
export function loadSummary(ws: Workspace, path: string): TopicSummary | null {
  const stored = readDoc(ws.root, path);
  return stored && summarize(ws, toTopic(stored));
}

export function summarize(ws: Workspace, topic: Topic): TopicSummary {
  const { frontmatter } = topic;
  const counts = countQuestions(loadQuestions(ws, topic.stem));
  const today = localDate(ws.now());
  return {
    slug: topic.stem,
    title: frontmatter.title,
    owner: frontmatter.owner,
    co_owners: frontmatter.co_owners,
    status: shownStatus(frontmatter, ws.config, today),
    stale: isStale(frontmatter, ws.config, today),
    tags: frontmatter.tags,
    created: frontmatter.created ?? null,
    updated: frontmatter.updated || null,
    reviewed: frontmatter.reviewed ?? null,
    summary: frontmatter.summary,
    open_questions: unanswered(counts),
    path: topic.path,
    has_problems: topic.problems.length > 0,
  };
}

export interface ListTopicsResult {
  message: string;
  topics: TopicSummary[];
}

export type TopicFilters = z.output<typeof listTopicsInputSchema>;

export function passesFilters(
  ws: Workspace,
  topic: TopicFrontmatter,
  { owner, tag, status, stale }: TopicFilters,
): boolean {
  const today = localDate(ws.now());
  return (
    (owner === undefined || topic.owner === owner || topic.co_owners.includes(owner)) &&
    (tag === undefined || topic.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) &&
    (status === undefined || shownStatus(topic, ws.config, today) === status) &&
    (stale === undefined || isStale(topic, ws.config, today) === stale)
  );
}

export function listTopics(ws: Workspace, input: ListTopicsInput = {}): ListTopicsResult {
  const filters = parseInput(listTopicsInputSchema, input);
  const all = loadTopics(ws);
  const topics = all
    .filter(({ frontmatter }) => passesFilters(ws, frontmatter, filters))
    .map((topic) => summarize(ws, topic));
  const message =
    all.length === 0
      ? 'No one has researched anything yet. Be the first: lore new "<title>"'
      : topics.length === 0
        ? 'No topics match.'
        : plural(topics.length, 'topic');
  return { message, topics };
}

export interface ReadTopicResult {
  message: string;
  slug: string;
  path: string;
  /** Status to show: "stale" wins over the stored status. */
  status: TopicStatus;
  stale: boolean;
  frontmatter: TopicFrontmatter;
  body: string;
  open_questions: number;
  questions: QuestionCounts;
  /** Open questions from teammates, most pressing first. */
  pending_questions: QuestionSummary[];
  problems: string[];
}

export function readTopic(ws: Workspace, input: ReadTopicInput): ReadTopicResult {
  const { slug, include_questions } = parseInput(readTopicInputSchema, input);
  const topic = requireTopic(ws, slug);
  const { frontmatter, doc, path } = topic;
  const asked = loadQuestions(ws, slug);
  const questions = countQuestions(asked);
  const today = localDate(ws.now());
  const status = shownStatus(frontmatter, ws.config, today);
  return {
    message: `${frontmatter.title}: ${status}, owned by ${at(frontmatter.owner)}, ${plural(unanswered(questions), 'open question')}.`,
    slug,
    path,
    status,
    stale: isStale(frontmatter, ws.config, today),
    frontmatter,
    body: doc.body,
    open_questions: unanswered(questions),
    questions,
    pending_questions: (include_questions ? asked : [])
      .filter((question) => isPending(question.status))
      .map((question) => summarizeQuestion(ws, question))
      .sort(byUrgency),
    problems: topic.problems.map(({ field, message }) => `${field} ${message}`.trim()),
  };
}

// ---------------------------------------------------------------- writing

export interface CreateTopicResult {
  message: string;
  slug: string;
  path: string;
  id: string;
  owner: string;
  warnings: string[];
}

export function createTopic(ws: Workspace, input: CreateTopicInput): CreateTopicResult {
  const { title, summary, tags, related } = parseInput(createTopicInputSchema, input);
  const owner = currentMember(ws);
  const slug = slugify(title);
  if (slug === '') {
    throw new LoreError(
      'INVALID_INPUT',
      `"${title}" has no letters a–z or digits to build a file name from. Add some to the title.`,
    );
  }
  const path = topicPath(slug);
  const existing = readDoc(ws.root, path);
  if (existing) throw alreadyExists(toTopic(existing));

  const today = localDate(ws.now());
  const id = newTopicId(ws.now());
  const template = readDoc(ws.root, `${TEMPLATES_DIR}/topic.md`)?.doc.raw ?? TOPIC_TEMPLATE;
  const filled = parseMarkdown(
    fillTemplate(template, {
      id,
      title,
      slug,
      owner: owner.handle,
      tags: [...new Set(tags)],
      date: today,
      summary,
      related: [...new Set(related)],
    }),
  );
  const topic = toTopic({ path, stem: slug, doc: filled });
  const broken = topic.problems.filter(({ field }) => field !== 'summary');
  if (broken.length > 0) {
    const reasons = broken.map(({ field, message }) => `${field} ${message}`.trim()).join('; ');
    throw new LoreError('INVALID_INPUT', `${TEMPLATES_DIR}/topic.md has problems: ${reasons}.`);
  }

  const text = withBody(filled, logChange(filled.body, today, owner, 'created the topic'));
  if (!createDoc(ws.root, path, text)) throw alreadyExists(requireTopic(ws, slug));

  const warnings = indexAfterWrite(ws, path);
  if (summary === '') {
    warnings.push(
      `The topic has no summary yet. Add one to ${path}; search results and lists show it.`,
    );
  }
  return {
    message: `Created ${path}, owned by ${at(owner.handle)}.`,
    slug,
    path,
    id,
    owner: owner.handle,
    warnings,
  };
}

function alreadyExists(topic: Topic): LoreError {
  const { title, owner } = topic.frontmatter;
  return new LoreError(
    'INVALID_INPUT',
    `${topic.path} already exists: "${title}", owned by ${at(owner)}. Read it with "lore read ${topic.stem}".`,
  );
}

export interface AddFindingResult {
  message: string;
  slug: string;
  path: string;
  /** Anchor of the section that was updated. */
  anchor: string;
  confidence: Confidence;
  sources: SourceRef[];
  warnings: string[];
}

export function addFinding(ws: Workspace, input: AddFindingInput): AddFindingResult {
  const { slug, text, confidence, sources } = parseInput(addFindingInputSchema, input);
  const topic = requireTopic(ws, slug);
  const member = currentMember(ws);
  assertMayEdit(topic, member);

  const today = localDate(ws.now());
  const { body } = topic.doc;
  const refs = resolveSources(body, sources, today);
  const labels = refs.map(({ label }) => label);

  let edited = appendListItem(
    body,
    'Findings',
    findingLines({ date: today, confidence, text, labels }),
  );
  for (const { label, text: source } of refs.filter(({ added }) => added)) {
    edited = appendFootnote(edited, 'Sources', `[^${label}]: ${source}`);
  }
  const entry = `added a finding (${confidence}): ${excerpt(text)}`;
  writeTopic(ws, topic, logChange(edited, today, member, entry));

  const warnings = indexAfterWrite(ws, topic.path);
  if (lacksSource({ text, labels })) {
    warnings.push('The finding has no source, so it is tagged (unsourced) and lint will flag it.');
  }
  return {
    message: `Added a finding (${confidence}) to ${topic.path}.`,
    slug,
    path: topic.path,
    anchor: 'findings',
    confidence,
    sources: refs,
    warnings,
  };
}

export interface ReviewTopicResult {
  message: string;
  slug: string;
  path: string;
  reviewed: string;
  status: TopicStatus;
  warnings: string[];
}

/** The owner confirms that a topic is still accurate. Lifts a stored "stale" status. */
export function reviewTopic(ws: Workspace, input: ReviewTopicInput): ReviewTopicResult {
  const { slug } = parseInput(reviewTopicInputSchema, input);
  const topic = requireTopic(ws, slug);
  const member = currentMember(ws);
  assertMayEdit(topic, member);

  const today = localDate(ws.now());
  const status = topic.frontmatter.status === 'stale' ? 'active' : topic.frontmatter.status;
  const body = logChange(topic.doc.body, today, member, 'confirmed this is still accurate');
  writeTopic(ws, topic, body, {
    reviewed: today,
    ...(status === topic.frontmatter.status ? {} : { status }),
  });
  return {
    message: `Marked ${topic.path} as reviewed today.`,
    slug,
    path: topic.path,
    reviewed: today,
    status,
    warnings: indexAfterWrite(ws, topic.path),
  };
}

/** Whether a member owns or co-owns a topic. */
export function isOwnedBy({ frontmatter }: Topic, handle: string): boolean {
  return frontmatter.owner === handle || frontmatter.co_owners.includes(handle);
}

/**
 * Only the owner and co-owners may do this. Refuses when ownership itself
 * cannot be read.
 */
export function assertOwner(topic: Topic, member: Member, action: string, hint = ''): void {
  const { owner, co_owners } = topic.frontmatter;
  const problem = topic.problems.find(
    ({ field }) => field === '' || /^(co_)?owners?\b/.test(field),
  );
  if (problem) {
    throw new LoreError(
      'INVALID_INPUT',
      `${topic.path} cannot be edited until its frontmatter is fixed: ${`${problem.field} ${problem.message}`.trim()}.`,
    );
  }
  if (isOwnedBy(topic, member.handle)) return;
  throw new LoreError(
    'NOT_OWNER',
    `Only ${[owner, ...co_owners].map(at).join(' and ')} can ${action}, and you are ${at(member.handle)}.${hint}`,
  );
}

/** Everyone else asks or suggests (spec 1.5). */
export function assertMayEdit(topic: Topic, member: Member): void {
  const hint = ' To raise something, use ask_question ("lore ask") or suggest.';
  assertOwner(topic, member, `edit "${topic.stem}"`, hint);
}

/** Save a new body and set `updated`. Every topic write goes through here. */
export function writeTopic(
  ws: Workspace,
  topic: Topic,
  body: string,
  fields: Record<string, string> = {},
): void {
  const updated = localDate(ws.now());
  saveDoc(ws.root, topic.path, withScalars(withBody(topic.doc, body), { ...fields, updated }));
}

/** Newest first, so the line goes on top of the Changelog. */
export function logChange(body: string, date: string, member: Member, what: string): string {
  return prependListItem(body, 'Changelog', `${date} — ${at(member.handle)} ${what}`);
}

/** A finding's first line, short and free of markup that could break when cut. */
function excerpt(text: string): string {
  const line = (text.split('\n').find((part) => part.trim() !== '') ?? '')
    .replace(/\[\^[^\]]*\]/g, '')
    .replace(/[`*_<>[\]|#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length <= 80 ? line : `${line.slice(0, 79).trimEnd()}…`;
}
