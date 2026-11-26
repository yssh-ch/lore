import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { parseMarkdown } from '../../src/store/frontmatter.js';
import { cleanEnv, tempDir } from '../helpers.js';

/**
 * M1 is done when "a new workspace can be initialized, a topic created and
 * appended to via CLI, lint passes on a clean workspace and fails on a seeded
 * bad one" (spec Section 16). Runs the built binary, as a user would.
 */
const binary = fileURLToPath(new URL('../../dist/cli/main.js', import.meta.url));

it('M1 acceptance', { timeout: 30_000 }, () => {
  const root = tempDir();
  const lore = (...args: string[]) => {
    const result = spawnSync(process.execPath, [binary, ...args], {
      cwd: root,
      env: cleanEnv({ LORE_USER: 'user-a' }),
      encoding: 'utf8',
    });
    return { code: result.status, output: result.stdout + result.stderr };
  };
  const topic = () => readFileSync(join(root, 'topics/vector-databases.md'), 'utf8');

  // A new workspace can be initialized, and is clean.
  expect(lore('init').code).toBe(0);
  expect(lore('lint')).toMatchObject({ code: 0, output: expect.stringContaining('No problems') });

  // A topic can be created...
  expect(lore('new', 'Vector databases', '--summary', 'Which one to pick.').code).toBe(0);
  expect(lore('list').output).toContain('vector-databases');

  // ...and appended to, with `updated` set and a Changelog line added.
  writeFileSync(
    join(root, 'topics/vector-databases.md'),
    topic().replace(/^updated: .*$/m, 'updated: 2020-01-01'),
  );
  const added = lore(
    'finding',
    'vector-databases',
    'Recall differs little at our size.',
    '--confidence',
    'medium',
    '--source',
    'Bake-off — https://example.com/bakeoff',
  );
  expect(added.code).toBe(0);
  const { data, body } = parseMarkdown(topic());
  expect(data.updated).not.toBe('2020-01-01');
  expect(body).toMatch(/\(medium\) Recall differs little at our size\. \[\^s1\]$/m);
  expect(body).toMatch(/^\[\^s1\]: Bake-off — https:\/\/example\.com\/bakeoff — retrieved /m);
  expect(body).toMatch(
    /@user-a added a finding \(medium\)[^\n]*\n[^\n]*@user-a created the topic$/m,
  );
  expect(lore('read', 'vector-databases').output).toContain('Recall differs little');

  // Lint passes on a clean workspace.
  expect(lore('lint').code).toBe(0);

  // The index can be rebuilt at any time and holds nothing of its own.
  expect(lore('reindex').output).toContain('Indexed 1 topic and 0 questions.');
  const before = [topic(), lore('list').output];
  rmSync(join(root, '.lore'), { recursive: true });
  expect([topic(), lore('list').output]).toEqual(before);
  expect(lore('reindex').code).toBe(0);

  // Lint fails on a seeded bad workspace.
  writeFileSync(
    join(root, 'topics/vector-databases.md'),
    topic().replace('## Open Questions', '- A claim from nowhere.\n\n## Open Questions'),
  );
  expect(lore('lint')).toMatchObject({
    code: 1,
    output: expect.stringContaining('unsourced-finding'),
  });
});
