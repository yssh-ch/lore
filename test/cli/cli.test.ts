import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeStyle, safe } from '../../src/cli/format.js';
import { runCli } from '../../src/cli/program.js';
import { cleanEnv, cli, copyFixture, now, tempDir } from '../helpers.js';

const FINDING = [
  'finding',
  'kafka-consumer-lag',
  'New.',
  '--confidence',
  'high',
  '--source',
  'https://example.com/new',
];

describe('help', () => {
  it('lists every command so far', async () => {
    const { code, out } = await cli(tempDir(), ['--help']);
    expect(code).toBe(0);
    const commands = [
      'init',
      'new',
      'search',
      'check',
      'read',
      'list',
      'finding',
      'lint',
      'reindex',
    ];
    for (const name of commands) {
      expect(out).toMatch(new RegExp(`^  ${name}\\b`, 'm'));
    }
  });

  it('fails on unknown commands and options', async () => {
    expect((await cli(tempDir(), ['nope'])).code).toBe(1);
    expect((await cli(tempDir(), ['list', '--nope'])).code).toBe(1);
  });
});

describe('human output', () => {
  it('list', async () => {
    const { out, code } = await cli(copyFixture('workspace'), ['list', '--owner', 'user-d']);
    expect(code).toBe(0);
    expect(out).toBe(
      [
        '●  change-data-capture-options   @user-d  active  2026-11-15',
        '●  kafka-consumer-lag            @user-d  active  2026-11-20  1 open',
        '●  passkey-authentication        @user-d  active  2026-11-21  2 open',
        '◆  postgres-index-tuning         @user-d  stable  2026-11-01',
        '●  postgres-logical-replication  @user-d  active  2026-11-16  1 open',
        '◐  redis-caching-patterns        @user-d  stale   2026-04-30',
        '6 topics',
        '',
      ].join('\n'),
    );
  });

  it('search', async () => {
    const { out, code } = await cli(copyFixture('workspace'), ['search', 'kafka lag']);
    expect(code).toBe(0);
    expect(out).toMatch(
      /^● {2}kafka-consumer-lag {2}@user-d {2}active {2}2026-11-20 {2}1 open\n {3}Kafka consumer lag\n {3}\S.*time lag.*\n1 match\n$/,
    );
  });

  it('search takes a limit and filters', async () => {
    const root = copyFixture('workspace');
    const argv = ['search', 'cost', '--owner', '@user-f', '--status', 'active', '--limit', '1'];
    const { out } = await cli(root, argv);
    expect(out).toContain('kubernetes-cost-visibility');
    expect(out).toContain('1 match\n');
    expect((await cli(root, ['search', 'zebra'])).out).toBe('No topics match.\n');
    expect((await cli(root, ['search', 'cost', '--limit', 'ten'])).err).toContain('whole number');
  });

  it('check', async () => {
    const root = copyFixture('workspace');
    expect((await cli(root, ['check', 'redis caching'])).out).toBe(
      [
        'ask_owner  "Redis caching patterns" by @user-d covers this but is stale (reviewed 2026-04-30). Read it, then ask @user-d to refresh it.',
        'Next: lore read redis-caching-patterns',
        '',
        '◐  redis-caching-patterns  @user-d  stale   2026-04-30  score 1.00',
        '◆  github-actions-caching  @user-c  stable  2026-10-28  score 0.40',
        '●  llm-prompt-caching      @user-b  active  2026-11-22  score 0.40',
        '',
      ].join('\n'),
    );
    expect((await cli(root, ['check', 'GraphQL federation'])).out).toBe(
      'create_new  No one has researched this yet. Be the first.\n',
    );
    const tagged = await cli(root, ['check', 'cost', '--tags', 'x, kubernetes', '--json']);
    expect(JSON.parse(tagged.out)).toMatchObject({ topic: 'kubernetes-cost-visibility' });
  });

  it('read', async () => {
    const { out } = await cli(copyFixture('workspace'), ['read', 'dbt-incremental-models']);
    expect(out.split('\n').slice(0, 7)).toEqual([
      'dbt incremental models',
      '● active · @user-b · co-owners @user-c · reviewed 2026-11-12 · 1 open question',
      expect.stringMatching(/^Incremental strategies in dbt/),
      'tags: dbt, modeling, performance',
      'related: bigquery-materialized-views, dbt-semantic-layer',
      '',
      '## TL;DR',
    ]);
  });

  it('read points out broken frontmatter', async () => {
    const { out, code } = await cli(copyFixture('bad-workspace'), ['read', 'missing-fields']);
    expect(code).toBe(0);
    expect(out).toContain('! frontmatter: owner is required');
  });

  it('read ends with the open questions from teammates', async () => {
    const root = copyFixture('workspace');
    const { out } = await cli(root, ['read', 'bigquery-cost-optimization']);
    expect(out.split('\n').slice(-8)).toEqual([
      'Open questions from teammates',
      '  ? Q-0002  @user-e, 5 days ago, high priority',
      '    Which five tables did you apply the partition filter to? Finance wants to repeat this.',
      '  ? Q-0001  @user-b, 6 days ago',
      '    Does this still hold if we move to editions pricing instead of on-demand?',
      '',
      '    Context: we are evaluating a switch next quarter.',
      '',
    ]);
    expect((await cli(root, ['read', 'iceberg-table-format'])).out).not.toContain('teammates');
  });

  it('whoami', async () => {
    const { out } = await cli(copyFixture('workspace'), ['whoami'], { user: 'user-c' });
    expect(out).toBe('You are @user-c (User C).\n');
  });

  it('ask, ack, resolve and review report one line each', async () => {
    const root = copyFixture('workspace');
    const run = async (user: string, ...argv: string[]) => (await cli(root, argv, { user })).out;
    expect(
      await run(
        'user-e',
        'ask',
        'iceberg-table-format',
        'Why?',
        '--context',
        'X',
        '--priority',
        'low',
      ),
    ).toBe('Asked Q-0017 on "Iceberg table format". @user-c sees it after the next sync.\n');
    expect(await run('user-c', 'ack', '17')).toBe(
      'Acknowledged Q-0017. @user-e sees it after the next sync.\n',
    );
    expect(await run('user-c', 'resolve', 'Q-0017', '--in', 'Findings')).toBe(
      'Resolved Q-0017: answered in "Findings". @user-e sees it after the next sync.\n',
    );
    expect(await run('user-c', 'resolve', 'Q-0004', '--wontfix', 'No time.')).toBe(
      'Closed Q-0004 without an answer. @user-c sees it after the next sync.\n',
    );
    expect(await run('user-c', 'review', 'parquet-file-sizing')).toBe(
      'Marked topics/parquet-file-sizing.md as reviewed today.\n',
    );
  });

  it('resolve needs exactly one of --in and --wontfix', async () => {
    const root = copyFixture('workspace');
    const run = (...argv: string[]) =>
      cli(root, ['resolve', 'Q-0006', ...argv], { user: 'user-d' });
    expect((await run()).err).toContain('answered_in is required');
    expect((await run('--in', 'Findings', '--wontfix', 'x')).err).toContain('only applies to');
  });

  it('questions', async () => {
    const root = copyFixture('workspace');
    const list = async (...argv: string[]) =>
      (await cli(root, ['questions', ...argv], { user: 'user-d' })).out;
    expect(await list('--mine', '--status', 'acknowledged')).toBe(
      [
        '  … Q-0011  @user-e, 2 days ago, high priority, acknowledged, on passkey-authentication',
        '    What does support do when someone loses every device?',
        '1 acknowledged question',
        '',
      ].join('\n'),
    );
    expect(await list('--topic', 'kafka-consumer-lag', '--status', 'answered')).toContain(
      '    Answered in "Findings"\n1 answered question\n',
    );
    expect(await list('--topic', 'iceberg-table-format')).toBe('No pending questions.\n');
  });

  it('attention', async () => {
    const root = copyFixture('workspace');
    const { out } = await cli(root, ['attention'], { user: 'user-c' });
    expect(out).toBe(
      [
        'Waiting for you: 1 acknowledged question, 2 stale topics.',
        '',
        'dbt incremental models (dbt-incremental-models)',
        '  … Q-0004  @user-c, 19 days ago, acknowledged',
        '    How do we test incremental logic without a full copy of production?',
        '',
        'lore ack <Q-id>, then lore resolve <Q-id> --in "<section>"',
        '',
        'Stale topics',
        '  ◐  parquet-file-sizing                 @user-c  stale  2026-05-28',
        '  ◐  github-actions-self-hosted-runners  @user-c  stale  2026-07-02',
        '',
        'Still accurate? lore review <slug>',
        '',
      ].join('\n'),
    );
  });

  it('finding', async () => {
    const { out } = await cli(copyFixture('workspace'), FINDING, { user: 'user-d' });
    expect(out).toBe(
      'Added a finding (high) to topics/kafka-consumer-lag.md.\n' +
        '  [^s3] example.com/new — https://example.com/new — retrieved 2026-11-25\n',
    );
  });

  it('new accepts comma-separated tags and related topics', async () => {
    const root = copyFixture('workspace');
    await cli(
      root,
      [
        'new',
        'Stream joins',
        '--summary',
        'S.',
        '--tags',
        'kafka, streaming,',
        '--related',
        'kafka-consumer-lag',
      ],
      { user: 'user-d' },
    );
    const text = readFileSync(join(root, 'topics/stream-joins.md'), 'utf8');
    expect(text).toContain('tags: [kafka, streaming]\n');
    expect(text).toContain('related: [kafka-consumer-lag]\n');
  });

  it('uses color only on a terminal that wants it', async () => {
    const root = copyFixture('workspace');
    const run = async (isTTY: boolean, env: NodeJS.ProcessEnv = {}) => {
      let out = '';
      await runCli(['list'], {
        version: '0',
        cwd: root,
        env: cleanEnv({ TERM: 'xterm', ...env }),
        now,
        stdout: { write: (text) => (out += text), isTTY },
        stderr: { write: () => true },
        edit: null,
        readInput: async () => null,
        stopped: async () => {},
      });
      return out.includes('\u001b[');
    };
    expect(await run(true)).toBe(true);
    expect(await run(false)).toBe(false);
    expect(await run(true, { NO_COLOR: '1' })).toBe(false);
    expect(await run(true, { TERM: 'dumb' })).toBe(false);
  });

  it('never passes control characters from a topic to the terminal', async () => {
    const root = copyFixture('workspace');
    const path = join(root, 'topics/kafka-consumer-lag.md');
    const text = readFileSync(path, 'utf8');
    writeFileSync(path, `${text}\nclear: \u001b[2J\u009b2J bell: \u0007 ‮tab:\tok\n`);
    const { out } = await cli(root, ['read', 'kafka-consumer-lag']);
    expect(out).toContain('clear: [2J2J bell:');
    expect(out).toContain('tab:\tok');
    // biome-ignore lint/suspicious/noControlCharactersInRegex: that is what must be absent
    expect(out).not.toMatch(/[\u0007\u001b\u009b]/);
  });

  it('keeps its own colors', () => {
    expect(makeStyle(true).accent('x')).toBe('\u001b[38;5;173mx\u001b[0m');
    expect(safe('é — ● 日本\n\t')).toBe('é — ● 日本\n\t');
  });
});

