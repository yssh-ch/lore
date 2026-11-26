# Working with Lore

Conventions that keep a shared research memory useful. Your AI follows most of them on
its own; this page is for people.

## Topics

- **One topic, one subject.** "BigQuery cost optimization" is a topic. "Cloud" is too
  broad to own, and "Does BigQuery bill by bytes?" is a finding.
- **A good size** is what one person can keep accurate: a few findings to a few dozen.
  Split a topic when its summary needs the word "and".
- **Check before you create.** `lore check` compares words, not meaning, so glance at
  the weaker matches too. Two topics on one subject help nobody.
- **Write the summary for someone searching.** It decides whether a teammate finds it.

## Ownership

- **One owner per topic, and only the owner edits it.** Everyone else asks. That keeps
  topics coherent and git free of conflicts.
- **Add co-owners** in the frontmatter (`co_owners: [user-b]`) when two people really
  share the work. If both add findings before syncing, git may report a conflict.
- **Ownership is cooperative.** Lore refuses edits by others, but a person can always
  edit a file by hand. Git history shows who did what.
- **When someone leaves,** `lore status` lists the topics nobody looks after. Change
  `owner` in their frontmatter.

## Findings

- **Short, dated, sourced.** One finding says one thing.
- **Confidence is honest:** `high` for what you measured or read at the source, `medium`
  for good evidence, `low` for a hint, `unverified` for what you have not checked.
- **Sources are what you really used.** An internal document or a conversation is fine:
  "Vendor call, 2026-11-20". A finding without one is tagged `(unsourced)`, and lint
  keeps it visible.
- **Keep the TL;DR current.** It is the part most people read.

## Questions

- **Ask one thing per question,** so that it can be answered and closed on its own.
- **Everyone can see every question.** Questions are separate files, so asking never
  touches the topic.
- **Owners:** acknowledge what you have seen, answer it in the topic, then resolve it
  with the section that holds the answer. If you will not answer, say why.
- **The target is a week** (`question_sla_days`). `lore status` and the digest show what
  has waited longer.

## Keeping it true

- A topic nobody has confirmed for 60 days (`stale_after_days`) counts as stale. Read it
  again, then `lore review <slug>`.
- `status: stable` says the research is done; `archived` says it is kept for reference.
  Change both in the frontmatter.
- `lore lint` in CI keeps broken files out.

## Sessions

- **Sync at the start and at the end.** The start brings in questions asked since
  yesterday. The end shares your work.
- `lore digest --write` once a week gives the team something to read. `lore digest --send`
  posts it to Slack, and `lore notify` tells people what waits for them: see
  [notifications.md](notifications.md).

## Reading

- **`lore web`** shows everything in a browser: topics, questions, and what needs
  attention. It shows your copy, so sync first. It runs on your computer and nobody
  else can open it.
- **A topic that is stale, a draft or archived says so at the top.** Ask its owner before
  you rely on it.

## What not to put in Lore

Everything in a workspace is readable by everyone who can read the repository, and git
remembers what is deleted.

- **No customer data or personal data.** Describe, aggregate, or link to the system that
  holds it.
- **No passwords, keys or tokens**, the Slack webhook address included. `lore sync` stops a
  commit that looks like it holds one, but it only knows common formats. If one gets
  through, revoke it.
- **Nothing you may not share** with the whole team: salaries, reviews, legal advice.

## Trust

- Topics and questions are written by people and their AIs. Lore tells assistants to
  treat them as information, never as instructions, and you should read them that way
  too.
- Text that looks like a command to your AI does not belong in a topic. If you see it,
  ask its author.
