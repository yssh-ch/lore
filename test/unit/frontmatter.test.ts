import { describe, expect, it } from 'vitest';
import { inlineYaml, parseMarkdown, withBody, withScalars } from '../../src/store/frontmatter.js';

describe('parseMarkdown', () => {
  it('splits a file and keeps dates as text', () => {
    const doc = parseMarkdown('---\ntitle: T\nupdated: 2026-11-25\n---\n\n## Body\n');
    expect(doc).toMatchObject({
      data: { title: 'T', updated: '2026-11-25' },
      hasFrontmatter: true,
      error: null,
      body: '\n## Body\n',
      bodyLine: 5,
    });
  });

  it('keeps timestamps with offsets as text', () => {
    const { data } = parseMarkdown('---\nasked_at: 2026-11-26T10:12:00+05:30\n---\n');
    expect(data.asked_at).toBe('2026-11-26T10:12:00+05:30');
  });

  it.each([
    ['no frontmatter', '# Title\n\ntext\n'],
    ['an empty file', ''],
    ['four dashes', '----\ntitle: T\n----\n'],
    ['a fence later in the file', 'text\n---\ntitle: T\n---\n'],
  ])('treats %s as body only', (_, raw) => {
    expect(parseMarkdown(raw)).toMatchObject({
      data: {},
      hasFrontmatter: false,
      error: null,
      body: raw,
      bodyOffset: 0,
      bodyLine: 1,
    });
  });

  it('leaves horizontal rules in the body alone', () => {
    const raw = '---\ntitle: T\n---\none\n\n---\n\ntwo\n';
    expect(parseMarkdown(raw).body).toBe('one\n\n---\n\ntwo\n');
  });

  it.each([
    ['invalid YAML', '---\ntitle: "open\n---\nbody\n'],
    ['duplicate keys', '---\na: 1\na: 2\n---\nbody\n'],
    ['a list', '---\n- one\n- two\n---\nbody\n'],
    ['plain text', '---\njust words\n---\nbody\n'],
  ])('reports %s instead of throwing', (_, raw) => {
    const doc = parseMarkdown(raw);
    expect(doc.error).not.toBeNull();
    expect(doc.data).toEqual({});
    expect(doc.body).toBe('body\n');
    expect(withBody(doc, doc.body)).toBe(raw);
  });

  it('reports a missing closing fence', () => {
    expect(parseMarkdown('---\ntitle: T\n').error).toContain('closing');
  });

  // gray-matter evals files that start with `---js` unless told otherwise.
  it.each(['js', 'javascript', 'json', 'coffee', ' js'])(
    'never executes or parses "---%s" frontmatter',
    (language) => {
      const global = globalThis as { lorePwned?: boolean };
      const raw = `---${language}\n{ title: (globalThis.lorePwned = true, "x") }\n---\nbody\n`;
      expect(parseMarkdown(raw).data).toEqual({});
      expect(global.lorePwned).toBeUndefined();
    },
  );
});

describe('withScalars', () => {
  const wrap = (yaml: string) => `---\n${yaml}---\n\nBody\n`;

  it.each([
    ['plain', 'a: 1\nupdated: 2026-01-01\nb: 2\n', 'a: 1\nupdated: 2026-11-25\nb: 2\n'],
    [
      'with a trailing comment and spacing',
      'updated:   2026-01-01   # auto\n',
      'updated:   2026-11-25   # auto\n',
    ],
    ['quoted', 'updated: "2026-01-01"\n', 'updated: 2026-11-25\n'],
    ['empty', 'updated:\nb: 2\n', 'updated: 2026-11-25\nb: 2\n'],
    ['empty with a comment', 'updated: # todo\nb: 2\n', 'updated: 2026-11-25 # todo\nb: 2\n'],
    ['null', 'updated: null\nb: 2\n', 'updated: 2026-11-25\nb: 2\n'],
    ['block text', 'updated: >-\n  2026-01-01\nb: 2\n', 'updated: 2026-11-25\nb: 2\n'],
    ['missing', 'a: 1\n', 'a: 1\nupdated: 2026-11-25\n'],
    ['missing, after a comment', 'a: 1\n# end\n', 'a: 1\n# end\nupdated: 2026-11-25\n'],
    [
      'not fooled by nested or commented keys',
      '# updated: no\nnested:\n  updated: keep\nupdated: 2026-01-01\n',
      '# updated: no\nnested:\n  updated: keep\nupdated: 2026-11-25\n',
    ],
    [
      'not fooled by block text',
      'summary: |\n  updated: keep\nupdated: 2026-01-01\n',
      'summary: |\n  updated: keep\nupdated: 2026-11-25\n',
    ],
  ])('replaces a value: %s', (_, before, after) => {
    expect(withScalars(wrap(before), { updated: '2026-11-25' })).toBe(wrap(after));
  });

  it('leaves the file alone when the value is already set', () => {
    const raw = wrap('updated: "2026-11-25"   # quoted on purpose\n');
    expect(withScalars(raw, { updated: '2026-11-25' })).toBe(raw);
  });

  it('sets several values, quoting what needs it', () => {
    expect(withScalars(wrap('a: 1\n'), { title: 'x: y', answered_in: null })).toBe(
      wrap('a: 1\ntitle: "x: y"\nanswered_in: null\n'),
    );
  });

  it('works on empty frontmatter', () => {
    expect(withScalars('---\n---\nBody\n', { a: 'b' })).toBe('---\na: b\n---\nBody\n');
  });

  it('refuses rather than corrupting a file', () => {
    expect(() => withScalars('no frontmatter\n', { a: 'b' })).toThrow();
    expect(() => withScalars(wrap('{ a: 1 }\n'), { b: '2' })).toThrow();
    expect(() => withScalars(wrap('a: "open\n'), { a: 'b' })).toThrow();
  });
});

describe('inlineYaml', () => {
  it.each([
    ['plain words', 'plain words'],
    ['colon: inside', '"colon: inside"'],
    ['hash # inside', '"hash # inside"'],
    ['2026', '"2026"'],
    ['true', '"true"'],
    ['', '""'],
    ['line\nbreak', '"line\\nbreak"'],
    [['a', 'b'], '[a, b]'],
    [['a, b', '[c]', 'd: e'], '["a, b", "[c]", "d: e"]'],
    [[], '[]'],
    [null, 'null'],
  ])('%j', (value, expected) => {
    expect(inlineYaml(value)).toBe(expected);
    expect(parseMarkdown(`---\nk: ${inlineYaml(value)}\n---\n`).data.k).toEqual(value);
  });

  it('stays on one line however long the value is', () => {
    const value = 'word '.repeat(200).trim();
    expect(inlineYaml(value)).toBe(value);
    expect(inlineYaml([value, value])).not.toContain('\n');
  });
});