describe('--json', () => {
  it('works before and after the command', async () => {
    const root = copyFixture('workspace');
    const before = await cli(root, ['--json', 'list', '--tag', 'kafka']);
    const after = await cli(root, ['list', '--tag', 'kafka', '--json']);
    expect(after.out).toBe(before.out);
    expect(JSON.parse(after.out)).toMatchObject({
      message: '1 topic',
      topics: [{ slug: 'kafka-consumer-lag', open_questions: 1 }],
    });
  });

  it.each([
    ['read', ['read', 'kafka-consumer-lag'], 'body'],
    ['finding', FINDING, 'anchor'],
    ['new', ['new', 'Stream joins'], 'id'],
    ['search', ['search', 'kafka'], 'results'],
    ['check', ['check', 'kafka'], 'recommendation'],
    ['whoami', ['whoami'], 'handle'],
    ['update', ['update', 'kafka-consumer-lag', 'TL;DR', 'x'], 'changed'],
    ['ask', ['ask', 'kafka-consumer-lag', 'Why?'], 'id'],
    ['questions', ['questions'], 'questions'],
    ['ack', ['ack', 'Q-0006'], 'status'],
    ['resolve', ['resolve', 'Q-0006', '--in', 'Findings'], 'status'],
    ['attention', ['attention'], 'pending_questions'],
    ['review', ['review', 'kafka-consumer-lag'], 'reviewed'],
    ['lint', ['lint'], 'issues'],
    ['reindex', ['reindex'], 'topics'],
    ['init', ['init'], 'kept'],
  ])('%s has a message and its data', async (_, argv, key) => {
    const { out } = await cli(copyFixture('workspace'), [...argv, '--json'], { user: 'user-d' });
    const result = JSON.parse(out);
    expect(result.message).toEqual(expect.any(String));
    expect(result).toHaveProperty(key);
  });

  it('reports errors as JSON with a stable code', async () => {
    const root = copyFixture('workspace');
    const codeOf = async (argv: string[], user?: string) => {
      const { code, out } = await cli(root, [...argv, '--json'], user ? { user } : {});
      expect(code).toBe(1);
      return JSON.parse(out).error.code;
    };
    expect(await codeOf(['read', 'nope'])).toBe('NOT_FOUND');
    expect(await codeOf(['read', '../x'])).toBe('INVALID_INPUT');
    expect(await codeOf(FINDING, 'user-a')).toBe('NOT_OWNER');
    expect(await codeOf(FINDING, 'user-g')).toBe('INVALID_INPUT');
    expect(await codeOf(FINDING)).toBe('INVALID_INPUT');
    expect(await codeOf(['finding', 'kafka-consumer-lag', 'x'], 'user-d')).toBe('INVALID_INPUT');
    expect(await codeOf(['search', '???'])).toBe('INVALID_INPUT');
    expect(await codeOf(['check', ''])).toBe('INVALID_INPUT');
    rmSync(join(root, '.lore'), { recursive: true, force: true });
    writeFileSync(join(root, '.lore'), 'in the way');
    expect(await codeOf(['check', 'kafka'])).toBe('STALE_INDEX');
  });

  it('lint still exits with 1 when there are errors', async () => {
    const { code, out } = await cli(copyFixture('bad-workspace'), ['lint', '--json']);
    expect(code).toBe(1);
    expect(JSON.parse(out).ok).toBe(false);
  });
});

