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
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await priya.lore('ask', 'alpha', 'Does it scale?');
    await priya.sync();
    expect(await maya.sync()).toMatchObject({
      status: 'synced',
      received: { commits: 1, topics: [], questions: ['Q-0001'] },
    });
    expect((await maya.json('attention')).pending_questions).toMatchObject([{ id: 'Q-0001' }]);
    await maya.lore('ack', 'Q-0001');
    await maya.lore(...finding('alpha', 'It scales.'));
    await maya.lore('resolve', 'Q-0001', '--in', 'Findings');
    await maya.sync();
    expect(await priya.sync()).toMatchObject({
      received: { commits: 1, topics: ['alpha'], questions: ['Q-0001'] },
    });
    const { questions } = await priya.json('questions', '--status', 'answered');
    expect(questions).toMatchObject([{ id: 'Q-0001', answered_in: 'Findings' }]);
  });

  it('works with simultaneous edits on different topics and different new questions', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await priya.lore('new', 'Gamma', '--summary', 'The third topic.');
    await priya.sync();
    await maya.sync();

    for (let round = 1; round <= 3; round++) {
      // Both work without seeing each other: on their own topics...
      await maya.lore(...finding('alpha', `Maya's finding ${round}.`));
      await maya.lore(...finding('beta', `Another by maya ${round}.`));
      await priya.lore(...finding('gamma', `Priya's finding ${round}.`));
      // ...and with new questions, on the same topic and on different ones.
      await maya.lore('ask', 'gamma', `Maya asks ${round}.`);
      await priya.lore('ask', 'alpha', `Priya asks ${round}.`);
      await maya.lore('ask', 'alpha', `Maya notes ${round}.`);
      await priya.lore('ask', 'gamma', `Priya notes ${round}.`);
      await maya.sync();
      await priya.sync();
      await maya.sync();
    }

    expect(head(maya)).toBe(head(priya));
    for (const clone of [maya, priya]) {
      const { questions } = await clone.json('questions');
      expect(questions).toHaveLength(12);
      expect(new Set(questions.map(({ id }: { id: string }) => id)).size).toBe(12);
      const asked = questions.map((q: { asked_by: string; topic: string; text: string }) =>
        [q.asked_by, q.topic, q.text].join(' '),
      );
      for (const round of [1, 2, 3]) {
        expect(asked).toContain(`maya gamma Maya asks ${round}.`);
        expect(asked).toContain(`priya alpha Priya asks ${round}.`);
        expect(asked).toContain(`maya alpha Maya notes ${round}.`);
        expect(asked).toContain(`priya gamma Priya notes ${round}.`);
        expect(clone.read('topics/alpha.md')).toContain(`Maya's finding ${round}.`);
        expect(clone.read('topics/gamma.md')).toContain(`Priya's finding ${round}.`);
      }
      expect(await lintErrors(clone)).toBe(0);
    }
  });

  it('works when both sync at the very same moment', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await priya.lore('ask', 'alpha', 'From priya.');
    await maya.lore('ask', 'alpha', 'From maya.');
    maya.commit('maya asks');
    // Maya's work reaches the remote after priya has fetched and before she pushes.
    const hook = join(priya.root, '.git/hooks/pre-push');
    writeFileSync(
      hook,
      `#!/bin/sh\nrm -f "$0"\ncd "${maya.root}" && unset GIT_DIR && git push --quiet origin HEAD:main\n`,
    );
    chmodSync(hook, 0o755);
    const result = await priya.sync();
    expect(existsSync(hook)).toBe(false);
    expect(result).toMatchObject({
      status: 'synced',
      received: { commits: 1, questions: ['Q-0001'] },
      renumbered: [{ from: 'Q-0001', to: 'Q-0002', topic: 'alpha' }],
    });
    await maya.sync();
    expect(maya.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
    expect(maya.read('questions/alpha/Q-0001.md')).toContain('From maya.');
  });
});

