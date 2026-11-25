import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { CACHE_DIR } from './workspace.js';

/** Bump when the tables change. An index with another version is thrown away and rebuilt. */
const SCHEMA_VERSION = 2;

/**
 * One row per file, with an FTS5 index over its text columns. The FTS table
 * reads its content from `documents`; the triggers keep the two in step.
 */
const SCHEMA = `
  CREATE TABLE documents (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    hash TEXT NOT NULL,
    mtime REAL NOT NULL,
    size INTEGER NOT NULL,
    frontmatter TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    tags TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE INDEX documents_kind_key ON documents (kind, key);

  CREATE VIRTUAL TABLE documents_fts USING fts5 (
    title, summary, tags, body,
    content = 'documents', content_rowid = 'id',
    tokenize = 'porter unicode61 remove_diacritics 2'
  );
  CREATE TRIGGER documents_insert AFTER INSERT ON documents BEGIN
    INSERT INTO documents_fts (rowid, title, summary, tags, body)
    VALUES (new.id, new.title, new.summary, new.tags, new.body);
  END;
  CREATE TRIGGER documents_delete AFTER DELETE ON documents BEGIN
    INSERT INTO documents_fts (documents_fts, rowid, title, summary, tags, body)
    VALUES ('delete', old.id, old.title, old.summary, old.tags, old.body);
  END;
  CREATE TRIGGER documents_update AFTER UPDATE OF title, summary, tags, body ON documents BEGIN
    INSERT INTO documents_fts (documents_fts, rowid, title, summary, tags, body)
    VALUES ('delete', old.id, old.title, old.summary, old.tags, old.body);
    INSERT INTO documents_fts (rowid, title, summary, tags, body)
    VALUES (new.id, new.title, new.summary, new.tags, new.body);
  END;
`;

/** Text columns of the index, in the order FTS5 declares them. */
export const TEXT_FIELDS = ['title', 'summary', 'tags', 'body'] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export interface IndexedDoc {
  path: string;
  kind: 'topic' | 'question';
  /** Topic slug or question id. */
  key: string;
  hash: string;
  frontmatter: Record<string, unknown>;
  title: string;
  summary: string;
  tags: string;
  body: string;
}

/** What a file looked like when it was indexed; cheap to compare without reading it. */
export interface FileStamp {
  mtime: number;
  size: number;
}

export interface IndexChangeSet {
  upserts: (IndexedDoc & FileStamp)[];
  deletes: string[];
  /** Files whose content is unchanged but whose stamp is not. */
  stamps: ({ path: string } & FileStamp)[];
}

export interface RankedTopic {
  id: number;
  path: string;
  /** Topic slug. */
  key: string;
  /** Frontmatter as JSON; parsing thousands of them is left to whoever needs them. */
  frontmatter: string;
  /** Lower is better, as FTS5 reports it. */
  bm25: number;
}

/** Disposable cache of the workspace in .lore/index.sqlite. Never authoritative. */
export class SearchIndex {
  private constructor(private readonly db: Database.Database) {}

  /** Open the index, starting over if it is missing, corrupt or from another version. */
  static open(root: string): SearchIndex {
    mkdirSync(join(root, CACHE_DIR), { recursive: true });
    const file = indexFile(root);
    try {
      const index = SearchIndex.connect(file);
      const version = index.db.pragma('user_version', { simple: true });
      if (version === SCHEMA_VERSION) return index;
      index.close();
    } catch (error) {
      if (!(error instanceof Database.SqliteError)) throw error;
    }
    return SearchIndex.create(root);
  }

