import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeDigest, type Workspace } from '../../src/core/index.js';
import {
  digestMessage,
  findOccasions,
  linkTemplate,
  messageFor,
  type Notification,
} from '../../src/core/notifications.js';
import { cleanEnv, copyFixture, FIXTURES, openAs, tempDir } from '../helpers.js';

const fixture = () => openAs(join(FIXTURES, 'workspace'), 'user-a');
const brief = ({ kind, topic, question, to }: Notification) =>
  `${kind} ${question ?? topic} @${to}`;
const about = (ws: Workspace, id: string) => findOccasions(ws).filter((one) => one.question === id);

function edit(root: string, path: string, from: RegExp | string, to: string) {
  const file = join(root, path);
  const text = readFileSync(file, 'utf8');
  expect(text).toMatch(from);
  writeFileSync(file, text.replace(from, to));
}

describe('what people are told', () => {
  it('questions on their topics, late ones first; answers; stale topics', () => {
    expect(findOccasions(fixture()).map(brief)).toMatchSnapshot();
  });

  it('a new question: its owner and co-owners, until one of them has seen it', () => {
    const root = copyFixture('workspace');
    edit(root, 'topics/kafka-consumer-lag.md', /^co_owners: .*$/m, 'co_owners: [user-c]');
    const ws = openAs(root, 'user-a');
    expect(about(ws, 'Q-0006').map(brief)).toEqual([
      'new_question Q-0006 @user-d',
      'new_question Q-0006 @user-c',
    ]);
    edit(root, 'questions/kafka-consumer-lag/Q-0006.md', 'status: open', 'status: acknowledged');
    expect(about(ws, 'Q-0006')).toEqual([]);
  });

  it('a question that waits too long: from the day after the target, seen or not', () => {
    const root = copyFixture('workspace');
    const path = 'questions/kafka-consumer-lag/Q-0006.md';
    const asked = (when: string) => edit(root, path, /^asked_at: .*$/m, `asked_at: ${when}`);
    const ws = openAs(root, 'user-a'); // it is 2026-11-25 10:00, and the target is seven days
    asked('2026-11-17T10:00:01+00:00');
    expect(about(ws, 'Q-0006').map(brief)).toEqual(['new_question Q-0006 @user-d']);
    asked('2026-11-17T10:00:00+00:00');
    expect(about(ws, 'Q-0006')).toMatchObject([
      { kind: 'overdue_question', at: new Date('2026-11-25T10:00:00Z') },
    ]);
    edit(root, path, 'status: open', 'status: acknowledged');
    expect(about(ws, 'Q-0006').map(brief)).toEqual(['overdue_question Q-0006 @user-d']);
  });

  it('an answer, or that there will be none: whoever asked', () => {
    const root = copyFixture('workspace');
    const path = 'questions/kafka-consumer-lag/Q-0006.md';
    const ws = openAs(root, 'user-a');
    edit(root, path, 'status: open', 'status: answered');
    edit(root, path, 'answered_in: null', 'answered_in: Findings');
    edit(root, path, 'answered_at: null', 'answered_at: 2026-11-25T09:00:00+00:00');
    const [answered] = about(ws, 'Q-0006');
    expect(answered).toMatchObject({ to: 'user-f', at: new Date('2026-11-25T09:00:00Z') });
    expect(answered?.text).toMatch(/^Answered: your question Q-0006 on .*, in "Findings"$/);
    edit(root, path, 'status: answered', 'status: wontfix');
    writeFileSync(
      join(root, path),
      `${readFileSync(join(root, path), 'utf8')}\nWon't fix (2026-11-25, @user-d): Out of scope & <late>.\n`,
    );
    expect(about(ws, 'Q-0006')[0]?.text).toMatch(
      /^Closed without an answer: your question Q-0006 on .*\. "Out of scope &amp; &lt;late&gt;\."$/,
    );
  });

  it('nobody about what they did themselves', () => {
    const root = copyFixture('workspace');
    const path = 'questions/kafka-consumer-lag/Q-0006.md';
    edit(root, path, 'asked_by: user-f', 'asked_by: user-d');
    const ws = openAs(root, 'user-a');
    expect(about(ws, 'Q-0006')).toEqual([]);
    edit(root, path, 'status: open', 'status: answered');
    expect(about(ws, 'Q-0006')).toEqual([]);
    // A co-owner's question still reaches the owner.
    edit(root, path, 'status: answered', 'status: open');
    edit(root, 'topics/kafka-consumer-lag.md', /^owner: .*$/m, 'owner: user-c');
    edit(root, 'topics/kafka-consumer-lag.md', /^co_owners: .*$/m, 'co_owners: [user-d]');
    expect(about(ws, 'Q-0006').map(brief)).toEqual(['new_question Q-0006 @user-c']);
  });

  it('a stale topic: from the day it is, and again after the next review', () => {
    const root = copyFixture('workspace');
    const path = 'topics/iceberg-table-format.md';
    const stale = () =>
      findOccasions(openAs(root, 'user-a')).filter(({ topic }) => topic === 'iceberg-table-format');
    expect(stale()).toEqual([]);
    edit(root, path, /^reviewed: .*$/m, 'reviewed: 2026-09-26'); // 60 days ago
    expect(stale()).toEqual([]);
    edit(root, path, /^reviewed: .*$/m, 'reviewed: 2026-09-25');
    const [first] = stale();
    expect(first).toMatchObject({ to: 'user-c', at: new Date('2026-11-25T00:00:00Z') });
    edit(root, path, /^reviewed: .*$/m, 'reviewed: 2026-09-24');
    expect(stale()[0]?.key).not.toBe(first?.key);
    edit(root, path, /^reviewed: .*$/m, 'reviewed: 2026-11-20');
    edit(root, path, /^status: .*$/m, 'status: stale');
    edit(root, path, /^updated: .*$/m, 'updated: 2026-11-24');
    expect(stale()).toMatchObject([{ at: new Date('2026-11-24T00:00:00Z') }]);
    edit(root, path, /^status: .*$/m, 'status: archived');
    expect(stale()).toEqual([]);
  });

  it('someone, even when nobody looks after the topic or it is gone', () => {
    const root = copyFixture('workspace');
    edit(root, 'topics/kafka-consumer-lag.md', /^owner: .*$/m, 'owner: gone');
    mkdirSync(join(root, 'questions/no-such-topic'));
    const text = readFileSync(join(root, 'questions/kafka-consumer-lag/Q-0006.md'), 'utf8');
    writeFileSync(
      join(root, 'questions/no-such-topic/Q-0099.md'),
      text.replace('Q-0006', 'Q-0099'),
    );
    const ws = openAs(root, 'user-a');
    expect(about(ws, 'Q-0006')).toMatchObject([{ to: '' }]);
    const [orphan] = about(ws, 'Q-0099');
    expect(orphan).toMatchObject({ to: '' });
    expect(orphan?.text).toContain('no-such-topic (not found)');
    expect(messageFor(ws, '', [orphan as Notification])).toMatch(/^\*Nobody looks after these\*/);
  });

  it('not people who have left', () => {
    const root = copyFixture('workspace');
    edit(root, 'questions/kafka-consumer-lag/Q-0007.md', 'asked_by: user-a', 'asked_by: gone');
    expect(about(openAs(root, 'user-a'), 'Q-0007')).toEqual([]);
  });

  it('files that are broken without failing', () => {
    expect(() => findOccasions(openAs(join(FIXTURES, 'bad-workspace'), 'user-a'))).not.toThrow();
  });
});

