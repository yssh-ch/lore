import { describe, expect, it } from 'vitest';
import {
  findCollisions,
  renumberDuplicates,
  settleNumberConflicts,
} from '../../src/core/numbering.js';
import { cli } from '../helpers.js';
import { type Clone, makeTeam } from '../team.js';

const lintErrors = async (clone: Clone) => (await clone.json('lint')).errors;

/**
 * M3 is done when "a two-user simulation (two cloned repos) shows user B asking
 * a question, user A's attention surfacing it after sync, A resolving it, and B
 * seeing it answered after sync, with no merge conflicts" (spec Section 16).
 */
it('M3 acceptance: a question goes to the owner and the answer comes back', async () => {
  const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];

  // User B reads user-a's topic and asks. She does not touch the topic itself.
  const topicBefore = userB.read('topics/alpha.md');
  const asked = await userB.json('ask', 'alpha', 'Does it scale?', '--priority', 'high');
  expect(asked).toMatchObject({ id: 'Q-0001', topic: 'alpha', owner: 'user-a' });
  expect(userB.read('topics/alpha.md')).toBe(topicBefore);
  expect((await userA.json('attention')).pending_questions).toEqual([]);
  userB.plainSync();

  // User A's next session starts with it.
  userA.plainSync();
  const attention = await userA.json('attention');
  expect(attention).toMatchObject({
    message: 'Waiting for you: 1 new question.',
    user: 'user-a',
    pending_questions: [
      {
        id: 'Q-0001',
        topic: 'alpha',
        topic_title: 'Alpha',
        asked_by: 'user-b',
        status: 'open',
        priority: 'high',
        text: 'Does it scale?',
      },
    ],
  });
  expect(await userA.lore('read', 'alpha')).toContain('Open questions from teammates');
  expect((await userA.json('list')).topics[0]).toMatchObject({ slug: 'alpha', open_questions: 1 });
  await userA.lore('ack', 'Q-0001');
  userA.plainSync();

  // User B can see that it was noticed.
  userB.plainSync();
  expect((await userB.json('questions', '--topic', 'alpha')).questions).toMatchObject([
    { id: 'Q-0001', status: 'acknowledged' },
  ]);

  // User A folds it into the research and points to the answer. Meanwhile user-b asks more.
  await userA.lore(
    ...['finding', 'alpha', 'It scales to two million rows.', '--confidence', 'high'],
    ...['--source', 'https://example.com/load-test'],
  );
  await userA.lore('resolve', 'Q-0001', '--in', 'Findings');
  await userB.lore('ask', 'alpha', 'And beyond that?');
  userA.plainSync();
  userB.plainSync();
  userA.plainSync();

  // User B sees the answer.
  const answered = await userB.json('questions', '--topic', 'alpha', '--status', 'answered');
  expect(answered.questions).toMatchObject([
    { id: 'Q-0001', status: 'answered', answered_in: 'Findings' },
  ]);
  const topic = await userB.json('read', 'alpha');
  expect(topic.body).toContain('It scales to two million rows.');
  expect(topic.pending_questions).toMatchObject([{ id: 'Q-0002', text: 'And beyond that?' }]);
  expect((await userA.json('attention')).pending_questions).toMatchObject([{ id: 'Q-0002' }]);
  expect(await lintErrors(userB)).toBe(0);
});

