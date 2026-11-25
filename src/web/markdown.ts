import type { Heading, ListItem, Nodes, Paragraph, RootContent } from 'mdast';
import { footnotes, parseBody, plainText, slugify } from '../core/index.js';
import { CONFIDENCE_LEVELS } from '../schemas/index.js';
import { type Html, html, type Part } from './html.js';

/**
 * Topics and questions as HTML. They are other people's text, so nothing in them
 * becomes markup except what is listed here: raw HTML is shown as text, images
 * are links rather than requests to other servers, and only web, mail and topic
 * links can be followed.
 *
 * Beyond CommonMark this knows what Lore's files use: footnotes as sources,
 * tables, task lists, ~~strikethrough~~, bare web addresses, and the confidence
 * of a finding.
 */
export interface Rendered {
  content: Html;
  /** The sections, for finding one's way in a long topic. */
  sections: { id: string; title: string }[];
}

export interface RenderOptions {
  /** Ids the page uses already. The new ones are added. */
  ids?: Set<string>;
  /** Text without a place in the page's outline, such as a question. */
  fragment?: boolean;
}

export function renderMarkdown(body: string, options: RenderOptions = {}): Rendered {
  return new Renderer(body, options).render();
}

/** Within plain text: a footnote mark, strikethrough, a finding's tag, a web address. */
const INLINE = new RegExp(
  `\\[\\^([^\\]\\s]+)\\]|~~([^~\\n]+)~~|\\((${CONFIDENCE_LEVELS.join('|')}|unsourced)\\)|(https?://[^\\s<>"]+)`,
  'gi',
);

const FOOTNOTE = /^\[\^([^\]\s]+)\]:[ \t]*(.*)$/;

const DELIMITER_ROW = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/;

class Renderer {
  private readonly nodes: RootContent[];
  private readonly ids: Set<string>;
  private readonly fragment: boolean;
  private readonly footnotes: Set<string>;
  private readonly definitions = new Map<string, string>();
  private readonly sections: Rendered['sections'] = [];
  /** How many headings are called the same. */
  private readonly counts = new Map<string, number>();
  private level = 1;
  /** Whether this is the Findings section, the only place where "(high)" is a tag. */
  private inFindings = false;

  constructor(
    private readonly body: string,
    { ids = new Set(), fragment = false }: RenderOptions,
  ) {
    this.nodes = parseBody(body);
    this.ids = ids;
    this.fragment = fragment;
    this.footnotes = new Set(fragment ? [] : footnotes(body).map(({ label }) => label));
    for (const node of this.nodes) this.define(node);
  }

  render(): Rendered {
    return { content: html`${this.blocks(this.nodes)}`, sections: this.sections };
  }

  /** Remember where `[text][name]` links go. */
  private define(node: Nodes): void {
    if (node.type === 'definition') {
      if (!this.definitions.has(node.identifier)) this.definitions.set(node.identifier, node.url);
    } else if ('children' in node) {
      for (const child of node.children) this.define(child);
    }
  }

  // -------------------------------------------------------------- blocks

  private blocks(nodes: RootContent[]): Part[] {
    const shown = nodes
      .map((node) => ({ node, part: this.block(node) }))
      .filter(({ part }) => part !== null);
    return shown.map(({ node, part }, index) => {
      const next = shown[index + 1]?.node;
      const empty = isSection(node) && !this.fragment && (next === undefined || isSection(next));
      return empty ? [part, html`<p class="empty">Nothing here yet.</p>\n`] : part;
    });
  }

