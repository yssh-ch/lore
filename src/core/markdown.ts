import type { Heading, List, Nodes, RootContent } from 'mdast';
import { remark } from 'remark';
import { TOPIC_SECTIONS, type TopicSection } from '../schemas/topic.js';

/**
 * remark is used only to find where things are. Edits are spliced into the
 * original text, so nothing else in the file is reformatted.
 */
const parser = remark();

export interface Section {
  heading: Heading;
  /** Top-level nodes between this heading and the next section. */
  nodes: RootContent[];
}

/** Top-level nodes of a body. */
export function parseBody(body: string): RootContent[] {
  return parser.parse(body).children;
}

/** The `## name` section of a body. Headings inside code, lists or quotes do not count. */
export function findSection(body: string, name: string): Section | null {
  const nodes = parseBody(body);
  const start = nodes.findIndex(
    (node) => node.type === 'heading' && node.depth === 2 && sameName(plainText(node), name),
  );
  if (start === -1) return null;
  const rest = nodes.slice(start + 1);
  const end = rest.findIndex((node) => node.type === 'heading' && node.depth <= 2);
  return { heading: nodes[start] as Heading, nodes: end === -1 ? rest : rest.slice(0, end) };
}

/** Names of the `##` sections of a body, as written, in order. */
export function sectionNames(body: string): string[] {
  return parseBody(body).flatMap((node) =>
    node.type === 'heading' && node.depth === 2 ? [plainText(node).trim()] : [],
  );
}

/** What a section holds, without its heading and surrounding blank lines. */
export function sectionContent(body: string, name: string): string {
  const section = findSection(body, name);
  if (!section) return '';
  const { from, to } = contentRange(body, section);
  return body
    .slice(from, to)
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd();
}

/**
 * Put new content in a section, adding the section if the template has it and
 * the body does not. Everything outside it stays as it is.
 */
export function replaceSection(body: string, name: string, content: string): string {
  const section = findSection(body, name);
  if (!section) return insertSection(body, name as TopicSection, content);
  const { from, to } = contentRange(body, section);
  const rest = body.slice(to);
  const text = content === '' ? '\n\n' : `\n\n${content}\n\n`;
  return body.slice(0, from) + (rest === '' ? `${text.trimEnd()}\n` : text) + rest;
}

/** From the end of a section's heading line to the start of the next section. */
function contentRange(body: string, section: Section): { from: number; to: number } {
  const newline = body.indexOf('\n', endOf(section.heading));
  const from = newline === -1 ? body.length : newline;
  const next = parseBody(body).find(
    (node) =>
      node.type === 'heading' && node.depth <= 2 && startOf(node) > startOf(section.heading),
  );
  return { from, to: next ? lineStart(body, startOf(next)) : body.length };
}

export function plainText(node: Nodes): string {
  if ('value' in node) return node.value;
  return 'children' in node ? node.children.map(plainText).join('') : '';
}

export const startOf = (node: Nodes) => node.position?.start.offset ?? 0;
export const endOf = (node: Nodes) => node.position?.end.offset ?? 0;
export const lineOf = (node: Nodes) => node.position?.start.line ?? 1;

/** Add a list item at the end of a section, before any sub-headings. */
export function appendListItem(body: string, name: TopicSection, lines: string[]): string {
  const section = findSection(body, name);
  if (!section) return insertSection(body, name, renderItem(lines));

  const last = beforeSubheadings(section).at(-1);
  if (last?.type === 'list' && !last.ordered) {
    const item = renderItem(lines, bulletOf(body, last));
    return insertAfter(body, last, item, last.spread ? 'loose' : 'tight');
  }
  return insertAfter(body, last ?? section.heading, renderItem(lines), 'loose');
}

/** Add a list item at the top of a section's list. */
export function prependListItem(body: string, name: TopicSection, line: string): string {
  const section = findSection(body, name);
  if (!section) return insertSection(body, name, renderItem([line]));

  const nodes = beforeSubheadings(section);
  const list = nodes.find((node): node is List => node.type === 'list' && !node.ordered);
  if (!list) {
    return insertAfter(body, nodes.at(-1) ?? section.heading, renderItem([line]), 'loose');
  }
  const at = lineStart(body, startOf(list));
  const item = renderItem([line], bulletOf(body, list));
  return `${body.slice(0, at)}${item}${list.spread ? '\n\n' : '\n'}${body.slice(at)}`;
}

