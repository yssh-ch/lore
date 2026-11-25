import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

/** Which layers each layer may import from (spec Section 10.1). */
const ALLOWED: Record<string, string[]> = {
  schemas: ['schemas'],
  templates: ['templates'],
  store: ['store', 'schemas'],
  core: ['core', 'store', 'schemas', 'templates'],
  web: ['web', 'core', 'schemas'],
  cli: ['cli', 'web', 'core', 'schemas'],
  mcp: ['mcp', 'core', 'schemas'],
};

const files = readdirSync(SRC, { recursive: true })
  .map(String)
  .filter((path) => path.endsWith('.ts'));

const importsOf = (path: string) =>
  [...readFileSync(join(SRC, path), 'utf8').matchAll(/from '([^']+)'/g)].map(
    (match) => match[1] ?? '',
  );

describe('layers', () => {
  it.each(files)('%s', (path) => {
    const layer = path.split(/[\\/]/)[0] ?? '';
    const imported = importsOf(path)
      .filter((name) => name.startsWith('.'))
      .map((name) => (name.startsWith('../') ? (name.split('/')[1] ?? '') : layer));
    for (const target of imported) expect(ALLOWED[layer]).toContain(target);
  });

  it('entry points reach core only through its public index', () => {
    for (const path of files.filter((name) => /^(cli|mcp|web)\b/.test(name))) {
      const core = importsOf(path).filter((name) => name.startsWith('../core/'));
      for (const name of core) expect(name).toBe('../core/index.js');
    }
  });

  it('entry points hold no file access or database code', () => {
    for (const path of files.filter((name) => /^(cli|mcp|web)\b/.test(name))) {
      expect(importsOf(path)).not.toEqual(
        expect.arrayContaining([
          expect.stringMatching(/^(node:fs|better-sqlite3|gray-matter|yaml)$/),
        ]),
      );
    }
  });
});