describe('muting', () => {
  const muted = (mute: string) => {
    const root = copyFixture('workspace');
    edit(root, 'lore.config.yaml', 'notifications:', `notifications:\n  mute: ${mute}`);
    return findOccasions(openAs(root, 'user-a'))
      .filter((one) => one.muted)
      .map(brief);
  };

  it('everything, or some topics, by person', () => {
    expect(muted('{}')).toEqual([]);
    const userD = findOccasions(fixture()).filter(({ to }) => to === 'user-d');
    expect(muted('{ user-d: all }')).toEqual(userD.map(brief));
    expect(muted('{ user-d: [kafka-consumer-lag], user-c: [kafka-consumer-lag] }')).toEqual([
      'new_question Q-0006 @user-d',
    ]);
  });

  it.each([
    '{ user-d: none }',
    '{ user-d: true }',
    '{ User D: all }',
    '{ user-d: ["A B"] }',
    'all',
  ])('refuses %s', (mute) => {
    expect(() => muted(mute)).toThrow(/lore\.config\.yaml has problems: notifications\.mute/);
  });
});

describe('the words', () => {
  it('for one person', () => {
    const ws = fixture();
    const own = findOccasions(ws).filter(({ to }) => to === 'user-b');
    expect(messageFor(ws, 'user-b', own)).toMatchSnapshot();
  });

  it('mention people whose Slack id is known', () => {
    const root = copyFixture('workspace');
    edit(root, 'lore.config.yaml', 'name: User B', 'name: User B\n    slack: U012AB3CD');
    const ws = openAs(root, 'user-a');
    expect(messageFor(ws, 'user-b', [])).toBe('*<@U012AB3CD>* (acme-research)');
    expect(messageFor(ws, 'user-a', [])).toBe('*User A* (acme-research)');
  });

  it('stop after ten, and say how many more there are', () => {
    const ws = fixture();
    const many = Array.from({ length: 13 }, (_, index) => ({ text: `Thing ${index}` }));
    const message = messageFor(ws, 'user-a', many as Notification[]);
    expect(message).toContain('• Thing 9\n…and 3 more. `lore attention` shows what waits for you.');
    expect(message).not.toContain('Thing 10');
  });

  it('cannot mention, link or shout, whatever people write', () => {
    const root = copyFixture('workspace');
    const nasty = '<!channel> <@U012AB3CD> <https://evil.example|click> & a|b';
    const yaml = JSON.stringify(nasty);
    edit(root, 'topics/kafka-consumer-lag.md', /^title: .*$/m, `title: ${yaml}`);
    edit(root, 'questions/kafka-consumer-lag/Q-0006.md', /Should we re-key.*/, nasty);
    edit(root, 'lore.config.yaml', 'name: User F', `name: ${yaml}`);
    edit(root, 'lore.config.yaml', 'name: User D', `name: ${yaml}`);
    edit(root, 'lore.config.yaml', 'workspace: acme-research', `workspace: ${yaml}`);
    mkdirSync(join(root, 'questions/<!here>'));
    writeFileSync(join(root, 'questions/<!here>/<!everyone>.md'), `${nasty}\n`);
    const ws = openAs(root, 'user-a');
    const occasions = findOccasions(ws);
    const texts = [
      messageFor(
        ws,
        'user-d',
        occasions.filter(({ to }) => to === 'user-d'),
      ),
      messageFor(
        ws,
        '',
        occasions.filter(({ to }) => to === ''),
      ),
      digestMessage(ws, makeDigest(ws, { since: '52w' })),
    ];
    for (const text of texts) {
      expect(text).toContain('&lt;!channel&gt; &lt;@U012AB3CD&gt; &lt;https://evil.example');
      expect(text).not.toMatch(/<[!@]/);
      expect(text).not.toContain('<https://evil.example');
      expect(text).not.toMatch(/&(?!(?:amp|lt|gt);)/);
    }
    // A file that says nothing about itself still waits for someone.
    expect(texts[1]).toContain('&lt;!here&gt; (not found) from no one');
    expect(texts[1]).toContain('(&lt;!everyone&gt;)');
  });

  it('keep a title within its link', () => {
    const root = copyFixture('workspace');
    edit(root, 'topics/kafka-consumer-lag.md', /^title: .*$/m, 'title: "Lag | a > b"');
    edit(
      root,
      'lore.config.yaml',
      'notifications:',
      'notifications:\n  link: https://e.com/{slug}',
    );
    expect(about(openAs(root, 'user-a'), 'Q-0006')[0]?.text).toContain(
      '<https://e.com/kafka-consumer-lag|Lag / a &gt; b>',
    );
  });

  it.each(['user-a', 'U1', '<!channel>', 'U012AB3CD> <!here', 'u012ab3cd'])(
    'do not take %j for a Slack id',
    (id) => {
      const root = copyFixture('workspace');
      const name = 'name: User B';
      edit(root, 'lore.config.yaml', name, `${name}\n    slack: ${JSON.stringify(id)}`);
      expect(() => openAs(root, 'user-a')).toThrow('slack must be a Slack member id');
    },
  );

  it('are short, on one line each', () => {
    const root = copyFixture('workspace');
    const long = `First line.\n\nSecond line. ${'word '.repeat(200)}`;
    edit(root, 'questions/kafka-consumer-lag/Q-0006.md', /Should we re-key.*/, long);
    const text = about(openAs(root, 'user-a'), 'Q-0006')[0]?.text ?? '';
    expect(text).toContain('"First line. Second line. word');
    expect(text).toContain('…" (Q-0006, high priority)');
    expect(text).not.toContain('\n');
    expect(text.length).toBeLessThan(400);
  });

  it('leave out what looks like a secret, even one that would be cut off', () => {
    const root = copyFixture('workspace');
    const key = `AKIA${'A1B2C3D4E5F6G7H8'}`;
    for (const text of [`Use ${key}?`, `${'a '.repeat(95)}${key}`]) {
      const path = 'questions/kafka-consumer-lag/Q-0006.md';
      const file = readFileSync(join(root, path), 'utf8');
      writeFileSync(
        join(root, path),
        `${file.split('---\n').slice(0, 2).join('---\n')}---\n${text}\n`,
      );
      const ws = openAs(root, 'user-a');
      const said = about(ws, 'Q-0006')[0]?.text ?? '';
      expect(said).toContain('(hidden, because it looks like it holds a secret)');
      expect(said).not.toContain('AKIA');
      expect(digestMessage(ws, makeDigest(ws))).not.toContain('AKIA');
    }
  });

  it('for a digest', () => {
    const ws = fixture();
    expect(digestMessage(ws, makeDigest(ws, { since: '4w' }))).toMatchSnapshot();
  });
});