describe('what is committed', () => {
  it('follows the standard message', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    const last = async (clone: Clone, message?: string) => {
      await clone.sync(message);
      return clone.subjects(1)[0];
    };
    await maya.lore(...finding('alpha', 'One.'));
    expect(await last(maya)).toBe('lore: update alpha (maya)');
    await maya.lore('new', 'Delta', '--summary', 'S.');
    expect(await last(maya)).toBe('lore: create delta (maya)');
    await priya.lore('ask', 'alpha', 'Why?');
    expect(await last(priya)).toBe('lore: ask alpha (priya)');
    await maya.sync();
    await maya.lore('ack', 'Q-0001');
    expect(await last(maya)).toBe('lore: acknowledge alpha (maya)');
    await maya.lore('resolve', 'Q-0001', '--in', 'Findings');
    expect(await last(maya)).toBe('lore: answer alpha (maya)');
    await maya.lore('ask', 'alpha', 'Two?');
    await maya.lore('ask', 'beta', 'Three?');
    expect(await last(maya)).toBe('lore: ask alpha, beta (maya)');
    await maya.lore('resolve', 'Q-0002', '--wontfix', 'No.');
    expect(await last(maya)).toBe('lore: close alpha (maya)');
    await maya.lore(...finding('alpha', 'Two.'));
    await maya.lore('ask', 'beta', 'Four?');
    expect(await last(maya)).toBe('lore: update alpha, beta (maya)');
    for (const name of ['E1', 'E2', 'E3', 'E4']) await maya.lore('new', name, '--summary', 'S.');
    expect(await last(maya)).toBe('lore: create 4 topics (maya)');
    maya.write('lore.config.yaml', `${maya.read('lore.config.yaml')}# note\n`);
    expect(await last(maya)).toBe('lore: update workspace (maya)');
    maya.git('rm', '--quiet', 'topics/e4.md');
    expect(await last(maya)).toBe('lore: delete e4 (maya)');
  });

  it('takes a message, with or without the prefix and the name', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    const last = async (message: string) => {
      await maya.lore(...finding('alpha', message));
      await maya.sync(message);
      return maya.git('log', '-1', '--format=%B').trim();
    };
    const file = '- update topics/alpha.md';
    expect(await last('add load test results')).toBe(
      `lore: add load test results (maya)\n\n${file}`,
    );
    expect(await last('lore: add more (maya)')).toBe(`lore: add more (maya)\n\n${file}`);
    expect(await last('Headline\n\nWith details.\nTwo lines.')).toBe(
      `lore: Headline (maya)\n\nWith details.\nTwo lines.\n\n${file}`,
    );
    expect(await last('"quotes" $(echo no) `x` -- --amend')).toBe(
      `lore: "quotes" $(echo no) \`x\` -- --amend (maya)\n\n${file}`,
    );
  });

  it('reports the commit and lists every file in its body', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    await maya.lore('ask', 'alpha', 'Why?');
    const { commit, sent, message } = await maya.sync();
    expect(commit).toEqual({
      hash: expect.stringMatching(/^[0-9a-f]{10}$/),
      subject: 'lore: ask alpha (maya)',
      files: ['counters.json', 'questions/alpha/Q-0001.md'],
    });
    expect(head(maya).startsWith(commit.hash)).toBe(true);
    expect(sent).toBe(1);
    expect(message).toBe('Synced: sent 1 commit, received 0 commits.');
    expect(maya.git('log', '-1', '--format=%b').trim()).toBe(
      '- add counters.json\n- ask questions/alpha/Q-0001.md',
    );
  });

  it('reports the hash that teammates will see, even after its commit was replayed', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore('ask', 'alpha', 'From maya.');
    await priya.lore('ask', 'alpha', 'From priya.');
    await priya.lore('new', 'Gamma', '--summary', 'S.');
    await maya.sync();
    const { commit, renumbered, sent } = await priya.sync();
    expect(renumbered).toHaveLength(1);
    expect(sent).toBe(2); // the work, and the new number
    expect(priya.git('log', '-1', '--format=%s', commit.hash).trim()).toBe(commit.subject);
    await maya.sync();
    expect(maya.git('log', '-1', '--format=%s', commit.hash).trim()).toBe(commit.subject);
    expect(maya.subjects(2)).toEqual([
      'lore: renumber Q-0001 to Q-0002 on alpha (priya)',
      'lore: update alpha, gamma (priya)',
    ]);
  });

  it('is attributed to the member when git does not know who it is', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    await maya.lore(...finding('alpha', 'One.'));
    await maya.sync();
    expect(maya.git('log', '-1', '--format=%an <%ae>').trim()).toBe(
      'Maya Okafor <maya@lore.invalid>',
    );
  });

  it("uses git's own identity when there is one", async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    maya.git('config', 'user.name', 'M. Okafor');
    maya.git('config', 'user.email', 'm@example.com');
    await maya.lore(...finding('alpha', 'One.'));
    await maya.sync();
    expect(maya.git('log', '-1', '--format=%an <%ae>').trim()).toBe('M. Okafor <m@example.com>');
  });

  it('leaves everything that is not Lore alone', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    maya.write('src/app.ts', 'one');
    maya.commit('code');
    await maya.sync();
    await priya.sync();

    priya.write('src/app.ts', 'edited');
    priya.write('src/staged.ts', 'staged');
    priya.write('src/new.ts', 'untracked');
    priya.git('add', 'src/staged.ts');
    await priya.lore('ask', 'alpha', 'Why?');
    await maya.lore(...finding('alpha', 'One.'));
    await maya.sync();
    const { commit, warnings } = await priya.sync();
    expect(commit.files).toEqual(['counters.json', 'questions/alpha/Q-0001.md']);
    expect(warnings).toEqual([]);
    expect(priya.read('src/app.ts')).toBe('edited');
    expect(priya.read('src/new.ts')).toBe('untracked');
    expect(
      priya
        .git('status', '--porcelain')
        .trim()
        .split('\n')
        .map((line) => line.trim()),
    ).toEqual(['M src/app.ts', 'A  src/staged.ts', '?? src/new.ts']);
    expect(priya.git('stash', 'list')).toBe('');
    expect(priya.read('topics/alpha.md')).toContain('One.');
  });

  it('says where other work went when it cannot be put back', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    maya.write('notes.txt', 'original\n');
    maya.commit('notes');
    await maya.sync();
    await priya.sync();
    maya.write('notes.txt', "maya's version\n");
    maya.commit('notes');
    await maya.sync();
    priya.write('notes.txt', "priya's draft\n");
    await priya.lore('ask', 'alpha', 'Why?');
    const result = await priya.json('sync');
    expect(result.status).toBe('synced');
    expect(result.warnings).toEqual([expect.stringContaining('git stash pop')]);
    expect(priya.git('stash', 'show', '-p', 'stash@{0}')).toContain("priya's draft");
  });

  it('includes files that were deleted, however they were deleted', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    for (const text of ['One.', 'Two.', 'Three.']) await maya.lore('ask', 'alpha', text);
    await maya.sync();
    maya.git('rm', '--quiet', 'questions/alpha/Q-0001.md'); // staged
    execFileSync('rm', [join(maya.root, 'questions/alpha/Q-0002.md')]); // not staged
    expect((await maya.sync()).commit.files).toHaveLength(2);
    await priya.sync();
    expect(priya.questionFiles()).toEqual(['alpha/Q-0003']);
  });
});

