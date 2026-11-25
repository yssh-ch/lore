import { z } from 'zod';
import { handleSchema, slugSchema } from './common.js';

export const memberSchema = z.looseObject({
  handle: handleSchema,
  name: z.string('must be text').min(1, 'is required'),
  email: z.email('must be an email address').nullish(),
  /** Slack member id, so that notifications can mention them. */
  slack: z
    .string('must be text')
    .regex(/^[UW][A-Z0-9]{4,}$/, 'must be a Slack member id, for example "U012AB3CD"')
    .nullish(),
});
export type Member = z.infer<typeof memberSchema>;

/**
 * The config is shared, and these two become arguments of git commands. A name
 * must not read as an option ("--upload-pack=..."), a URL or a command.
 */
const remoteName = z
  .string('must be text')
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'must be the name of a git remote, for example "origin"');
const branchName = z
  .string('must be text')
  .regex(
    /^(?!.*(?:\.\.|\/\/|@\{|\.lock$|[./]$))[A-Za-z0-9][A-Za-z0-9._/@+-]*$/,
    'must be a branch name, for example "main"',
  );

/** Where links in notifications lead. Titles are put into it, so it must be a plain address. */
const linkTemplate = z
  .string('must be text')
  .regex(
    /^https?:\/\/[^\s<>|]*\{(?:path|slug)\}[^\s<>|]*$/,
    'must be a web address with {path} or {slug} in it',
  );

/** Section that may be omitted or left empty in YAML; its own defaults then apply. */
function section<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => value ?? {}, schema);
}

/** lore.config.yaml (spec Section 9.1). */
export const configSchema = z.looseObject({
  workspace: z.string('must be text').min(1, 'is required'),
  members: z.array(memberSchema, 'must be a list').superRefine((members, ctx) => {
    const seen = new Set<string>();
    for (const [index, member] of members.entries()) {
      if (seen.has(member.handle)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'handle'],
          message: `"${member.handle}" is listed more than once`,
        });
      }
      seen.add(member.handle);
    }
  }),
  stale_after_days: z.int('must be a whole number').positive('must be positive').default(60),
  question_sla_days: z.int('must be a whole number').positive('must be positive').default(7),
  check: section(
    z.looseObject({
      strong_match_threshold: z
        .number('must be a number')
        .min(0, 'must be between 0 and 1')
        .max(1, 'must be between 0 and 1')
        .default(0.65),
      max_results: z.int('must be a whole number').positive('must be positive').default(5),
    }),
  ),
  lint: section(
    z.looseObject({
      require_sources: z.boolean('must be true or false').default(true),
      require_confidence: z.boolean('must be true or false').default(true),
    }),
  ),
  sync: section(
    z.looseObject({
      remote: remoteName.default('origin'),
      branch: branchName.default('main'),
      auto_push: z.boolean('must be true or false').default(true),
    }),
  ),
  notifications: section(
    z.looseObject({
      /** A password in effect. LORE_SLACK_WEBHOOK in the environment is the place for it. */
      slack_webhook: z.string('must be text').nullish(),
      link: linkTemplate.nullish(),
      /** Who wants no notifications: none at all, or none about some topics. */
      mute: section(
        z.record(
          handleSchema,
          z.union([z.literal('all'), z.array(slugSchema)], 'must be "all" or a list of topics'),
        ),
      ),
    }),
  ),
});
export type Config = z.infer<typeof configSchema>;
