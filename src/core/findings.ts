import type { Nodes, RootContent } from 'mdast';
import { CONFIDENCE_LEVELS, type Confidence } from '../schemas/common.js';
import { findSection, footnoteRefs, footnotes, lineOf, mask, visibleText } from './markdown.js';

export interface SourceRef {
  /** Footnote label, such as "s3". */
  label: string;
  /** Text after `[^s3]: `. */
  text: string;
  /** False when the topic already listed this source. */
  added: boolean;
}

const SOURCE_WITH_URL = /^(?:(.+?)\s+[—–|-]\s+)?(https?:\/\/\S+)$/;

/** Match sources to footnotes already in the body, and number the rest from the next free `s<N>`. */
export function resolveSources(body: string, sources: string[], today: string): SourceRef[] {
  const existing = footnotes(body);
  const used = [...existing.map(({ label }) => label), ...footnoteRefs(visibleText(body))]
    .map((label) => Number(/^s(\d+)$/.exec(label)?.[1] ?? 0))
    .reduce((max, number) => Math.max(max, number), 0);

  const resolved: SourceRef[] = [];
  let next = used + 1;
  for (const source of sources) {
    const { key, title } = parseSource(source);
    const known = [...existing, ...resolved].find(({ text }) => cites(text, key));
    if (known) {
      if (!resolved.some(({ label }) => label === known.label)) {
        resolved.push({ label: known.label, text: known.text, added: false });
      }
      continue;
    }
    const parts = [...(title ? [title] : []), key, `retrieved ${today}`];
    resolved.push({ label: `s${next++}`, text: parts.join(' — '), added: true });
  }
  return resolved;
}

/** Whether a footnote's text refers to this URL or plain reference. */
function cites(text: string, key: string): boolean {
  if (/^https?:/.test(key)) return text.split(/[\s<>()[\]]+/).includes(key);
  return text === key || text.startsWith(`${key} — `);
}

/** The part that identifies a source (its URL if it has one), and a title for it. */
function parseSource(source: string): { key: string; title: string | null } {
  const match = SOURCE_WITH_URL.exec(source);
  const url = match?.[2];
  if (!url) return { key: source, title: null };
  return {
    key: url,
    title: match[1] ?? url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
  };
}

/**
 * A finding as list item lines: date, confidence, text, then footnote markers.
 *
 *   **2026-11-25** (high) On-demand is billed per TiB scanned. [^s1]
 */
export function findingLines(finding: {
  date: string;
  confidence: Confidence;
  text: string;
  labels: string[];
}): string[] {
  const head = `**${finding.date}** (${finding.confidence})`;
  const marks =
    lacksSource(finding) && !UNSOURCED.test(finding.text)
      ? UNSOURCED_TAG
      : finding.labels.map((label) => `[^${label}]`).join('');
  const [first = '', ...rest] = finding.text.split('\n').map((line) => line.trimEnd());
  // Fences, tables, headings and lists only work at the start of their own line.
  if (/^(```|~~~|[#>|]|[-*+] |\d+[.)] )/.test(first)) {
    return [`${head} ${marks}`.trimEnd(), '', first, ...rest];
  }
  return [`${head} ${first} ${marks}`.trimEnd(), ...rest];
}

/** Whether a new finding names no source, neither separately nor in its own text. */
export function lacksSource(finding: { text: string; labels: string[] }): boolean {
  return finding.labels.length === 0 && footnoteRefs(visibleText(finding.text)).length === 0;
}

export interface WrittenFinding {
  /** 1-based line within the body. */
  line: number;
  confidence: Confidence | null;
  markedUnsourced: boolean;
  refs: string[];
}

export interface FindingsReport {
  findings: WrittenFinding[];
  /** Lines of paragraphs that are not findings and cite nothing. */
  uncitedProse: number[];
}

const UNSOURCED_TAG = '(unsourced)';
const CONFIDENCE = new RegExp(`\\((${CONFIDENCE_LEVELS.join('|')})\\)`, 'i');
const UNSOURCED = /\(unsourced\)/i;

/**
 * Findings as written in a topic. A finding is either a top-level bullet, or a
 * sub-heading that carries a confidence tag together with everything under it.
 * A sub-heading without a tag groups the bullets below it, unless it holds only
 * prose, in which case it is a finding that lacks its tag.
 */
export function readFindings(body: string): FindingsReport {
  const nodes = findSection(body, 'Findings')?.nodes ?? [];
  const report: FindingsReport = { findings: [], uncitedProse: [] };

  const record = (node: Nodes, text: string) => {
    report.findings.push({
      line: lineOf(node),
      confidence: (CONFIDENCE.exec(text)?.[1]?.toLowerCase() as Confidence | undefined) ?? null,
      markedUnsourced: UNSOURCED.test(text),
      refs: footnoteRefs(text),
    });
  };

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] as RootContent;
    if (node.type === 'heading') {
      const block = headingBlock(nodes, i);
      if (isFindingHeading(body, block)) {
        record(node, block.map((part) => mask(body, part)).join('\n'));
        i += block.length - 1;
      }
    } else if (node.type === 'list') {
      for (const item of node.children) record(item, mask(body, item));
    } else if (node.type === 'paragraph' || node.type === 'blockquote') {
      if (footnoteRefs(mask(body, node)).length === 0) report.uncitedProse.push(lineOf(node));
    }
  }
  return report;
}

/** A heading and everything below it, up to the next heading of the same or a higher level. */
function headingBlock(nodes: RootContent[], start: number): RootContent[] {
  const heading = nodes[start];
  const depth = heading?.type === 'heading' ? heading.depth : 0;
  const rest = nodes.slice(start + 1);
  const end = rest.findIndex((node) => node.type === 'heading' && node.depth <= depth);
  return nodes.slice(start, end === -1 ? undefined : start + 1 + end);
}

function isFindingHeading(body: string, block: RootContent[]): boolean {
  const [heading, ...content] = block;
  if (!heading) return false;
  const opening = [heading, ...content.slice(0, 1).filter(({ type }) => type === 'paragraph')];
  const text = opening.map((node) => mask(body, node)).join('\n');
  if (CONFIDENCE.test(text) || UNSOURCED.test(text)) return true;
  const types = new Set(content.map(({ type }) => type));
  return types.has('paragraph') && !types.has('list') && !types.has('heading');
}
