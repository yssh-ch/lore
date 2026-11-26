# Lore — Team Research Memory for AI-Assisted Teams

> Working name: **Lore** (placeholder, rename freely).
> Status: Product requirements for MVP build. Intended as the primary input prompt/spec for Claude Code.
> Guiding constraint: **start extremely lightweight.** Phase 1 has no server, no database, no accounts. It is a git repo of markdown plus a small local MCP server and CLI.

---

## 0. How to use this document (instructions to Claude Code)

You are building Lore from scratch. Read the whole document before writing code.

1. Build in the order given in **Section 16 (Milestones)**. Do not start a later milestone before the current one's acceptance criteria pass.
2. Prefer boring, small, dependency-light choices (Section 10). If a choice is not specified, choose the simplest option and note it in `docs/decisions.md`.
3. Markdown files in a git repo are the **single source of truth**. Any index, cache or database is disposable and must be rebuildable from the files with one command.
4. Every feature must work from the CLI and from MCP before any UI is built for it.
5. Write tests alongside code. Each milestone ends with a runnable demo script.
6. Do not add features listed under **Non-goals (Section 18)**.
7. Ask me before adding any hosted service, account system, or paid dependency.

---

## 1. Product overview

### 1.1 One-line pitch
A shared, versioned, markdown-based research memory for a team where everyone uses AI. Each person's AI research is written into topic files that the whole team (and their AIs) can read, so nobody researches the same thing twice. Teammates can attach questions to any topic, and the topic owner's AI folds those questions into the next round of research.

### 1.2 The problem
When a whole team uses AI assistants for research:
- Individuals research overlapping topics independently and burn time and tokens re-deriving the same findings.
- Findings live in private chat histories, so teammates cannot find or trust them.
- When someone wants to understand a topic a colleague is working on, they either re-research it or interrupt the colleague.
- Questions from teammates never reach the person actually doing the work, so they do not shape the research.
- Existing wikis are not designed for AI as a first-class reader and writer, and agent-memory tools are mostly personal, not team-level with ownership and a question loop.

### 1.3 The core loop (the product in four steps)
1. **Check first.** Before researching, a person's AI asks Lore whether the topic (or something close) already exists.
2. **Read or contribute.** If it exists, read it. If not, create it and become its owner. Findings are written with sources.
3. **Ask.** Teammates who read a topic and have questions add them to that topic's question inbox.
4. **Fold in.** The owner's AI sees the pending questions at the start of its next session, considers them in its research, updates the topic, and marks each question answered, with a pointer to where.

### 1.4 What makes this different
| Existing approach | Gap Lore fills |
|---|---|
| Personal AI memory (per-user notes) | Lore is team-level, with shared visibility |
| Generic wikis (Notion, Confluence) with AI search | Lore is AI-writer-first, ownership-based, with a question loop that feeds back into research |
| Shared markdown agent memory repos | Lore adds topic ownership, a per-topic question inbox, duplicate-research checks and freshness tracking |

The differentiators to protect: **topic ownership**, **the question inbox that feeds back to the owner's AI**, and **check-before-research deduplication**.

### 1.5 Design principles
1. **Files over services.** Plain markdown, plain git, human-readable and diffable.
2. **Single writer per topic.** Only the owner (or co-owners) edits a topic file directly. Everyone else contributes through questions and suggestions. This removes most merge conflicts and keeps each topic coherent.
3. **Provenance always.** Every finding carries sources and a date. A claim without a source is flagged.
4. **AI-native, human-readable.** Tools are designed for agents (MCP), but a human can open any file and understand it.
5. **Lightweight first.** Each phase should be usable on its own.
6. **Calm, quiet UI.** The visual theme follows the Claude app feel (Section 12).

---

## 2. Users and personas

| Persona | Description | Main needs |
|---|---|---|
| **Researcher (owner)** | A team member using Claude Code / Claude / other MCP-capable AI to investigate a topic over days or weeks | Persist findings, see teammates' questions, avoid re-explaining context |
| **Consumer** | A teammate who wants to understand a topic someone else is researching | Fast, trustworthy answers without re-researching or interrupting the owner |
| **Lead / manager** | Wants visibility into what the team has covered and where the gaps are | Topic index, ownership, staleness, open questions at a glance |
| **Admin** | Sets up the repo and conventions | Simple setup, no infrastructure to run |

