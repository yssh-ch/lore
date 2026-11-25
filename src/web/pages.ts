import {
  type BrowseResult,
  type HistoryResult,
  plural,
  type QuestionsByOwnerResult,
  type StatusResult,
  type TopicSummary,
  type ViewTopicResult,
  type WaitingQuestion,
  type Workspace,
} from '../core/index.js';
import { TOPIC_STATUSES, type TopicStatus } from '../schemas/index.js';
import { type Html, html, join, type Part } from './html.js';
import { renderMarkdown } from './markdown.js';

/** A page's own part; `layout` puts the rest around it. */
export interface Page {
  title: string;
  main: Html;
  /** Which entry of the main navigation it belongs to. */
  area?: Area;
  /** Whether it is a page of its own below that entry. */
  below?: boolean;
  /** Filters, or the sections of a long page. */
  aside?: Html;
  /** Whether it has a search field of its own. */
  search?: boolean;
}

type Area = 'topics' | 'questions' | 'team';

const AREAS: { area: Area; href: string; label: string }[] = [
  { area: 'topics', href: '/', label: 'Topics' },
  { area: 'questions', href: '/questions', label: 'Questions' },
  { area: 'team', href: '/team', label: 'Team' },
];

/** Ids that `layout` uses. */
const LAYOUT_IDS = ['content', 'sidebar', 'find'];

export function layout(workspace: string, page: Page): string {
  const { title, main, area, below = false, aside, search = false } = page;
  const entries = AREAS.map(
    (entry) =>
      html`<li><a href="${entry.href}"${entry.area === area && html` aria-current="${below ? 'true' : 'page'}"`}>${entry.label}</a></li>\n`,
  );
  const find = html`<form class="find" action="/" role="search">
<label for="find">Search topics</label>
<input type="search" id="find" name="q" maxlength="1000">
<button type="submit">Search</button>
</form>
`;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title} · ${workspace}</title>
<link rel="stylesheet" href="/style.css">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header class="bar">
<a class="brand" href="/">${workspace}</a>
<button type="button" class="menu" popovertarget="sidebar">Menu</button>
</header>
<div class="frame">
<div id="sidebar" class="sidebar" popover>
<a class="brand" href="/">${workspace}</a>
<nav aria-label="Main">
<ul>
${entries}</ul>
</nav>
${!search && find}${aside}</div>
<main id="content" tabindex="-1">
${main}</main>
</div>
</body>
</html>
`.markup;
}

// ---------------------------------------------------------------- pieces

const SYMBOLS: Record<TopicStatus, string> = {
  active: '●',
  draft: '○',
  stale: '◐',
  stable: '◆',
  archived: '◌',
};

const statusTag = (status: TopicStatus) =>
  html`<span class="status ${status}"><span aria-hidden="true">${SYMBOLS[status]}</span> ${status}</span>`;

const person = (handle: string) =>
  handle === ''
    ? html`no owner`
    : html`<a href="/?owner=${encodeURIComponent(handle)}">@${handle}</a>`;

const topicLink = (slug: string, title: string) => html`<a href="/topics/${slug}">${title}</a>`;

const date = (day: string) => html`<time datetime="${day}">${day}</time>`;

const days = (count: number) => (count === 0 ? 'less than a day' : plural(count, 'day'));

const tagList = (tags: string[]) =>
  tags.length > 0 &&
  html`<ul class="tags" aria-label="Tags">
${tags.map((tag) => html`<li><a href="/?tag=${encodeURIComponent(tag)}">${tag}</a></li>\n`)}</ul>
`;

const dots = (parts: Part[]) =>
  join(
    parts.filter((part) => part !== false && part !== null && part !== undefined),
    html` <span aria-hidden="true">·</span> `,
  );

// ---------------------------------------------------------------- topics

export interface Filters {
  q?: string;
  owner?: string;
  tag?: string;
  status?: string;
}

export function topicsPage(result: BrowseResult, filters: Filters): Page {
  const { topics, owners, tags, page, pages, message } = result;
  const { q, ...narrowed } = filters;
  const active = Object.entries(narrowed).filter(([, value]) => value !== undefined);
  const select = (name: keyof Filters, label: string, any: string, values: readonly string[]) => {
    const chosen = filters[name];
    // Keep what was asked for, even when no topic has it.
    const options = chosen === undefined || values.includes(chosen) ? values : [...values, chosen];
    return html`<label for="by-${name}">${label}</label>
