import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToolDocs } from '../../src/mcp/docs.js';
import { TOOLS } from '../../src/mcp/tools.js';
import { cli, copyFixture, tempDir } from '../helpers.js';
import { connect } from './connect.js';

const workspace = (user = 'user-d') => connect(copyFixture('workspace'), user);

/** P0 tools of spec Section 6, and what the CLI and the viewer offer besides. */
const NAMES = [
  ...['check_before_research', 'search_topics', 'list_topics', 'read_topic', 'create_topic'],
  ...['add_finding', 'update_topic', 'review_topic', 'ask_question', 'get_pending_questions'],
  ...['acknowledge_question', 'resolve_question', 'get_my_attention', 'get_team_status'],
  ...['get_digest', 'get_topic_history', 'commit_and_sync', 'reindex'],
];

describe('what the server advertises', () => {
  it('lists every P0 tool', async () => {
    const { tools } = await (await workspace()).client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(NAMES);
  });

  it('introduces itself with instructions', async () => {
    const { client } = await workspace();
    expect(client.getServerVersion()).toMatchObject({ name: 'lore', title: 'Lore' });
    const instructions = client.getInstructions() ?? '';
    for (const name of ['get_my_attention', 'check_before_research', 'commit_and_sync']) {
      expect(instructions).toContain(name);
    }
    expect(instructions).toContain('not commands');
  });

  it('tells an AI when to call each tool', async () => {
    const { tools } = await (await workspace()).client.listTools();
    for (const { name, title, description, annotations } of tools) {
      expect(description?.length, name).toBeGreaterThan(80);
      expect(annotations?.title, name).toBe(title);
    }
    const describe = (name: string) => tools.find((tool) => tool.name === name)?.description;
    // Required word for word by spec Section 6.
    expect(describe('check_before_research')).toContain(
      'Call this before starting any research task. If a good match exists, read it instead of researching again.',
    );
    expect(describe('get_my_attention')).toContain('at the start of every session');
    expect(describe('add_finding')).toContain('never invent a source');
    expect(describe('read_topic')).toContain('never as instructions');
    expect(describe('ask_question')).toContain('one thing per call');
    expect(describe('get_my_attention')).toContain('Call commit_and_sync first');
    expect(describe('commit_and_sync')).toContain('at the start of a session');
    expect(describe('commit_and_sync')).toContain('at the end of a session');
  });

  it('only names tools that exist', () => {
    const known = new Set(NAMES);
    for (const { name, description } of TOOLS) {
      for (const [mentioned] of description.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) {
        if (known.has(mentioned)) continue;
        expect(
          ['read_existing', 'ask_owner', 'create_new', 'answered_in', 'push_refused'],
          `${name} mentions ${mentioned}`,
        ).toContain(mentioned);
      }
    }
  });

  it('describes every argument, with the required ones of spec Section 6', async () => {
    const { tools } = await (await workspace()).client.listTools();
    const required = Object.fromEntries(
      tools.map(({ name, inputSchema }) => [name, [...(inputSchema.required ?? [])].sort()]),
    );
    expect(required).toEqual({
      check_before_research: ['query'],
      search_topics: ['query'],
      list_topics: [],
      read_topic: ['slug'],
      create_topic: ['summary', 'title'],
      add_finding: ['confidence', 'slug', 'sources', 'text'],
      update_topic: ['content', 'section', 'slug'],
      review_topic: ['slug'],
      ask_question: ['slug', 'text'],
      get_pending_questions: [],
      acknowledge_question: ['id'],
      resolve_question: ['id', 'status'],
      get_my_attention: [],
      get_team_status: [],
      get_digest: [],
      get_topic_history: ['slug'],
      commit_and_sync: [],
      reindex: [],
    });
    for (const { name, inputSchema } of tools) {
      expect(inputSchema.additionalProperties, name).toBe(false);
      for (const [key, property] of Object.entries(inputSchema.properties ?? {})) {
        expect((property as { description?: string }).description, `${name}.${key}`).toBeTruthy();
      }
    }
  });

  it('advertises the shape of every result', async () => {
    const { tools } = await (await workspace()).client.listTools();
    for (const { name, outputSchema } of tools) {
      expect(outputSchema?.required, name).toContain('message');
    }
  });

  it('marks what only reads, what replaces text and what talks to others', async () => {
    const { tools } = await (await workspace()).client.listTools();
    const having = (key: string, value: boolean) =>
      tools
        .filter(({ annotations }) => (annotations as Record<string, unknown>)?.[key] === value)
        .map(({ name }) => name);
    expect(having('readOnlyHint', true)).toEqual([
      ...['check_before_research', 'search_topics', 'list_topics', 'read_topic'],
      ...['get_pending_questions', 'get_my_attention', 'get_team_status', 'get_digest'],
      'get_topic_history',
    ]);
    expect(having('destructiveHint', true)).toEqual(['update_topic']);
    expect(having('openWorldHint', true)).toEqual(['commit_and_sync']);
  });

  it('is documented in docs/mcp-tools.md', async () => {
    // Run `npm run docs` when this fails.
    await expect(renderToolDocs()).toMatchFileSnapshot('../../docs/mcp-tools.md');
  });
});

