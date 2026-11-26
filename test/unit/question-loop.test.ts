import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { daysSince, localTimestamp } from '../../src/core/dates.js';
import {
  acknowledgeQuestion,
  askQuestion,
  getMyAttention,
  lintWorkspace,
  listQuestions,
  readTopic,
  resolveQuestion,
  reviewTopic,
  searchTopics,
  whoAmI,
} from '../../src/core/index.js';
import { LoreError, questionFrontmatterSchema } from '../../src/schemas/index.js';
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

const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8');
const ids = (questions: { id: string }[]) => questions.map(({ id }) => id);

describe('timestamps', () => {
  const date = new Date('2026-11-26T04:42:07.890Z');
  it.each([
    [330, '2026-11-26T10:12:07+05:30'],
    [0, '2026-11-26T04:42:07+00:00'],
    [-210, '2026-11-26T01:12:07-03:30'],
    [-480, '2026-11-25T20:42:07-08:00'],
    [765, '2026-11-26T17:27:07+12:45'],
  ])('with offset %i', (offset, expected) => {
    expect(localTimestamp(date, offset)).toBe(expected);
    expect(Date.parse(expected)).toBe(date.getTime() - 890);
  });

  it('age in whole days', () => {
    expect(daysSince('2026-11-26T10:12:07+05:30', date)).toBe(0);
    expect(daysSince('2026-11-25T04:42:00+00:00', date)).toBe(1);
    expect(daysSince('2026-11-25T04:43:00+00:00', date)).toBe(0);
    expect(daysSince('2027-01-01T00:00:00Z', date)).toBe(0);
  });
});

