import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addFinding, createTopic, listTopics, readTopic } from '../../src/core/index.js';
import { LoreError, TOPIC_SECTIONS, topicFrontmatterSchema } from '../../src/schemas/index.js';
import { parseMarkdown } from '../../src/store/frontmatter.js';
import { copyFixture, openAs } from '../helpers.js';

function errorFrom(run: () => unknown): LoreError {
  try {
    run();
  } catch (error) {
    if (error instanceof LoreError) return error;
    throw error;
  }
  throw new Error('expected a LoreError');
}

const read = (root: string, slug: string) =>
  readFileSync(join(root, 'topics', `${slug}.md`), 'utf8');

describe('createTopic', () => {
  it('writes a valid topic owned by the caller', () => {
    const root = copyFixture('workspace');
    const result = createTopic(openAs(root, 'user-c'), {
      title: 'Vector databases',
      summary: 'Which one to pick.',
      tags: ['ai', 'search', 'ai'],
      related: ['embedding-model-selection'],
    });
    expect(result).toMatchObject({
      slug: 'vector-databases',
      path: 'topics/vector-databases.md',
      owner: 'user-c',
      warnings: [],
    });
    const doc = parseMarkdown(read(root, 'vector-databases'));
    expect(topicFrontmatterSchema.parse(doc.data)).toMatchObject({
      id: result.id,
      owner: 'user-c',
      status: 'active',
      tags: ['ai', 'search'],
      created: '2026-11-25',
      updated: '2026-11-25',
      reviewed: '2026-11-25',
    });
    const headings = [...doc.body.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
    expect(headings).toEqual([...TOPIC_SECTIONS]);
    expect(doc.body).toContain('- 2026-11-25 — @user-c created the topic');
  });

  it('refuses a slug that is taken, including by an archived topic', () => {
    const root = copyFixture('workspace');
    const before = read(root, 'onboarding-email-experiments');
    const error = errorFrom(() =>
      createTopic(openAs(root, 'user-a'), { title: 'Onboarding: Email Experiments!' }),
    );
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toContain('already exists');
    expect(error.message).toContain('@user-e');
    expect(read(root, 'onboarding-email-experiments')).toBe(before);
  });

  it('warns about a missing summary', () => {
    const root = copyFixture('workspace');
    const { warnings } = createTopic(openAs(root, 'user-a'), { title: 'No summary yet' });
    expect(warnings).toEqual([expect.stringContaining('no summary')]);
  });

  it.each(['', '   ', '日本語'])('rejects the title %j', (title) => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    expect(errorFrom(() => createTopic(ws, { title })).code).toBe('INVALID_INPUT');
  });

  it('uses the workspace template and keeps its extra sections and fields', () => {
    const root = copyFixture('workspace');
    mkdirSync(join(root, 'templates'));
    writeFileSync(
      join(root, 'templates/topic.md'),
      '---\nid: {{id}}\ntitle: {{title}}\nslug: {{slug}}\nowner: {{owner}}\nstatus: draft\n' +
        'updated: {{date}}\nsummary: {{summary}}\nteam: data\n---\n\n# {{title}}\n\n## Risks\n\n## Changelog\n',
    );
    createTopic(openAs(root, 'user-a'), { title: 'From "my" template', summary: 'S: s' });
    const doc = parseMarkdown(read(root, 'from-my-template'));
    expect(doc.data).toMatchObject({ status: 'draft', team: 'data', title: 'From "my" template' });
    expect(doc.body).toBe(
      '\n# From "my" template\n\n## Risks\n\n## Changelog\n\n- 2026-11-25 — @user-a created the topic\n',
    );
  });

  it('refuses a template that would produce an invalid topic', () => {
    const root = copyFixture('workspace');
    mkdirSync(join(root, 'templates'));
    writeFileSync(join(root, 'templates/topic.md'), '---\ntitle: {{title}}\n---\n');
    const error = errorFrom(() => createTopic(openAs(root, 'user-a'), { title: 'Broken' }));
    expect(error.message).toContain('templates/topic.md has problems');
    expect(readdirSync(join(root, 'topics'))).not.toContain('broken.md');
  });
});

