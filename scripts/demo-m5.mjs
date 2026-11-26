// M5 demo: Flows A, B and C of the spec through the real MCP server over stdio.
// Two people, each with their own clone, server and client, in a throwaway folder.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const path = (name) => fileURLToPath(new URL(`../dist/${name}/main.js`, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'lore-demo-'));
const base = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};
const run = (cwd, command, ...args) =>
  execFileSync(command, args, { cwd, env: { ...base, LORE_USER: 'user-a' }, stdio: 'ignore' });

async function connect(user) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path('mcp')],
    cwd: join(work, user),
    env: { ...base, LORE_USER: user },
  });
  const client = new Client({ name: 'demo', version: '1' });
  await client.connect(transport);
  return {
    close: () => client.close(),
    async call(name, args = {}) {
      const result = await client.callTool({ name, arguments: args });
      const data = JSON.parse(result.content[0].text);
      console.log(`${user} -> ${name}(${JSON.stringify(args)})`);
      console.log(`     ${result.isError ? `${data.error.code}: ${data.error.message}` : data.message}`);
      return data;
    },
  };
}

try {
  run(work, 'git', 'init', '--quiet', '--bare', '--initial-branch=main', 'remote.git');
  run(work, 'git', 'clone', '--quiet', 'remote.git', 'user-a');
  run(join(work, 'user-a'), 'git', 'symbolic-ref', 'HEAD', 'refs/heads/main');
  run(join(work, 'user-a'), process.execPath, path('cli'), 'init');
  const config = join(work, 'user-a/lore.config.yaml');
  const text = readFileSync(config, 'utf8');
  writeFileSync(config, text.replace('members:', 'members:\n  - handle: user-b\n    name: User B'));
  run(join(work, 'user-a'), process.execPath, path('cli'), 'sync');
  run(work, 'git', 'clone', '--quiet', 'remote.git', 'user-b');
  const [userA, userB] = [await connect('user-a'), await connect('user-b')];

  console.log('== Flow A: user-a researches something new');
  await userA.call('get_my_attention');
  const check = await userA.call('check_before_research', { query: 'vector databases' });
  console.log(`     recommendation: ${check.recommendation}`);
  const { slug } = await userA.call('create_topic', {
    title: 'Vector databases',
    summary: 'Which vector database to use, and when Postgres is enough.',
  });
  await userA.call('add_finding', {
    slug,
    text: 'pgvector was fast enough up to two million rows.',
    confidence: 'high',
    sources: ['Load test — https://example.com/load'],
  });
  await userA.call('update_topic', { slug, section: 'TL;DR', content: '- Start with pgvector.' });
  await userA.call('commit_and_sync');

  console.log('\n== Flow B: user-b finds it instead of researching again');
  await userB.call('commit_and_sync');
  const found = await userB.call('check_before_research', { query: 'which vector database' });
  console.log(`     recommendation: ${found.recommendation}`);
  await userB.call('read_topic', { slug });
  await userB.call('add_finding', { slug, text: 'Mine.', confidence: 'low', sources: [] });
  await userB.call('ask_question', { slug, text: 'Does it hold up at five million rows?' });
  await userB.call('commit_and_sync', { message: 'ask about scale' });

  console.log('\n== Flow C: the question reaches user-a, and the answer comes back');
  await userA.call('commit_and_sync');
  await userA.call('get_my_attention');
  await userA.call('acknowledge_question', { id: 'Q-0001' });
  await userA.call('add_finding', {
    slug,
    text: 'Stayed under 80 ms up to six million rows with an HNSW index.',
    confidence: 'medium',
    sources: ['Load test — https://example.com/load'],
  });
  await userA.call('resolve_question', { id: 'Q-0001', status: 'answered', answered_in: 'Findings' });
  await userA.call('commit_and_sync');
  await userB.call('commit_and_sync');
  const { questions } = await userB.call('get_pending_questions', { slug, status: 'answered' });
  console.log(`     ${questions[0].id}: answered in "${questions[0].answered_in}"`);
  await userA.close();
  await userB.close();
} finally {
  rmSync(work, { recursive: true, force: true });
}
