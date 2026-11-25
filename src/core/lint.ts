import { join } from 'node:path';
import type { FieldProblem } from '../schemas/common.js';
import { readDoc, type StoredDoc } from '../store/documents.js';
import { readText, walkMarkdown } from '../store/files.js';
import {
  CONFIG_FILE,
  QUESTIONS_DIR,
  TEMPLATES_DIR,
  TOPICS_DIR,
  type Workspace,
} from '../store/workspace.js';
import { daysBetween, localDate } from './dates.js';
import { readFindings } from './findings.js';
import { footnotes } from './markdown.js';
import { loadQuestions, type Question } from './questions.js';
import { findSecrets } from './secrets.js';
import { isStale, lastReviewed } from './staleness.js';
import { at, plural } from './text.js';
import { loadTopics, type Topic } from './topics.js';

export type LintSeverity = 'error' | 'warning';

export type LintRule =
  | 'missing-frontmatter'
  | 'invalid-frontmatter'
  | 'unknown-member'
  | 'filename-mismatch'
  | 'missing-confidence'
  | 'unsourced-finding'
  | 'undefined-source'
  | 'dead-related-link'
  | 'stale-topic'
  | 'orphaned-question'
  | 'duplicate-id'
  | 'secret';

export interface LintIssue {
  file: string;
  line: number;
  rule: LintRule;
  severity: LintSeverity;
  message: string;
}

export interface LintResult {
  message: string;
  /** False when there is at least one error. Warnings do not fail lint. */
  ok: boolean;
  errors: number;
  warnings: number;
  checked: { topics: number; questions: number };
  issues: LintIssue[];
}

export function lintWorkspace(ws: Workspace): LintResult {
  const topics = loadTopics(ws);
  const questions = loadQuestions(ws);
  const slugs = new Set(topics.map(({ stem }) => stem));

  const issues = [
    ...topics.flatMap((topic) => lintTopic(ws, topic, slugs)),
    ...questions.flatMap((question) => lintQuestion(ws, question, slugs)),
    ...lintDuplicateIds(topics),
    ...lintDuplicateIds(questions, ' "lore sync" renumbers it.'),
    ...lintSecrets(ws),
  ].sort((a, b) => compare(a.file, b.file) || a.line - b.line || compare(a.rule, b.rule));

  const errors = issues.filter(({ severity }) => severity === 'error').length;
  const warnings = issues.length - errors;
  const checked = `${plural(topics.length, 'topic')} and ${plural(questions.length, 'question')}`;
  const message =
    issues.length === 0
      ? `No problems in ${checked}.`
      : `${plural(errors, 'error')} and ${plural(warnings, 'warning')} in ${checked}.`;
  return {
    message,
    ok: errors === 0,
    errors,
    warnings,
    checked: { topics: topics.length, questions: questions.length },
    issues,
  };
}

type Report = (line: number, rule: LintRule, severity: LintSeverity, message: string) => void;

function collect(file: string, run: (report: Report) => void): LintIssue[] {
  const issues: LintIssue[] = [];
  run((line, rule, severity, message) => issues.push({ file, line, rule, severity, message }));
  return issues;
}

/** Problems of one topic. `slugs` are the topics that exist. */
export function lintTopic(ws: Workspace, topic: Topic, slugs: Set<string>): LintIssue[] {
  return collect(topic.path, (report) => {
    const { frontmatter, stem, doc } = topic;
    lintFrontmatter(topic, topic.problems, report);

    if (typeof doc.data.slug === 'string' && doc.data.slug !== stem) {
      report(
        fieldLine(topic, 'slug'),
        'filename-mismatch',
        'error',
        `slug is "${doc.data.slug}" but the file is named "${stem}.md".`,
      );
    }
    lintMember(ws, topic, 'owner', frontmatter.owner, report);
    for (const handle of frontmatter.co_owners) {
      lintMember(ws, topic, 'co_owners', handle, report);
    }
    for (const slug of frontmatter.related) {
      if (!slugs.has(slug)) {
        report(
          fieldLine(topic, 'related'),
          'dead-related-link',
          'error',
          `related topic "${slug}" does not exist.`,
        );
      }
    }
    lintStaleness(ws, topic, report);
    lintFindings(ws, topic, report);
  });
}

function lintFrontmatter(stored: StoredDoc, problems: FieldProblem[], report: Report): void {
  for (const { field, missing, message } of problems) {
    report(
      fieldLine(stored, field.split('.')[0] ?? ''),
      missing ? 'missing-frontmatter' : 'invalid-frontmatter',
      'error',
      field ? `${field} ${message}.` : `${message}.`,
    );
  }
}

function lintMember(
  ws: Workspace,
  stored: StoredDoc,
  field: string,
  handle: string,
  report: Report,
): void {
  if (handle === '' || ws.config.members.some((member) => member.handle === handle)) return;
  report(
    fieldLine(stored, field),
    'unknown-member',
    'error',
    `${field} ${at(handle)} is not a member in ${CONFIG_FILE}.`,
  );
}

