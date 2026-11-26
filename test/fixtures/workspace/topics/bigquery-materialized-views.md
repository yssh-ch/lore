---
id: tp_01KVCPMM7Z0CJWEDXHVR70D7MS
title: BigQuery materialized views
slug: bigquery-materialized-views
owner: user-b
co_owners: []
status: active
tags: [gcp, bigquery, performance]
created: 2026-08-05
updated: 2026-11-02
reviewed: 2026-11-02
summary: Where materialized views beat scheduled tables in BigQuery, what SQL they support, and how refresh and smart tuning behave.
related: [bigquery-cost-optimization, dbt-incremental-models]
---

## TL;DR

- Good fit for simple aggregates over append-only fact tables.
- Not a fit for window functions or most outer joins.
- Query rewrite works even when people query the base table.

## Findings

### Aggregations are maintained incrementally (high) [^s1]

2026-08-06. Aggregations are maintained incrementally, so a refresh only reads new partitions.

### Our revenue dashboard went from 11 s to 1.4 s after switching to a materialized view (medium) [^s2]

2026-09-14. Our revenue dashboard went from 11 s to 1.4 s after switching to a materialized view.

### Views fall back to the base table when the data is older than the staleness limit (high) [^s1]

2026-11-02. Views fall back to the base table when the data is older than the staleness limit.

## Open Questions

- [ ] Can dbt manage refresh settings for us?

## Decisions

## Sources

[^s1]: Materialized views introduction — https://example.com/bigquery/materialized-views — retrieved 2026-08-06
[^s2]: Dashboard latency before and after — https://example.com/internal/dashboard-latency — retrieved 2026-09-14

## Changelog

- 2026-11-02 — @user-b added a finding (high): Views fall back to the base table
- 2026-08-05 — @user-b created the topic
