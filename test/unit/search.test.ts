import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addFinding,
  type CheckResult,
  checkBeforeResearch,
  createTopic,
  reindex,
  searchTopics,
  type Workspace,
} from '../../src/core/index.js';
import { searchTerms } from '../../src/core/terms.js';
import { type CheckInput, LoreError, type SearchTopicsInput } from '../../src/schemas/index.js';
import { copyFixture, FIXTURES, openAs, tempDir } from '../helpers.js';

interface Query {
  query: string;
  topic: string | null;
  recommendation: CheckResult['recommendation'];
}

const { dev, holdout, validation } = JSON.parse(
  readFileSync(join(FIXTURES, 'queries.json'), 'utf8'),
) as Record<'dev' | 'holdout' | 'validation', Query[]>;
const QUERIES = [...dev, ...holdout, ...validation];
const RESEARCHED = QUERIES.filter(({ topic }) => topic !== null);
const NOVEL = QUERIES.filter(({ topic }) => topic === null);

/**
 * Topics that exist but are worded too differently for word matching: "layout"
 * against "lay out", "big" against "sizing". They are still listed first. If one
 * of these starts to match, take it off the list.
 */
const KNOWN_MISSES = new Set([
  'pricing page layout of competitors',
  'replicate Postgres logically for a major version upgrade',
  'how big should parquet files be',
  'rebalancing pauses in Kafka consumer groups',
]);

/** One copy for all read-only tests: copying the workspace for every query would be slow. */
let workspace: Workspace;
beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), 'lore-search-'));
  cpSync(join(FIXTURES, 'workspace'), root, { recursive: true });
  workspace = openAs(root, 'user-a');
});
afterAll(() => rmSync(workspace.root, { recursive: true, force: true }));

const check = (input: CheckInput, ws = workspace) => checkBeforeResearch(ws, input);
const search = (input: SearchTopicsInput, ws = workspace) => searchTopics(ws, input);
const slugs = (input: SearchTopicsInput, ws = workspace) =>
  search(input, ws).results.map(({ slug }) => slug);

function setConfig(root: string, from: string, to: string): void {
  const path = join(root, 'lore.config.yaml');
  const text = readFileSync(path, 'utf8');
  expect(text).toContain(from);
  writeFileSync(path, text.replace(from, to));
}

function errorFrom(run: () => unknown): LoreError {
  try {
    run();
  } catch (error) {
    if (error instanceof LoreError) return error;
    throw error;
  }
  throw new Error('expected a LoreError');
}

describe('scripted queries: ranking', () => {
  it('there are enough of them', () => {
    expect(RESEARCHED.length).toBeGreaterThanOrEqual(10);
    expect(NOVEL.length).toBeGreaterThanOrEqual(10);
  });

  it.each(RESEARCHED)('search "$query" finds $topic first', ({ query, topic }) => {
    expect(slugs({ query })[0]).toBe(topic);
  });

  it.each(RESEARCHED)('check "$query" lists $topic first', ({ query, topic }) => {
    expect(check({ query }).matches[0]?.slug).toBe(topic);
  });
});

describe('scripted queries: recommendation', () => {
  it.each(RESEARCHED.filter(({ query }) => !KNOWN_MISSES.has(query)))(
    '"$query" -> $recommendation',
    ({ query, topic, recommendation }) => {
      expect(check({ query })).toMatchObject({ recommendation, topic });
    },
  );

  it.each(NOVEL)('"$query" -> create_new', ({ query }) => {
    const result = check({ query });
    expect(result).toMatchObject({ recommendation: 'create_new', topic: null });
    expect(result.matches.every(({ strong }) => !strong)).toBe(true);
  });

  it.each([...KNOWN_MISSES])('known miss: "%s" is listed first, but not as strong', (query) => {
    const result = check({ query });
    const expected = RESEARCHED.find((entry) => entry.query === query)?.topic;
    expect(result.recommendation).toBe('create_new');
    expect(result.matches[0]).toMatchObject({ slug: expected, strong: false });
    expect(result.message).toContain('The closest is');
  });
});

