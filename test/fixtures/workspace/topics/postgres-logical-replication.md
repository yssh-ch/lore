---
id: tp_01KWTKX5WDQDAT1JYEHECWMHY0
title: Postgres logical replication
slug: postgres-logical-replication
owner: user-d
co_owners: []
status: active
tags: [postgres, replication, database]
created: 2026-09-10
updated: 2026-11-16
reviewed: 2026-11-16
summary: "Using logical replication for upgrades and for feeding downstream systems: slots, publications, DDL gaps and monitoring."
related: [change-data-capture-options]
---

## TL;DR

- DDL is not replicated; ship schema changes first.
- Set a limit on retained WAL.
- Sequences need a manual bump at cutover.

## Findings

- **2026-09-11** (high) Schema changes are not replicated and must be applied on both sides. [^s1]
- **2026-10-20** (high) Retained WAL should be capped so a dead subscriber cannot fill the disk. [^s1]
- **2026-11-16** (medium) The 1.2 TB rehearsal copied in 5 hours with four sync workers. [^s2]

## Open Questions

- [ ] Can we replicate only a subset of columns? (asked by @user-c, Q-0008)

## Decisions

## Sources

[^s1]: Logical replication guide — https://example.com/postgres/logical-replication — retrieved 2026-09-11
[^s2]: Upgrade rehearsal log — https://example.com/internal/upgrade-rehearsal — retrieved 2026-11-16

## Changelog

- 2026-11-16 — @user-d added a finding (medium): The 1.2 TB rehearsal
- 2026-09-10 — @user-d created the topic
