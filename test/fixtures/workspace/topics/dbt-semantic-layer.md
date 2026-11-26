---
id: tp_01KSWHZQKJZTMX6G61DCB4M8PC
title: dbt semantic layer
slug: dbt-semantic-layer
owner: user-b
co_owners: []
status: draft
tags: [dbt, metrics, bi]
created: 2026-11-03
updated: 2026-11-03
reviewed: 2026-11-03
summary: Early notes on defining metrics once in dbt and serving them to BI tools, compared with metrics defined inside each dashboard.
related: [dbt-incremental-models]
---

## TL;DR

- Too early to recommend.
- The main draw is one definition of "active customer".
- Integration with our BI tool is the open risk.

## Findings

- **2026-11-03** (low) Metric definitions live next to models, so they are reviewed in the same pull request. [^s1]
- **2026-11-03** (unverified) Query latency is said to add about 300 ms per request. [^s2]

## Open Questions

- [ ] Which BI tools support it natively?
- [ ] What happens to row-level security?

## Decisions

## Sources

[^s1]: Semantic layer docs — https://example.com/dbt/semantic-layer — retrieved 2026-11-03
[^s2]: Conference talk notes — https://example.com/talks/metrics-2026 — retrieved 2026-11-03

## Changelog

- 2026-11-03 — @user-b created the topic
