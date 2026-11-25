import { MCP_INSTRUCTIONS } from '../core/index.js';
import { ERROR_CODES, type ErrorCode } from '../schemas/index.js';
import { annotationsOf, jsonSchema, TOOLS } from './tools.js';

const ERRORS: Record<ErrorCode, string> = {
  NOT_FOUND: 'There is no such topic, question or workspace.',
  NOT_OWNER: 'Only the owner and co-owners may do this.',
  INVALID_INPUT:
    'An argument, the configuration or a file is not acceptable. The message says what.',
  SYNC_CONFLICT: 'You and a teammate changed the same place. Nothing is lost.',
  STALE_INDEX: 'The search index could not be brought up to date.',
};

interface Schema {
  [key: string]: unknown;
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  anyOf?: Schema[];
  additionalProperties?: Schema | boolean;
}

/** docs/mcp-tools.md, generated so that it cannot drift from the tools. */
export function renderToolDocs(): string {
  const lines = [
    '# MCP tools',
    '',
    'Generated from the tool schemas by `npm run docs`. Do not edit.',
    '',
    'The server is called `lore` and speaks MCP over stdio (`lore-mcp`). Every result is JSON with a',
    'short `message`, both as structured content and as text. Errors come back as',
    '`{"error": {"code": ..., "message": ...}}` with one of these codes:',
    '',
    '| Code | Meaning |',
    '|---|---|',
    ...ERROR_CODES.map((code) => `| \`${code}\` | ${ERRORS[code]} |`),
    '',
    "The caller is `LORE_USER`, or else the member that matches git's user name or email. Ownership is",
    'cooperative: it keeps honest people from overwriting each other, and git history is the record.',
    '',
    '| Tool | Reads or writes |',
    '|---|---|',
    ...TOOLS.map((tool) => `| [\`${tool.name}\`](#${tool.name}) | ${effect(tool.effect)} |`),
    '',
    '## Told to the AI when it connects',
    '',
    ...MCP_INSTRUCTIONS.split('\n').map((line) => (line ? `> ${line}` : '>')),
    '',
  ];
  for (const tool of TOOLS) {
    lines.push(`## ${tool.name}`, '', tool.description, '');
    lines.push(
      '**Arguments**',
      '',
      ...argumentTable(jsonSchema(tool.input, 'input') as Schema),
      '',
    );
    lines.push('**Result**', '', ...resultList(jsonSchema(tool.output, 'output') as Schema), '');
    const hints = Object.entries(annotationsOf(tool)).filter(([key]) => key !== 'title');
    lines.push(`Hints: ${hints.map(([key, value]) => `\`${key}: ${value}\``).join(', ')}`, '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function effect(kind: string): string {
  return (
    {
      reads: 'reads',
      adds: 'adds to the workspace',
      changes: 'changes a date, a status or the index',
      replaces: 'replaces text',
      shares: 'commits and talks to the git remote',
    }[kind] ?? kind
  );
}

function argumentTable(schema: Schema): string[] {
  const rows = argumentRows(schema);
  return rows.length ? ['| Name | Type | | Meaning |', '|---|---|---|---|', ...rows] : ['None.'];
}

function argumentRows(schema: Schema, prefix = ''): string[] {
  return Object.entries(schema.properties ?? {}).flatMap(([key, property]) => {
    const name = `${prefix}${key}`;
    const need = schema.required?.includes(key) ? 'required' : optional(property);
    const row = `| \`${name}\` | ${typeName(property)} | ${need} | ${cell(property.description)} |`;
    return [row, ...argumentRows(property, `${name}.`)];
  });
}

function optional({ default: value }: Schema): string {
  const trivial = value === undefined || value === '' || JSON.stringify(value) === '[]';
  return trivial || JSON.stringify(value) === '{}' ? '' : `default \`${JSON.stringify(value)}\``;
}

function resultList(schema: Schema, indent = ''): string[] {
  return Object.entries(schema.properties ?? {}).flatMap(([name, property]) => {
    const about = property.description ? `: ${property.description}` : '';
    const line = `${indent}- \`${name}\` (${typeName(property)})${about}`;
    const inner = property.items?.properties
      ? property.items
      : (property.anyOf?.find(({ properties }) => properties) ?? property);
    return [line, ...(inner.properties ? resultList(inner, `${indent}  `) : [])];
  });
}

function typeName(schema: Schema): string {
  if (schema.enum) return schema.enum.map((value) => `\`${value}\``).join(' or ');
  if (schema.anyOf) return schema.anyOf.map(typeName).join(' or ');
  if (schema.type === 'array') {
    const item = schema.items ? typeName(schema.items) : 'anything';
    return `list of ${item === 'string' ? 'strings' : `${item}s`}`;
  }
  return Array.isArray(schema.type) ? schema.type.join(' or ') : (schema.type ?? 'anything');
}

const cell = (text = '') => text.replace(/\|/g, '\\|');
