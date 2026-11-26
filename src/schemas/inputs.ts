import { z } from 'zod';
import {
  confidenceSchema,
  dateSchema,
  handleSchema,
  questionIdSchema,
  slugSchema,
} from './common.js';
import { questionPrioritySchema, questionStatusSchema } from './question.js';
import { topicStatusSchema } from './topic.js';

/**
 * Inputs of core operations. The CLI and the MCP server validate against these,
 * and the descriptions are what an AI reads when it decides how to call a tool.
 */

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

const textIn = z.string('must be text');
const requiredText = textIn.trim().min(1, 'is required');
const flag = z.boolean('must be true or false');

const topicSlug = slugSchema.describe('Slug of the topic, as lists and searches show it.');

/** A handle as people type it: "@User-A" means "user-a". */
const typedHandle = textIn
  .transform((value) => value.trim().replace(/^@/, '').toLowerCase())
  .pipe(handleSchema);

/** A question id as people type it: "42" and "q-42" mean "Q-0042". */
const typedQuestionId = textIn
  .transform((value) => {
    const digits = /^\s*(?:q-?)?(\d+)\s*$/i.exec(value)?.[1];
    return digits ? `Q-${String(Number(digits)).padStart(4, '0')}` : value.trim();
  })
  .pipe(questionIdSchema)
  .describe('Question id, such as "Q-0042".');

// ---------------------------------------------------------------- topics

export const createTopicInputSchema = z.strictObject({
  title: textIn
    .transform(oneLine)
    .pipe(z.string().min(1, 'is required').max(200, 'must be at most 200 characters'))
    .describe('What the topic is about, in a few words. The slug is made from it.'),
  /** May be empty for a human who fills it in afterwards; lint reports it until then. */
  summary: textIn
    .transform(oneLine)
    .default('')
    .describe('One paragraph that tells a teammate what the topic covers. Searches show it.'),
  tags: z
    .array(z.string().trim().min(1))
    .default([])
    .describe('Short lowercase tags, such as ["gcp", "cost"].'),
  related: z.array(slugSchema).default([]).describe('Slugs of related topics.'),
});
export type CreateTopicInput = z.input<typeof createTopicInputSchema>;

export const readTopicInputSchema = z.strictObject({
  slug: topicSlug,
  include_questions: flag
    .default(true)
    .describe('Whether to include the open questions from teammates.'),
});
export type ReadTopicInput = z.input<typeof readTopicInputSchema>;

export const listTopicsInputSchema = z.strictObject({
  owner: typedHandle.optional().describe('Handle of a member who owns or co-owns the topic.'),
  tag: z.string().min(1).optional().describe('A tag the topic carries.'),
  status: topicStatusSchema
    .optional()
    .describe('Status as shown: a topic past its review date counts as stale.'),
  stale: flag.optional().describe('true: only topics that need re-verifying.'),
});
export type ListTopicsInput = z.input<typeof listTopicsInputSchema>;

export const addFindingInputSchema = z.strictObject({
  slug: topicSlug,
  text: requiredText.describe(
    'One finding, short and specific, in markdown. No date, confidence tag or footnote.',
  ),
  confidence: confidenceSchema.describe(
    'How sure you are: high, medium, low, or unverified when you have not checked it.',
  ),
  sources: z
    .array(textIn.transform(oneLine).pipe(z.string().min(1, 'must not be empty')))
    .default([])
    .describe(
      'What the finding rests on, and only what you really used. Each is a URL, "Title — URL", or a plain reference such as "Vendor call, 2026-11-20". Empty when there is none.',
    ),
});
export type AddFindingInput = z.input<typeof addFindingInputSchema>;

export const updateTopicInputSchema = z.strictObject({
  slug: topicSlug,
  section: textIn
    .transform(oneLine)
    .pipe(z.string().min(1, 'is required'))
    .describe(
      'TL;DR, Findings, Open Questions, Decisions, Sources, or another section the topic has.',
    ),
  content: textIn.describe(
    'The whole new content of the section, in markdown, without its heading.',
  ),
});
export type UpdateTopicInput = z.input<typeof updateTopicInputSchema>;

export const reviewTopicInputSchema = z.strictObject({ slug: topicSlug });
export type ReviewTopicInput = z.input<typeof reviewTopicInputSchema>;

// ---------------------------------------------------------------- search

const queryText = textIn
  .transform(oneLine)
  .pipe(z.string().min(1, 'is required').max(1000, 'must be at most 1000 characters'));

export const searchTopicsInputSchema = z.strictObject({
  query: queryText.describe('Words to look for. Topics with any of them match, best first.'),
  limit: z
    .int('must be a whole number')
    .min(1, 'must be at least 1')
    .max(100, 'must be at most 100')
    .default(10)
    .describe('How many topics to return.'),
  filters: listTopicsInputSchema.default({}).describe('Only topics that pass all of these.'),
});
export type SearchTopicsInput = z.input<typeof searchTopicsInputSchema>;

