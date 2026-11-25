import { isDeepStrictEqual } from 'node:util';
import matter from 'gray-matter';
import { isMap, isScalar, parse, parseDocument, stringify } from 'yaml';

/**
 * A markdown file split into frontmatter and body.
 *
 * Files are never re-serialized. Edits are spliced into `raw`, so anything an
 * edit does not touch stays byte-for-byte as its author wrote it.
 */
export interface MarkdownDoc {
  /** Whole file, LF endings. */
  raw: string;
  /** Parsed frontmatter; empty when there is none or it could not be parsed. */
  data: Record<string, unknown>;
  hasFrontmatter: boolean;
  /** Why the frontmatter could not be parsed, if it could not. */
  error: string | null;
  body: string;
  /** Offset of `body` within `raw`. */
  bodyOffset: number;
  /** 1-based line of the file on which `body` starts. */
  bodyLine: number;
}

const FENCE = /^---[ \t]*\n/;

const refuse = () => {
  throw new Error('only YAML frontmatter is supported');
};

const MATTER_OPTIONS = {
  language: 'yaml',
  engines: {
    // YAML 1.2 keeps `2026-11-25` as text instead of turning it into a Date.
    yaml: {
      parse: (text: string) => parse(text, { logLevel: 'error' }) as object,
      stringify: refuse,
    },
    // gray-matter's built-in JavaScript engine evals the file. Topics are shared
    // data, so that must never run.
    javascript: { parse: refuse, stringify: refuse },
    json: { parse: refuse, stringify: refuse },
  },
};

export function parseMarkdown(raw: string): MarkdownDoc {
  const noFrontmatter: MarkdownDoc = {
    raw,
    data: {},
    hasFrontmatter: false,
    error: null,
    body: raw,
    bodyOffset: 0,
    bodyLine: 1,
  };
  // Only a bare `---` line opens frontmatter. This also rejects `---js`.
  if (!FENCE.test(raw)) return noFrontmatter;
  if (!/\n---/.test(raw)) {
    return { ...noFrontmatter, error: 'the closing "---" line is missing' };
  }

  let data: unknown = {};
  let error: string | null = null;
  let body: string;
  try {
    const file = matter(raw, MATTER_OPTIONS);
    data = file.data;
    body = file.content;
  } catch (cause) {
    error = firstLine(cause instanceof Error ? cause.message : String(cause));
    const close = raw.indexOf('\n---') + '\n---'.length;
    body = raw.slice(close).replace(/^\n/, '');
  }
  if (error === null && (data === null || typeof data !== 'object' || Array.isArray(data))) {
    error = 'frontmatter must be "key: value" lines';
  }
  const bodyOffset = raw.length - body.length;
  return {
    raw,
    data: error === null ? (data as Record<string, unknown>) : {},
    hasFrontmatter: true,
    error,
    body,
    bodyOffset,
    bodyLine: raw.slice(0, bodyOffset).split('\n').length,
  };
}

/** The file with its body replaced and its frontmatter untouched. */
export function withBody(doc: MarkdownDoc, body: string): string {
  return doc.raw.slice(0, doc.bodyOffset) + body;
}

/**
 * The file with top-level frontmatter scalars set. Comments, key order, quoting
 * and spacing of everything else are preserved. Missing keys are appended.
 */
export function withScalars(raw: string, values: Record<string, string | number | null>): string {
  return Object.entries(values).reduce((text, [key, value]) => withScalar(text, key, value), raw);
}

function withScalar(raw: string, key: string, value: string | number | null): string {
  const before = parseMarkdown(raw);
  const open = FENCE.exec(raw);
  const close = raw.indexOf('\n---', 3);
  if (!open || close === -1 || before.error !== null) {
    throw new Error(`cannot set "${key}": ${before.error ?? 'the file has no frontmatter'}`);
  }
  if (key in before.data && before.data[key] === value) return raw;

  const start = open[0].length;
  const yaml = raw.slice(start, close + 1);
  const replacement = inlineYaml(value);
  const updated = raw.slice(0, start) + spliceScalar(yaml, key, replacement) + raw.slice(close + 1);

  // Never hand back a file whose meaning differs from what was asked for.
  const after = parseMarkdown(updated);
  const expected = { ...before.data, [key]: value };
  if (after.error !== null || !isDeepStrictEqual(after.data, expected)) {
    throw new Error(`cannot set "${key}" without changing other frontmatter`);
  }
  return updated;
}

function spliceScalar(yaml: string, key: string, replacement: string): string {
  const document = parseDocument(yaml);
  const pair = isMap(document.contents)
    ? document.contents.items.find((item) => isScalar(item.key) && item.key.value === key)
    : undefined;
  if (!pair) return `${yaml}${key}: ${replacement}\n`;

  const keyRange = (pair.key as { range?: [number, number, number] }).range;
  const valueRange = (pair.value as { range?: [number, number, number] } | null)?.range;
  if (!keyRange) throw new Error(`cannot locate "${key}" in the frontmatter`);

  if (!valueRange || valueRange[0] === valueRange[1]) {
    // `key:` with nothing after it.
    const colon = yaml.indexOf(':', keyRange[1]) + 1;
    return `${yaml.slice(0, colon)} ${replacement}${yaml.slice(colon)}`;
  }
  const [from, to] = valueRange;
  const newline = yaml.slice(from, to).endsWith('\n') ? '\n' : '';
  return yaml.slice(0, from) + replacement + newline + yaml.slice(to);
}

/** A value as YAML on a single line, quoted only when it has to be. */
export function inlineYaml(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inlineFlowItem).join(', ')}]`;
  return stringify(value, { lineWidth: 0, blockQuote: false }).trimEnd();
}

/** List items also need quoting around `,`, `[` and friends. */
function inlineFlowItem(value: unknown): string {
  const flow = stringify([value], { lineWidth: 0, blockQuote: false, collectionStyle: 'flow' });
  return flow
    .trim()
    .replace(/^\[\s*/, '')
    .replace(/\s*\]$/, '');
}

function firstLine(text: string): string {
  return (text.split('\n')[0] ?? '').replace(/:$/, '');
}
