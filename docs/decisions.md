# Decisions

Choices made while building Lore where `PRODUCT_SPEC.md` left room, and places
where it needs a ruling. Newest milestone last.

## Needs your decision

M8 is the last milestone of the spec. Until you decide, the code follows the default shown.

| # | Question | Default in the code |
|---|---|---|
| 1 | **Package name.** `lore-cli` is taken on npm by an unrelated package (0.13.2, last published 2022). `npx lore-cli init`, as in spec 7 and 15, would run that package. | Name kept, package marked `private` so it cannot be published by accident. Nothing in the docs says to run `npx lore-cli`. |
| 2 | **Node floor.** The spec says Node 20+, which reached end of life in April 2026. Current `better-sqlite3` (13) needs Node 22 and ships its binaries inside the package. Version 12, used here, downloads its binary in an install script, and npm 11 already warns about unapproved install scripts. Raising the floor to 22 would remove that risk. | Node 20+, with the newest majors that support it. |
| 3 | **Tools with no counterpart.** `transfer` is in no milestone. `review_topic` and `lore update` were added in M5, so every MCP tool has a command. M7 and M8 added `get_team_status`, `get_topic_history` and `get_digest`, because rule 4 wants a feature in the CLI and MCP before any UI is built for it. `init`, `whoami`, `lint` and `install-agent-instructions` are commands only, as in Sections 6 and 7, and so is `notify`, on purpose (see M8). | `transfer` is not built; it is P1. Four tools beyond Section 6: those three and `review_topic`. |
| 4 | **Drafts and archived topics in `check`.** The spec gives `ask_owner` only for stale topics and does not say what a strong match that is a draft or archived should return. | `ask_owner` for both: the work exists, but its owner should say whether to rely on it. |
| 5 | **Withdrawing a question.** The spec has only the owner's side resolving questions. | Only owners and co-owners can close one, not the person who asked. |
| 6 | **What `lore sync` commits.** Spec 5.4 defines it as pull, reindex and push, and gives committing to the MCP tool `commit_and_sync`. Without a commit, sync would refuse whenever there is new work. | `lore sync` is the CLI side of `commit_and_sync`: it commits Lore's own files first, and only those. |
| 7 | **MCP SDK package.** The spec names `@modelcontextprotocol/sdk`. That package is now the maintenance line, with updates promised only until about January 2027, and it installs 91 packages. The same official SDK continues as `@modelcontextprotocol/server`, which installs 3. | `@modelcontextprotocol/server` 2.x. Only `src/mcp/server.ts` and `main.ts` would change to go back. |
| 8 | **Session start.** Spec 8.2 says to call `get_my_attention` at the start and `commit_and_sync` at the end. Questions asked since the last sync would then show up one session late. | The server, the instruction snippet and the skill tell AIs to sync at the start as well. |
| 9 | **Who can open the viewer.** M7's viewer runs on each person's computer, on their own clone. People without a clone cannot see it, and Section 19 hopes the viewer helps those who do not use git. Reaching them means putting pages on a server, which rule 7 says to ask about first. | Local only. |

Spec section 19 asks for these before or during M1. The defaults are in use:
product name **Lore**; questions **visible to the whole team**;
`stale_after_days` **60**; **MIT** license; pilot team **not needed yet**.

## M0: skeleton

- **TypeScript compiled with plain `tsc`, ESM, no bundler.** Templates are
  TypeScript strings, so the build has no copy step.
- **Biome for lint and format.** One dev dependency instead of three. It is
  limited to code files on purpose; it must never reformat markdown.
- **`commander`** for the CLI (the spec allowed `commander` or `cac`).
- **`yaml` was added** beyond the Section 10 list. `gray-matter`'s bundled
  parser turns `2026-11-25` into a date object and gives no positions. `yaml`
  keeps dates as text, reads the config, and reports where each value sits, so
  one value can be replaced without rewriting the rest.
- **Versions** are the newest majors that support Node 20: `better-sqlite3` 12,
  `commander` 14, `vitest` 4. CI runs Node 20, 22 and 24.
- **`lore-mcp` is not exposed yet**, because M5 creates it.

## M1: files

- **Files are never re-serialized.** `remark` and `yaml` only find positions;
  edits are spliced into the original text. Untouched content stays identical
  byte for byte, which the golden and round-trip tests check on every fixture.