describe('two clones that hand out the same number', () => {
  it('on different topics: the second to publish is renumbered', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore('ask', 'alpha', 'From user-a.');
    await userB.lore('ask', 'beta', 'From user-b.');
    expect(await userA.sync()).toMatchObject({ renumbered: [] });
    expect(await userB.sync()).toMatchObject({
      renumbered: [
        { from: 'Q-0001', to: 'Q-0002', topic: 'beta', path: 'questions/beta/Q-0002.md' },
      ],
    });
    expect(await userA.sync()).toMatchObject({ renumbered: [] });

    for (const clone of [userA, userB]) {
      expect(clone.questionFiles()).toEqual(['alpha/Q-0001', 'beta/Q-0002']);
      expect(clone.read('questions/alpha/Q-0001.md')).toContain('From user-a.');
      expect(clone.read('questions/beta/Q-0002.md')).toMatch(/^---\nid: Q-0002\n/);
      expect(clone.read('questions/beta/Q-0002.md')).toContain('From user-b.');
      expect(await lintErrors(clone)).toBe(0);
    }
  });

  it('on the same topic: both questions survive', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore('ask', 'alpha', 'From user-a.');
    await userB.lore('ask', 'alpha', 'From user-b.');
    await userA.sync();
    expect(await userB.sync()).toMatchObject({
      renumbered: [{ from: 'Q-0001', to: 'Q-0002', topic: 'alpha' }],
    });
    await userA.sync();
    for (const clone of [userA, userB]) {
      expect(clone.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
      expect(clone.read('questions/alpha/Q-0001.md')).toContain('From user-a.');
      expect(clone.read('questions/alpha/Q-0002.md')).toContain('From user-b.');
      expect(clone.read('questions/alpha/Q-0002.md')).not.toContain('<<<<');
      expect(await lintErrors(clone)).toBe(0);
    }
    expect((await userA.json('ask', 'alpha', 'Next.')).id).toBe('Q-0003');
  });

  it('several questions, commits and topics at once', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    for (const text of ['m1', 'm2', 'm3']) {
      await userA.lore('ask', 'alpha', text);
      userA.commit(text);
    }
    for (const [slug, text] of [
      ['alpha', 'p1'],
      ['beta', 'p2'],
      ['alpha', 'p3'],
      ['alpha', 'p4'],
    ] as const) {
      await userB.lore('ask', slug, text);
      userB.commit(text);
    }
    await userA.sync();
    const { renumbered } = await userB.sync();
    expect(renumbered.map(({ from }: { from: string }) => from).sort()).toEqual([
      'Q-0001',
      'Q-0002',
      'Q-0003',
    ]);
    await userA.sync();

    expect(userA.questionFiles()).toEqual(userB.questionFiles());
    const { questions } = await userA.json('questions');
    expect(questions).toHaveLength(7);
    // Every question still has its text, its topic and a number of its own.
    const texts = questions.map(
      ({ topic, text }: { topic: string; text: string }) => `${topic} ${text}`,
    );
    expect(texts.sort()).toEqual(
      ['alpha m1', 'alpha m2', 'alpha m3', 'alpha p1', 'alpha p3', 'alpha p4', 'beta p2'].sort(),
    );
    expect(new Set(questions.map(({ id }: { id: string }) => id)).size).toBe(7);
    // Published numbers did not move.
    for (const [n, text] of [
      [1, 'm1'],
      [2, 'm2'],
      [3, 'm3'],
    ] as const) {
      expect(userB.read(`questions/alpha/Q-000${n}.md`)).toContain(text);
    }
    expect(await lintErrors(userB)).toBe(0);
  });

  it('a question that is changed again after it was asked moves with its changes', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userB.lore('ask', 'alpha', 'From user-b.');
    await userB.sync();
    // User A asks on her own topic, then acknowledges and answers it, in separate commits.
    await userA.lore('ask', 'alpha', 'Note to self.');
    userA.commit('ask');
    await userA.lore('ack', 'Q-0001');
    userA.commit('ack');
    await userA.lore('resolve', 'Q-0001', '--in', 'TL;DR');
    userA.commit('resolve');

    expect((await userA.sync()).renumbered).toMatchObject([{ from: 'Q-0001', to: 'Q-0002' }]);
    expect(userA.read('questions/alpha/Q-0001.md')).toMatch(/status: open[\s\S]*From user-b\./);
    expect(userA.read('questions/alpha/Q-0002.md')).toMatch(
      /id: Q-0002[\s\S]*status: answered[\s\S]*answered_in: TL;DR[\s\S]*Note to self\./,
    );
    expect(userA.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
    expect(await lintErrors(userA)).toBe(0);
  });

  it('three clones in turn', async () => {
    const team = (await makeTeam('user-a', 'user-b', 'user-d')) as [Clone, Clone, Clone];
    for (const clone of team) await clone.lore('ask', 'alpha', `From ${clone.user}.`);
    for (const clone of team) await clone.sync();
    for (const clone of team) {
      await clone.sync();
      expect(clone.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002', 'alpha/Q-0003']);
      expect(clone.read('questions/alpha/Q-0003.md')).toContain('From user-d.');
    }
  });

  it('works when the repository predates the counter merge rule', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    userA.write('.gitattributes', '');
    await userA.sync();
    await userB.sync();
    for (const text of ['m1', 'm2']) await userA.lore('ask', 'alpha', text);
    userA.write('.gitattributes', '');
    await userA.sync();
    await userB.lore('ask', 'beta', 'p1');
    userB.write('.gitattributes', '');
    await userB.sync();
    expect(userB.read('counters.json')).not.toContain('<<<<');
    expect((await userB.json('ask', 'beta', 'p2')).id).toBe('Q-0004');
    expect(await lintErrors(userB)).toBe(0);
  });

  it('never reuses a deleted number, even when the counter itself conflicts', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    userA.write('.gitattributes', '');
    await userA.sync();
    await userB.sync();
    for (const text of ['m1', 'm2', 'm3']) await userA.lore('ask', 'alpha', text);
    userA.write('.gitattributes', '');
    userA.commit();
    userA.git('rm', '--quiet', 'questions/alpha/Q-0003.md');
    await userA.sync();
    await userB.lore('ask', 'beta', 'p1');
    userB.write('.gitattributes', '');
    expect(await userB.sync()).toMatchObject({
      renumbered: [{ from: 'Q-0001', to: 'Q-0004' }],
    });
  });

  it('never hands out a number again, even after a question file is deleted', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore('ask', 'alpha', 'One.');
    await userA.lore('ask', 'alpha', 'Two.');
    userA.commit();
    userA.git('rm', '--quiet', 'questions/alpha/Q-0002.md');
    await userA.sync();
    await userB.sync();
    expect((await userB.json('ask', 'alpha', 'Three.')).id).toBe('Q-0003');
  });
});

