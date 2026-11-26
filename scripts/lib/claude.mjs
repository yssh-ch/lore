// Drives real Claude Code sessions in a throwaway folder, for the demo and the
// evaluation. Uses your Claude login and usage.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const dist = (name) => fileURLToPath(new URL(`../../dist/${name}/main.js`, import.meta.url));
const claude = process.env.CLAUDE_BIN ?? 'claude';

/** Nothing of the surrounding session, and nothing of the person's git identity. */
const { HOME, PATH, USER, LANG } = process.env;

export function stage() {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'lore-claude-')));
  const env = { HOME, PATH, USER, LANG, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
  const transcript = [];
  const checks = [];
  const seen = { version: '', model: '' };

  function run(cwd, user, command, ...args) {
    return execFileSync(command, args, { cwd, env: { ...env, LORE_USER: user }, encoding: 'utf8' });
  }
  const lore = (user, ...args) =>
    JSON.parse(run(join(work, user), user, process.execPath, dist('cli'), ...args, '--json'));
  const write = (path, text) => {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), text);
  };

  /** A shared workspace with user-a and user-b as members, and a clone for each. */
  function team(prepare = () => {}) {
    run(work, 'user-a', 'git', 'init', '--quiet', '--bare', '--initial-branch=main', 'remote.git');
    run(work, 'user-a', 'git', 'clone', '--quiet', 'remote.git', 'user-a');
    run(join(work, 'user-a'), 'user-a', 'git', 'symbolic-ref', 'HEAD', 'refs/heads/main');
    lore('user-a', 'init');
    write(
      'user-a/lore.config.yaml',
      'workspace: acme-research\nmembers:\n  - handle: user-a\n    name: User A\n  - handle: user-b\n    name: User B\n',
    );
    prepare();
    lore('user-a', 'sync');
    run(work, 'user-b', 'git', 'clone', '--quiet', 'remote.git', 'user-b');
  }

  function check(what, ok) {
    checks.push({ what, ok: Boolean(ok) });
    console.log(`${ok ? 'pass' : 'FAIL'}  ${what}`);
  }

  /**
   * One headless session: say each prompt in turn, and collect what Claude does.
   * `options` are added to the command line.
   */
  function session(title, user, prompts, options) {
    console.log(`\n== ${title}`);
    transcript.push(`## ${title}`, '');
    const cwd = join(work, user);
    const child = spawn(
      claude,
      [
        '--print',
        ...['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
        ...['--setting-sources', 'project', '--no-session-persistence'],
        ...['--max-budget-usd', '3'],
        ...options,
      ],
      { cwd, env: { ...env, LORE_USER: user }, stdio: ['pipe', 'pipe', 'inherit'] },
    );
    const turns = [];
    const say = (text) => {
      turns.push({ prompt: text, calls: [], text: '' });
      transcript.push(`**${user}:** ${text}`, '');
      console.log(`${user}: ${text}`);
      const message = { role: 'user', content: [{ type: 'text', text }] };
      child.stdin.write(`${JSON.stringify({ type: 'user', message })}\n`);
    };

    return new Promise((resolve, reject) => {
      const pending = new Map();
      createInterface({ input: child.stdout }).on('line', (line) => {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }
        const turn = turns.at(-1);
        if (event.type === 'system' && event.subtype === 'init') {
          seen.model = event.model ?? seen.model;
          seen.version = event.claude_code_version ?? seen.version;
          turns.servers = event.mcp_servers ?? [];
          turns.skills = event.skills ?? [];
        }
        for (const block of event.message?.content ?? []) {
          if (event.type === 'assistant' && block.type === 'text' && block.text.trim()) {
            turn.text += `${block.text}\n`;
            transcript.push(...block.text.trim().split('\n').map((text) => `> ${text}`.trimEnd()), '');
            console.log(`  claude: ${block.text.trim().split('\n')[0]}`);
          } else if (event.type === 'assistant' && block.type === 'tool_use') {
            const name = block.name.replace('mcp__lore__', '');
            const call = { name, input: block.input, result: null };
            pending.set(block.id, call);
            turn.calls.push(call);
          } else if (event.type === 'user' && block.type === 'tool_result') {
            const call = pending.get(block.tool_use_id);
            if (!call) continue;
            const text = Array.isArray(block.content) ? block.content[0]?.text : block.content;
            call.result = summarize(call.name, text ?? '', block.is_error);
            transcript.push(`- \`${call.name}\` \`${show(call.input)}\``, `  → ${call.result}`, '');
            console.log(`  ${call.name} ${show(call.input)}\n     -> ${call.result}`);
          }
        }
        if (event.type === 'result') {
          if (event.is_error) console.log(`  session error: ${event.result ?? event.subtype}`);
          const next = prompts[turns.length];
          if (next && !event.is_error) say(next);
          else child.stdin.end();
        }
      });
      child.on('error', reject);
      child.on('close', () => resolve(turns));
      say(prompts[0]);
    });
  }

  const show = (value) => JSON.stringify(value).replaceAll(work, '<demo>').slice(0, 400);

  function summarize(name, text, isError) {
    if (name === 'Read' || name === 'Skill') return `(${name.toLowerCase()})`;
    try {
      const data = JSON.parse(text);
      if (data.error) return `${data.error.code}: ${data.error.message}`;
      return [data.message, data.recommendation && `(${data.recommendation})`].filter(Boolean).join(' ');
    } catch {
      return `${isError ? 'error: ' : ''}${text.slice(0, 200)}`.replaceAll(work, '<demo>');
    }
  }

  /** Print the outcome, write the page if asked to, and clean up. */
  function finish(output, title, command, about) {
    const passed = checks.filter(({ ok }) => ok).length;
    console.log(`\n${passed} of ${checks.length} checks passed`);
    if (output) {
      const date = new Date().toLocaleDateString('sv'); // local, as YYYY-MM-DD
      const page = [
        `# ${title}`,
        '',
        `Recorded by \`${command}\` on ${date}, with Claude Code ${seen.version} and ${seen.model}.`,
        ...about,
        '',
        `**${passed} of ${checks.length} checks passed.**`,
        '',
        '| Check | |',
        '|---|---|',
        ...checks.map(({ what, ok }) => `| ${what} | ${ok ? 'pass' : '**fail**'} |`),
        '',
        'Below: what each person said, each tool call with the message it returned, and what Claude',
        'answered.',
        '',
        ...transcript,
      ];
      writeFileSync(output, `${page.join('\n').replaceAll(work, '<demo>').trimEnd()}\n`);
    }
    rmSync(work, { recursive: true, force: true });
    process.exitCode = checks.length > 0 && passed === checks.length ? 0 : 1;
  }

  return { work, env, run, lore, write, team, check, session, finish };
}

export const names = (turns) => turns.flatMap(({ calls }) => calls.map(({ name }) => name));
export const before = (list, a, b) =>
  list.includes(a) && list.includes(b) && list.indexOf(a) < list.indexOf(b);

/** A pattern for a date in the ways people write it. */
export function dated(date) {
  if (!date) return /no date/;
  const [, month, day] = date.split('-').map(Number);
  const name = new Date(2000, month - 1, 1).toLocaleString('en', { month: 'long' }).slice(0, 3);
  return new RegExp(`${date}|${name}[a-z]* ${day}\\b|\\b${day} ${name}`, 'i');
}
