import { describe, expect, it } from 'vitest';
import { daysBetween, localDate } from '../../src/core/dates.js';
import { isStale, shownStatus } from '../../src/core/staleness.js';
import { configSchema, type TopicStatus } from '../../src/schemas/index.js';

const config = configSchema.parse({ workspace: 'w', members: [], stale_after_days: 60 });
const topic = (reviewed: string | null, status: TopicStatus = 'active') => ({
  status,
  reviewed,
  updated: '2026-11-24',
  created: '2026-01-01',
});

describe('dates', () => {
  it('counts whole days across months, leap days and clock changes', () => {
    expect(daysBetween('2026-11-25', '2026-11-25')).toBe(0);
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-11-25', '2026-11-20')).toBe(-5);
  });

  it('formats a local calendar date', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('staleness', () => {
  const today = '2026-11-25';

  it('starts the day after stale_after_days has passed', () => {
    expect(isStale(topic('2026-09-26'), config, today)).toBe(false); // exactly 60 days
    expect(isStale(topic('2026-09-25'), config, today)).toBe(true); // 61 days
  });

  it('uses updated when a topic was never reviewed', () => {
    expect(isStale(topic(null), config, today)).toBe(false);
    expect(isStale({ ...topic(null), updated: '2026-01-01' }, config, today)).toBe(true);
  });

  it('follows the stored status for stale and archived', () => {
    expect(isStale(topic('2026-11-25', 'stale'), config, today)).toBe(true);
    expect(isStale(topic('2020-01-01', 'archived'), config, today)).toBe(false);
  });

  it('shows "stale" in place of the stored status', () => {
    expect(shownStatus(topic('2026-01-01', 'stable'), config, today)).toBe('stale');
    expect(shownStatus(topic('2026-11-01', 'stable'), config, today)).toBe('stable');
    expect(shownStatus(topic('2020-01-01', 'archived'), config, today)).toBe('archived');
  });
});
