// Times search and check against a workspace of 5,000 topics (targets: spec 10.3).
// Usage: npm run bench
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { checkBeforeResearch, openWorkspace, reindex, searchTopics } from '../dist/core/index.js';

const TOPICS = 5000;
const fixtures = fileURLToPath(new URL('../test/fixtures', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'lore-bench-'));
try {
  mkdirSync(join(root, 'topics'));
  copyFileSync(join(fixtures, 'workspace/lore.config.yaml'), join(root, 'lore.config.yaml'));
  const names = readdirSync(join(fixtures, 'workspace/topics'));
  const texts = names.map((name) => readFileSync(join(fixtures, 'workspace/topics', name), 'utf8'));
  for (let i = 0; i < TOPICS; i++) {
    const slug = `${names[i % names.length].slice(0, -3)}-${i}`;
    const text = texts[i % names.length].replace(/^slug: .*$/m, `slug: ${slug}`);
    writeFileSync(join(root, 'topics', `${slug}.md`), text);
  }
  const ws = openWorkspace({ cwd: root, env: process.env, now: () => new Date() });
  const time = (run) => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  const { dev, holdout, validation } = JSON.parse(
    readFileSync(join(fixtures, 'queries.json'), 'utf8'),
  );
  const queries = [...dev, ...holdout, ...validation].map(({ query }) => query);
  const report = (name, target, run) => {
    const times = queries.map((query) => time(() => run(query))).sort((a, b) => a - b);
    const [median, worst] = [times[times.length >> 1], times[times.length - 1]];
    console.log(
      `${name}  median ${median.toFixed(0)} ms, worst ${worst.toFixed(0)} ms (target ${target} ms)`,
    );
    return worst <= target;
  };

  console.log(`${TOPICS} topics, ${queries.length} queries`);
  console.log(`reindex ${time(() => reindex(ws)).toFixed(0)} ms`);
  // Files changed within the last two seconds are read again; wait until they settle.
  await new Promise((resolve) => setTimeout(resolve, 2500));
  console.log(`refresh after a bulk change ${time(() => searchTopics(ws, { query: 'a' })).toFixed(0)} ms`);
  const passed = [
    report('search', 100, (query) => searchTopics(ws, { query })),
    report('check ', 200, (query) => checkBeforeResearch(ws, { query })),
  ];
  process.exitCode = passed.every(Boolean) ? 0 : 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
