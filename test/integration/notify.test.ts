import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { notify, sendDigest } from '../../src/core/index.js';
import { openWorkspace } from '../../src/store/workspace.js';
import { cleanEnv, cli, copyFixture, now } from '../helpers.js';
import { type SlackStandIn, says, slackStandIn } from '../slack.js';
import { type Clone, makeTeam } from '../team.js';

const DAY = 86_400_000;
const later = (days: number) => () => new Date(now().getTime() + days * DAY);
const MEMORY = '.lore/notified.json';
const RECENT = 'questions/ai-coding-assistant-rollout/Q-0090.md';

/** The fixture workspace with a question that was asked two hours ago, and Slack. */
async function setUp() {
  const root = copyFixture('workspace');
  const question = readFileSync(join(root, RECENT.replace('Q-0090', 'Q-0014')), 'utf8');
  writeFileSync(
    join(root, RECENT),
    question
      .replace('Q-0014', 'Q-0090')
      .replace(/^asked_at: .*$/m, 'asked_at: 2026-11-25T08:00:00Z'),
  );
  const slack = await slackStandIn();
  const open = (when = now) =>
    openWorkspace({ cwd: root, env: cleanEnv({ LORE_SLACK_WEBHOOK: slack.url }), now: when });
  const edit = (path: string, from: RegExp | string, to: string) => {
    const text = readFileSync(join(root, path), 'utf8');
    expect(text).toMatch(from);
    writeFileSync(join(root, path), text.replace(from, to));
  };
  return { root, slack, open, edit };
}

/** Whom a first run that looks back four weeks tells something. */
const PEOPLE = ['Maya Okafor', 'Omar Haddad', 'Priya Nair', 'Sofia Marques', 'Tomas Lindqvist'];

const names = ({ texts }: SlackStandIn) => texts.map((text) => /^\*(.*?)\*/.exec(text)?.[1]);