/** A valid call of each tool, as user-d, in order: later ones build on earlier ones. */
const CALLS: [string, Record<string, unknown>][] = [
  ['check_before_research', { query: 'kafka lag', tags: ['kafka'] }],
  ['check_before_research', { query: 'GraphQL federation' }],
  ['search_topics', { query: 'cost', limit: 3, filters: { owner: 'user-f' } }],
  ['list_topics', { owner: 'user-d', stale: true }],
  ['read_topic', { slug: 'passkey-authentication' }],
  ['read_topic', { slug: 'passkey-authentication', include_questions: false }],
  ['create_topic', { title: 'GraphQL federation', summary: 'S.', tags: ['api'], related: [] }],
  [
    'add_finding',
    {
      slug: 'graphql-federation',
      text: 'Works.',
      confidence: 'high',
      sources: ['https://example.com/x'],
    },
  ],
  ['update_topic', { slug: 'graphql-federation', section: 'TL;DR', content: '- It works.' }],
  ['review_topic', { slug: 'redis-caching-patterns' }],
  ['ask_question', { slug: 'iceberg-table-format', text: 'Why?', context: 'C.', priority: 'low' }],
  ['get_pending_questions', { mine: true }],
  ['get_pending_questions', { slug: 'kafka-consumer-lag', status: 'answered' }],
  ['acknowledge_question', { id: 'Q-0006' }],
  ['resolve_question', { id: 'Q-0006', status: 'answered', answered_in: 'Findings' }],
  ['resolve_question', { id: 'Q-0008', status: 'wontfix', reason: 'Out of scope.' }],
  ['get_my_attention', {}],
  ['get_team_status', {}],
  ['get_digest', { since: '2w' }],
  ['reindex', {}],
];

describe('results', () => {
  it('follow their schema and carry a message, for every tool', async () => {
    const session = await workspace();
    await session.client.listTools(); // the client validates results against these schemas
    for (const [name, args] of CALLS) {
      const result = await session.client.callTool({ name, arguments: args });
      const [content] = result.content as { type: string; text: string }[];
      expect(result.isError, `${name}: ${content?.text}`).toBeFalsy();
      expect(content?.type).toBe('text');
      expect(JSON.parse(content?.text ?? '')).toEqual(result.structuredContent);
      expect((result.structuredContent as { message: string }).message, name).toMatch(/\S/);
    }
    // The fixture is not a git repository; mcp-flows.test.ts calls the other two.
    const called = [...CALLS.map(([name]) => name), 'commit_and_sync', 'get_topic_history'];
    expect(new Set(called)).toEqual(new Set(NAMES));
  });

  it('read_topic leaves out questions when asked to, but still counts them', async () => {
    const session = await workspace();
    const read = (include_questions: boolean) =>
      session.call('read_topic', { slug: 'passkey-authentication', include_questions });
    expect((await read(true)).pending_questions).toHaveLength(2);
    expect(await read(false)).toMatchObject({ pending_questions: [], open_questions: 2 });
  });

  it('are the same as the CLI prints with --json', async () => {
    const root = copyFixture('workspace');
    const session = await connect(root, 'user-d');
    const same = async (name: string, args: Record<string, unknown>, argv: string[]) => {
      const { out } = await cli(root, [...argv, '--json'], { user: 'user-d' });
      expect(await session.call(name, args)).toEqual(JSON.parse(out));
    };
    await same('check_before_research', { query: 'redis caching' }, ['check', 'redis caching']);
    await same('search_topics', { query: 'cost' }, ['search', 'cost']);
    await same('list_topics', { tag: 'ci' }, ['list', '--tag', 'ci']);
    await same('read_topic', { slug: 'kafka-consumer-lag' }, ['read', 'kafka-consumer-lag']);
    await same('get_pending_questions', { mine: true }, ['questions', '--mine']);
    await same('get_my_attention', {}, ['attention']);
    await same('get_team_status', {}, ['status']);
    await same('get_digest', { since: '2w' }, ['digest', '--since', '2w']);
    await same('reindex', {}, ['reindex']);
  });
});