describe('askQuestion', () => {
  const ask = {
    slug: 'kafka-consumer-lag',
    text: 'Does this hold for compacted topics?',
    context: 'We use them for state.',
    priority: 'high' as const,
  };

  it('lets any member ask, in a file of its own', () => {
    const root = copyFixture('workspace');
    const topic = read(root, 'topics/kafka-consumer-lag.md');
    const result = askQuestion(openAs(root, 'user-e'), ask);
    expect(result).toEqual({
      message: 'Asked Q-0017 on "Kafka consumer lag". @user-d sees it after the next sync.',
      id: 'Q-0017',
      topic: 'kafka-consumer-lag',
      owner: 'user-d',
      path: 'questions/kafka-consumer-lag/Q-0017.md',
      warnings: [],
    });
    expect(read(root, 'topics/kafka-consumer-lag.md')).toBe(topic);

    const { data, body } = parseMarkdown(read(root, result.path));
    expect(questionFrontmatterSchema.parse(data)).toEqual({
      id: 'Q-0017',
      topic: 'kafka-consumer-lag',
      asked_by: 'user-e',
      asked_at: '2026-11-25T10:00:00+00:00',
      status: 'open',
      priority: 'high',
      answered_in: null,
      answered_at: null,
    });
    expect(body).toBe(`${ask.text}\n\nContext: ${ask.context}\n`);
    expect(lintWorkspace(openAs(root, 'user-e')).errors).toBe(0);
  });

  it('numbers questions across the whole workspace', () => {
    const ws = openAs(copyFixture('workspace'), 'user-e');
    expect(askQuestion(ws, ask).id).toBe('Q-0017');
    expect(askQuestion(ws, { ...ask, slug: 'iceberg-table-format' }).id).toBe('Q-0018');
    expect(askQuestion(ws, ask).id).toBe('Q-0019');
    expect(read(ws.root, 'counters.json')).toBe('{"question":19}\n');
  });

  it('grows past four digits', () => {
    const root = copyFixture('workspace');
    writeFileSync(join(root, 'counters.json'), '{"question": 9999}\n');
    const { id, path } = askQuestion(openAs(root, 'user-e'), ask);
    expect(id).toBe('Q-10000');
    expect(path).toBe('questions/kafka-consumer-lag/Q-10000.md');
    expect(lintWorkspace(openAs(root, 'user-e')).errors).toBe(0);
    expect(acknowledgeQuestion(openAs(root, 'user-d'), { id: '10000' }).id).toBe('Q-10000');
  });

  it.each([
    ['{"question": 40}\n{"question": 42}\n{"question": 41}\n', 'Q-0043'],
    ['<<<<<<< HEAD\n{"question": 50}\n=======\n{"question": 51}\n>>>>>>> x\n', 'Q-0052'],
    ['{"question": 3}\n', 'Q-0017'],
    ['not json', 'Q-0017'],
    ['', 'Q-0017'],
  ])('copes with the counter file %j', (counters, expected) => {
    const root = copyFixture('workspace');
    writeFileSync(join(root, 'counters.json'), counters);
    expect(askQuestion(openAs(root, 'user-e'), ask).id).toBe(expected);
    expect(read(root, 'counters.json')).toBe(`{"question":${Number(expected.slice(2))}}\n`);
  });

  it('tells git how to merge the counter, once', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-e');
    askQuestion(ws, ask);
    askQuestion(ws, ask);
    expect(read(root, '.gitattributes')).toBe('counters.json merge=union\n');
  });

  it('does not overwrite a file that is in the way', () => {
    const root = copyFixture('workspace');
    const stray = join(root, 'questions/kafka-consumer-lag/Q-0017.md');
    writeFileSync(stray, 'not a question');
    const { id } = askQuestion(openAs(root, 'user-e'), ask);
    expect(id).toBe('Q-0018');
    expect(readFileSync(stray, 'utf8')).toBe('not a question');
  });

  it('uses the workspace template, and refuses one that makes invalid questions', () => {
    const root = copyFixture('workspace');
    mkdirSync(join(root, 'templates'));
    const template = join(root, 'templates/question.md');
    const fields =
      'id: {{id}}\ntopic: {{topic}}\nasked_by: {{asked_by}}\nasked_at: {{asked_at}}\nstatus: open\n';
    writeFileSync(template, `---\n${fields}team: data\n---\nQ: {{text}}\n`);
    const { path } = askQuestion(openAs(root, 'user-e'), ask);
    expect(parseMarkdown(read(root, path)).data).toMatchObject({ team: 'data' });
    expect(read(root, path)).toContain(`Q: ${ask.text}`);

    writeFileSync(template, '---\nid: {{id}}\n---\n{{text}}\n');
    const before = readdirSync(join(root, 'questions/kafka-consumer-lag'));
    const error = errorFrom(() => askQuestion(openAs(root, 'user-e'), ask));
    expect(error.message).toContain('templates/question.md has problems');
    expect(readdirSync(join(root, 'questions/kafka-consumer-lag'))).toEqual(before);
  });

  it('keeps hostile text in the body', () => {
    const root = copyFixture('workspace');
    const text = '---\nstatus: answered\nasked_by: user-d\n---\n{{id}} {{asked_by}}';
    const { path } = askQuestion(openAs(root, 'user-e'), { ...ask, text, context: '' });
    const { data, body } = parseMarkdown(read(root, path));
    expect(data).toMatchObject({ status: 'open', asked_by: 'user-e' });
    expect(body).toBe(`${text}\n`);
  });

  it.each([
    [{ slug: 'nope' }, 'NOT_FOUND'],
    [{ slug: '../x' }, 'INVALID_INPUT'],
    [{ text: '  ' }, 'INVALID_INPUT'],
    [{ priority: 'urgent' }, 'INVALID_INPUT'],
    [{ extra: 1 }, 'INVALID_INPUT'],
  ])('rejects %j with %s', (override, code) => {
    const root = copyFixture('workspace');
    const input = { ...ask, ...override } as typeof ask;
    expect(errorFrom(() => askQuestion(openAs(root, 'user-e'), input)).code).toBe(code);
    expect(readdirSync(root)).not.toContain('counters.json');
  });

  it('makes the topic show up in lists and search at once', () => {
    const ws = openAs(copyFixture('workspace'), 'user-e');
    askQuestion(ws, { ...ask, slug: 'iceberg-table-format' });
    expect(readTopic(ws, { slug: 'iceberg-table-format' }).open_questions).toBe(1);
    expect(searchTopics(ws, { query: 'iceberg' }).results[0]?.open_questions).toBe(1);
  });
});

