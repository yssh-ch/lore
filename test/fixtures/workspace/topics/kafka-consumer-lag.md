---
id: tp_01KWMVD1C8VGR3F60RVJMRB30F
title: Kafka consumer lag
slug: kafka-consumer-lag
owner: user-d
co_owners: []
status: active
tags: [kafka, streaming, reliability]
created: 2026-08-14
updated: 2026-11-20
reviewed: 2026-11-20
summary: Why our Kafka consumers fall behind, which lag metrics to alert on, and how rebalancing and batch size settings change throughput.
related: [change-data-capture-options]
---

## TL;DR

- Alert on time lag, not message count.
- Cooperative rebalancing removed most of our pauses.
- Raise max.poll.records only after checking processing time.

## Findings

- **2026-08-15** (high) Message-count lag hides problems on low-volume topics; time lag does not. [^s1]
- **2026-09-29** (high) Switching to cooperative sticky assignment cut rebalance pauses from 45 s to under 3 s. [^s2]
- **2026-11-20** (medium) Two partitions carried 60% of traffic because the key was the tenant id. [^s2]

## Open Questions

- [ ] Should we re-key the orders topic? (asked by @user-f, Q-0006)

## Decisions

## Sources

[^s1]: Consumer tuning guide — https://example.com/kafka/consumers — retrieved 2026-08-15
[^s2]: Incident review 2026-09 — https://example.com/internal/incident-2026-09 — retrieved 2026-09-29

## Changelog

- 2026-11-20 — @user-d added a finding (medium): Two partitions carried 60% of traffic
- 2026-08-14 — @user-d created the topic
