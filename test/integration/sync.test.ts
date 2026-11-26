import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commitAndSync } from '../../src/core/index.js';
import { LoreError } from '../../src/schemas/index.js';
import { cleanEnv, cli, now, openAs, tempDir } from '../helpers.js';
import { Clone, makeTeam } from '../team.js';

const lintErrors = async (clone: Clone) => (await clone.json('lint')).errors;

const finding = (slug: string, text: string) => [
  ...['finding', slug, text, '--confidence', 'high', '--source', `https://example.com/${slug}`],
];

/** Run `lore sync` and expect it to fail with an error. */
async function failSync(
  clone: Clone,
  ...args: string[]
): Promise<{ code: string; message: string }> {
  const { code, out } = await cli(clone.root, ['sync', '--json', ...args], { user: clone.user });
  expect(code).toBe(1);
  return JSON.parse(out).error;
}

const head = (clone: Clone) => clone.git('rev-parse', 'HEAD').trim();

/**
 * M4 is done when "the two-user simulation also works with simultaneous edits
 * on different topics and different new questions" (spec Section 16).
 */
describe('M4 acceptance', () => {
  it('a question goes to the owner and the answer comes back, through lore sync', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userB.lore('ask', 'alpha', 'Does it scale?');
    await userB.sync();
    expect(await userA.sync()).toMatchObject({
      status: 'synced',
      received: { commits: 1, topics: [], questions: ['Q-0001'] },
    });
    expect((await userA.json('attention')).pending_questions).toMatchObject([{ id: 'Q-0001' }]);
    await userA.lore('ack', 'Q-0001');
    await userA.lore(...finding('alpha', 'It scales.'));
    await userA.lore('resolve', 'Q-0001', '--in', 'Findings');
    await userA.sync();
    expect(await userB.sync()).toMatchObject({
      received: { commits: 1, topics: ['alpha'], questions: ['Q-0001'] },
    });
    const { questions } = await userB.json('questions', '--status', 'answered');
    expect(questions).toMatchObject([{ id: 'Q-0001', answered_in: 'Findings' }]);
  });

  it('works with simultaneous edits on different topics and different new questions', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userB.lore('new', 'Gamma', '--summary', 'The third topic.');
    await userB.sync();
    await userA.sync();

    for (let round = 1; round <= 3; round++) {
      // Both work without seeing each other: on their own topics...
      await userA.lore(...finding('alpha', `User A's finding ${round}.`));
      await userA.lore(...finding('beta', `Another by user-a ${round}.`));
      await userB.lore(...finding('gamma', `User B's finding ${round}.`));
      // ...and with new questions, on the same topic and on different ones.
      await userA.lore('ask', 'gamma', `User A asks ${round}.`);
      await userB.lore('ask', 'alpha', `User B asks ${round}.`);
      await userA.lore('ask', 'alpha', `User A notes ${round}.`);
      await userB.lore('ask', 'gamma', `User B notes ${round}.`);
      await userA.sync();
      await userB.sync();
      await userA.sync();
    }

    expect(head(userA)).toBe(head(userB));
    for (const clone of [userA, userB]) {
      const { questions } = await clone.json('questions');
      expect(questions).toHaveLength(12);
      expect(new Set(questions.map(({ id }: { id: string }) => id)).size).toBe(12);
      const asked = questions.map((q: { asked_by: string; topic: string; text: string }) =>
        [q.asked_by, q.topic, q.text].join(' '),
      );
      for (const round of [1, 2, 3]) {
        expect(asked).toContain(`user-a gamma User A asks ${round}.`);
        expect(asked).toContain(`user-b alpha User B asks ${round}.`);
        expect(asked).toContain(`user-a alpha User A notes ${round}.`);
        expect(asked).toContain(`user-b gamma User B notes ${round}.`);
        expect(clone.read('topics/alpha.md')).toContain(`User A's finding ${round}.`);
        expect(clone.read('topics/gamma.md')).toContain(`User B's finding ${round}.`);
      }
      expect(await lintErrors(clone)).toBe(0);
    }
  });

  it('works when both sync at the very same moment', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userB.lore('ask', 'alpha', 'From user-b.');
    await userA.lore('ask', 'alpha', 'From user-a.');
    userA.commit('user-a asks');
    // User A's work reaches the remote after user-b has fetched and before she pushes.
    const hook = join(userB.root, '.git/hooks/pre-push');
    writeFileSync(
      hook,
      `#!/bin/sh\nrm -f "$0"\ncd "${userA.root}" && unset GIT_DIR && git push --quiet origin HEAD:main\n`,
    );
    chmodSync(hook, 0o755);
    const result = await userB.sync();
    expect(existsSync(hook)).toBe(false);
    expect(result).toMatchObject({
      status: 'synced',
      received: { commits: 1, questions: ['Q-0001'] },
      renumbered: [{ from: 'Q-0001', to: 'Q-0002', topic: 'alpha' }],
    });
    await userA.sync();
    expect(userA.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
    expect(userA.read('questions/alpha/Q-0001.md')).toContain('From user-a.');
  });
});