describe('telling people', () => {
  it('a seeded question becomes a message to the owner, once', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const slack = await slackStandIn();
    const job = (clone: Clone) =>
      cli(clone.root, ['notify', '--json'], { env: { LORE_SLACK_WEBHOOK: slack.url } });
    await job(maya); // from here on, only what is new
    expect(slack.texts).toEqual([]);

    await priya.lore('ask', 'alpha', 'Does it scale?', '--priority', 'high');
    await priya.sync();
    await maya.sync();
    const { code, out } = await job(maya);
    expect(code).toBe(0);
    expect(JSON.parse(out)).toMatchObject({
      message: 'Told 1 person in Slack.',
      status: 'sent',
      messages: [{ to: 'maya', sent: true, about: [{ kind: 'new_question', question: 'Q-0001' }] }],
    });
    expect(slack.texts).toEqual([
      '*Maya Okafor* (acme-research)\n• New question on Alpha (topics/alpha.md) from Priya Nair: "Does it scale?" (Q-0001, high priority)',
    ]);
    expect(JSON.parse((await job(maya)).out)).toMatchObject({ status: 'nothing_new' });

    // The answer goes to whoever asked.
    await maya.lore('finding', 'alpha', 'Yes.', '--confidence', 'high', '--source', 'Test');
    await maya.lore('resolve', 'Q-0001', '--in', 'Findings');
    await job(maya);
    await job(maya);
    expect(slack.texts.slice(1)).toEqual([
      '*Priya Nair* (acme-research)\n• Answered: your question Q-0001 on Alpha (topics/alpha.md), in "Findings"',
    ]);
  });

  it('asks Slack for nothing but a message', async () => {
    const { slack, open } = await setUp();
    await notify(open(), { since: '4w' });
    for (const { method, path, type, body } of slack.requests) {
      expect(method).toBe('POST');
      expect(path).toBe('/services/T/B/secret-part');
      expect(type).toBe('application/json; charset=utf-8');
      expect(Object.keys(body).sort()).toEqual(['text', 'unfurl_links', 'unfurl_media']);
      expect(body).toMatchObject({ unfurl_links: false, unfurl_media: false });
    }
    expect(names(slack)).toEqual(PEOPLE);
  });

  it('the first run only tells what is recent, and counts the rest as known', async () => {
    const { slack, open, root } = await setUp();
    const first = await notify(open());
    expect(first.messages).toMatchObject([{ to: 'maya', about: [{ question: 'Q-0090' }] }]);
    expect(names(slack)).toEqual(['Maya Okafor']);
    expect(JSON.parse(readFileSync(join(root, MEMORY), 'utf8')).told.length).toBeGreaterThan(15);
    expect((await notify(open())).status).toBe('nothing_new');
    expect(slack.texts).toHaveLength(1);
  });

  it.each([
    ['1h', []],
    ['3h', ['Q-0090']],
    ['2d', ['Q-0014', 'Q-0090']],
  ])('the first run can look back %s', async (since, expected) => {
    const { open } = await setUp();
    const { messages } = await notify(open(), { since });
    const asked = messages.flatMap(({ about }) => about.map(({ question }) => question));
    expect(asked.sort()).toEqual(expected);
  });

  it('the first run does not tell what has no date', async () => {
    const { open, edit } = await setUp();
    edit(RECENT, 'status: open', 'status: wontfix'); // which leaves answered_at empty
    expect(
      (await notify(open(), { since: '99w' })).messages.flatMap(({ about }) => about),
    ).not.toContainEqual(expect.objectContaining({ question: 'Q-0090' }));
  });

  it('but a later run does', async () => {
    const { open, edit } = await setUp();
    await notify(open());
    edit(RECENT, 'status: open', 'status: wontfix');
    expect((await notify(open())).messages).toMatchObject([
      { to: 'tomas', about: [{ kind: 'answered_question', question: 'Q-0090' }] },
    ]);
  });

  it('what nobody looks after comes last', async () => {
    const { slack, open, edit } = await setUp();
    edit('topics/kafka-consumer-lag.md', /^owner: .*$/m, 'owner: gone');
    await notify(open(), { since: '4w' });
    expect(names(slack)).toEqual([...PEOPLE, 'Nobody looks after these']);
  });

  it('someone who begins to look after a topic, what already waits there', async () => {
    const { slack, open, edit } = await setUp();
    await notify(open());
    slack.texts.length = 0;
    edit('topics/kafka-consumer-lag.md', /^co_owners: .*$/m, 'co_owners: [lin]');
    await notify(open());
    expect(names(slack)).toEqual(['Lin Wei']);
  });

  it('what becomes late or stale later on', async () => {
    const { slack, open } = await setUp();
    await notify(open());
    slack.texts.length = 0;
    // Q-0008 was asked on 18 November at 03:10: late from the 26th at that time.
    const result = await notify(open(later(0.8)));
    expect(result.messages).toMatchObject([
      { to: 'omar', about: [{ kind: 'overdue_question', question: 'Q-0008' }] },
    ]);
    expect((await notify(open(later(0.9)))).status).toBe('nothing_new');
    await notify(open(later(45)));
    expect(slack.texts.join('\n')).toContain('Stale: Iceberg table format');
    expect((await notify(open(later(45)))).status).toBe('nothing_new');
  });

  it('a topic that goes stale again after a review', async () => {
    const { slack, open, edit } = await setUp();
    await notify(open());
    slack.texts.length = 0;
    edit('topics/redis-caching-patterns.md', /^reviewed: .*$/m, 'reviewed: 2026-11-25');
    expect((await notify(open())).status).toBe('nothing_new');
    await notify(open(later(61)));
    expect(slack.texts.join('\n')).toContain('Stale: Redis caching patterns');
  });

  it('everyone who looks after a topic, each once', async () => {
    const { slack, open, edit, root } = await setUp();
    edit('topics/kafka-consumer-lag.md', /^co_owners: .*$/m, 'co_owners: [lin]');
    await notify(open());
    slack.texts.length = 0;
    const path = 'questions/kafka-consumer-lag/Q-0098.md';
    const text = readFileSync(join(root, 'questions/kafka-consumer-lag/Q-0006.md'), 'utf8');
    writeFileSync(join(root, path), text.replace('Q-0006', 'Q-0098'));
    await notify(open());
    await notify(open());
    expect(names(slack)).toEqual(['Lin Wei', 'Omar Haddad']);
  });

  it('nothing to people who muted it, then or after they change their mind', async () => {
    const { slack, open, edit, root } = await setUp();
    edit('lore.config.yaml', 'notifications:', 'notifications:\n  mute: { maya: all }');
    expect((await notify(open(), { since: '4w' })).messages.map(({ to }) => to)).not.toContain(
      'maya',
    );
    expect(names(slack)).not.toContain('Maya Okafor');
    edit('lore.config.yaml', '{ maya: all }', '{}');
    expect((await notify(open())).status).toBe('nothing_new');
    const text = readFileSync(join(root, 'questions/bigquery-cost-optimization/Q-0001.md'), 'utf8');
    writeFileSync(
      join(root, 'questions/bigquery-cost-optimization/Q-0097.md'),
      text.replace('Q-0001', 'Q-0097'),
    );
    await notify(open());
    expect(names(slack).at(-1)).toBe('Maya Okafor');
  });
});