describe('errors', () => {
  it('go to stderr with their code', async () => {
    const { code, out, err } = await cli(copyFixture('workspace'), FINDING, { user: 'user-a' });
    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toMatch(/^Only @user-d can edit .* \(NOT_OWNER\)\n$/);
  });

  it('say how to start outside a workspace', async () => {
    const { err } = await cli(tempDir(), ['list']);
    expect(err).toContain('lore init');
  });
});

describe('the editor', () => {
  const run = async (argv: string[]) => {
    const root = copyFixture('workspace');
    const opened: string[] = [];
    await cli(root, argv, {
      user: 'user-a',
      edit: (path) => {
        opened.push(path.slice(root.length + 1));
        writeFileSync(path, readFileSync(path, 'utf8').replace('summary: ""', 'summary: Typed.'));
      },
    });
    const { out } = await cli(root, ['list', '--tag', 'none', '--json']);
    return { root, opened, out };
  };

  it('opens the new topic, and what was typed is kept', async () => {
    const { root, opened } = await run(['new', 'Stream joins']);
    expect(opened).toEqual(['topics/stream-joins.md']);
    const { out } = await cli(root, ['read', 'stream-joins', '--json']);
    expect(JSON.parse(out)).toMatchObject({ frontmatter: { summary: 'Typed.' }, problems: [] });
  });

  it('stays closed with --no-edit and with --json', async () => {
    expect((await run(['new', 'Stream joins', '--no-edit'])).opened).toEqual([]);
    expect((await run(['new', 'Stream joins', '--json'])).opened).toEqual([]);
  });
});