/** Add a `[^label]: ...` line at the end of a section. */
export function appendFootnote(body: string, name: TopicSection, line: string): string {
  const section = findSection(body, name);
  if (!section) return insertSection(body, name, line);

  const last = section.nodes.at(-1);
  if (!last) return insertAfter(body, section.heading, line, 'loose');
  const [firstLine = ''] = body.slice(lineStart(body, startOf(last)), endOf(last)).split('\n');
  const footnote = DEFINITION.exec(firstLine);
  if (!footnote) return insertAfter(body, last, line, 'loose');
  return insertAfter(body, last, `${footnote[1] ?? ''}${line}`, 'tight');
}

export interface Footnote {
  label: string;
  text: string;
}

const DEFINITION = /^ {0,3}([-*+] +)?\[\^([^\]\s]+)\]:[ \t]*(.*)$/;

/** Footnote definitions anywhere in a body, outside code. */
export function footnotes(body: string): Footnote[] {
  return visibleText(body)
    .split('\n')
    .flatMap((line) => {
      const match = DEFINITION.exec(line);
      return match?.[2] ? [{ label: match[2].toLowerCase(), text: (match[3] ?? '').trim() }] : [];
    });
}

/** Labels of the footnotes a piece of text points at. */
export function footnoteRefs(text: string): string[] {
  return [...text.matchAll(/\[\^([^\]\s]+)\]/g)].map((match) => (match[1] ?? '').toLowerCase());
}

/** A whole body with code and HTML comments blanked out, line breaks kept. */
export function visibleText(body: string): string {
  return mask(body, { type: 'root', children: parseBody(body) });
}

/** A node's source text with code and HTML comments blanked out, line breaks kept. */
export function mask(body: string, node: Nodes): string {
  const from = node.type === 'root' ? 0 : startOf(node);
  const to = node.type === 'root' ? body.length : endOf(node);
  let text = body.slice(from, to);
  const blank = (child: Nodes) => {
    if (child.type === 'code' || child.type === 'inlineCode' || child.type === 'html') {
      const [a, b] = [startOf(child) - from, endOf(child) - from];
      text = text.slice(0, a) + text.slice(a, b).replace(/[^\n]/g, ' ') + text.slice(b);
    } else if ('children' in child) {
      child.children.forEach(blank);
    }
  };
  blank(node);
  return text;
}

function beforeSubheadings(section: Section): RootContent[] {
  const heading = section.nodes.findIndex((node) => node.type === 'heading');
  return heading === -1 ? section.nodes : section.nodes.slice(0, heading);
}

function renderItem(lines: string[], bullet = '- '): string {
  const indent = ' '.repeat(bullet.length);
  return lines
    .map((line, index) => (index === 0 ? bullet + line : line && indent + line))
    .join('\n');
}

/** A list's bullet as written, with its indentation: "- ", "* ", " - ". */
function bulletOf(body: string, list: List): string {
  const item = list.children.at(-1) ?? list;
  const at = startOf(item);
  return `${body.slice(lineStart(body, at), at)}${body[at]} `;
}

const lineStart = (body: string, offset: number) => body.lastIndexOf('\n', offset - 1) + 1;

function insertAfter(body: string, node: Nodes, text: string, spacing: 'tight' | 'loose'): string {
  const newline = body.indexOf('\n', endOf(node));
  const at = newline === -1 ? body.length : newline;
  const rest = body.slice(at);
  // Keep one blank line before whatever follows, and end the file with a newline.
  const after = rest === '' ? '\n' : /^\n[ \t]*(\n|$)/.test(rest) ? '' : '\n';
  return body.slice(0, at) + (spacing === 'tight' ? '\n' : '\n\n') + text + after + rest;
}

/** Add a missing section where the template order says it belongs. */
function insertSection(body: string, name: TopicSection, content: string): string {
  const block = `## ${name}\n\n${content}\n`;
  for (const later of TOPIC_SECTIONS.slice(TOPIC_SECTIONS.indexOf(name) + 1)) {
    const section = findSection(body, later);
    if (!section) continue;
    const at = lineStart(body, startOf(section.heading));
    return `${withBlankLine(body.slice(0, at))}${block}\n${body.slice(at)}`;
  }
  return withBlankLine(body) + block;
}

function withBlankLine(text: string): string {
  if (text === '') return '\n';
  if (/\n[ \t]*\n$/.test(text) || text === '\n') return text;
  return text.endsWith('\n') ? `${text}\n` : `${text}\n\n`;
}

const sameName = (a: string, b: string) =>
  a.trim().replace(/:$/, '').toLowerCase() === b.toLowerCase();
