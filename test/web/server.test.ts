import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { LoreError } from '../../src/schemas/index.js';
import { startViewer } from '../../src/web/index.js';
import { cleanEnv, copyFixture, now, tempDir } from '../helpers.js';
import { ask, serve } from './viewer.js';

const PATHS = [
  '/',
  '/?q=cost',
  '/questions',
  '/team',
  '/topics/kafka-consumer-lag',
  '/topics/nope',
];

describe('what is served', () => {
  it('its own style and icon', async () => {
    const { get } = await serve(copyFixture('workspace'));
    const style = await get('/style.css');
    expect(style).toMatchObject({
      status: 200,
      headers: { 'content-type': 'text/css; charset=utf-8' },
    });
    const icon = await get('/favicon.svg');
    expect(icon).toMatchObject({
      status: 200,
      headers: { 'content-type': 'image/svg+xml; charset=utf-8' },
    });
    expect(icon.body).toMatch(/^<svg /);
  });

  it.each([
    '/nope',
    '/topics',
    '/topics/',
    '/topics/Kafka',
    '/topics/kafka-consumer-lag/nope',
    '/topics/..%2f..%2flore.config.yaml',
    '/../lore.config.yaml',
    '/lore.config.yaml',
    '/topics/kafka-consumer-lag.md',
    '/.lore/index.sqlite',
    '/%',
    '/%00',
    '//example.com/',
    '/questions/Q-0001',
  ])('%s is not there', async (path) => {
    const { get } = await serve(copyFixture('workspace'));
    const { status, body } = await get(path);
    expect(status).toBe(404);
    expect(body).not.toContain('members:');
  });

  it('what the files hold now', async () => {
    const root = copyFixture('workspace');
    const { get } = await serve(root);
    expect((await get('/topics/iceberg-table-format')).body).not.toContain('A new line.');
    const path = join(root, 'topics/iceberg-table-format.md');
    writeFileSync(path, `${readFileSync(path, 'utf8')}\nA new line.\n`);
    expect((await get('/topics/iceberg-table-format')).body).toContain('A new line.');
    expect((await get('/?q=new+line')).body).toContain('Iceberg table format');
    rmSync(path);
    expect((await get('/topics/iceberg-table-format')).status).toBe(404);
  });

  it('HEAD answers like GET, without the page', async () => {
    const { get } = await serve(copyFixture('workspace'));
    const [page, head] = [await get('/team'), await get('/team', { method: 'HEAD' })];
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
    expect(head.headers['content-length']).toBe(page.headers['content-length']);
  });
});

describe('it only reads', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('%s is refused', async (method) => {
    const { get } = await serve(copyFixture('workspace'));
    const { status, headers } = await get('/', { method });
    expect(status).toBe(405);
    expect(headers.allow).toBe('GET, HEAD');
  });

  it('browsing changes nothing but the disposable index and the log', async () => {
    const root = copyFixture('workspace');
    const files = () =>
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .filter((path) => !path.startsWith(join(root, '.lore')))
        .map((path) => `${path} ${createHash('sha256').update(readFileSync(path)).digest('hex')}`)
        .sort();
    const before = files();
    const { get } = await serve(root);
    for (const path of PATHS) await get(path);
    expect(files()).toEqual(before);
  });
});

describe('only this computer', () => {
  it('listens on the loopback address alone', async () => {
    const { port } = await serve(copyFixture('workspace'));
    const others = Object.values(networkInterfaces())
      .flatMap((list) => list ?? [])
      .filter(({ internal, family }) => !internal && family === 'IPv4');
    for (const { address } of others) {
      await expect(
        fetch(`http://${address}:${port}/`, { signal: AbortSignal.timeout(2000) }),
        address,
      ).rejects.toThrow();
    }
  });

  it.each(['localhost', '127.0.0.1'])('answers as %s', async (name) => {
    const { port, get } = await serve(copyFixture('workspace'));
    expect((await get('/', { host: `${name}:${port}` })).status).toBe(200);
  });

  // A website whose name points here could otherwise read everything (DNS rebinding).
  it.each([
    'evil.example',
    'localhost',
    'localhost:1',
    'localhost.evil.example:PORT',
    'evil.example:PORT',
    '127.0.0.1.evil.example:PORT',
    '0.0.0.0:PORT',
    '[::1]:PORT',
  ])('refuses the name %j', async (host) => {
    const { port, get } = await serve(copyFixture('workspace'));
    for (const path of ['/', '/style.css', '/topics/kafka-consumer-lag']) {
      const answer = await get(path, { host: host.replace('PORT', String(port)) });
      expect(answer.status).toBe(403);
      expect(answer.body).not.toContain('Kafka');
    }
  });

  it('refuses to answer without a name', async () => {
    const { port } = await serve(copyFixture('workspace'));
    const socket = connect(port, '127.0.0.1').setEncoding('utf8');
    socket.write('GET / HTTP/1.0\r\n\r\n');
    let answer = '';
    for await (const text of socket) answer += text;
    expect(answer).toMatch(/^HTTP\/1\.1 403 /);
    expect(answer).not.toContain('Topics');
  });

  it('tells the browser to run nothing, load nothing from elsewhere, and allow no frames', async () => {
    const { get } = await serve(copyFixture('workspace'));
    for (const path of [...PATHS, '/style.css']) {
      const { headers } = await get(path);
      expect(headers['content-security-policy'], path).toBe(
        "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      );
      expect(headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-origin',
        'cache-control': 'no-store',
      });
      expect(headers).not.toHaveProperty('access-control-allow-origin');
      expect(headers).not.toHaveProperty('set-cookie');
    }
  });
});

