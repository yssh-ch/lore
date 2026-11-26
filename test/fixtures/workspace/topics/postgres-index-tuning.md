---
id: tp_01KVB05X2X462SH1GNE1N0K82T
title: Postgres index tuning
slug: postgres-index-tuning
owner: user-d
# only the owner edits this file; ask questions instead
co_owners: []
status:   stable
tags:
  - postgres
  - performance
  - database
created: 2026-03-03
updated: 2026-11-01   # set by lore
reviewed: 2026-11-01
summary: >-
  Choosing between B-tree, GIN, BRIN and partial indexes in Postgres, spotting
  unused indexes, and the write cost of each.
related: []
---

## TL;DR

- Partial indexes are the most underused tool we have.
- Drop indexes with zero scans over 90 days.
- BRIN suits append-only tables sorted by time.

## Findings

- **2026-03-05** (high) Every extra index slows inserts; our events table carried eleven. [^s1]
- **2026-06-21** (high) A partial index on open orders was 40x smaller than the full one. [^s2]
- **2026-11-01** (medium) BRIN worked only after the table was clustered by time. [^s2]

## Open Questions

## Decisions

- 2026-06-25 — Quarterly unused-index review. Rationale: eleven indexes, four unused.

## Sources

[^s1]: Index types — https://example.com/postgres/indexes — retrieved 2026-03-05
[^s2]: Index audit — https://example.com/internal/index-audit — retrieved 2026-06-21

## Changelog

- 2026-11-01 — @user-d re-verified
- 2026-03-03 — @user-d created the topic