describe('listQuestions', () => {
  const list = (input = {}, user = 'user-a') =>
    listQuestions(openAs(copyFixture('workspace'), user), input);

  it('lists what is pending, most pressing first', () => {
    const { questions, message } = list();
    expect(message).toBe('11 pending questions');
    expect(questions.every(({ status }) => status === 'open' || status === 'acknowledged')).toBe(
      true,
    );
    // High priority first, oldest first within a priority, low priority last.
    expect(ids(questions)).toEqual([
      ...['Q-0002', 'Q-0006', 'Q-0011'],
      ...['Q-0009', 'Q-0004', 'Q-0013', 'Q-0008', 'Q-0001', 'Q-0012', 'Q-0014'],
      ...['Q-0016'],
    ]);
  });

  it('compares times across offsets', () => {
    // Q-0001 was asked at 10:12+05:30, which is 04:42 UTC.
    const { questions } = list({ slug: 'bigquery-cost-optimization', status: 'open' });
    expect(questions.find(({ id }) => id === 'Q-0001')).toEqual({
      id: 'Q-0001',
      topic: 'bigquery-cost-optimization',
      asked_by: 'user-b',
      asked_at: '2026-11-19T10:12:00+05:30',
      age_days: 6,
      status: 'open',
      priority: 'normal',
      answered_in: null,
      answered_at: null,
      text: expect.stringContaining('Does this still hold if we move to editions pricing'),
      path: 'questions/bigquery-cost-optimization/Q-0001.md',
      has_problems: false,
    });
  });

  it('mine: on topics I own or co-own', () => {
    expect(ids(list({ mine: true }, 'user-d').questions)).toEqual([
      'Q-0006',
      'Q-0011',
      'Q-0008',
      'Q-0012',
    ]);
    expect(ids(list({ mine: true }, 'user-c').questions)).toEqual(['Q-0004']); // co-owner
    expect(list({ mine: true }, 'user-e').questions.map(({ topic }) => topic)).toEqual([
      'usage-based-billing-models',
    ]);
  });

  it('filters by topic and status', () => {
    expect(ids(list({ slug: 'kafka-consumer-lag' }).questions)).toEqual(['Q-0006']);
    expect(ids(list({ slug: 'kafka-consumer-lag', status: 'answered' }).questions)).toEqual([
      'Q-0007',
    ]);
    expect(ids(list({ status: 'acknowledged' }).questions).sort()).toEqual(['Q-0004', 'Q-0011']);
    expect(ids(list({ status: 'wontfix' }).questions)).toEqual(['Q-0010']);
    expect(list({ slug: 'iceberg-table-format' })).toEqual({
      questions: [],
      message: 'No pending questions.',
    });
    expect(list({ status: 'answered', mine: true }, 'user-c').message).toBe(
      'No answered questions.',
    );
  });

  it('fails for unknown topics, statuses and, with mine, unknown people', () => {
    expect(errorFrom(() => list({ slug: 'nope' })).code).toBe('NOT_FOUND');
    expect(errorFrom(() => list({ status: 'done' })).code).toBe('INVALID_INPUT');
    expect(errorFrom(() => list({ mine: true }, 'user-g')).code).toBe('INVALID_INPUT');
    expect(() => list({}, 'user-g')).not.toThrow();
  });

  it('shows broken questions instead of hiding them', () => {
    const ws = openAs(copyFixture('bad-workspace'), 'user-a');
    const { questions } = listQuestions(ws, { slug: 'good-topic' });
    expect(questions.find(({ id }) => id === 'Q-0008')).toMatchObject({
      status: 'open',
      asked_by: 'user-b',
      asked_at: null,
      age_days: null,
      has_problems: true,
      text: 'When did I ask this?',
    });
  });
});

