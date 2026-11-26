import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { updateTopic } from '../../src/core/index.js';
import { replaceSection, sectionContent, sectionNames } from '../../src/core/markdown.js';
import { LoreError } from '../../src/schemas/index.js';
import { parseMarkdown } from '../../src/store/frontmatter.js';
import { cli, copyFixture, openAs } from '../helpers.js';

const SLUG = 'kafka-consumer-lag';
const read = (root: string, slug = SLUG) => readFileSync(join(root, `topics/${slug}.md`), 'utf8');

function errorFrom(run: () => unknown): LoreError {
  try {
    run();
  } catch (error) {
    if (error instanceof LoreError) return error;
    throw error;
  }
  throw new Error('expected a LoreError');
}

describe('replaceSection', () => {
  it.each([
    ['a section in the middle', '## A\n\nold\n\n## Sources\n', 'A', '## A\n\nnew\n\n## Sources\n'],
    ['an empty one', '## A\n## Sources\n', 'A', '## A\n\nnew\n\n## Sources\n'],
    ['the last one', '## A\n\nold', 'A', '## A\n\nnew\n'],
    ['one with sub-headings', '## A\n\n### x\n\ny\n\n# B\n', 'A', '## A\n\nnew\n\n# B\n'],
    ['a setext one', 'A\n---\nold\n\nB\n---\n', 'A', 'A\n---\n\nnew\n\nB\n---\n'],
    ['a missing one', '## TL;DR\n\nx\n', 'Sources', '## TL;DR\n\nx\n\n## Sources\n\nnew\n'],
  ])('%s', (_, before, name, after) => {
    expect(replaceSection(before, name, 'new')).toBe(after);
  });

  it('can empty a section', () => {
    expect(replaceSection('## A\n\nold\n\n## B\n', 'A', '')).toBe('## A\n\n## B\n');
    expect(replaceSection('## A\n\nold\n', 'A', '')).toBe('## A\n');
  });

  it('reads back what it wrote', () => {
    const body = '## A\n\n\n  indented\n\ntext  \n\n\n## B\n\nb\n';
    expect(sectionContent(body, 'A')).toBe('  indented\n\ntext');
    expect(sectionContent(replaceSection(body, 'A', 'x\n\ny'), 'A')).toBe('x\n\ny');
    expect(sectionContent(body, 'Missing')).toBe('');
    expect(sectionNames(body)).toEqual(['A', 'B']);
  });
});