  private block(node: RootContent): Html | null {
    switch (node.type) {
      case 'heading':
        return this.heading(node);
      case 'paragraph':
        return this.paragraph(node);
      case 'list': {
        const loose = node.spread === true || node.children.some(({ spread }) => spread === true);
        const items = node.children.map((item) => this.item(item, loose));
        if (!node.ordered) return html`<ul>\n${items}</ul>\n`;
        const start = node.start ?? 1;
        return start === 1
          ? html`<ol>\n${items}</ol>\n`
          : html`<ol start="${start}">\n${items}</ol>\n`;
      }
      case 'code':
        // Focusable, so that a wide block can be scrolled with the keyboard.
        return html`<pre tabindex="0"><code>${node.value}</code></pre>\n`;
      case 'blockquote':
        return html`<blockquote>\n${this.blocks(node.children)}</blockquote>\n`;
      case 'thematicBreak':
        return html`<hr>\n`;
      case 'html': {
        const text = withoutComments(node.value).trim();
        return text === '' ? null : html`<p class="raw">${text}</p>\n`;
      }
      case 'definition':
        if (!node.identifier.startsWith('^')) return null;
        return this.fragment
          ? html`<p>${this.parse(this.lines(node).join('\n'))}</p>\n`
          : this.sources(this.lines(node));
      default:
        return html`${this.inline([node])}`;
    }
  }

  private heading(node: Heading): Html {
    if (this.fragment) return html`<p><strong>${this.inline(node.children)}</strong></p>\n`;
    if (isSection(node)) this.inFindings = /^findings:?$/i.test(plainText(node).trim());
    const content = this.inline(node.children);
    // Below the page's own heading, and without skipping a level.
    const level = Math.min(Math.max(node.depth, 2), this.level + 1);
    this.level = level;
    const title = plainText(node).trim();
    const id = this.id(slugify(title) || 'section');
    if (level === 2) this.sections.push({ id, title });
    const tag = `h${level}`;
    return html`<${tag} id="${id}">${content}</${tag}>\n`;
  }

  private paragraph(node: Paragraph): Html {
    const lines = this.lines(node);
    const source = lines.findIndex((line) => FOOTNOTE.test(line));
    if (source !== -1 && !this.fragment) {
      const before = lines.slice(0, source);
      return html`${before.length > 0 && html`<p>${this.parse(before.join('\n'))}</p>\n`}${this.sources(lines.slice(source))}`;
    }
    const row = lines.findIndex((line, index) => index > 0 && isDelimiter(line, lines[index - 1]));
    if (row !== -1) {
      const before = lines.slice(0, row - 1);
      return html`${before.length > 0 && html`<p>${this.parse(before.join('\n'))}</p>\n`}${this.table(lines.slice(row - 1))}`;
    }
    return html`<p>${this.inline(node.children)}</p>\n`;
  }

  /** A paragraph as written, without the marks of a list or quote it is in. */
  private lines(node: Nodes): string[] {
    const from = node.position?.start.offset ?? 0;
    const to = node.position?.end.offset ?? 0;
    return this.body
      .slice(from, to)
      .split('\n')
      .map((line, index) => (index === 0 ? line : line.replace(/^[ \t>]+/, '')).trimEnd());
  }

  private item({ children }: ListItem, loose: boolean): Html {
    const [first, ...rest] = children;
    if (first?.type !== 'paragraph') return html`<li>${this.blocks(children)}</li>\n`;
    const lines = this.lines(first);
    const plain = !lines.some((line) => FOOTNOTE.test(line)) && !lines.some(isPipeRow);
    if (!plain) return html`<li>${this.blocks(children)}</li>\n`;
    const content = this.itemContent(first);
    return html`<li>${loose ? html`<p>${content}</p>\n` : content}${this.blocks(rest)}</li>\n`;
  }

  /** The first paragraph of a list item, which may say that it is a task. */
  private itemContent({ children }: Paragraph): Part {
    const [first, ...rest] = children;
    const task = first?.type === 'text' ? /^\[([ xX])\]\s+/.exec(first.value) : null;
    if (first?.type !== 'text' || task === null) return this.inline(children);
    const [mark, state] = task[1] === ' ' ? ['☐', 'Open'] : ['☑', 'Done'];
    const text = { ...first, value: first.value.slice(task[0].length) };
    return [
      html`<span class="task" role="img" aria-label="${state}">${mark}</span> `,
      this.inline([text, ...rest]),
    ];
  }