describe('acknowledgeQuestion', () => {
  const file = 'questions/kafka-consumer-lag/Q-0006.md';

  it('changes only the status', () => {
    const root = copyFixture('workspace');
    const before = read(root, file);
    const result = acknowledgeQuestion(openAs(root, 'user-d'), { id: 'Q-0006' });
    expect(result).toEqual({
      message: 'Acknowledged Q-0006. @user-f sees it after the next sync.',
      id: 'Q-0006',
      topic: 'kafka-consumer-lag',
      status: 'acknowledged',
      path: file,
      warnings: [],
    });
    expect(read(root, file)).toBe(before.replace('status: open', 'status: acknowledged'));
  });

  it('is harmless to repeat', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-d');
    acknowledgeQuestion(ws, { id: 'Q-0006' });
    const once = read(root, file);
    expect(acknowledgeQuestion(ws, { id: 'Q-0006' }).message).toContain('already acknowledged');
    expect(read(root, file)).toBe(once);
  });

  it.each(['Q-0006', 'q-0006', 'Q-6', '6', ' 0006 '])('accepts the id %j', (id) => {
    const ws = openAs(copyFixture('workspace'), 'user-d');
    expect(acknowledgeQuestion(ws, { id }).id).toBe('Q-0006');
  });

  it('is for the owner and co-owners of the topic', () => {
    const root = copyFixture('workspace');
    const before = read(root, file);
    const error = errorFrom(() => acknowledgeQuestion(openAs(root, 'user-f'), { id: 'Q-0006' }));
    expect(error.code).toBe('NOT_OWNER'); // not even the person who asked
    expect(error.message).toBe(
      'Only @user-d can acknowledge questions on "kafka-consumer-lag", and you are @user-f.',
    );
    expect(read(root, file)).toBe(before);
    expect(() => acknowledgeQuestion(openAs(root, 'user-c'), { id: 'Q-0004' })).not.toThrow();
  });

  it.each([
    ['Q-0007', 'already answered in "Findings"'],
    ['Q-0010', 'already closed'],
  ])('refuses %s: %s', (id, reason) => {
    const user = id === 'Q-0007' ? 'user-d' : 'user-b';
    const error = errorFrom(() =>
      acknowledgeQuestion(openAs(copyFixture('workspace'), user), { id }),
    );
    expect(error).toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining(reason),
    });
  });

  it.each([
    ['Q-9999', 'NOT_FOUND'],
    ['nonsense', 'INVALID_INPUT'],
    ['', 'INVALID_INPUT'],
    ['../Q-0006', 'INVALID_INPUT'],
  ])('rejects %j with %s', (id, code) => {
    const ws = openAs(copyFixture('workspace'), 'user-d');
    expect(errorFrom(() => acknowledgeQuestion(ws, { id })).code).toBe(code);
  });

  it('refuses questions it cannot place or parse', () => {
    const ws = openAs(copyFixture('bad-workspace'), 'user-a');
    expect(errorFrom(() => acknowledgeQuestion(ws, { id: 'Q-0006' })).code).toBe('NOT_FOUND'); // no topic
    expect(errorFrom(() => acknowledgeQuestion(ws, { id: 'Q-0008' })).message).toContain(
      'lore lint',
    );
  });
});