describe('the three recommendations', () => {
  it('read_existing: a strong match that is active or stable and fresh', () => {
    const result = check({ query: 'reduce BigQuery spend' });
    expect(result.recommendation).toBe('read_existing');
    expect(result.message).toBe(
      '"BigQuery cost optimization" by @user-a covers this (reviewed 2026-11-18). Read it instead of researching again.',
    );
    expect(check({ query: 'terraform state' }).matches[0]?.status).toBe('stable');
    expect(check({ query: 'terraform state' }).recommendation).toBe('read_existing');
  });

  it.each([
    ['past its review date', 'redis caching', 'is stale (reviewed 2026-04-30)', '@user-d'],
    ['marked stale', 'self-hosted runners', 'is stale (reviewed 2026-07-02)', '@user-c'],
    ['a draft', 'dbt semantic layer', 'is still a draft', '@user-b'],
    ['archived', 'onboarding email experiments', 'is archived', '@user-e'],
  ])('ask_owner: a strong match that is %s', (_, query, reason, owner) => {
    const result = check({ query });
    expect(result.recommendation).toBe('ask_owner');
    expect(result.topic).not.toBeNull();
    expect(result.message).toContain(reason);
    expect(result.message).toContain(`ask ${owner}`);
  });

  it('create_new: only weak matches, naming the closest', () => {
    const result = check({ query: 'Postgres vacuum tuning' });
    expect(result).toMatchObject({ recommendation: 'create_new', topic: null });
    expect(result.matches[0]?.slug).toBe('postgres-index-tuning');
    expect(result.message).toContain('The closest is "Postgres index tuning" by @user-d');
  });

  it('create_new: nothing at all', () => {
    expect(check({ query: 'GraphQL federation' })).toEqual({
      message: 'No one has researched this yet. Be the first.',
      query: 'GraphQL federation',
      recommendation: 'create_new',
      topic: null,
      matches: [],
    });
  });

  it('each match carries what the caller needs to decide', () => {
    expect(check({ query: 'kafka consumer lag' }).matches[0]).toEqual({
      slug: 'kafka-consumer-lag',
      title: 'Kafka consumer lag',
      owner: 'user-d',
      status: 'active',
      stale: false,
      reviewed: '2026-11-20',
      summary: expect.stringContaining('Why our Kafka consumers fall behind'),
      open_questions: 1,
      score: 1,
      strong: true,
    });
  });

  it('of equally good matches, prefers one that can be read as it is', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-a');
    const { path } = createTopic(ws, {
      title: 'Caching patterns in Redis',
      summary: 'Newer notes.',
    });
    const filler = Array.from({ length: 2000 }, (_, i) => `filler${i}`).join(' ');
    writeFileSync(join(root, path), `${readFileSync(join(root, path), 'utf8')}\n${filler}\n`);
    // The long new topic ranks lower as text, but the old one is stale.
    expect(slugs({ query: 'redis caching patterns' }, ws)[0]).toBe('redis-caching-patterns');
    const result = check({ query: 'redis caching patterns' }, ws);
    expect(result.matches.slice(0, 2).map(({ slug, score }) => [slug, score])).toEqual([
      ['caching-patterns-in-redis', 1],
      ['redis-caching-patterns', 1],
    ]);
    expect(result).toMatchObject({
      recommendation: 'read_existing',
      topic: 'caching-patterns-in-redis',
    });
  });

  it('is deterministic', () => {
    for (const query of ['cost', 'performance', 'data pipelines']) {
      expect(check({ query })).toEqual(check({ query }));
    }
  });
});

describe('configuration', () => {
  it('strong_match_threshold decides what is strong', () => {
    const root = copyFixture('workspace');
    const recommend = (query: string) => check({ query }, openAs(root, 'user-a')).recommendation;
    expect(recommend('Postgres vacuum tuning')).toBe('create_new'); // scores 0.57
    setConfig(root, 'strong_match_threshold: 0.65', 'strong_match_threshold: 0.57');
    expect(recommend('Postgres vacuum tuning')).toBe('read_existing');
    setConfig(root, 'strong_match_threshold: 0.57', 'strong_match_threshold: 1');
    expect(recommend('reduce BigQuery spend')).toBe('create_new'); // scores 0.95
    expect(recommend('kafka consumer lag')).toBe('read_existing'); // scores 1
  });

  it('max_results limits the matches', () => {
    const root = copyFixture('workspace');
    const count = () => check({ query: 'cost' }, openAs(root, 'user-a')).matches.length;
    expect(count()).toBe(5);
    setConfig(root, 'max_results: 5', 'max_results: 2');
    expect(count()).toBe(2);
  });

  it('stale_after_days moves a topic between read_existing and ask_owner', () => {
    const root = copyFixture('workspace');
    setConfig(root, 'stale_after_days: 60', 'stale_after_days: 400');
    const result = check({ query: 'redis caching' }, openAs(root, 'user-a'));
    expect(result.recommendation).toBe('read_existing');
  });
});

