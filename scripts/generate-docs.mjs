// Writes docs/mcp-tools.md from the tool schemas. Usage: npm run docs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToolDocs } from '../dist/mcp/docs.js';

const file = fileURLToPath(new URL('../docs/mcp-tools.md', import.meta.url));
writeFileSync(file, renderToolDocs());
