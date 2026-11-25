import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import { cleanEnv, cli, copyFixture, tempDir } from '../helpers.js';

const main = fileURLToPath(new URL('../../dist/cli/main.js', import.meta.url));

describe('lore web', () => {
  it('serves until it is told to stop', async () => {
    let page = '';
    let url = '';
    const { code, out } = await cli(copyFixture('workspace'), ['web', '--port', '0'], {
      stopped: async (soFar) => {
        url = /http:\/\/localhost:\d+\//.exec(soFar())?.[0] ?? '';
        page = await (await fetch(url)).text();
      },
    });
    expect(code).toBe(0);
    expect(out).toBe(
      `Lore is at ${url}\nIt only reads, and only answers on this computer. Ctrl-C stops it.\n`,
    );
    expect(page).toContain('<h1>Topics</h1>');
    await expect(fetch(url)).rejects.toThrow();
  });

  it('tells a script where it is, with --json', async () => {
    const { out } = await cli(copyFixture('workspace'), ['web', '--port', '0', '--json']);
    const { url } = JSON.parse(out);
    expect(url).toMatch(/^http:\/\/localhost:\d+\/$/);
  });

  it.each(['x', '-1', '99999', '1.5'])('refuses port %s', async (port) => {
    const { code, err } = await cli(copyFixture('workspace'), ['web', `--port=${port}`]);
    expect(code).toBe(1);
    expect(err).toMatch(/Invalid input: port must .*\(INVALID_INPUT\)/);
  });

  it('says when the port is taken', async () => {
    const other = createServer().listen(0, '127.0.0.1');
    onTestFinished(() => void other.close());
    await new Promise((resolve) => other.once('listening', resolve));
    const { port } = other.address() as AddressInfo;
    const { code, err } = await cli(copyFixture('workspace'), ['web', '--port', String(port)]);
    expect(code).toBe(1);
    expect(err).toContain(`Port ${port} is already in use. Choose another with --port.`);
  });

  it('needs a workspace', async () => {
    const { code, err } = await cli(tempDir(), ['web', '--port', '0']);
    expect(code).toBe(1);
    expect(err).toContain('No Lore workspace here');
  });
});

describe('the program itself', () => {
  it.each(['SIGINT', 'SIGTERM'] as const)(
    'shows a page within a second of being started, and %s stops it',
    async (signal) => {
      const started = performance.now();
      const child = spawn(process.execPath, [main, 'web', '--port', '0'], {
        cwd: copyFixture('workspace'),
        env: cleanEnv(),
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      onTestFinished(() => void child.kill('SIGKILL'));
      const [line] = await new Promise<string[]>((resolve, reject) => {
        createInterface({ input: child.stdout }).once('line', (text) => resolve([text]));
        child.once('error', reject);
        child.once('exit', () => reject(new Error('it stopped by itself')));
      });
      const url = /http:\S+/.exec(line ?? '')?.[0] ?? '';
      const page = await (await fetch(url)).text();
      const elapsed = performance.now() - started;
      expect(page).toContain('34 topics');
      expect(elapsed).toBeLessThan(process.env.CI ? 5000 : 1000); // spec, M7

      child.removeAllListeners('exit');
      const stopped = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
      child.kill(signal);
      expect(await stopped).toBe(0);
    },
  );
});