describe('text that starts with a dash', () => {
  it('is text, wherever options are', async () => {
    const root = copyFixture('workspace');
    const run = async (...argv: string[]) => (await cli(root, argv, { user: 'user-d' })).code;
    const slug = 'kafka-consumer-lag';
    expect(await run('finding', slug, '- a bullet', '--confidence', 'low')).toBe(0);
    expect(await run('finding', '--confidence', 'low', slug, '- another\n- two')).toBe(0);
    expect(await run('ask', slug, '- why?', '--context', '- because')).toBe(0);
    expect(await run('finding', slug, '--confidence', 'low', '--', '- a third')).toBe(0);
    const text = readFileSync(join(root, `topics/${slug}.md`), 'utf8');
    for (const part of ['- a bullet', '- another', '- a third']) expect(text).toContain(part);
    const question = readFileSync(join(root, `questions/${slug}/Q-0017.md`), 'utf8');
    expect(question).toContain('- why?\n\nContext: - because\n');
  });

  it('does not hide mistyped options', async () => {
    const root = copyFixture('workspace');
    expect((await cli(root, ['list', '--stael'])).err).toContain('unknown option');
    const update = ['update', 'kafka-consumer-lag', 'TL;DR', '--jsno'];
    expect((await cli(root, update, { user: 'user-d' })).err).toContain('unknown option');
  });
});

it('a workspace inside a larger folder is found from a subfolder', async () => {
  const root = copyFixture('workspace');
  mkdirSync(join(root, 'notes/deep'), { recursive: true });
  expect((await cli(join(root, 'notes/deep'), ['list'])).code).toBe(0);
});