function lintStaleness(ws: Workspace, topic: Topic, report: Report): void {
  const today = localDate(ws.now());
  if (!isStale(topic.frontmatter, ws.config, today)) return;
  const reviewed = lastReviewed(topic.frontmatter);
  const age = reviewed
    ? `last reviewed ${reviewed}, ${plural(daysBetween(reviewed, today), 'day')} ago`
    : 'never reviewed';
  report(
    fieldLine(topic, 'reviewed'),
    'stale-topic',
    'warning',
    `topic is stale: ${age}. ${at(topic.frontmatter.owner)} should re-verify or archive it.`,
  );
}

function lintFindings(ws: Workspace, topic: Topic, report: Report): void {
  const { body, bodyLine } = topic.doc;
  const { require_sources, require_confidence } = ws.config.lint;
  const sourceSeverity: LintSeverity = require_sources ? 'error' : 'warning';
  const defined = new Set(footnotes(body).map(({ label }) => label));
  const { findings, uncitedProse } = readFindings(body);

  for (const finding of findings) {
    const line = bodyLine + finding.line - 1;
    if (finding.confidence === null) {
      report(
        line,
        'missing-confidence',
        require_confidence ? 'error' : 'warning',
        'finding has no confidence tag: add (high), (medium), (low) or (unverified).',
      );
    }
    if (finding.markedUnsourced) {
      // Admitting it is allowed, but stays visible.
      report(line, 'unsourced-finding', 'warning', 'finding is tagged (unsourced).');
    } else if (finding.refs.length === 0) {
      report(
        line,
        'unsourced-finding',
        sourceSeverity,
        'finding has no source: add a footnote like [^s1], or tag it (unsourced).',
      );
    }
    for (const label of new Set(finding.refs)) {
      if (defined.has(label)) continue;
      report(
        line,
        'undefined-source',
        sourceSeverity,
        `finding cites [^${label}], which is not listed under Sources.`,
      );
    }
  }
  for (const line of uncitedProse) {
    report(
      bodyLine + line - 1,
      'unsourced-finding',
      'warning',
      'text under Findings is not a finding and cites nothing: make it a bullet with a confidence tag and a source.',
    );
  }
}

function lintQuestion(ws: Workspace, question: Question, slugs: Set<string>): LintIssue[] {
  return collect(question.path, (report) => {
    const { folder, stem, doc } = question;
    lintFrontmatter(question, question.problems, report);

    if (folder === '' || folder.includes('/')) {
      report(
        1,
        'orphaned-question',
        'error',
        `question must be in ${QUESTIONS_DIR}/<topic-slug>/ to belong to a topic.`,
      );
    } else if (!slugs.has(folder)) {
      report(1, 'orphaned-question', 'error', `there is no topic "${folder}" for this question.`);
    } else if (typeof doc.data.topic === 'string' && doc.data.topic !== folder) {
      report(
        fieldLine(question, 'topic'),
        'filename-mismatch',
        'error',
        `topic is "${doc.data.topic}" but the file is in ${QUESTIONS_DIR}/${folder}/.`,
      );
    }
    if (typeof doc.data.id === 'string' && doc.data.id !== stem) {
      report(
        fieldLine(question, 'id'),
        'filename-mismatch',
        'error',
        `id is "${doc.data.id}" but the file is named "${stem}.md".`,
      );
    }
    lintMember(ws, question, 'asked_by', question.frontmatter?.asked_by ?? '', report);
  });
}

/** Ids must be unique: a copied file, or two clones that numbered questions alike. */
function lintDuplicateIds(documents: StoredDoc[], fix = ''): LintIssue[] {
  const owners = new Map<string, StoredDoc>();
  return documents.flatMap((stored) =>
    collect(stored.path, (report) => {
      const { id } = stored.doc.data;
      if (typeof id !== 'string') return;
      const first = owners.get(id);
      if (!first) owners.set(id, stored);
      else {
        const line = fieldLine(stored, 'id');
        report(line, 'duplicate-id', 'error', `id ${id} is also used by ${first.path}.${fix}`);
      }
    }),
  );
}

/** Scan everything Lore may commit, including folders later milestones write to. */
function lintSecrets(ws: Workspace): LintIssue[] {
  const directories = [TOPICS_DIR, QUESTIONS_DIR, 'suggestions', 'digests', TEMPLATES_DIR];
  const files = directories.flatMap((directory) => walkMarkdown(ws.root, directory));
  const texts = [
    { file: CONFIG_FILE, text: readText(join(ws.root, CONFIG_FILE)) },
    ...files.map((file) => ({ file, text: readDoc(ws.root, file)?.doc.raw ?? '' })),
  ];
  return texts.flatMap(({ file, text }) =>
    findSecrets(text).map(({ line, name }) => ({
      file,
      line,
      rule: 'secret' as const,
      severity: 'error' as const,
      message: `looks like it contains a secret (${name}). Remove it, and revoke it if it was shared.`,
    })),
  );
}

/** Line of a frontmatter field, or the first line when the field is absent. */
function fieldLine(stored: StoredDoc, field: string): number {
  const { raw, bodyOffset } = stored.doc;
  if (field === '') return 1;
  const lines = raw.slice(0, bodyOffset).split('\n');
  const index = lines.findIndex((line) => line.startsWith(`${field}:`));
  return index === -1 ? 1 : index + 1;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
