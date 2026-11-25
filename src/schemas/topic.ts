import { z } from 'zod';
import { dateSchema, handleSchema, listOf, slugSchema, topicIdSchema } from './common.js';

export const TOPIC_STATUSES = ['draft', 'active', 'stable', 'stale', 'archived'] as const;
export const topicStatusSchema = z.enum(
  TOPIC_STATUSES,
  `must be one of: ${TOPIC_STATUSES.join(', ')}`,
);
export type TopicStatus = z.infer<typeof topicStatusSchema>;

/** Body sections in template order (spec Section 3.2). */
export const TOPIC_SECTIONS = [
  'TL;DR',
  'Findings',
  'Open Questions',
  'Decisions',
  'Sources',
  'Changelog',
] as const;
export type TopicSection = (typeof TOPIC_SECTIONS)[number];

/**
 * Topic frontmatter (spec Section 3.2). Unknown keys are allowed and preserved.
 * Required: id, title, slug, owner, status, updated, summary.
 */
export const topicFrontmatterSchema = z.looseObject({
  id: topicIdSchema,
  title: z.string('must be text').trim().min(1, 'is required'),
  slug: slugSchema,
  owner: handleSchema,
  co_owners: listOf(handleSchema),
  status: topicStatusSchema,
  tags: listOf(z.string('must be text').min(1)),
  created: dateSchema.nullish(),
  updated: dateSchema,
  reviewed: dateSchema.nullish(),
  summary: z.string('must be text').trim().min(1, 'is required'),
  related: listOf(slugSchema),
});
export type TopicFrontmatter = z.infer<typeof topicFrontmatterSchema>;
