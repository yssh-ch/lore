import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { configSchema } from '../src/schemas/index.js';
import { cli, tempDir } from './helpers.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const DOCS = [
  ...['README.md', 'docs/workflow.md', 'docs/agent-eval.md', 'docs/notifications.md'],
  'docs/decisions.md',
];
const read = (path: string) => readFileSync(`${root}${path}`, 'utf8');

/** Commands of the CLI, from its own help. */
async function commands(): Promise<string[]> {
  const { out } = await cli(tempDir(), ['--help']);
  return [...out.matchAll(/^ {2}([a-z][a-z-]*)\b/gm)].map((match) => match[1] ?? '');
}

describe('documentation', () => {
  it.each(DOCS.slice(0, 4))('%s names only commands that exist', async (path) => {
    const known = await commands();
    for (const [, name = ''] of read(path).matchAll(/(?:^|`)lore ([a-z][a-z-]*)/gm)) {
      expect(known, name).toContain(name);
    }
  });

  it('the README lists every command', async () => {
    const listed = [...read('README.md').matchAll(/^\| `lore ([a-z-]+)/gm)].map(
      (match) => match[1],
    );
    const expected = (await commands()).filter((name) => name !== 'help');
    expect([...listed].sort()).toEqual([...expected].sort());
  });

  it('the README names only options that exist', async () => {
    for (const [, name = '', rest = ''] of read('README.md').matchAll(
      /^\| `lore ([a-z-]+)([^|]*)\|/gm,
    )) {
      const { out } = await cli(tempDir(), [name, '--help']);
      for (const [option] of rest.matchAll(/--[a-z-]+/g)) {
        expect(out, `lore ${name} ${option}`).toContain(option);
      }
    }
  });

  it.each(DOCS)('links in %s lead somewhere', (path) => {
    const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    for (const [, target = ''] of read(path).matchAll(/\]\((?!https?:|#)([^)#]+)/g)) {
      expect(existsSync(`${root}${folder}${target}`), target).toBe(true);
    }
  });

  it('npm scripts named in the README exist', () => {
    const { scripts } = JSON.parse(read('package.json'));
    for (const [, name = ''] of read('README.md').matchAll(/npm run ([a-z0-9:]+)/g)) {
      expect(Object.keys(scripts)).toContain(name);
    }
  });
});

describe('examples/github-actions.yml', () => {
  const workflow = parse(read('examples/github-actions.yml'));
  const steps: Record<string, string>[] = workflow.jobs.notify.steps;
  const crons = workflow.on.schedule.map(({ cron }: { cron: string }) => cron);

  it('runs commands that exist, with options that exist', async () => {
    const known = await commands();
    const lines = steps.flatMap(({ run = '' }) => run.trim().split('\n'));
    const lore = lines.filter((line) => line.startsWith('lore '));
    expect(lore).toEqual(['lore notify', 'lore digest --send']);
    for (const line of lore) {
      const [, name = '', ...options] = line.split(' ');
      expect(known).toContain(name);
      const { out } = await cli(tempDir(), [name, '--help']);
      for (const option of options) expect(out).toContain(option);
    }
  });

  it('tells the schedules apart by what they really are', () => {
    const conditions = steps.flatMap(({ if: condition = '' }) =>
      [...condition.matchAll(/'([^']*)'/g)].map((match) => match[1]),
    );
    expect(conditions).toEqual([crons[1], crons[1]]);
    expect(new Set(crons).size).toBe(2);
  });

  it('carries the memory from run to run, also after a failure', () => {
    const cache = steps.filter(({ uses }) => uses?.startsWith('actions/cache/'));
    expect(cache).toMatchObject([
      { uses: 'actions/cache/restore@v6', with: { path: '.lore/notified.json' } },
      { uses: 'actions/cache/save@v6', if: 'always()', with: { path: '.lore/notified.json' } },
    ]);
    const [restore, save] = cache.map((step) => steps.indexOf(step));
    const sends = steps.flatMap(({ run }, index) => (run?.startsWith('lore ') ? [index] : []));
    for (const index of sends) {
      expect(index).toBeGreaterThan(restore ?? Number.NaN);
      expect(index).toBeLessThan(save ?? Number.NaN);
    }
  });

  it('may read the repository and nothing else, and holds no address', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(workflow.jobs.notify.env).toEqual({
      // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub fills it in
      LORE_SLACK_WEBHOOK: '${{ secrets.LORE_SLACK_WEBHOOK }}',
    });
    expect(read('examples/github-actions.yml')).not.toContain('hooks.slack.com');
  });
});

it('the settings in docs/notifications.md are valid', () => {
  const [, block = ''] =
    /In `lore\.config\.yaml`:\n\n```yaml\n([\s\S]*?)```/.exec(read('docs/notifications.md')) ?? [];
  const config = configSchema.parse({ workspace: 'w', ...parse(block) });
  expect(config.notifications.mute).toEqual({
    'user-d': 'all',
    'user-b': ['bigquery-cost-optimization'],
  });
  expect(config.members[0]?.slack).toBe('U012AB3CD');
});
