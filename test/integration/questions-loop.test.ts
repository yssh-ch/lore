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
  const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];

  // Priya reads maya's topic and asks. She does not touch the topic itself.
  const topicBefore = priya.read('topics/alpha.md');
  const asked = await priya.json('ask', 'alpha', 'Does it scale?', '--priority', 'high');
  expect(asked).toMatchObject({ id: 'Q-0001', topic: 'alpha', owner: 'maya' });
  expect(priya.read('topics/alpha.md')).toBe(topicBefore);
  expect((await maya.json('attention')).pending_questions).toEqual([]);
  priya.plainSync();

  // Maya's next session starts with it.
  maya.plainSync();
  const attention = await maya.json('attention');
  expect(attention).toMatchObject({
    message: 'Waiting for you: 1 new question.',
    user: 'maya',
    pending_questions: [
      {
        id: 'Q-0001',
        topic: 'alpha',
        topic_title: 'Alpha',
        asked_by: 'priya',
        status: 'open',
        priority: 'high',
        text: 'Does it scale?',
      },
    ],
  });
  expect(await maya.lore('read', 'alpha')).toContain('Open questions from teammates');
  expect((await maya.json('list')).topics[0]).toMatchObject({ slug: 'alpha', open_questions: 1 });
  await maya.lore('ack', 'Q-0001');
  maya.plainSync();

  // Priya can see that it was noticed.
  priya.plainSync();
  expect((await priya.json('questions', '--topic', 'alpha')).questions).toMatchObject([
    { id: 'Q-0001', status: 'acknowledged' },
  ]);

  // Maya folds it into the research and points to the answer. Meanwhile priya asks more.
  await maya.lore(
    ...['finding', 'alpha', 'It scales to two million rows.', '--confidence', 'high'],
    ...['--source', 'https://example.com/load-test'],
  );
  await maya.lore('resolve', 'Q-0001', '--in', 'Findings');
  await priya.lore('ask', 'alpha', 'And beyond that?');
  maya.plainSync();
  priya.plainSync();
  maya.plainSync();

  // Priya sees the answer.
  const answered = await priya.json('questions', '--topic', 'alpha', '--status', 'answered');
  expect(answered.questions).toMatchObject([
    { id: 'Q-0001', status: 'answered', answered_in: 'Findings' },
  ]);
  const topic = await priya.json('read', 'alpha');
  expect(topic.body).toContain('It scales to two million rows.');
  expect(topic.pending_questions).toMatchObject([{ id: 'Q-0002', text: 'And beyond that?' }]);
  expect((await maya.json('attention')).pending_questions).toMatchObject([{ id: 'Q-0002' }]);
  expect(await lintErrors(priya)).toBe(0);
});

