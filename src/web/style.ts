/**
 * The viewer's look (spec 12.2): calm, warm and text first. Every color is a
 * token, and `test/web/contrast.test.ts` checks the pairs that are used together.
 */

export interface Palette {
  /** Page background. */
  bg: string;
  /** Cards, panels and fields. */
  surface: string;
  /** Code and table headings. */
  sunken: string;
  /** Lines that only decorate. */
  border: string;
  /** Outlines of fields and buttons, which must be seen. */
  control: string;
  text: string;
  muted: string;
  /** Links, focus and the main button. */
  accent: string;
  accentStrong: string;
  onAccent: string;
  /** Status colors. */
  green: string;
  amber: string;
  gray: string;
  red: string;
}

export const LIGHT: Palette = {
  bg: '#faf6ef',
  surface: '#fffdf9',
  sunken: '#f2ebe0',
  border: '#e5dccd',
  control: '#8d8273',
  text: '#2b2621',
  muted: '#675e53',
  accent: '#a2452a',
  accentStrong: '#82341d',
  onAccent: '#fffdf9',
  green: '#3d6a42',
  amber: '#825308',
  gray: '#655e55',
  red: '#a03832',
};

export const DARK: Palette = {
  bg: '#211d1a',
  surface: '#2a2521',
  sunken: '#322c27',
  border: '#423a33',
  control: '#8f8477',
  text: '#ece5da',
  muted: '#b5aa9c',
  accent: '#e69c79',
  accentStrong: '#f2b699',
  onAccent: '#2a1a12',
  green: '#9bc59d',
  amber: '#e2b566',
  gray: '#b7ada1',
  red: '#eb9b94',
};

const tokens = (palette: Palette) =>
  Object.entries(palette)
    .map(
      ([name, value]) => `  --${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${value};`,
    )
    .join('\n');