describe('the setup for AI assistants', () => {
  it('is shared when it made the files', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore('install-agent-instructions');
    const { commit } = await maya.sync();
    expect([...commit.files].sort()).toEqual([
      ...['.claude/skills/lore/SKILL.md', '.mcp.json', 'AGENTS.md', 'CLAUDE.md'],
    ]);
    await priya.sync();
    expect(priya.read('CLAUDE.md')).toContain('## Lore team memory');
    expect(JSON.parse(priya.read('.mcp.json')).mcpServers.lore.command).toBe('lore-mcp');
  });

  it('is shared again when a later version of Lore refreshes its own files', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    await maya.lore('install-agent-instructions');
    for (const path of ['CLAUDE.md', '.claude/skills/lore/SKILL.md']) {
      maya.write(path, maya.read(path).replace('never', 'seldom').replace('Never', 'Seldom'));
    }
    maya.commit('what an older version wrote');
    const { files, warnings } = await maya.json('install-agent-instructions');
    expect(files.map(({ action }: { action: string }) => action)).toEqual([
      ...['updated', 'kept', 'kept', 'updated'],
    ]);
    expect(warnings).toEqual([]);
    expect([...(await maya.sync()).commit.files].sort()).toEqual([
      ...['.claude/skills/lore/SKILL.md', 'CLAUDE.md'],
    ]);
  });

  it('is left alone when people wrote in the files, before or after', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    maya.write('CLAUDE.md', '# Private notes, not ready to share\n');
    maya.write('.mcp.json', '{"mcpServers": {"internal": {"command": "x"}}}');
    await maya.lore('install-agent-instructions');
    maya.write('AGENTS.md', `${maya.read('AGENTS.md')}\nA draft of mine.\n`);
    expect((await maya.sync()).commit.files).toEqual(['.claude/skills/lore/SKILL.md']);

    // And once git knows a file, changes to it are its author's to commit.
    maya.commit('share it all');
    maya.write('CLAUDE.md', `${maya.read('CLAUDE.md')}\nMore.\n`);
    await maya.lore('ask', 'alpha', 'Why?');
    expect((await maya.sync()).commit.files).toEqual([
      'counters.json',
      'questions/alpha/Q-0001.md',
    ]);
    expect(maya.git('status', '--porcelain').trim()).toBe('M CLAUDE.md');
  });

  it('warns when the workspace is only part of the repository', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    const inner = new Clone(join(maya.root, 'docs/lore'), 'maya');
    mkdirSync(inner.root, { recursive: true });
    execFileSync('rm', [join(maya.root, 'lore.config.yaml')]);
    await inner.lore('init');
    const { warnings } = await inner.json('install-agent-instructions');
    expect(warnings).toEqual([expect.stringContaining('inside a larger repository')]);
  });
});