<select id="by-${name}" name="${name}" form="browse">
<option value="">${any}</option>
${options.map(
  (value) =>
    html`<option value="${value}"${value === chosen && html` selected`}>${name === 'owner' ? `@${value}` : value}</option>\n`,
)}</select>
`;
  };
  const aside = html`<section class="filters" aria-label="Filters">
${select('owner', 'Owner', 'Anyone', owners)}${select('tag', 'Tag', 'Any tag', tags)}${select('status', 'Status', 'Any status', TOPIC_STATUSES)}<button type="submit" form="browse">Apply filters</button>
</section>
`;
  const turn = (to: number, label: string) =>
    to >= 1 && to <= pages && html`<a href="/?${query({ ...filters, page: to })}">${label}</a>`;
  const main = html`<h1>Topics</h1>
<form id="browse" class="find" action="/" role="search">
<label for="q">Search topics</label>
<input type="search" id="q" name="q" value="${q}" maxlength="1000">
<button type="submit">Search</button>
</form>
<p class="summary">${message}${(q !== undefined || active.length > 0) && html` <a href="/">Show all topics</a>`}</p>
${
  active.length > 0 &&
  html`<p class="narrowed">Only ${join(
    active.map(
      ([name, value]) => html`${name} <strong>${name === 'owner' && '@'}${value}</strong>`,
    ),
    ', ',
  )}</p>
`
}${topics.length > 0 && topicList(topics)}${
  pages > 1 &&
  html`<nav class="pages" aria-label="Pages">${turn(page - 1, 'Previous')} <span>Page ${page} of ${pages}</span> ${turn(page + 1, 'Next')}</nav>
`
}`;
  const title = q === undefined ? 'Topics' : `${q}, search`;
  return { title, main, aside, area: 'topics', search: true };
}

function query(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) params.set(name, String(value));
  }
  return params.toString();
}

/** A passage of markdown without its emphasis, code and source marks. */
const withoutMarks = (text: string) =>
  text.replace(/\*\*|`|\[\^[^\]\s]*\]:?/g, '').replace(/ {2,}/g, ' ');

function topicList(topics: (TopicSummary & { snippet?: string })[]): Html {
  const items = topics.map(
    (topic) => html`<li class="card">
<h2>${topicLink(topic.slug, topic.title)}</h2>
<p class="meta">${dots([
      statusTag(topic.status),
      person(topic.owner),
      topic.reviewed ? html`reviewed ${date(topic.reviewed)}` : 'never reviewed',
      topic.open_questions > 0 &&
        html`<a class="waiting" href="/topics/${topic.slug}#teammates">${plural(topic.open_questions, 'open question')}</a>`,
      topic.has_problems && html`<span class="attention">needs fixing</span>`,
    ])}</p>
${topic.summary !== '' && html`<p>${topic.summary}</p>\n`}${topic.snippet && html`<p class="snippet">${withoutMarks(topic.snippet)}</p>\n`}${tagList(topic.tags)}</li>
`,
  );
  return html`<ul class="cards">
${items}</ul>
`;
}

// ---------------------------------------------------------------- one topic