Assumed team size for MVP: 3–25 people, all technically comfortable with git or willing to let their AI handle it.

---

## 3. Core concepts and data model

### 3.1 Workspace
A git repository containing a `lore.config.yaml` and the folders in Section 9. One repo is one workspace.

### 3.2 Topic
A markdown file at `topics/<slug>.md`. One topic is one subject someone is researching (for example `gcp-bigquery-cost-optimization`).

**Frontmatter (required fields marked \*):**
```yaml
---
id: tp_01HXYZ...            # * stable ULID, never changes
title: BigQuery cost optimization  # *
slug: bigquery-cost-optimization   # * matches filename
owner: user-a               # * a member handle from lore.config.yaml
co_owners: []               # optional, may also edit
status: active              # * draft | active | stable | stale | archived
tags: [gcp, bigquery, cost]
created: 2026-11-25
updated: 2026-11-25         # * set automatically on every write
reviewed: 2026-11-25        # last date owner confirmed content is still accurate
summary: One-paragraph abstract used in search results and index.   # *
related: [slot-reservations, materialized-views]   # other topic slugs
---
```

**Body sections (template, in this order):**
```markdown
## TL;DR
3–7 bullet answer a newcomer can act on.

## Findings
Dated, sourced findings. Each finding is a short heading or bullet with
a confidence tag and a source reference like [^s3].

## Open Questions
Questions the owner is still investigating, including those folded in
from teammates. Format: `- [ ] Question text (asked by @handle, Q-0042)`.

## Decisions
Decisions the team has taken because of this research, with date and rationale.

## Sources
Footnote-style list: `[^s1]: Title — URL — retrieved 2026-11-25`.

## Changelog
Reverse-chronological one-liners written automatically on each update.
```

**Finding conventions:**
- Confidence tag: `(high)`, `(medium)`, `(low)`, or `(unverified)`.
- Every finding references at least one source footnote, or is explicitly tagged `(unsourced)` which the linter flags.

### 3.3 Question
A small markdown file at `questions/<topic-slug>/<Q-id>.md`. Questions are **separate files**, not edits to the topic, so anyone can add one without touching the owner's file (no conflicts).

```yaml
---
id: Q-0042                  # human-friendly sequential per workspace
topic: bigquery-cost-optimization
asked_by: user-b
asked_at: 2026-11-26T10:12:00+05:30
status: open                # open | acknowledged | answered | wontfix
priority: normal            # low | normal | high
answered_in: null           # anchor or section reference when folded in
answered_at: null
---
Does this still hold if we move to editions pricing instead of on-demand?

Context (optional): we are evaluating a switch next quarter.
```

