import { request } from 'node:http';
import { onTestFinished } from 'vitest';
import { startViewer } from '../../src/web/index.js';
import { cleanEnv, now } from '../helpers.js';

export interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export interface Serving {
  port: number;
  get: (path: string, options?: { method?: string; host?: string }) => Promise<Answer>;
}

/** The viewer on a free port, until the test is over. */
export async function serve(cwd: string, env: NodeJS.ProcessEnv = {}): Promise<Serving> {
  const viewer = await startViewer({ cwd, env: cleanEnv(env), now }, { port: 0 });
  onTestFinished(() => viewer.close());
  return { port: viewer.port, get: (path, options) => ask(viewer.port, path, options) };
}

/** A request as a browser makes it. `fetch` would not let a test choose the host. */
export function ask(
  port: number,
  path: string,
  { method = 'GET', host = `localhost:${port}` }: { method?: string; host?: string } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const asked = request(
      { host: '127.0.0.1', port, path, method, headers: { host }, agent: false },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (text: string) => {
          body += text;
        });
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body }),
        );
      },
    );
    asked.on('error', reject);
    asked.end();
  });
}
