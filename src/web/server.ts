import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  browseTopics,
  getStatus,
  logCall,
  openWorkspace,
  parseInput,
  questionsByOwner,
  readTopic,
  type Surroundings,
  topicHistory,
  viewTopic,
  type Workspace,
} from '../core/index.js';
import { type BrowseInput, LoreError, viewerInputSchema } from '../schemas/index.js';
import {
  type Filters,
  historyPage,
  layout,
  type Page,
  problemPage,
  questionsPage,
  teamPage,
  topicPage,
  topicsPage,
} from './pages.js';
import { FAVICON, STYLE } from './style.js';

/**
 * The viewer: a small server that shows the workspace's files as pages. It only
 * reads, only answers on this computer, and reads the files again for every
 * page, so a reload always shows what they hold now.
 */
export interface Viewer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export async function startViewer(
  surroundings: Surroundings,
  input: { port?: number } = {},
): Promise<Viewer> {
  const { port } = parseInput(viewerInputSchema, input);
  openWorkspace(surroundings); // Without one there is nothing to serve.
  const server = createServer((request, response) => answer(surroundings, request, response));
  await listen(server, port);
  const actual = (server.address() as AddressInfo).port;
  return {
    url: `http://localhost:${actual}/`,
    port: actual,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function listen(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      const reason =
        error.code === 'EADDRINUSE'
          ? 'is already in use'
          : error.code === 'EACCES'
            ? 'is not allowed'
            : null;
      reject(
        reason === null
          ? error
          : new LoreError('INVALID_INPUT', `Port ${port} ${reason}. Choose another with --port.`),
      );
    });
    // Only this computer: never another address.
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

const HEADERS = {
  // Nothing but our own style and icon: no scripts, no other servers, no framing.
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cache-Control': 'no-store',
};

interface Reply {
  status: number;
  type: string;
  body: string;
}

function answer(
  surroundings: Surroundings,
  request: IncomingMessage,
  response: ServerResponse,
): void {
  const { status, type, body } = safely(() => reply(surroundings, request));
  response.writeHead(status, {
    ...HEADERS,
    ...(status === 405 ? { Allow: 'GET, HEAD' } : {}),
    'Content-Type': `${type}; charset=utf-8`,
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body); // Node leaves it out of an answer to HEAD.
}

/** Whatever goes wrong with one request, the viewer goes on. */
function safely(run: () => Reply): Reply {
  try {
    return run();
  } catch {
    return plain(500, 'Something went wrong.');
  }
}

function reply(surroundings: Surroundings, request: IncomingMessage): Reply {
  // A website could point a name of its own at this computer and read the pages
  // through it, so only the names we give out are answered.
  const port = request.socket.localPort;
  if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(request.headers.host ?? '')) {
    return plain(403, 'This address is not served here.');
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return plain(405, 'The viewer only reads.');
  }
  const address = `http://localhost${request.url ?? '/'}`;
  if (!URL.canParse(address)) return plain(400, 'This address cannot be read.');
  const url = new URL(address);
  if (url.pathname === '/style.css') return { status: 200, type: 'text/css', body: STYLE };
  if (url.pathname === '/favicon.svg') return { status: 200, type: 'image/svg+xml', body: FAVICON };
  return show(surroundings, url);
}

const plain = (status: number, body: string): Reply => ({ status, type: 'text/plain', body });

function show(surroundings: Surroundings, url: URL): Reply {
  const started = performance.now();
  const { name, run } = route(url);
  let workspace = 'Lore';
  const page = (status: number, content: Page): Reply => ({
    status,
    type: 'text/html',
    body: layout(workspace, content),
  });
  try {
    const ws = openWorkspace(surroundings);
    workspace = ws.config.workspace;
    const reply = page(200, run(ws));
    logCall(surroundings, 'web', name, { started });
    return reply;
  } catch (error) {
    logCall(surroundings, 'web', name, { started, error });
    if (!(error instanceof LoreError)) {
      const text = 'This is a defect in Lore. Details are in .lore/lore.log.';
      return page(500, problemPage('Something went wrong', text));
    }
    if (error.code === 'NOT_FOUND') return page(404, problemPage('Not found', error.message));
    return error.code === 'INVALID_INPUT'
      ? page(400, problemPage('That did not work', error.message))
      : page(500, problemPage('Something went wrong', error.message));
  }
}

interface Route {
  /** What the log calls it. It holds no names and no search words. */
  name: string;
  run: (ws: Workspace) => Page;
}

function route(url: URL): Route {
  if (url.pathname === '/') return { name: 'topics', run: (ws) => topics(ws, url.searchParams) };
  if (url.pathname === '/questions') {
    return { name: 'questions', run: (ws) => questionsPage(questionsByOwner(ws)) };
  }
  if (url.pathname === '/team') {
    return { name: 'team', run: (ws) => teamPage(ws, getStatus(ws)) };
  }
  const [, slug, history] = /^\/topics\/([a-z0-9-]+)(\/history)?$/.exec(url.pathname) ?? [];
  if (slug !== undefined) {
    return history === undefined
      ? { name: 'topic', run: (ws) => topicPage(ws, viewTopic(ws, { slug })) }
      : { name: 'history', run: (ws) => changes(ws, slug) };
  }
  return {
    name: 'unknown',
    run: () => {
      throw new LoreError('NOT_FOUND', 'There is no such page.');
    },
  };
}

function topics(ws: Workspace, params: URLSearchParams): Page {
  const value = (name: string) => params.get(name)?.trim() || undefined;
  const filters: Filters = {
    q: value('q'),
    owner: value('owner'),
    tag: value('tag'),
    status: value('status'),
  };
  const { q, ...narrowed } = filters;
  const page = value('page');
  // Core checks the values.
  const input = { query: q, ...narrowed, page: page === undefined ? undefined : Number(page) };
  return topicsPage(browseTopics(ws, input as BrowseInput), filters);
}

function changes(ws: Workspace, slug: string): Page {
  const { title } = readTopic(ws, { slug, include_questions: false }).frontmatter;
  return historyPage(title, topicHistory(ws, { slug, limit: 100 }));
}