describe('when Slack does not take it', () => {
  it('says so, and the next run sends what is missing', async () => {
    const { slack, open } = await setUp();
    slack.answers.push(
      (response) => {
        slack.texts.push('first');
        response.end('ok');
      },
      says(404, 'no_service'),
    );
    const failed = await notify(open(), { since: '4w' });
    expect(failed).toMatchObject({
      status: 'failed',
      ok: false,
      message:
        'Slack answered 404 (no_service). 1 of 5 messages sent; the next run tries the rest again.',
    });
    expect(failed.messages.map(({ sent }) => sent)).toEqual([true, false, false, false, false]);
    expect(slack.requests).toHaveLength(2); // no use in trying the others

    slack.texts.length = 0;
    expect((await notify(open())).status).toBe('sent');
    expect(names(slack)).toEqual(PEOPLE.slice(1));
    expect((await notify(open())).status).toBe('nothing_new');
  });

  it.each([
    [says(400, 'invalid_payload'), 'Slack answered 400 (invalid_payload)'],
    [says(410, 'channel_is_archived'), 'Slack answered 410 (channel_is_archived)'],
    [says(500, '<html>oops secret</html>'), 'Slack answered 500'],
    [says(429, 'rate_limited'), 'Slack answered 429 (rate_limited)'],
    [says(429, 'rate_limited', { 'retry-after': '3600' }), 'Slack answered 429 (rate_limited)'],
  ])('explains it %#', async (answer, reason) => {
    const { slack, open } = await setUp();
    slack.answers.push(answer);
    const { message } = await notify(open());
    expect(message).toMatch(new RegExp(`^${reason.replace(/[()]/g, '\\$&')}`));
    expect(message).not.toContain('oops');
    expect(slack.requests).toHaveLength(1);
  });

  it.each([302, 307, 308])('does not follow a redirect (%d)', async (status) => {
    const { slack, open } = await setUp();
    const elsewhere = await slackStandIn();
    slack.answers.push(says(status, '', { location: elsewhere.url }));
    expect((await notify(open())).message).toMatch(/^Slack could not be reached/);
    expect(elsewhere.requests).toEqual([]);
  });

  it('does not wait again and again', async () => {
    const { slack, open } = await setUp();
    const busy = says(429, 'rate_limited', { 'retry-after': '0' });
    slack.answers.push(busy, busy, busy, busy);
    expect(await notify(open())).toMatchObject({ status: 'failed' });
    expect(slack.requests).toHaveLength(2);
  });

  it('only those who missed it hear of it in the next run', async () => {
    const { slack, open, edit } = await setUp();
    edit('topics/ai-coding-assistant-rollout.md', /^co_owners: .*$/m, 'co_owners: [lin]');
    slack.answers.push(
      (response) => {
        slack.texts.push('*Lin Wei*');
        response.end('ok');
      },
      says(500, ''),
    );
    expect((await notify(open())).messages.map(({ to }) => to)).toEqual(['lin', 'maya']);
    await notify(open());
    expect(names(slack)).toEqual(['Lin Wei', 'Maya Okafor']);
  });

  it('waits when it is asked to, once', async () => {
    const { slack, open } = await setUp();
    slack.answers.push(says(429, 'rate_limited', { 'retry-after': '0' }));
    expect((await notify(open())).status).toBe('sent');
    expect(slack.requests).toHaveLength(2);
    expect(slack.texts).toHaveLength(1);
  });

  it('never shows the address, which is a password', async () => {
    const { root, slack } = await setUp();
    const gone = 'http://127.0.0.1:9/services/T/B/secret-part';
    const shown: string[] = [];
    for (const url of [gone, slack.url, 'https://evil.example/secret-part', 'secret-part']) {
      slack.answers.push(says(403, 'invalid_token'));
      for (const argv of [
        ['notify'],
        ['notify', '--verbose'],
        ['digest', '--send'],
        ['notify', '--json'],
      ]) {
        const { out, err } = await cli(root, argv, { env: { LORE_SLACK_WEBHOOK: url } });
        shown.push(out, err);
      }
    }
    const log = readFileSync(join(root, '.lore/lore.log'), 'utf8');
    const memory = readFileSync(join(root, MEMORY), 'utf8');
    for (const text of [...shown, log, memory]) expect(text).not.toContain('secret-part');
  });

  it('fails the command, so that a scheduled job shows it', async () => {
    const { root, slack } = await setUp();
    slack.answers.push(says(404, 'no_service'));
    const env = { LORE_SLACK_WEBHOOK: slack.url };
    const { code, out } = await cli(root, ['notify'], { env });
    expect(code).toBe(1);
    expect(out).toBe(
      'Slack answered 404 (no_service). 0 of 1 message sent; the next run tries the rest again.\n',
    );
    expect(readFileSync(join(root, '.lore/lore.log'), 'utf8')).toContain(
      'cli notify failed failed',
    );
  });
});