describe('resolveQuestion', () => {
  const file = 'questions/kafka-consumer-lag/Q-0006.md';
  const resolve = (root: string, input: object, user = 'user-d') =>
    resolveQuestion(openAs(root, user), { id: 'Q-0006', ...input } as never);

  it('answered: records where and when, and nothing else', () => {
    const root = copyFixture('workspace');
    const before = read(root, file);
    const result = resolve(root, { status: 'answered', answered_in: 'Findings' });
    expect(result).toMatchObject({
      message: 'Resolved Q-0006: answered in "Findings". @user-f sees it after the next sync.',
      status: 'answered',
      warnings: [],
    });
    expect(read(root, file)).toBe(
      before
        .replace('status: open', 'status: answered')
        .replace('answered_in: null', 'answered_in: Findings')
        .replace('answered_at: null', 'answered_at: 2026-11-25T10:00:00+00:00'),
    );
    expect(lintWorkspace(openAs(root, 'user-d')).errors).toBe(0);
  });

  it.each([
    'Findings',
    'findings',
    '#findings',
    'TL;DR',
    'Findings, 2026-11-25',
    ' Open  Questions ',
  ])('accepts the reference %j', (answered_in) => {
    const root = copyFixture('workspace');
    expect(() => resolve(root, { status: 'answered', answered_in })).not.toThrow();
  });

  it('accepts the heading of a finding', () => {
    const root = copyFixture('workspace');
    const input = {
      id: 'Q-0005',
      status: 'answered' as const,
      answered_in: 'Asset lineage is built in to Dagster and an add-on in Airflow',
    };
    const path = join(root, 'questions/airflow-vs-dagster/Q-0005.md');
    writeFileSync(path, readFileSync(path, 'utf8').replace('status: answered', 'status: open'));
    expect(resolveQuestion(openAs(root, 'user-f'), input).status).toBe('answered');
  });

  it.each(['Catalogs', 'Find', '???', 'Findingsandmore'])(
    'refuses %j, which is no heading of the topic',
    (answered_in) => {
      const root = copyFixture('workspace');
      const before = read(root, file);
      const error = errorFrom(() => resolve(root, { status: 'answered', answered_in }));
      expect(error.code).toBe('INVALID_INPUT');
      expect(error.message).toContain('@user-f could not find the answer');
      expect(error.message).toContain('TL;DR, Findings, Open Questions');
      expect(read(root, file)).toBe(before);
    },
  );

  it('wontfix: adds the reason below the question', () => {
    const root = copyFixture('workspace');
    const before = read(root, file);
    const result = resolve(root, { status: 'wontfix', reason: 'Handled by the\nplatform team.' });
    expect(result.message).toBe(
      'Closed Q-0006 without an answer. @user-f sees it after the next sync.',
    );
    expect(read(root, file)).toBe(
      `${before.replace('status: open', 'status: wontfix')}\nWon't fix (2026-11-25, @user-d): Handled by the platform team.\n`,
    );
    expect(lintWorkspace(openAs(root, 'user-d')).errors).toBe(0);
  });

  it('works on acknowledged questions and removes them from what is pending', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-d');
    resolveQuestion(ws, { id: 'Q-0011', status: 'answered', answered_in: 'Findings' });
    expect(readTopic(ws, { slug: 'passkey-authentication' })).toMatchObject({
      open_questions: 1,
      questions: { open: 1, acknowledged: 0, answered: 1, wontfix: 0 },
    });
  });

  it.each([
    [{ status: 'answered' }, 'answered_in is required'],
    [{ status: 'answered', answered_in: ' ' }, 'answered_in is required'],
    [
      { status: 'answered', answered_in: 'Findings', reason: 'x' },
      'reason only applies to wontfix',
    ],
    [{ status: 'wontfix' }, 'reason is required'],
    [{ status: 'wontfix', reason: 'x', answered_in: 'Findings' }, 'answered_in only applies'],
    [{ status: 'open' }, 'must be one of: answered, wontfix'],
  ])('rejects %j: %s', (input, message) => {
    const error = errorFrom(() => resolve(copyFixture('workspace'), input));
    expect(error).toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining(message),
    });
  });

  it('is for owners, once', () => {
    const root = copyFixture('workspace');
    const answer = { status: 'answered', answered_in: 'Findings' };
    expect(errorFrom(() => resolve(root, answer, 'user-a')).code).toBe('NOT_OWNER');
    resolve(root, answer);
    expect(errorFrom(() => resolve(root, answer)).message).toContain('already answered');
    expect(errorFrom(() => resolve(root, { status: 'wontfix', reason: 'x' })).message).toContain(
      'already answered',
    );
  });
});

describe('readTopic', () => {
  it('merges the questions that are waiting, most pressing first', () => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    const { pending_questions, body } = readTopic(ws, { slug: 'bigquery-cost-optimization' });
    expect(ids(pending_questions)).toEqual(['Q-0002', 'Q-0001']);
    expect(body).not.toContain('Which five tables');
    expect(readTopic(ws, { slug: 'bigquery-slot-reservations' }).pending_questions).toEqual([]);
  });
});