describe('two clones that hand out the same number', () => {
  it('on different topics: the second to publish is renumbered', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore('ask', 'alpha', 'From maya.');
    await priya.lore('ask', 'beta', 'From priya.');
    expect(await maya.sync()).toMatchObject({ renumbered: [] });
    expect(await priya.sync()).toMatchObject({
      renumbered: [
        { from: 'Q-0001', to: 'Q-0002', topic: 'beta', path: 'questions/beta/Q-0002.md' },
      ],
    });
    expect(await maya.sync()).toMatchObject({ renumbered: [] });

    for (const clone of [maya, priya]) {
      expect(clone.questionFiles()).toEqual(['alpha/Q-0001', 'beta/Q-0002']);
      expect(clone.read('questions/alpha/Q-0001.md')).toContain('From maya.');
      expect(clone.read('questions/beta/Q-0002.md')).toMatch(/^---\nid: Q-0002\n/);
      expect(clone.read('questions/beta/Q-0002.md')).toContain('From priya.');
      expect(await lintErrors(clone)).toBe(0);
    }
  });

  it('on the same topic: both questions survive', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore('ask', 'alpha', 'From maya.');
    await priya.lore('ask', 'alpha', 'From priya.');
    await maya.sync();
    expect(await priya.sync()).toMatchObject({
      renumbered: [{ from: 'Q-0001', to: 'Q-0002', topic: 'alpha' }],
    });
    await maya.sync();
    for (const clone of [maya, priya]) {
      expect(clone.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
      expect(clone.read('questions/alpha/Q-0001.md')).toContain('From maya.');
      expect(clone.read('questions/alpha/Q-0002.md')).toContain('From priya.');
      expect(clone.read('questions/alpha/Q-0002.md')).not.toContain('<<<<');
      expect(await lintErrors(clone)).toBe(0);
    }
    expect((await maya.json('ask', 'alpha', 'Next.')).id).toBe('Q-0003');
  });

  it('several questions, commits and topics at once', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    for (const text of ['m1', 'm2', 'm3']) {
      await maya.lore('ask', 'alpha', text);
      maya.commit(text);
    }
    for (const [slug, text] of [
      ['alpha', 'p1'],
      ['beta', 'p2'],
      ['alpha', 'p3'],
      ['alpha', 'p4'],
    ] as const) {
      await priya.lore('ask', slug, text);
      priya.commit(text);
    }
    await maya.sync();
    const { renumbered } = await priya.sync();
    expect(renumbered.map(({ from }: { from: string }) => from).sort()).toEqual([
      'Q-0001',
      'Q-0002',
      'Q-0003',
    ]);
    await maya.sync();

    expect(maya.questionFiles()).toEqual(priya.questionFiles());
    const { questions } = await maya.json('questions');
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
      expect(priya.read(`questions/alpha/Q-000${n}.md`)).toContain(text);
    }
    expect(await lintErrors(priya)).toBe(0);
  });

  it('a question that is changed again after it was asked moves with its changes', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await priya.lore('ask', 'alpha', 'From priya.');
    await priya.sync();
    // Maya asks on her own topic, then acknowledges and answers it, in separate commits.
    await maya.lore('ask', 'alpha', 'Note to self.');
    maya.commit('ask');
    await maya.lore('ack', 'Q-0001');
    maya.commit('ack');
    await maya.lore('resolve', 'Q-0001', '--in', 'TL;DR');
    maya.commit('resolve');

    expect((await maya.sync()).renumbered).toMatchObject([{ from: 'Q-0001', to: 'Q-0002' }]);
    expect(maya.read('questions/alpha/Q-0001.md')).toMatch(/status: open[\s\S]*From priya\./);
    expect(maya.read('questions/alpha/Q-0002.md')).toMatch(
      /id: Q-0002[\s\S]*status: answered[\s\S]*answered_in: TL;DR[\s\S]*Note to self\./,
    );
    expect(maya.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
    expect(await lintErrors(maya)).toBe(0);
  });

  it('three clones in turn', async () => {
    const team = (await makeTeam('maya', 'priya', 'omar')) as [Clone, Clone, Clone];
    for (const clone of team) await clone.lore('ask', 'alpha', `From ${clone.user}.`);
    for (const clone of team) await clone.sync();
    for (const clone of team) {
      await clone.sync();
      expect(clone.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002', 'alpha/Q-0003']);
      expect(clone.read('questions/alpha/Q-0003.md')).toContain('From omar.');
    }
  });

  it('works when the repository predates the counter merge rule', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    maya.write('.gitattributes', '');
    await maya.sync();
    await priya.sync();
    for (const text of ['m1', 'm2']) await maya.lore('ask', 'alpha', text);
    maya.write('.gitattributes', '');
    await maya.sync();
    await priya.lore('ask', 'beta', 'p1');
    priya.write('.gitattributes', '');
    await priya.sync();
    expect(priya.read('counters.json')).not.toContain('<<<<');
    expect((await priya.json('ask', 'beta', 'p2')).id).toBe('Q-0004');
    expect(await lintErrors(priya)).toBe(0);
  });

  it('never reuses a deleted number, even when the counter itself conflicts', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    maya.write('.gitattributes', '');
    await maya.sync();
    await priya.sync();
    for (const text of ['m1', 'm2', 'm3']) await maya.lore('ask', 'alpha', text);
    maya.write('.gitattributes', '');
    maya.commit();
    maya.git('rm', '--quiet', 'questions/alpha/Q-0003.md');
    await maya.sync();
    await priya.lore('ask', 'beta', 'p1');
    priya.write('.gitattributes', '');
    expect(await priya.sync()).toMatchObject({
      renumbered: [{ from: 'Q-0001', to: 'Q-0004' }],
    });
  });

  it('never hands out a number again, even after a question file is deleted', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore('ask', 'alpha', 'One.');
    await maya.lore('ask', 'alpha', 'Two.');
    maya.commit();
    maya.git('rm', '--quiet', 'questions/alpha/Q-0002.md');
    await maya.sync();
    await priya.sync();
    expect((await priya.json('ask', 'alpha', 'Three.')).id).toBe('Q-0003');
  });
});

