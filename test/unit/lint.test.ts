import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type LintIssue, lintWorkspace } from '../../src/core/lint.js';
import { findSecrets } from '../../src/core/secrets.js';
import { cli, copyFixture, FIXTURES, openAs } from '../helpers.js';

const lint = (root: string) => lintWorkspace(openAs(root, 'user-a'));
const rulesFor = (issues: LintIssue[], file: string) =>
  issues.filter((issue) => issue.file === file).map(({ rule }) => rule);

describe('a clean workspace', () => {
  it('passes, with warnings only for stale topics', () => {
    const result = lint(copyFixture('workspace'));
    expect(result).toMatchObject({
      ok: true,
      errors: 0,
      warnings: 5,
      checked: { topics: 34, questions: 16 },
    });
    expect(new Set(result.issues.map(({ rule }) => rule))).toEqual(new Set(['stale-topic']));
  });
});

describe('the seeded bad workspace', () => {
  it('fails with exactly the expected report', async () => {
    const { code, out } = await cli(copyFixture('bad-workspace'), ['lint']);
    expect(code).toBe(1);
    await expect(out).toMatchFileSnapshot(join(FIXTURES, 'bad-workspace/expected-lint.txt'));
  });

  it('breaks every rule at least once', () => {
    const { issues } = lint(copyFixture('bad-workspace'));
    expect([...new Set(issues.map(({ rule }) => rule))].sort()).toEqual([
      'dead-related-link',
      'duplicate-id',
      'filename-mismatch',
      'invalid-frontmatter',
      'missing-confidence',
      'missing-frontmatter',
      'orphaned-question',
      'secret',
      'stale-topic',
      'undefined-source',
      'unknown-member',
      'unsourced-finding',
    ]);
  });

  it('does not complain about the good files in it', () => {
    const { issues } = lint(copyFixture('bad-workspace'));
    expect(rulesFor(issues, 'topics/good-topic.md')).toEqual([]);
    expect(rulesFor(issues, 'questions/good-topic/Q-0001.md')).toEqual([]);
  });

  it('points at the right lines', () => {
    const root = copyFixture('bad-workspace');
    const { issues } = lint(root);
    const file = 'topics/weak-findings.md';
    const lines = readFileSync(join(root, file), 'utf8').split('\n');
    const at = (rule: string, text: string) =>
      issues.some(
        (issue) =>
          issue.file === file && issue.rule === rule && lines[issue.line - 1]?.includes(text),
      );
    expect(at('unsourced-finding', 'No source and no tag.')).toBe(true);
    expect(at('unsourced-finding', 'only in code')).toBe(true);
    expect(at('missing-confidence', 'No confidence tag.')).toBe(true);
    expect(at('undefined-source', 'does not exist')).toBe(true);
    expect(at('unsourced-finding', 'without citing anything')).toBe(true);
    expect(at('unsourced-finding', 'A finding written as a heading')).toBe(true);
    expect(at('missing-confidence', 'A heading with only prose')).toBe(true);
  });
});

describe('strictness', () => {
  it('is an error by default and a warning when lenient', () => {
    const root = copyFixture('bad-workspace');
    const severities = () =>
      lint(root)
        .issues.filter(({ rule }) =>
          ['unsourced-finding', 'undefined-source', 'missing-confidence'].includes(rule),
        )
        .map(({ severity }) => severity);
    expect(severities()).toContain('error');

    const config = join(root, 'lore.config.yaml');
    const lenient = 'lint:\n  require_sources: false\n  require_confidence: false\n';
    writeFileSync(config, readFileSync(config, 'utf8') + lenient);
    expect(new Set(severities())).toEqual(new Set(['warning']));
  });

  it('never fails lint for an explicit (unsourced) tag or a stale topic', () => {
    const { issues } = lint(copyFixture('bad-workspace'));
    const tagged = issues.filter(({ message }) => message.includes('is tagged (unsourced)'));
    const stale = issues.filter(({ rule }) => rule === 'stale-topic');
    expect([...tagged, ...stale].map(({ severity }) => severity)).toEqual(['warning', 'warning']);
  });

  it('follows stale_after_days', () => {
    const root = copyFixture('workspace');
    const config = join(root, 'lore.config.yaml');
    const text = readFileSync(config, 'utf8');
    writeFileSync(config, text.replace('stale_after_days: 60', 'stale_after_days: 400'));
    expect(lint(root).issues.map(({ file }) => file)).toEqual([
      'topics/github-actions-self-hosted-runners.md', // marked stale by hand
    ]);
  });
});

describe('secrets', () => {
  // Assembled at runtime so that no scanner mistakes this file for a leak.
  const fill = (length: number) => 'aB3'.repeat(40).slice(0, length);
  const samples: [string, string][] = [
    ['private key', `-----BEGIN ${'RSA PRIVATE'} KEY-----`],
    ['private key', `-----BEGIN ${'PRIVATE'} KEY-----`],
    ['private key', `-----BEGIN ${'OPENSSH PRIVATE'} KEY-----`],
    ['AWS access key', `AKIA${'A1B2C3D4E5F6G7H8'}`],
    ['GitHub token', `ghp_${fill(36)}`],
    ['GitHub token', `github_pat_${fill(30)}`],
    ['GitLab token', `glpat-${fill(20)}`],
    ['Slack token', `xoxb-${fill(24)}`],
    ['Slack webhook', `https://hooks.slack.com/${'services'}/T000/B000/${fill(20)}`],
    ['Google API key', `AIza${fill(35)}`],
    ['AI provider key', `sk-ant-${fill(40)}`],
    ['Stripe key', `sk_live_${fill(24)}`],
    ['npm token', `npm_${fill(36)}`],
    ['JSON Web Token', `eyJ${fill(20)}.eyJ${fill(20)}.${fill(20)}`],
  ];

  it.each(samples)('finds a %s', (name, secret) => {
    expect(findSecrets(`first line\nvalue: ${secret} end`)).toEqual([{ line: 2, name }]);
  });

  it.each([
    'Set OPENAI_API_KEY and AWS_ACCESS_KEY_ID in your shell.',
    'Use sk-... or ghp_xxx as placeholders.',
    'The risk-adjusted task-oriented disk-based approach-with-many-hyphenated-words.',
    'sha256 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    '-----BEGIN PUBLIC KEY-----',
    'https://example.com/a/very/long/path/AKIA/with/segments',
    'id: tp_01KV14FZWEG868TX57F9BK2E4R',
  ])('does not cry wolf over %j', (text) => {
    expect(findSecrets(text)).toEqual([]);
  });

  it('are found in questions, templates, digests, suggestions and the config', () => {
    const root = copyFixture('workspace');
    const key = `AKIA${'A1B2C3D4E5F6G7H8'}`;
    const files = [
      'questions/kafka-consumer-lag/Q-0006.md',
      'templates/topic.md',
      'digests/2026-W48.md',
      'suggestions/kafka-consumer-lag/S-0001.md',
    ];
    for (const file of files) {
      mkdirSync(join(root, file, '..'), { recursive: true });
      writeFileSync(join(root, file), `${key}\n`, { flag: 'a' });
    }
    writeFileSync(join(root, 'lore.config.yaml'), `# ${key}\n`, { flag: 'a' });

    const { issues, ok } = lint(root);
    const found = issues.filter(({ rule }) => rule === 'secret');
    expect(ok).toBe(false);
    expect(found.map(({ file }) => file).sort()).toEqual([...files, 'lore.config.yaml'].sort());
    expect(JSON.stringify(found)).not.toContain(key);
  });
});
