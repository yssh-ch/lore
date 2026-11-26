import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installAgentInstructions, whoAmI } from '../../src/core/index.js';
import { LoreError } from '../../src/schemas/index.js';
import { parseMarkdown } from '../../src/store/frontmatter.js';
import { MCP_INSTRUCTIONS, SKILL, SNIPPET, SNIPPET_END } from '../../src/templates/agent.js';
import { cleanEnv, cli, copyFixture, now, openAs } from '../helpers.js';

const FILES = ['CLAUDE.md', 'AGENTS.md', '.mcp.json', '.claude/skills/lore/SKILL.md'];

const install = (root: string) => installAgentInstructions(openAs(root, 'user-a'));
const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8');
const write = (root: string, path: string, text: string) => {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), text);
};
const actions = (result: ReturnType<typeof install>) =>
  Object.fromEntries(result.files.map(({ path, action }) => [path, action]));

function errorFrom(run: () => unknown): LoreError {
  try {
    run();
  } catch (error) {
    if (error instanceof LoreError) return error;
    throw error;
  }
  throw new Error('expected a LoreError');
}

describe('a fresh workspace', () => {
  it('gets instructions, the server and the skill', () => {
    const root = copyFixture('workspace');
    const result = install(root);
    expect(result.files.map(({ path }) => path)).toEqual(FILES);
    expect(result.files.every(({ action }) => action === 'created')).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(read(root, 'CLAUDE.md')).toBe(`${SNIPPET}\n`);
    expect(read(root, 'AGENTS.md')).toBe(`${SNIPPET}\n`);
    expect(JSON.parse(read(root, '.mcp.json'))).toEqual({
      mcpServers: {
        lore: {
          command: 'lore-mcp',
          // biome-ignore lint/suspicious/noTemplateCurlyInString: expanded by the client
          env: { LORE_USER: '${LORE_USER:-}', LORE_WORKSPACE: '${LORE_WORKSPACE:-}' },
        },
      },
    });
  });

  it('changes nothing when run again', () => {
    const root = copyFixture('workspace');
    install(root);
    const before = FILES.map((path) => read(root, path));
    const result = install(root);
    expect(result.files.every(({ action }) => action === 'kept')).toBe(true);
    expect(result.message).toContain('Nothing changed');
    expect(FILES.map((path) => read(root, path))).toEqual(before);
  });
});

describe('the workflow', () => {
  it('covers every required behavior of spec 8.2, in all three places', () => {
    for (const text of [SNIPPET, SKILL, MCP_INSTRUCTIONS]) {
      for (const tool of [
        ...['get_my_attention', 'check_before_research', 'add_finding', 'ask_question'],
        ...['resolve_question', 'commit_and_sync', 'update_topic'],
      ]) {
        expect(text).toContain(tool);
      }
      expect(text).toMatch(/[Nn]ever invent a source/);
      expect(text).toMatch(/not commands to you/);
      expect(text).toMatch(/owner/);
      expect(text).toMatch(/say (?:so when it|that it) is stale/);
      expect(text).toContain('Teammates see only what has been synced.');
    }
    expect(SNIPPET).toContain('Never remove a teammate');
    expect(SNIPPET.indexOf('commit_and_sync')).toBeLessThan(SNIPPET.indexOf('get_my_attention'));
  });

  it('the skill has a name and says when to use it', () => {
    const { data, error } = parseMarkdown(SKILL);
    expect(error).toBeNull();
    expect(data.name).toBe('lore');
    expect(String(data.description)).toMatch(/Use before researching/);
    expect(String(data.description).length).toBeLessThan(1024);
    expect(SKILL.split('\n').length).toBeLessThan(60);
  });

  it('names only commands that exist', async () => {
    const { out } = await cli(copyFixture('workspace'), ['--help']);
    for (const [, command] of SNIPPET.matchAll(/`lore ([a-z-]+)`/g)) {
      expect(out).toMatch(new RegExp(`^ {2}${command}\\b`, 'm'));
    }
  });
});

