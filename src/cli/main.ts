#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { text } from 'node:stream/consumers';
import { runCli } from './program.js';

// `lore list | head` closes the pipe early; that is not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

const { version } = createRequire(import.meta.url)('../../package.json') as { version: string };
const editor = process.env.VISUAL || process.env.EDITOR;
const interactive = process.stdin.isTTY && process.stdout.isTTY;

process.exitCode = await runCli(process.argv.slice(2), {
  version,
  cwd: process.cwd(),
  env: process.env,
  now: () => new Date(),
  stdout: process.stdout,
  stderr: process.stderr,
  readInput: async () => (process.stdin.isTTY ? null : text(process.stdin)),
  // $EDITOR may carry arguments ("code --wait"), so let the shell split it.
  edit:
    interactive && editor
      ? (path) => {
          spawnSync('sh', ['-c', `${editor} "$1"`, 'lore', path], { stdio: 'inherit' });
        }
      : null,
  stopped: () =>
    new Promise((resolve) => {
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => resolve());
    }),
});
