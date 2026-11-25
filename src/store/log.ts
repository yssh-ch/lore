import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CACHE_DIR } from './workspace.js';

const MAX_BYTES = 1_000_000;

/** Add a line to .lore/lore.log, keeping one older file. Logging never fails a command. */
export function appendLog(root: string, line: string): void {
  const file = join(root, CACHE_DIR, 'lore.log');
  try {
    mkdirSync(join(root, CACHE_DIR), { recursive: true });
    const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    if (size > MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${line}\n`);
  } catch {
    // A log is not worth failing for.
  }
}

/** Say what is going on, for `--verbose`. Standard output stays clean. */
export function debug(env: NodeJS.ProcessEnv, text: string): void {
  if (env.LORE_VERBOSE) process.stderr.write(`lore: ${text}\n`);
}