describe('secrets', () => {
  it('are stopped before they are committed', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    const secret = `AKIA${'A1B2C3D4E5F6G7H8'}`;
    await maya.lore(...finding('alpha', `Log in with ${secret}.`));
    await maya.lore('ask', 'beta', 'An innocent question.');
    const before = head(maya);
    const error = await failSync(maya);
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toMatch(
      /Nothing was committed.*topics\/alpha\.md:\d+ \(AWS access key\)/,
    );
    expect(error.message).not.toContain(secret);
    expect(head(maya)).toBe(before);
    expect(maya.git('status', '--porcelain')).toContain('topics/alpha.md');

    maya.write('topics/alpha.md', maya.read('topics/alpha.md').replaceAll(secret, '[removed]'));
    expect((await maya.sync()).status).toBe('synced');
  });
});

describe('a workspace inside a larger repository', () => {
  it('syncs only its own folder', async () => {
    const base = tempDir();
    const remote = join(base, 'remote.git');
    const env = cleanEnv();
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', remote], { env });
    const clones: Clone[] = [];
    for (const user of ['maya', 'priya']) {
      execFileSync('git', ['clone', '--quiet', remote, join(base, user)], { env, stdio: 'ignore' });
      const outer = new Clone(join(base, user), user);
      outer.git('symbolic-ref', 'HEAD', 'refs/heads/main');
      clones.push(outer);
    }
    const [outerMaya, outerPriya] = clones as [Clone, Clone];
    outerMaya.write('README.md', 'code');
    outerMaya.write('topics/not-lore.md', 'a folder of the same name at the top');
    const maya = new Clone(join(base, 'maya/docs/lore'), 'maya');
    mkdirSync(maya.root, { recursive: true });
    await maya.lore('init');
    maya.write(
      'lore.config.yaml',
      'workspace: w\nmembers:\n  - handle: maya\n    name: Maya\n  - handle: priya\n    name: Priya\n',
    );
    await maya.lore('new', 'Alpha', '--summary', 'S.');
    const { commit } = await maya.json('sync');
    expect(commit.files).toContain('topics/alpha.md');
    expect(
      outerMaya.git('status', '--porcelain', '--untracked-files=all').trim().split('\n'),
    ).toEqual(['?? README.md', '?? topics/not-lore.md']);

    outerPriya.git('pull', '--quiet', 'origin', 'main');
    const priya = new Clone(join(base, 'priya/docs/lore'), 'priya');
    await priya.lore('ask', 'alpha', 'From priya.');
    await maya.lore('ask', 'alpha', 'From maya.');
    await maya.json('sync');
    expect(await priya.json('sync')).toMatchObject({
      status: 'synced',
      received: { topics: [], questions: ['Q-0001'] },
      renumbered: [{ from: 'Q-0001', to: 'Q-0002' }],
    });
    expect(priya.questionFiles()).toEqual(['alpha/Q-0001', 'alpha/Q-0002']);
    expect((await maya.json('history', 'alpha')).entries).toHaveLength(1);
  });
});

