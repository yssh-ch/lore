import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// `npm test` builds first (pretest), so this exercises the shipped binary.
const binary = fileURLToPath(new URL('../../dist/cli/main.js', import.meta.url));

it('lore --help runs from the built package', () => {
  const output = execFileSync(process.execPath, [binary, '--help'], { encoding: 'utf8' });
  expect(output).toContain('Usage: lore');
});
