import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  configSchema,
  describeZodError,
  questionFrontmatterSchema,
  topicFrontmatterSchema,
} from '../../src/schemas/index.js';

const topic = {
  id: 'tp_01JDGZ4T3M8Q5W7X9Y2B4C6D8E',
  title: 'BigQuery cost optimization',
  slug: 'bigquery-cost-optimization',
  owner: 'user-a',
  co_owners: [],
  status: 'active',
  tags: ['gcp', 'bigquery', 'cost'],
  created: '2026-11-25',
  updated: '2026-11-25',
  reviewed: '2026-11-25',
  summary: 'One-paragraph abstract.',
  related: ['slot-reservations'],
};

const question = {
  id: 'Q-0042',
  topic: 'bigquery-cost-optimization',
  asked_by: 'user-b',
  asked_at: '2026-11-26T10:12:00+05:30',
  status: 'open',
  priority: 'normal',
  answered_in: null,
  answered_at: null,
};

const without = (source: object, key: string) =>
  Object.fromEntries(Object.entries(source).filter(([name]) => name !== key));

describe('topic schema', () => {
  it('accepts the example from the spec', () => {
    expect(topicFrontmatterSchema.parse(topic)).toEqual(topic);
  });

  it.each(['id', 'title', 'slug', 'owner', 'status', 'updated', 'summary'])(
    'requires %s',
    (field) => {
      const result = topicFrontmatterSchema.safeParse(without(topic, field));
      expect(result.success).toBe(false);
      const problems = describeZodError(result.error as z.ZodError, without(topic, field));
      expect(problems).toEqual([{ field, missing: true, message: 'is required' }]);
    },
  );

  it.each(['co_owners', 'tags', 'related'])(
    'treats a missing or empty %s as an empty list',
    (field) => {
      expect(topicFrontmatterSchema.parse(without(topic, field))).toMatchObject({ [field]: [] });
      expect(topicFrontmatterSchema.parse({ ...topic, [field]: null })).toMatchObject({
        [field]: [],
      });
    },
  );

  it('keeps unknown keys', () => {
    expect(topicFrontmatterSchema.parse({ ...topic, jira: 'DATA-12' })).toMatchObject({
      jira: 'DATA-12',
    });
  });

  it.each([
    ['id', 'tp_short'],
    ['slug', 'Not A Slug'],
    ['slug', 'a'.repeat(81)],
    ['slug', '../escape'],
    ['owner', 'User A'],
    ['status', 'published'],
    ['updated', '25/11/2026'],
    ['updated', '2026-02-30'],
    ['reviewed', 'yesterday'],
    ['summary', '   '],
    ['related', ['Not A Slug']],
    ['tags', 'gcp'],
  ])('rejects %s = %j', (field, value) => {
    expect(topicFrontmatterSchema.safeParse({ ...topic, [field]: value }).success).toBe(false);
  });
});

describe('question schema', () => {
  it('accepts the example from the spec', () => {
    expect(questionFrontmatterSchema.parse(question)).toEqual(question);
  });

  it('defaults priority and answer fields', () => {
    const minimal = without(without(without(question, 'priority'), 'answered_in'), 'answered_at');
    expect(questionFrontmatterSchema.parse(minimal)).toEqual(question);
  });

  it('requires answered_in once answered', () => {
    expect(questionFrontmatterSchema.safeParse({ ...question, status: 'answered' }).success).toBe(
      false,
    );
    expect(
      questionFrontmatterSchema.safeParse({
        ...question,
        status: 'answered',
        answered_in: 'Findings',
        answered_at: '2026-11-27T09:00:00Z',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['id', 'Q-42'],
    ['asked_at', '2026-11-26'],
    ['asked_at', '2026-11-26T10:12:00'],
    ['status', 'closed'],
    ['priority', 'urgent'],
  ])('rejects %s = %j', (field, value) => {
    expect(questionFrontmatterSchema.safeParse({ ...question, [field]: value }).success).toBe(
      false,
    );
  });
});

describe('config schema', () => {
  it('fills in the documented defaults', () => {
    expect(configSchema.parse({ workspace: 'acme-research', members: [] })).toEqual({
      workspace: 'acme-research',
      members: [],
      stale_after_days: 60,
      question_sla_days: 7,
      check: { strong_match_threshold: 0.65, max_results: 5 },
      lint: { require_sources: true, require_confidence: true },
      sync: { remote: 'origin', branch: 'main', auto_push: true },
      notifications: { mute: {} },
    });
  });

  it('keeps sibling defaults when a section is partly filled or left empty', () => {
    const config = configSchema.parse({
      workspace: 'w',
      members: [],
      check: { max_results: 3 },
      lint: null,
    });
    expect(config.check).toEqual({ strong_match_threshold: 0.65, max_results: 3 });
    expect(config.lint).toEqual({ require_sources: true, require_confidence: true });
  });

  it.each([
    ...['--upload-pack=touch /tmp/x', '-o', 'https://example.com/x.git', 'ext::sh -c x', '../x'],
    ...['a b', 'a;b', '', 'a/b', '$(x)'],
  ])('rejects %j as the name of a remote', (remote) => {
    const config = { workspace: 'w', members: [], sync: { remote } };
    expect(configSchema.safeParse(config).success).toBe(false);
  });

  it.each([
    ...['--force', '-d', 'a..b', 'a b', 'main:other', '+main', 'a//b', 'a.lock', 'a/', 'a.', ''],
    ...['a~1', 'a^', 'a?', 'a*', 'a[b', 'a\\b', 'a@{1}', '$(x)', 'main\nother'],
  ])('rejects %j as a branch', (branch) => {
    const config = { workspace: 'w', members: [], sync: { branch } };
    expect(configSchema.safeParse(config).success).toBe(false);
  });

  it.each(['main', 'trunk', 'release/2026.1', 'team-a/lore', 'v1.2', 'user@lore', 'a+b'])(
    'accepts %j as a branch',
    (branch) => {
      const config = configSchema.parse({ workspace: 'w', members: [], sync: { branch } });
      expect(config.sync.branch).toBe(branch);
    },
  );

  it('rejects duplicate handles', () => {
    const member = { handle: 'user-a', name: 'User A' };
    const result = configSchema.safeParse({ workspace: 'w', members: [member, member] });
    expect(result.error?.issues[0]?.message).toContain('more than once');
  });

  it.each([
    [{ workspace: '' }],
    [{ members: 'user-a' }],
    [{ members: [{ handle: 'Not Valid', name: 'X' }] }],
    [{ stale_after_days: 0 }],
    [{ check: { strong_match_threshold: 2 } }],
  ])('rejects %j', (override) => {
    expect(configSchema.safeParse({ workspace: 'w', members: [], ...override }).success).toBe(
      false,
    );
  });
});
