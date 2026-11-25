import { z } from 'zod';
import { handleSchema, questionIdSchema, slugSchema, timestampSchema } from './common.js';

export const QUESTION_STATUSES = ['open', 'acknowledged', 'answered', 'wontfix'] as const;
export const questionStatusSchema = z.enum(
  QUESTION_STATUSES,
  `must be one of: ${QUESTION_STATUSES.join(', ')}`,
);
export type QuestionStatus = z.infer<typeof questionStatusSchema>;

export const QUESTION_PRIORITIES = ['low', 'normal', 'high'] as const;
export const questionPrioritySchema = z.enum(
  QUESTION_PRIORITIES,
  `must be one of: ${QUESTION_PRIORITIES.join(', ')}`,
);
export type QuestionPriority = z.infer<typeof questionPrioritySchema>;

/** Question frontmatter (spec Section 3.3). The question text is the file body. */
export const questionFrontmatterSchema = z
  .looseObject({
    id: questionIdSchema,
    topic: slugSchema,
    asked_by: handleSchema,
    asked_at: timestampSchema,
    status: questionStatusSchema,
    priority: questionPrioritySchema.nullish().transform((value) => value ?? 'normal'),
    answered_in: z
      .string('must be text')
      .nullish()
      .transform((value) => value ?? null),
    answered_at: timestampSchema.nullish().transform((value) => value ?? null),
  })
  .superRefine((question, ctx) => {
    if (question.status === 'answered' && !question.answered_in) {
      ctx.addIssue({
        code: 'custom',
        path: ['answered_in'],
        message: 'is required when status is "answered"',
      });
    }
  });
export type QuestionFrontmatter = z.infer<typeof questionFrontmatterSchema>;
