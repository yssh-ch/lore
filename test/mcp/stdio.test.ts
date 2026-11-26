import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { expect, it, onTestFinished } from 'vitest';
import { cleanEnv, copyFixture } from '../helpers.js';

// `npm test` builds first (pretest), so this exercises the shipped binary.
const binary = fileURLToPath(new URL('../../dist/mcp/main.js', import.meta.url));

it('serves a client over stdio, and starts in under a second', async () => {
  const root = copyFixture('workspace');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [binary],
    cwd: root,
    env: cleanEnv({ LORE_USER: 'user-d' }) as Record<string, string>,
  });
  const client = new Client({ name: 'test', version: '0' });
  const started = performance.now();
  await client.connect(transport);
  const { tools } = await client.listTools();
  const elapsed = performance.now() - started;
  onTestFinished(() => client.close());

  expect(tools).toHaveLength(18);
  expect(elapsed).toBeLessThan(process.env.CI ? 5000 : 1000); // spec 10.3
  const { version } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  );
  expect(client.getServerVersion()?.version).toBe(version);
  const result = await client.callTool({
    name: 'check_before_research',
    arguments: { query: 'kafka consumer lag' },
  });
  expect(result.structuredContent).toMatchObject({ topic: 'kafka-consumer-lag' });
});

/** Talk to the server without the SDK, the way an older client does. */
it('speaks the older protocol, and writes nothing but protocol to stdout', async () => {
  const server = spawn(process.execPath, [binary], {
    cwd: copyFixture('workspace'),
    env: cleanEnv({ LORE_USER: 'user-d' }),
  });
  onTestFinished(() => void server.kill());
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  const send = (message: object) =>
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const receive = async () => JSON.parse((await lines.next()).value);

  send({
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'old', version: '1' },
    },
  });
  expect(await receive()).toMatchObject({
    id: 1,
    result: { protocolVersion: '2025-06-18', serverInfo: { name: 'lore' } },
  });
  send({ method: 'notifications/initialized' });
  send({ id: 2, method: 'tools/call', params: { name: 'get_my_attention', arguments: {} } });
  const { result } = await receive();
  expect(result.isError).toBeFalsy();
  expect(JSON.parse(result.content[0].text)).toMatchObject({ user: 'user-d' });
  send({
    id: 3,
    method: 'tools/call',
    params: { name: 'read_topic', arguments: { slug: 'nope' } },
  });
  expect((await receive()).result).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('"code": "NOT_FOUND"') }],
  });

  // It goes away when the client does.
  const closed = new Promise((resolve) => server.on('close', resolve));
  server.stdin.end();
  expect(await closed).toBe(0);
});
