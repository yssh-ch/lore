---
id: tp_01KWYY6V63PP5T1FW18VTTSSR1
title: Kubernetes autoscaling
slug: kubernetes-autoscaling
owner: user-f
co_owners: []
status: stable
tags: [kubernetes, scaling, reliability]
created: 2026-04-21
updated: 2026-10-25
reviewed: 2026-10-25
summary: Combining horizontal pod autoscaling with node provisioning, choosing metrics, and preventing thrash during deploys.
related: [kubernetes-cost-visibility]
---

## TL;DR

- Scale web pods on requests in flight, workers on queue depth.
- Set a scale-down stabilization window.
- Never run vertical and horizontal scaling on the same metric.

Findings
--------

- **2026-04-22** (high) CPU is a poor signal for I/O-bound services. [^s1]

- **2026-07-08** (high) A five minute stabilization window stopped the deploy-time thrash. [^s2]

- **2026-10-25** (medium) Node provisioning took 48 s on average, so we keep one spare node. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Autoscaling walkthrough — https://example.com/kubernetes/hpa — retrieved 2026-04-22
[^s2]: Scaling tests — https://example.com/internal/scaling-tests — retrieved 2026-07-08

## Changelog

- 2026-10-25 — @user-f re-verified
- 2026-04-21 — @user-f created the topic