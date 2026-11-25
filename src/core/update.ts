import { LoreError } from '../schemas/errors.js';
import { type UpdateTopicInput, updateTopicInputSchema } from '../schemas/inputs.js';
import { TOPIC_SECTIONS } from '../schemas/topic.js';
import { listTopicPaths } from '../store/documents.js';
import type { Workspace } from '../store/workspace.js';
import { localDate } from './dates.js';
import { currentMember } from './identity.js';
import { slugify } from './ids.js';
import { indexAfterWrite } from './indexing.js';
import { parseInput } from './input.js';
import { type LintIssue, lintTopic } from './lint.js';
import { parseBody, replaceSection, sectionContent, sectionNames } from './markdown.js';
import { plural } from './text.js';
import { assertMayEdit, logChange, requireTopic, type Topic, writeTopic } from './topics.js';

export interface UpdateTopicResult {
  message: string;
  slug: string;
  path: string;
  /** Name of the section as the topic writes it. */
  section: string;
  /** Anchor of the section. */
  anchor: string;
  /** False when the section already held this content. */
  changed: boolean;
  added_lines: number;
  removed_lines: number;
  /** Includes lint problems that the new content introduced. */
  warnings: string[];
}

/** Replace what one section of a topic holds. Owner and co-owners only. */
export function updateTopic(ws: Workspace, input: UpdateTopicInput): UpdateTopicResult {
  const { slug, section: requested, content } = parseInput(updateTopicInputSchema, input);
  const topic = requireTopic(ws, slug);
  const member = currentMember(ws);
  assertMayEdit(topic, member);

  const { body } = topic.doc;
  const section = resolveSection(body, requested);
  const before = sectionContent(body, section);
  const after = content
    .replace(/\r\n/g, '\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd();
  const result = {
    slug,
    path: topic.path,
    section,
    anchor: slugify(section),
    ...countChanges(before, after),
  };
  if (before === after) {
    const message = `${section} of ${topic.path} already says this. Nothing changed.`;
    return { message, ...result, changed: false, warnings: [] };
  }

  const updated = replaceSection(body, section, after);
  assertIntact(body, updated, section, after);
  const known = lintNow(ws, topic);
  const today = localDate(ws.now());
  writeTopic(ws, topic, logChange(updated, today, member, `updated ${section}`));

  const introduced = lintNow(ws, requireTopic(ws, slug)).filter(
    ({ message }) => !known.some((issue) => issue.message === message),
  );
  return {
    message: `Updated ${section} of ${topic.path}: ${plural(result.added_lines, 'line')} added, ${result.removed_lines} removed.`,
    ...result,
    changed: true,
    warnings: [
      ...introduced.map(({ file, line, message }) => `${file}:${line} ${message}`),
      ...indexAfterWrite(ws, topic.path),
    ],
  };
}

/** The section as the topic names it, or one the template knows and the topic lacks. */
function resolveSection(body: string, requested: string): string {
  const wanted = slugify(requested);
  const present = sectionNames(body);
  const all = [...present, ...TOPIC_SECTIONS];
  const section = all.find((name) => wanted !== '' && slugify(name) === wanted);
  if (section !== undefined && slugify(section) === 'changelog') {
    throw new LoreError(
      'INVALID_INPUT',
      'The Changelog is written by Lore and cannot be replaced.',
    );
  }
  if (section === undefined) {
    const choices = [...new Set(all)].filter((name) => slugify(name) !== 'changelog');
    throw new LoreError(
      'INVALID_INPUT',
      `There is no section "${requested}". Sections: ${choices.join(', ')}.`,
    );
  }
  return section;
}

/** Content belongs to one section: it must not start another one or swallow the next. */
function assertIntact(before: string, after: string, section: string, content: string): void {
  if (parseBody(content).some((node) => node.type === 'heading' && node.depth <= 2)) {
    throw new LoreError(
      'INVALID_INPUT',
      'content must not contain "#" or "##" headings, which start a new section. Use "###" or deeper.',
    );
  }
  const expected = sectionNames(before);
  const actual = sectionNames(after).filter((name) => expected.includes(name) || name !== section);
  if (expected.join('\n') !== actual.join('\n')) {
    throw new LoreError(
      'INVALID_INPUT',
      'content would hide the rest of the topic. Close every code block and HTML comment in it.',
    );
  }
}

function lintNow(ws: Workspace, topic: Topic): LintIssue[] {
  const slugs = listTopicPaths(ws.root).map((path) => path.slice('topics/'.length, -'.md'.length));
  return lintTopic(ws, topic, new Set(slugs));
}

/** Lines added and removed, from the longest common subsequence. */
function countChanges(
  before: string,
  after: string,
): { added_lines: number; removed_lines: number } {
  const [a, b] = [before, after].map((text) => (text === '' ? [] : text.split('\n')));
  if (!a || !b) return { added_lines: 0, removed_lines: 0 };
  let row = new Array<number>(b.length + 1).fill(0);
  for (const line of a) {
    const next = [0];
    for (let j = 0; j < b.length; j++) {
      const longest = b[j] === line ? (row[j] ?? 0) + 1 : Math.max(row[j + 1] ?? 0, next[j] ?? 0);
      next.push(longest);
    }
    row = next;
  }
  const common = row[b.length] ?? 0;
  return { added_lines: b.length - common, removed_lines: a.length - common };
}
