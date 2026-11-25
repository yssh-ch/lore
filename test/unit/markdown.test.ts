import { describe, expect, it } from 'vitest';
import {
  appendFootnote,
  appendListItem,
  findSection,
  footnoteRefs,
  footnotes,
  prependListItem,
} from '../../src/core/markdown.js';

describe('findSection', () => {
  it('ignores headings in code, quotes and lists', () => {
    const body = '```\n## Findings\n```\n\n> ## Findings\n\n- ## Findings\n\n## Findings\n\nreal\n';
    expect(findSection(body, 'Findings')?.heading.position?.start.line).toBe(9);
  });

  it.each(['## findings', '## Findings:', '##   Findings  ##', '## **Findings**', 'Findings\n---'])(
    'recognizes %j',
    (heading) => {
      expect(findSection(`${heading}\n\ntext\n`, 'Findings')).not.toBeNull();
    },
  );

  it.each(['# Findings', '### Findings', '## Findings so far'])('does not take %j', (heading) => {
    expect(findSection(`${heading}\n\ntext\n`, 'Findings')).toBeNull();
  });

  it('ends at the next heading of level 1 or 2', () => {
    const body = '## Findings\n\na\n\n### Sub\n\nb\n\n# Top\n\nc\n';
    expect(findSection(body, 'Findings')?.nodes).toHaveLength(3);
  });
});

describe('appendListItem', () => {
  const add = (body: string) => appendListItem(body, 'Findings', ['new']);

  it.each([
    ['a tight list', '## Findings\n\n- a\n- b\n', '## Findings\n\n- a\n- b\n- new\n'],
    ['a loose list', '## Findings\n\n- a\n\n- b\n', '## Findings\n\n- a\n\n- b\n\n- new\n'],
    ['star bullets', '## Findings\n\n* a\n', '## Findings\n\n* a\n* new\n'],
    ['an indented list', '## Findings\n\n  - a\n', '## Findings\n\n  - a\n  - new\n'],
    ['nested lists', '## Findings\n\n- a\n  - x\n', '## Findings\n\n- a\n  - x\n- new\n'],
    ['no final newline', '## Findings\n\n- a', '## Findings\n\n- a\n- new\n'],
    ['trailing spaces', '## Findings\n\n- a  \n\n## X\n', '## Findings\n\n- a  \n- new\n\n## X\n'],
    ['a paragraph', '## Findings\n\ntext\n', '## Findings\n\ntext\n\n- new\n'],
    ['an empty section', '## Findings\n\n## X\n', '## Findings\n\n- new\n\n## X\n'],
    ['a section at the very end', '## Findings', '## Findings\n\n- new\n'],
    ['a heading right below', '## Findings\n- a\n## X\n', '## Findings\n- a\n- new\n\n## X\n'],
    ['sub-headings', '## Findings\n\n- a\n\n### S\n', '## Findings\n\n- a\n- new\n\n### S\n'],
    [
      'an unclosed code fence in the last item',
      '## Findings\n\n- a\n  ```\n  code\n\n## X\n',
      '## Findings\n\n- a\n  ```\n  code\n\n- new\n\n## X\n',
    ],
  ])('%s', (_, before, after) => {
    expect(add(before)).toBe(after);
  });

  it('indents continuation lines and leaves blank lines empty', () => {
    expect(appendListItem('## Findings\n', 'Findings', ['a', '', 'b'])).toBe(
      '## Findings\n\n- a\n\n  b\n',
    );
  });

  it('creates missing sections in template order', () => {
    expect(add('## TL;DR\n\nx\n\n## Sources\n')).toBe(
      '## TL;DR\n\nx\n\n## Findings\n\n- new\n\n## Sources\n',
    );
    expect(add('## TL;DR\n\nx')).toBe('## TL;DR\n\nx\n\n## Findings\n\n- new\n');
    expect(add('')).toBe('\n## Findings\n\n- new\n');
  });
});

describe('prependListItem', () => {
  const add = (body: string) => prependListItem(body, 'Changelog', 'new');

  it.each([
    ['a list', '## Changelog\n\n- a\n', '## Changelog\n\n- new\n- a\n'],
    ['a loose list', '## Changelog\n\n- a\n\n- b\n', '## Changelog\n\n- new\n\n- a\n\n- b\n'],
    ['text above the list', '## Changelog\n\nHi\n\n* a\n', '## Changelog\n\nHi\n\n* new\n* a\n'],
    ['an empty section', '## Changelog\n', '## Changelog\n\n- new\n'],
    ['only a comment', '## Changelog\n\n<!-- x -->\n', '## Changelog\n\n<!-- x -->\n\n- new\n'],
  ])('%s', (_, before, after) => {
    expect(add(before)).toBe(after);
  });
});

describe('footnotes', () => {
  it('reads definitions, with or without bullets, outside code and comments', () => {
    const body = [
      '## Sources',
      '',
      '[^s1]: One — https://example.com/1',
      '- [^S2]: Two',
      '',
      '<!-- [^s3]: commented -->',
      '',
      '    [^s4]: indented code',
      '',
      '```',
      '[^s5]: fenced code',
      '```',
    ].join('\n');
    expect(footnotes(body)).toEqual([
      { label: 's1', text: 'One — https://example.com/1' },
      { label: 's2', text: 'Two' },
    ]);
  });

  it('reads references', () => {
    expect(footnoteRefs('a [^s1][^S2] and [link](x) and [^two words]')).toEqual(['s1', 's2']);
  });

  it('appends directly below the last definition', () => {
    const add = (body: string) => appendFootnote(body, 'Sources', '[^n]: new');
    expect(add('## Sources\n\n[^a]: x\n')).toBe('## Sources\n\n[^a]: x\n[^n]: new\n');
    expect(add('## Sources\n\n[^a]: https://x.example\n')).toBe(
      '## Sources\n\n[^a]: https://x.example\n[^n]: new\n',
    );
    expect(add('## Sources\n\nSee below.\n')).toBe('## Sources\n\nSee below.\n\n[^n]: new\n');
  });
});
