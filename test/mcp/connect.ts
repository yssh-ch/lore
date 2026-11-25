import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { onTestFinished } from 'vitest';
import { createServer } from '../../src/mcp/server.js';
import { cleanEnv, now as fixedNow } from '../helpers.js';

export interface ToolError {
  code: string;
  message: string;
}

/** A session of one person's AI with the server, through the official client. */
export class Session {
  constructor(readonly client: Client) {}

  /** Call a tool and expect a result. The client checks it against the output schema. */
  // biome-ignore lint/suspicious/noExplicitAny: shape differs per tool
  async call(name: string, args: Record<string, unknown> = {}): Promise<any> {
    const result = await this.client.callTool({ name, arguments: args });
    const [content] = result.content as { type: string; text: string }[];
    if (result.isError) throw new Error(`${name}: ${content?.text}`);
    return result.structuredContent;
  }

  /** Call a tool and expect an error result. */
  async fail(name: string, args: Record<string, unknown> = {}): Promise<ToolError> {
    const result = await this.client.callTool({ name, arguments: args });
    const [content] = result.content as { type: string; text: string }[];
    if (!result.isError) throw new Error(`${name} should have failed: ${content?.text}`);
    return JSON.parse(content?.text ?? '').error;
  }
}

export async function connect(
  cwd: string,
  user?: string,
  options: { env?: NodeJS.ProcessEnv; now?: () => Date } = {},
): Promise<Session> {
  const env = cleanEnv({ ...(user ? { LORE_USER: user } : {}), ...options.env });
  const server = createServer({ cwd, env, now: options.now ?? fixedNow }, '0.0.0-test');
  const client = new Client({ name: 'test', version: '0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  onTestFinished(() => client.close());
  return new Session(client);
}
