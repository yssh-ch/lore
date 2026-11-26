import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isoWeek, shiftDate } from '../../src/core/dates.js';
import { getStatus, makeDigest } from '../../src/core/index.js';
import { type DigestInput, LoreError } from '../../src/schemas/index.js';
import { cli, copyFixture, FIXTURES, openAs } from '../helpers.js';

const status = (fixture: 'workspace' | 'bad-workspace' = 'workspace') =>
  getStatus(openAs(copyFixture(fixture), 'user-a'));

describe('status', () => {
  it('counts topics by owner and status', () => {
    const result = status();
    expect(result).toMatchObject({
      message: 'acme-research: 34 topics, 11 pending questions.',
      topics: 34,
      pending_questions: 11,
      by_status: { draft: 2, active: 15, stable: 11, stale: 5, archived: 1 },
      unowned_topics: [],
    });
    expect(result.owners.find(({ owner }) => owner === 'user-d')).toEqual({
      owner: 'user-d',
      topics: 6,
      by_status: { draft: 0, active: 4, stable: 1, stale: 1, archived: 0 },
      pending_questions: 4,
    });
    const sum = (pick: (owner: (typeof result.owners)[number]) => number) =>
      result.owners.reduce((total, owner) => total + pick(owner), 0);
    expect(sum(({ topics }) => topics)).toBe(34);
    expect(sum(({ pending_questions }) => pending_questions)).toBe(11);
  });

  it('lists people alphabetically, so that it does not read as a ranking', () => {
    const handles = status().owners.map(({ owner }) => owner);
    expect(handles).toEqual([...handles].sort());
  });

  it('shows what needs attention, most pressing first', () => {
    const { stale_topics, waiting_topics } = status();
    expect(stale_topics.map(({ slug }) => slug)).toEqual([
      ...['redis-caching-patterns', 'parquet-file-sizing', 'snowflake-warehouse-sizing'],
      ...['github-actions-self-hosted-runners', 'embedding-model-selection'],
    ]);
    expect(waiting_topics.slice(0, 3)).toEqual([
      expect.objectContaining({ slug: 'bigquery-cost-optimization', open_questions: 2 }),
      expect.objectContaining({ slug: 'passkey-authentication', open_questions: 2 }),
      {
        slug: 'snowflake-warehouse-sizing',
        title: 'Snowflake warehouse sizing',
        owner: 'user-f',
        open_questions: 1,
        oldest_days: 48,
        overdue: true,
      },
    ]);
    const days = Object.fromEntries(
      waiting_topics.map(({ slug, oldest_days, overdue }) => [slug, [oldest_days, overdue]]),
    );
    expect(days['postgres-logical-replication']).toEqual([7, false]); // exactly the target
  });

  it('finds topics nobody looks after', () => {
    const slugs = status('bad-workspace').unowned_topics.map(({ slug }) => slug);
    expect(slugs).toContain('unknown-owner'); // user-g is not a member
    expect(slugs).toContain('missing-fields'); // no owner at all
    expect(slugs).not.toContain('good-topic');
  });

  it('is friendly about an empty workspace', async () => {
    const root = copyFixture('workspace');
    writeFileSync(join(root, 'lore.config.yaml'), 'workspace: empty\nmembers: []\n');
    const { rmSync } = await import('node:fs');
    rmSync(join(root, 'topics'), { recursive: true });
    const { out, code } = await cli(root, ['status']);
    expect(code).toBe(0);
    expect(out).toBe('empty: 0 topics, 0 pending questions.\n');
  });

  it('prints an overview', async () => {
    const { out } = await cli(copyFixture('workspace'), ['status']);
    await expect(out).toMatchFileSnapshot(join(FIXTURES, 'golden/status.expected.txt'));
  });
});