export function topicPage(ws: Workspace, topic: ViewTopicResult): Page {
  const { frontmatter, slug, status, pending_questions, related, problems } = topic;
  const { title, owner, co_owners, summary, tags, reviewed, updated } = frontmatter;
  const ids = new Set([...LAYOUT_IDS, 'teammates', 'related']);
  const body = renderMarkdown(topic.body, { ids });

  const fact = (name: string, value: Part) => html`<div><dt>${name}</dt><dd>${value}</dd></div>\n`;
  const main = html`<article>
<h1>${title}</h1>
${summary !== '' && html`<p class="lede">${summary}</p>\n`}<dl class="facts">
${fact('Status', statusTag(status))}${fact('Owner', person(owner))}${
  co_owners.length > 0 && fact('Co-owners', join(co_owners.map(person), ', '))
}${fact('Reviewed', reviewed ? date(reviewed) : 'never')}${updated && fact('Updated', date(updated))}${fact(
  'Questions',
  pending_questions.length > 0
    ? html`<a class="waiting" href="#teammates">${pending_questions.length} open</a>`
    : 'none open',
)}${fact('History', html`<a href="/topics/${slug}/history">Changes</a>`)}</dl>
${tagList(tags)}${notice(ws, topic)}${
  problems.length > 0 &&
  html`<p class="notice attention">This file needs fixing: ${problems.join('; ')}. <code>lore lint</code> explains.</p>
`
}<div class="prose">
${body.content}</div>
<section class="panel" aria-labelledby="teammates">
<h2 id="teammates">Open questions from teammates</h2>
${
  pending_questions.length > 0
    ? html`<ul class="questions">
${pending_questions.map(questionItem)}</ul>
`
    : html`<p class="empty">No open questions.</p>
`
}<p class="hint">Is something missing? Ask your AI to leave a question, or run <code>lore ask ${slug} "Your question"</code>.</p>
</section>
${
  related.length > 0 &&
  html`<section aria-labelledby="related">
<h2 id="related">Related topics</h2>
<ul class="plain">
${related.map(({ slug: other, title: name, status: state }) =>
  name === null || state === null
    ? html`<li>${other} <span class="meta">(not found)</span></li>\n`
    : html`<li>${topicLink(other, name)} ${statusTag(state)}</li>\n`,
)}</ul>
</section>
`
}</article>
`;
  const aside =
    body.sections.length > 1 &&
    html`<nav class="sections" aria-label="On this page">
<p aria-hidden="true">On this page</p>
<ul>
${body.sections.map((section) => html`<li><a href="#${section.id}">${section.title}</a></li>\n`)}<li><a href="#teammates">Open questions from teammates</a></li>
</ul>
</nav>
`;
  return { title, main, area: 'topics', below: true, ...(aside ? { aside } : {}) };
}

/** What a reader should know before relying on a topic. */
function notice(ws: Workspace, { status, frontmatter }: ViewTopicResult): Html | false {
  const { owner, reviewed, updated } = frontmatter;
  const who = owner === '' ? 'its owner' : html`@${owner}`;
  const seen = reviewed || updated;
  if (status === 'stale') {
    const when =
      seen &&
      html` It was last reviewed on ${date(seen)}; topics here are reviewed every ${ws.config.stale_after_days} days.`;
    return html`<p class="notice stale">This topic may be out of date.${when} Check with ${who} before you rely on it.</p>
`;
  }
  if (status === 'draft') {
    return html`<p class="notice draft">This is a draft. Check with ${who} before you rely on it.</p>
`;
  }
  return (
    status === 'archived' &&
    html`<p class="notice archived">This topic is archived: kept for reference, no longer looked after.</p>
`
  );
}

function questionItem(question: WaitingQuestion): Html {
  const { id, asked_by, asked_at, age_days, priority, status, overdue, has_problems, text } =
    question;
  const asked = asked_at?.slice(0, 10);
  return html`<li class="question" id="${id}">
<p class="meta">${dots([
    html`<strong>${id}</strong>`,
    asked_by === '' ? 'asked by no one' : html`@${asked_by}`,
    asked && date(asked),
    age_days !== null &&
      html`<span${overdue && html` class="attention"`}>waiting ${days(age_days)}</span>`,
    priority !== 'normal' && html`<span class="priority ${priority}">${priority} priority</span>`,
    status === 'acknowledged' && 'acknowledged',
    has_problems && html`<span class="attention">needs fixing</span>`,
  ])}</p>
<div class="prose">
${renderMarkdown(text, { fragment: true }).content}</div>
</li>
`;
}

export function historyPage(title: string, { slug, entries, message }: HistoryResult): Page {
  const rows = entries.map(
    ({ date: when, author, subject, hash }) =>
      html`<tr><td>${date(when.slice(0, 10))}</td><td>${author}</td><td>${subject}</td><td><code>${hash}</code></td></tr>\n`,
  );
  const main = html`<p class="back"><a href="/topics/${slug}">${title}</a></p>
<h1>History</h1>
${
  entries.length > 0
    ? html`<div class="scroll" role="region" aria-label="History" tabindex="0"><table>
<caption>Changes to this topic, newest first</caption>
<thead><tr><th scope="col">Date</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Commit</th></tr></thead>
<tbody>
${rows}</tbody>
</table></div>
`
    : html`<p class="empty">${message}</p>
`
}`;
  return { title: `History of ${title}`, main, area: 'topics', below: true };
}

// ---------------------------------------------------------------- questions

