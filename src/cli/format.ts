import {
  type AddFindingResult,
  type AskResult,
  type AttentionResult,
  type CheckResult,
  type HistoryResult,
  type InitResult,
  type InstallResult,
  type LintResult,
  type ListQuestionsResult,
  type ListTopicsResult,
  type NotifyResult,
  plural,
  type QuestionSummary,
  type ReadTopicResult,
  type SearchTopicsResult,
  type StatusResult,
  type SyncResult,
  type TopicSummary,
} from '../core/index.js';
import type { QuestionStatus } from '../schemas/question.js';
import { TOPIC_STATUSES, type TopicStatus } from '../schemas/topic.js';

export interface Style {
  accent(text: string): string;
  dim(text: string): string;
  bold(text: string): string;
}

const paint = (code: string) => (text: string) => `\u001b[${code}m${text}\u001b[0m`;
const plain = (text: string) => text;

/** One accent color (a warm clay), plus dim and bold. */
export function makeStyle(color: boolean): Style {
  return color
    ? { accent: paint('38;5;173'), dim: paint('2'), bold: paint('1') }
    : { accent: plain, dim: plain, bold: plain };
}

/** Topics are other people's text: drop control characters that could drive the terminal. */
export function safe(text: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
}

/** `safe` applied to every string in a result. */
export function safeDeep<T>(value: T): T {
  if (typeof value === 'string') return safe(value) as T;
  if (Array.isArray(value)) return value.map(safeDeep) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, safeDeep(item)])) as T;
}

const SYMBOLS: Record<TopicStatus, string> = {
  active: '●',
  draft: '○',
  stale: '◐',
  stable: '◆',
  archived: '◌',
};

const owner = (handle: string) => (handle ? `@${handle}` : 'no owner');

const warn = (warnings: string[], style: Style) =>
  warnings.map((warning) => `${style.accent('!')} ${warning}`);

export function formatInit(result: InitResult, style: Style): string {
  const lines = [
    ...result.created.map((path) => `${style.accent('+')} ${path}`),
    ...result.updated.map((path) => `${style.accent('~')} ${path}`),
    ...result.kept.map((path) => style.dim(`  ${path} (kept)`)),
    ...warn(result.warnings, style),
    result.message,
  ];
  if (result.handle !== null) {
    lines.push(
      `You are ${style.bold(`@${result.handle}`)}. Add teammates under members in lore.config.yaml.`,
      'Next: lore install-agent-instructions, so that AI assistants use Lore',
    );
  }
  return lines.join('\n');
}

export function formatFinding(result: AddFindingResult, style: Style): string {
  return [
    result.message,
    ...result.sources.map(({ label, text, added }) =>
      style.dim(`  [^${label}] ${text}${added ? '' : ' (already listed)'}`),
    ),
    ...warn(result.warnings, style),
  ].join('\n');
}

type Row = Pick<TopicSummary, 'slug' | 'owner' | 'status' | 'reviewed' | 'open_questions'> & {
  notes?: string[];
};

/** One aligned line per topic: symbol, slug, owner, status, reviewed date, notes. */
function topicRows(topics: Row[], style: Style): string[] {
  const rows = topics.map((topic) => ({
    symbol: SYMBOLS[topic.status],
    slug: topic.slug,
    owner: owner(topic.owner),
    status: topic.status,
    reviewed: topic.reviewed ?? '',
    notes: [
      ...(topic.open_questions ? [`${topic.open_questions} open`] : []),
      ...(topic.notes ?? []),
    ].join(', '),
  }));
  const pad = (key: 'slug' | 'owner' | 'status' | 'reviewed') => {
    const width = Math.max(...rows.map((row) => row[key].length));
    return (text: string) => text.padEnd(width);
  };
  const [slug, by, status, date] = [pad('slug'), pad('owner'), pad('status'), pad('reviewed')];
  return rows.map((row) =>
    [
      style.accent(row.symbol),
      slug(row.slug),
      style.dim(by(row.owner)),
      style.dim(status(row.status)),
      style.dim(date(row.reviewed)),
      row.notes,
    ]
      .join('  ')
      .trimEnd(),
  );
}

export function formatList(result: ListTopicsResult, style: Style): string {
  if (result.topics.length === 0) return result.message;
  const rows = result.topics.map((topic) => ({
    ...topic,
    notes: topic.has_problems ? ['needs fixing: lore lint'] : [],
  }));
  return [...topicRows(rows, style), style.dim(result.message)].join('\n');
}

export function formatSearch(result: SearchTopicsResult, style: Style): string {
  if (result.results.length === 0) return result.message;
  const rows = topicRows(result.results, style);
  return [
    ...result.results.flatMap(({ title, snippet }, index) => [
      rows[index] ?? '',
      `   ${style.bold(title)}`,
      `   ${style.dim(snippet)}`,
    ]),
    style.dim(result.message),
  ].join('\n');
}