describe('what is committed', () => {
  it('follows the standard message', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    const last = async (clone: Clone, message?: string) => {
      await clone.sync(message);
      return clone.subjects(1)[0];
    };
    await userA.lore(...finding('alpha', 'One.'));
    expect(await last(userA)).toBe('lore: update alpha (user-a)');
    await userA.lore('new', 'Delta', '--summary', 'S.');
    expect(await last(userA)).toBe('lore: create delta (user-a)');
    await userB.lore('ask', 'alpha', 'Why?');
    expect(await last(userB)).toBe('lore: ask alpha (user-b)');
    await userA.sync();
    await userA.lore('ack', 'Q-0001');
    expect(await last(userA)).toBe('lore: acknowledge alpha (user-a)');
    await userA.lore('resolve', 'Q-0001', '--in', 'Findings');
    expect(await last(userA)).toBe('lore: answer alpha (user-a)');
    await userA.lore('ask', 'alpha', 'Two?');
    await userA.lore('ask', 'beta', 'Three?');
    expect(await last(userA)).toBe('lore: ask alpha, beta (user-a)');
    await userA.lore('resolve', 'Q-0002', '--wontfix', 'No.');
    expect(await last(userA)).toBe('lore: close alpha (user-a)');
    await userA.lore(...finding('alpha', 'Two.'));
    await userA.lore('ask', 'beta', 'Four?');
    expect(await last(userA)).toBe('lore: update alpha, beta (user-a)');
    for (const name of ['E1', 'E2', 'E3', 'E4']) await userA.lore('new', name, '--summary', 'S.');
    expect(await last(userA)).toBe('lore: create 4 topics (user-a)');
    userA.write('lore.config.yaml', `${userA.read('lore.config.yaml')}# note\n`);
    expect(await last(userA)).toBe('lore: update workspace (user-a)');
    userA.git('rm', '--quiet', 'topics/e4.md');
    expect(await last(userA)).toBe('lore: delete e4 (user-a)');
  });

  it('takes a message, with or without the prefix and the name', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    const last = async (message: string) => {
      await userA.lore(...finding('alpha', message));
      await userA.sync(message);
      return userA.git('log', '-1', '--format=%B').trim();
    };
    const file = '- update topics/alpha.md';
    expect(await last('add load test results')).toBe(
      `lore: add load test results (user-a)\n\n${file}`,
    );
    expect(await last('lore: add more (user-a)')).toBe(`lore: add more (user-a)\n\n${file}`);
    expect(await last('Headline\n\nWith details.\nTwo lines.')).toBe(
      `lore: Headline (user-a)\n\nWith details.\nTwo lines.\n\n${file}`,
    );
    expect(await last('"quotes" $(echo no) `x` -- --amend')).toBe(
      `lore: "quotes" $(echo no) \`x\` -- --amend (user-a)\n\n${file}`,
    );
  });

  it('reports the commit and lists every file in its body', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    await userA.lore('ask', 'alpha', 'Why?');
    const { commit, sent, message } = await userA.sync();
    expect(commit).toEqual({
      hash: expect.stringMatching(/^[0-9a-f]{10}$/),
      subject: 'lore: ask alpha (user-a)',
      files: ['counters.json', 'questions/alpha/Q-0001.md'],
    });
    expect(head(userA).startsWith(commit.hash)).toBe(true);
    expect(sent).toBe(1);
    expect(message).toBe('Synced: sent 1 commit, received 0 commits.');
    expect(userA.git('log', '-1', '--format=%b').trim()).toBe(
      '- add counters.json\n- ask questions/alpha/Q-0001.md',
    );
  });

  it('reports the hash that teammates will see, even after its commit was replayed', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore('ask', 'alpha', 'From user-a.');
    await userB.lore('ask', 'alpha', 'From user-b.');
    await userB.lore('new', 'Gamma', '--summary', 'S.');
    await userA.sync();
    const { commit, renumbered, sent } = await userB.sync();
    expect(renumbered).toHaveLength(1);
    expect(sent).toBe(2); // the work, and the new number
    expect(userB.git('log', '-1', '--format=%s', commit.hash).trim()).toBe(commit.subject);
    await userA.sync();
    expect(userA.git('log', '-1', '--format=%s', commit.hash).trim()).toBe(commit.subject);
    expect(userA.subjects(2)).toEqual([
      'lore: renumber Q-0001 to Q-0002 on alpha (user-b)',
      'lore: update alpha, gamma (user-b)',
    ]);
  });

  it('is attributed to the member when git does not know who it is', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    await userA.lore(...finding('alpha', 'One.'));
    await userA.sync();
    expect(userA.git('log', '-1', '--format=%an <%ae>').trim()).toBe(
      'User A <user-a@lore.invalid>',
    );
  });

  it("uses git's own identity when there is one", async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    userA.git('config', 'user.name', 'A. User');
    userA.git('config', 'user.email', 'a@example.com');
    await userA.lore(...finding('alpha', 'One.'));
    await userA.sync();
    expect(userA.git('log', '-1', '--format=%an <%ae>').trim()).toBe('A. User <a@example.com>');
  });

  it('leaves everything that is not Lore alone', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    userA.write('src/app.ts', 'one');
    userA.commit('code');
    await userA.sync();
    await userB.sync();

    userB.write('src/app.ts', 'edited');
    userB.write('src/staged.ts', 'staged');
    userB.write('src/new.ts', 'untracked');
    userB.git('add', 'src/staged.ts');
    await userB.lore('ask', 'alpha', 'Why?');
    await userA.lore(...finding('alpha', 'One.'));
    await userA.sync();
    const { commit, warnings } = await userB.sync();
    expect(commit.files).toEqual(['counters.json', 'questions/alpha/Q-0001.md']);
    expect(warnings).toEqual([]);
    expect(userB.read('src/app.ts')).toBe('edited');
    expect(userB.read('src/new.ts')).toBe('untracked');
    expect(
      userB
        .git('status', '--porcelain')
        .trim()
        .split('\n')
        .map((line) => line.trim()),
    ).toEqual(['M src/app.ts', 'A  src/staged.ts', '?? src/new.ts']);
    expect(userB.git('stash', 'list')).toBe('');
    expect(userB.read('topics/alpha.md')).toContain('One.');
  });

  it('says where other work went when it cannot be put back', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    userA.write('notes.txt', 'original\n');
    userA.commit('notes');
    await userA.sync();
    await userB.sync();
    userA.write('notes.txt', "user-a's version\n");
    userA.commit('notes');
    await userA.sync();
    userB.write('notes.txt', "user-b's draft\n");
    await userB.lore('ask', 'alpha', 'Why?');
    const result = await userB.json('sync');
    expect(result.status).toBe('synced');
    expect(result.warnings).toEqual([expect.stringContaining('git stash pop')]);
    expect(userB.git('stash', 'show', '-p', 'stash@{0}')).toContain("user-b's draft");
  });

  it('includes files that were deleted, however they were deleted', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    for (const text of ['One.', 'Two.', 'Three.']) await userA.lore('ask', 'alpha', text);
    await userA.sync();
    userA.git('rm', '--quiet', 'questions/alpha/Q-0001.md'); // staged
    execFileSync('rm', [join(userA.root, 'questions/alpha/Q-0002.md')]); // not staged
    expect((await userA.sync()).commit.files).toHaveLength(2);
    await userB.sync();
    expect(userB.questionFiles()).toEqual(['alpha/Q-0003']);
  });
});