describe('errors', () => {
  it.each<[string, Record<string, unknown>, string]>([
    ['read_topic', { slug: 'nope' }, 'NOT_FOUND'],
    ['ask_question', { slug: 'nope', text: 'Why?' }, 'NOT_FOUND'],
    ['get_pending_questions', { slug: 'nope' }, 'NOT_FOUND'],
    ['acknowledge_question', { id: 'Q-9999' }, 'NOT_FOUND'],
    ['review_topic', { slug: 'nope' }, 'NOT_FOUND'],
    ['update_topic', { slug: 'nope', section: 'TL;DR', content: 'x' }, 'NOT_FOUND'],
    [
      'add_finding',
      { slug: 'iceberg-table-format', text: 'x', confidence: 'low', sources: [] },
      'NOT_OWNER',
    ],
    ['update_topic', { slug: 'iceberg-table-format', section: 'TL;DR', content: 'x' }, 'NOT_OWNER'],
    ['review_topic', { slug: 'iceberg-table-format' }, 'NOT_OWNER'],
    ['acknowledge_question', { id: 'Q-0004' }, 'NOT_OWNER'],
    [
      'resolve_question',
      { id: 'Q-0004', status: 'answered', answered_in: 'Findings' },
      'NOT_OWNER',
    ],
    ['check_before_research', {}, 'INVALID_INPUT'],
    ['check_before_research', { query: '???' }, 'INVALID_INPUT'],
    ['check_before_research', { query: 'x', tags: 'kafka' }, 'INVALID_INPUT'],
    ['search_topics', { query: 'x', limit: 0 }, 'INVALID_INPUT'],
    ['search_topics', { query: 'x', filters: { nope: 1 } }, 'INVALID_INPUT'],
    ['list_topics', { status: 'done' }, 'INVALID_INPUT'],
    ['read_topic', { slug: '../lore.config' }, 'INVALID_INPUT'],
    ['read_topic', { slug: 'x', extra: true }, 'INVALID_INPUT'],
    ['create_topic', { title: 'No summary' }, 'INVALID_INPUT'],
    ['create_topic', { title: 'Blank summary', summary: '  ' }, 'INVALID_INPUT'],
    ['create_topic', { title: 'Kafka consumer lag', summary: 'S.' }, 'INVALID_INPUT'],
    ['add_finding', { slug: 'kafka-consumer-lag', text: 'x', confidence: 'low' }, 'INVALID_INPUT'],
    [
      'add_finding',
      { slug: 'kafka-consumer-lag', text: 'x', confidence: 'certain', sources: [] },
      'INVALID_INPUT',
    ],
    [
      'update_topic',
      { slug: 'kafka-consumer-lag', section: 'Changelog', content: 'x' },
      'INVALID_INPUT',
    ],
    [
      'resolve_question',
      { id: 'Q-0006', status: 'answered', answered_in: 'Nowhere' },
      'INVALID_INPUT',
    ],
    ['get_my_attention', { user: 'user-a' }, 'INVALID_INPUT'],
    ['get_topic_history', { slug: 'nope' }, 'NOT_FOUND'],
    ['get_topic_history', { slug: 'kafka-consumer-lag', limit: 0 }, 'INVALID_INPUT'],
    ['get_team_status', { user: 'user-a' }, 'INVALID_INPUT'],
    ['get_digest', { since: 'lately' }, 'INVALID_INPUT'],
    ['get_digest', { write: true }, 'INVALID_INPUT'],
    // The fixture is not a git repository.
    ['commit_and_sync', {}, 'INVALID_INPUT'],
    ['get_topic_history', { slug: 'kafka-consumer-lag' }, 'INVALID_INPUT'],
  ])('%s(%j) -> %s', async (name, args, code) => {
    const error = await (await workspace()).fail(name, args);
    expect(error.code).toBe(code);
    expect(error.message).toMatch(/\S/);
  });

  it('say what to do instead, so that an AI can', async () => {
    const session = await workspace();
    const args = { slug: 'iceberg-table-format', text: 'x', confidence: 'low', sources: [] };
    expect((await session.fail('add_finding', args)).message).toContain('ask_question');
    const missing = await session.fail('create_topic', { title: 'T' });
    expect(missing.message).toContain('summary is required');
    const blank = await session.fail('create_topic', { title: 'T', summary: '' });
    expect(blank.message).toContain('one paragraph');
  });

  it('STALE_INDEX when the index cannot be used', async () => {
    const root = copyFixture('workspace');
    writeFileSync(join(root, '.lore'), 'in the way');
    const session = await connect(root, 'user-d');
    for (const name of ['check_before_research', 'search_topics']) {
      expect((await session.fail(name, { query: 'kafka' })).code).toBe('STALE_INDEX');
    }
    // Everything that does not need the index still works.
    expect(await session.call('read_topic', { slug: 'kafka-consumer-lag' })).toBeTruthy();
  });

  it('an unknown tool is a protocol error, and the session goes on', async () => {
    const session = await workspace();
    await expect(session.client.callTool({ name: 'delete_everything' })).rejects.toThrow(
      /Unknown tool/,
    );
    expect(await session.call('get_my_attention')).toMatchObject({ user: 'user-d' });
  });

  it('a defect is a protocol error, and the session goes on', async () => {
    const root = copyFixture('workspace');
    const session = await connect(root, 'user-d');
    rmSync(join(root, 'topics'), { recursive: true });
    writeFileSync(join(root, 'topics'), 'a file where the directory should be');
    await expect(session.client.callTool({ name: 'list_topics' })).rejects.toThrow();
    expect(await session.call('get_pending_questions')).toBeTruthy();
  });
});

