---
id: tp_01KSTWNRSWVSD6WXYA8Z76BA7E
title: Feature flag platforms
slug: feature-flag-platforms
owner: user-a
co_owners: []
status: stable
tags: [feature-flags, release, vendors]
created: 2026-06-11
updated: 2026-11-05
reviewed: 2026-11-05
summary: Comparing hosted and open source feature flag platforms on targeting, audit trail, SDK overhead and cost per seat.
related: []
---

## TL;DR

- Open standards keep vendor switching cheap.
- Flag cleanup matters more than the vendor.
- Budget for audit logs; they are usually a paid tier.

## Findings

- **2026-06-12** (medium) Local evaluation removes a network call per flag check. [^s1]
- **2026-08-19** (medium) 43% of our flags were older than six months and fully rolled out. [^s2]
- **2026-11-05** (high) A vendor-neutral SDK let us swap providers in two days during the trial. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Flag evaluation guide — https://example.com/flags/evaluation — retrieved 2026-06-12
[^s2]: Flag audit — https://example.com/internal/flag-audit — retrieved 2026-08-19

## Changelog

- 2026-11-05 — @user-a re-verified
- 2026-06-11 — @user-a created the topic