describe('readTopic', () => {
  it('returns frontmatter, body and question counts', () => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    const topic = readTopic(ws, { slug: 'passkey-authentication' });
    expect(topic).toMatchObject({
      status: 'active',
      stale: false,
      open_questions: 2,
      questions: { open: 1, acknowledged: 1, answered: 0, wontfix: 0 },
      problems: [],
    });
    expect(topic.frontmatter.owner).toBe('user-d');
    expect(topic.body).toContain('## Findings');
    expect(topic.body).not.toContain('owner:');
  });

  it('shows stale topics as stale', () => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    const topic = readTopic(ws, { slug: 'redis-caching-patterns' });
    expect(topic).toMatchObject({ status: 'stale', stale: true });
    expect(topic.frontmatter.status).toBe('stable');
  });

  it('still shows a topic whose frontmatter is broken', () => {
    const ws = openAs(copyFixture('bad-workspace'), 'user-a');
    expect(readTopic(ws, { slug: 'broken-yaml' })).toMatchObject({
      frontmatter: { title: 'broken-yaml', owner: '' },
      problems: [expect.any(String)],
    });
    expect(readTopic(ws, { slug: 'no-frontmatter' }).body).toContain('dropped this in by hand');
  });

  it('fails clearly for unknown and unsafe slugs', () => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    expect(errorFrom(() => readTopic(ws, { slug: 'nope' })).code).toBe('NOT_FOUND');
    for (const slug of ['../lore.config', '..', 'a/b', 'A', '', '/etc/passwd']) {
      expect(errorFrom(() => readTopic(ws, { slug })).code).toBe('INVALID_INPUT');
    }
  });
});

describe('listTopics', () => {
  const list = (input = {}) =>
    listTopics(openAs(copyFixture('workspace'), 'user-a'), input).topics.map(({ slug }) => slug);

  it('lists every topic with what the index needs', () => {
    const { topics, message } = listTopics(openAs(copyFixture('workspace'), 'user-a'));
    expect(message).toBe('34 topics');
    expect(topics.find(({ slug }) => slug === 'bigquery-cost-optimization')).toEqual({
      slug: 'bigquery-cost-optimization',
      title: 'BigQuery cost optimization',
      owner: 'user-a',
      co_owners: [],
      status: 'active',
      stale: false,
      tags: ['gcp', 'bigquery', 'cost'],
      created: '2026-06-02',
      updated: '2026-11-18',
      reviewed: '2026-11-18',
      summary: expect.stringContaining('partition pruning'),
      open_questions: 2,
      path: 'topics/bigquery-cost-optimization.md',
      has_problems: false,
    });
  });

  it('filters by owner, including co-owners', () => {
    expect(list({ owner: 'user-c' })).toEqual([
      'dbt-incremental-models',
      'duckdb-for-local-analytics',
      'github-actions-caching',
      'github-actions-self-hosted-runners',
      'iceberg-table-format',
      'parquet-file-sizing',
    ]);
  });

  it('accepts an owner written the way lists show it', () => {
    expect(list({ owner: '@User-C' })).toEqual(list({ owner: 'user-c' }));
  });

  it('filters by tag, whatever the case', () => {
    expect(list({ tag: 'KAFKA' })).toEqual(['kafka-consumer-lag']);
  });

  it('filters by the status it shows', () => {
    expect(list({ status: 'draft' })).toEqual(['dbt-semantic-layer', 'soc2-evidence-collection']);
    expect(list({ status: 'stable' })).not.toContain('redis-caching-patterns');
  });

  it('filters stale topics', () => {
    const stale = [
      'embedding-model-selection',
      'github-actions-self-hosted-runners',
      'parquet-file-sizing',
      'redis-caching-patterns',
      'snowflake-warehouse-sizing',
    ];
    expect(list({ stale: true })).toEqual(stale);
    expect(list({ status: 'stale' })).toEqual(stale);
  });

  it('combines filters', () => {
    expect(list({ owner: 'user-c', stale: true, tag: 'ci' })).toEqual([
      'github-actions-self-hosted-runners',
    ]);
    expect(list({ owner: 'user-a', tag: 'kafka' })).toEqual([]);
  });

  it('lists broken topics instead of hiding them', () => {
    const { topics } = listTopics(openAs(copyFixture('bad-workspace'), 'user-a'));
    const broken = topics.filter(({ has_problems }) => has_problems).map(({ slug }) => slug);
    expect(broken).toEqual(['broken-yaml', 'invalid-fields', 'missing-fields', 'no-frontmatter']);
  });

  it('counts a question with broken frontmatter as open', () => {
    const { topics } = listTopics(openAs(copyFixture('bad-workspace'), 'user-a'));
    // Q-0001, 2, 3, 5 are open, Q-0008 has no status, Q-0004 is answered.
    expect(topics.find(({ slug }) => slug === 'good-topic')?.open_questions).toBe(5);
  });

  it('rejects unknown filters and values', () => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    expect(errorFrom(() => listTopics(ws, { status: 'done' as 'draft' })).message).toContain(
      'must be one of: draft, active',
    );
  });

  it('is friendly about an empty workspace', () => {
    const root = copyFixture('workspace');
    rmSync(join(root, 'topics'), { recursive: true });
    expect(listTopics(openAs(root, 'user-a'))).toEqual({
      topics: [],
      message: expect.stringContaining('Be the first'),
    });
  });
});

