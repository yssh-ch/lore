import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addFinding, lintWorkspace } from '../../src/core/index.js';
import { parseMarkdown, withBody, withScalars } from '../../src/store/frontmatter.js';
import { copyFixture, FIXTURES, openAs, TODAY } from '../helpers.js';

const topics = readdirSync(join(FIXTURES, 'workspace/topics'));

const questions = readdirSync(join(FIXTURES, 'workspace/questions'), { recursive: true })
  .map(String)
  .filter((path) => path.endsWith('.md'));

const files = [
  ...topics.map((name) => join('topics', name)),
  ...questions.map((name) => join('questions', name)),
];

/** Lines of `after` that are not in `before`, which must otherwise appear unchanged and in order. */
function insertedLines(before: string[], after: string[]): string[] {
  const inserted: string[] = [];
  let next = 0;
  for (const line of after) {
    if (next < before.length && line === before[next]) next++;
    else inserted.push(line);
  }
  expect(next, `original line ${next + 1} was lost: ${before[next]}`).toBe(before.length);
  return inserted;
}

it('the fixture workspace is large enough to mean something', () => {
  expect(topics.length).toBeGreaterThanOrEqual(30);
  expect(questions.length).toBeGreaterThanOrEqual(15);
});

describe('reading and writing back without changes', () => {
  it.each(files)('%s', (path) => {
    const raw = readFileSync(join(FIXTURES, 'workspace', path), 'utf8');
    const doc = parseMarkdown(raw);
    expect(doc.error).toBeNull();
    expect(withBody(doc, doc.body)).toBe(raw);
    const { updated } = doc.data as { updated?: string };
    if (updated !== undefined) expect(withScalars(raw, { updated })).toBe(raw);
  });
});

describe('adding a finding changes nothing else', () => {
  it.each(topics)('%s', (name) => {
    const root = copyFixture('workspace');
    const path = join(root, 'topics', name);
    const before = readFileSync(path, 'utf8');
    const owner = String(parseMarkdown(before).data.owner);
    const ws = openAs(root, owner);
    const problemsBefore = lintWorkspace(ws).errors;

    addFinding(ws, {
      slug: name.replace(/\.md$/, ''),
      text: 'A brand new finding.',
      confidence: 'medium',
      sources: ['https://example.com/brand-new'],
    });
    const after = readFileSync(path, 'utf8');

    // The `updated` line is the only original line that may differ.
    const isUpdated = (line: string) => /^updated:/.test(line);
    const strip = (text: string) => text.split('\n').filter((line) => !isUpdated(line));
    const inserted = insertedLines(strip(before), strip(after)).filter((line) => line !== '');

    expect(inserted).toHaveLength(3);
    expect(inserted[0]).toMatch(
      /^ ?[-*] \*\*2026-11-25\*\* \(medium\) A brand new finding\. \[\^s\d+\]$/,
    );
    expect(inserted[1]).toMatch(
      /^\[\^s\d+\]: example\.com\/brand-new — https:\/\/example\.com\/brand-new — retrieved 2026-11-25$/,
    );
    expect(inserted[2]).toMatch(
      /^[-*] 2026-11-25 — @[\w-]+ added a finding \(medium\): A brand new finding\.$/,
    );
    expect(parseMarkdown(after).data).toEqual({ ...parseMarkdown(before).data, updated: TODAY });
    expect(lintWorkspace(ws).errors).toBe(problemsBefore);
  });
});
