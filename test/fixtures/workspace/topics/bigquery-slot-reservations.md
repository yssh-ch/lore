---
id: tp_01KV9A9CN6BQJRB5W3VMMX6E8A
title: BigQuery slot reservations
slug: bigquery-slot-reservations
owner: user-a
co_owners: []
status: stable
tags: [gcp, bigquery, cost, capacity]
created: 2026-07-01
updated: 2026-10-30
reviewed: 2026-10-30
summary: >-
  When to buy BigQuery slots, how autoscaling baselines work, and how to split
  capacity between scheduled pipelines and interactive users.
related: [bigquery-cost-optimization]
---

## TL;DR

- Keep a small baseline and let autoscaling absorb the morning peak.
- Give pipelines and analysts separate reservations so neither starves the other.
- Review commitments quarterly; usage drifts faster than contracts.

## Findings

### How it works

- **2026-07-03** (high) Autoscaled slots are billed in fixed increments with a minimum duration, so short spikes are rounded up. [^s1]

### What we measured

- **2026-08-12** (medium) A baseline near the 40th percentile of hourly usage was cheapest in our replay. [^s2]
- **2026-10-30** (medium) Idle slots can be borrowed across reservations in the same administration project. [^s1]

## Open Questions

## Decisions

- 2026-08-20 — Two reservations: `pipelines` and `interactive`. Rationale: dashboards were starved every morning.

## Sources

[^s1]: Reservations and autoscaling — https://example.com/bigquery/reservations — retrieved 2026-07-03
[^s2]: Slot replay notebook — https://example.com/internal/slot-replay — retrieved 2026-08-12

## Changelog

- 2026-10-30 — @user-a confirmed and marked stable
- 2026-07-01 — @user-a created the topic