describe('questions that only look like collisions', () => {
  it('rewording a question while its owner acknowledges it is one question', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await priya.lore('ask', 'alpha', 'First wording.');
    await priya.sync();
    await maya.sync();
    const path = 'questions/alpha/Q-0001.md';
    priya.write(path, priya.read(path).replace('First wording.', 'Better wording.'));
    await maya.lore('ack', 'Q-0001');
    await maya.sync();
    expect(await priya.sync()).toMatchObject({ renumbered: [] });
    expect(priya.read(path)).toMatch(/status: acknowledged[\s\S]*Better wording\./);
    expect(priya.questionFiles()).toEqual(['alpha/Q-0001']);
  });

  it('one question that arrived by two routes is not doubled', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const path = 'questions/alpha/Q-0001.md';
    await priya.lore('ask', 'alpha', 'Sent by mail as well.');
    maya.write(path, priya.read(path));
    await maya.lore('ack', 'Q-0001');
    await maya.sync();
    priya.commit();
    priya.git('fetch', '--quiet', 'origin');
    const collisions = findCollisions(priya.ws);
    expect(collisions).toEqual([]);
    expect(priya.tryGit('rebase', '--quiet', 'origin/main')).toBe(false);
    expect(settleNumberConflicts(priya.ws, collisions)).toEqual([path]);
  });

  it('nothing is a collision before the first fetch, or without a remote', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    await maya.lore('ask', 'alpha', 'One.');
    maya.commit();
    expect(findCollisions(maya.ws)).toEqual([]);
    maya.git('remote', 'remove', 'origin');
    expect(findCollisions(maya.ws)).toEqual([]);
    expect(renumberDuplicates(maya.ws)).toEqual([]);
  });
});

describe('conflicts that need a person', () => {
  it('two answers to the same question are left alone', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const topic = maya.read('topics/alpha.md').replace('co_owners: []', 'co_owners: [priya]');
    maya.write('topics/alpha.md', topic);
    await maya.lore('ask', 'alpha', 'Which one?');
    await maya.sync();
    await priya.sync();
    await maya.lore('resolve', 'Q-0001', '--in', 'Findings');
    await priya.lore('resolve', 'Q-0001', '--wontfix', 'Out of scope.');
    await maya.sync();
    priya.commit();
    priya.git('fetch', '--quiet', 'origin');
    const collisions = findCollisions(priya.ws);
    expect(collisions).toEqual([]);
    expect(priya.tryGit('rebase', '--quiet', 'origin/main')).toBe(false);
    expect(settleNumberConflicts(priya.ws, collisions)).toEqual(['questions/alpha/Q-0001.md']);
    expect(priya.tryGit('rebase', '--abort')).toBe(true);
    expect(priya.read('questions/alpha/Q-0001.md')).toContain('Out of scope.');
  });

  it('a topic conflict is reported while numbering is settled', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    for (const clone of [maya, priya]) {
      await clone.lore('ask', 'alpha', `From ${clone.user}.`);
      const summary = `summary: Changed by ${clone.user}.`;
      clone.write(
        'topics/beta.md',
        clone.read('topics/beta.md').replace(/^summary: .*$/m, summary),
      );
    }
    await maya.sync();
    priya.commit();
    priya.git('fetch', '--quiet', 'origin');
    const collisions = findCollisions(priya.ws);
    expect(collisions.map(({ path }) => path)).toEqual(['questions/alpha/Q-0001.md']);
    expect(priya.tryGit('rebase', '--quiet', 'origin/main')).toBe(false);
    expect(settleNumberConflicts(priya.ws, collisions)).toEqual(['topics/beta.md']);
    expect(priya.read('questions/alpha/Q-0001.md')).toContain('From maya.');
  });
});

describe('duplicates that plain git let through', () => {
  it('are reported by lint and refused by ack and resolve', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore('ask', 'alpha', 'From maya.');
    await priya.lore('ask', 'beta', 'From priya.');
    maya.plainSync();
    priya.plainSync();
    maya.plainSync();
    const lint = JSON.parse((await cli(maya.root, ['lint', '--json'], { user: 'maya' })).out);
    expect(lint.issues).toMatchObject([
      {
        file: 'questions/beta/Q-0001.md',
        rule: 'duplicate-id',
        message: 'id Q-0001 is also used by questions/alpha/Q-0001.md. "lore sync" renumbers it.',
      },
    ]);
    const { code, out } = await cli(maya.root, ['ack', 'Q-0001', '--json'], { user: 'maya' });
    expect(code).toBe(1);
    expect(JSON.parse(out).error.message).toContain('used by more than one question');
  });

  it('the one asked first keeps the number when both are published', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const question = (by: string, at: string) =>
      `---\nid: Q-0001\ntopic: x\nasked_by: ${by}\nasked_at: ${at}\nstatus: open\n---\nFrom ${by}.\n`;
    maya.write('questions/alpha/Q-0001.md', question('maya', '2026-11-25T12:00:00+05:30'));
    maya.write('questions/beta/Q-0001.md', question('priya', '2026-11-25T06:00:00+00:00'));
    maya.plainSync();
    priya.plainSync();
    // 12:00+05:30 is 06:30 UTC, so priya asked first.
    expect(renumberDuplicates(priya.ws)).toMatchObject([
      { from: 'Q-0001', to: 'Q-0002', topic: 'alpha' },
    ]);
    expect(renumberDuplicates(priya.ws)).toEqual([]);
  });
});
