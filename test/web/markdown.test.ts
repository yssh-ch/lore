import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/store/frontmatter.js';
import { renderMarkdown } from '../../src/web/markdown.js';
import { FIXTURES } from '../helpers.js';
import { allTags, parseMarkup, type Tag } from './check-page.js';

const render = (body: string, options = {}) => renderMarkdown(body, options).content.markup.trim();

/** What text from topics may turn into, and with which attributes. */
const ALLOWED: Record<string, string[]> = {
  ...Object.fromEntries(
    ['p', 'ul', 'li', 'blockquote', 'hr', 'br', 'em', 'strong', 'code', 'sup', 'del', 'table'].map(
      (name) => [name, name === 'p' ? ['class'] : []],
    ),
  ),
  ...Object.fromEntries(['thead', 'tbody', 'tr'].map((name) => [name, []])),
  ...Object.fromEntries(['h2', 'h3', 'h4', 'h5', 'h6'].map((name) => [name, ['id']])),
  ol: ['start'],
  a: ['href', 'rel', 'aria-label'],
  pre: ['tabindex'],
  span: ['class', 'role', 'aria-label'],
  div: ['class', 'id', 'role', 'aria-label', 'tabindex'],
  th: ['scope', 'class'],
  td: ['class'],
};

/** Every class the renderer uses; text must not be able to choose one. */
const CLASSES =
  /^(?:empty|raw|task|scroll|source|source-label|start|center|end|confidence (?:high|medium|low|unverified|unsourced))$/;

