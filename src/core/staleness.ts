import type { Config } from '../schemas/config.js';
import type { TopicFrontmatter, TopicStatus } from '../schemas/topic.js';
import { daysBetween } from './dates.js';

type Dated = Pick<TopicFrontmatter, 'status' | 'created' | 'updated' | 'reviewed'>;

/** The date a topic was last known to be accurate. */
export function lastReviewed(topic: Dated): string | null {
  return topic.reviewed || topic.updated || topic.created || null;
}

/**
 * A topic is stale when its owner marked it so, or when it was last reviewed
 * more than `stale_after_days` ago. Archived topics are never stale.
 */
export function isStale(topic: Dated, config: Config, today: string): boolean {
  if (topic.status === 'archived') return false;
  if (topic.status === 'stale') return true;
  const reviewed = lastReviewed(topic);
  return reviewed !== null && daysBetween(reviewed, today) > config.stale_after_days;
}

/** The status to show people: "stale" wins over the stored status. */
export function shownStatus(topic: Dated, config: Config, today: string): TopicStatus {
  return isStale(topic, config, today) ? 'stale' : topic.status;
}
