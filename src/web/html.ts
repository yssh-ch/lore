/** Markup that may go into a page as it is. Only `html` makes it. */
export class Html {
  constructor(readonly markup: string) {}
}

export type Part = Html | string | number | null | undefined | false | Part[];

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escaped(text: string): string {
  return (
    text
      // biome-ignore lint/suspicious/noControlCharactersInRegex: they have no place in a page
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/[&<>"']/g, (character) => ENTITIES[character] ?? '')
  );
}

function show(part: Part): string {
  if (part instanceof Html) return part.markup;
  if (Array.isArray(part)) return part.map(show).join('');
  return part === null || part === undefined || part === false ? '' : escaped(String(part));
}

/**
 * A piece of a page. Everything put into it is escaped, unless `html` made it.
 * Attributes must be written in double quotes.
 */
export function html(text: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(text.reduce((out, piece, index) => out + show(parts[index - 1]) + piece, ''));
}

/** Pieces with something between them. */
export const join = (parts: Part[], between: Part): Part[] =>
  parts.flatMap((part, index) => (index === 0 ? [part] : [between, part]));