  // -------------------------------------------------------------- sources and tables

  private sources(lines: string[]): Html {
    const found: { label: string; text: string }[] = [];
    for (const line of lines) {
      const [, label, text = ''] = FOOTNOTE.exec(line) ?? [];
      const last = found.at(-1);
      if (label !== undefined) found.push({ label, text });
      else if (last) last.text += `\n${line}`;
    }
    const entries = found.map(({ label, text }) => {
      const content = html`<span class="source-label">${label}</span> <span>${this.parse(text)}</span>`;
      const id = sourceId(label);
      if (this.ids.has(id)) return html`<div class="source">${content}</div>\n`;
      this.ids.add(id);
      return html`<div class="source" id="${id}">${content}</div>\n`;
    });
    return html`${entries}`;
  }

  private table([header = '', delimiter = '', ...rows]: string[]): Html {
    const alignments = cells(delimiter).map((cell) =>
      /^:-+:$/.test(cell) ? 'center' : /^-+:$/.test(cell) ? 'end' : 'start',
    );
    const row = (line: string, cell: (content: Part, align: string) => Html) => {
      const contents = cells(line);
      return html`<tr>${alignments.map((align, index) => cell(this.parse(contents[index] ?? ''), align))}</tr>\n`;
    };
    const head = row(
      header,
      (content, align) => html`<th scope="col" class="${align}">${content}</th>`,
    );
    const body = rows.map((line) =>
      row(line, (content, align) => html`<td class="${align}">${content}</td>`),
    );
    return html`<div class="scroll" role="region" aria-label="Table" tabindex="0"><table>\n<thead>${head}</thead>\n<tbody>${body}</tbody>\n</table></div>\n`;
  }

  /** Text that remark saw as part of something else, as inline content. */
  private parse(text: string): Part {
    // A leading word keeps "# one" or "- one" from turning into a block.
    const [paragraph] = parseBody(`x ${text}`);
    if (paragraph?.type !== 'paragraph') return text;
    const [first, ...rest] = paragraph.children;
    if (first?.type !== 'text') return text;
    return this.inline([{ ...first, value: first.value.slice(2) }, ...rest]);
  }

  // -------------------------------------------------------------- inline

  private inline(nodes: Nodes[], inLink = false): Part {
    return nodes.map((node) => this.inlineNode(node, inLink));
  }

  private inlineNode(node: Nodes, inLink: boolean): Part {
    switch (node.type) {
      case 'text':
        return this.text(node.value, inLink);
      case 'emphasis':
        return html`<em>${this.inline(node.children, inLink)}</em>`;
      case 'strong':
        return html`<strong>${this.inline(node.children, inLink)}</strong>`;
      case 'inlineCode':
        return html`<code>${node.value}</code>`;
      case 'break':
        return html`<br>\n`;
      case 'link':
        return this.link(node.url, this.inline(node.children, true), plainText(node), inLink);
      case 'linkReference': {
        // Two sources in a row, "[^s1][^s2]", read like a link and its name.
        const text = plainText(node);
        if (node.identifier.startsWith('^')) {
          const first =
            text.startsWith('^') && `^${text.slice(1).toLowerCase()}` !== node.identifier;
          return [
            first ? this.reference(text.slice(1), inLink) : !text.startsWith('^') && text,
            this.reference(node.identifier.slice(1), inLink),
          ];
        }
        const url = this.definitions.get(node.identifier) ?? '';
        return this.link(url, this.inline(node.children, true), text, inLink);
      }
      case 'image':
        return this.image(node.url, node.alt ?? '', inLink);
      case 'imageReference':
        return this.image(this.definitions.get(node.identifier) ?? '', node.alt ?? '', inLink);
      case 'html':
        return /^<br\s*\/?>$/i.test(node.value) ? html`<br>\n` : withoutComments(node.value);
      default:
        return 'children' in node ? this.inline(node.children, inLink) : plainText(node);
    }
  }