export function questionsPage({ message, owners }: QuestionsByOwnerResult): Page {
  const main = html`<h1>Questions</h1>
<p class="summary">${owners.length > 0 ? html`${message}, by the owner they wait for.` : 'No open questions. Everyone has their answer.'}</p>
${owners.map(
  ({ owner, topics }) => html`<section aria-labelledby="for-${owner || 'no-one'}">
<h2 id="for-${owner || 'no-one'}">${owner === '' ? 'No owner' : person(owner)}</h2>
${topics.map(
  ({
    slug,
    title,
    questions,
  }) => html`<h3>${title === null ? `${slug} (topic not found)` : topicLink(slug, title)}</h3>
<ul class="questions">
${questions.map(questionItem)}</ul>
`,
)}</section>
`,
)}`;
  return { title: 'Questions', main, area: 'questions' };
}

// ---------------------------------------------------------------- team

export function teamPage(ws: Workspace, status: StatusResult): Page {
  const names = new Map(ws.config.members.map(({ handle, name }) => [handle, name]));
  const { owners, waiting_topics, stale_topics, unowned_topics, topics, pending_questions } =
    status;
  const calm = waiting_topics.length + stale_topics.length + unowned_topics.length === 0;
  const group = (id: string, title: string, items: Html[]) =>
    items.length > 0 &&
    html`<h3 id="${id}">${title}</h3>
<ul class="plain">
${items}</ul>
`;
  const shown = TOPIC_STATUSES.filter((name) => status.by_status[name] > 0);
  const main = html`<h1>Team</h1>
<p class="summary">${plural(topics, 'topic')}, ${plural(pending_questions, 'open question')}.</p>
${
  shown.length > 0 &&
  html`<ul class="counts" aria-label="Topics by status">
${shown.map((name) => html`<li>${statusTag(name)} ${status.by_status[name]}</li>\n`)}</ul>
`
}<section class="panel" aria-labelledby="needs-attention">
<h2 id="needs-attention">Needs attention</h2>
${calm && html`<p class="empty">Nothing right now.</p>\n`}${group(
  'waiting',
  'Questions waiting',
  waiting_topics.map(
    ({ slug, title, owner, open_questions, oldest_days, overdue }) =>
      html`<li>${topicLink(slug, title)} <span class="meta">${dots([
        person(owner),
        plural(open_questions, 'question'),
        html`<span${overdue && html` class="attention"`}>${`oldest ${days(oldest_days)}`}</span>`,
      ])}</span></li>\n`,
  ),
)}${group(
  'stale',
  'Stale topics',
  stale_topics.map(
    ({ slug, title, owner, reviewed }) =>
      html`<li>${topicLink(slug, title)} <span class="meta">${dots([
        person(owner),
        reviewed ? html`reviewed ${date(reviewed)}` : 'never reviewed',
      ])}</span></li>\n`,
  ),
)}${group(
  'unowned',
  'Topics nobody looks after',
  unowned_topics.map(
    ({ slug, title, owner }) =>
      html`<li>${topicLink(slug, title)} <span class="meta">${owner === '' ? 'no owner' : html`@${owner} is not a member`}</span></li>\n`,
  ),
)}</section>
${
  owners.length > 0 &&
  html`<section aria-labelledby="who">
<h2 id="who">Who looks after what</h2>
<div class="scroll" role="region" aria-label="Who looks after what" tabindex="0"><table>
<caption>Topics and open questions by owner, in alphabetical order</caption>
<thead><tr><th scope="col">Owner</th><th scope="col" class="end">Topics</th>${shown.map(
    (name) => html`<th scope="col" class="end">${name}</th>`,
  )}<th scope="col" class="end">Open questions</th></tr></thead>
<tbody>
${owners.map(
  ({ owner, topics: count, by_status, pending_questions: waiting }) =>
    html`<tr><th scope="row">${person(owner)} ${names.get(owner) !== undefined && html`<span class="meta">${names.get(owner)}</span>`}</th><td class="end">${count}</td>${shown.map(
      (name) => html`<td class="end">${by_status[name]}</td>`,
    )}<td class="end">${waiting}</td></tr>\n`,
)}</tbody>
</table></div>
</section>
`
}`;
  return { title: 'Team', main, area: 'team' };
}

// ---------------------------------------------------------------- when something is wrong

export function problemPage(title: string, message: string): Page {
  const main = html`<h1>${title}</h1>
<p>${message}</p>
<p><a href="/">Show all topics</a></p>
`;
  return { title, main };
}