  /** Replace whatever index there is with an empty one. */
  static create(root: string): SearchIndex {
    mkdirSync(join(root, CACHE_DIR), { recursive: true });
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      rmSync(indexFile(root) + suffix, { force: true });
    }
    const index = SearchIndex.connect(indexFile(root));
    index.db.transaction(() => {
      index.db.exec(SCHEMA);
      index.db.pragma(`user_version = ${SCHEMA_VERSION}`);
    })();
    return index;
  }

  private static connect(file: string): SearchIndex {
    return new SearchIndex(new Database(file, { timeout: 5000 }));
  }

  /** Hash and stamp of every indexed file, by path. */
  known(): Map<string, { hash: string } & FileStamp> {
    const rows = this.db.prepare('SELECT path, hash, mtime, size FROM documents').all() as ({
      path: string;
      hash: string;
    } & FileStamp)[];
    return new Map(rows.map(({ path, ...rest }) => [path, rest]));
  }

  /** Apply all changes in one transaction. */
  apply({ upserts, deletes, stamps }: IndexChangeSet): void {
    const upsert = this.db.prepare(
      `INSERT INTO documents
         (path, kind, key, hash, mtime, size, frontmatter, title, summary, tags, body)
       VALUES
         (@path, @kind, @key, @hash, @mtime, @size, @frontmatter, @title, @summary, @tags, @body)
       ON CONFLICT (path) DO UPDATE SET
         kind = excluded.kind, key = excluded.key, hash = excluded.hash,
         mtime = excluded.mtime, size = excluded.size, frontmatter = excluded.frontmatter,
         title = excluded.title, summary = excluded.summary, tags = excluded.tags,
         body = excluded.body`,
    );
    const remove = this.db.prepare('DELETE FROM documents WHERE path = ?');
    const stamp = this.db.prepare(
      'UPDATE documents SET mtime = @mtime, size = @size WHERE path = @path',
    );
    this.db.transaction(() => {
      for (const path of deletes) remove.run(path);
      for (const doc of upserts) {
        upsert.run({ ...doc, frontmatter: JSON.stringify(doc.frontmatter) });
      }
      for (const change of stamps) stamp.run(change);
    })();
  }

  topicCount(): number {
    return this.db
      .prepare("SELECT count(*) FROM documents WHERE kind = 'topic'")
      .pluck()
      .get() as number;
  }

  /** Topics matching an FTS5 expression, best first. Title counts most, then tags, then summary. */
  ranked(match: string): RankedTopic[] {
    return this.db
      .prepare(
        `SELECT d.id, d.path, d.key, d.frontmatter, bm25(documents_fts, 10.0, 4.0, 6.0, 1.0) AS bm25
         FROM documents_fts JOIN documents AS d ON d.id = documents_fts.rowid
         WHERE documents_fts MATCH ? AND d.kind = 'topic'
         ORDER BY bm25, d.path`,
      )
      .all(match) as RankedTopic[];
  }

  /** Ids of topics that contain a term in one text field. */
  topicsWith(term: string, field: TextField): number[] {
    return this.db
      .prepare(
        `SELECT d.id
         FROM documents_fts JOIN documents AS d ON d.id = documents_fts.rowid
         WHERE documents_fts MATCH ? AND d.kind = 'topic'`,
      )
      .pluck()
      .all(`{${field}} : ${quote(term)}`) as number[];
  }

  /**
   * A short passage of a topic around the matched words, from its body or else
   * its summary. The cast matters: better-sqlite3 binds numbers as REAL, and
   * FTS5 silently ignores a rowid that is not an INTEGER.
   */
  snippet(id: number, match: string): string {
    const [open, close] = ['\u0001', '\u0002'];
    const row = this.db
      .prepare(
        `SELECT snippet(documents_fts, 3, @open, @close, '…', 24) AS body,
                snippet(documents_fts, 1, @open, @close, '…', 24) AS summary
         FROM documents_fts WHERE documents_fts MATCH @match AND rowid = CAST(@id AS INTEGER)`,
      )
      .get({ open, close, match, id }) as { body: string; summary: string } | undefined;
    if (!row) return '';
    return (row.body.includes(open) ? row.body : row.summary)
      .replaceAll(open, '')
      .replaceAll(close, '');
  }

  /** Everything in the index, ordered by path. */
  all(): IndexedDoc[] {
    const rows = this.db
      .prepare(
        `SELECT path, kind, key, hash, frontmatter, title, summary, tags, body
         FROM documents ORDER BY path`,
      )
      .all() as (Omit<IndexedDoc, 'frontmatter'> & { frontmatter: string })[];
    return rows.map((row) => ({ ...row, frontmatter: JSON.parse(row.frontmatter) }));
  }

  close(): void {
    this.db.close();
  }
}

/** An FTS5 expression that matches any of the terms. */
export const anyOf = (terms: string[]) => terms.map(quote).join(' OR ');

const quote = (term: string) => `"${term.replaceAll('"', '""')}"`;

const indexFile = (root: string) => join(root, CACHE_DIR, 'index.sqlite');
