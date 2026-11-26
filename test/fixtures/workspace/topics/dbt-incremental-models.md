---
id: tp_01KWG0WETE67MTMWHA70KA47TR
title: dbt incremental models
slug: dbt-incremental-models
owner: user-b
co_owners: [user-c]
status: active
tags: [dbt, modeling, performance]
created: 2026-07-20
updated: 2026-11-12
reviewed: 2026-11-12
summary: Incremental strategies in dbt (append, merge, insert overwrite, microbatch), late-arriving data, and how to keep full refreshes rare.
related: [bigquery-materialized-views, dbt-semantic-layer]
---

## TL;DR

- Use insert overwrite on partitioned tables, merge when rows change.
- Always reprocess a small lookback window for late events.
- Schedule a full refresh monthly to flush out drift.

## Findings

- **2026-07-22** (high) Merge rewrites every touched partition, so it can scan more than a full rebuild when the key is not aligned to partitions. [^s1]
- **2026-08-30** (high) A three day lookback caught 99.6% of late events in our clickstream. [^s2]
- **2026-11-12** (medium) Microbatch makes backfills restartable, which removed our custom backfill script. [^s1]

## Open Questions

- [ ] How do we test incremental logic without a full copy of production? (asked by @user-c, Q-0004)

## Decisions

## Sources

[^s1]: Incremental strategies — https://example.com/dbt/incremental — retrieved 2026-07-22
[^s2]: Late event analysis — https://example.com/internal/late-events — retrieved 2026-08-30

## Changelog

- 2026-11-12 — @user-c added a finding (medium): Microbatch makes backfills restartable
- 2026-07-20 — @user-b created the topic