export const STYLE = `
:root {
  color-scheme: light dark;
${tokens(LIGHT)}
  --serif: 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif;
  --sans: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --mono: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
${tokens(DARK).replace(/^/gm, '  ')}
  }
}

* { box-sizing: border-box; }
html { scroll-padding-top: 1.5rem; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 1.0625rem/1.6 var(--sans);
  overflow-wrap: break-word;
}
h1, h2, h3, h4, h5, h6, .brand { font-family: var(--serif); font-weight: 600; line-height: 1.25; text-wrap: balance; }
h1 { font-size: 2.125rem; margin: 0 0 0.75rem; }
h2 { font-size: 1.4375rem; margin: 2.25rem 0 0.625rem; }
h3 { font-size: 1.1875rem; margin: 1.5rem 0 0.5rem; }
h4, h5, h6 { font-size: 1.0625rem; margin: 1.25rem 0 0.5rem; }
p, ul, ol, dl, pre, blockquote { margin: 0 0 1rem; }
a { color: var(--accent); text-decoration-thickness: 1px; text-underline-offset: 0.18em; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
a:hover { color: var(--accent-strong); text-decoration-color: currentColor; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
main:focus { outline: none; }
code, pre { font-family: var(--mono); font-size: 0.875em; }
code { background: var(--sunken); border-radius: 4px; padding: 0.1em 0.3em; }
pre { background: var(--sunken); border: 1px solid var(--border); border-radius: 10px; padding: 0.875rem 1rem; overflow-x: auto; line-height: 1.5; }
pre code { background: none; padding: 0; font-size: 1em; }
blockquote { border-left: 3px solid var(--border); padding-left: 1rem; color: var(--muted); }
hr { border: 0; border-top: 1px solid var(--border); margin: 2rem 0; }
small, .meta, .hint, .empty, .summary, .snippet { color: var(--muted); }
.meta, .hint, .snippet, caption { font-size: 0.9375rem; }

.skip { position: absolute; left: 1rem; top: -4rem; z-index: 2; background: var(--surface); border: 1px solid var(--control); border-radius: 8px; padding: 0.5rem 0.875rem; }
.skip:focus { top: 1rem; }

/* Layout: a sidebar and one reading column. */
.frame { display: grid; grid-template-columns: 17rem minmax(0, 1fr); min-height: 100vh; }
main { width: 100%; max-width: 50rem; margin: 0 auto; padding: 3rem 2rem 5rem; }
.prose, .lede, .notice, .panel > p { max-width: 70ch; }
.bar { display: none; }
.sidebar {
  position: sticky; inset: auto; top: 0; display: block;
  width: auto; max-width: none; height: 100vh; max-height: none; margin: 0; padding: 2rem 1.25rem;
  overflow-y: auto; border: 0; border-right: 1px solid var(--border);
  background: var(--bg); color: inherit;
}
.brand { display: block; margin-bottom: 1.5rem; font-size: 1.25rem; color: var(--text); text-decoration: none; overflow-wrap: anywhere; }
.brand:hover { color: var(--accent-strong); }
.sidebar ul { list-style: none; margin: 0; padding: 0; }
.sidebar nav { margin-bottom: 1.5rem; }
.sidebar nav a { display: block; padding: 0.375rem 0.75rem; border-radius: 8px; color: var(--text); text-decoration: none; }
.sidebar nav a:hover { background: var(--sunken); }
.sidebar nav a[aria-current] { background: var(--sunken); font-weight: 600; }
.sections p { margin: 0 0 0.25rem; padding: 0 0.75rem; font-size: 0.875rem; color: var(--muted); }
.sections a { font-size: 0.9375rem; }
.menu { margin: 0; }

/* Forms. */
label { display: block; margin-bottom: 0.25rem; font-size: 0.875rem; color: var(--muted); }
input, select, button { font: inherit; border-radius: 8px; border: 1px solid var(--control); padding: 0.4375rem 0.75rem; background: var(--surface); color: var(--text); }
input, select { width: 100%; min-width: 0; }
button { cursor: pointer; }
button:hover { border-color: var(--accent); color: var(--accent-strong); }
.find { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 0.5rem; margin-bottom: 1.25rem; }
.find label { grid-column: 1 / -1; }
main .find button { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
main .find button:hover { background: var(--accent-strong); border-color: var(--accent-strong); color: var(--on-accent); }
.filters select { margin-bottom: 0.75rem; }
.filters button { width: 100%; margin-top: 0.25rem; }

/* Lists of topics. */
.cards { list-style: none; padding: 0; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 1.125rem 1.25rem; margin-bottom: 0.875rem; }
.card h2 { font-size: 1.25rem; margin: 0 0 0.25rem; }
.card h2 a { color: var(--text); text-decoration: none; }
.card h2 a:hover { color: var(--accent-strong); text-decoration: underline; }
.card p { margin: 0 0 0.5rem; }
.card > :last-child { margin-bottom: 0; }
.snippet { border-left: 3px solid var(--border); padding-left: 0.75rem; }
.narrowed { font-size: 0.9375rem; }
.pages { display: flex; gap: 1rem; align-items: baseline; }

/* Tags, statuses and other small marks. */
.tags { list-style: none; display: flex; flex-wrap: wrap; gap: 0.375rem; padding: 0; margin: 0.5rem 0 0; }
.tags li { max-width: 100%; }
.tags a { display: block; overflow-wrap: anywhere; padding: 0.0625rem 0.625rem; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font-size: 0.875rem; text-decoration: none; }
.tags a:hover { border-color: var(--accent); color: var(--accent-strong); }
.status, .confidence, .waiting, .priority, time { white-space: nowrap; }
.status.active, .status.stable, .confidence.high { color: var(--green); }
.status.stale, .confidence.low { color: var(--amber); }
.status.draft, .status.archived, .confidence.medium { color: var(--gray); }
.attention, .waiting, .priority.high, .confidence.unverified, .confidence.unsourced { color: var(--red); }
.confidence { display: inline-block; border: 1px solid currentColor; border-radius: 999px; padding: 0 0.5rem; font-size: 0.8125rem; line-height: 1.4; }
.priority { font-weight: 600; }
.task { font-size: 1.1em; }

/* One topic. */
.lede { font-size: 1.1875rem; line-height: 1.5; color: var(--muted); }
.facts { display: flex; flex-wrap: wrap; gap: 0.5rem 1.75rem; margin-bottom: 0.75rem; }
.facts dt { font-size: 0.8125rem; color: var(--muted); }
.facts dd { margin: 0; }
.notice { margin: 1.25rem 0 0; padding: 0.75rem 1rem; border: 1px solid var(--border); border-left: 4px solid currentColor; border-radius: 8px; background: var(--surface); }
.notice.stale { color: var(--amber); }
.notice.draft, .notice.archived { color: var(--gray); }
.prose > :first-child { margin-top: 0; }
article > .prose { margin-top: 2rem; }
.prose li { margin-bottom: 0.375rem; }
.prose sup { line-height: 0; font-size: 0.75rem; }
.prose sup a { padding: 0 0.125rem; }
.raw { white-space: pre-wrap; }
.source { display: grid; grid-template-columns: 2.25rem minmax(0, 1fr); margin-bottom: 0.375rem; overflow-wrap: anywhere; }
.source-label { color: var(--muted); }
.source:target, .question:target { background: var(--sunken); border-radius: 8px; }
.panel { margin-top: 2.5rem; padding: 1.25rem; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
.panel > h2 { margin-top: 0; }
.panel > :last-child { margin-bottom: 0; }
.questions, .plain { list-style: none; padding: 0; }
.question { padding: 0.75rem 0; border-top: 1px solid var(--border); }
.question .meta { margin-bottom: 0.25rem; }
.question .prose > :last-child { margin-bottom: 0; }
.plain li { margin-bottom: 0.375rem; }
.back { margin-bottom: 0.25rem; }
.counts { list-style: none; display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; padding: 0; }

/* Tables scroll on their own, so the page never does sideways. */
.scroll { overflow-x: auto; margin-bottom: 1rem; }
table { border-collapse: collapse; min-width: 100%; font-size: 0.9375rem; }
caption { text-align: start; color: var(--muted); padding-bottom: 0.5rem; }
th, td { padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--border); text-align: start; vertical-align: top; }
thead th { background: var(--sunken); font-weight: 600; white-space: nowrap; }
tbody th { font-weight: 400; }
td.end, th.end { text-align: end; font-variant-numeric: tabular-nums; }
td.center, th.center { text-align: center; }

/* Small screens: the sidebar waits behind a button. */
@media (max-width: 52rem) {
  .frame { display: block; min-height: 0; }
  main { padding: 1.5rem 1rem 4rem; }
  h1 { font-size: 1.75rem; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.625rem 1rem; border-bottom: 1px solid var(--border); }
  .bar .brand { margin: 0; }
  /* A link within the page would leave the menu open over it. */
  .sections { display: none; }
  .sidebar { display: none; }
  .sidebar:popover-open { display: block; position: fixed; inset: 0 auto 0 0; width: min(19rem, 85vw); height: 100%; }
  .sidebar::backdrop { background: rgb(0 0 0 / 35%); }
}
@supports not selector(:popover-open) {
  .sidebar { display: block; }
  .menu { display: none; }
}

@media (prefers-reduced-motion: no-preference) {
  a, button, .card, .tags a { transition: color 0.12s, background-color 0.12s, border-color 0.12s; }
}
@media print {
  .sidebar, .bar, .skip, .hint { display: none; }
  .frame { display: block; }
}
`.trimStart();

/** A page with a fold, in the accent color. */
export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="${LIGHT.accent}" d="M8 3h11l7 7v17a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path fill="${LIGHT.onAccent}" d="M11 14h10v2H11zm0 5h10v2H11zm0 5h6v2h-6z"/></svg>\n`;
