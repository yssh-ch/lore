import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copyFixture, tempDir } from '../helpers.js';
import { type Clone, makeTeam } from '../team.js';
import { allTags, checkPage, parseMarkup, type Tag } from './check-page.js';
import { serve } from './viewer.js';

/** Pages as they were last looked at. Update with `npx vitest run -u`. */
const PAGES: [string, string, number][] = [
  ['topics', '/', 200],
  ['search', '/?q=partition+pruning&tag=bigquery', 200],
  ['nothing-found', '/?q=quantum+teleportation', 200],
  ['topic', '/topics/bigquery-cost-optimization', 200],
  ['topic-findings-as-headings', '/topics/airflow-vs-dagster', 200],
  ['topic-stale', '/topics/snowflake-warehouse-sizing', 200],
  ['topic-draft', '/topics/passkey-authentication', 200],
  ['questions', '/questions', 200],
  ['team', '/team', 200],
  ['not-found', '/topics/nope', 404],
  ['bad-filter', '/?status=done', 400],
];

const fixture = () => serve(copyFixture('workspace'));
const texts = (tags: Tag[], name: string) =>
  tags.filter((tag) => tag.name === name).map(({ text }) => text.replace(/\s+/g, ' ').trim());
/** The text of a page, as it follows on from one part to the next. */
const main = (body: string) => {
  const found = allTags(parseMarkup(body)).find(({ name }) => name === 'main');
  return (found?.text ?? '').replace(/\s+/g, ' ');
};

