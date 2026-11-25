import {
  type CallToolResult,
  ProtocolError,
  ProtocolErrorCode,
  Server,
} from '@modelcontextprotocol/server';
import {
  logCall,
  MCP_INSTRUCTIONS,
  openWorkspace,
  parseInput,
  type Surroundings,
} from '../core/index.js';
import { LoreError } from '../schemas/index.js';
import { annotationsOf, jsonSchema, type LoreTool, TOOLS } from './tools.js';

/**
 * The MCP server: a thin wrapper that lists the tools and passes calls to core.
 * Arguments are validated here rather than by the SDK, so that mistakes come
 * back with our own error codes.
 */
export function createServer(surroundings: Surroundings, version: string): Server {
  const server = new Server(
    { name: 'lore', title: 'Lore', version },
    { capabilities: { tools: {} }, instructions: MCP_INSTRUCTIONS },
  );
  const tools = new Map(TOOLS.map((tool) => [tool.name, tool]));

  server.setRequestHandler('tools/list', () => ({
    tools: TOOLS.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: jsonSchema(tool.input, 'input'),
      outputSchema: jsonSchema(tool.output, 'output'),
      annotations: annotationsOf(tool),
    })),
  }));

  server.setRequestHandler('tools/call', ({ params }) => {
    const tool = tools.get(params.name);
    if (!tool) {
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    }
    return call(tool, surroundings, params.arguments ?? {});
  });
  return server;
}

function call(tool: LoreTool, surroundings: Surroundings, args: unknown): CallToolResult {
  const started = performance.now();
  const log = (end: { result?: unknown; error?: unknown }) =>
    logCall(surroundings, 'mcp', tool.name, { started, ...end });
  try {
    parseInput(tool.input, args);
    const result = tool.run(openWorkspace(surroundings), args as never);
    log({ result });
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      structuredContent: result as Record<string, unknown>,
    };
  } catch (error) {
    log({ error });
    if (!(error instanceof LoreError)) throw error;
    const { code, message } = error;
    const text = JSON.stringify({ error: { code, message } }, null, 2);
    return { isError: true, content: [{ type: 'text', text }] };
  }
}