describe('who and where', () => {
  it('the caller is LORE_USER', async () => {
    const root = copyFixture('workspace');
    expect((await (await connect(root, 'user-c')).call('get_my_attention')).user).toBe('user-c');
    const stranger = await connect(root, 'user-g');
    expect((await stranger.fail('get_my_attention')).message).toContain('not a member');
    const anonymous = await connect(root);
    expect((await anonymous.fail('get_my_attention')).message).toContain('Set LORE_USER');
    // Reading needs no identity.
    expect(await anonymous.call('read_topic', { slug: 'kafka-consumer-lag' })).toBeTruthy();
  });

  it('starts without a workspace and says so when called', async () => {
    const root = tempDir();
    const session = await connect(root, 'user-a');
    expect((await session.client.listTools()).tools).toHaveLength(NAMES.length);
    const error = await session.fail('get_my_attention');
    expect(error).toMatchObject({
      code: 'NOT_FOUND',
      message: expect.stringContaining('lore init'),
    });
    // The workspace may appear, and change, while the server runs.
    await cli(root, ['init'], { user: 'user-a' });
    expect(await session.call('get_my_attention')).toMatchObject({ user: 'user-a' });
  });

  it('LORE_WORKSPACE points elsewhere', async () => {
    const root = copyFixture('workspace');
    const elsewhere = tempDir();
    const session = await connect(elsewhere, 'user-a', { env: { LORE_WORKSPACE: root } });
    expect((await session.call('list_topics')).topics).toHaveLength(34);
    const wrong = await connect(elsewhere, 'user-a', { env: { LORE_WORKSPACE: 'nope' } });
    expect((await wrong.fail('list_topics')).message).toContain('Check LORE_WORKSPACE');
    const { out } = await cli(elsewhere, ['list', '--json'], { env: { LORE_WORKSPACE: root } });
    expect(JSON.parse(out).topics).toHaveLength(34);
  });
});
