import { LoreError } from '../schemas/errors.js';
import {
  type CheckInput,
  checkInputSchema,
  type SearchTopicsInput,
  searchTopicsInputSchema,
} from '../schemas/inputs.js';
import { anyOf, type SearchIndex, TEXT_FIELDS, type TextField } from '../store/search-index.js';
import type { Workspace } from '../store/workspace.js';
import { withFreshIndex } from './indexing.js';
import { parseInput } from './input.js';
import { searchTerms } from './terms.js';
import { at, plural } from './text.js';
import { loadSummary, passesFilters, readFrontmatter, type TopicSummary } from './topics.js';

// ---------------------------------------------------------------- search

export interface SearchResult extends TopicSummary {
  /** A short passage around the matched words. */
  snippet: string;
}

export interface SearchTopicsResult {
  message: string;
  query: string;
  results: SearchResult[];
}

/** Full-text search: topics containing any of the words, best match first. */
export function searchTopics(ws: Workspace, input: SearchTopicsInput): SearchTopicsResult {
  const { query, limit, filters } = parseInput(searchTopicsInputSchema, input);
  const match = anyOf(requireTerms(query));

  const results = withFreshIndex(ws, (index) => {
    const found: SearchResult[] = [];
    const filtered = Object.values(filters).some((value) => value !== undefined);
    for (const { id, path, key, frontmatter } of index.ranked(match)) {
      if (found.length === limit) break;
      if (filtered && !passesFilters(ws, readFrontmatter(JSON.parse(frontmatter), key), filters)) {
        continue;
      }
      const topic = loadSummary(ws, path);
      if (topic) found.push({ ...topic, snippet: flatten(index.snippet(id, match)) });
    }
    return found;
  });
  const message = results.length === 0 ? 'No topics match.' : plural(results.length, 'match', 'es');
  return { message, query, results };
}

// ---------------------------------------------------------------- check

export type Recommendation = 'read_existing' | 'ask_owner' | 'create_new';

export interface CheckMatch {
  slug: string;
  title: string;
  owner: string;
  /** Status to show: "stale" wins over the stored status. */
  status: TopicSummary['status'];
  stale: boolean;
  reviewed: string | null;
  summary: string;
  open_questions: number;
  /** How well the topic covers the query, from 0 to 1. */
  score: number;
  /** Whether the score reaches `check.strong_match_threshold`. */
  strong: boolean;
}

export interface CheckResult {
  message: string;
  query: string;
  recommendation: Recommendation;
  /** Slug of the topic the recommendation is about; null for `create_new`. */
  topic: string | null;
  matches: CheckMatch[];
}

/**
 * The dedupe gate: has someone already researched this?
 *
 * The recommendation depends only on the best match (spec 5.2):
 *
 *   no match with score >= check.strong_match_threshold  -> create_new
 *   strong match, active or stable, and not stale        -> read_existing
 *   any other strong match (stale, draft or archived)    -> ask_owner
 *
 * The spec names only stale topics for `ask_owner`. Drafts and archived topics
 * join them: the work exists, but its owner should say whether to rely on it.
 */
export function checkBeforeResearch(ws: Workspace, input: CheckInput): CheckResult {
  const { query, tags } = parseInput(checkInputSchema, input);
  const terms = requireTerms(query);
  const { max_results, strong_match_threshold } = ws.config.check;

  const matches = withFreshIndex(ws, (index) => scoreTopics(index, terms))
    .flatMap(({ path, score, bm25 }) => {
      const topic = loadSummary(ws, path);
      if (!topic) return [];
      const rated = round(score);
      const strong = rated >= strong_match_threshold;
      return [{ topic, score: rated, strong, bm25, overlap: tagOverlap(topic, tags) }];
    })
    // Equal scores: shared tags first, then topics that can be read as they are.
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.overlap - a.overlap ||
        Number(isReadable(b.topic)) - Number(isReadable(a.topic)) ||
        a.bm25 - b.bm25,
    )
    .slice(0, max_results);

  const best = matches[0]?.strong ? matches[0].topic : null;
  const recommendation: Recommendation =
    best === null ? 'create_new' : isReadable(best) ? 'read_existing' : 'ask_owner';
  return {
    message: explain(recommendation, best ?? matches[0]?.topic ?? null),
    query,
    recommendation,
    topic: best?.slug ?? null,
    matches: matches.map(({ topic, score, strong }) => ({
      slug: topic.slug,
      title: topic.title,
      owner: topic.owner,
      status: topic.status,
      stale: topic.stale,
      reviewed: topic.reviewed,
      summary: topic.summary,
      open_questions: topic.open_questions,
      score,
      strong,
    })),
  };
}