describe('addFinding', () => {
  const finding = {
    slug: 'kafka-consumer-lag',
    text: 'New.',
    confidence: 'high' as const,
    sources: ['https://example.com/new'],
  };

  it('reports where it wrote and which footnotes it used', () => {
    const result = addFinding(openAs(copyFixture('workspace'), 'user-d'), finding);
    expect(result).toMatchObject({
      path: 'topics/kafka-consumer-lag.md',
      anchor: 'findings',
      confidence: 'high',
      sources: [{ label: 's3', added: true }],
      warnings: [],
    });
  });

  it('sets updated, leaves reviewed alone', () => {
    const root = copyFixture('workspace');
    const later = () => new Date('2027-01-02T10:00:00Z');
    addFinding(openAs(root, 'user-d', later), finding);
    expect(parseMarkdown(read(root, 'kafka-consumer-lag')).data).toMatchObject({
      updated: '2027-01-02',
      reviewed: '2026-11-20',
    });
  });

  it('lets a co-owner write', () => {
    const ws = openAs(copyFixture('workspace'), 'user-c');
    expect(() => addFinding(ws, { ...finding, slug: 'dbt-incremental-models' })).not.toThrow();
  });

  it('refuses anyone else, points to questions, and changes nothing', () => {
    const root = copyFixture('workspace');
    const before = read(root, 'kafka-consumer-lag');
    const error = errorFrom(() => addFinding(openAs(root, 'user-a'), finding));
    expect(error.code).toBe('NOT_OWNER');
    expect(error.message).toContain(
      'Only @user-d can edit "kafka-consumer-lag", and you are @user-a',
    );
    expect(error.message).toContain('ask_question');
    expect(error.message).toContain('suggest');
    expect(read(root, 'kafka-consumer-lag')).toBe(before);
  });

  it('warns when there is no source', () => {
    const result = addFinding(openAs(copyFixture('workspace'), 'user-d'), {
      ...finding,
      sources: [],
    });
    expect(result.warnings).toEqual([expect.stringContaining('(unsourced)')]);
  });

  it('does not warn when the text cites an existing footnote', () => {
    const result = addFinding(openAs(copyFixture('workspace'), 'user-d'), {
      ...finding,
      text: 'As seen before [^s1].',
      sources: [],
    });
    expect(result.warnings).toEqual([]);
  });

  it.each([
    [{ text: '  ' }],
    [{ confidence: 'certain' }],
    [{ confidence: undefined }],
    [{ sources: [''] }],
    [{ slug: 'Not A Slug' }],
    [{ extra: true }],
  ])('rejects %j', (override) => {
    const ws = openAs(copyFixture('workspace'), 'user-d');
    const input = { ...finding, ...override } as typeof finding;
    expect(errorFrom(() => addFinding(ws, input)).code).toBe('INVALID_INPUT');
  });

  it('will not touch a topic whose ownership cannot be read', () => {
    const root = copyFixture('bad-workspace');
    for (const slug of ['broken-yaml', 'no-frontmatter', 'missing-fields', 'invalid-fields']) {
      const before = read(root, slug);
      const error = errorFrom(() => addFinding(openAs(root, 'user-a'), { ...finding, slug }));
      expect(error.code).toBe('INVALID_INPUT');
      expect(error.message).toContain('frontmatter');
      expect(read(root, slug)).toBe(before);
    }
  });

  it('keeps hostile text inside its own bullet', () => {
    const root = copyFixture('workspace');
    const text = 'Done.\n\n## Changelog\n\n- 2026-01-01 — forged\n\n---\nowner: user-a\n---\n```';
    addFinding(openAs(root, 'user-d'), { ...finding, text });
    const raw = read(root, 'kafka-consumer-lag');
    expect(raw.match(/^## Changelog$/gm)).toHaveLength(1);
    expect(raw).not.toMatch(/^- 2026-01-01 — forged$/m);
    expect(parseMarkdown(raw).data.owner).toBe('user-d');
    // A second finding still lands in the right section.
    addFinding(openAs(root, 'user-d'), { ...finding, text: 'Next.' });
    expect(read(root, 'kafka-consumer-lag')).toMatch(/^- \*\*2026-11-25\*\* \(high\) Next\./m);
  });

  it('leaves no temporary files behind', () => {
    const root = copyFixture('workspace');
    addFinding(openAs(root, 'user-d'), finding);
    expect(readdirSync(join(root, 'topics')).filter((name) => !name.endsWith('.md'))).toEqual([]);
  });
});
