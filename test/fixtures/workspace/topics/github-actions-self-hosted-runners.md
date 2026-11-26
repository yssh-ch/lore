---
id: tp_01KX5Q8SNVMH0YJZKHEBQPD7YC
title: GitHub Actions self-hosted runners
slug: github-actions-self-hosted-runners
owner: user-c
co_owners: []
status: stale
tags: [ci, github-actions, infrastructure]
created: 2026-01-28
updated: 2026-07-02
reviewed: 2026-07-02
summary: "Running our own GitHub Actions runners: ephemeral machines, isolation for public forks, and total cost against hosted runners."
related: [github-actions-caching]
---

## TL;DR

- Only worth it for large or GPU jobs.
- Runners must be ephemeral.
- Pricing needs a fresh look.

## Findings

- **2026-01-30** (high) Persistent runners leak state and credentials between jobs. [^s1]
- **2026-07-02** (low) Break-even was about 9,000 minutes a month at the old prices. [^s2]

## Open Questions

- [ ] Redo the cost model with current prices.

## Decisions

## Sources

[^s1]: Runner hardening — https://example.com/actions/runner-security — retrieved 2026-01-30
[^s2]: Cost model — https://example.com/internal/runner-cost — retrieved 2026-07-02

## Changelog

- 2026-07-02 — @user-c marked stale until prices are re-checked
- 2026-01-28 — @user-c created the topic