/** Where a word of the query is found decides how much it says about the topic. */
const FIELD_WEIGHT: Record<TextField, number> = { title: 1, tags: 1, summary: 0.9, body: 0.5 };

/**
 * A word that is found nowhere in a topic weighs more than one that is found.
 * "Postgres vacuum tuning" shares two of three words with "Postgres index
 * tuning", and the third is what makes it a different subject.
 */
const MISSING_WEIGHT = 1.5;

/** Matches below this are noise and are not listed. */
const MIN_SCORE = 0.3;

/** Candidates are taken from the top of the FTS ranking. */
const MAX_CANDIDATES = 100;

interface ScoredTopic {
  path: string;
  score: number;
  bm25: number;
}

/**
 * Score topics by how much of the query they cover. FTS5 finds and ranks the
 * candidates; each query word then counts by the best field it occurs in, so
 * overlap with the title and tags counts in full.
 *
 *   score = sum of the weights of the words found
 *           / (words found + MISSING_WEIGHT * words not found)
 *
 * Every word counts the same however common it is, so a score means the same
 * in a workspace with one topic as in one with thousands.
 */
function scoreTopics(index: SearchIndex, terms: string[]): ScoredTopic[] {
  const candidates = index.ranked(anyOf(terms)).slice(0, MAX_CANDIDATES);
  const where = terms.map((term) =>
    TEXT_FIELDS.map((field) => ({
      weight: FIELD_WEIGHT[field],
      ids: new Set(index.topicsWith(term, field)),
    })),
  );
  return candidates
    .map(({ id, path, bm25 }) => {
      const weights = where
        .map((fields) =>
          Math.max(0, ...fields.filter(({ ids }) => ids.has(id)).map(({ weight }) => weight)),
        )
        .filter((weight) => weight > 0);
      const found = weights.reduce((sum, weight) => sum + weight, 0);
      const missing = terms.length - weights.length;
      return { path, bm25, score: found / (weights.length + MISSING_WEIGHT * missing) };
    })
    .filter(({ score }) => score >= MIN_SCORE);
}

/** How many of the given tags the topic carries. */
function tagOverlap(topic: TopicSummary, tags: string[]): number {
  const own = new Set(topic.tags.map((tag) => tag.toLowerCase()));
  return tags.filter((tag) => own.has(tag.toLowerCase())).length;
}

/** Good enough to answer from without asking anyone. */
function isReadable({ status }: TopicSummary): boolean {
  return status === 'active' || status === 'stable';
}

function explain(recommendation: Recommendation, topic: TopicSummary | null): string {
  if (topic === null) return 'No one has researched this yet. Be the first.';
  const { title, owner, status, reviewed } = topic;
  const by = `"${title}" by ${at(owner)}`;
  if (recommendation === 'create_new') {
    return `No topic clearly covers this. The closest is ${by}. If its summary fits, read it; otherwise create a new topic.`;
  }
  const date = reviewed ? `reviewed ${reviewed}` : 'not reviewed yet';
  if (recommendation === 'read_existing') {
    return `${by} covers this (${date}). Read it instead of researching again.`;
  }
  const next = {
    stale: `is stale (${date}). Read it, then ask ${at(owner)} to refresh it.`,
    draft: `is still a draft. Read it, then ask ${at(owner)} before starting your own.`,
    archived: `is archived. Read it, then ask ${at(owner)} whether to bring it back.`,
  }[status as 'stale' | 'draft' | 'archived'];
  return `${by} covers this but ${next}`;
}

function requireTerms(query: string): string[] {
  const terms = searchTerms(query);
  if (terms.length > 0) return terms;
  throw new LoreError('INVALID_INPUT', `"${query}" has no words to search for.`);
}

const round = (score: number) => Math.round(score * 100) / 100;

/** Markdown as one line of plain reading text. */
function flatten(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) => line.replace(/^(…?)\s*(?:#{1,6}|[-*+]|\d+[.)])\s+/, '$1'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
