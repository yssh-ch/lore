import { expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import type * as core from '../../src/core/index.js';
import type * as schemas from '../../src/schemas/index.js';

/**
 * Compile-time only: what core returns must fit the schemas the MCP server
 * advertises. The contract tests check the same at run time.
 */
it('core results fit the advertised output schemas', () => {
  type Result<T extends (...args: never[]) => unknown> = ReturnType<T>;
  type Output<T extends z.ZodType> = z.input<T>;

  expectTypeOf<Result<typeof core.checkBeforeResearch>>().toExtend<
    Output<typeof schemas.checkOutputSchema>
  >();
  expectTypeOf<Result<typeof core.searchTopics>>().toExtend<
    Output<typeof schemas.searchOutputSchema>
  >();
  expectTypeOf<Result<typeof core.listTopics>>().toExtend<
    Output<typeof schemas.listTopicsOutputSchema>
  >();
  expectTypeOf<Result<typeof core.readTopic>>().toExtend<
    Output<typeof schemas.readTopicOutputSchema>
  >();
  expectTypeOf<Result<typeof core.createTopic>>().toExtend<
    Output<typeof schemas.createTopicOutputSchema>
  >();
  expectTypeOf<Result<typeof core.addFinding>>().toExtend<
    Output<typeof schemas.addFindingOutputSchema>
  >();
  expectTypeOf<Result<typeof core.updateTopic>>().toExtend<
    Output<typeof schemas.updateTopicOutputSchema>
  >();
  expectTypeOf<Result<typeof core.reviewTopic>>().toExtend<
    Output<typeof schemas.reviewTopicOutputSchema>
  >();
  expectTypeOf<Result<typeof core.askQuestion>>().toExtend<
    Output<typeof schemas.askOutputSchema>
  >();
  expectTypeOf<Result<typeof core.listQuestions>>().toExtend<
    Output<typeof schemas.listQuestionsOutputSchema>
  >();
  expectTypeOf<Result<typeof core.resolveQuestion>>().toExtend<
    Output<typeof schemas.questionUpdateOutputSchema>
  >();
  expectTypeOf<Result<typeof core.getMyAttention>>().toExtend<
    Output<typeof schemas.attentionOutputSchema>
  >();
  expectTypeOf<Result<typeof core.commitAndSync>>().toExtend<
    Output<typeof schemas.syncOutputSchema>
  >();
  expectTypeOf<Result<typeof core.getStatus>>().toExtend<
    Output<typeof schemas.statusOutputSchema>
  >();
  expectTypeOf<Result<typeof core.makeDigest>>().toExtend<
    Output<typeof schemas.digestOutputSchema>
  >();
  expectTypeOf<Result<typeof core.topicHistory>>().toExtend<
    Output<typeof schemas.historyOutputSchema>
  >();
  expectTypeOf<Result<typeof core.reindex>>().toExtend<
    Output<typeof schemas.reindexOutputSchema>
  >();
});