describe('trouble', () => {
  it('without a workspace there is nothing to start', async () => {
    const start = startViewer({ cwd: tempDir(), env: cleanEnv(), now }, { port: 0 });
    await expect(start).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it.each([-1, 70000, 1.5, Number.NaN])('port %d is refused', async (port) => {
    const start = startViewer({ cwd: copyFixture('workspace'), env: cleanEnv(), now }, { port });
    await expect(start).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('a port in use is named, with what to do', async () => {
    const other = createServer().listen(0, '127.0.0.1');
    onTestFinished(() => void other.close());
    await new Promise((resolve) => other.once('listening', resolve));
    const { port } = other.address() as AddressInfo;
    const start = startViewer({ cwd: copyFixture('workspace'), env: cleanEnv(), now }, { port });
    await expect(start).rejects.toThrow(
      `Port ${port} is already in use. Choose another with --port.`,
    );
    await expect(start).rejects.toBeInstanceOf(LoreError);
  });

  it('a config that breaks meanwhile is explained, and the viewer keeps going', async () => {
    const root = copyFixture('workspace');
    const { get } = await serve(root);
    const path = join(root, 'lore.config.yaml');
    const config = readFileSync(path, 'utf8');
    writeFileSync(path, 'workspace: [\n');
    const broken = await get('/');
    expect(broken.status).toBe(400);
    expect(broken.body).toContain('lore.config.yaml is not valid YAML');
    writeFileSync(path, config);
    expect((await get('/')).status).toBe(200);
  });

  it('a defect shows no details, leaves them in the log, and stops nothing', async () => {
    const root = copyFixture('workspace');
    let failures = 0;
    const clock = () => {
      if (failures-- > 0) throw new TypeError('secret detail');
      return now();
    };
    const viewer = await startViewer({ cwd: root, env: cleanEnv(), now: clock }, { port: 0 });
    onTestFinished(() => viewer.close());

    failures = 1;
    const page = await ask(viewer.port, '/team');
    expect(page.status).toBe(500);
    expect(page.body).toContain('This is a defect in Lore. Details are in .lore/lore.log.');
    expect(page.body).not.toContain('secret detail');
    const log = readFileSync(join(root, '.lore/lore.log'), 'utf8');
    expect(log).toMatch(/web team UNEXPECTED .*\n {4}TypeError: secret detail/);

    failures = 1000; // now not even the log can be written
    expect(await ask(viewer.port, '/team')).toMatchObject({
      status: 500,
      body: 'Something went wrong.',
    });
    failures = 0;
    expect((await ask(viewer.port, '/team')).status).toBe(200);
  });

  it('closing lets go of open connections', async () => {
    const viewer = await startViewer(
      { cwd: copyFixture('workspace'), env: cleanEnv(), now },
      { port: 0 },
    );
    await fetch(viewer.url); // leaves its connection open
    // This one never finishes asking.
    const slow = connect(viewer.port, '127.0.0.1');
    await new Promise((resolve) => slow.once('connect', resolve));
    const closed = new Promise((resolve) => slow.once('close', resolve));
    slow.on('error', () => {}).resume();
    await new Promise((resolve) => slow.write('GET / HTTP/1.1\r\nHost: loc', resolve));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const asked = performance.now();
    await viewer.close();
    await closed;
    expect(performance.now() - asked).toBeLessThan(2000);
    await expect(fetch(viewer.url)).rejects.toThrow();
  });
});

it('the log names pages, not what was looked at', async () => {
  const root = copyFixture('workspace');
  const { get } = await serve(root);
  for (const path of [
    '/?q=payroll',
    '/topics/kafka-consumer-lag',
    '/questions',
    '/team',
    '/nope',
  ]) {
    await get(path);
  }
  await get('/style.css');
  const log = readFileSync(join(root, '.lore/lore.log'), 'utf8');
  const calls = log
    .trim()
    .split('\n')
    .map((line) => line.split(' ').slice(1, 4).join(' '));
  expect(calls).toEqual([
    'web topics ok',
    'web topic ok',
    'web questions ok',
    'web team ok',
    'web unknown NOT_FOUND',
  ]);
  expect(log).not.toMatch(/payroll|kafka|nope/);
});