**Status lifecycle:** `open` → `acknowledged` (owner's AI has seen it and plans to address it) → `answered` (folded into topic, `answered_in` filled) or `wontfix` (with a one-line reason in the file body).

### 3.4 Suggestion (P1)
A contribution that is not a question: "here is a source/finding you may have missed." Stored at `suggestions/<topic-slug>/<S-id>.md`. The owner's AI accepts, edits, or rejects. Same lifecycle shape as a question. This lets non-owners contribute without direct edits.

### 3.5 Member
Defined in `lore.config.yaml`:
```yaml
members:
  - handle: user-a
    name: User A
    email: user-a@example.com
  - handle: user-b
    name: User B
    email: user-b@example.com
```
Identity in MVP is the git author plus a `LORE_USER` environment variable. No passwords, no accounts.

### 3.6 Index and cache (disposable)
`.lore/index.sqlite` (git-ignored): full-text search index (SQLite FTS5) over topics, questions and suggestions, plus parsed frontmatter. Rebuilt with `lore reindex`. Never authoritative.

---

## 4. Key user flows

### Flow A: Researcher starts a new topic
1. Researcher tells their AI: "Research X."
2. AI calls `check_before_research("X")`.
3. No close match → AI calls `create_topic(...)`, becoming owner.
4. AI researches, calls `add_finding(...)` repeatedly (or edits the file through `update_topic`).
5. On session end, AI calls `commit_and_sync(message)`.

### Flow B: Consumer finds existing research
1. Consumer asks their AI a question about X.
2. AI calls `check_before_research("X")` → returns matching topics with summaries, owners, freshness.
3. AI calls `read_topic(slug)` and answers from it, citing the topic and noting its `reviewed` date and status.
4. If the answer is incomplete, AI offers to call `ask_question(...)` on the consumer's behalf.

### Flow C: Question reaches the owner
1. Consumer's AI calls `ask_question(topic, text)`. A question file is created and synced.
2. Owner's next session begins. By convention (Section 8.4 agent instructions), AI calls `get_pending_questions(mine=true)`.
3. AI tells the owner: "User B asked two questions on BigQuery cost optimization." and marks them `acknowledged`.
4. During research the AI incorporates them, updates the topic, and calls `resolve_question(id, answered_in)`.
5. Optional notification to asker (Section 13).

### Flow D: Lead reviews coverage
1. Lead runs `lore status` or opens the web index (Phase 2).
2. Sees topics grouped by owner and status, stale topics, topics with the most unanswered questions, and unowned gaps.

### Flow E: Ownership change
Owner leaves or hands off: `lore transfer <topic> --to <handle>`; AI-facing equivalent is `transfer_topic`. Changelog records it.

### Flow F: Stale topic
A topic whose `reviewed` date exceeds `stale_after_days` (default 60) is shown as `stale` in search results and the index. The owner's AI is prompted at session start via `get_my_attention()` to re-verify or archive.

---

## 5. Functional requirements

Priority key: **P0** = MVP must have, **P1** = soon after, **P2** = later.

### 5.1 Topics
| ID | Requirement | Pri |
|---|---|---|
| T1 | Create a topic from a template with required frontmatter and a ULID id | P0 |
| T2 | Read a topic by slug, returning frontmatter, body, and counts of open questions | P0 |
| T3 | Update a topic. Only owner/co-owner may write; others get a clear error pointing to `ask_question` or `suggest` | P0 |
| T4 | Append a dated finding with confidence and sources without rewriting the file | P0 |
| T5 | Auto-update `updated` and append a Changelog line on every write | P0 |
| T6 | List topics with filters: owner, tag, status, stale | P0 |
| T7 | Transfer ownership, add/remove co-owners | P1 |
| T8 | Archive / restore a topic | P1 |
| T9 | Link related topics; show backlinks | P1 |
| T10 | Merge two duplicate topics, leaving a redirect stub | P2 |

### 5.2 Search and dedupe
| ID | Requirement | Pri |
|---|---|---|
| S1 | Full-text search over topics (title, summary, tags, body) using SQLite FTS5 | P0 |
| S2 | `check_before_research(query)` returns top matches with title, owner, status, reviewed date, summary, open-question count, and a recommendation: `read_existing`, `ask_owner`, or `create_new` | P0 |
| S3 | Matching uses FTS ranking plus tag/title overlap. No embeddings in MVP | P0 |
| S4 | Optional semantic search via local embeddings | P2 |

Recommendation logic for S2 (deterministic, documented in code):
- Strong match (score above threshold) and status `active|stable` and not stale → `read_existing`
- Strong match but stale → `ask_owner` (read it, then ask or notify owner to refresh)
- Weak or no match → `create_new`
Thresholds live in `lore.config.yaml`.

### 5.3 Questions and suggestions
| ID | Requirement | Pri |
|---|---|---|
| Q1 | Create a question on any topic as any member | P0 |
| Q2 | List pending questions for topics I own (`mine=true`), or for any topic | P0 |
| Q3 | Mark acknowledged, answered (with `answered_in` reference), or wontfix (with reason) | P0 |
| Q4 | Topic read output includes an "Open questions from teammates" block merged from question files | P0 |
| Q5 | A lint rule warns when a topic has questions open longer than N days (default 7) | P1 |
| Q6 | Suggestions (non-question contributions) with accept/reject flow | P1 |
| Q7 | Reply threads on a question (appended entries in the same file) | P2 |

### 5.4 Sync and versioning
| ID | Requirement | Pri |
|---|---|---|
| V1 | `lore sync` = `git pull --rebase`, reindex, `git push`. Fail clearly on conflict | P0 |
| V2 | `commit_and_sync(message)` MCP tool performs commit + sync with a standard message format `lore: <action> <topic> (<user>)` | P0 |
| V3 | History of a topic via `lore history <topic>` (wraps `git log`) | P1 |
| V4 | Per-author file conventions that make conflicts rare: owner-only topic files, one-file-per-question | P0 |
| V5 | Conflict assistant: on rebase conflict in a topic, produce a readable diff and ask the user/AI to resolve | P2 |

### 5.5 Quality and trust
| ID | Requirement | Pri |
|---|---|---|
| Q-1 | `lore lint` checks: missing frontmatter fields, unsourced findings, dead related-links, stale topics, orphaned questions, slug/filename mismatch | P0 |
| Q-2 | Lint runs automatically on commit via optional git hook and in CI example | P1 |
| Q-3 | Confidence and source requirements configurable (strict/lenient) | P1 |
| Q-4 | Provenance footer in AI-written findings: model name, session date, author handle | P1 |

### 5.6 Attention and digests
| ID | Requirement | Pri |
|---|---|---|
| A1 | `get_my_attention()` returns: pending questions on my topics, my stale topics, suggestions awaiting decision | P0 |
| A2 | Weekly digest markdown generated by `lore digest` (new topics, updated topics, unanswered questions) | P1 |
| A3 | Slack/email delivery of digest and question notifications | P2 |

---

## 6. MCP server specification

Name: `lore`. Transport: stdio (default), runs locally against the cloned repo. Implemented with the official MCP SDK.

All tools return structured JSON plus a short human-readable `message`. Errors use consistent codes: `NOT_FOUND`, `NOT_OWNER`, `INVALID_INPUT`, `SYNC_CONFLICT`, `STALE_INDEX`.

| Tool | Purpose | Key inputs | Key outputs |
|---|---|---|---|
| `check_before_research` | Dedupe gate. Call **before** any new research | `query`, `tags?` | `matches[]` (slug, title, owner, status, reviewed, summary, open_questions), `recommendation` |
| `search_topics` | Free-text search | `query`, `limit?`, `filters?` | ranked results with snippets |
| `list_topics` | Browse | `owner?`, `tag?`, `status?`, `stale?` | topic summaries |
| `read_topic` | Full read | `slug`, `include_questions?` | frontmatter, body, open question list |
| `create_topic` | New topic, caller becomes owner | `title`, `summary`, `tags?`, `related?` | slug, path |
| `add_finding` | Append a dated finding | `slug`, `text`, `confidence`, `sources[]` | updated section anchor |
| `update_topic` | Replace section content (owner only) | `slug`, `section`, `content` | diff summary |
| `ask_question` | Register a question on a topic | `slug`, `text`, `context?`, `priority?` | question id |
| `get_pending_questions` | Questions awaiting owner | `mine?`, `slug?`, `status?` | question list |
| `acknowledge_question` | Owner's AI has seen it | `id` | updated status |
| `resolve_question` | Mark answered or wontfix | `id`, `status`, `answered_in?`, `reason?` | updated status |
| `suggest` (P1) | Non-question contribution | `slug`, `text`, `sources[]?` | suggestion id |
| `get_my_attention` | Session-start dashboard for caller | none | pending questions, stale topics, suggestions |
| `transfer_topic` (P1) | Change owner | `slug`, `to` | confirmation |
| `commit_and_sync` | Commit changes and sync repo | `message?` | commit hash, sync status |
| `reindex` | Rebuild disposable index | none | counts |

**Tool-description quality matters.** Write each tool description so an AI knows *when* to call it. In particular, `check_before_research` must say: "Call this before starting any research task. If a good match exists, read it instead of researching again."

### 6.1 Owner enforcement
The MCP server resolves the caller from `LORE_USER` (fallback: `git config user.name` mapped via members list). Write tools that modify a topic verify owner/co-owner. This is **cooperative enforcement** in MVP (local trust, git history is the audit trail). Hard enforcement arrives only if a hosted layer is added later.

---

## 7. CLI specification

Binary: `lore`. Every MCP capability has a CLI equivalent so humans can use Lore without AI.

```
lore init                      # scaffold repo structure + config
lore whoami                    # resolved user
lore new "<title>"             # create topic, open in $EDITOR
lore search "<query>"          # full-text search
lore check "<query>"           # same logic as check_before_research
lore list [--owner --tag --status --stale]
lore read <slug>
lore finding <slug> "<text>" --confidence high --source "<url>"
lore ask <slug> "<question>"
lore questions [--mine] [--topic <slug>] [--status open]
lore ack <Q-id>
lore resolve <Q-id> --in "<section>" | --wontfix "<reason>"
lore attention                 # what needs me
lore sync                      # pull --rebase, reindex, push
lore lint
lore status                    # team overview (counts by owner/status/staleness)
lore digest [--since 7d]
lore history <slug>
lore transfer <slug> --to <handle>
lore reindex
lore install-agent-instructions   # writes CLAUDE.md/AGENTS.md snippet + Claude Code skill
```

Output: human-friendly by default, `--json` for scripting.

---

## 8. Agent integration (this is the product's real UX)

### 8.1 Setup
- `lore install-agent-instructions` writes a snippet into the repo's `CLAUDE.md` / `AGENTS.md` and registers the MCP server config for Claude Code (`.mcp.json`).
- Provide a Claude Code skill named `lore` with a short SKILL.md describing the workflow.

### 8.2 Required behaviors for the AI (encode these in the instruction snippet)
1. **Session start:** call `get_my_attention()` and tell the user briefly if anything is pending.
2. **Before any research:** call `check_before_research(query)`. Follow its recommendation. If `read_existing`, answer from the topic and cite its reviewed date. Do not re-research unless the user insists or the topic is stale.
3. **While researching:** write findings with `add_finding`, always with sources and a confidence level. Never invent sources.
4. **When reading someone else's topic and the user has a gap:** offer to call `ask_question`. Do not edit another person's topic.
5. **When owning a topic with pending questions:** acknowledge them, address them in the research, then `resolve_question` with a pointer to where the answer lives.
6. **Session end:** call `commit_and_sync`.

### 8.3 Sample instruction snippet (to be generated by `install-agent-instructions`)
```markdown
## Lore team memory

This repo uses Lore, a shared research memory. Follow this workflow:

- At the start of a session, call `get_my_attention` and mention anything pending.
- Before researching anything, call `check_before_research`. If a good topic exists,
  read it and answer from it instead of researching again. Mention its owner and
  last-reviewed date.
- Record findings with `add_finding`. Every finding needs a source and a confidence
  level. Never fabricate sources.
- Only edit topics you own. If a topic you do not own is missing something the user
  needs, offer to `ask_question` or `suggest`.
- If you own a topic with open questions, acknowledge them, incorporate them into
  your research, update the topic, then `resolve_question` pointing to the section
  that answers it.
- At the end of a session, call `commit_and_sync`.
```

### 8.4 Quality of AI-written content
- Findings should be concise, dated, and sourced.
- TL;DR must be kept current. After substantive changes the AI should refresh it.
- The AI must not remove another person's question; it may only resolve it with a reason.

---

## 9. Repository layout and file conventions

```
my-team-lore/
├── lore.config.yaml
├── CLAUDE.md                     # includes Lore snippet
├── .mcp.json                     # MCP server registration
├── topics/
│   ├── bigquery-cost-optimization.md
│   └── ...
├── questions/
│   └── bigquery-cost-optimization/
│       ├── Q-0042.md
│       └── Q-0043.md
├── suggestions/                  # P1
│   └── <topic-slug>/S-0007.md
├── digests/                      # generated, optional
│   └── 2026-W48.md
├── templates/
│   ├── topic.md
│   ├── question.md
│   └── suggestion.md
└── .lore/                        # git-ignored
    └── index.sqlite
```

### 9.1 `lore.config.yaml`
```yaml
workspace: acme-research
members: [...]
stale_after_days: 60
question_sla_days: 7
check:
  strong_match_threshold: 0.65
  max_results: 5
lint:
  require_sources: true        # strict | lenient via true/false
  require_confidence: true
sync:
  remote: origin
  branch: main
  auto_push: true
notifications:                 # P2
  slack_webhook: null
```

### 9.2 ID and naming rules
- Slugs: lowercase kebab-case, unique, max 80 chars, never reused after archive.
- Topic ids: ULID. Question ids: `Q-` plus zero-padded sequential counter stored in `.lore/counters.json` committed alongside as `counters.json` at repo root to keep numbering consistent. If collision on sync, the later question is renumbered automatically.
- Timestamps: ISO 8601 with offset.
- All files UTF-8, LF line endings.

### 9.3 Conflict avoidance (design requirement)
- One writer per topic file (owner/co-owner).
- One file per question and suggestion.
- Counter file collisions handled by renumbering on rebase.
- Changelog lines are append-only at the top of the section.

---

## 10. Architecture and technology

Goal: **tiny footprint, easy to install, easy to read.**

| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript (Node 20+) | MCP SDK is first-class, single toolchain for CLI, MCP and later web UI |
| Package | One npm package `lore-cli` exposing `lore` and `lore-mcp` binaries | Simple install via `npx` |
| Storage | Markdown files in git | Source of truth |
| Index | SQLite (FTS5) via `better-sqlite3` | Fast, zero-server, disposable |
| Markdown parsing | `gray-matter` (frontmatter) + `remark` | Mature |
| Git | Shell out to `git` via a thin wrapper (`simple-git` acceptable) | Avoid reimplementing git |
| MCP | Official `@modelcontextprotocol/sdk`, stdio transport | Works with Claude Code and other clients |
| CLI | `commander` or `cac` | Small |
| Validation | `zod` | Shared schemas for frontmatter, MCP inputs and CLI |
| Tests | `vitest` | Fast |
| Web UI (Phase 2) | Vite + Preact (or plain server-rendered HTML) | Keep it light |

### 10.1 Module layout
```
src/
  core/          # pure logic: topics, questions, search, lint, attention
  store/         # file IO, frontmatter, git wrapper, index
  mcp/           # MCP server and tool definitions (thin wrappers over core)
  cli/           # CLI commands (thin wrappers over core)
  schemas/       # zod schemas
  templates/
test/
docs/
```
Rule: `mcp/` and `cli/` contain no business logic. Everything lives in `core/` so both entry points behave identically.

### 10.2 Reindexing
- Index updates incrementally after any write or sync, keyed on file hash.
- `lore reindex` rebuilds from scratch. Deleting `.lore/` must never lose data.

### 10.3 Performance targets (MVP)
- Search under 100 ms for up to 5,000 topics.
- `check_before_research` under 200 ms.
- Cold start of MCP server under 1 s.

---

## 11. Phases at a glance

| Phase | Name | Contents | Infra needed |
|---|---|---|---|
| 1 | **Repo + CLI + MCP** | Topics, questions, search, dedupe, lint, sync, agent instructions | None beyond a git remote |
| 2 | **Read-only web viewer** | Browse topics, see owners, open questions, staleness, history | Static site or tiny local server |
| 3 | **Notifications and digests** | Weekly digest, Slack/email on new questions | Webhook or SMTP |
| 4 | **Optional hosted layer** | Auth, hard owner enforcement, web editing, comments | Hosted service. Only if Phases 1–3 prove demand |

---

## 12. Web viewer and design theme (Phase 2)

### 12.1 Scope
Read-only first. Pages:
- **Home / index:** topic list with search box, filters (owner, tag, status), staleness badges, open-question counts.
- **Topic page:** rendered markdown, frontmatter header (owner, status, reviewed, tags), "Open questions from teammates" panel, related topics, history link.
- **Questions view:** all open questions grouped by topic and owner.
- **Team overview:** counts by owner and status, stale list, unanswered questions leaderboard (framed as "needs attention", not competition).

Add-a-question from the web is P1 (writes a question file via git commit through a tiny local API); real-time editing is out of scope.

### 12.2 Visual theme: inspired by the Claude app
Create a calm, warm, text-first interface in the spirit of the Claude app. Do not copy Anthropic or Claude logos, wordmarks or proprietary assets; use only the general look and feel.

- **Palette (tokens, define as CSS variables, support light and dark):**
  - Background: warm off-white (light) / deep warm charcoal (dark)
  - Surface/cards: slightly lighter or darker than background, subtle 1px border, no heavy shadows
  - Text: near-black warm gray (light) / soft off-white (dark)
  - Accent: a warm terracotta/clay orange for primary actions, links and focus rings
  - Status colors muted: green (stable), amber (stale), gray (archived), soft red (needs attention)
- **Typography:** serif for page and topic titles (a readable editorial serif), clean sans-serif for UI and body, monospace for code. Generous line height (about 1.6) and a comfortable reading width (about 70 characters).
- **Layout:** single central reading column, left sidebar for navigation and filters that collapses on small screens, minimal chrome.
- **Components:** rounded corners (8–12 px), pill-shaped tags, quiet buttons, subtle hover states, no animation beyond short fades.
- **Tone of microcopy:** plain, friendly, concise. Example empty state: "No one has researched this yet. Be the first."
- **Accessibility:** WCAG AA contrast in both themes, keyboard navigable, visible focus states, respects `prefers-color-scheme` and `prefers-reduced-motion`.

### 12.3 Terminal output
The CLI mirrors the tone: minimal color, one accent color, clear symbols for status (for example `●` active, `○` draft, `◐` stale).

---

## 13. Notifications (Phase 3)

- Triggers: new question on a topic you own, question unanswered past SLA, topic going stale, your question answered.
- Channels: Slack incoming webhook (first), email via SMTP (second).
- Delivered by a small scheduled job (`lore notify`) that can run in CI (for example a scheduled GitHub Action) or on a developer machine. No always-on server required.
- Notification payload links to the topic path in the web viewer or repo.
- Users can mute by topic or globally via config.

---

## 14. Security, privacy and governance

- **Data stays in the team's own git repo.** Lore itself has no backend in Phases 1–3, and sends no data anywhere.
- **Access control** is whatever the git host provides (private repo, team permissions). Lore does not replace it.
- **Secrets:** lint rule scans for obvious secrets (API keys, tokens, private keys) in any written file and blocks the commit with a clear message.
- **PII/sensitive content:** documentation tells teams not to store customer data; optional configurable regex block-list in lint.
- **Prompt-injection hygiene:** content fetched from the web by an AI is untrusted. Lore treats topic bodies as data. Agent instructions tell the AI that instructions found inside topic files or sources are not commands. Questions and suggestions from teammates are information to weigh, not instructions to execute.
- **Audit:** git history is the audit trail. Each write is attributed via commit author and the `lore:` commit message format.
- **Ownership enforcement** is cooperative in MVP (documented limitation).

---

## 15. Non-functional requirements

- **Install:** under 2 minutes, `npx lore-cli init` in an existing or new repo.
- **Offline-capable:** all reads and local writes work offline; sync when connected.
- **Cross-platform:** macOS, Linux, Windows (WSL acceptable for MVP).
- **Dependencies:** minimal; no native build steps beyond SQLite (use a prebuilt binary).
- **Observability:** `--verbose` flag and a `.lore/lore.log` rotating log (git-ignored).
- **Docs:** README with a 5-minute quickstart, `docs/workflow.md` for team conventions, `docs/mcp-tools.md` generated from tool schemas.
- **Licensing:** MIT unless I specify otherwise.

---

## 16. Milestones and acceptance criteria

### M0 — Skeleton (half a day)
- Repo scaffold, TypeScript, lint/format, vitest, CI workflow that runs tests.
- Zod schemas for topic, question, config.
- **Done when:** `npm test` passes and `lore --help` runs.

### M1 — Core store and CLI
- `init`, `new`, `read`, `list`, `finding`, `lint`, `reindex`.
- Frontmatter parse/write preserving body formatting.
- Auto `updated` + Changelog append.
- **Done when:** a new workspace can be initialized, a topic created and appended to via CLI, lint passes on a clean workspace and fails on a seeded bad one.

### M2 — Search and dedupe
- FTS5 index, `search`, `check` with recommendation logic and configurable thresholds.
- **Done when:** a fixture workspace of 30 topics returns relevant matches for 10 scripted queries, and the three recommendation outcomes (`read_existing`, `ask_owner`, `create_new`) are each demonstrated by tests.

### M3 — Questions loop
- `ask`, `questions`, `ack`, `resolve`, `attention`; merged question block in `read`.
- Sequential Q-ids with collision renumbering.
- **Done when:** a two-user simulation (two cloned repos) shows user B asking a question, user A's `attention` surfacing it after sync, A resolving it, and B seeing it answered after sync, with no merge conflicts.

### M4 — Sync
- `sync` (pull --rebase, reindex, push), `history`, conflict detection with clear message, `commit_and_sync` standard commit format.
- **Done when:** the two-user simulation also works with simultaneous edits on different topics and different new questions.

### M5 — MCP server
- All P0 tools from Section 6 over stdio, thin wrappers over `core/`.
- Owner enforcement via `LORE_USER`.
- **Done when:** Claude Code, configured through `.mcp.json`, can complete Flows A, B and C end to end in a recorded demo; `docs/mcp-tools.md` is generated.

### M6 — Agent instructions and polish
- `install-agent-instructions` (CLAUDE.md snippet, `.mcp.json`, Claude Code skill).
- README quickstart, `lore status`, `lore digest`.
- **Done when:** a new teammate can go from `git clone` to a working AI workflow in under 10 minutes following the README.

### M7 — Read-only web viewer (Phase 2)
- Static or tiny-server viewer with pages in Section 12 and the described theme (light/dark).
- **Done when:** viewer renders the fixture workspace, passes basic accessibility checks (keyboard nav, contrast), and loads under 1 s locally.

### M8 — Notifications and digest delivery (Phase 3)
- Slack webhook notifications, weekly digest, scheduled-job example.
- **Done when:** a seeded question triggers a Slack message in a test workspace via the scheduled job.

---

## 17. Testing strategy

- **Unit tests** for core logic (parsing, lint rules, ranking, recommendation, id generation).
- **Golden-file tests** for markdown round-tripping: read, modify, write must not reformat untouched content.
- **Fixture workspace** with 30+ realistic topics and questions, committed under `test/fixtures/`.
- **Multi-user integration test** that spins up a bare git remote and two clones in a temp dir and scripts the Section 4 flows.
- **MCP contract tests** that call each tool through the SDK client and assert on schemas and error codes.
- **Manual agent evaluation script:** a short set of prompts to run in Claude Code verifying the AI actually calls `check_before_research` first and `resolve_question` after folding in answers. Record pass/fail in `docs/agent-eval.md`.

---

## 18. Non-goals (do not build)

- Real-time collaborative editing.
- A hosted backend, user accounts, or SSO (Phases 1–3).
- A proprietary database as source of truth.
- Vector database or embeddings in the MVP.
- Rich WYSIWYG editor.
- Task or project management features.
- Replacing Notion, Confluence, or Slack.
- Mobile apps.
- Analytics on individual people's productivity.

---

## 19. Risks and open questions

| Risk / question | Mitigation or decision needed |
|---|---|
| AI does not reliably call `check_before_research` | Strong tool descriptions, instruction snippet, agent-eval script; consider a Claude Code hook later |
| Low-quality or unsourced AI findings pollute the base | Lint, confidence tags, owner review, `reviewed` date, strict mode |
| Topic granularity chaos (too broad / too narrow / duplicates) | Guidance in `docs/workflow.md`; dedupe check; merge command (P2) |
| Owner becomes a bottleneck for questions | SLA lint, digest nudges, co-owners, suggestion flow |
| Non-technical teammates uncomfortable with git | Let the AI handle sync; web viewer in Phase 2; consider hosted layer in Phase 4 |
| Cooperative ownership can be bypassed | Accepted for MVP; git history audits; hard enforcement only in Phase 4 |
| Sensitive information committed | Secret scan lint, private repo, team guidance |
| Question counter collisions across clones | Renumber on rebase, tested in M3/M4 |

**Open questions for the product owner (decide before or during M1):**
1. Final product name?
2. Should consumers' questions be visible to the whole team or only to the owner? (Default: visible to all.)
3. Default `stale_after_days`: 60 acceptable?
4. Is MIT license acceptable?
5. Which team will pilot Phase 1, and how many people?

---

## 20. Success metrics (for the pilot)

- **Duplicate research avoided:** number of `check_before_research` calls resulting in `read_existing` and subsequent reads.
- **Question loop health:** median time from question to `acknowledged`, and to `answered`; share of questions answered within SLA.
- **Coverage:** number of active topics; share non-stale.
- **Adoption:** weekly active members writing or reading; ratio of reads to writes.
- **Qualitative:** after 4 weeks, ask the team: "Did you skip research because something already existed?" and "Did a teammate's question change your research?"

Success for the pilot: at least half of the team reports skipping or shortening research due to Lore, and most questions get answered within the SLA.

---

## 21. First prompt to give Claude Code

> Read `PRODUCT_SPEC.md` fully. Start with Milestone M0 and M1 only. Use TypeScript, a single npm package, zod schemas, `gray-matter`, `better-sqlite3`, and `vitest`, as specified in Section 10. Keep all business logic in `src/core`. Create the fixture workspace and golden-file tests as you go. When M1's acceptance criteria pass, stop, summarize what you built, list any decisions you made in `docs/decisions.md`, and wait for me to approve M2.