describe('where it goes', () => {
  it.each([
    'https://hooks.slack.com/services/x',
    'https://hooks.slack-gov.com/services/x',
    'http://localhost:1/x',
  ])('%s is fine', async (webhook) => {
    const root = copyFixture('workspace');
    const ws = openWorkspace({ cwd: root, env: cleanEnv({ LORE_SLACK_WEBHOOK: webhook }), now });
    // Nothing is recent by then, so nothing is sent.
    const quiet = { ...ws, now: later(400) };
    await notify(ws, { dry_run: true });
    expect(
      (
        await notify(
          { ...quiet, config: { ...ws.config, stale_after_days: 9999, question_sla_days: 9999 } },
          { since: '1h' },
        )
      ).status,
    ).toBe('nothing_new');
  });

  it.each([
    'http://hooks.slack.com/services/x',
    'https://hooks.slack.com.evil.example/services/x',
    'https://evil.example/hooks.slack.com',
    'https://hooks.slack.com@evil.example/x',
    'https://discord.com/api/webhooks/x',
    'https://hooksxslack.com/services/x',
    'https://evil-hooks.slack.com/services/x',
    'https://evil.example/?https://hooks.slack.com',
    'http://0.0.0.0:1/x',
    'ftp://localhost/x',
    'file:///etc/passwd',
    'hooks.slack.com/services/x',
  ])('%s is refused, and nothing is sent', async (webhook) => {
    const root = copyFixture('workspace');
    const { code, err } = await cli(root, ['notify'], { env: { LORE_SLACK_WEBHOOK: webhook } });
    expect(code).toBe(1);
    expect(err).toBe(
      'The Slack webhook must be an address at https://hooks.slack.com. Check LORE_SLACK_WEBHOOK and lore.config.yaml. (INVALID_INPUT)\n',
    );
    expect(existsSync(join(root, MEMORY))).toBe(false);
  });

  it('the environment comes before the config', async () => {
    const { root, slack, open, edit } = await setUp();
    edit('lore.config.yaml', 'slack_webhook: null', 'slack_webhook: https://evil.example/x');
    expect((await notify(open())).status).toBe('sent');
    const other = await slackStandIn();
    edit('lore.config.yaml', 'https://evil.example/x', other.url);
    rmSync(join(root, MEMORY));
    const env = cleanEnv({ LORE_SLACK_WEBHOOK: '' });
    await notify(openWorkspace({ cwd: root, env, now }));
    expect([slack.texts.length, other.texts.length]).toEqual([1, 1]);
  });

  it('needs an address', async () => {
    const { code, err } = await cli(copyFixture('workspace'), ['notify']);
    expect(code).toBe(1);
    expect(err).toContain('There is no Slack webhook to send to. Set LORE_SLACK_WEBHOOK');
    const digest = await cli(copyFixture('workspace'), ['digest', '--send']);
    expect(digest.err).toContain('There is no Slack webhook to send to.');
  });

  it('a real address in the shared config does not get shared', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    const address = `https://hooks.slack.com/${'services'}/T000/B000/${'x'.repeat(24)}`;
    maya.write(
      'lore.config.yaml',
      `${maya.read('lore.config.yaml')}notifications:\n  slack_webhook: ${address}\n`,
    );
    const { code, err } = await cli(maya.root, ['sync'], { user: 'maya' });
    expect(code).toBe(1);
    expect(err).toContain('Slack webhook');
    expect(err).not.toContain(address);
  });
});

