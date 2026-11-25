import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { onTestFinished } from 'vitest';

export interface SlackStandIn {
  /** What LORE_SLACK_WEBHOOK is set to. */
  url: string;
  /** The texts that arrived, in order. */
  texts: string[];
  /** Everything that was asked, arrived or not. */
  requests: { method: string; path: string; type: string; body: Record<string, unknown> }[];
  /** How to answer the next requests; after these it accepts everything. */
  answers: Answer[];
}

type Answer = (response: ServerResponse) => void;

/** An answer as Slack gives it. */
export const says =
  (status: number, body: string, headers: Record<string, string> = {}): Answer =>
  (response) => {
    response.writeHead(status, headers).end(body);
  };

/** Something on this computer that takes messages the way Slack's webhooks do. */
export async function slackStandIn(): Promise<SlackStandIn> {
  const slack: SlackStandIn = { url: '', texts: [], requests: [], answers: [] };
  const server = createServer(async (request: IncomingMessage, response) => {
    let text = '';
    for await (const part of request.setEncoding('utf8')) text += part;
    const body = JSON.parse(text) as Record<string, unknown>;
    const { method = '', url: path = '', headers } = request;
    slack.requests.push({ method, path, type: headers['content-type'] ?? '', body });
    const answer = slack.answers.shift();
    if (answer) return answer(response);
    slack.texts.push(String(body.text));
    response.writeHead(200).end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  slack.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/services/T/B/secret-part`;
  return slack;
}