describe('the setup for AI assistants', () => {
  it('is shared when it made the files', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore('install-agent-instructions');
    const { commit } = await userA.sync();
    expect([...commit.files].sort()).toEqual([
      ...['.claude/skills/lore/SKILL.md', '.mcp.json', 'AGENTS.md', 'CLAUDE.md'],
    ]);
    await userB.sync();
    expect(userB.read('CLAUDE.md')).toContain('## Lore team memory');
    expect(JSON.parse(userB.read('.mcp.json')).mcpServers.lore.command).toBe('lore-mcp');
  });

  it('is shared again when a later version of Lore refreshes its own files', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    await userA.lore('install-agent-instructions');
    for (const path of ['CLAUDE.md', '.claude/skills/lore/SKILL.md']) {
      userA.write(path, userA.read(path).replace('never', 'seldom').replace('Never', 'Seldom'));
    }
    userA.commit('what an older version wrote');
    const { files, warnings } = await userA.json('install-agent-instructions');
    expect(files.map(({ action }: { action: string }) => action)).toEqual([
      ...['updated', 'kept', 'kept', 'updated'],
    ]);
    expect(warnings).toEqual([]);
    expect([...(await userA.sync()).commit.files].sort()).toEqual([
      ...['.claude/skills/lore/SKILL.md', 'CLAUDE.md'],
    ]);
  });

  it('is left alone when people wrote in the files, before or after', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    userA.write('CLAUDE.md', '# Private notes, not ready to share\n');
    userA.write('.mcp.json', '{"mcpServers": {"internal": {"command": "x"}}}');
    await userA.lore('install-agent-instructions');
    userA.write('AGENTS.md', `${userA.read('AGENTS.md')}\nA draft of mine.\n`);
    expect((await userA.sync()).commit.files).toEqual(['.claude/skills/lore/SKILL.md']);

    // And once git knows a file, changes to it are its author's to commit.
    userA.commit('share it all');
    userA.write('CLAUDE.md', `${userA.read('CLAUDE.md')}\nMore.\n`);
    await userA.lore('ask', 'alpha', 'Why?');
    expect((await userA.sync()).commit.files).toEqual([
      'counters.json',
      'questions/alpha/Q-0001.md',
    ]);
    expect(userA.git('status', '--porcelain').trim()).toBe('M CLAUDE.md');
  });

  it('warns when the workspace is only part of the repository', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    const inner = new Clone(join(userA.root, 'docs/lore'), 'user-a');
    mkdirSync(inner.root, { recursive: true });
    execFileSync('rm', [join(userA.root, 'lore.config.yaml')]);
    await inner.lore('init');
    const { warnings } = await inner.json('install-agent-instructions');
    expect(warnings).toEqual([expect.stringContaining('inside a larger repository')]);
  });
});

