import {
  describeZodError,
  type FieldProblem,
  handleSchema,
  timestampSchema,
} from '../schemas/common.js';
import {
  QUESTION_PRIORITIES,
  type QuestionFrontmatter,
  type QuestionPriority,
  type QuestionStatus,
  questionFrontmatterSchema,
  questionPrioritySchema,
  questionStatusSchema,
} from '../schemas/question.js';
import { listQuestionPaths, readDoc, type StoredDoc } from '../store/documents.js';
import type { Workspace } from '../store/workspace.js';
import { daysSince } from './dates.js';

export interface Question extends StoredDoc {
  /** Name of the folder under questions/ the file is in. */
  folder: string;
  /** Null when the frontmatter is not valid. */
  frontmatter: QuestionFrontmatter | null;
  /** Falls back to "open" so a malformed question is never silently dropped. */
  status: QuestionStatus;
  problems: FieldProblem[];
}

export function loadQuestions(ws: Workspace, topicSlug?: string): Question[] {
  return listQuestionPaths(ws.root, topicSlug).flatMap((path) => {
    const stored = readDoc(ws.root, path);
    return stored ? [toQuestion(stored)] : [];
  });
}

export function toQuestion(stored: StoredDoc): Question {
  const { data, error, hasFrontmatter } = stored.doc;
  const result = questionFrontmatterSchema.safeParse(data);
  const status = questionStatusSchema.safeParse(data.status);
  return {
    ...stored,
    folder: stored.path.split('/').slice(1, -1).join('/'),
    frontmatter: result.success ? result.data : null,
    status: status.success ? status.data : 'open',
    problems:
      error !== null
        ? [{ field: '', missing: false, message: error }]
        : !hasFrontmatter
          ? [{ field: '', missing: true, message: 'frontmatter is missing' }]
          : result.success
            ? []
            : describeZodError(result.error, data),
  };
}

export type QuestionCounts = Record<QuestionStatus, number>;

export function countQuestions(questions: Question[]): QuestionCounts {
  const counts: QuestionCounts = { open: 0, acknowledged: 0, answered: 0, wontfix: 0 };
  for (const { status } of questions) counts[status]++;
  return counts;
}

/** Questions still waiting for an answer: open, or acknowledged but not resolved. */
export const unanswered = (counts: QuestionCounts) => counts.open + counts.acknowledged;

/** Whether a question is still waiting for an answer. */
export const isPending = (status: QuestionStatus) => status === 'open' || status === 'acknowledged';

export interface QuestionSummary {
  id: string;
  /** Slug of the topic the question is about. */
  topic: string;
  asked_by: string;
  asked_at: string | null;
  /** Whole days since it was asked. */
  age_days: number | null;
  status: QuestionStatus;
  priority: QuestionPriority;
  answered_in: string | null;
  answered_at: string | null;
  text: string;
  path: string;
  /** Set when the file needs fixing; `lore lint` explains. */
  has_problems: boolean;
}

/** A question as far as it can be read; broken fields hold a neutral fallback. */
export function summarizeQuestion(ws: Workspace, question: Question): QuestionSummary {
  const { frontmatter, doc, stem, folder, status, path, problems } = question;
  const { data } = doc;
  const asked_at = frontmatter?.asked_at ?? timestampSchema.safeParse(data.asked_at).data ?? null;
  return {
    id: frontmatter?.id ?? stem,
    topic: folder,
    asked_by: frontmatter?.asked_by ?? handleSchema.safeParse(data.asked_by).data ?? '',
    asked_at,
    age_days: asked_at === null ? null : daysSince(asked_at, ws.now()),
    status,
    priority:
      frontmatter?.priority ?? questionPrioritySchema.safeParse(data.priority).data ?? 'normal',
    answered_in: frontmatter?.answered_in ?? null,
    answered_at: frontmatter?.answered_at ?? null,
    text: doc.body.trim(),
    path,
    has_problems: problems.length > 0,
  };
}

/** Most pressing first: high priority, then whoever has waited longest. */
export function byUrgency(a: QuestionSummary, b: QuestionSummary): number {
  const rank = ({ priority }: QuestionSummary) => QUESTION_PRIORITIES.indexOf(priority);
  const time = ({ asked_at }: QuestionSummary) => (asked_at === null ? 0 : Date.parse(asked_at));
  return rank(b) - rank(a) || time(a) - time(b) || (a.id < b.id ? -1 : 1);
}