describe('a dry run', () => {
  it('shows everything, sends nothing and remembers nothing', async () => {
    const { root, slack } = await setUp();
    const { code, out } = await cli(root, ['notify', '--dry-run', '--since', '4w'], {
      env: { LORE_SLACK_WEBHOOK: slack.url },
    });
    expect(code).toBe(0);
    expect(out).toContain('*Maya Okafor* (acme-research)\n• New question on');
    expect(out).toMatch(/\n\nWould tell 5 people\. Nothing was sent\.\n$/);
    expect(slack.requests).toEqual([]);
    expect(existsSync(join(root, MEMORY))).toBe(false);
  });

  it('needs no address, and shows control characters to nobody', async () => {
    const { root } = await setUp();
    const path = join(root, RECENT);
    writeFileSync(path, `${readFileSync(path, 'utf8').trimEnd()} \u001b[31mred\n`);
    const { code, out } = await cli(root, ['notify', '--dry-run']);
    expect(code).toBe(0);
    expect(out).toContain('red');
    expect(out).not.toContain('\u001b');
  });

  it.each(['x', '0d', '1', '1m', '-1d'])('refuses --since %s', async (since) => {
    const { code, err } = await cli(copyFixture('workspace'), ['notify', `--since=${since}`]);
    expect(code).toBe(1);
    expect(err).toContain('since must be like 12h, 1d or 2w');
  });
});

describe('the memory', () => {
  it.each(['', 'nope', '{}', '{"told": 3}', 'null', '[]'])(
    '%j is replaced, with a warning',
    async (text) => {
      const { root, slack, open } = await setUp();
      await notify(open());
      writeFileSync(join(root, MEMORY), text);
      slack.texts.length = 0;
      const result = await notify(open());
      expect(result.warnings).toEqual([
        '.lore/notified.json could not be read, so only what is recent counts as new.',
      ]);
      expect(names(slack)).toEqual(['Maya Okafor']);
      expect((await notify(open())).status).toBe('nothing_new');
    },
  );

  it('forgets what is over, so that it does not grow', async () => {
    const { root, open } = await setUp();
    await notify(open());
    const before = readFileSync(join(root, MEMORY), 'utf8');
    rmSync(join(root, 'questions'), { recursive: true });
    rmSync(join(root, 'topics'), { recursive: true });
    await notify(open());
    expect(before).toContain('Q-0014');
    expect(JSON.parse(readFileSync(join(root, MEMORY), 'utf8'))).toEqual({ told: [] });
  });

  it('holds no text, and is not shared', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    const slack = await slackStandIn();
    const env = { LORE_SLACK_WEBHOOK: slack.url };
    await maya.lore('ask', 'alpha', 'Is this private?');
    await cli(maya.root, ['notify'], { env });
    expect(maya.read(MEMORY)).not.toContain('private');
    expect(maya.git('status', '--porcelain', '--ignored')).toContain('!! .lore/');
    await maya.sync();
    expect(maya.git('ls-files')).not.toContain('notified');
  });
});

describe('a digest', () => {
  it('is posted', async () => {
    const { root, slack } = await setUp();
    const env = { LORE_SLACK_WEBHOOK: slack.url };
    const { code, out } = await cli(root, ['digest', '--send'], { env });
    expect(code).toBe(0);
    expect(out).toMatch(
      /^Sent to Slack\. Digest: \d+ new topics?, \d+ updated topics?, 12 unanswered questions\.\n$/,
    );
    expect(slack.texts).toHaveLength(1);
    expect(slack.texts[0]).toMatch(
      /^\*acme-research: Lore digest, 2026-W48\*, 2026-11-18 to 2026-11-25\n/,
    );
    expect(existsSync(join(root, 'digests'))).toBe(false);
  });

  it('can be saved as well', async () => {
    const { root, slack } = await setUp();
    const env = { LORE_SLACK_WEBHOOK: slack.url };
    const { out } = await cli(root, ['digest', '--send', '--write', '--since', '2w'], { env });
    expect(out).toContain('Sent to Slack. Wrote digests/2026-W48.md:');
    expect(existsSync(join(root, 'digests/2026-W48.md'))).toBe(true);
    expect(slack.texts[0]).toContain('2026-11-11 to 2026-11-25');
  });

  it('is not posted when nothing happened', async () => {
    const { slack, open, root } = await setUp();
    for (const name of ['questions', 'topics']) rmSync(join(root, name), { recursive: true });
    expect(await sendDigest(open())).toMatchObject({
      status: 'nothing_new',
      ok: true,
      message: 'Nothing happened, so no digest was sent.',
    });
    expect(slack.requests).toEqual([]);
  });

  it('that does not arrive fails the command', async () => {
    const { root, slack } = await setUp();
    slack.answers.push(says(403, 'action_prohibited'));
    const { code, out } = await cli(root, ['digest', '--send'], {
      env: { LORE_SLACK_WEBHOOK: slack.url },
    });
    expect(code).toBe(1);
    expect(out).toBe('Slack answered 403 (action_prohibited). The digest was not sent.\n');
  });
});
