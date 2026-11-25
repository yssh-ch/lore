#!/usr/bin/env node
import { createRequire } from 'node:module';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.js';

const { version } = createRequire(import.meta.url)('../../package.json') as { version: string };

// Standard output carries the protocol. Anything else goes to standard error,
// and git must fail rather than wait for someone to type a password.
const surroundings = {
  cwd: process.cwd(),
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  now: () => new Date(),
};

serveStdio(() => createServer(surroundings, version), {
  onerror: (error) => console.error(`lore-mcp: ${error.message}`),
});