  private text(value: string, inLink: boolean): Part {
    const parts: Part[] = [];
    let end = 0;
    for (const match of value.matchAll(INLINE)) {
      const [whole, label, struck, tag, address] = match;
      parts.push(value.slice(end, match.index));
      end = match.index + whole.length;
      if (label !== undefined) parts.push(this.reference(label, inLink));
      else if (struck !== undefined) parts.push(html`<del>${this.text(struck, inLink)}</del>`);
      else if (tag !== undefined) parts.push(this.inFindings ? confidence(tag) : whole);
      else if (address !== undefined) {
        const url = inLink ? address : trimAddress(address);
        parts.push(this.link(url, url, url, inLink));
        end -= whole.length - url.length;
      }
    }
    return [...parts, value.slice(end)];
  }

  private reference(label: string, inLink: boolean): Part {
    if (inLink || !this.footnotes.has(label.toLowerCase())) return `[^${label}]`;
    return html`<sup><a href="#${sourceId(label)}" aria-label="Source ${label}">${label}</a></sup>`;
  }

  private link(url: string, content: Part, text: string, inLink: boolean): Part {
    const target = inLink ? null : linkTarget(url);
    if (target === null) return content;
    const label = text.trim() === '' ? url : content;
    return target.external
      ? html`<a href="${target.href}" rel="noopener noreferrer">${label}</a>`
      : html`<a href="${target.href}">${label}</a>`;
  }

  /** Not loaded: that would tell another server who is reading what. */
  private image(url: string, alt: string, inLink: boolean): Part {
    const label = `Image: ${alt.trim() || 'no description'}`;
    return this.link(url, label, label, inLink);
  }

  private id(wanted: string): string {
    let id = wanted;
    let count = this.counts.get(wanted) ?? 1;
    while (this.ids.has(id)) id = `${wanted}-${++count}`;
    this.counts.set(wanted, count);
    this.ids.add(id);
    return id;
  }
}

const confidence = (tag: string) => {
  const level = tag.toLowerCase();
  return html`<span class="confidence ${level}">${level}</span>`;
};

const isSection = (node: RootContent) => node.type === 'heading' && node.depth <= 2;

const sourceId = (label: string) => `source-${label.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;

const withoutComments = (markup: string) => markup.replace(/<!--[\s\S]*?(?:-->|$)/g, '');

const isPipeRow = (line: string) => line.includes('|') && DELIMITER_ROW.test(line);

/** Whether this line turns the one above it into the header of a table. */
const isDelimiter = (line: string, header = '') =>
  isPipeRow(line) && header.includes('|') && cells(line).length === cells(header).length;

function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/** A web address as found in text, without punctuation that belongs to the sentence. */
function trimAddress(address: string): string {
  const count = (character: string) => address.split(character).length - 1;
  let unopened = count(')') - count('(');
  let end = address.length;
  for (; end > 0; end--) {
    const last = address[end - 1] ?? '';
    if (last === ')' && unopened > 0) unopened--;
    else if (!/[.,;:!?*_'\]]/.test(last)) break;
  }
  return address.slice(0, end);
}

/** Where topics live, as far as links between them are concerned. */
const BASE = 'http://viewer.invalid/topics/topic';

/** Where a link may lead: the web, mail, another topic or a place on this page. */
function linkTarget(url: string): { href: string; external: boolean } | null {
  if (url.startsWith('#')) return { href: url, external: false };
  if (!URL.canParse(url, BASE)) return null;
  const parsed = new URL(url, BASE);
  if (parsed.origin === new URL(BASE).origin) {
    // Files link to each other by path: "redis.md" or "../topics/redis.md#findings".
    const slug = /^\/topics\/([a-z0-9-]+?)(?:\.md)?$/.exec(parsed.pathname)?.[1];
    return slug ? { href: `/topics/${slug}${parsed.hash}`, external: false } : null;
  }
  const followed = ['http:', 'https:', 'mailto:'].includes(parsed.protocol);
  return followed ? { href: parsed.href, external: true } : null;
}
