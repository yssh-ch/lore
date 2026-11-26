---
id: tp_01KW3ZKGAS0YXJ2Y9KGY7VY0J2
title: DuckDB for local analytics
slug: duckdb-for-local-analytics
owner: user-c
co_owners: []
status: stable
tags: [duckdb, analytics, tooling]
created: 2026-04-09
updated: 2026-10-17
reviewed: 2026-10-17
summary: "Using DuckDB on a laptop instead of the warehouse for exploration and tests: limits, memory behaviour and reading from object storage."
related: [dbt-incremental-models]
---

## TL;DR

- Anything under about 50 GB is faster locally.
- Great for testing dbt models without warehouse cost.
- Pin the version; the file format has changed before.

## Findings

- **2026-04-10** (high) Queries larger than memory spill to disk instead of failing. [^s1]
- **2026-07-19** (medium) Running model tests on DuckDB cut our CI warehouse bill by about 70%. [^s2]
- **2026-10-17** (medium) SQL dialect differences affected 9 of 120 models. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: DuckDB out-of-core notes — https://example.com/duckdb/memory — retrieved 2026-04-10
[^s2]: CI experiment — https://example.com/internal/duckdb-ci — retrieved 2026-07-19

## Changelog

- 2026-10-17 — @user-c re-verified
- 2026-04-09 — @user-c created the topic
