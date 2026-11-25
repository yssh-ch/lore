import { TOPIC_STATUSES, type TopicStatus } from '../schemas/topic.js';
import type { Workspace } from '../store/workspace.js';
import { isPending, loadQuestions, type QuestionSummary, summarizeQuestion } from './questions.js';
import { plural } from './text.js';
import { loadTopics, summarize, type TopicSummary } from './topics.js';

type StatusCounts = Record<TopicStatus, number>;

export interface OwnerStatus {
  owner: string;
  topics: number;
  by_status: StatusCounts;
  /** Questions on this person's topics that wait for an answer. */
  pending_questions: number;
}

export interface WaitingTopic {
  slug: string;
  title: string;
  owner: string;
  open_questions: number;
  /** Age of the question that has waited longest. */
  oldest_days: number;
  /** Whether that is longer than `question_sla_days`. */
  overdue: boolean;
}

export interface StatusResult {
  message: string;
  workspace: string;
  topics: number;
  pending_questions: number;
  by_status: StatusCounts;
  /** In alphabetical order: this shows who looks after what, it does not rank people. */
  owners: OwnerStatus[];
  /** Past their review date, or marked stale; longest unreviewed first. */
  stale_topics: TopicSummary[];
  /** Topics with questions that wait for an answer, most questions first. */
  waiting_topics: WaitingTopic[];
  /** Topics whose owner is not a member, so nobody looks after them. */
  unowned_topics: TopicSummary[];
}

/** The team's coverage at a glance, and what needs attention (spec 4, Flow D). */
export function getStatus(ws: Workspace): StatusResult {
  const topics = loadTopics(ws).map((topic) => ({
    summary: summarize(ws, topic),
    pending: loadQuestions(ws, topic.stem)
      .filter(({ status }) => isPending(status))
      .map((question) => summarizeQuestion(ws, question)),
  }));
  const summaries = topics.map(({ summary }) => summary);
  const members = new Set(ws.config.members.map(({ handle }) => handle));
  const pending_questions = topics.reduce((sum, { pending }) => sum + pending.length, 0);

  const owners = [...new Set(summaries.map(({ owner }) => owner))].sort().map((owner) => {
    const own = topics.filter(({ summary }) => summary.owner === owner);
    return {
      owner,
      topics: own.length,
      by_status: countStatuses(own.map(({ summary }) => summary)),
      pending_questions: own.reduce((sum, { pending }) => sum + pending.length, 0),
    };
  });

  return {
    message: `${ws.config.workspace}: ${plural(summaries.length, 'topic')}, ${plural(pending_questions, 'pending question')}.`,
    workspace: ws.config.workspace,
    topics: summaries.length,
    pending_questions,
    by_status: countStatuses(summaries),
    owners,
    stale_topics: summaries.filter(({ stale }) => stale).sort(byReview),
    waiting_topics: topics
      .filter(({ pending }) => pending.length > 0)
      .map(({ summary, pending }) => waiting(ws, summary, pending))
      .sort((a, b) => b.open_questions - a.open_questions || b.oldest_days - a.oldest_days),
    unowned_topics: summaries.filter(({ owner }) => !members.has(owner)),
  };
}

function waiting(ws: Workspace, topic: TopicSummary, pending: QuestionSummary[]): WaitingTopic {
  const oldest_days = Math.max(...pending.map(({ age_days }) => age_days ?? 0));
  return {
    slug: topic.slug,
    title: topic.title,
    owner: topic.owner,
    open_questions: pending.length,
    oldest_days,
    overdue: oldest_days > ws.config.question_sla_days,
  };
}

function countStatuses(topics: TopicSummary[]): StatusCounts {
  const count = (status: TopicStatus) => topics.filter((topic) => topic.status === status).length;
  return Object.fromEntries(
    TOPIC_STATUSES.map((status) => [status, count(status)]),
  ) as StatusCounts;
}

const byReview = (a: TopicSummary, b: TopicSummary) =>
  (a.reviewed ?? '') < (b.reviewed ?? '') ? -1 : 1;