- **LF and UTF-8.** CRLF and a byte order mark are normalized when a file is
  next written (spec 9.2). Files that are not UTF-8 are reported, not rewritten.
- **gray-matter's JavaScript engine is disabled.** By default it evaluates any
  file that starts with `---js`. Topics are shared, so one teammate's file would
  run code on everyone who lists topics. Only a bare `---` opens frontmatter.
- **Broken frontmatter never hides a topic.** `list` and `read` show it with
  fallbacks and a note; `lint` explains it; `finding` refuses until it is fixed,
  because ownership cannot be verified.
- **A question with an unreadable status counts as open**, so a teammate's
  question is not lost to a typo.
- **Unknown frontmatter and config keys are allowed and preserved.**

## M1: topics and findings

- **New topics start as `active`.** M2 recommends reading only `active` or
  `stable` topics, and nothing in the spec moves a topic out of `draft`.
- **`summary` may be left empty in `lore new`**, since the spec's signature is
  `lore new "<title>"`. The command warns and `lint` fails until it is filled in.
- **Slugs come from the title.** A title with no Latin letters or digits is
  refused. A taken slug is refused with the existing topic's owner, not given a
  `-2` suffix, because the point is to read what exists.
- **Finding format:** `- **2026-11-25** (high) Text. [^s1]`, added at the end of
  the Findings list and using that list's bullet style.
- **Findings go before any sub-heading** in the section, so a new one never ends
  up inside someone's `### Pricing` group. The owner can move it.
- **Sources** are a URL, `Title — URL`, or plain text such as "Vendor call,
  2026-11-20". A source already listed is reused rather than duplicated.
- **A finding without a source is accepted and tagged `(unsourced)`**, with a
  warning. The spec says unsourced claims are flagged, not refused.
- **`--confidence` is required**, matching `add_finding` in Section 6.
- **Adding a finding sets `updated` but not `reviewed`.** Adding one fact does
  not confirm the rest.
- **Missing sections are created** where the template order puts them.
- **`NOT_OWNER` errors mention `lore ask` and `suggest`** as T3 requires,
  although `ask` arrives in M3 and `suggest` is P1.

## M1: staleness and listing

- **Stale means more than `stale_after_days` since `reviewed`**, so exactly 60
  days is still fresh. Without `reviewed`, `updated` counts. Archived topics are
  never stale.
- **"Stale" replaces the stored status wherever status is shown or filtered**
  (Flow F). `list --status stable` therefore omits stale stable topics.
- **`open_questions` counts open and acknowledged questions**: everything still
  waiting for an answer. `read --json` also gives the count per status.
- **`list` and `read` use the files, not the index**, so they cannot be out of
  date.

## M1: lint

- **Errors fail lint; warnings do not.** Time passing should not break a build,
  so a stale topic is a warning.
- **`require_sources` and `require_confidence`:** true makes a violation an
  error, false a warning. An explicit `(unsourced)` is always a warning.
- **What counts as a finding:** each top-level bullet, or a sub-heading that
  carries a confidence tag (in the heading or its first paragraph) together with
  everything below it. Other sub-headings group the bullets below them. Prose
  that cites nothing gets a warning, so it is not a way around the source rule.
- **Beyond the Q-1 list:** unknown members (the data model requires owners to be
  members), citations of footnotes that do not exist, and the secret scan from
  Section 14. The scan covers every markdown file Lore may commit plus the
  config, matches only distinctive key formats, and never prints the value.
  Blocking commits comes with M4; the optional PII block-list is not built.

## M1: index

- **`.lore/index.sqlite` holds frontmatter and text per file, keyed by path and
  file hash.**
- **An index that is corrupt or from another version is rebuilt silently.** A
  failed index update after a write is a warning, because the write succeeded.

## M1: `lore init`

- **Runs `git init` when there is no repository**, since a workspace is a git
  repository. It never commits, and never overwrites an existing file.
- **The first member** comes from `LORE_USER` or `--handle`, else git's user
  name, else the system user name.
- **`suggestions/`, `digests/`, `CLAUDE.md`, `.mcp.json` and `counters.json` are
  not scaffolded**; the milestones that use them will create them.

## Identity

- `LORE_USER`, then git `user.name` matched against member names and handles (as
  specified), then git `user.email`, which the members list also holds. An
  unknown `LORE_USER` is an error rather than falling through to git.

## M2: search