describe('questions that only look like collisions', () => {
  it('rewording a question while its owner acknowledges it is one question', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userB.lore('ask', 'alpha', 'First wording.');
    await userB.sync();
    await userA.sync();
    const path = 'questions/alpha/Q-0001.md';
    userB.write(path, userB.read(path).replace('First wording.', 'Better wording.'));
    await userA.lore('ack', 'Q-0001');
    await userA.sync();
    expect(await userB.sync()).toMatchObject({ renumbered: [] });
    expect(userB.read(path)).toMatch(/status: acknowledged[\s\S]*Better wording\./);
    expect(userB.questionFiles()).toEqual(['alpha/Q-0001']);
  });

  it('one question that arrived by two routes is not doubled', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    const path = 'questions/alpha/Q-0001.md';
    await userB.lore('ask', 'alpha', 'Sent by mail as well.');
    userA.write(path, userB.read(path));
    await userA.lore('ack', 'Q-0001');
    await userA.sync();
    userB.commit();
    userB.git('fetch', '--quiet', 'origin');
    const collisions = findCollisions(userB.ws);
    expect(collisions).toEqual([]);
    expect(userB.tryGit('rebase', '--quiet', 'origin/main')).toBe(false);
    expect(settleNumberConflicts(userB.ws, collisions)).toEqual([path]);
  });

  it('nothing is a collision before the first fetch, or without a remote', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    await userA.lore('ask', 'alpha', 'One.');
    userA.commit();
    expect(findCollisions(userA.ws)).toEqual([]);
    userA.git('remote', 'remove', 'origin');
    expect(findCollisions(userA.ws)).toEqual([]);
    expect(renumberDuplicates(userA.ws)).toEqual([]);
  });
});

