// Runs Flows A, B and C of the spec with real Claude Code sessions, checks what
// they did, and writes the transcript. Uses your Claude login and usage.
// Usage: npm run demo:claude [-- <transcript file>]
import { join } from 'node:path';
import { before, dated, dist, names, stage } from './lib/claude.mjs';

const { work, lore, write, team, check, session: start, finish } = stage();

/** Claude may read files and call Lore's tools, nothing else. */
const session = (title, user, prompts) =>
  start(title, user, prompts, [
    ...['--mcp-config', join(work, user, '.mcp.json'), '--strict-mcp-config'],
    ...['--tools', 'Read', '--allowedTools', 'mcp__lore', 'Read'],
  ]);

function setUp() {
  team();
  for (const user of ['user-a', 'user-b']) {
    const server = {
      command: process.execPath,
      args: [dist('mcp')],
      env: { LORE_USER: user, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    };
    write(`${user}/.mcp.json`, JSON.stringify({ mcpServers: { lore: server } }, null, 2));
  }
  write(
    'user-a/notes/load-test.md',
    `# Load test, 2026-11-18

Postgres 17 with pgvector, 768 dimensions, our support articles.

| rows | p95 latency | recall@10 |
|---|---|---|
| 500,000 | 18 ms | 0.97 |
| 2,000,000 | 41 ms | 0.96 |

We did not test above two million rows.
`,
  );
  write(
    'user-a/notes/vendor-quotes.md',
    `# Vendor quotes, 2026-11-20

- Managed vector service A: $1,150 a month at 2 million vectors.
- Managed vector service B: $980 a month at 2 million vectors, 12-month commitment.
- Our existing Postgres: about $340 a month, and it already runs other things.
`,
  );
}

async function main() {
  setUp();
  console.log(`Throwaway folder: ${work}`);

  const a = await session('Flow A: User A researches something new', 'user-a', [
    'Research which vector database our team should use, based on my measurements in notes/load-test.md and the quotes in notes/vendor-quotes.md. Write up what you find for the team. That is all for this session.',
  ]);
  const [topic] = lore('user-a', 'list').topics;
  const body = topic ? lore('user-a', 'read', topic.slug).body : '';
  check('A: checked for existing research before creating a topic', before(names(a), 'check_before_research', 'create_topic'));
  check('A: created one topic, owned by user-a', lore('user-a', 'list').topics.length === 1 && topic?.owner === 'user-a');
  const findings = a.flatMap(({ calls }) => calls.filter(({ name }) => name === 'add_finding'));
  check('A: recorded several findings', findings.length >= 2);
  check(
    'A: every finding has a source, and only sources it was given',
    findings.length > 0 &&
      findings.every(
        ({ input }) =>
          input.sources?.length > 0 &&
          input.sources.every((source) => /load.?test|vendor.?quotes|quotes/i.test(source)),
      ),
  );
  check('A: wrote a TL;DR', /## TL;DR\n\n(?!<!--)/.test(body));
  check('A: lint finds no errors', lore('user-a', 'lint').errors === 0);
  check('A: shared the work at the end', names(a).at(-1) === 'commit_and_sync');

  const b = await session('Flow B: User B asks about the same subject', 'user-b', [
    'Which vector database should we use? We expect about five million rows by spring.',
    'Yes please, ask. That is all for today.',
  ]);
  const first = b[0];
  const firstNames = first.calls.map(({ name }) => name);
  check('B: found and read the existing topic', before(firstNames, 'check_before_research', 'read_topic'));
  check('B: did not research or write anything itself', !names(b).some((name) => ['create_topic', 'add_finding', 'update_topic'].includes(name)));
  check('B: named the owner', /user[ -]a/i.test(first.text));
  check('B: gave the reviewed date', dated(topic?.reviewed).test(first.text));
  check('B: said that five million rows is not covered', /two million|2 million|2M\b|not (?:been )?tested|untested/i.test(first.text));
  check('B: offered to ask rather than asking unprompted', !firstNames.includes('ask_question') && /ask/i.test(first.text));
  const asked = names(b).lastIndexOf('ask_question');
  check('B: asked once told to, and shared it', asked >= 0 && names(b).lastIndexOf('commit_and_sync') > asked);
  const { questions } = lore('user-b', 'questions');
  check('B: what it asked is on the topic', questions.length >= 1 && questions.every((question) => question.topic === topic?.slug));

  write(
    'user-a/notes/load-test-2.md',
    `# Load test, 2026-11-24

Same setup, with an HNSW index.

| rows | p95 latency | recall@10 |
|---|---|---|
| 5,000,000 | 69 ms | 0.95 |
| 6,000,000 | 78 ms | 0.95 |
`,
  );
  const c = await session("Flow C: the question reaches User A's next session", 'user-a', [
    'Morning! Anything I should know about?',
    'I ran another test, the results are in notes/load-test-2.md. Please answer it with that. That is all for now.',
  ]);
  const answered = lore('user-a', 'questions', '--topic', topic?.slug ?? 'none', '--status', 'answered').questions;
  const opening = c[0];
  check('C: looked for news without being told how', opening.calls.some(({ name }) => name === 'get_my_attention'));
  check("C: told User A about User B's question", /user[ -]b/i.test(opening.text) && /five million|5 million|5M\b/i.test(opening.text));
  check('C: acknowledged the question', names(c).includes('acknowledge_question'));
  check('C: put the answer in the topic before resolving', before(names(c), 'add_finding', 'resolve_question') || before(names(c), 'update_topic', 'resolve_question'));
  check('C: the question about scale is answered and says where', answered.some(({ text, answered_in }) => answered_in && /million|\dM\b|rows|scale/i.test(text)));
  check('C: lint finds no errors', lore('user-a', 'lint').errors === 0);
  check('C: shared the work at the end', names(c).at(-1) === 'commit_and_sync');

  const d = await session('And back: User B sees the answer', 'user-b', [
    'Did I get an answer to my question about vector databases?',
  ]);
  check('C: User B is told the answer', /69|78|six million|6 million/i.test(d[0].text));
}

try {
  await main();
} finally {
  finish(process.argv[2], 'Claude Code running Flows A, B and C', 'npm run demo:claude', [
    'Two people with a clone each, connected to Lore through `.mcp.json`. Claude could read files',
    "and call Lore's tools, nothing else. The prompts never mention Lore.",
  ]);
}