describe('pages of the fixture workspace', () => {
  it.each(PAGES)('%s', async (name, path, status) => {
    const answer = await (await fixture()).get(path);
    expect(answer.status).toBe(status);
    await expect(answer.body).toMatchFileSnapshot(`../fixtures/golden/web/${name}.html`);
  });

  it('every page is well formed, safe and accessible, and takes less than a second', async () => {
    const { get } = await fixture();
    const seen = new Set<string>();
    const waiting = ['/', '/questions', '/team', '/?q=cost', '/?owner=user-a', '/?status=stale'];
    for (let path = waiting.shift(); path !== undefined; path = waiting.shift()) {
      if (seen.has(path)) continue;
      seen.add(path);
      const started = performance.now();
      const { status, body, headers } = await get(path);
      expect(performance.now() - started, path).toBeLessThan(1000);
      expect(headers['content-type'], path).toMatch(/^text\/html; charset=utf-8$/);
      // A fixture is not a git repository, so it has no history.
      expect(status, path).toBe(path.endsWith('/history') ? 400 : 200);
      try {
        const links = checkPage(body).flatMap(({ attributes }) => attributes.href ?? []);
        const pages = links.filter((href) => href.startsWith('/') && !/\.(?:css|svg)$/.test(href));
        waiting.push(...pages.map((href) => href.replaceAll('&amp;', '&').replace(/#.*/, '')));
      } catch (error) {
        throw new Error(`${path}: ${(error as Error).message}`, { cause: error });
      }
    }
    // Every link leads somewhere: all topics, their histories, and what owners and tags lead to.
    expect([...seen].filter((path) => /^\/topics\/[^/]+$/.test(path))).toHaveLength(34);
    expect(seen.size).toBeGreaterThan(100);
  });
});

describe('the list of topics', () => {
  it('searches and filters like the command line', async () => {
    const { get } = await fixture();
    const titles = async (path: string) => texts(checkPage((await get(path)).body), 'h2');
    expect(await titles('/?owner=user-c')).toContain('Iceberg table format');
    expect(await titles('/?owner=%40User-C')).toEqual(await titles('/?owner=user-c'));
    expect(await titles('/?tag=CI')).toEqual(await titles('/?tag=ci'));
    expect(await titles('/?status=draft')).toHaveLength(2);
    expect((await titles('/?q=kafka'))[0]).toBe('Kafka consumer lag');
    expect(await titles('/?q=&owner=&tag=&status=')).toHaveLength(34);
  });

  it('remembers what was asked for', async () => {
    const { get } = await fixture();
    const tags = checkPage((await get('/?q=a%22b%3Cc+cost&owner=user-a&tag=x%26y')).body);
    const value = tags.find(({ attributes }) => attributes.id === 'q')?.attributes.value;
    expect(value).toBe('a&quot;b&lt;c cost');
    const chosen = tags.filter(({ attributes }) => 'selected' in attributes);
    expect(chosen.map(({ attributes }) => attributes.value)).toEqual(['user-a', 'x&amp;y']);
  });

  it('says what to do when there is nothing', async () => {
    const { get } = await fixture();
    expect(main((await get('/?q=quantum')).body)).toContain(
      'No one has researched this yet. Be the first. Show all topics',
    );
    expect(main((await get('/?tag=nope')).body)).toContain('No topics match. Show all topics');
    expect(main((await get('/?q=quantum&owner=user-c')).body)).toContain('No topics match.');

    const empty = copyFixture('workspace');
    for (const name of ['topics', 'questions']) rmSync(join(empty, name), { recursive: true });
    const bare = await serve(empty);
    expect(main((await bare.get('/')).body)).toContain(
      'No one has researched anything yet. Be the first.',
    );
    expect(main((await bare.get('/questions')).body)).toContain('No open questions.');
    expect(main((await bare.get('/team')).body)).toContain('Nothing right now.');
    for (const path of ['/', '/questions', '/team']) checkPage((await bare.get(path)).body);
  });

  it('is split into pages', async () => {
    const root = copyFixture('workspace');
    const text = readFileSync(join(root, 'topics/iceberg-table-format.md'), 'utf8');
    for (let i = 10; i < 90; i++) {
      writeFileSync(
        join(root, `topics/copy-${i}.md`),
        text.replace(/^slug: .*$/m, `slug: copy-${i}`).replace(/^title: .*$/m, `title: Copy ${i}`),
      );
    }
    const { get } = await serve(root);
    const first = (await get('/')).body;
    expect(main(first)).toContain('114 topics');
    expect(main(first)).toContain('Page 1 of 3 Next');
    expect(texts(checkPage(first), 'h2')).toHaveLength(50);
    expect(texts(checkPage((await get('/?page=3')).body), 'h2')).toHaveLength(14);
    expect(main((await get('/?page=3')).body)).toContain('Previous Page 3 of 3');
    const filtered = (await get('/?owner=user-c&page=1')).body;
    expect(filtered).toContain('href="/?owner=user-c&amp;page=2"');
    expect(main((await get('/?page=99')).body)).toContain('Page 3 of 3');
    for (const page of ['0', '-1', 'x', '1.5', '9e99']) {
      expect((await get(`/?page=${page}`)).status, page).toBe(400);
    }
  });
});

describe('a topic', () => {
  it('shows who owns it, when it was reviewed, and what is asked about it', async () => {
    const { body } = await (await fixture()).get('/topics/bigquery-cost-optimization');
    const text = main(body);
    const facts = ['Status● active', 'Owner@user-a', 'Reviewed2026-11-18', 'Questions2 open'];
    for (const fact of facts) expect(text).toContain(fact);
    expect(text).toContain('Which five tables did you apply the partition filter to?');
    expect(text).toContain('BigQuery slot reservations');
    expect(body).toContain('href="/topics/bigquery-cost-optimization/history"');
  });

  it('warns about what should not be relied on', async () => {
    const root = copyFixture('workspace');
    const { get } = await serve(root);
    const status = async (value: string) => {
      const path = join(root, 'topics/redis-caching-patterns.md');
      writeFileSync(path, readFileSync(path, 'utf8').replace(/^status: .*$/m, `status: ${value}`));
      return main((await get('/topics/redis-caching-patterns')).body);
    };
    expect(await status('active')).toContain(
      'This topic may be out of date. It was last reviewed on 2026-04-30; topics here are reviewed every 60 days. Check with @user-d',
    );
    expect(await status('archived')).toContain('This topic is archived');
    const path = join(root, 'topics/iceberg-table-format.md');
    expect(main((await get('/topics/iceberg-table-format')).body)).not.toContain('rely on it');
    writeFileSync(path, readFileSync(path, 'utf8').replace(/^status: .*$/m, 'status: draft'));
    expect(main((await get('/topics/iceberg-table-format')).body)).toContain(
      'This is a draft. Check with @user-c',
    );
  });

  it('is shown even when its file is broken', async () => {
    const { get } = await serve(copyFixture('bad-workspace'));
    const { body } = await get('/');
    const slugs = [...body.matchAll(/href="\/topics\/([a-z0-9-]+)"/g)].map((match) => match[1]);
    expect(slugs.length).toBeGreaterThan(5);
    expect(main(body)).toContain('needs fixing');
    for (const slug of slugs) {
      const answer = await get(`/topics/${slug}`);
      expect(answer.status, slug).toBe(200);
      checkPage(answer.body);
    }
    for (const path of ['/', '/questions', '/team']) checkPage((await get(path)).body);
  });

  it('cannot put anything into the page around it', async () => {
    const root = copyFixture('workspace');
    const nasty = `"><script>alert('1')</script>&amp;`;
    const yaml = JSON.stringify(nasty);
    writeFileSync(
      join(root, 'topics/nasty.md'),
      `---\nid: ${yaml}\ntitle: ${yaml}\nslug: nasty\nowner: ${yaml}\nco_owners: [${yaml}]\nstatus: ${yaml}\ntags: [${yaml}]\nupdated: ${yaml}\nreviewed: ${yaml}\nsummary: ${yaml}\nrelated: [${yaml}, nasty]\n---\n\n## ${nasty}\n\n${nasty}\n`,
    );
    mkdirSync(join(root, 'questions/nasty'), { recursive: true });
    writeFileSync(
      join(root, 'questions/nasty/Q-0099.md'),
      `---\nid: ${yaml}\ntopic: nasty\nasked_by: ${yaml}\nasked_at: ${yaml}\nstatus: ${yaml}\npriority: ${yaml}\n---\n${nasty}\n`,
    );
    const config = readFileSync(join(root, 'lore.config.yaml'), 'utf8');
    writeFileSync(
      join(root, 'lore.config.yaml'),
      config.replace(/^workspace: .*$/m, `workspace: ${yaml}`).replace('User A', '<b>User A</b>'),
    );
    const { get } = await serve(root);
    for (const path of [
      '/',
      '/?q=script',
      '/topics/nasty',
      '/questions',
      '/team',
      '/topics/nope',
    ]) {
      const { body } = await get(path);
      checkPage(body); // strict about markup, and allows no script
      expect(body).not.toContain('<script');
      expect(body).toContain('&lt;script&gt;');
    }
  });
});

describe('history', () => {
  it('lists the commits that changed a topic', async () => {
    const [clone] = (await makeTeam('user-a')) as [Clone];
    await clone.lore('finding', 'alpha', 'x', '--confidence', 'low', '--source', 'y');
    await clone.sync();
    const { get } = await serve(clone.root);
    const { status, body } = await get('/topics/alpha/history');
    expect(status).toBe(200);
    checkPage(body);
    expect(main(body)).toContain('User Alore: update alpha (user-a)');
    expect((await get('/topics/nope/history')).status).toBe(404);
    await clone.lore('new', 'Gamma', '--summary', 'S.');
    expect(main((await get('/topics/gamma/history')).body)).toContain('has not been committed yet');
  });

  it('says so when there is no git', async () => {
    const { status, body } = await (await fixture()).get('/topics/kafka-consumer-lag/history');
    expect(status).toBe(400);
    expect(main(body)).toContain('not a git repository');
  });
});

it('a workspace with nothing in it but its config works', async () => {
  const root = tempDir();
  writeFileSync(join(root, 'lore.config.yaml'), 'workspace: w\nmembers: []\n');
  const { get } = await serve(root);
  for (const path of ['/', '/questions', '/team']) {
    const { status, body } = await get(path);
    expect(status).toBe(200);
    checkPage(body);
  }
});
