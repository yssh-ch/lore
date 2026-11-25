import { expect } from 'vitest';

/**
 * Basic accessibility and safety of a page, checked on its text. Not a browser:
 * what needs one (focus order, the menu) was checked by hand, see docs/decisions.md.
 */

export interface Tag {
  name: string;
  attributes: Record<string, string>;
  /** Text inside, with that of inner tags; aria-label counts too. */
  text: string;
  children: Tag[];
}

const VOID = new Set(['meta', 'link', 'input', 'br', 'hr']);
const TOKEN = /<!doctype html>|<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*>/gy;

/** Parse markup strictly: a stray "<", an unquoted attribute or a wrong nesting fails. */
export function parseMarkup(markup: string): Tag {
  const root: Tag = { name: '#root', attributes: {}, text: '', children: [] };
  const open = [root];
  let at = 0;
  while (at < markup.length) {
    const next = markup.indexOf('<', at);
    const text = markup.slice(at, next === -1 ? undefined : next);
    expect(text, 'no bare ">" or "&" in text').not.toMatch(/>|&(?!(?:amp|lt|gt|quot|#39);)/);
    for (const tag of open) tag.text += text;
    if (next === -1) break;
    TOKEN.lastIndex = next;
    const match = TOKEN.exec(markup);
    expect(match, `malformed tag: ${markup.slice(next, next + 80)}`).not.toBeNull();
    const [whole, closing, name = '', rest = ''] = match ?? [''];
    at = next + whole.length;
    if (name === '') continue; // doctype
    if (closing) {
      expect(open.pop()?.name, `wrongly nested </${name}>`).toBe(name);
      continue;
    }
    const attributes: Record<string, string> = {};
    for (const [, key = '', , value = ''] of rest.matchAll(/([a-z-]+)(="([^"]*)")?/g)) {
      expect(attributes, `${name} has ${key} twice`).not.toHaveProperty(key);
      attributes[key] = value;
    }
    const tag: Tag = { name, attributes, text: attributes['aria-label'] ?? '', children: [] };
    open.at(-1)?.children.push(tag);
    if (!VOID.has(name)) open.push(tag);
  }
  expect(
    open.map((tag) => tag.name),
    'unclosed tags',
  ).toEqual(['#root']);
  return root;
}

export const allTags = (tag: Tag): Tag[] =>
  tag.children.flatMap((child) => [child, ...allTags(child)]);

/** Every page must pass this. */
export function checkPage(markup: string): Tag[] {
  expect(markup).toMatch(/^<!doctype html>\n<html lang="en">/);
  const tags = allTags(parseMarkup(markup));
  const named = (...names: string[]) => tags.filter(({ name }) => names.includes(name));
  const has = (attribute: string) => tags.filter(({ attributes }) => attribute in attributes);

  // Nothing that runs, and nothing from elsewhere.
  expect(named('script', 'style', 'iframe', 'img', 'object', 'embed', 'base')).toEqual([]);
  for (const { name, attributes } of tags) {
    for (const [key, value] of Object.entries(attributes)) {
      expect(key, `${name} ${key}`).not.toMatch(/^on|^style$|^srcset$|^formaction$/);
      if (key === 'src' || (name === 'link' && key === 'href')) expect(value).toMatch(/^\/[a-z]/);
      if (name === 'a' && key === 'href') {
        expect(value).toMatch(/^(?:\/(?!\/)|#|https?:\/\/|mailto:)/);
        if (/^https?:/.test(value)) expect(attributes.rel).toBe('noopener noreferrer');
      }
    }
  }

  // Page structure.
  expect(named('title')[0]?.text).toMatch(/\S/);
  expect(named('main')).toHaveLength(1);
  expect(named('h1')).toHaveLength(1);
  let level = 0;
  for (const { name, text } of named('h1', 'h2', 'h3', 'h4', 'h5', 'h6')) {
    const next = Number(name[1]);
    expect(next, `"${text}" skips a heading level`).toBeLessThanOrEqual(level + 1);
    expect(text, name).toMatch(/\S/);
    level = next;
  }
  for (const { attributes } of named('nav')) expect(attributes['aria-label']).toBeTruthy();

  // Ids, and what points at them.
  const ids = has('id').map(({ attributes }) => attributes.id ?? '');
  expect([...new Set(ids)], 'ids are unique').toEqual(ids);
  for (const { attributes } of tags) {
    for (const key of ['for', 'aria-labelledby', 'form', 'popovertarget']) {
      if (key in attributes) expect(ids, key).toContain(attributes[key]);
    }
    const fragment = /^#(.*)$/.exec(attributes.href ?? '')?.[1];
    if (fragment !== undefined) expect(ids, 'a link within the page').toContain(fragment);
  }

  // Controls.
  const labelled = new Set(named('label').map(({ attributes }) => attributes.for));
  for (const { attributes } of named('input', 'select')) {
    expect(labelled.has(attributes.id) || attributes['aria-label'], attributes.name).toBeTruthy();
  }
  for (const { name, text, attributes } of named('a', 'button')) {
    expect(text.trim(), `${name} ${attributes.href ?? ''} has text`).not.toBe('');
  }
  for (const { attributes } of has('tabindex')) expect(attributes.tabindex).toMatch(/^(?:0|-1)$/);
  for (const table of named('table')) {
    const headers = allTags(table).filter(({ name }) => name === 'th');
    expect(headers.length).toBeGreaterThan(0);
    for (const { attributes } of headers) expect(attributes.scope).toMatch(/^(?:col|row)$/);
  }
  // What scrolls sideways can be reached with the keyboard.
  for (const { attributes } of [...named('pre'), ...has('class').filter(isScroll)]) {
    expect(attributes.tabindex).toBe('0');
  }
  // Skipping to the content is the first thing one can do.
  const first = tags.find(({ name }) => ['a', 'button', 'input', 'select'].includes(name));
  expect(first?.attributes).toMatchObject({ class: 'skip', href: '#content' });
  return tags;
}

const isScroll = ({ attributes }: Tag) => attributes.class === 'scroll';