describe('dates for the digest', () => {
  it.each([
    ['2026-11-25', '2026-W48'],
    ['2026-01-01', '2026-W01'],
    ['2027-01-01', '2026-W53'],
    ['2027-01-03', '2026-W53'],
    ['2027-01-04', '2027-W01'],
    ['2024-12-30', '2025-W01'],
    ['2021-01-03', '2020-W53'],
  ])('%s is in %s', (date, week) => {
    expect(isoWeek(date)).toBe(week);
  });

  it('shifts across months, years and leap days', () => {
    expect(shiftDate('2026-11-25', -7)).toBe('2026-11-18');
    expect(shiftDate('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftDate('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('digest', () => {
  const digest = (input: DigestInput = {}, root = copyFixture('workspace')) =>
    makeDigest(openAs(root, 'user-a'), input);
  const slugs = (topics: { slug: string }[]) => topics.map(({ slug }) => slug);

  it('covers the last seven days by default', () => {
    const result = digest();
    expect(result).toMatchObject({ since: '2026-11-18', until: '2026-11-25', path: null });
    expect(result.new_topics).toEqual([]);
    expect(slugs(result.updated_topics)).toEqual([
      ...['ai-coding-assistant-rollout', 'bigquery-cost-optimization', 'kafka-consumer-lag'],
      ...['kubernetes-cost-visibility', 'llm-prompt-caching', 'passkey-authentication'],
    ]);
    expect(result.unanswered_questions).toHaveLength(11);
    expect(result.message).toBe('Digest: 0 new topics, 6 updated topics, 11 unanswered questions.');
  });

  it('tells new topics from updated ones, and lists what changed since', () => {
    const result = digest({ since: '2026-11-01' });
    expect(slugs(result.new_topics)).toEqual(['dbt-semantic-layer', 'soc2-evidence-collection']);
    expect(slugs(result.updated_topics)).not.toContain('dbt-semantic-layer');
    const kafka = result.updated_topics.find(({ slug }) => slug === 'kafka-consumer-lag');
    expect(kafka?.changes).toEqual([
      '2026-11-20 — @user-d added a finding (medium): Two partitions carried 60% of traffic',
    ]);
  });

  it.each([
    ['1d', '2026-11-24'],
    ['2w', '2026-11-11'],
    ['2026-11-03', '2026-11-03'],
    ['2026-11-25', '2026-11-25'],
  ])('since %s starts on %s', (since, first) => {
    expect(digest({ since }).since).toBe(first);
  });

  it.each(['', '7', '0d', 'a week', '-7d', '7d ', '2026-02-30', '2026-11-26'])(
    'refuses since %j',
    (since) => {
      expect(() => digest({ since })).toThrow(LoreError);
    },
  );

  it('is markdown to share', async () => {
    const { markdown } = digest({ since: '2026-11-01' });
    await expect(markdown).toMatchFileSnapshot(join(FIXTURES, 'golden/digest.expected.md'));
  });

  it('says so when there is nothing', () => {
    const root = copyFixture('workspace');
    const later = () => new Date('2027-03-01T10:00:00Z');
    const { markdown } = makeDigest(openAs(root, 'user-a', later), { since: '1d' });
    expect(markdown).toContain('## New topics\n\nNone.\n');
    expect(markdown).toContain('## Updated topics\n\nNone.\n');
  });

  it('is saved only when asked to, under its week', async () => {
    const root = copyFixture('workspace');
    const printed = await cli(root, ['digest', '--since', '5d']);
    expect(printed.out).toMatch(/^# Lore digest, 2026-W48\n/);
    expect(existsSync(join(root, 'digests'))).toBe(false);
    const saved = await cli(root, ['digest', '--write']);
    expect(saved.out).toMatch(/^Wrote digests\/2026-W48\.md: 0 new topics/);
    expect(readFileSync(join(root, 'digests/2026-W48.md'), 'utf8')).toBe(digest().markdown);
  });

  it('keeps titles and questions from breaking out of their line', () => {
    const root = copyFixture('workspace');
    const path = join(root, 'topics/kafka-consumer-lag.md');
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace('title: Kafka consumer lag', 'title: "a] (x) [b"'),
    );
    expect(digest({}, root).markdown).toContain('[a\\] (x) \\[b](../topics/kafka-consumer-lag.md)');
    expect(digest({}, root).markdown).not.toContain('Context: we are evaluating');
  });
});
