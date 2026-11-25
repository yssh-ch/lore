import { z } from 'zod';

export const SLUG_MAX_LENGTH = 80;

export const slugSchema = z
  .string('must be text')
  .max(SLUG_MAX_LENGTH, `must be at most ${SLUG_MAX_LENGTH} characters`)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be lowercase kebab-case, for example "my-topic"');

export const handleSchema = z
  .string('must be text')
  .regex(
    /^[a-z0-9][a-z0-9_-]{0,38}$/,
    'must be a member handle: lowercase letters, digits, "-" or "_"',
  );

export const topicIdSchema = z
  .string('must be text')
  .regex(/^tp_[0-9A-HJKMNP-TV-Z]{26}$/, 'must be "tp_" followed by a ULID');

export const questionIdSchema = z
  .string('must be text')
  .regex(/^Q-\d{4,}$/, 'must look like "Q-0042"');

/** Calendar date, YYYY-MM-DD. */
export const dateSchema = z.iso.date('must be a date like 2026-11-25');

/** ISO 8601 timestamp that carries an offset (or Z). */
export const timestampSchema = z.iso.datetime({
  offset: true,
  error: 'must be an ISO 8601 timestamp with an offset, like 2026-11-26T10:12:00+05:30',
});

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low', 'unverified'] as const;
export const confidenceSchema = z.enum(
  CONFIDENCE_LEVELS,
  `must be one of: ${CONFIDENCE_LEVELS.join(', ')}`,
);
export type Confidence = z.infer<typeof confidenceSchema>;

/** Optional list: a missing key and an empty YAML value both mean "no items". */
export function listOf<T extends z.ZodType>(item: T) {
  return z
    .array(item, 'must be a list')
    .nullish()
    .transform((value) => value ?? []);
}

export interface FieldProblem {
  /** Dotted path of the field, or "" for the whole document. */
  field: string;
  missing: boolean;
  message: string;
}

/** Flatten a zod error into one plain-language entry per field. */
export function describeZodError(error: z.ZodError, input: unknown): FieldProblem[] {
  return error.issues.map((issue) => {
    const value = issue.path.reduce<unknown>(
      (current, key) =>
        current !== null && typeof current === 'object'
          ? (current as Record<PropertyKey, unknown>)[key]
          : undefined,
      input,
    );
    const missing = value === undefined || value === null || value === '';
    return {
      field: issue.path.map(String).join('.'),
      missing,
      // A rule of our own says more than "is required" can.
      message: missing && issue.code !== 'custom' ? 'is required' : issue.message,
    };
  });
}
