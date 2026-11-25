import { createHash } from 'node:crypto';
import {
  type Dirent,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { LoreError } from '../schemas/errors.js';

/** Files are UTF-8 with LF endings (spec 9.2). A BOM or CRLF is normalized on read. */
export function readText(path: string): string {
  const bytes = readFileSync(path);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new LoreError('INVALID_INPUT', `${path} is not valid UTF-8 text.`);
  }
  return text.replace(/\r\n/g, '\n');
}

/** Write through a temporary file so a crash never leaves a half-written topic. */
export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, text, 'utf8');
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** Hash of a file's bytes. */
export function hashFile(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function entries(directory: string): Dirent[] {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Names of the markdown files directly inside a directory, sorted. Missing directory: none. */
export function listMarkdown(directory: string): string[] {
  return entries(directory)
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

/** Names of the subdirectories of a directory, sorted. Missing directory: none. */
export function listDirectories(directory: string): string[] {
  return entries(directory)
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

/** Every markdown file below a directory, as paths relative to `root` with forward slashes. */
export function walkMarkdown(root: string, directory: string): string[] {
  const absolute = join(root, directory);
  return [
    ...listMarkdown(absolute).map((name) => `${directory}/${name}`),
    ...listDirectories(absolute).flatMap((name) => walkMarkdown(root, `${directory}/${name}`)),
  ];
}
