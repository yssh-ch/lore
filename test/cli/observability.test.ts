import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cleanEnv, cli, copyFixture, tempDir } from '../helpers.js';
import { connect } from '../mcp/connect.js';

const log = (root: string) => readFileSync(join(root, '.lore/lore.log'), 'utf8');

describe('the log', () => {
  it('has a line per call, with how it went and how long it took', async () => {
    const root = copyFixture('workspace');
    await cli(root, ['list']);
    await cli(root, ['check', 'redis caching'], { user: 'user-a' });
    await cli(root, ['read', 'nope']);
    await cli(copyFixture('bad-workspace'), ['lint']);
    await (await connect(root, 'user-d')).call('check_before_research', { query: 'GraphQL' });
    await (await connect(root, 'user-d')).fail('read_topic', { slug: 'nope' });
    const lines = log(root).trimEnd().split('\n');
    expect(lines.map((line) => line.replace(/^\S+ /, '').replace(/ \d+ms$/, ''))).toEqual([
      'cli list ok',
      'cli check ok ask_owner',
      'cli read NOT_FOUND',
      'mcp check_before_research ok create_new',
      'mcp read_topic NOT_FOUND',
    ]);
    for (const line of lines) expect(line).toMatch(/^2026-11-25T10:00:00\+00:00 .* \d+ms$/);
  });

  it('says when a result was not good', async () => {
    const root = copyFixture('bad-workspace');
    await cli(root, ['lint']);
    expect(log(root)).toContain('cli lint failed');
  });

  it('never holds what people or topics say', async () => {
    const root = copyFixture('workspace');
    const run = (...argv: string[]) => cli(root, argv, { user: 'user-d' });
    await run('finding', 'kafka-consumer-lag', 'TOPSECRET finding', '--confidence', 'low');
    await run('ask', 'kafka-consumer-lag', 'TOPSECRET question');
    await run('search', 'TOPSECRET');
    await run('read', 'TOPSECRET');
    await (await connect(root, 'user-d')).call('search_topics', { query: 'TOPSECRET' });
    expect(log(root)).not.toContain('TOPSECRET');
    expect(log(root)).not.toContain('user-d');
  });

  it('starts a new file when it is large, and keeps one old one', async () => {
    const root = copyFixture('workspace');
    await cli(root, ['list']);
    const file = join(root, '.lore/lore.log');
    writeFileSync(file, 'x'.repeat(1_000_001));
    await cli(root, ['list']);
    expect(log(root)).toMatch(/cli list ok \d+ms\n$/);
    expect(log(root).length).toBeLessThan(200);
    expect(readFileSync(`${file}.1`, 'utf8')).toHaveLength(1_000_001);
  });

  it('is not written outside a workspace, and never fails a command', async () => {
    const nowhere = tempDir();
    await cli(nowhere, ['list']);
    expect(existsSync(join(nowhere, '.lore'))).toBe(false);
    const root = copyFixture('workspace');
    writeFileSync(join(root, '.lore'), 'in the way');
    expect((await cli(root, ['list'])).code).toBe(0);
  });

  it('is about the workspace that was used', async () => {
    const [here, there] = [copyFixture('workspace'), copyFixture('workspace')];
    await cli(here, ['list'], { env: { LORE_WORKSPACE: there } });
    expect(existsSync(join(here, '.lore'))).toBe(false);
    expect(log(there)).toContain('cli list ok');
  });
});

describe('a defect in Lore', () => {
  const broken = () => {
    const root = copyFixture('workspace');
    rmSync(join(root, 'topics'), { recursive: true });
    writeFileSync(join(root, 'topics'), 'a file where the directory should be');
    return root;
  };

  it('is told apart from a mistake, without a stack trace', async () => {
    const root = broken();
    const { code, err, out } = await cli(root, ['list']);
    expect(code).toBe(2);
    expect(out).toBe('');
    expect(err).toMatch(/^Unexpected error: ENOTDIR[^\n]*\nThis is a defect in Lore\./);
    expect(err).not.toContain('    at ');
    expect(log(root)).toMatch(/cli list UNEXPECTED \d+ms\n {4}Error: ENOTDIR[\s\S]*\n {4}at /);
  });

  it('shows everything with --verbose, and stays JSON with --json', async () => {
    const root = broken();
    expect((await cli(root, ['list', '--verbose'])).err).toContain('    at ');
    const { code, out } = await cli(root, ['list', '--json']);
    expect(code).toBe(2);
    expect(JSON.parse(out).error).toMatchObject({ code: 'UNEXPECTED' });
  });
});

describe('the binary', () => {
  const binary = fileURLToPath(new URL('../../dist/cli/main.js', import.meta.url));
  const run = (cwd: string, ...args: string[]) =>
    spawnSync(process.execPath, [binary, ...args], {
      cwd,
      env: cleanEnv(),
      encoding: 'utf8',
    });

  it('--version is the version of the package', () => {
    const file = new URL('../../package.json', import.meta.url);
    const { version } = JSON.parse(readFileSync(file, 'utf8'));
    expect(run(tempDir(), '--version').stdout).toBe(`${version}\n`);
  });

  it('--verbose says what git and Lore did, on standard error only', () => {
    const root = copyFixture('workspace');
    const { stdout, stderr } = run(root, 'whoami', '--verbose', '--json');
    expect(JSON.parse(stdout).error.code).toBe('INVALID_INPUT'); // no identity at all
    expect(stderr).toMatch(/^lore: git config --get user\.name \(exit 1, \d+ms\)$/m);
    expect(stderr).toMatch(/^lore: cli whoami INVALID_INPUT \d+ms$/m);
    expect(run(root, 'whoami').stderr).not.toContain('lore: git');
  });
});