function expectSafe(markup: string): Tag[] {
  const tags = allTags(parseMarkup(markup));
  for (const { name, attributes } of tags) {
    expect(Object.keys(ALLOWED), markup).toContain(name);
    for (const key of Object.keys(attributes))
      expect(ALLOWED[name], `${name} ${key}`).toContain(key);
    if (attributes.class) expect(attributes.class).toMatch(CLASSES);
    if (name === 'a') {
      expect(attributes.href).toMatch(
        /^(?:https?:\/\/[^\s"]+|mailto:[^\s"]*|\/topics\/[a-z0-9-]+(?:#[^\s"]*)?|#[^"]*)$/,
      );
    }
  }
  return tags;
}

describe('what text becomes', () => {
  it.each([
    [
      'a paragraph',
      'Some *words* and **more**.',
      '<p>Some <em>words</em> and <strong>more</strong>.</p>',
    ],
    ['code', 'Use `a < b`.', '<p>Use <code>a &lt; b</code>.</p>'],
    [
      'a code block',
      '```sql\nselect 1 < 2\n```',
      '<pre tabindex="0"><code>select 1 &lt; 2</code></pre>',
    ],
    ['a tight list', '- a\n- b', '<ul>\n<li>a</li>\n<li>b</li>\n</ul>'],
    ['a loose list', '- a\n\n- b', '<ul>\n<li><p>a</p>\n</li>\n<li><p>b</p>\n</li>\n</ul>'],
    ['a numbered list', '3. a\n4. b', '<ol start="3">\n<li>a</li>\n<li>b</li>\n</ol>'],
    ['a quote', '> a', '<blockquote>\n<p>a</p>\n</blockquote>'],
    ['a rule', '---', '<hr>'],
    ['strikethrough', 'Not ~~this~~.', '<p>Not <del>this</del>.</p>'],
    ['a line break', 'a  \nb<br>c', '<p>a<br>\nb<br>\nc</p>'],
    [
      'an open task',
      '- [ ] Ask',
      '<ul>\n<li><span class="task" role="img" aria-label="Open">☐</span> Ask</li>\n</ul>',
    ],
    [
      'a task that is done',
      '- [x] Ask',
      '<ul>\n<li><span class="task" role="img" aria-label="Done">☑</span> Ask</li>\n</ul>',
    ],
    ['a comment, which is for writers', 'a <!-- b --> c\n\n<!-- d -->', '<p>a  c</p>'],
  ])('%s', (_, body, expected) => {
    expect(render(body)).toBe(expected);
  });

  it('a finding: its date, confidence and sources', () => {
    const markup = render(
      '## Findings\n\n- **2026-11-25** (high) Fast. [^s1][^s2]\n- **2026-11-25** (Low) Slow. (unsourced)\n\n### Costs (medium)\n\n## Sources\n\n[^s1]: Test — https://example.com/a — retrieved 2026-11-25\n[^s2]: https://example.com/b',
    );
    expect(markup).toContain(
      '<strong>2026-11-25</strong> <span class="confidence high">high</span> Fast.',
    );
    expect(markup).toContain(
      '<sup><a href="#source-s1" aria-label="Source s1">s1</a></sup><sup><a href="#source-s2" aria-label="Source s2">s2</a></sup>',
    );
    expect(markup).toContain('<span class="confidence low">low</span> Slow.');
    expect(markup).toContain('<span class="confidence unsourced">unsourced</span>');
    expect(markup).toContain('Costs <span class="confidence medium">medium</span></h3>');
    expect(markup).toContain(
      '<div class="source" id="source-s1"><span class="source-label">s1</span> <span>Test — <a href="https://example.com/a" rel="noopener noreferrer">https://example.com/a</a> — retrieved 2026-11-25</span></div>',
    );
    expect(markup).toContain('id="source-s2"');
  });

  it('sources next to each other that are nothing but an address', () => {
    // remark reads "[^s1][^s2]" as a link called "^s1" here.
    const markup = render(
      'A. [^s1][^s2] [b][^s1]\n\n[^s1]: https://a.example\n[^s2]: https://b.example',
    );
    const marks = [...markup.matchAll(/aria-label="Source (s\d)"/g)].map((match) => match[1]);
    expect(marks).toEqual(['s1', 's2', 's1']);
    expect(markup).toContain('b<sup>');
  });

  it('a source that is listed twice has one place to go to', () => {
    const markup = render('A. [^a]\n\n- [^a]: One\n- [^a]: Two');
    expect(markup.match(/id="source-a"/g)).toHaveLength(1);
    expect(markup).toContain('Two');
  });

  it('only marks confidence where a finding has it', () => {
    expect(render('It went (high) up.')).toBe('<p>It went (high) up.</p>');
    const changelog =
      '## Findings\n\n- (high) A.\n\n## Changelog\n\n- @user-a added a finding (low)';
    expect(render(changelog)).toContain('<li>@user-a added a finding (low)</li>');
    expect(render('## Findings\n\n(high)', { fragment: true })).not.toContain('confidence');
  });

  it('sources written as a list, over several lines, or after text', () => {
    expect(render('x [^a]\n\n- [^a]: One\n- [^b]: Two')).toContain(
      '<li><div class="source" id="source-a">',
    );
    expect(render('x [^a]\n\n[^a]: One two\nmore of it')).toContain(
      '<span>One two\nmore of it</span>',
    );
    expect(render('Text.\n[^a]: One')).toMatch(
      /^<p>Text\.<\/p>\n<div class="source" id="source-a">/,
    );
  });

  it('a mark for a source that is not there stays text', () => {
    expect(render('See [^nope].')).toBe('<p>See [^nope].</p>');
  });

  it('tables, with alignment, markup in cells and escaped bars', () => {
    const markup = render('| A | B \\| C |\n|:-:|--:|\n| **x** | `y` |\n| only |');
    expect(markup).toContain(
      '<th scope="col" class="center">A</th><th scope="col" class="end">B | C</th>',
    );
    expect(markup).toContain(
      '<td class="center"><strong>x</strong></td><td class="end"><code>y</code></td>',
    );
    expect(markup).toContain('<td class="center">only</td><td class="end"></td>');
    expect(render('Before\na | b\n--|--\n1 | 2')).toMatch(/^<p>Before<\/p>\n<div class="scroll"/);
    expect(render('- a | b\n  --|--\n  1 | 2')).toContain('<li><div class="scroll"');
    expect(render('> | a | b |\n> |--|--|\n> | 1 | 2 |')).toContain('<td class="start">2</td>');
  });

  it('what only looks like a table stays a paragraph', () => {
    expect(render('a | b\nc | d')).toBe('<p>a | b\nc | d</p>');
    expect(render('a | b\n--|--|--')).not.toContain('<table>');
  });

  it('headings below the page title, without skipping a level', () => {
    const { content, sections } = renderMarkdown('# One\n\n#### Two\n\n## Three\n\nx');
    expect(content.markup).toContain('<h2 id="one">One</h2>');
    expect(content.markup).toContain('<h3 id="two">Two</h3>');
    expect(sections).toEqual([
      { id: 'one', title: 'One' },
      { id: 'three', title: 'Three' },
    ]);
  });

  it('ids that are unique on the page', () => {
    const ids = new Set(['content']);
    const markup = renderMarkdown('## Content\n\n## Notes\n\n## Notes\n\n## ...', { ids }).content
      .markup;
    for (const id of ['content-2', 'notes', 'notes-2', 'section']) {
      expect(markup).toContain(`<h2 id="${id}">`);
    }
  });

  it('a section without content says so', () => {
    expect(render('## TL;DR\n\n<!-- hint -->\n\n## Findings\n\nx')).toBe(
      '<h2 id="tl-dr">TL;DR</h2>\n<p class="empty">Nothing here yet.</p>\n<h2 id="findings">Findings</h2>\n<p>x</p>',
    );
    expect(render('## A\n\n### B\n\nx')).not.toContain('Nothing here yet');
  });

  it('a question has no headings or sources of its own', () => {
    const markup = render('# Why?\n\nSee [^s1].\n\n[^s1]: x y', { fragment: true });
    expect(markup).not.toMatch(/<h\d|id=/);
    expect(markup).toContain('<p><strong>Why?</strong></p>');
    const source = render('[^s1]: https://example.com/x', { fragment: true });
    expect(source).toMatch(
      /^<p>\[\^s1\]: <a href="https:\/\/example\.com\/x"[^>]*>[^<]*<\/a><\/p>$/,
    );
  });
});

describe('links', () => {
  const href = (markdown: string) => /href="([^"]*)"/.exec(render(markdown))?.[1] ?? null;

  it.each([
    ['[a](https://example.com/x)', 'https://example.com/x'],
    ['<https://example.com/x>', 'https://example.com/x'],
    ['[a][b]\n\n[b]: https://example.com/x', 'https://example.com/x'],
    ['[a](mailto:user-a@example.com)', 'mailto:user-a@example.com'],
    ['[a](#findings)', '#findings'],
    ['[a](redis.md)', '/topics/redis'],
    ['[a](./redis.md#findings)', '/topics/redis#findings'],
    ['[a](../topics/redis.md)', '/topics/redis'],
    ['[a](redis)', '/topics/redis'],
    ['[a](/topics/redis.md)', '/topics/redis'],
  ])('%s leads to %s', (markdown, expected) => {
    expect(href(markdown)).toBe(expected);
  });

  it.each([
    ['see https://example.com/x.', 'https://example.com/x'],
    ['(https://example.com/x)', 'https://example.com/x'],
    ['https://example.com/a_(b)', 'https://example.com/a_(b)'],
    ['**https://example.com/x**', 'https://example.com/x'],
  ])('a bare address in %j', (markdown, expected) => {
    expect(href(markdown)).toBe(expected);
  });

  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'java&#10;script:alert(1)',
    '&#x6A;avascript:alert(1)',
    'vbscript:x',
    'data:text/html,x',
    'file:///etc/passwd',
    'blob:https://example.com/x',
    '/questions',
    '/etc/passwd',
    '../lore.config.yaml',
    '../../secret.md',
    'http://',
  ])('%s leads nowhere, and its text stays', (url) => {
    const markup = render(`[text](${url})`);
    expect(markup).not.toContain('<a');
    expect(markup).toContain('text');
  });

  it('never loads an image, because that tells its server who reads what', () => {
    expect(render('![A chart](https://example.com/c.png)')).toBe(
      '<p><a href="https://example.com/c.png" rel="noopener noreferrer">Image: A chart</a></p>',
    );
    expect(render('![](chart.png)')).toBe('<p>Image: no description</p>');
  });

  it('are not nested, and always have text', () => {
    for (const body of [
      '[see https://a.example](https://b.example)',
      '[![x](https://a.example/y.png)](https://b.example)',
      '[a [^s1]](https://b.example)\n\n[^s1]: x y',
    ]) {
      const tags = expectSafe(render(body));
      const links = tags.filter(({ name }) => name === 'a');
      for (const link of links) expect(allTags(link).some(({ name }) => name === 'a')).toBe(false);
    }
    expect(render('[](https://example.com/x)')).toContain('>https://example.com/x</a>');
  });
});