describe('links', () => {
  const repository = (remote: string | null, folder = '') => {
    const root = tempDir();
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env: cleanEnv() });
    git('init', '--quiet');
    if (remote !== null) git('remote', 'add', 'origin', remote);
    const home = join(root, folder);
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'lore.config.yaml'), 'workspace: w\nmembers: []\n');
    return openAs(home, 'user-a');
  };

  it.each([
    ['https://github.com/acme/research.git', 'https://github.com/acme/research/blob/main/{path}'],
    ['https://github.com/acme/research', 'https://github.com/acme/research/blob/main/{path}'],
    ['git@github.com:acme/research.git', 'https://github.com/acme/research/blob/main/{path}'],
    [
      'ssh://git@github.com:22/acme/re.search',
      'https://github.com/acme/re.search/blob/main/{path}',
    ],
    ['https://gitlab.com/a/b/c.git', 'https://gitlab.com/a/b/c/-/blob/main/{path}'],
    ['git@bitbucket.org:acme/research.git', 'https://bitbucket.org/acme/research/src/main/{path}'],
  ])('%s leads to %s', (remote, expected) => {
    expect(linkTemplate(repository(remote))).toBe(expected);
  });

  it('never repeat a password in the address of the remote', () => {
    const remote = 'https://someone:token123@github.com/acme/research.git';
    expect(linkTemplate(repository(remote))).toBe(
      'https://github.com/acme/research/blob/main/{path}',
    );
    const other = 'https://someone:token123@git.example.com/acme/research.git';
    expect(linkTemplate(repository(other))).toBeNull();
  });

  it.each([
    ...['/srv/git/research.git', 'https://git.example.com/a/b', 'constructor:a/b'],
    ...['https://github.com.evil.example/a/b', 'https://evil.example/github.com/a/b', null],
  ])('%s: the host is not one we know', (remote) => {
    expect(linkTemplate(repository(remote))).toBeNull();
  });

  it('know where in the repository the workspace is', () => {
    const ws = repository('git@github.com:acme/everything.git', 'docs/team research');
    expect(linkTemplate(ws)).toBe(
      'https://github.com/acme/everything/blob/main/docs/team%20research/{path}',
    );
  });

  it('can be set, for example to the viewer', () => {
    const root = copyFixture('workspace');
    const link = (text: string) =>
      edit(
        root,
        'lore.config.yaml',
        /^notifications:(\n {2}link: .*)?$/m,
        `notifications:\n  link: ${text}`,
      );
    link('http://localhost:5673/topics/{slug}');
    expect(about(openAs(root, 'user-a'), 'Q-0006')[0]?.text).toContain(
      '<http://localhost:5673/topics/kafka-consumer-lag|Kafka consumer lag>',
    );
    link('https://git.example.com/x/{path}');
    expect(about(openAs(root, 'user-a'), 'Q-0006')[0]?.text).toContain(
      '<https://git.example.com/x/topics/kafka-consumer-lag.md|Kafka consumer lag>',
    );
    for (const bad of [
      'javascript:{slug}',
      'https://example.com/',
      '"https://e.com/{slug}|x"',
      '"https://e.com/<{slug}"',
    ]) {
      link(bad);
      expect(() => openAs(root, 'user-a')).toThrow(
        'must be a web address with {path} or {slug} in it',
      );
    }
  });

  it('without one, the file is named', () => {
    expect(about(fixture(), 'Q-0006')[0]?.text).toContain(
      'Kafka consumer lag (topics/kafka-consumer-lag.md)',
    );
  });
});