describe('tags', () => {
  it('order equally good matches', () => {
    const top = (tags: string[]) => check({ query: 'cost', tags }).matches[0]?.slug;
    expect(check({ query: 'cost' }).matches.filter(({ score }) => score === 1).length).toBe(5);
    expect(top(['LLM'])).toBe('llm-prompt-caching');
    expect(top(['FINOPS'])).toBe('kubernetes-cost-visibility');
    expect(top(['snowflake'])).toBe('snowflake-warehouse-sizing');
  });

  it('never change a score, so they cannot make a weak match strong', () => {
    for (const { query } of QUERIES) {
      const scores = (tags: string[]) =>
        new Map(check({ query, tags }).matches.map(({ slug, score }) => [slug, score]));
      const plain = scores([]);
      for (const [slug, score] of scores(['cost', 'performance', 'postgres', 'ai'])) {
        expect(plain.get(slug) ?? score).toBe(score);
      }
    }
  });

  it('that nothing carries change nothing', () => {
    const query = 'reduce BigQuery spend';
    expect(check({ query, tags: ['nope'] }).matches).toEqual(check({ query }).matches);
  });
});

describe('a small workspace', () => {
  const alone = () => {
    const root = tempDir();
    mkdirSync(join(root, 'topics'));
    writeFileSync(
      join(root, 'lore.config.yaml'),
      'workspace: w\nmembers:\n  - handle: user-a\n    name: User A\n',
    );
    return openAs(root, 'user-a');
  };

  it('with no topics says to be the first', () => {
    const ws = alone();
    expect(check({ query: 'anything' }, ws).message).toContain('Be the first');
    expect(search({ query: 'anything' }, ws)).toMatchObject({
      results: [],
      message: 'No topics match.',
    });
  });

  it('with one topic scores it the same as in a large one', () => {
    const ws = alone();
    createTopic(ws, { title: 'BigQuery cost optimization', summary: 'Spend less.' });
    expect(check({ query: 'how do we lower our BigQuery costs' }, ws)).toMatchObject({
      recommendation: 'read_existing',
      matches: [{ score: 1 }],
    });
    expect(check({ query: 'BigQuery geospatial functions' }, ws).recommendation).toBe('create_new');
    expect(check({ query: 'office chairs' }, ws).matches).toEqual([]);
  });

  it('never matches the hints that every topic is created with', () => {
    const ws = alone();
    createTopic(ws, { title: 'Alpha', summary: 'Beta.' });
    for (const query of ['newcomer', 'rationale', 'investigated', 'retrieved']) {
      expect(slugs({ query }, ws)).toEqual([]);
    }
  });
});