describe('the index', () => {
  it('knows what a sync brought in', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await priya.lore('reindex');
    await maya.lore('new', 'Zebra', '--summary', 'Stripes.');
    await maya.sync();
    await priya.sync();
    expect((await priya.json('search', 'zebra')).results).toMatchObject([{ slug: 'zebra' }]);
  });

  it('never fails a sync', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    execFileSync('rm', ['-rf', join(maya.root, '.lore')]);
    writeFileSync(join(maya.root, '.lore'), 'in the way');
    await maya.lore('ask', 'alpha', 'Why?');
    const result = await maya.json('sync');
    expect(result.status).toBe('synced');
    expect(result.warnings).toEqual([expect.stringContaining('lore reindex')]);
  });
});

describe('lore history', () => {
  it('lists who changed a topic, newest first', async () => {
    const [maya, priya] = (await makeTeam('maya', 'priya')) as [Clone, Clone];
    await maya.lore(...finding('alpha', 'One.'));
    await maya.sync();
    await maya.lore(...finding('beta', 'Elsewhere.'));
    await maya.lore('ask', 'alpha', 'Not a change to the topic.');
    await maya.sync();
    await maya.lore(...finding('alpha', 'Two; with "quotes".'));
    await maya.sync('second finding');
    await priya.sync();
    const { entries, message } = await priya.json('history', 'alpha');
    expect(message).toBe('3 commits changed topics/alpha.md.');
    expect(entries).toEqual([
      {
        hash: expect.stringMatching(/^[0-9a-f]+$/),
        date: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        author: 'Maya Okafor',
        subject: 'lore: second finding (maya)',
      },
      expect.objectContaining({ subject: 'lore: update alpha (maya)' }),
      expect.objectContaining({ subject: 'set up the workspace', author: 'maya' }),
    ]);
    expect((await priya.json('history', 'alpha', '--limit', '1')).entries).toHaveLength(1);
    expect(await priya.lore('history', 'alpha')).toMatch(
      /^[0-9a-f]+ {2}\d{4}-\d\d-\d\d {2}Maya Okafor {2}lore: second finding \(maya\)\n/,
    );
  });

  it('explains when there is none', async () => {
    const [maya] = (await makeTeam('maya')) as [Clone];
    await maya.lore('new', 'Fresh', '--summary', 'S.');
    expect(await maya.json('history', 'fresh')).toEqual({
      message: 'topics/fresh.md has not been committed yet.',
      slug: 'fresh',
      entries: [],
    });
    const run = async (...args: string[]) =>
      JSON.parse((await cli(maya.root, ['history', ...args, '--json'])).out).error.code;
    expect(await run('nope')).toBe('NOT_FOUND');
    expect(await run('../x')).toBe('INVALID_INPUT');
    expect(await run('alpha', '--limit', '0')).toBe('INVALID_INPUT');
  });

  it('works before the first commit and refuses outside git', async () => {
    const maya = new Clone(tempDir(), 'maya');
    await maya.lore('init');
    await maya.lore('new', 'Alpha', '--summary', 'S.');
    expect((await maya.json('history', 'alpha')).entries).toEqual([]);
    execFileSync('rm', ['-rf', join(maya.root, '.git')]);
    const { out } = await cli(maya.root, ['history', 'alpha', '--json']);
    expect(JSON.parse(out).error.code).toBe('INVALID_INPUT');
  });
});

it('commitAndSync rejects unknown input', () => {
  const root = tempDir();
  writeFileSync(join(root, 'lore.config.yaml'), 'workspace: w\nmembers: []\n');
  const run = () => commitAndSync(openAs(root, 'maya', now), { nope: 1 } as never);
  expect(run).toThrow(LoreError);
});
