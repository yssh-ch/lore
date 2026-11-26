import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addFinding, createTopic } from '../../src/core/index.js';
import type { AddFindingInput } from '../../src/schemas/inputs.js';
import { FIXTURES, openAs, tempDir } from '../helpers.js';

type Edit = Omit<AddFindingInput, 'slug'>;

const CONFIG = 'workspace: golden\nmembers:\n  - handle: user-a\n    name: User A\n';

function workspaceWith(topic: string): string {
  const root = tempDir();
  mkdirSync(join(root, 'topics'));
  writeFileSync(join(root, 'lore.config.yaml'), CONFIG);
  writeFileSync(join(root, 'topics/topic.md'), topic);
  return root;
}

function applyEdits(input: string, edits: Edit[]): string {
  const root = workspaceWith(input);
  for (const edit of edits) addFinding(openAs(root, 'user-a'), { slug: 'topic', ...edit });
  return readFileSync(join(root, 'topics/topic.md'), 'utf8');
}

const CASES: Record<string, Edit[]> = {
  // Odd spacing, comments, setext headings, "*" and "+" bullets, code that looks like sections.
  quirky: [
    {
      text: 'A new finding next to odd formatting.',
      confidence: 'medium',
      sources: ['New page — https://example.com/new'],
    },
  ],
  // Sections that do not exist yet are created where the template puts them.
  'missing-sections': [
    {
      text: 'Needs Sources and Changelog.',
      confidence: 'high',
      sources: ['https://example.com/a'],
    },
  ],
  'missing-findings': [
    { text: 'Needs Findings and Sources.', confidence: 'high', sources: ['https://example.com/a'] },
  ],
  // A new finding must not land inside someone's sub-heading.
  'sub-headings': [
    {
      text: 'Belongs to neither sub-heading.',
      confidence: 'low',
      sources: ['https://example.com/plans'],
    },
  ],
  'multi-line': [
    {
      text: 'Measured it:\n\n```sh\n## not a heading\ntime run\n```\n\nTwice as fast.',
      confidence: 'high',
      sources: ['https://example.com/bench'],
    },
    { text: '| a | b |\n|---|---|\n| 1 | 2 |', confidence: 'medium', sources: [] },
  ],
  'reuse-source': [
    {
      text: 'Cites two known sources and one new one.',
      confidence: 'high',
      sources: [
        'https://example.com/plans',
        'Vendor call with Acme',
        'https://www.example.com/new/',
        'https://example.com/plans',
      ],
    },
  ],
  'empty-sections': [
    { text: 'First ever finding.', confidence: 'unverified', sources: ['https://example.com/a'] },
    { text: 'Second finding.', confidence: 'low', sources: ['https://example.com/b'] },
  ],
  'bulleted-sources': [
    { text: 'After an ordered list.', confidence: 'high', sources: ['https://example.com/a'] },
  ],
};

describe('golden files: adding findings', () => {
  it.each(Object.entries(CASES))('%s', async (name, edits) => {
    const directory = join(FIXTURES, 'golden', name);
    const input = readFileSync(join(directory, 'input.md'), 'utf8');
    await expect(applyEdits(input, edits)).toMatchFileSnapshot(join(directory, 'expected.md'));
  });

  it('CRLF input gives the same LF result', () => {
    const directory = join(FIXTURES, 'golden/quirky');
    const input = readFileSync(join(directory, 'input.md'), 'utf8').replaceAll('\n', '\r\n');
    const expected = readFileSync(join(directory, 'expected.md'), 'utf8');
    expect(applyEdits(input, CASES.quirky ?? [])).toBe(expected);
  });

  it('a byte order mark is dropped and nothing else changes', () => {
    const directory = join(FIXTURES, 'golden/quirky');
    const input = `﻿${readFileSync(join(directory, 'input.md'), 'utf8')}`;
    const expected = readFileSync(join(directory, 'expected.md'), 'utf8');
    expect(applyEdits(input, CASES.quirky ?? [])).toBe(expected);
  });
});

describe('golden files: new topic', () => {
  it('matches the template, with values that need YAML quoting', async () => {
    const root = workspaceWith('');
    const { path } = createTopic(openAs(root, 'user-a'), {
      title: 'Costs: "on-demand" vs. slots #2',
      summary: 'What: a summary that\nneeds quoting, with a # in it.',
      tags: ['gcp', 'cost, billing', 'yes', '2026'],
      related: ['topic'],
    });
    const text = readFileSync(join(root, path), 'utf8').replace(
      /^id: tp_[0-9A-HJKMNP-TV-Z]{26}$/m,
      'id: tp_<ULID>',
    );
    await expect(text).toMatchFileSnapshot(join(FIXTURES, 'golden/new-topic.expected.md'));
  });
});
