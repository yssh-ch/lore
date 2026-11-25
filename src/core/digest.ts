import { LoreError } from '../schemas/errors.js';
import { type DigestInput, digestInputSchema } from '../schemas/inputs.js';
import { saveDoc } from '../store/documents.js';
import type { Workspace } from '../store/workspace.js';
import { isoWeek, localDate, shiftDate } from './dates.js';
import { parseInput } from './input.js';
import { sectionContent } from './markdown.js';
import { listQuestions } from './question-loop.js';
import { byUrgency, type QuestionSummary } from './questions.js';
import { at, plural } from './text.js';
import { loadTopics, summarize, type Topic, type TopicSummary } from './topics.js';

export interface DigestResult {
  message: string;
  /** What it is called, after its week. */
  heading: string;
  /** First and last day covered. */
  since: string;
  until: string;
  new_topics: TopicSummary[];
  updated_topics: (TopicSummary & { changes: string[] })[];
  unanswered_questions: QuestionSummary[];
  markdown: string;
  /** Where it was saved, if it was. */
  path: string | null;
}

/** What changed lately and what still waits for an answer, as markdown to share. */
export function makeDigest(ws: Workspace, input: DigestInput = {}): DigestResult {
  const { since: span, write } = parseInput(digestInputSchema, input);
  const until = localDate(ws.now());
  const since = firstDay(span, until);

  const topics = loadTopics(ws).map((topic) => ({ topic, summary: summarize(ws, topic) }));
  const new_topics = topics
    .filter(({ summary }) => (summary.created ?? '') >= since)
    .map(({ summary }) => summary);
  const updated_topics = topics
    .filter(({ summary }) => (summary.updated ?? '') >= since && (summary.created ?? '') < since)
    .map(({ topic, summary }) => ({ ...summary, changes: changesSince(topic, since) }));
  const unanswered_questions = listQuestions(ws).questions.sort(byUrgency);

  const week = isoWeek(until);
  const heading = `Lore digest, ${week}`;
  const titles = new Map(topics.map(({ summary }) => [summary.slug, summary]));
  const markdown = render(ws, {
    heading,
    since,
    until,
    new_topics,
    updated_topics,
    unanswered_questions,
    titles,
  });
  const path = write ? `digests/${week}.md` : null;
  if (path !== null) saveDoc(ws.root, path, markdown);

  const counts = [
    plural(new_topics.length, 'new topic'),
    plural(updated_topics.length, 'updated topic'),
    plural(unanswered_questions.length, 'unanswered question'),
  ];
  return {
    message: `${path === null ? 'Digest' : `Wrote ${path}`}: ${counts.join(', ')}.`,
    heading,
    since,
    until,
    new_topics,
    updated_topics,
    unanswered_questions,
    markdown,
    path,
  };
}

/** "7d", "2w" or a date. */
function firstDay(span: string, today: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(span)) {
    if (span > today)
      throw new LoreError('INVALID_INPUT', `Invalid input: since ${span} is in the future.`);
    return span;
  }
  const [, count = '', unit] = /^(\d+)([dw])$/.exec(span) ?? [];
  return shiftDate(today, -Number(count) * (unit === 'w' ? 7 : 1));
}

/** Changelog lines from that day on. They start with their date. */
function changesSince({ doc }: Topic, since: string): string[] {
  return sectionContent(doc.body, 'Changelog')
    .split('\n')
    .flatMap((line) => /^\s*[-*+]\s+(\d{4}-\d{2}-\d{2}\b.*)$/.exec(line)?.[1] ?? [])
    .filter((line) => line.slice(0, 10) >= since);
}

function render(
  ws: Workspace,
  digest: Pick<
    DigestResult,
    'since' | 'until' | 'new_topics' | 'updated_topics' | 'unanswered_questions'
  > & {
    heading: string;
    titles: Map<string, TopicSummary>;
  },
): string {
  const link = ({ title, slug }: Pick<TopicSummary, 'title' | 'slug'>) =>
    `[${title.replace(/[[\]]/g, '\\$&')}](../topics/${slug}.md)`;
  const section = (title: string, lines: string[], empty: string) => [
    `## ${title}`,
    '',
    ...(lines.length ? lines : [empty]),
    '',
  ];
  const question = (entry: QuestionSummary) => {
    const topic = digest.titles.get(entry.topic);
    const about = topic ? `${link(topic)} (${at(topic.owner)})` : entry.topic;
    const days = entry.age_days ?? 0;
    const late =
      days > ws.config.question_sla_days
        ? `, past the ${ws.config.question_sla_days}-day target`
        : '';
    const urgent = entry.priority === 'high' ? ', high priority' : '';
    const age = days === 0 ? 'asked today' : `waiting ${plural(days, 'day')}`;
    return `- ${entry.id} on ${about} from ${at(entry.asked_by)}, ${age}${late}${urgent}: ${firstLine(entry.text)}`;
  };
  return `${[
    `# ${digest.heading}`,
    '',
    `${ws.config.workspace}, ${digest.since} to ${digest.until}`,
    '',
    ...section(
      'New topics',
      digest.new_topics.map((topic) => `- ${link(topic)} by ${at(topic.owner)}: ${topic.summary}`),
      'None.',
    ),
    ...section(
      'Updated topics',
      digest.updated_topics.flatMap((topic) => [
        `- ${link(topic)} by ${at(topic.owner)}`,
        ...topic.changes.map((change) => `  - ${change}`),
      ]),
      'None.',
    ),
    ...section(
      'Unanswered questions',
      digest.unanswered_questions.map(question),
      'None. Well done.',
    ),
  ]
    .join('\n')
    .trimEnd()}\n`;
}

const firstLine = (text: string) => (text.split('\n')[0] ?? '').trim();
