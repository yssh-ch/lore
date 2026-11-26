import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { addFinding, createTopic, listTopics, reindex } from '../../src/core/index.js';
import { indexAfterWrite, updateIndex } from '../../src/core/indexing.js';
import { SearchIndex } from '../../src/store/search-index.js';
import { copyFixture, openAs } from '../helpers.js';

function contents(root: string) {
  const index = SearchIndex.open(root);
  try {
    return index.all();
  } finally {
    index.close();
  }
}

const finding = {
  slug: 'kafka-consumer-lag',
  text: 'New.',
  confidence: 'high' as const,
  sources: ['https://example.com/new'],
};

describe('reindex', () => {
  it('indexes every topic and question', () => {
    const root = copyFixture('workspace');
    expect(reindex(openAs(root, 'user-a'))).toEqual({
      message: 'Indexed 34 topics and 16 questions.',
      topics: 34,
      questions: 16,
    });
    const docs = contents(root);
    const question = docs.find(({ key }) => key === 'Q-0006');
    expect(docs).toHaveLength(50);
    expect(question).toMatchObject({
      kind: 'question',
      path: 'questions/kafka-consumer-lag/Q-0006.md',
      frontmatter: { asked_by: 'user-f', status: 'open' },
      body: 'Should we re-key the orders topic, or add partitions first?\n',
    });
  });

  it('loses nothing when .lore is deleted', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-d');
    addFinding(ws, finding);
    reindex(ws);
    const [index, topics] = [contents(root), listTopics(ws)];

    rmSync(join(root, '.lore'), { recursive: true });
    expect(listTopics(ws)).toEqual(topics);
    reindex(ws);
    expect(contents(root)).toEqual(index);
  });

  it('includes broken files rather than failing on them', () => {
    const root = copyFixture('bad-workspace');
    expect(reindex(openAs(root, 'user-a'))).toMatchObject({ topics: 12, questions: 8 });
  });

  it.each([
    ['corrupt', (file: string) => writeFileSync(file, 'this is not a database'.repeat(100))],
    [
      'from another version',
      (file: string) => {
        const db = new Database(file);
        db.exec('CREATE TABLE documents (old TEXT); CREATE TABLE other (x TEXT)');
        db.pragma('user_version = 999');
        db.close();
      },
    ],
  ])('replaces an index that is %s', (_, spoil) => {
    const root = copyFixture('workspace');
    mkdirSync(join(root, '.lore'));
    spoil(join(root, '.lore/index.sqlite'));
    expect(reindex(openAs(root, 'user-a')).topics).toBe(34);
    expect(contents(root)).toHaveLength(50);
  });
});

/** FTS5 compares its index with the content it was built from, and throws when they differ. */
function verifyFullTextIndex(root: string): void {
  const db = new Database(join(root, '.lore/index.sqlite'));
  try {
    db.exec("INSERT INTO documents_fts (documents_fts, rank) VALUES ('integrity-check', 1)");
  } finally {
    db.close();
  }
}

describe('the full-text index', () => {
  it('stays in step with the documents through inserts, updates and deletes', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-d');
    reindex(ws);
    verifyFullTextIndex(root);
    addFinding(ws, finding);
    createTopic(ws, { title: 'Brand new', summary: 'S.' });
    const other = join(root, 'topics/iceberg-table-format.md');
    writeFileSync(other, readFileSync(other, 'utf8').replaceAll('Iceberg', 'Glacier'));
    rmSync(join(root, 'topics/parquet-file-sizing.md'));
    updateIndex(ws);
    verifyFullTextIndex(root);
  });

  it('holds the text of topics, without template hints, and of questions', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-d');
    createTopic(ws, { title: 'Brand new', summary: 'S.', tags: ['a', 'b c'] });
    const docs = contents(root);
    const topic = docs.find(({ key }) => key === 'brand-new');
    expect(topic).toMatchObject({ title: 'Brand new', summary: 'S.', tags: 'a b c' });
    expect(topic?.body).toContain('## Findings');
    expect(topic?.body).not.toContain('<!--');
    expect(docs.find(({ key }) => key === 'Q-0006')).toMatchObject({
      title: '',
      summary: '',
      tags: '',
      body: expect.stringContaining('re-key the orders topic'),
    });
  });

  it('copes with frontmatter of the wrong type', () => {
    const root = copyFixture('workspace');
    const path = join(root, 'topics/odd.md');
    writeFileSync(path, '---\ntitle: [a, b]\nsummary: 12\ntags: {x: 1}\n---\nBody.\n');
    updateIndex(openAs(root, 'user-a'));
    expect(contents(root).find(({ key }) => key === 'odd')).toMatchObject({
      title: 'odd',
      summary: '12',
      tags: '',
    });
  });
});

describe('incremental updates', () => {
  it('matches a full rebuild after writes through Lore', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-d');
    reindex(ws);
    addFinding(ws, finding);
    createTopic(ws, { title: 'Brand new', summary: 'S.' });
    const incremental = contents(root);
    reindex(ws);
    expect(incremental).toEqual(contents(root));
    expect(incremental.find(({ key }) => key === 'brand-new')).toBeDefined();
  });

  it('the first write builds the whole index', () => {
    const root = copyFixture('workspace');
    addFinding(openAs(root, 'user-d'), finding);
    expect(contents(root)).toHaveLength(50);
  });

  it('touches only files whose content changed', () => {
    const root = copyFixture('workspace');
    const ws = openAs(root, 'user-a');
    reindex(ws);
    expect(updateIndex(ws)).toEqual({ updated: [], removed: [] });

    const changed = join(root, 'topics/kafka-consumer-lag.md');
    writeFileSync(changed, readFileSync(changed)); // new mtime, same content
    expect(updateIndex(ws)).toEqual({ updated: [], removed: [] });

    writeFileSync(changed, `${readFileSync(changed, 'utf8')}\nMore.\n`);
    rmSync(join(root, 'questions/kafka-consumer-lag/Q-0006.md'));
    expect(updateIndex(ws)).toEqual({
      updated: ['topics/kafka-consumer-lag.md'],
      removed: ['questions/kafka-consumer-lag/Q-0006.md'],
    });
    const incremental = contents(root);
    expect(incremental).toHaveLength(49);
    reindex(ws);
    expect(incremental).toEqual(contents(root));
    expect(updateIndex(ws)).toEqual({ updated: [], removed: [] });
  });

  it('a failing index never fails the write', () => {
    const root = copyFixture('workspace');
    writeFileSync(join(root, '.lore'), 'a file where the directory should be');
    const ws = openAs(root, 'user-d');
    const { warnings } = addFinding(ws, finding);
    expect(warnings).toEqual([expect.stringContaining('lore reindex')]);
    expect(readFileSync(join(root, 'topics/kafka-consumer-lag.md'), 'utf8')).toContain('New.');
    expect(indexAfterWrite(ws, 'topics/kafka-consumer-lag.md')).toHaveLength(1);
  });

  it('reading never creates the index', () => {
    const root = copyFixture('workspace');
    listTopics(openAs(root, 'user-a'));
    expect(existsSync(join(root, '.lore'))).toBe(false);
  });
});