describe('updateTopic', () => {
  const update = (root: string, input: object, user = 'user-d') =>
    updateTopic(openAs(root, user), { slug: SLUG, ...input } as never);

  it('replaces one section, sets updated and logs it; nothing else changes', () => {
    const root = copyFixture('workspace');
    const before = read(root);
    const result = update(root, { section: 'tl;dr', content: '\n- One thing.\n- Another.\n\n' });
    expect(result).toEqual({
      message: 'Updated TL;DR of topics/kafka-consumer-lag.md: 2 lines added, 3 removed.',
      slug: SLUG,
      path: 'topics/kafka-consumer-lag.md',
      section: 'TL;DR',
      anchor: 'tl-dr',
      changed: true,
      added_lines: 2,
      removed_lines: 3,
      warnings: [],
    });
    const old = sectionContent(parseMarkdown(before).body, 'TL;DR');
    expect(read(root)).toBe(
      before
        .replace(old, '- One thing.\n- Another.')
        .replace('updated: 2026-11-20', 'updated: 2026-11-25')
        .replace('## Changelog\n\n', '## Changelog\n\n- 2026-11-25 — @user-d updated TL;DR\n'),
    );
  });

  it('counts only the lines that differ', () => {
    const root = copyFixture('workspace');
    const old = sectionContent(parseMarkdown(read(root)).body, 'TL;DR').split('\n');
    const content = [old[0], '- Inserted.', old[2]].join('\n');
    expect(update(root, { section: 'TL;DR', content })).toMatchObject({
      added_lines: 1,
      removed_lines: 1,
    });
  });

  it('does nothing when the content is already there', () => {
    const root = copyFixture('workspace');
    const before = read(root);
    const content = `${sectionContent(parseMarkdown(before).body, 'Findings')}\n\n`;
    expect(update(root, { section: 'Findings', content })).toMatchObject({
      changed: false,
      added_lines: 0,
      removed_lines: 0,
    });
    expect(read(root)).toBe(before);
  });

  it('adds a template section the topic lacks, in its place', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-e');
    updateTopic(ws, {
      slug: 'soc2-evidence-collection',
      section: 'Decisions',
      content: '- 2026-11-25 — Start with access reviews.',
    });
    const { body } = parseMarkdown(read(root, 'soc2-evidence-collection'));
    const names = sectionNames(body);
    expect(names.indexOf('Decisions')).toBe(names.indexOf('Sources') - 1);
    expect(body).toContain('Start with access reviews.');
  });

  it('updates sections of the team’s own', () => {
    const root = copyFixture('workspace');
    writeFileSync(
      join(root, `topics/${SLUG}.md`),
      read(root).replace('## Sources', '## Risks & limits\n\nNone.\n\n## Sources'),
    );
    const result = update(root, { section: 'risks & LIMITS', content: 'Two.' });
    expect(result).toMatchObject({ section: 'Risks & limits', anchor: 'risks-limits' });
    expect(read(root)).toContain('## Risks & limits\n\nTwo.\n\n## Sources');
  });

  it('reports lint problems that the new content brings in, and only those', () => {
    const root = copyFixture('workspace');
    const content = '- **2026-11-25** (high) Fine. [^s1]\n- A claim from nowhere.';
    const { warnings } = update(root, { section: 'Findings', content });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(
      /^topics\/kafka-consumer-lag\.md:\d+ finding has no confidence tag/,
    );
    expect(warnings[1]).toContain('finding has no source');
    // The same problems again are not news.
    const again = update(root, { section: 'TL;DR', content: '- Short.' });
    expect(again.warnings).toEqual([]);
  });

  it.each([
    ['## Findings\n\n- x', 'must not contain'],
    ['# Title', 'must not contain'],
    ['Title\n=====', 'must not contain'],
    ['Findings\n---', 'must not contain'],
    ['```\ncode', 'Close every code block'],
    ['~~~~\ncode\n~~~', 'Close every code block'],
    ['<!-- hidden', 'Close every code block'],
    ['<script>', 'Close every code block'],
  ])('refuses %j, which would break the rest of the topic', (content, reason) => {
    const root = copyFixture('workspace');
    const before = read(root);
    const error = errorFrom(() => update(root, { section: 'TL;DR', content }));
    expect(error).toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining(reason),
    });
    expect(read(root)).toBe(before);
  });

  it.each([
    '### Sub-heading\n\ntext',
    '```md\n## in code\n```',
    '> ## in a quote',
    '<!-- closed -->',
    '- item\n\n  ## in a list',
    '---',
    '',
  ])('accepts %j', (content) => {
    const root = copyFixture('workspace');
    expect(() => update(root, { section: 'TL;DR', content })).not.toThrow();
    expect(sectionNames(parseMarkdown(read(root)).body)).toEqual(
      sectionNames(parseMarkdown(read(copyFixture('workspace'))).body),
    );
  });

  it('refuses the Changelog and sections that do not exist', () => {
    const root = copyFixture('workspace');
    for (const section of ['Changelog', 'changelog', '## Changelog']) {
      const error = errorFrom(() => update(root, { section, content: 'x' }));
      expect(error.message).toContain('written by Lore');
    }
    const error = errorFrom(() => update(root, { section: 'Conclusions', content: 'x' }));
    expect(error.message).toBe(
      'There is no section "Conclusions". Sections: TL;DR, Findings, Open Questions, Decisions, Sources.',
    );
    expect(errorFrom(() => update(root, { section: '???', content: 'x' })).code).toBe(
      'INVALID_INPUT',
    );
  });

  it('is for the owner and co-owners', () => {
    const root = copyFixture('workspace');
    const before = read(root);
    const error = errorFrom(() => update(root, { section: 'TL;DR', content: 'x' }, 'user-a'));
    expect(error.code).toBe('NOT_OWNER');
    expect(read(root)).toBe(before);
    const co = { slug: 'dbt-incremental-models', section: 'TL;DR', content: '- x' };
    expect(() => updateTopic(openAs(root, 'user-c'), co)).not.toThrow();
  });

  it('writes LF endings', () => {
    const root = copyFixture('workspace');
    update(root, { section: 'TL;DR', content: '- a\r\n- b\r\n' });
    expect(read(root)).not.toContain('\r');
  });
});

describe('lore update', () => {
  it('takes the content as an argument or from standard input', async () => {
    const root = copyFixture('workspace');
    const run = (argv: string[], input?: string) =>
      cli(root, ['update', SLUG, ...argv], { user: 'user-d', input });
    expect((await run(['TL;DR', '- From an argument.'])).out).toBe(
      'Updated TL;DR of topics/kafka-consumer-lag.md: 1 line added, 3 removed.\n',
    );
    expect((await run(['TL;DR'], '- From a file.\n- Two lines.\n')).code).toBe(0);
    expect(read(root)).toContain('## TL;DR\n\n- From a file.\n- Two lines.\n\n## Findings');
    const before = read(root);
    for (const input of [undefined, '']) {
      expect((await run(['TL;DR'], input)).err).toContain('content is required');
    }
    expect(read(root)).toBe(before);
    expect((await run(['TL;DR', ''])).out).toContain('0 lines added');
  });
});
