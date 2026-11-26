---
id: tp_01KW22BCCPN3AVKP0YYW973NVD
title: BigQuery partitioning and clustering
slug: bigquery-partitioning-and-clustering
owner: user-a
co_owners: []
status: stable
tags: [bigquery, performance, modeling]
created: 2026-05-12
updated: 2026-10-08
reviewed: 2026-10-08
summary: Choosing partition columns and cluster keys for large BigQuery tables, including ingestion-time partitioning and the limits on partition counts.
related: [bigquery-cost-optimization]
---

## TL;DR

- Partition by the date people filter on, not the date the row arrived.
- Up to four clustering columns; order matters.
- Too many tiny partitions hurts more than it helps.

## Findings

- **2026-05-13** (high) A table may hold a limited number of partitions, so daily partitioning runs out after about a decade while hourly runs out in months. [^s1]
- **2026-06-30** (high) Cluster column order matters: pruning only works from the leftmost column. [^s1]
- **2026-10-08** (medium) Re-clustering happens in the background and did not show up on our bill. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Partitioned tables guide — https://example.com/bigquery/partitioning — retrieved 2026-05-13
[^s2]: Billing export review — https://example.com/internal/billing-export — retrieved 2026-10-08

## Changelog

- 2026-10-08 — @user-a re-verified all findings
- 2026-05-12 — @user-a created the topic