describe('conflicts that need a person', () => {
  it('two answers to the same question are left alone', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    const topic = userA.read('topics/alpha.md').replace('co_owners: []', 'co_owners: [user-b]');
    userA.write('topics/alpha.md', topic);
    await userA.lore('ask', 'alpha', 'Which one?');
    await userA.sync();
    await userB.sync();
    await userA.lore('resolve', 'Q-0001', '--in', 'Findings');
    await userB.lore('resolve', 'Q-0001', '--wontfix', 'Out of scope.');
    await userA.sync();
    userB.commit();
    userB.git('fetch', '--quiet', 'origin');
    const collisions = findCollisions(userB.ws);
    expect(collisions).toEqual([]);
    expect(userB.tryGit('rebase', '--quiet', 'origin/main')).toBe(false);
    expect(settleNumberConflicts(userB.ws, collisions)).toEqual(['questions/alpha/Q-0001.md']);
    expect(userB.tryGit('rebase', '--abort')).toBe(true);
    expect(userB.read('questions/alpha/Q-0001.md')).toContain('Out of scope.');
  });

  it('a topic conflict is reported while numbering is settled', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    for (const clone of [userA, userB]) {
      await clone.lore('ask', 'alpha', `From ${clone.user}.`);
      const summary = `summary: Changed by ${clone.user}.`;
      clone.write(
        'topics/beta.md',
        clone.read('topics/beta.md').replace(/^summary: .*$/m, summary),
      );
    }
    await userA.sync();
    userB.commit();
    userB.git('fetch', '--quiet', 'origin');
    const collisions = findCollisions(userB.ws);
    expect(collisions.map(({ path }) => path)).toEqual(['questions/alpha/Q-0001.md']);
    expect(userB.tryGit('rebase', '--quiet', 'origin/main')).toBe(false);
    expect(settleNumberConflicts(userB.ws, collisions)).toEqual(['topics/beta.md']);
    expect(userB.read('questions/alpha/Q-0001.md')).toContain('From user-a.');
  });
});

describe('duplicates that plain git let through', () => {
  it('are reported by lint and refused by ack and resolve', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore('ask', 'alpha', 'From user-a.');
    await userB.lore('ask', 'beta', 'From user-b.');
    userA.plainSync();
    userB.plainSync();
    userA.plainSync();
    const lint = JSON.parse((await cli(userA.root, ['lint', '--json'], { user: 'user-a' })).out);
    expect(lint.issues).toMatchObject([
      {
        file: 'questions/beta/Q-0001.md',
        rule: 'duplicate-id',
        message: 'id Q-0001 is also used by questions/alpha/Q-0001.md. "lore sync" renumbers it.',
      },
    ]);
    const { code, out } = await cli(userA.root, ['ack', 'Q-0001', '--json'], { user: 'user-a' });
    expect(code).toBe(1);
    expect(JSON.parse(out).error.message).toContain('used by more than one question');
  });

  it('the one asked first keeps the number when both are published', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    const question = (by: string, at: string) =>
      `---\nid: Q-0001\ntopic: x\nasked_by: ${by}\nasked_at: ${at}\nstatus: open\n---\nFrom ${by}.\n`;
    userA.write('questions/alpha/Q-0001.md', question('user-a', '2026-11-25T12:00:00+05:30'));
    userA.write('questions/beta/Q-0001.md', question('user-b', '2026-11-25T06:00:00+00:00'));
    userA.plainSync();
    userB.plainSync();
    // 12:00+05:30 is 06:30 UTC, so user-b asked first.
    expect(renumberDuplicates(userB.ws)).toMatchObject([
      { from: 'Q-0001', to: 'Q-0002', topic: 'alpha' },
    ]);
    expect(renumberDuplicates(userB.ws)).toEqual([]);
  });
});