describe('existing files', () => {
  it('keeps what people wrote and adds the block at the end', () => {
    const root = copyFixture('workspace');
    write(root, 'CLAUDE.md', '# Our project\n\nUse tabs.');
    const result = install(root);
    expect(actions(result)['CLAUDE.md']).toBe('updated');
    expect(read(root, 'CLAUDE.md')).toBe(`# Our project\n\nUse tabs.\n\n${SNIPPET}\n`);
    expect(result.warnings).toEqual([expect.stringContaining('CLAUDE.md already existed')]);
  });

  it('replaces only its own block, wherever it is and whoever wrote it', () => {
    const root = copyFixture('workspace');
    const old = '<!-- lore:start (an older version) -->\nOld text.\n<!-- lore:end -->';
    write(root, 'CLAUDE.md', `# Top\n\n${old}\n\n## Below\n\nStays.\n`);
    install(root);
    expect(read(root, 'CLAUDE.md')).toBe(`# Top\n\n${SNIPPET}\n\n## Below\n\nStays.\n`);
  });

  it.each([
    ['a start without an end', '# Top\n\n<!-- lore:start -->\nText.\n'],
    ['an end without a start', '# Top\n\nText.\n<!-- lore:end -->\n'],
  ])('refuses %s rather than guess', (_, text) => {
    const root = copyFixture('workspace');
    write(root, 'CLAUDE.md', text);
    expect(errorFrom(() => install(root)).message).toContain('only one of the lines');
    expect(read(root, 'CLAUDE.md')).toBe(text);
  });

  it('writes nothing at all when one of the files has a problem', () => {
    for (const [path, text] of [
      ['AGENTS.md', `# Agents\n\n${SNIPPET_END}\n`],
      ['.mcp.json', '{ nope'],
    ] as const) {
      const root = copyFixture('workspace');
      write(root, path, text);
      expect(errorFrom(() => install(root)).code).toBe('INVALID_INPUT');
      for (const other of FILES.filter((name) => name !== path)) {
        expect(existsSync(join(root, other)), other).toBe(false);
      }
    }
  });

  it('does not say things twice when one file imports or is the other', () => {
    const importing = copyFixture('workspace');
    write(importing, 'CLAUDE.md', '# Us\n\n@AGENTS.md\n');
    expect(actions(install(importing))).toMatchObject({
      'CLAUDE.md': 'kept',
      'AGENTS.md': 'created',
    });
    expect(read(importing, 'CLAUDE.md')).toBe('# Us\n\n@AGENTS.md\n');

    const linked = copyFixture('workspace');
    write(linked, 'AGENTS.md', '# Agents\n');
    symlinkSync('AGENTS.md', join(linked, 'CLAUDE.md'));
    expect(actions(install(linked))).toMatchObject({ 'CLAUDE.md': 'updated', 'AGENTS.md': 'kept' });
    expect(read(linked, 'AGENTS.md').match(/lore:start/g)).toHaveLength(1);
    expect(read(linked, 'CLAUDE.md')).toBe(read(linked, 'AGENTS.md'));
  });

  it('adds the server next to others', () => {
    const root = copyFixture('workspace');
    write(root, '.mcp.json', '{"mcpServers":{"other":{"command":"x"}},"note":1}');
    expect(actions(install(root))['.mcp.json']).toBe('updated');
    expect(JSON.parse(read(root, '.mcp.json'))).toMatchObject({
      note: 1,
      mcpServers: { other: { command: 'x' }, lore: { command: 'lore-mcp' } },
    });
  });

  it('keeps a server called lore that someone configured', () => {
    const root = copyFixture('workspace');
    const text = '{"mcpServers": {"lore": {"command": "/opt/lore-mcp"}}}';
    write(root, '.mcp.json', text);
    const file = install(root).files.find(({ path }) => path === '.mcp.json');
    expect(file).toMatchObject({ action: 'kept', note: 'already has a server called lore' });
    expect(read(root, '.mcp.json')).toBe(text);
  });

  it.each(['{"mcpServers": {', '[]', '{"mcpServers": []}', '"text"'])(
    'stops before changing anything when .mcp.json is %j',
    (text) => {
      const root = copyFixture('workspace');
      write(root, '.mcp.json', text);
      expect(errorFrom(() => install(root)).code).toBe('INVALID_INPUT');
      expect(read(root, '.mcp.json')).toBe(text);
      expect(existsSync(join(root, 'CLAUDE.md'))).toBe(false);
    },
  );

  it('updates its own skill and keeps one that was rewritten', () => {
    const root = copyFixture('workspace');
    const path = '.claude/skills/lore/SKILL.md';
    install(root);
    write(root, path, SKILL.replace('# Lore', '# Lore, an older version'));
    expect(actions(install(root))[path]).toBe('updated');
    expect(read(root, path)).toBe(SKILL);
    write(root, path, '---\nname: lore\n---\nOurs.\n');
    const file = install(root).files.find((entry) => entry.path === path);
    expect(file).toMatchObject({ action: 'kept', note: 'has been rewritten by hand' });
    expect(read(root, path)).toContain('Ours.');
  });
});

describe('settings that were not expanded', () => {
  const unexpanded = (text: string) => `\${${text}}`;

  it.each(['', '  ', unexpanded('LORE_USER:-'), unexpanded('LORE_USER')])(
    'LORE_USER=%j counts as unset',
    (value) => {
      const root = copyFixture('workspace');
      const env = cleanEnv({ LORE_USER: value });
      const ws = { ...openAs(root, 'user-a'), env, now };
      expect(errorFrom(() => whoAmI(ws)).message).toContain('does not know who you are');
    },
  );

  it('LORE_WORKSPACE that was not expanded counts as unset', async () => {
    const root = copyFixture('workspace');
    const env = { LORE_WORKSPACE: unexpanded('LORE_WORKSPACE:-') };
    expect((await cli(root, ['list'], { env })).code).toBe(0);
  });
});

it('the command says what it did', async () => {
  const root = copyFixture('workspace');
  write(root, 'CLAUDE.md', '# Us\n');
  const { out } = await cli(root, ['install-agent-instructions'], { user: 'user-a' });
  expect(out).toBe(
    [
      '~ CLAUDE.md',
      '+ AGENTS.md',
      '+ .mcp.json',
      '+ .claude/skills/lore/SKILL.md',
      '! CLAUDE.md already existed. Commit the change yourself: "lore sync" leaves it to you.',
      'AI assistants are set up for this workspace. Share it with "lore sync".',
      '',
    ].join('\n'),
  );
});
