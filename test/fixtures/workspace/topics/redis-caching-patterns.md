---
id: tp_01KXGM75RZEMX3RT2HHJX1B2D0
title: Redis caching patterns
slug: redis-caching-patterns
owner: user-d
co_owners: []
status: stable
tags: [redis, caching, performance]
created: 2025-12-04
updated: 2026-04-30
reviewed: 2026-04-30
summary: Cache-aside versus write-through in Redis, stampede protection, eviction policies and sensible expiry times.
related: []
---

## TL;DR

- Cache-aside with jittered expiry is the default.
- Use a lock or early refresh for hot keys.
- Never cache without an expiry.

## Findings

- **2025-12-06** (high) Identical expiry times cause synchronized misses; jitter fixes it. [^s1]
- **2026-02-14** (medium) Early probabilistic refresh removed the hourly latency spike. [^s2]
- **2026-04-30** (medium) allkeys-lfu beat allkeys-lru on our traffic by 6 points of hit rate. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Caching strategies — https://example.com/redis/patterns — retrieved 2025-12-06
[^s2]: Cache experiment — https://example.com/internal/cache-experiment — retrieved 2026-02-14

## Changelog

- 2026-04-30 — @user-d marked stable
- 2025-12-04 — @user-d created the topic