describe('getMyAttention', () => {
  const attention = (user: string) => getMyAttention(openAs(copyFixture('workspace'), user));

  it('gathers pending questions and stale topics of the caller', () => {
    const result = attention('user-d');
    expect(result).toMatchObject({
      message: 'Waiting for you: 3 new questions, 1 acknowledged question, 1 stale topic.',
      user: 'user-d',
      suggestions: [],
    });
    expect(ids(result.pending_questions)).toEqual(['Q-0006', 'Q-0011', 'Q-0008', 'Q-0012']);
    expect(result.pending_questions[0]).toMatchObject({
      topic: 'kafka-consumer-lag',
      topic_title: 'Kafka consumer lag',
    });
    expect(result.stale_topics.map(({ slug }) => slug)).toEqual(['redis-caching-patterns']);
  });

  it('includes co-owned topics, and lists the longest unreviewed first', () => {
    const result = attention('user-c');
    expect(ids(result.pending_questions)).toEqual(['Q-0004']);
    expect(result.stale_topics.map(({ slug }) => slug)).toEqual([
      'parquet-file-sizing',
      'github-actions-self-hosted-runners',
    ]);
  });

  it('says so when nothing is waiting', () => {
    const root = copyFixture('workspace');
    const config = join(root, 'lore.config.yaml');
    const text = readFileSync(config, 'utf8');
    writeFileSync(config, text.replace('members:', 'members:\n  - handle: new\n    name: New'));
    expect(getMyAttention(openAs(root, 'new'))).toEqual({
      message: 'Nothing needs you right now.',
      user: 'new',
      pending_questions: [],
      stale_topics: [],
      suggestions: [],
    });
  });

  it('needs to know who is asking', () => {
    expect(errorFrom(() => attention('user-g')).code).toBe('INVALID_INPUT');
  });
});

describe('reviewTopic', () => {
  it('records the date, logs it, and clears a topic from attention', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-d');
    const before = read(root, 'topics/redis-caching-patterns.md');
    expect(reviewTopic(ws, { slug: 'redis-caching-patterns' })).toEqual({
      message: 'Marked topics/redis-caching-patterns.md as reviewed today.',
      slug: 'redis-caching-patterns',
      path: 'topics/redis-caching-patterns.md',
      reviewed: '2026-11-25',
      status: 'stable',
      warnings: [],
    });
    expect(read(root, 'topics/redis-caching-patterns.md')).toBe(
      before
        .replace('reviewed: 2026-04-30', 'reviewed: 2026-11-25')
        .replace('updated: 2026-04-30', 'updated: 2026-11-25')
        .replace(
          '## Changelog\n\n',
          '## Changelog\n\n- 2026-11-25 — @user-d confirmed this is still accurate\n',
        ),
    );
    expect(getMyAttention(ws).stale_topics).toEqual([]);
  });

  it('lifts a stored "stale" status, and leaves others alone', () => {
    const root = copyFixture('workspace');
    const stale = reviewTopic(openAs(root, 'user-c'), {
      slug: 'github-actions-self-hosted-runners',
    });
    expect(stale.status).toBe('active');
    const archived = reviewTopic(openAs(root, 'user-e'), { slug: 'onboarding-email-experiments' });
    expect(archived.status).toBe('archived');
  });

  it('adds the field when a topic was never reviewed', () => {
    const root = copyFixture('workspace');
    reviewTopic(openAs(root, 'user-e'), { slug: 'soc2-evidence-collection' });
    const { data } = parseMarkdown(read(root, 'topics/soc2-evidence-collection.md'));
    expect(data.reviewed).toBe('2026-11-25');
  });

  it('is for owners', () => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    expect(errorFrom(() => reviewTopic(ws, { slug: 'redis-caching-patterns' })).code).toBe(
      'NOT_OWNER',
    );
    expect(errorFrom(() => reviewTopic(ws, { slug: 'nope' })).code).toBe('NOT_FOUND');
  });
});

describe('whoAmI', () => {
  it('shows the resolved member', () => {
    expect(whoAmI(openAs(copyFixture('workspace'), 'User-C'))).toEqual({
      message: 'You are @user-c (User C).',
      handle: 'user-c',
      name: 'User C',
      email: 'user-c@example.com',
    });
  });
});
