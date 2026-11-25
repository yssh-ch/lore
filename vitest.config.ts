import { defineConfig } from 'vitest/config';

// Dates in Lore files are local calendar dates, so pin the zone for repeatable tests.
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Integration tests run many git processes.
    testTimeout: 60_000,
  },
});
