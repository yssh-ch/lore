/** Everything the CLI, the MCP server and the viewer may use. */

export type { Surroundings, Workspace } from '../store/workspace.js';
export { openWorkspace } from '../store/workspace.js';
export { MCP_INSTRUCTIONS } from '../templates/agent.js';
export type { InstallResult } from './agent-setup.js';
export { installAgentInstructions } from './agent-setup.js';
export { logCall } from './call-log.js';
export type { DigestResult } from './digest.js';
export { makeDigest } from './digest.js';
export type { HistoryResult } from './history.js';
export { topicHistory } from './history.js';
export type { WhoAmIResult } from './identity.js';
export { whoAmI } from './identity.js';
export { slugify } from './ids.js';
export { indexAfterWrite, reindex } from './indexing.js';
export type { InitResult } from './init.js';
export { initWorkspace } from './init.js';
export { parseInput } from './input.js';
export type { LintIssue, LintResult } from './lint.js';
export { lintWorkspace } from './lint.js';
export { footnotes, parseBody, plainText } from './markdown.js';
export type { NotifyMessage, NotifyResult, NotifyStatus, SendDigestResult } from './notify.js';
export { notify, sendDigest } from './notify.js';
export type {
  AskResult,
  AttentionQuestion,
  AttentionResult,
  ListQuestionsResult,
  QuestionUpdateResult,
} from './question-loop.js';
export {
  acknowledgeQuestion,
  askQuestion,
  getMyAttention,
  listQuestions,
  resolveQuestion,
} from './question-loop.js';
export type { QuestionSummary } from './questions.js';
export type { CheckMatch, CheckResult, SearchResult, SearchTopicsResult } from './search.js';
export { checkBeforeResearch, searchTopics } from './search.js';
export type { StatusResult } from './status.js';
export { getStatus } from './status.js';
export type { SyncResult, SyncStatus } from './sync.js';
export { commitAndSync } from './sync.js';
export { plural } from './text.js';
export type {
  AddFindingResult,
  CreateTopicResult,
  ListTopicsResult,
  ReadTopicResult,
  ReviewTopicResult,
  TopicSummary,
} from './topics.js';
export { addFinding, createTopic, listTopics, readTopic, reviewTopic } from './topics.js';
export type { UpdateTopicResult } from './update.js';
export { updateTopic } from './update.js';
export type {
  BrowseResult,
  QuestionsByOwnerResult,
  RelatedTopic,
  ViewTopicResult,
  WaitingQuestion,
} from './viewer.js';
export { browseTopics, questionsByOwner, viewTopic } from './viewer.js';
