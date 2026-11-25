import { LoreError } from '../schemas/errors.js';
import { appendLog, debug } from '../store/log.js';
import { findWorkspaceRoot, type Surroundings, setting } from '../store/workspace.js';
import { localTimestamp } from './dates.js';

/**
 * Note in .lore/lore.log that something was called, how it went and how long it
 * took. Nothing of what people or topics say is written, and nothing leaves the
 * computer.
 */
export function logCall(
  surroundings: Surroundings,
  source: 'cli' | 'mcp' | 'web',
  operation: string,
  call: { started: number; result?: unknown; error?: unknown },
): void {
  const { env, cwd, now } = surroundings;
  const took = `${Math.round(performance.now() - call.started)}ms`;
  const line = [source, operation, outcome(call.result, call.error), took].join(' ');
  debug(env, line);
  const root = findWorkspaceRoot(setting(env.LORE_WORKSPACE) ?? cwd);
  if (root === null) return;
  appendLog(root, `${localTimestamp(now())} ${line}${stack(call.error)}`);
}

function outcome(result: unknown, error: unknown): string {
  if (error instanceof LoreError) return error.code;
  if (error !== undefined) return 'UNEXPECTED';
  const { ok, recommendation, status } = (result ?? {}) as Record<string, unknown>;
  const detail = recommendation ?? (ok !== undefined ? status : undefined);
  const state = ok === false ? 'failed' : 'ok';
  return typeof detail === 'string' ? `${state} ${detail}` : state;
}

/** Where a defect happened, indented below its line. */
function stack(error: unknown): string {
  if (error === undefined || error instanceof LoreError) return '';
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  return text
    .split('\n')
    .map((line) => `\n    ${line.trim()}`)
    .join('');
}
