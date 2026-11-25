import { setTimeout as wait } from 'node:timers/promises';
import { debug } from './log.js';

/** Why a message did not arrive. Null when it did. */
export type PostResult = string | null;

const TIMEOUT = 15_000;

/** Slack asks to wait when there are too many messages. Longer than this, the next run tries. */
const LONGEST_WAIT = 30;

/** Post a message through an incoming webhook. The address is a secret and is never repeated. */
export async function postToSlack(
  env: NodeJS.ProcessEnv,
  webhook: string,
  text: string,
): Promise<PostResult> {
  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    let response: Response;
    try {
      response = await fetch(webhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ text, unfurl_links: false, unfurl_media: false }),
        redirect: 'error', // only to the address we were given
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (error) {
      return reasonOf(error);
    }
    const answer = await response.text().catch(() => '');
    debug(env, `slack ${response.status}, ${Math.round(performance.now() - started)}ms`);
    if (response.ok) return null;

    const seconds = Number(response.headers.get('retry-after') ?? Number.NaN);
    if (response.status === 429 && attempt === 1 && seconds <= LONGEST_WAIT) {
      await wait(seconds * 1000);
      continue;
    }
    // Slack explains itself in a word, such as "no_service". Anything else is not for us to show.
    const word = /^[a-z_]{1,60}$/.exec(answer.trim())?.[0];
    return `Slack answered ${response.status}${word ? ` (${word})` : ''}`;
  }
}

function reasonOf(error: unknown): string {
  const { name, cause } = error as { name?: string; cause?: { code?: unknown } };
  if (name === 'TimeoutError') return `Slack did not answer within ${TIMEOUT / 1000} seconds`;
  const code = typeof cause?.code === 'string' ? ` (${cause.code})` : '';
  return `Slack could not be reached${code}`;
}
