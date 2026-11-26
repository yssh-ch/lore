---
id: tp_01KWT9RAQVDZYQKA1P85T2BWFB
title: BigQuery cost optimization
slug: bigquery-cost-optimization
owner: user-a
co_owners: []
status: active
tags: [gcp, bigquery, cost]
created: 2026-06-02
updated: 2026-11-18
reviewed: 2026-11-18
summary: "How to cut BigQuery spend: partition pruning, clustering, avoiding SELECT *, and when on-demand pricing stops making sense compared with reserved slots."
related: [bigquery-slot-reservations, bigquery-partitioning-and-clustering]
---

## TL;DR

- Require a partition filter on every table larger than 100 GB.
- Cluster on the columns people filter by after the partition column.
- On-demand is fine below roughly 400 TiB scanned per month; above that, price out reservations.

## Findings

- **2026-06-04** (high) On-demand queries are billed by bytes scanned, so pruning partitions reduces cost directly. [^s1]
- **2026-07-11** (high) Enabling `require_partition_filter` on our five largest tables cut scanned bytes by 38% in two weeks. [^s2]
- **2026-09-20** (medium) Clustering pays off most on high-cardinality columns used in filters, less so on join keys. [^s1][^s3]
- **2026-11-18** (low) BI Engine looked promising for dashboards but we only tested one workload. [^s3]

## Open Questions

- [ ] Does this still hold under editions pricing? (asked by @user-b, Q-0001)

## Decisions

- 2026-07-15 — All tables over 100 GB must set `require_partition_filter`. Rationale: 38% saving at no cost.

## Sources

[^s1]: BigQuery pricing overview — https://example.com/bigquery/pricing — retrieved 2026-06-04
[^s2]: Internal billing export, June–July 2026 — https://example.com/internal/billing-export — retrieved 2026-07-11
[^s3]: Clustered tables guide — https://example.com/bigquery/clustering — retrieved 2026-09-20

## Changelog

- 2026-11-18 — @user-a added a finding (low): BI Engine looked promising for dashboards
- 2026-09-20 — @user-a added a finding (medium): Clustering pays off most on high-cardinality columns
- 2026-06-02 — @user-a created the topic
