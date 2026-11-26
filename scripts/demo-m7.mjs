// M7: the read-only viewer, on a throwaway copy of the fixture workspace.
// Usage: npm run demo:m7              walk through the pages and stop
//        npm run demo:m7 -- --stay    leave it running, to look at in a browser
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const stay = process.argv.includes('--stay');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'lore-demo-')));
const env = { ...process.env, LORE_USER: 'user-a', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
delete env.LORE_WORKSPACE;

function get(url, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const { hostname, port, pathname, search } = new URL(url);
    request({ hostname, port, path: pathname + search, method, headers, agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8').on('data', (text) => (body += text));
      response.on('end', () => resolve({ status: response.statusCode, body }));
    })
      .on('error', reject)
      .end();
  });
}

const text = (markup) =>
  markup
    .replace(/<\/(?:dt|td|th)>/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
const all = (body, pattern) => [...body.matchAll(pattern)].map((match) => text(match[1]));

let server;
let failed = 0;
const check = (what, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}`);
};

try {
  cpSync(path('test/fixtures/workspace'), root, { recursive: true });
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=User A', '-c', 'user.email=user-a@example.com', ...args], { cwd: root, env });
  git('init', '--quiet', '--initial-branch=main');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'lore: create 34 topics (user-a)');

  const started = performance.now();
  console.log(`$ lore web${stay ? '' : ' --port 0'}`);
  server = spawn(process.execPath, [path('dist/cli/main.js'), 'web', ...(stay ? [] : ['--port', '0'])], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const stopped = new Promise((resolve) => server.once('exit', resolve));
  const line = await new Promise((resolve) => {
    createInterface({ input: server.stdout }).once('line', resolve);
    server.once('exit', () => resolve(''));
  });
  console.log(line);
  const url = /http:\S+/.exec(line)?.[0];
  if (!url) throw new Error('the viewer did not start');

  const show = async (name, address) => {
    const from = performance.now();
    const { status, body } = await get(url + address);
    const took = performance.now() - from;
    console.log(`\n${name}  (/${address}, ${took.toFixed(0)} ms)`);
    check('shown within a second', status === 200 && took < 1000);
    return body;
  };

  const topics = await show('Topics', '');
  console.log(`  ${all(topics, /<p class="summary">(.*?)<\/p>/g)[0]}: ${all(topics, /<h2>(.*?)<\/h2>/g).slice(0, 4).join(', ')}, …`);
  const total = performance.now() - started;
  check(`first page ${total.toFixed(0)} ms after starting the program`, total < 1000 || process.env.CI);

  const found = await show('Search', '?q=partition+pruning&owner=user-a');
  console.log(`  ${all(found, /<h2>(.*?)<\/h2>/g).slice(0, 3).join(', ')}`);

  const topic = await show('A topic', 'topics/bigquery-cost-optimization');
  console.log(`  ${all(topic, /<dl class="facts">([\s\S]*?)<\/dl>/g)[0]}`);
  console.log(`  findings: ${all(topic, /<span class="confidence [a-z]+">([a-z]+)<\/span>/g).join(', ')}`);
  for (const question of all(topic, /<li class="question"[^>]*>([\s\S]*?)<\/li>/g)) console.log(`  ${question}`);

  const history = await show('History', 'topics/bigquery-cost-optimization/history');
  console.log(`  ${all(history, /<tbody>([\s\S]*?)<\/tbody>/g)[0]}`);

  const questions = await show('Questions', 'questions');
  console.log(`  ${all(questions, /<p class="summary">(.*?)<\/p>/g)[0]} ${all(questions, /<h2 id="for-[^>]*>(.*?)<\/h2>/g).join(', ')}`);

  const team = await show('Team', 'team');
  console.log(`  ${all(team, /<ul class="counts"[^>]*>([\s\S]*?)<\/ul>/g)[0]}`);
  console.log(`  needs attention: ${all(team, /<h3 id="[a-z]+">(.*?)<\/h3>/g).join(', ')}`);

  console.log('\nWhat it does not do');
  const port = new URL(url).port;
  check('answer a website that points here', (await get(url, { host: `evil.example:${port}` })).status === 403);
  check('change anything', (await get(url, {}, 'POST')).status === 405);
  check('serve other files', (await get(`${url}lore.config.yaml`)).status === 404);
  check('run or load anything', !/<(?:script|img|iframe)/.test(topics + topic + team));
  check('change the workspace', git('status', '--porcelain', '--', 'topics', 'questions').length === 0);

  if (stay) {
    console.log(`\nOpen ${url} and press Ctrl-C when you are done.`);
    process.on('SIGINT', () => {});
  } else {
    server.kill('SIGINT');
  }
  check('stop when told to', (await stopped) === 0);
} finally {
  server?.kill('SIGKILL');
  rmSync(root, { recursive: true, force: true });
}
process.exitCode = failed === 0 ? 0 : 1;
