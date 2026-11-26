---
id: tp_01KVR4MCPFFD2DSCNV7TAT3EF4
title: Kubernetes cost visibility
slug: kubernetes-cost-visibility
owner: user-f
co_owners: []
status: active
tags: [kubernetes, cost, finops]
created: 2026-09-05
updated: 2026-11-19
reviewed: 2026-11-19
summary: "Attributing cluster cost to teams: label conventions, shared cost allocation, idle capacity and which tools gave believable numbers."
related: [kubernetes-autoscaling]
---

## TL;DR

- Enforce a team label at admission.
- Split idle cost in proportion to requests.
- Show trends, not invoices.

## Findings

- **2026-09-06** (high) 31% of cluster spend was idle capacity, mostly over-requested memory. [^s1]
- **2026-10-14** (medium) Allocating by requests rather than usage changed behaviour faster. [^s2]
- **2026-11-19** (medium) Network egress cannot be attributed reliably with what we have. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Cluster cost report — https://example.com/internal/cluster-cost — retrieved 2026-09-06
[^s2]: FinOps allocation guide — https://example.com/finops/allocation — retrieved 2026-10-14

## Changelog

- 2026-11-19 — @user-f added a finding (medium): Network egress cannot be attributed
- 2026-09-05 — @user-f created the topic
