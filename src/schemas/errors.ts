/** Error codes shared by the CLI and the MCP server (spec Section 6). */
export const ERROR_CODES = [
  'NOT_FOUND',
  'NOT_OWNER',
  'INVALID_INPUT',
  'SYNC_CONFLICT',
  'STALE_INDEX',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export class LoreError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'LoreError';
    this.code = code;
  }
}