export const checkInputSchema = z.strictObject({
  query: queryText.describe(
    'The subject in a short phrase, such as "BigQuery cost optimization". A whole paragraph matches worse.',
  ),
  tags: z
    .array(z.string().trim().min(1))
    .default([])
    .describe('Tags the research would carry. They order equally good matches.'),
});
export type CheckInput = z.input<typeof checkInputSchema>;

// ---------------------------------------------------------------- questions

export const askInputSchema = z.strictObject({
  slug: topicSlug,
  text: requiredText.describe('A single question, understandable without your conversation.'),
  context: textIn.trim().default('').describe('Why it is asked, if that helps the owner answer.'),
  priority: questionPrioritySchema.default('normal').describe('low, normal or high.'),
});
export type AskInput = z.input<typeof askInputSchema>;

export const listQuestionsInputSchema = z.strictObject({
  mine: flag.default(false).describe('true: only questions on topics the user owns or co-owns.'),
  slug: slugSchema.optional().describe('Only questions on this topic.'),
  status: questionStatusSchema
    .optional()
    .describe('Without it: everything still waiting for an answer (open and acknowledged).'),
});
export type ListQuestionsInput = z.input<typeof listQuestionsInputSchema>;

export const acknowledgeInputSchema = z.strictObject({ id: typedQuestionId });
export type AcknowledgeInput = z.input<typeof acknowledgeInputSchema>;

export const resolveInputSchema = z
  .strictObject({
    id: typedQuestionId,
    status: z
      .enum(['answered', 'wontfix'], 'must be one of: answered, wontfix')
      .describe('answered: the topic now holds the answer. wontfix: it will not be answered.'),
    answered_in: textIn
      .transform(oneLine)
      .optional()
      .describe('Heading of the topic that holds the answer, such as "Findings". For answered.'),
    reason: textIn
      .transform(oneLine)
      .optional()
      .describe('Why it will not be answered, in one line. For wontfix.'),
  })
  .superRefine(({ status, answered_in, reason }, ctx) => {
    const need = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (status === 'answered') {
      if (!answered_in) need('answered_in', 'is required: say which section holds the answer');
      if (reason !== undefined) need('reason', 'only applies to wontfix');
    } else {
      if (!reason) need('reason', 'is required: say why in one line');
      if (answered_in !== undefined) need('answered_in', 'only applies to answered');
    }
  });
export type ResolveInput = z.input<typeof resolveInputSchema>;

// ---------------------------------------------------------------- workspace

export const syncInputSchema = z.strictObject({
  message: textIn
    .trim()
    .default('')
    .describe(
      'What was done, in a few words. Leave it out when you have not done anything yet; the changed files then speak for themselves.',
    ),
});
export type SyncInput = z.input<typeof syncInputSchema>;

export const historyInputSchema = z.strictObject({
  slug: topicSlug,
  limit: z
    .int('must be a whole number')
    .min(1, 'must be at least 1')
    .max(1000, 'must be at most 1000')
    .default(20)
    .describe('How many commits to return.'),
});
export type HistoryInput = z.input<typeof historyInputSchema>;

export const digestInputSchema = z.strictObject({
  since: z
    .string('must be text')
    .regex(/^(?:[1-9]\d{0,3}[dw]|\d{4}-\d{2}-\d{2})$/, 'must be like 7d, 2w or 2026-11-18')
    .refine(
      (text) => !text.includes('-') || dateSchema.safeParse(text).success,
      'must be a real date',
    )
    .default('7d')
    .describe('How far back it goes: 7d, 2w, or a date such as 2026-11-18.'),
  /** Save it in digests/ as well. */
  write: flag.default(false),
});
export type DigestInput = z.input<typeof digestInputSchema>;

export const notifyInputSchema = z.strictObject({
  /** How far back to look when nothing is remembered from earlier runs. */
  since: z
    .string('must be text')
    .regex(/^[1-9]\d{0,3}[hdw]$/, 'must be like 12h, 1d or 2w')
    .default('1d'),
  /** Say what would be sent, and send nothing. */
  dry_run: flag.default(false),
});
export type NotifyInput = z.input<typeof notifyInputSchema>;

/** What the viewer's list of topics can be narrowed to. */
export const browseInputSchema = listTopicsInputSchema.omit({ stale: true }).extend({
  query: queryText.optional(),
  page: z
    .int('must be a whole number')
    .min(1, 'must be at least 1')
    .max(1_000_000, 'is too large')
    .default(1),
});
export type BrowseInput = z.input<typeof browseInputSchema>;

export const viewerInputSchema = z.strictObject({
  port: z
    .int('must be a whole number')
    .min(0, 'must be at least 0')
    .max(65535, 'must be at most 65535')
    .default(5673), // "LORE" on a telephone keypad
});

export const initInputSchema = z.strictObject({
  workspace: z.string().trim().min(1).optional(),
  handle: typedHandle.optional(),
});
export type InitInput = z.input<typeof initInputSchema>;

/** For operations that take nothing. */
export const emptyInputSchema = z.strictObject({});