describe('search', () => {
  it('returns summaries with a passage from that very topic', () => {
    const { results, message } = search({ query: 'cost', limit: 20 });
    expect(results.length).toBeGreaterThan(5);
    expect(message).toBe(`${results.length} matches`);
    for (const { path, snippet, summary } of results) {
      const file = readFileSync(join(workspace.root, path), 'utf8').replace(/\s+/g, ' ');
      const longest = snippet
        .split(/[^\p{L}\p{N} ]+/u)
        .map((part) => part.trim())
        .sort((a, b) => b.length - a.length)[0];
      expect(snippet).not.toBe('');
      expect(`${file} ${summary}`).toContain(longest);
    }
  });

  it('ranks a word in the title above the same word repeated in a body', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-a');
    const body = join(root, 'topics/iceberg-table-format.md');
    writeFileSync(body, `${readFileSync(body, 'utf8')}\n${'zebra '.repeat(20)}\n`);
    createTopic(ws, { title: 'Zebra', summary: 'S.' });
    expect(slugs({ query: 'zebra' }, ws)).toEqual(['zebra', 'iceberg-table-format']);
  });

  it('finds words in every field, and in other forms of the word', () => {
    expect(slugs({ query: 'visibility' })[0]).toBe('kubernetes-cost-visibility'); // title
    expect(slugs({ query: 'finops' })).toEqual(['kubernetes-cost-visibility']); // tag
    expect(slugs({ query: 'thrash' })).toContain('kubernetes-autoscaling'); // summary
    expect(slugs({ query: 'WAL' })).toContain('postgres-logical-replication'); // body
    expect(slugs({ query: 'consuming' })).toContain('kafka-consumer-lag');
    expect(slugs({ query: 'Optimizing' })).toContain('bigquery-cost-optimization');
  });

  it('ignores accents in both directions', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-a');
    createTopic(ws, { title: 'Café loyalty', summary: 'Señor.' });
    expect(slugs({ query: 'cafe' }, ws)).toEqual(['cafe-loyalty']);
    expect(slugs({ query: 'SEÑOR' }, ws)).toEqual(['cafe-loyalty']);
  });

  it('takes a limit', () => {
    expect(slugs({ query: 'cost', limit: 3 })).toHaveLength(3);
    expect(slugs({ query: 'cost', limit: 3 })).toEqual(slugs({ query: 'cost' }).slice(0, 3));
  });

  it('takes the same filters as list', () => {
    expect(slugs({ query: 'cost', filters: { owner: 'user-f' } }).sort()).toEqual([
      'airflow-vs-dagster',
      'kubernetes-cost-visibility',
      'snowflake-warehouse-sizing',
    ]);
    expect(slugs({ query: 'performance', filters: { stale: true } }).sort()).toEqual([
      'parquet-file-sizing',
      'redis-caching-patterns',
    ]);
    expect(slugs({ query: 'dbt', filters: { status: 'draft' } })).toEqual(['dbt-semantic-layer']);
    expect(slugs({ query: 'cost', filters: { tag: 'LLM' } })).toEqual(['llm-prompt-caching']);
    expect(slugs({ query: 'cost', filters: { owner: 'user-f', tag: 'kafka' } })).toEqual([]);
  });

  it('applies the limit after the filters', () => {
    const filters = { owner: 'user-f' };
    expect(slugs({ query: 'cost', filters, limit: 2 })).toEqual(
      slugs({ query: 'cost', filters }).slice(0, 2),
    );
  });

  it('still finds topics whose frontmatter is broken', () => {
    const ws = openAs(copyFixture('bad-workspace'), 'user-a');
    const [result] = search({ query: 'dropped by hand' }, ws).results;
    expect(result).toMatchObject({ slug: 'no-frontmatter', has_problems: true });
  });

  it('returns topics only, not questions', () => {
    expect(slugs({ query: 'resellers' })).toEqual(['usage-based-billing-models']);
    expect(slugs({ query: 'licence' })).toEqual(['ai-coding-assistant-rollout']);
    expect(slugs({ query: 'embedded browser' })).not.toContain('Q-0012');
  });
});

