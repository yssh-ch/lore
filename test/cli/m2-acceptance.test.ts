import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { cleanEnv, copyFixture } from '../helpers.js';

/**
 * M2 is done when "a fixture workspace of 30 topics returns relevant matches for
 * 10 scripted queries, and the three recommendation outcomes are each
 * demonstrated by tests" (spec Section 16). Runs the built binary, as a user
 * would. test/unit/search.test.ts covers many more queries.
 *
 * The binary uses the real date, so this relies only on outcomes that do not
 * depend on it: a topic marked stale, a new one, and none at all.
 */
const binary = fileURLToPath(new URL('../../dist/cli/main.js', import.meta.url));

const QUERIES: [query: string, topic: string][] = [
  ['reduce BigQuery spend', 'bigquery-cost-optimization'],
  ['should we buy BigQuery reserved slots', 'bigquery-slot-reservations'],
  ['kafka consumers falling behind', 'kafka-consumer-lag'],
  ['Dagster or Airflow for pipelines', 'airflow-vs-dagster'],
  ['how to split documents into chunks for RAG', 'rag-chunking-strategies'],
  ['passkeys account recovery', 'passkey-authentication'],
  ['why do customers churn', 'customer-churn-drivers'],
  ['GDPR retention of personal data', 'gdpr-data-retention'],
  ['kubernetes horizontal pod autoscaling', 'kubernetes-autoscaling'],
  ['Iceberg compaction and catalogs', 'iceberg-table-format'],
];

it('M2 acceptance', { timeout: 60_000 }, () => {
  const root = copyFixture('workspace');
  const lore = (...args: string[]) => {
    const result = spawnSync(process.execPath, [binary, ...args, '--json'], {
      cwd: root,
      env: cleanEnv({ LORE_USER: 'user-a' }),
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  expect(lore('list').topics.length).toBeGreaterThanOrEqual(30);

  for (const [query, topic] of QUERIES) {
    expect(lore('search', query).results[0].slug, query).toBe(topic);
    expect(lore('check', query).matches[0].slug, query).toBe(topic);
  }

  // Each of the three recommendations.
  expect(lore('check', 'self-hosted GitHub runners').recommendation).toBe('ask_owner');
  expect(lore('check', 'GraphQL federation').recommendation).toBe('create_new');
  lore('new', 'GraphQL federation', '--summary', 'How to split a graph between teams.');
  expect(lore('check', 'GraphQL federation')).toMatchObject({
    recommendation: 'read_existing',
    topic: 'graphql-federation',
  });
});
