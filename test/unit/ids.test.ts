import { describe, expect, it } from 'vitest';
import { newTopicId, slugify, ulid } from '../../src/core/ids.js';
import { slugSchema, topicIdSchema } from '../../src/schemas/index.js';

describe('ulid', () => {
  it('matches the reference encoding of time and randomness', () => {
    // 1469918176385 is the example from the ULID spec; it encodes to 01ARYZ6S41.
    const id = ulid(new Date(1469918176385), new Uint8Array(10));
    expect(id).toBe('01ARYZ6S410000000000000000');
    expect(ulid(new Date(1469918176385), new Uint8Array(10).fill(255))).toBe(
      '01ARYZ6S41ZZZZZZZZZZZZZZZZ',
    );
  });

  it('makes valid, distinct topic ids that sort by time', () => {
    const early = newTopicId(new Date('2026-01-01T00:00:00Z'));
    const late = newTopicId(new Date('2026-01-01T00:00:01Z'));
    expect(topicIdSchema.safeParse(early).success).toBe(true);
    expect(early < late).toBe(true);
    const same = new Date();
    expect(newTopicId(same)).not.toBe(newTopicId(same));
  });
});

describe('slugify', () => {
  it.each([
    ['BigQuery cost optimization', 'bigquery-cost-optimization'],
    ['  Costs: "on-demand" vs. slots #2 ', 'costs-on-demand-vs-slots-2'],
    ['Café São Paulo', 'cafe-sao-paulo'],
    ["Don't cache users' data", 'dont-cache-users-data'],
    ['C++ / C#', 'c-c'],
    ['日本語', ''],
    ['!!!', ''],
  ])('%j becomes %j', (title, slug) => {
    expect(slugify(title)).toBe(slug);
  });

  it('cuts long titles at a word boundary, within 80 characters', () => {
    const slug = slugify('word '.repeat(40));
    expect(slug).toBe(Array(16).fill('word').join('-'));
    expect(slugSchema.safeParse(slug).success).toBe(true);
    expect(slugify('x'.repeat(200))).toBe('x'.repeat(80));
    // A word that ends exactly at the limit is kept whole.
    expect(slugify(`${'x'.repeat(80)} tail`)).toBe('x'.repeat(80));
  });
});
