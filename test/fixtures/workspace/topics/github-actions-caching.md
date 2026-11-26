---
id: tp_01KX0JNFP980S9CNMMCNGEMAXD
title: GitHub Actions caching
slug: github-actions-caching
owner: user-c
co_owners: []
status: stable
tags: [ci, github-actions, performance]
created: 2026-05-19
updated: 2026-10-28
reviewed: 2026-10-28
summary: What to cache in GitHub Actions, how keys and restore keys resolve, and when caching makes builds slower.
related: [github-actions-self-hosted-runners]
---

## TL;DR

- Key on the lockfile hash.
- Cache the package manager store, not node_modules.
- Skip caching when download time exceeds install time.

## Findings

- **2026-05-20** (high) Caches are scoped to branches, with fallback to the default branch. [^s1]
- **2026-08-03** (medium) Caching node_modules saved 20 s and cost 35 s to upload. [^s2]
- **2026-10-28** (medium) Docker layer caching cut image builds from 6 to 2 minutes. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Cache action docs — https://example.com/actions/cache — retrieved 2026-05-20
[^s2]: CI timing sheet — https://example.com/internal/ci-timings — retrieved 2026-08-03

## Changelog

- 2026-10-28 — @user-c re-verified
- 2026-05-19 — @user-c created the topic
