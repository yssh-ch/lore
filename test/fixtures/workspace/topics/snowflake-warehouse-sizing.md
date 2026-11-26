---
id: tp_01KWE5RDD1G0CWR1E829FM1ZGQ
title: Snowflake warehouse sizing
slug: snowflake-warehouse-sizing
owner: user-f
co_owners: []
status: stable
tags: [snowflake, cost, capacity]
created: 2026-02-10
updated: 2026-06-15
reviewed: 2026-06-15
summary: Picking Snowflake warehouse sizes and auto-suspend settings for dbt, BI and ad hoc work, with measurements from the trial account.
related: []
---

## TL;DR

- Start small and size up only when queries spill to remote disk.
- Auto-suspend at 60 seconds for BI, longer for dbt runs.
- Multi-cluster is for concurrency, not for slow queries.

## Findings

- **2026-02-12** (high) Doubling the warehouse size roughly halves runtime until a query stops being CPU bound. [^s1]
- **2026-04-02** (medium) Remote spill was the best predictor that a warehouse is too small. [^s1][^s2]
- **2026-06-15** (medium) Suspending too eagerly throws away the local cache and can cost more overall. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Warehouse considerations — https://example.com/snowflake/warehouses — retrieved 2026-02-12
[^s2]: Trial account query history — https://example.com/internal/snowflake-trial — retrieved 2026-04-02

## Changelog

- 2026-06-15 — @user-f marked stable
- 2026-02-10 — @user-f created the topic