export function formatCheck(result: CheckResult, style: Style): string {
  const lines = [`${style.accent(result.recommendation)}  ${result.message}`];
  if (result.topic !== null) lines.push(`Next: lore read ${result.topic}`);
  if (result.matches.length > 0) {
    const rows = result.matches.map((match) => ({
      ...match,
      notes: [`score ${match.score.toFixed(2)}`],
    }));
    lines.push('', ...topicRows(rows, style));
  }
  return lines.join('\n');
}

export function formatRead(result: ReadTopicResult, style: Style): string {
  const { frontmatter } = result;
  const facts = [
    result.status,
    owner(frontmatter.owner),
    ...(frontmatter.co_owners.length
      ? [`co-owners ${frontmatter.co_owners.map(owner).join(', ')}`]
      : []),
    `reviewed ${frontmatter.reviewed ?? 'never'}`,
    plural(result.open_questions, 'open question'),
  ];
  return [
    style.bold(frontmatter.title),
    `${style.accent(SYMBOLS[result.status])} ${facts.join(' · ')}`,
    ...(frontmatter.summary ? [frontmatter.summary] : []),
    ...(frontmatter.tags.length ? [style.dim(`tags: ${frontmatter.tags.join(', ')}`)] : []),
    ...(frontmatter.related.length
      ? [style.dim(`related: ${frontmatter.related.join(', ')}`)]
      : []),
    ...warn(
      result.problems.map((problem) => `frontmatter: ${problem}`),
      style,
    ),
    '',
    result.body.trim(),
    ...(result.pending_questions.length
      ? [
          '',
          style.bold('Open questions from teammates'),
          ...questionLines(result.pending_questions, style),
        ]
      : []),
  ].join('\n');
}

const QUESTION_SYMBOLS: Record<QuestionStatus, string> = {
  open: '?',
  acknowledged: '…',
  answered: '✓',
  wontfix: '✗',
};

function ago(days: number | null): string {
  if (days === null) return 'some time ago';
  return days === 0 ? 'today' : `${plural(days, 'day')} ago`;
}

/** Two or three lines per question: who asked and when, the text, and where the answer is. */
function questionLines(questions: QuestionSummary[], style: Style, showTopic = false): string[] {
  return questions.flatMap((question) => {
    const facts = [
      `${question.asked_by ? `@${question.asked_by}` : 'someone'}, ${ago(question.age_days)}`,
      ...(question.priority === 'normal' ? [] : [`${question.priority} priority`]),
      ...(question.status === 'acknowledged' ? ['acknowledged'] : []),
      ...(showTopic ? [`on ${question.topic}`] : []),
      ...(question.has_problems ? ['needs fixing: lore lint'] : []),
    ];
    const text = question.text.split('\n').map((line) => `    ${line}`.trimEnd());
    return [
      `  ${style.accent(QUESTION_SYMBOLS[question.status])} ${question.id}  ${style.dim(facts.join(', '))}`,
      ...text,
      ...(question.answered_in ? [style.dim(`    Answered in "${question.answered_in}"`)] : []),
    ];
  });
}

export function formatQuestions(result: ListQuestionsResult, style: Style): string {
  if (result.questions.length === 0) return result.message;
  return [...questionLines(result.questions, style, true), style.dim(result.message)].join('\n');
}

export function formatAttention(result: AttentionResult, style: Style): string {
  const lines = [result.message];
  const topics = [...new Set(result.pending_questions.map(({ topic }) => topic))];
  for (const slug of topics) {
    const questions = result.pending_questions.filter(({ topic }) => topic === slug);
    lines.push('', `${style.bold(questions[0]?.topic_title ?? slug)} ${style.dim(`(${slug})`)}`);
    lines.push(...questionLines(questions, style));
  }
  if (result.pending_questions.length > 0) {
    lines.push('', style.dim('lore ack <Q-id>, then lore resolve <Q-id> --in "<section>"'));
  }
  if (result.stale_topics.length > 0) {
    lines.push('', style.bold('Stale topics'));
    lines.push(...topicRows(result.stale_topics, style).map((row) => `  ${row}`));
    lines.push('', style.dim('Still accurate? lore review <slug>'));
  }
  return lines.join('\n');
}

export function formatInstall(result: InstallResult, style: Style): string {
  const marks = { created: '+', updated: '~', kept: ' ' };
  const lines = result.files.map(({ path, action, note }) => {
    const text = `${marks[action]} ${path}${action === 'kept' ? ` (kept${note ? `: ${note}` : ''})` : ''}`;
    return action === 'kept' ? style.dim(text) : style.accent(text.slice(0, 1)) + text.slice(1);
  });
  return [...lines, ...warn(result.warnings, style), result.message].join('\n');
}