describe('secrets', () => {
  it('are stopped before they are committed', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    const secret = `AKIA${'A1B2C3D4E5F6G7H8'}`;
    await userA.lore(...finding('alpha', `Log in with ${secret}.`));
    await userA.lore('ask', 'beta', 'An innocent question.');
    const before = head(userA);
    const error = await failSync(userA);
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toMatch(
      /Nothing was committed.*topics\/alpha\.md:\d+ \(AWS access key\)/,
    );
    expect(error.message).not.toContain(secret);
    expect(head(userA)).toBe(before);
    expect(userA.git('status', '--porcelain')).toContain('topics/alpha.md');

    userA.write('topics/alpha.md', userA.read('topics/alpha.md').replaceAll(secret, '[removed]'));
    expect((await userA.sync()).status).toBe('synced');
  });
});

describe('a workspace inside a larger repository', () => {
  it('syncs only its own folder', async () => {
    const base = tempDir();
    const remote = join(base, 'remote.git');
    const env = cleanEnv();
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', remote], { env });
    const clones: Clone[] = [];
    for (const user of ['user-a', 'user-b']) {
      execFileSync('git', ['clone', '--quiet', remote, join(base, user)], { env, stdio: 'ignore' });
      const outer = new Clone(join(base, user), user);
      outer.git('symbolic-ref', 'HEAD', 'refs/heads/main');
      clones.push(outer);
    }
    const [outerUserA, outerUserB] = clones as [Clone, Clone];
    outerUserA.write('README.md', 'code');
    outerUserA.write('topics/not-lore.md', 'a folder of the same name at the top');
    const userA = new Clone(join(base, 'user-a/docs/lore'), 'user-a');
    mkdirSync(userA.root, { recursive: true });
    await userA.lore('init');
    userA.write(
      'lore.config.yaml',
      'workspace: w\nmembers:\n  - handle: user-a\n    name: User A\n  - handle: user-b\n    name: User B\n',
    );
    await userA.lore('new', 'Alpha', '--summary', 'S.');
    const { commit } = await userA.json('sync');
    expect(commit.files).toContain('topics/alpha.md');
    expect(
      outerUserA.git('status', '--porcelain', '--untracked-files=all').trim().split('\n'),
    ).toEqual(['?? README.md', '?? topics/not-lore.md']);

    outerUserB.git('pull', '--quiet', 'origin', 'main');
    const userB = new Clone(join(base, 'user-b/docs/lore'), 'user-b');
    await userB.lore('ask', 'alpha', 'From user-b.');
    await userA.lore('ask', 'alpha', 'From user-a.');
    await userA.json('sync');
    expect(await userB.json('sync')).toMatchObject({
      status: 'synced',
      received: { topics: [], questions: ['Q-0001'] },
      renumbered: [{ from: 'Q-0001', to: 'Q-0002' }],
    });
    expect(userB.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
    expect((await userA.json('history', 'alpha')).entries).toHaveLength(1);
  });
});

describe('the index', () => {
  it('knows what a sync brought in', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userB.lore('reindex');
    await userA.lore('new', 'Zebra', '--summary', 'Stripes.');
    await userA.sync();
    await userB.sync();
    expect((await userB.json('search', 'zebra')).results).toMatchObject([{ slug: 'zebra' }]);
  });

  it('never fails a sync', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    execFileSync('rm', ['-rf', join(userA.root, '.lore')]);
    writeFileSync(join(userA.root, '.lore'), 'in the way');
    await userA.lore('ask', 'alpha', 'Why?');
    const result = await userA.json('sync');
    expect(result.status).toBe('synced');
    expect(result.warnings).toEqual([expect.stringContaining('lore reindex')]);
  });
});

