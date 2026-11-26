import { describe, expect, it } from 'vitest';
import { findingLines, readFindings, resolveSources } from '../../src/core/findings.js';

describe('resolveSources', () => {
  const body = [
    '## Findings',
    '',
    '<!-- example: [^s9] -->',
    '- cites a missing note [^s4]',
    '',
    '## Sources',
    '',
    '[^s1]: One — https://example.com/one — retrieved 2026-01-01',
    '[^web]: [Two](https://example.com/two)',
    '[^s2]: Vendor call, 2026-01-02 — retrieved 2026-01-02',
  ].join('\n');
  const resolve = (...sources: string[]) => resolveSources(body, sources, '2026-11-25');

  it('numbers after every label in use, ignoring comments', () => {
    expect(resolve('https://example.com/new')).toEqual([
      {
        label: 's5',
        text: 'example.com/new — https://example.com/new — retrieved 2026-11-25',
        added: true,
      },
    ]);
  });

  it('starts at s1 in a fresh topic', () => {
    expect(resolveSources('', ['https://example.com'], '2026-11-25')[0]?.label).toBe('s1');
  });

  it.each([
    ['https://example.com/one', 's1'],
    ['Another title — https://example.com/one', 's1'],
    ['https://example.com/two', 'web'],
    ['Vendor call, 2026-01-02', 's2'],
  ])('reuses the footnote for %j', (source, label) => {
    expect(resolve(source)).toMatchObject([{ label, added: false }]);
  });

  it.each(['https://example.com/one/more', 'https://example.com/on', 'Vendor call'])(
    'does not confuse %j with a longer or shorter source',
    (source) => {
      expect(resolve(source)).toMatchObject([{ label: 's5', added: true }]);
    },
  );

  it('lists a source once when it is given twice', () => {
    const twice = resolve('https://example.com/new', 'Title — https://example.com/new');
    expect(twice).toHaveLength(1);
  });

  it.each([
    ['Title — https://example.com/x', 'Title — https://example.com/x'],
    ['Title - https://example.com/x', 'Title — https://example.com/x'],
    ['https://www.example.com/x/', 'example.com/x — https://www.example.com/x/'],
    ['Interview with User B', 'Interview with User B'],
  ])('writes %j as %j', (source, text) => {
    expect(resolve(source)[0]?.text).toBe(`${text} — retrieved 2026-11-25`);
  });
});

describe('findingLines', () => {
  const lines = (text: string, labels = ['s1', 's2']) =>
    findingLines({ date: '2026-11-25', confidence: 'high', text, labels });

  it('puts date, confidence, text and sources on one line', () => {
    expect(lines('Text.')).toEqual(['**2026-11-25** (high) Text. [^s1][^s2]']);
  });

  it('tags findings without sources, unless the text cites one itself', () => {
    expect(lines('Text.', [])).toEqual(['**2026-11-25** (high) Text. (unsourced)']);
    expect(lines('Text [^s1].', [])).toEqual(['**2026-11-25** (high) Text [^s1].']);
    expect(lines('Text (unsourced).', [])).toEqual(['**2026-11-25** (high) Text (unsourced).']);
  });

  it('keeps blocks that must start a line on their own line', () => {
    expect(lines('```\ncode\n```')).toEqual([
      '**2026-11-25** (high) [^s1][^s2]',
      '',
      '```',
      'code',
      '```',
    ]);
  });
});

describe('readFindings', () => {
  const read = (...lines: string[]) => readFindings(['## Findings', '', ...lines].join('\n'));

  it('reads bullets', () => {
    expect(read('- **2026-11-25** (high) Text. [^s1]', '- (LOW) other [^s2] [^s3]')).toEqual({
      findings: [
        { line: 3, confidence: 'high', markedUnsourced: false, refs: ['s1'] },
        { line: 4, confidence: 'low', markedUnsourced: false, refs: ['s2', 's3'] },
      ],
      uncitedProse: [],
    });
  });

  it('counts sources in nested content but not in code or comments', () => {
    const { findings } = read(
      '- (high) Text',
      '  - detail [^s1]',
      '- (high) `[^s2]` <!-- [^s3] -->',
    );
    expect(findings.map(({ refs }) => refs)).toEqual([['s1'], []]);
  });

  it('reads a tagged heading with everything below it as one finding', () => {
    const { findings } = read('### Claim (medium)', '', 'Prose.', '', '- detail', '- more [^s1]');
    expect(findings).toMatchObject([{ line: 3, confidence: 'medium', refs: ['s1'] }]);
  });

  it('accepts the tag in the first paragraph below a heading', () => {
    const { findings } = read('### Claim', '', '(medium) Prose. [^s1]', '', '- detail');
    expect(findings).toMatchObject([{ line: 3, confidence: 'medium', refs: ['s1'] }]);
  });

  it('treats an untagged heading over bullets as a group', () => {
    const { findings } = read('### Group', '', '- (high) a [^s1]', '- (low) b [^s2]');
    expect(findings.map(({ line }) => line)).toEqual([5, 6]);
  });

  it('looks inside nested groups', () => {
    const { findings } = read('### Group', '', '#### Inner', '', '- (high) a [^s1]');
    expect(findings.map(({ line }) => line)).toEqual([7]);
  });

  it('flags an untagged heading over prose as a finding without tags', () => {
    expect(read('### Claim', '', 'Prose.').findings).toMatchObject([
      { confidence: null, refs: [], markedUnsourced: false },
    ]);
  });

  it('reports prose that cites nothing, and only that', () => {
    expect(read('Cited [^s1].', '', 'Not cited.', '', '<!-- hint -->')).toEqual({
      findings: [],
      uncitedProse: [5],
    });
  });

  it('reads nothing from other sections', () => {
    expect(readFindings('## Notes\n\n- claim\n')).toEqual({ findings: [], uncitedProse: [] });
  });
});