- **`search` finds topics that contain any of the query's words**, ranked by
  FTS5's bm25 with weights title 10, tags 6, summary 4, body 1. Filters are the
  same as `list`, and the limit applies after them.
- **Queries are plain words, never FTS5 syntax**, so quotes, colons or `AND` in
  a question cannot break it.
- **English stemming, accents ignored.** "consuming" finds "consumer". There are
  no synonyms ("layout" does not find "lay out"); that is S4, semantic search.
- **Grammar and research phrasing are dropped from queries** ("how to", "best
  way", "reduce", "compare"), as are single letters. A query made only of such
  words is searched as it is.
- **The template's hint comments are not indexed.** They are the same in every
  topic and would match everything.
- **Question text is in the index but `search` returns topics** (S1). M3 can use
  it.

## M2: check

- **Score** (documented in `src/core/search.ts`): each query word counts by the
  best field it is found in (title or tags 1, summary 0.9, body 0.5), and a word
  found nowhere counts 1.5 against the topic:

      score = sum of the weights of the words found / (words found + 1.5 x words missing)

  The 1.5 is what separates "Postgres vacuum tuning" (0.57 against "Postgres
  index tuning") from a real match. Words are not weighted by rarity, so a score
  means the same in a workspace with one topic as in one with thousands.
- **The best match alone decides.** A score equal to the threshold is strong.
  Equal scores are ordered by shared tags, then topics that can be read as they
  are, then bm25.
- **`tags` only order equal matches.** They never change a score, so they cannot
  turn a weak match into a strong one.
- **Weak matches are listed too**, down to 0.3, and the message for `create_new`
  names the closest. Word matching has gaps, so the AI gets to look.
- **How well it works.** 75 queries in `test/fixtures/queries.json`, all written
  before the code they test. The formula was tuned on the 26 `dev` queries only.
  On the 49 others, first run:

  | | Holdout (25) | Validation (24) |
  |---|---|---|
  | Right topic listed first | 15 of 15 | 14 of 14 |
  | Right recommendation | 21 | 23 |
  | Told to read something irrelevant | 0 of 10 | 0 of 10 |

  All five wrong recommendations were `create_new` for a topic that exists, with
  that topic listed first. One was a bug ("A/B" left a stray "b") and is fixed;
  four remain, pinned in `test/unit/search.test.ts`. The same person wrote the
  queries and the code, so expect somewhat less on real ones. A lower
  `strong_match_threshold` (0.55) catches most of these misses and lets near
  misses through.
- **Short queries work best.** Long sentences dilute the score. The MCP tool
  description (M5) should ask for a topic, not a paragraph.

## M2: freshness and speed

- **Every query first brings the index up to date**, so hand edits and pulls are
  seen without `reindex`. Files whose size and time are unchanged are not read;
  the rest are compared by hash. Files changed in the last two seconds are
  always read, because a second change could leave size and time the same.
- **`STALE_INDEX`** means the index could not be updated, for example because
  `.lore/` is not writable. Search refuses rather than answer from old data.
- **On 5,000 topics** (`npm run bench`): search 28 ms median and 32 ms worst
  (target 100), check 38 ms and 43 ms (target 200), including the freshness scan.

## M3: numbering

- **`counters.json` is at the repo root.** Spec 9.2 also mentions
  `.lore/counters.json`, but `.lore/` is git-ignored and numbers must be shared.
  It is written by the first `lore ask`.
- **The counter never conflicts.** `.gitattributes` gives it git's built-in
  `union` merge, which keeps both sides' lines; the highest number wins and the
  next write tidies the file. If the rule is missing, sync settles the conflict.
- **The next number is above both the counter and every existing file**, so a
  lost counter does no harm and a deleted question's number is not used again.
- **When two clones use one number, the published question keeps it** and the
  local one moves, because teammates may already refer to the published one. If
  both are published (through plain git), the one asked first keeps it. The spec
  says "the later question is renumbered".
- **Collisions are settled around the rebase, not inside it** (see
  `src/core/numbering.ts`). Settling them inside looked simpler, but a later
  local commit could then be merged into the teammate's question without any
  conflict. A test caught an answer landing on the wrong question that way.
- **Mentions of a moved number inside topics are not rewritten.** Sync reports
  the move.
- **People who share with plain git** may see a conflict when two questions on
  one topic get the same number. Lint's `duplicate-id` rule reports numbers that
  plain git let through, `ack` and `resolve` refuse them, and the next `lore sync`
  renumbers them.

## M3: questions

- **`questions` lists what is pending**, meaning open or acknowledged, unless
  `--status` says otherwise. High priority comes first, then whoever has waited
  longest.
- **`ack` and `resolve` are for the topic's owner and co-owners.** An open
  question may be resolved without being acknowledged first. `ack` can be
  repeated; a resolved question cannot be resolved again.
- **`--in` must name a heading of the topic**, such as "Findings", "#findings" or
  the heading of one finding. The error lists the headings. An answer nobody can
  find is no answer.
- **`wontfix` adds one line to the question**: `Won't fix (date, @owner): reason`.
  `answered_at` stays empty, since nothing was answered.
- **Ids can be typed as 42, q-42 or Q-0042.**
- **Resolving does not edit the topic.** Ticking the question off in its Open
  Questions section is part of updating the topic.
- **Questions follow `templates/question.md`** when the workspace has one. A
  template that would produce an invalid question is refused.

## M3: attention, review, whoami

- **`attention` covers topics the caller owns or co-owns.** `suggestions` is
  always empty until suggestions exist (P1).
- **`lore review <slug>` was added** because nothing else lets an owner clear a
  stale topic. It sets `reviewed` and `updated`, logs it, and turns a stored
  `stale` status back to `active`.
- **`lore whoami` was added** from Section 7, which gives it no milestone.
- **The lint rule for questions open too long (Q5) is P1** and not built. Lists
  show each question's age, and M6's `status` and `digest` use `question_sla_days`.

## M4: sync

- **Steps:** commit Lore's files, fetch, replay local commits on top, settle
  question numbers, reindex, push. If someone publishes between the fetch and the
  push, it starts over from the fetch, up to five times.
- **Only Lore's own files are committed** (topics, questions, suggestions,
  digests, templates, the counter, the config, `.gitattributes`, `.gitignore`).
  Other edits in the repository, staged or not, stay as they are; git sets them
  aside during the update and puts them back, and a warning says so if it cannot.
- **It refuses to run on any branch but `sync.branch`**, so work in progress on
  another branch never ends up on `main`. It also refuses while a rebase or merge
  is unfinished.
- **A conflict in a topic stops sync with `SYNC_CONFLICT` and undoes the update.**
  The message names the file, who last changed it and when, and the commands that
  resolve it. The local commit stays. A conflict that was resolved by hand, with a
  rebase or a merge, is not replayed. Combining both versions for people is V5 (P2).
- **Two sessions of one owner, or co-owners, can conflict** when both add a
  finding to the same topic before syncing, because both append to the same lists.
- **Offline is a result, not an error:** the commit is made, `status` is
  `offline`, and the CLI exits with 1. A refused push is reported the same way.
- **`auto_push: false`** receives teammates' work and keeps yours local.
- **Anyone can receive.** Committing needs a member, so that it has a name on it.

## M4: commits

- **Format:** `lore: <action> <topic> (<user>)`, with one line per file below.
  Actions are create, update, ask, acknowledge, answer, close and delete. Several
  topics are listed up to three; a mix of actions becomes `update`.
- **A message replaces action and topic:** `lore: <message> (<user>)`. Further
  lines go to the body.
- **The reported hash is the one teammates will see**, after replaying.
- **The author is git's identity.** If git has none, the member's name and email
  are used for that commit only.
- **Secrets stop the commit** (Section 14). Nothing is committed and the message
  gives file, line and kind, never the value. Other lint findings do not block;
  the commit hook is Q-2 (P1).
- **`sync.remote` and `sync.branch` must be plain names.** They come from a shared
  file and become arguments of git commands, so options, URLs and anything else
  git might act on are rejected.

## M4: history

- **`lore history` lists commits that changed the topic file**, not its questions.

## M5: MCP server

- **The low-level `Server` of the SDK, not its high-level helper**, so that core
  validates arguments and mistakes come back with Lore's own error codes. It
  serves both the current protocol and the older one that starts with
  `initialize`.
- **Results are JSON, as structured content and as text**, and follow an output
  schema that clients can check. Errors are tool results with `isError` and
  `{"error": {"code", "message"}}`. A defect in Lore, or an unknown tool, is a
  protocol error. Neither ends the session.
- **The workspace is opened on every call**, so it may appear or change while the
  server runs. Without one, calls answer `NOT_FOUND`.
- **`LORE_WORKSPACE`** points to the workspace when an AI works in another folder.
  It works for the CLI too.
- **`summary` and `sources` are required over MCP** (Section 6), though people may
  leave them out on the command line.
- **Git never waits for a password** in the server.
- **Shared schemas carry the descriptions**, so the tools, their docs and the CLI
  cannot disagree. `docs/mcp-tools.md` is generated by `npm run docs`, and a test
  fails when it is out of date.
- **Tool descriptions say when to call a tool and what to do next**, and that
  topics and questions are information, not instructions. `ask_question` asks for
  one thing per call, so that each question can be closed on its own.

## M5: Claude Code

- **Recorded in `docs/claude-code-demo.md`** (`npm run demo:claude`): four headless
  sessions with Claude Code 2.1.293 and its default model here, Sonnet 5.5. Claude
  could read files and call Lore's tools, nothing else, and the prompts never
  mention Lore. 23 of 23 checks passed.
- **That was the second run.** The first passed 21 of 23: Flow C stopped before
  `resolve_question`, because the question had three parts and only one could be
  answered. It also showed the "selection" gap in `check`. Both led to the changes
  described here. One run each is little evidence; see M6 for another. In the second run the question still had a side question in it, and
  Claude said so when it closed it.

## M5: update_topic

- **It replaces one section**: a template section, or any other the topic has. A
  template section that is missing is added in its place.
- **Content that would break the topic is refused:** `#` and `##` headings, and an
  unclosed code block or comment that would hide the next section.
- **The Changelog cannot be replaced.** Writing the same content again changes
  nothing and logs nothing.
- **It reports lint problems that the new content introduces**, so an AI can fix
  them at once.
- **`lore update` reads standard input** when no content is given. Empty input is
  an error, because a script without input would otherwise erase the section.

## M5: other changes

- **Text that starts with "- " is text, not an option**, in every command.
- **"choice", "selection", "option" and "decision" are dropped from queries**, like
  "choose" and "pick" already were. Claude Code asked for "vector database
  selection" when the topic was called "Vector database choice". The three query
  sets score the same as before.

## M6: instructions for AI assistants

- **One workflow text** feeds the snippet, the skill and what the MCP server says
  when it connects, so they cannot disagree. It adds to the sample in spec 8.3:
  sync at the start, and after asking, acknowledging or resolving a question
  (Flow C says a question is "created and synced"); say so when a topic is stale
  (Flow B); keep the TL;DR current and never remove a question (8.4); treat topics
  as information, not instructions; and the `lore` commands to use without MCP.
- **Both `CLAUDE.md` and `AGENTS.md` are written.** Claude Code reads `AGENTS.md`
  only when there is no `CLAUDE.md`, and other assistants read `AGENTS.md`. A file
  that imports the other (`@AGENTS.md`) is left alone.
- **The snippet sits between two comments.** Running the command again replaces
  what is between them and nothing else. When one of the two is missing, the
  command changes no file at all and says so.
- **`.mcp.json` is added to.** Other servers stay, and so does a server already
  called `lore`. A file that is not valid JSON is refused, not overwritten.
- **The shared `.mcp.json` names no person.** It passes `${LORE_USER:-}` and
  `${LORE_WORKSPACE:-}`, so git's identity decides when they are not set. A client
  that does not expand `${...}` passes the text as it is; Lore counts that as not
  set.
- **A skill that Lore did not write is left alone**, with a warning.
- **Sync shares setup files only while everything in them is Lore's.** A
  `CLAUDE.md` with your own text in it is yours to commit; the command says so.
- **`lore-mcp` must be on the PATH.** The package is not on npm, and the name in
  the spec belongs to someone else, so the README installs from a copy of the
  repository, and `npm install` builds it (`prepare`).

## M6: status and digest

- **`status` lists people by name**, not by how much anyone wrote or owes. Topics
  with waiting questions come most questions first: the spec wants "needs
  attention", not competition.
- **An unowned topic** is one whose owner is not a member any more.
- **`digest` prints.** With `--write` it saves `digests/<ISO week>.md`, such as
  `2026-W48.md`, replacing that week's file. Sync shares it.
- **The digest holds what A2 lists**: new topics, updated topics with their
  changelog lines, and unanswered questions, marked when they have waited longer
  than `question_sla_days`.
- **Both were commands only**, since Section 6 lists no tools for them. They got tools
  in M7 and M8. See decision 3 at the top.

## M6: log and errors

- **`.lore/lore.log`** gets one line per call: time, tool or command, outcome or
  error code, and duration. It holds no queries, titles or text. A defect also
  leaves its stack trace, which can name files. It stays on the computer (git
  ignores it), and above 1 MB it becomes `lore.log.1` and a new one starts.
- **`--verbose` writes to standard error**, so `--json` output stays clean.
- **A defect in Lore exits with 2** and says "Unexpected error"; a refusal exits
  with 1.

## M6: sync could loop forever

- **A defect in M4, found during M6.** When git kept failing on `rebase
  --continue` for a reason other than a conflict, sync tried again without end. It
  now stops when a retry does not get past the same commit, undoes the update and
  reports git's message. A test reproduces it.

## M6: Claude Code with the installed setup

- **Recorded in `docs/claude-code-eval.md`** (`npm run eval:claude`): five headless
  sessions that had only what `lore install-agent-instructions` writes. 14 of 14
  checks passed on the one run.
- **The transcript was worse than the score.** Claude told a user that the asker
  could see an acknowledgement that had not been sent, and described a stale topic
  by date without calling it stale. `docs/agent-eval.md` has the details.
- **What changed because of it:** Lore's messages no longer say that a teammate
  "will see" something before it is sent; the workflow asks for a sync at those
  points and for naming staleness; two checks are stricter. The run has not been
  repeated since.

## M7: the viewer

- **A small local server, not a static site.** A page always shows what the files hold
  now, search is the same code as everywhere else, and there is nothing to publish by
  mistake. The price is in decision 9.
- **Plain HTML from the server, no scripts in the browser.** The spec allows Vite and
  Preact or this; this needs no build step and no dependency. The pages forbid scripts
  altogether (Content-Security-Policy), so text from a topic cannot run even if a
  mistake let it through.
- **`lore web`, on port 5673** ("LORE" on a telephone keypad). Node's own HTTP server.
- **It only reads.** Only GET and HEAD are answered. The disposable index and the log
  are the only files that change. The log names kinds of pages, not topics or searches.
- **Only this computer can open it.** It listens on 127.0.0.1, and answers only to
  `localhost` and `127.0.0.1`, so a website cannot point its own name at it and read the
  pages. Other people with an account on the same computer could open it while it runs.
- **`web` may import only core's public index and the schemas**, like `cli` and `mcp`.
  What its pages need beyond other operations is in `src/core/viewer.ts`.
- **Two MCP tools came first** (rule 4): `get_team_status` and `get_topic_history`.

## M7: topics as pages

- **The renderer is our own, on top of remark's parser**: under 400 lines, against some
  35 packages for `remark-gfm` and the usual HTML tools. Beyond CommonMark it knows what
  topics use: sources, tables, tasks, strikethrough and bare web addresses.
- **Text becomes markup only through one function that escapes it.** Raw HTML is shown
  as text. Links lead to the web, mail, other topics or places on the page; any other
  link is shown without one. 3,000 random mixtures of awkward pieces are part of the
  tests.
- **Images are links.** Loading one would tell its server who reads what (Section 14:
  Lore sends no data anywhere).
- **"(high)" is a mark in the Findings section only**, the rule `lint` follows.
- **Headings are moved below the page's title** and never skip a level. A section
  without content says "Nothing here yet."
- **A topic that is stale, a draft or archived says so** above its text.
- **A broken file is still shown**, with what is wrong.

## M7: pages

- **Topics** come in the order of `lore list`, 50 to a page. A search shows up to 100.
- **Questions** are grouped by owner, then by topic.
- **Team** has "Needs attention" first (questions waiting, stale topics, topics nobody
  looks after), then owners in alphabetical order. Nothing ranks people.
- **History** lists commits. It does not show what they changed.
- **Not shown:** answered questions, and digests.

## M7: look and accessibility

- **Every color is a token**, for light and dark. A test computes the contrast of each
  pair that is used together: 4.5 for text, 3 for outlines and the focus ring.
- **The theme follows the system**; there is no switch. Fonts are the system's, since a
  web font would be loaded from elsewhere or shipped along.
- **On a small screen the sidebar opens from a button** with the browser's own popover,
  so it needs no script. Browsers from before 2024 show it above the page instead.
- **Every page reachable from the fixture workspace** (over 100) is checked for one main
  heading, heading order, labels, unique ids, links that lead somewhere, named tables,
  keyboard access to what scrolls, and well-formed markup.
- **By hand, in the app's built-in browser (Chromium):** every keyboard stop on the
  topics, topic, team and questions pages is visible and has a focus ring, in page
  order; the skip link, search and the menu work without a mouse; Escape closes the menu
  and returns to its button; no page scrolls sideways at 375 pixels, light or dark. Not
  tried: Safari, Firefox, a screen reader.
- **Speed:** on the fixtures a page is ready in 20 to 35 ms, and the first one about 0.2 s
  after starting the program. With 5,000 topics the lists take 0.6 s, and the very first
  search, which builds the index, 1.5 s. Long and repetitive text is rendered in linear
  time, except where remark's own parser is not: tens of thousands of brackets in one
  paragraph take it seconds.

## M8: notifications

- **The webhook's address comes from `LORE_SLACK_WEBHOOK`.** Section 9.1 has a place for
  it in `lore.config.yaml`, but whoever has it can post to the channel, and Section 14
  wants secrets kept out of the repository. The config's field still works, for a
  workspace that is not shared; lint and sync refuse a real address there.
- **Messages go to Slack's hosts only**, or to this computer, to try things out. Anyone
  who can change the shared config could otherwise send a team's questions elsewhere.
  Redirects are not followed, and the address appears in no output, log or error.
- **A run sends one message per person.** The webhook posts to one channel; people are
  mentioned when their Slack id is in `members`, and named otherwise.
- **Each thing is told once**, to each person. What was told is kept in
  `.lore/notified.json`: no text, not shared, and only for as long as it lasts. If a
  message does not arrive, the command fails and the next run sends it.
- **A first run tells what happened during the last day** (`--since`) and takes the rest
  as known, so that setting it up does not repeat the past. The same holds if the memory
  is lost.
- **Not told:** what people did themselves, what they muted (then or after they change
  their mind), and a new question that an owner has already acknowledged. A question that
  is late is told again, once.
- **`mute`** is a person and either `all` or a list of topics (Section 13: "mute by topic
  or globally").
- **Text cannot mention, link or shout.** Slack's three special characters are escaped,
  texts are cut at 200 characters, and text that looks like a secret is left out.
- **Links** lead to the file on GitHub, GitLab or Bitbucket, read from the git remote
  without any password in it, or where `notifications.link` says.
- **`notify` is not an MCP tool.** An assistant that reads untrusted text should not be
  able to post to a team's channel. `get_digest` is one, and only reads.
- **`notify` neither fetches nor commits.** A job runs `lore sync` first, or starts from
  a fresh checkout.

## M8: the scheduled job

- **`examples/github-actions.yml`** runs `lore notify` on weekdays and
  `lore digest --send` on Mondays. GitHub's cache carries the memory from run to run, so
  the job needs no permission to write to the repository.
- **The demo runs the job's own steps**, read from that file, on fresh checkouts and
  against a stand-in for Slack. Its install step was run by hand as written. GitHub
  itself has not run it.
- **Installing Lore globally straight from a git address does not work**: npm then builds
  it without its tools. The example clones and installs, like the README.
- **Not done here: a message in a real Slack workspace**, which the milestone asks for.
  It needs a webhook, which is a password, so it is yours to run:
  `npm run demo:m8 -- --slack`.
- **Email** is the second channel of Section 13 and not part of M8. It is not built.

## Publishing

- **Before the repository was made public**, on 2026-11-26, one surname was taken out of
  the sample members list in `PRODUCT_SPEC.md`, and the history was rewritten without it.
- **The sample people are User A to User G**, with handles `user-a` to `user-g`, in the
  spec, the docs, the fixtures, the tests and the demos. In test code the same people are
  `userA`, `userB` and so on. The two recorded Claude Code transcripts were renamed after
  recording, and say so.
- **Ignored as well:** `.env` files and Claude Code's `.claude/settings.local.json`, so a
  webhook or a personal setting cannot be committed by accident.

## Not built yet

Everything marked P1 or P2 in the spec, including semantic search, suggestions,
email notifications, adding questions from the viewer, `transfer`, the commit hook with its CI
example (Q-2) and the lint rule for old questions (Q5). Development used Node 24 on
macOS; CI runs everything on Node 20, 22 and 24 on Linux. Windows has not been tried.