describe('lore history', () => {
  it('lists who changed a topic, newest first', async () => {
    const [userA, userB] = (await makeTeam('user-a', 'user-b')) as [Clone, Clone];
    await userA.lore(...finding('alpha', 'One.'));
    await userA.sync();
    await userA.lore(...finding('beta', 'Elsewhere.'));
    await userA.lore('ask', 'alpha', 'Not a change to the topic.');
    await userA.sync();
    await userA.lore(...finding('alpha', 'Two; with "quotes".'));
    await userA.sync('second finding');
    await userB.sync();
    const { entries, message } = await userB.json('history', 'alpha');
    expect(message).toBe('3 commits changed topics/alpha.md.');
    expect(entries).toEqual([
      {
        hash: expect.stringMatching(/^[0-9a-f]+$/),
        date: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        author: 'User A',
        subject: 'lore: second finding (user-a)',
      },
      expect.objectContaining({ subject: 'lore: update alpha (user-a)' }),
      expect.objectContaining({ subject: 'set up the workspace', author: 'user-a' }),
    ]);
    expect((await userB.json('history', 'alpha', '--limit', '1')).entries).toHaveLength(1);
    expect(await userB.lore('history', 'alpha')).toMatch(
      /^[0-9a-f]+ {2}\d{4}-\d\d-\d\d {2}User A {2}lore: second finding \(user-a\)\n/,
    );
  });

  it('explains when there is none', async () => {
    const [userA] = (await makeTeam('user-a')) as [Clone];
    await userA.lore('new', 'Fresh', '--summary', 'S.');
    expect(await userA.json('history', 'fresh')).toEqual({
      message: 'topics/fresh.md has not been committed yet.',
      slug: 'fresh',
      entries: [],
    });
    const run = async (...args: string[]) =>
      JSON.parse((await cli(userA.root, ['history', ...args, '--json'])).out).error.code;
    expect(await run('nope')).toBe('NOT_FOUND');
    expect(await run('../x')).toBe('INVALID_INPUT');
    expect(await run('alpha', '--limit', '0')).toBe('INVALID_INPUT');
  });

  it('works before the first commit and refuses outside git', async () => {
    const userA = new Clone(tempDir(), 'user-a');
    await userA.lore('init');
    await userA.lore('new', 'Alpha', '--summary', 'S.');
    expect((await userA.json('history', 'alpha')).entries).toEqual([]);
    execFileSync('rm', ['-rf', join(userA.root, '.git')]);
    const { out } = await cli(userA.root, ['history', 'alpha', '--json']);
    expect(JSON.parse(out).error.code).toBe('INVALID_INPUT');
  });
});

it('commitAndSync rejects unknown input', () => {
  const root = tempDir();
  writeFileSync(join(root, 'lore.config.yaml'), 'workspace: w\nmembers: []\n');
  const run = () => commitAndSync(openAs(root, 'user-a', now), { nope: 1 } as never);
  expect(run).toThrow(LoreError);
});
