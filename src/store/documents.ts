import { mkdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { LoreError } from '../schemas/errors.js';
import { hashFile, listMarkdown, readText, walkMarkdown, writeText } from './files.js';
import { type MarkdownDoc, parseMarkdown } from './frontmatter.js';
import { QUESTIONS_DIR, TOPICS_DIR } from './workspace.js';

/** A markdown file in the workspace. `path` is relative, with forward slashes. */
export interface StoredDoc {
  path: string;
  /** File name without ".md". */
  stem: string;
  doc: MarkdownDoc;
}

export const topicPath = (slug: string) => `${TOPICS_DIR}/${slug}.md`;
export const questionPath = (slug: string, id: string) => `${QUESTIONS_DIR}/${slug}/${id}.md`;

export function listTopicPaths(root: string): string[] {
  return listMarkdown(join(root, TOPICS_DIR)).map((name) => `${TOPICS_DIR}/${name}`);
}

/** Question files of one topic folder, or every file below questions/. */
export function listQuestionPaths(root: string, topicSlug?: string): string[] {
  if (topicSlug === undefined) return walkMarkdown(root, QUESTIONS_DIR);
  return walkMarkdown(root, `${QUESTIONS_DIR}/${topicSlug}`);
}

/** Read and split a file. Returns null when it does not exist. */
export function readDoc(root: string, path: string): StoredDoc | null {
  const stem = basename(path, '.md');
  try {
    return { path, stem, doc: parseMarkdown(readText(join(root, path))) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    if (error instanceof LoreError) {
      // Unreadable text: report it as a broken document instead of failing the whole command.
      return { path, stem, doc: { ...parseMarkdown(''), error: 'the file is not valid UTF-8' } };
    }
    throw error;
  }
}

/** Modification time and size, or null when the file does not exist. */
export function statDoc(root: string, path: string): { mtime: number; size: number } | null {
  const stat = statSync(join(root, path), { throwIfNoEntry: false });
  return stat ? { mtime: stat.mtimeMs, size: stat.size } : null;
}

/** Hash of a file's content, or null when the file does not exist. */
export function hashDoc(root: string, path: string): string | null {
  try {
    return hashFile(join(root, path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Where a path really leads, following links. The path itself when it does not exist. */
function realPath(root: string, path: string): string {
  const full = join(root, path);
  try {
    return realpathSync(full);
  } catch {
    return full;
  }
}

/** Replace a file's content. A link keeps pointing where it does. */
export function saveDoc(root: string, path: string, text: string): void {
  writeText(realPath(root, path), text);
}

export function removeDoc(root: string, path: string): void {
  rmSync(join(root, path), { force: true });
}

/** A file's text, or null when it does not exist. */
export function readFileText(root: string, path: string): string | null {
  try {
    return readText(join(root, path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Create a file, refusing to overwrite. Returns false when it already exists. */
export function createDoc(root: string, path: string, text: string): boolean {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  try {
    writeFileSync(target, text, { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

/** Make sure a text file holds these lines, adding those it lacks at the end. */
export function ensureLines(
  root: string,
  path: string,
  lines: string[],
): 'created' | 'updated' | 'kept' {
  if (createDoc(root, path, `${lines.join('\n')}\n`)) return 'created';
  const current = readText(join(root, path));
  const present = new Set(current.split('\n').map((line) => line.trim()));
  const missing = lines.filter((line) => !present.has(line));
  if (missing.length === 0) return 'kept';
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  writeText(join(root, path), `${current}${separator}${missing.join('\n')}\n`);
  return 'updated';
}
