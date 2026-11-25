import { type BrowseInput, browseInputSchema, type ReadTopicInput } from '../schemas/inputs.js';
import type { TopicStatus } from '../schemas/topic.js';
import { topicPath } from '../store/documents.js';
import type { Workspace } from '../store/workspace.js';
import { parseInput } from './input.js';
import { listQuestions } from './question-loop.js';
import type { QuestionSummary } from './questions.js';
import { searchTopics } from './search.js';
import { plural } from './text.js';
import {
  loadSummary,
  loadTopics,
  passesFilters,
  type ReadTopicResult,
  readTopic,
  summarize,
  type TopicSummary,
} from './topics.js';

/** What the viewer's pages hold beyond what other operations return. It only reads. */

// ---------------------------------------------------------------- topics

const PER_PAGE = 50;

export interface BrowseResult {
  message: string;
  /** The topics of one page; with a query, the best matches first. */
  topics: (TopicSummary & { snippet?: string })[];
  page: number;
  pages: number;
  /** What topics can be filtered by. */
  owners: string[];
  tags: string[];
}

/** The topics that match a search and filters, one page at a time. */
export function browseTopics(ws: Workspace, input: BrowseInput = {}): BrowseResult {
  const { query, page, ...filters } = parseInput(browseInputSchema, input);
  const all = loadTopics(ws);
  const owners = all.flatMap(({ frontmatter }) => [frontmatter.owner, ...frontmatter.co_owners]);
  const tags = all.flatMap(({ frontmatter }) => frontmatter.tags.map((tag) => tag.toLowerCase()));

  const found =
    query === undefined
      ? all.filter(({ frontmatter }) => passesFilters(ws, frontmatter, filters))
      : searchTopics(ws, { query, filters, limit: 100 }).results;
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const shown = Math.min(page, pages);
  const message =
    found.length > 0
      ? plural(found.length, 'topic')
      : all.length === 0
        ? 'No one has researched anything yet. Be the first.'
        : query === undefined || Object.values(filters).some((value) => value !== undefined)
          ? 'No topics match.'
          : 'No one has researched this yet. Be the first.';
  return {
    message,
    topics: found
      .slice((shown - 1) * PER_PAGE, shown * PER_PAGE)
      .map((topic) => ('snippet' in topic ? topic : summarize(ws, topic))),
    page: shown,
    pages,
    owners: distinct(owners),
    tags: distinct(tags),
  };
}

const distinct = (values: string[]) => [...new Set(values)].filter(Boolean).sort();

// ---------------------------------------------------------------- one topic

export interface RelatedTopic {
  slug: string;
  /** Null when there is no such topic. */
  title: string | null;
  status: TopicStatus | null;
}

export interface ViewTopicResult extends ReadTopicResult {
  related: RelatedTopic[];
  pending_questions: WaitingQuestion[];
}

/** A topic with its related topics looked up. */
export function viewTopic(ws: Workspace, input: ReadTopicInput): ViewTopicResult {
  const topic = readTopic(ws, input);
  return {
    ...topic,
    pending_questions: topic.pending_questions.map((question) => waiting(ws, question)),
    related: topic.frontmatter.related.map((slug) => {
      const summary = loadSummary(ws, topicPath(slug));
      return { slug, title: summary?.title ?? null, status: summary?.status ?? null };
    }),
  };
}

// ---------------------------------------------------------------- questions

export interface WaitingQuestion extends QuestionSummary {
  /** Whether it has waited longer than `question_sla_days`. */
  overdue: boolean;
}

const waiting = (ws: Workspace, question: QuestionSummary): WaitingQuestion => ({
  ...question,
  overdue: (question.age_days ?? 0) > ws.config.question_sla_days,
});

export interface QuestionsByOwnerResult {
  message: string;
  /** In alphabetical order; questions on topics without an owner come last. */
  owners: {
    owner: string;
    /** Without a title, there is no such topic. */
    topics: { slug: string; title: string | null; questions: WaitingQuestion[] }[];
  }[];
}

/** Questions that wait for an answer, by the owner they wait for and then by topic. */
export function questionsByOwner(ws: Workspace): QuestionsByOwnerResult {
  const { message, questions } = listQuestions(ws);
  const topics = [...groupBy(questions, ({ topic }) => topic)].map(([slug, asked]) => {
    const summary = loadSummary(ws, topicPath(slug));
    return {
      owner: summary?.owner ?? '',
      slug,
      title: summary?.title ?? null,
      questions: asked.map((question) => waiting(ws, question)),
    };
  });
  const owners = [...groupBy(topics, ({ owner }) => owner)]
    .sort(([a], [b]) => Number(a === '') - Number(b === '') || (a < b ? -1 : 1))
    .map(([owner, owned]) => ({
      owner,
      topics: owned.map(({ owner: _, ...topic }) => topic),
    }));
  return { message, owners };
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}