/** A one-line outcome, with any warnings below it. */
export function formatOutcome(
  result: Pick<AskResult, 'message' | 'warnings'>,
  style: Style,
): string {
  return [result.message, ...warn(result.warnings, style)].join('\n');
}

export function formatLint(result: LintResult, style: Style): string {
  const lines: string[] = [];
  let file = '';
  for (const issue of result.issues) {
    if (issue.file !== file) {
      if (file) lines.push('');
      file = issue.file;
      lines.push(style.bold(file));
    }
    const severity = issue.severity === 'error' ? style.accent('error  ') : style.dim('warning');
    lines.push(
      `  ${String(issue.line).padStart(4)}  ${severity}  ${issue.message} ${style.dim(`(${issue.rule})`)}`,
    );
  }
  if (lines.length) lines.push('');
  lines.push(`${result.ok ? '✓' : '✗'} ${result.message}`);
  return lines.join('\n');
}

export function formatSync(result: SyncResult, style: Style): string {
  const { commit, received, renumbered } = result;
  const lines: string[] = [];
  if (commit) {
    lines.push(`${style.accent('+')} ${commit.hash}  ${commit.subject}`);
    lines.push(...commit.files.map((file) => style.dim(`    ${file}`)));
  }
  const news = [
    ...(received.topics.length
      ? [`${plural(received.topics.length, 'topic')} (${received.topics.join(', ')})`]
      : []),
    ...(received.questions.length
      ? [`${plural(received.questions.length, 'question')} (${received.questions.join(', ')})`]
      : []),
  ];
  if (news.length) lines.push(`${style.accent('↓')} from teammates: ${news.join(', ')}`);
  for (const { from, to, topic } of renumbered) {
    lines.push(
      `${style.accent('!')} ${from} on ${topic} is now ${to}, because ${from} was already taken. Check topics that mention it.`,
    );
  }
  lines.push(...warn(result.warnings, style), result.message);
  return lines.join('\n');
}

export function formatHistory(result: HistoryResult, style: Style): string {
  const rows = result.entries.map(
    ({ hash, date, author, subject }) =>
      `${style.accent(hash)}  ${date.slice(0, 10)}  ${style.dim(author)}  ${subject}`,
  );
  return [...rows, style.dim(result.message)].join('\n');
}

/** "12 active, 3 stable", leaving out what there is none of. */
function countLine(counts: Record<TopicStatus, number>, style: Style): string {
  return TOPIC_STATUSES.filter((status) => counts[status] > 0)
    .map((status) => `${style.accent(SYMBOLS[status])} ${counts[status]} ${status}`)
    .join('  ');
}

export function formatNotify(result: NotifyResult, style: Style): string {
  const texts = result.status === 'dry_run' ? result.messages.map(({ text }) => `${text}\n`) : [];
  return [...texts, ...warn(result.warnings, style), result.message].join('\n');
}

export function formatStatus(result: StatusResult, style: Style): string {
  const lines = [style.bold(result.message)];
  if (result.topics === 0) return lines.join('\n');
  lines.push(countLine(result.by_status, style), '', style.bold('Who looks after what'));
  const width = Math.max(...result.owners.map(({ owner: handle }) => owner(handle).length));
  for (const entry of result.owners) {
    const waiting = entry.pending_questions
      ? `  ${plural(entry.pending_questions, 'pending question')}`
      : '';
    lines.push(
      `  ${owner(entry.owner).padEnd(width)}  ${countLine(entry.by_status, style)}${style.dim(waiting)}`,
    );
  }

  const { waiting_topics, stale_topics, unowned_topics } = result;
  if (waiting_topics.length) {
    lines.push('', style.bold('Waiting for an answer'));
    const slugs = Math.max(...waiting_topics.map(({ slug }) => slug.length));
    for (const topic of waiting_topics) {
      const late = topic.overdue ? ', overdue' : '';
      lines.push(
        `  ${topic.slug.padEnd(slugs)}  ${style.dim(`${owner(topic.owner)}, ${plural(topic.open_questions, 'question')}, oldest ${ago(topic.oldest_days)}${late}`)}`,
      );
    }
  }
  if (stale_topics.length) {
    lines.push('', style.bold('Stale: re-verify or archive'));
    lines.push(...topicRows(stale_topics, style).map((row) => `  ${row}`));
  }
  if (unowned_topics.length) {
    lines.push('', style.bold('Nobody looks after these: the owner is not a member'));
    lines.push(...topicRows(unowned_topics, style).map((row) => `  ${row}`));
  }
  return lines.join('\n');
}
