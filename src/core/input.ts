import type { z } from 'zod';
import { describeZodError } from '../schemas/common.js';
import { LoreError } from '../schemas/errors.js';

/** Validate an operation's input, turning zod issues into one INVALID_INPUT error. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const problems = describeZodError(result.error, input)
    .map(({ field, message }) => (field ? `${field} ${message}` : message))
    .join('; ');
  throw new LoreError('INVALID_INPUT', `Invalid input: ${problems}.`);
}
