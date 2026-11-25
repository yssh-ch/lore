// M8: the scheduled job of examples/github-actions.yml, with its steps run as they are written.
// Usage: npm run demo:m8               against a stand-in for Slack on this computer
//        npm run demo:m8 -- --slack    against the real webhook in LORE_SLACK_WEBHOOK
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const real = process.argv.includes('--slack');
if (real && !process.env.LORE_SLACK_WEBHOOK) {
  console.error('Set LORE_SLACK_WEBHOOK to the address of your webhook first. docs/notifications.md says how.');
  process.exit(1);
}
const work = realpathSync(mkdtempSync(join(tmpdir(), 'lore-demo-')));
const { HOME, PATH, LANG } = process.env;
const base = { HOME, LANG, PATH: [join(work, 'bin'), PATH].join(delimiter), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };

// ---------------------------------------------------------------- Slack

const received = [];
let down = false;
const slack = createServer(async (request, response) => {
  let text = '';
  for await (const part of request.setEncoding('utf8')) text += part;
  if (down) return response.writeHead(503).end('service_unavailable');
  received.push(JSON.parse(text).text);
  response.end('ok');
});
await new Promise((resolve) => slack.listen(0, '127.0.0.1', resolve));
const webhook = real ? process.env.LORE_SLACK_WEBHOOK : `http://127.0.0.1:${slack.address().port}/services/demo`;

// ---------------------------------------------------------------- people

const lore = (user, ...args) =>
  execFileSync(process.execPath, [path('dist/cli/main.js'), ...args], { cwd: join(work, user), env: { ...base, LORE_USER: user }, encoding: 'utf8' });
const say = (user, ...args) => {
  console.log(`${user}$ lore ${args.map((arg) => (/[\s"]/.test(arg) ? `"${arg}"` : arg)).join(' ')}`);
  for (const line of lore(user, ...args).trimEnd().split('\n')) console.log(`  ${line}`);
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: base, stdio: ['ignore', 'pipe', 'ignore'] });

// ---------------------------------------------------------------- the job

const job = parse(readFileSync(path('examples/github-actions.yml'), 'utf8')).jobs.notify;
const [weekdays, mondays] = parse(readFileSync(path('examples/github-actions.yml'), 'utf8')).on.schedule.map(({ cron }) => cron);
const cache = join(work, 'cache/notified.json');

/** What GitHub does: a fresh checkout, the steps in order, on a computer that forgets everything. */
async function runJob(schedule) {
  const checkout = mkdtempSync(join(work, 'runner-'));
  git(work, 'clone', '--quiet', '--depth=1', `file://${join(work, 'remote.git')}`, checkout);
  const before = received.length;
  let failed = false;
  console.log(`\nscheduled job (${schedule})`);
  for (const step of job.steps) {
    const { if: condition = 'true', run, uses = '', with: options = {} } = step;
    const [, sign, cron] = /^github\.event\.schedule (==|!=) '(.*)'$/.exec(condition) ?? [];
    const meant = cron === undefined || (sign === '==') === (cron === schedule);
    if (condition !== 'always()' && (failed || !meant)) continue;
    if (uses.startsWith('actions/cache/restore') && existsSync(cache)) {
      mkdirSync(dirname(join(checkout, options.path)), { recursive: true });
      cpSync(cache, join(checkout, options.path));
    } else if (uses.startsWith('actions/cache/save') && existsSync(join(checkout, options.path))) {
      mkdirSync(dirname(cache), { recursive: true });
      cpSync(join(checkout, options.path), cache);
    } else if (run && step.name !== 'Install Lore') {
      const code = await shell(run, checkout);
      if (code !== 0) failed = true;
    }
  }
  rmSync(checkout, { recursive: true });
  for (const text of received.slice(before)) console.log(text.replace(/^/gm, '    | '));
  return { failed, messages: received.slice(before) };
}

function shell(command, cwd) {
  console.log(`  $ ${command}`);
  return new Promise((resolve) => {
    const env = { ...base, LORE_SLACK_WEBHOOK: webhook };
    const child = spawn('bash', ['-e', '-o', 'pipefail', '-c', command], { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('exit', resolve);
  });
}

let problems = 0;
const check = (what, ok) => {
  if (!ok) problems++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}`);
};

try {
  // `lore` on the PATH, as after the job's own "Install Lore" step.
  mkdirSync(join(work, 'bin'));
  writeFileSync(join(work, 'bin/lore'), `#!/bin/sh\nexec "${process.execPath}" "${path('dist/cli/main.js')}" "$@"\n`);
  chmodSync(join(work, 'bin/lore'), 0o755);

  git(work, 'init', '--quiet', '--bare', '--initial-branch=main', 'remote.git');
  git(work, 'clone', '--quiet', 'remote.git', 'maya');
  git(join(work, 'maya'), 'symbolic-ref', 'HEAD', 'refs/heads/main');
  lore('maya', 'init');
  writeFileSync(
    join(work, 'maya/lore.config.yaml'),
    'workspace: acme-research\nmembers:\n  - handle: maya\n    name: Maya Okafor\n  - handle: priya\n    name: Priya Nair\nnotifications:\n  link: https://example.com/acme/research/blob/main/{path}\n',
  );
  lore('maya', 'new', 'Vector databases', '--summary', 'Which one to use, and when Postgres is enough.');
  lore('maya', 'sync');
  git(work, 'clone', '--quiet', 'remote.git', 'priya');

  const first = await runJob(weekdays);
  check('the first run has nothing to tell', first.messages.length === 0 && !first.failed);

  console.log('');
  say('priya', 'ask', 'vector-databases', 'Does pgvector hold up at five million rows?', '--priority', 'high');
  say('priya', 'sync');
  const asked = await runJob(weekdays);
  if (real) {
    check('the job went well: look at your Slack channel for a message to Maya Okafor', !asked.failed);
  } else {
    check('the question reached its owner', asked.messages.length === 1 && /Maya Okafor[\s\S]*five million rows/.test(asked.messages[0]));
  }
  const again = await runJob(weekdays);
  check('the next run does not repeat it', again.messages.length === 0 && !again.failed);

  console.log('');
  lore('maya', 'sync');
  say('maya', 'finding', 'vector-databases', 'pgvector handled five million rows at 69 ms p95.', '--confidence', 'high', '--source', 'Load test, 2026-11-24');
  say('maya', 'resolve', 'Q-0001', '--in', 'Findings');
  say('maya', 'sync');
  if (!real) {
    down = true;
    const failed = await runJob(weekdays);
    check('when Slack is down, the job fails', failed.failed && failed.messages.length === 0);
    down = false;
  }
  const answered = await runJob(weekdays);
  if (real) check('the job went well: look for a message to Priya Nair', !answered.failed);
  else check('and the answer reaches whoever asked with the next run', answered.messages.length === 1 && /Priya Nair[\s\S]*Answered/.test(answered.messages[0]));

  const monday = await runJob(mondays);
  if (real) check('the job went well: look for the digest', !monday.failed);
  else check('on Mondays there is a digest', monday.messages.length === 1 && /Lore digest/.test(monday.messages[0]));
} finally {
  slack.close();
  rmSync(work, { recursive: true, force: true });
}
process.exitCode = problems === 0 ? 0 : 1;
