import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { browseTopics, listTopics, questionsByOwner, viewTopic } from '../../src/core/index.js';
import { LoreError } from '../../src/schemas/index.js';
import { copyFixture, FIXTURES, openAs } from '../helpers.js';

const fixture = () => openAs(join(FIXTURES, 'workspace'), 'user-a');

function change(root: string, slug: string, from: RegExp, to: string) {
  const path = join(root, `topics/${slug}.md`);
  writeFileSync(path, readFileSync(path, 'utf8').replace(from, to));
}

describe('browseTopics', () => {
  it('lists what listTopics lists, with the same filters', () => {
    const ws = fixture();
    for (const filters of [{}, { owner: 'user-c' }, { tag: 'ci' }, { status: 'stale' as const }]) {
      expect(browseTopics(ws, filters).topics).toEqual(listTopics(ws, filters).topics);
    }
  });

  it('offers every owner, co-owner and tag to filter by, each once', () => {
    const root = copyFixture('workspace');
    change(root, 'kafka-consumer-lag', /^co_owners: .*$/m, 'co_owners: [user-g]');
    change(root, 'kafka-consumer-lag', /^tags: .*$/m, 'tags: [Kafka, kafka, CI]');
    const { owners, tags } = browseTopics(openAs(root, 'user-a'));
    expect(owners).toEqual(['user-a', 'user-b', 'user-c', 'user-d', 'user-e', 'user-f', 'user-g']);
    expect(tags.filter((tag) => /^(?:kafka|ci)$/i.test(tag))).toEqual(['ci', 'kafka']);
    expect([...tags].sort()).toEqual(tags);
  });

  it('offers no empty owner when a file has none', () => {
    const { owners } = browseTopics(openAs(join(FIXTURES, 'bad-workspace'), 'user-a'));
    expect(owners).not.toContain('');
  });

  it('stays on the last page when asked for more', () => {
    const ws = fixture();
    expect(browseTopics(ws, { page: 9 })).toMatchObject({ page: 1, pages: 1 });
    expect(browseTopics(ws, { page: 9 }).topics).toHaveLength(34);
  });

  it.each([{ page: 0 }, { page: 1.5 }, { status: 'done' }, { query: '' }, { nope: 1 }])(
    'refuses %j',
    (input) => {
      expect(() => browseTopics(fixture(), input as never)).toThrow(LoreError);
    },
  );
});

describe('viewTopic', () => {
  it('looks up related topics, including those that are not there', () => {
    const root = copyFixture('workspace');
    change(root, 'kafka-consumer-lag', /^related: .*$/m, 'related: [redis-caching-patterns, nope]');
    expect(viewTopic(openAs(root, 'user-a'), { slug: 'kafka-consumer-lag' }).related).toEqual([
      { slug: 'redis-caching-patterns', title: 'Redis caching patterns', status: 'stale' },
      { slug: 'nope', title: null, status: null },
    ]);
  });
});

describe('questionsByOwner', () => {
  it('groups by owner, then topic, with the most pressing first', () => {
    const { owners } = questionsByOwner(fixture());
    expect(owners.map(({ owner }) => owner)).toEqual([
      'user-a',
      'user-b',
      'user-d',
      'user-e',
      'user-f',
    ]);
    expect(owners[0]?.topics[0]).toMatchObject({
      slug: 'bigquery-cost-optimization',
      title: 'BigQuery cost optimization',
      questions: [{ id: 'Q-0002', priority: 'high' }, { id: 'Q-0001' }],
    });
  });

  it('puts questions without an owner last, and keeps those whose topic is gone', () => {
    const root = copyFixture('workspace');
    mkdirSync(join(root, 'questions/gone'));
    const text = readFileSync(join(root, 'questions/kafka-consumer-lag/Q-0006.md'), 'utf8');
    writeFileSync(join(root, 'questions/gone/Q-0099.md'), text.replaceAll('Q-0006', 'Q-0099'));
    expect(questionsByOwner(openAs(root, 'user-a')).owners.at(-1)).toMatchObject({
      owner: '',
      topics: [{ slug: 'gone', title: null, questions: [{ id: 'Q-0099' }] }],
    });
  });

  it('marks what has waited longer than question_sla_days', () => {
    // One of them was asked exactly seven days ago, which is the target of the fixture.
    const all = questionsByOwner(fixture()).owners.flatMap(({ topics }) =>
      topics.flatMap(({ questions }) => questions),
    );
    for (const { age_days, overdue } of all) expect(overdue).toBe((age_days ?? 0) > 7);
    expect(all.some(({ age_days }) => age_days === 7)).toBe(true);
    expect(all.some(({ overdue }) => overdue)).toBe(true);
  });
});