describe('text from others', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'a <b onclick="x">b</b>',
    '<a href="javascript:alert(1)">x</a>',
    '<style>body{display:none}</style>',
    '<iframe src="https://example.com"></iframe>',
    '## <svg onload=alert(1)>',
    '[<img src=x onerror=alert(1)>](https://example.com)',
    '`</code><script>`',
    '```\n</code></pre><script>alert(1)</script>\n```',
    '| <script> | b |\n|--|--|\n| " onclick="x | <i> |',
    '[a](https://example.com/"onmouseover="x)',
    '[a](<https://example.com/" onmouseover="x>)',
    '![" onerror="x](https://example.com/x.png)',
    '[^"><script>]: x\n\n[^"><script>]',
    '- [ ] <script>',
    '- **2026-11-25** (high) <script>',
    '<!-- --><script>alert(1)</script>',
    '<!-- unclosed <script>',
    '&lt;script&gt; &amp; "quotes" \'single\'',
    'null \u0000 and \u001b[31m escape',
  ])('%j becomes nothing but text', (body) => {
    expectSafe(render(body));
    expectSafe(render(body, { fragment: true }));
  });

  it('cannot hold characters that have no place in a page', () => {
    expect(render('a\u0007b\u001b[31mc `d\u0008`')).toBe('<p>ab[31mc <code>d</code></p>');
  });

  it('is shown as written, not swallowed', () => {
    expect(render('<b>x</b>')).toBe('<p>&lt;b&gt;x&lt;/b&gt;</p>');
    expect(render('<script>a</script>')).toBe('<p class="raw">&lt;script&gt;a&lt;/script&gt;</p>');
  });

  it('is safe however it is put together', () => {
    const pieces = [
      ...[
        '<script>',
        '</script>',
        '<!--',
        '-->',
        '"',
        "'",
        '&',
        '<',
        '>',
        '`',
        '```\n',
        '~~',
        '**',
      ],
      ...[
        '[',
        ']',
        '(',
        ')',
        '![',
        '](',
        'javascript:',
        'https://x.example/',
        '[^s1]',
        '[^s1]: ',
        '_',
      ],
      ...[
        '|',
        '|--|--|\n',
        '- ',
        '- [ ] ',
        '> ',
        '# ',
        '## ',
        '1. ',
        '\n',
        '\n\n',
        '    ',
        '\\',
        '<br>',
      ],
      ...[
        '(high)',
        '**2026-11-25** ',
        '(unsourced)',
        '&#106;',
        '&quot;',
        'word ',
        ' onload=x ',
        '\t',
      ],
    ];
    // A small generator with a fixed seed, so that a failure can be repeated.
    let seed = 20261125;
    const random = (below: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >>> 8) % below;
    };
    for (let run = 0; run < 3000; run++) {
      const body = Array.from({ length: 2 + random(24) }, () => pieces[random(pieces.length)]).join(
        '',
      );
      try {
        expectSafe(render(body));
        expectSafe(render(body, { fragment: true }));
      } catch (error) {
        throw new Error(`unsafe: ${JSON.stringify(body)}\n${render(body)}`, { cause: error });
      }
    }
  });

  it.each(
    Object.entries({
      brackets: '['.repeat(20_000),
      strikethrough: '~~a '.repeat(20_000),
      brackets_in_an_address: `https://x.example/${')'.repeat(20_000)}`,
      marks_in_an_address: `https://x.example/${'.'.repeat(20_000)}`,
      delimiters: `| a | b |\n|${'-|'.repeat(20_000)}`,
      spaces: `|${' '.repeat(20_000)}|\n|${' '.repeat(20_000)}-`,
      a_footnote: `[^${'a'.repeat(20_000)}`,
      comments: '<!--'.repeat(20_000),
      rows: '| a | b |\n'.repeat(10_000),
      headings: '## Same\n\n'.repeat(10_000),
      quotes: `${'> '.repeat(300)}a`,
      lists: `${'- '.repeat(300)}a`,
    }),
  )('cannot stall the viewer with many %s', (_, body) => {
    const started = performance.now();
    render(body);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('the fixtures', () => {
  const topics = join(FIXTURES, 'workspace/topics');
  it.each(readdirSync(topics))('%s', (file) => {
    const { body } = parseMarkdown(readFileSync(join(topics, file), 'utf8'));
    const markup = render(body);
    const tags = expectSafe(markup);
    const ids = new Set(tags.map(({ attributes }) => attributes.id));
    for (const { attributes } of tags) {
      if (attributes.href?.startsWith('#')) expect(ids).toContain(attributes.href.slice(1));
    }
    expect(markup, 'every finding shows its confidence').toContain('class="confidence ');
    expect(markup, 'no mark of markdown is left').not.toMatch(/\*\*|\[\^|\]\(/);
  });
});
