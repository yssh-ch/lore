import { describe, expect, it } from 'vitest';
import { connect } from '../mcp/connect.js';
import { type Clone, makeTeam } from '../team.js';

/** Flows A, B and C of spec Section 4, with each person's AI on its own clone and server. */
describe('flows through MCP alone', () => {
  it('A: research a new topic; B: a teammate finds it; C: their question comes back answered', async () => {
    const [mayaClone, priyaClone] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const maya = await connect(mayaClone.root, 'maya');
    const priya = await connect(priyaClone.root, 'priya');

    // A. Maya: "Research vector databases."
    expect((await maya.call('get_my_attention')).message).toBe('Nothing needs you right now.');
    const first = await maya.call('check_before_research', { query: 'vector databases' });
    expect(first).toMatchObject({ recommendation: 'create_new', topic: null });
    const { slug } = await maya.call('create_topic', {
      title: 'Vector databases',
      summary: 'Which vector database to use, and when Postgres is enough.',
      tags: ['ai', 'search'],
    });
    for (const [text, source] of [
      [
        'Postgres with pgvector was fast enough up to two million rows.',
        'https://example.com/load',
      ],
      ['Managed services cost about three times as much.', 'Vendor quotes, 2026-11-20'],
    ]) {
      await maya.call('add_finding', { slug, text, confidence: 'high', sources: [source] });
    }
    await maya.call('update_topic', {
      slug,
      section: 'TL;DR',
      content: '- Start with pgvector.\n- Revisit above two million rows.',
    });
    expect(await maya.call('commit_and_sync')).toMatchObject({
      status: 'synced',
      commit: { subject: 'lore: create vector-databases (maya)' },
    });

    // B. Priya: "Which vector database should we use?"
    await priya.call('commit_and_sync'); // what a session start brings in
    const check = await priya.call('check_before_research', {
      query: 'which vector database should we use',
    });
    expect(check).toMatchObject({
      recommendation: 'read_existing',
      topic: slug,
      matches: [{ owner: 'maya', reviewed: '2026-11-25', status: 'active' }],
    });
    const topic = await priya.call('read_topic', { slug });
    expect(topic.body).toContain('Start with pgvector.');
    expect(topic.frontmatter).toMatchObject({ owner: 'maya', reviewed: '2026-11-25' });
    // It does not say what happens beyond that, and she may not edit it.
    const edit = { slug, text: 'Mine.', confidence: 'low', sources: [] };
    expect((await priya.fail('add_finding', edit)).code).toBe('NOT_OWNER');
    const asked = await priya.call('ask_question', {
      slug,
      text: 'Does pgvector hold up beyond two million rows?',
      context: 'We expect five million by spring.',
    });
    expect(asked).toMatchObject({ id: 'Q-0001', owner: 'maya' });
    await priya.call('commit_and_sync', { message: 'ask about scale' });

    // C. Maya's next session.
    await maya.call('commit_and_sync');
    const attention = await maya.call('get_my_attention');
    expect(attention.pending_questions).toMatchObject([
      { id: 'Q-0001', asked_by: 'priya', topic_title: 'Vector databases', status: 'open' },
    ]);
    await maya.call('acknowledge_question', { id: 'Q-0001' });
    await maya.call('add_finding', {
      slug,
      text: 'Stayed under 80 ms up to six million rows with an HNSW index.',
      confidence: 'medium',
      sources: ['https://example.com/load'],
    });
    await maya.call('resolve_question', {
      id: 'Q-0001',
      status: 'answered',
      answered_in: 'Findings',
    });
    await maya.call('commit_and_sync');

    await priya.call('commit_and_sync');
    const { questions } = await priya.call('get_pending_questions', { slug, status: 'answered' });
    expect(questions).toMatchObject([{ id: 'Q-0001', answered_in: 'Findings' }]);
    const answer = await priya.call('read_topic', { slug });
    expect(answer.body).toContain('six million rows');
    expect(answer.pending_questions).toEqual([]);

    expect((await priyaClone.json('lint')).errors).toBe(0);
    expect(priyaClone.subjects(4)).toEqual([
      'lore: update vector-databases (maya)',
      'lore: ask about scale (priya)',
      'lore: create vector-databases (maya)',
      'set up the workspace',
    ]);
  });

  it('history and status: how a topic came about, and the team at a glance', async () => {
    const [clone] = (await makeTeam('maya')) as [Clone];
    const maya = await connect(clone.root, 'maya');
    const finding = { slug: 'alpha', text: 'New.', confidence: 'low', sources: ['A call'] };
    await maya.call('add_finding', finding);
    await maya.call('commit_and_sync');
    const history = await maya.call('get_topic_history', { slug: 'alpha' });
    expect(history.entries).toMatchObject([
      { author: 'Maya Okafor', subject: 'lore: update alpha (maya)' },
      { author: 'maya', subject: 'set up the workspace' },
    ]);
    const one = await maya.call('get_topic_history', { slug: 'alpha', limit: 1 });
    expect(one.entries).toHaveLength(1);
    expect(await maya.call('get_team_status')).toMatchObject({
      topics: 2,
      owners: [{ owner: 'maya', topics: 2 }],
    });
  });

  it('a conflict comes back as SYNC_CONFLICT with what to do', async () => {
    const [mayaClone, priyaClone] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const summary = (clone: Clone) =>
      clone.read('topics/alpha.md').replace(/^summary: .*$/m, `summary: By ${clone.user}.`);
    for (const clone of [mayaClone, priyaClone]) clone.write('topics/alpha.md', summary(clone));
    await (await connect(mayaClone.root, 'maya')).call('commit_and_sync');
    const error = await (await connect(priyaClone.root, 'priya')).fail('commit_and_sync');
    expect(error.code).toBe('SYNC_CONFLICT');
    expect(error.message).toContain('git pull --rebase');
  });

  it('a secret does not leave the computer', async () => {
    const [clone] = (await makeTeam('maya')) as [Clone];
    const maya = await connect(clone.root, 'maya');
    const text = `Use AKIA${'A1B2C3D4E5F6G7H8'}.`;
    await maya.call('add_finding', { slug: 'alpha', text, confidence: 'low', sources: [] });
    const error = await maya.fail('commit_and_sync');
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toContain('looks like a secret');
  });
});
