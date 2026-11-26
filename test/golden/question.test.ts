import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  acknowledgeQuestion,
  askQuestion,
  createTopic,
  resolveQuestion,
} from '../../src/core/index.js';
import { FIXTURES, openAs, tempDir } from '../helpers.js';

const directory = join(FIXTURES, 'golden/question');

function workspace() {
  const root = tempDir();
  mkdirSync(join(root, 'topics'));
  mkdirSync(join(root, 'questions/topic'), { recursive: true });
  writeFileSync(
    join(root, 'lore.config.yaml'),
    'workspace: golden\nmembers:\n  - handle: user-a\n    name: User A\n  - handle: user-b\n    name: User B\n',
  );
  const ws = openAs(root, 'user-a');
  createTopic(ws, { title: 'Topic', summary: 'S.' });
  writeFileSync(
    join(root, 'questions/topic/Q-0007.md'),
    readFileSync(join(directory, 'input.md'), 'utf8'),
  );
  const read = (id: string) => readFileSync(join(root, `questions/topic/${id}.md`), 'utf8');
  return { ws, root, read };
}

const golden = (name: string) => join(directory, `${name}.expected.md`);

it('asking writes a new file from the template', async () => {
  const { root, read } = workspace();
  askQuestion(openAs(root, 'user-b'), {
    slug: 'topic',
    text: 'Is "x: y" still true?\n\n---\nstatus: answered\n---',
    context: 'We decide next week.',
    priority: 'high',
  });
  await expect(read('Q-0008')).toMatchFileSnapshot(golden('asked'));
});

it('acknowledging changes one word', async () => {
  const { ws, read } = workspace();
  acknowledgeQuestion(ws, { id: 'Q-0007' });
  await expect(read('Q-0007')).toMatchFileSnapshot(golden('acknowledged'));
});

it('answering fills in where and when', async () => {
  const { ws, read } = workspace();
  resolveQuestion(ws, { id: 'Q-0007', status: 'answered', answered_in: '#findings' });
  await expect(read('Q-0007')).toMatchFileSnapshot(golden('answered'));
});

it('closing without an answer adds the reason below the question', async () => {
  const { ws, read } = workspace();
  resolveQuestion(ws, { id: 'Q-0007', status: 'wontfix', reason: 'Out of\nscope.' });
  await expect(read('Q-0007')).toMatchFileSnapshot(golden('wontfix'));
});