describe('queries people and AIs really type', () => {
  it.each([
    'title:kafka',
    '"kafka',
    'kafka"',
    'kafka* AND NOT lag',
    'NEAR(kafka lag)',
    '{title} : kafka',
    'kafka -consumer +lag ^x',
    "kafka'); DROP TABLE documents; --",
    'kafka\u0000lag',
    'kafka\n\nlag',
    '🚀 kafka 🚀',
  ])('%j is plain words, not query syntax', (query) => {
    expect(slugs({ query })).toContain('kafka-consumer-lag');
    expect(() => check({ query })).not.toThrow();
  });

  it.each(['', '   ', '???', '🚀', '--', 'x'.repeat(1001)])('%j is refused', (query) => {
    expect(errorFrom(() => search({ query })).code).toBe('INVALID_INPUT');
    expect(errorFrom(() => check({ query })).code).toBe('INVALID_INPUT');
  });

  it.each([{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { limit: Number.NaN }])(
    '%j is refused',
    (override) => {
      expect(errorFrom(() => search({ query: 'kafka', ...override })).code).toBe('INVALID_INPUT');
    },
  );

  it('a long question still finds its topic', () => {
    const query =
      'Please research how Kafka consumers fall behind, which lag metrics we should alert on, ' +
      'and how rebalancing and batch size settings change throughput for our team this year';
    expect(check({ query }).matches[0]?.slug).toBe('kafka-consumer-lag');
  });

  it('a query of nothing but common words is still searched', () => {
    expect(() => check({ query: 'how to' })).not.toThrow();
    expect(() => check({ query: 'C' })).not.toThrow();
  });

  it('other scripts do not fail', () => {
    for (const query of ['日本語の検索', 'поиск данных', 'लागत अनुकूलन', 'بحث']) {
      expect(check({ query }).recommendation).toBe('create_new');
    }
  });
});

describe('searchTerms', () => {
  it.each([
    ['How do we lower our BigQuery costs?', ['bigquery', 'costs']],
    ['find the best way to reduce on-demand spend', ['demand', 'spend']],
    // Claude Code asked exactly this about a topic titled "Vector database choice".
    ['vector database selection', ['vector', 'database']],
    ['options for choosing a queue', ['queue']],
    ['A/B tests, e.g. for e-mail', ['tests', 'mail']],
    ['Kafka vs Kafka', ['kafka']],
    ['2026 Q4 plan', ['2026', 'q4', 'plan']],
    ['how to', ['how', 'to']],
    ['C', ['c']],
    ['???', []],
  ])('%j -> %j', (query, terms) => {
    expect(searchTerms(query)).toEqual(terms);
  });

  it('is limited in length', () => {
    const query = Array.from({ length: 100 }, (_, i) => `word${i}`).join(' ');
    expect(searchTerms(query)).toHaveLength(24);
  });
});

describe('freshness', () => {
  const topic = (root: string) => join(root, 'topics/kafka-consumer-lag.md');

  it('sees edits made by hand, new files and deleted files without a reindex', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-a');
    expect(slugs({ query: 'zebra' }, ws)).toEqual([]);

    writeFileSync(topic(root), `${readFileSync(topic(root), 'utf8')}\nA zebra.\n`);
    expect(slugs({ query: 'zebra' }, ws)).toEqual(['kafka-consumer-lag']);

    const copy = readFileSync(topic(root), 'utf8').replace('slug: kafka-consumer-lag', 'slug: z');
    writeFileSync(join(root, 'topics/z.md'), copy);
    expect(slugs({ query: 'zebra' }, ws).sort()).toEqual(['kafka-consumer-lag', 'z']);

    rmSync(topic(root));
    expect(slugs({ query: 'zebra' }, ws)).toEqual(['z']);
  });

  it('sees a change that keeps both the size and the modification time', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-a');
    const base = readFileSync(topic(root), 'utf8');
    const instant = new Date(); // some file systems only record whole seconds
    for (const word of ['aaaa', 'bbbb', 'cccc']) {
      writeFileSync(topic(root), `${base}\n${word}\n`);
      utimesSync(topic(root), instant, instant);
      expect(slugs({ query: word }, ws)).toEqual(['kafka-consumer-lag']);
    }
    expect(slugs({ query: 'aaaa' }, ws)).toEqual([]);
  });

  it('sees what Lore itself just wrote', () => {
    const ws = openAs(copyFixture('workspace'), 'user-d');
    addFinding(ws, {
      slug: 'kafka-consumer-lag',
      text: 'Zebra partitions.',
      confidence: 'low',
      sources: ['https://example.com/z'],
    });
    expect(slugs({ query: 'zebra' }, ws)).toEqual(['kafka-consumer-lag']);
  });

  it('needs no reindex first, and gives the same answers after one', () => {
    const ws = openAs(copyFixture('workspace'), 'user-a');
    const before = search({ query: 'cost performance' }, ws);
    reindex(ws);
    expect(search({ query: 'cost performance' }, ws)).toEqual(before);
  });

  it('says STALE_INDEX rather than answering from an index it cannot update', () => {
    const root = copyFixture('workspace');
    writeFileSync(join(root, '.lore'), 'a file where the directory should be');
    const ws = openAs(root, 'user-a');
    for (const run of [() => search({ query: 'kafka' }, ws), () => check({ query: 'kafka' }, ws)]) {
      expect(errorFrom(run)).toMatchObject({
        code: 'STALE_INDEX',
        message: expect.stringContaining('lore reindex'),
      });
    }
  });
});
