---
id: tp_01KTB1GBS3F7BWP4S44235QT6W
title: LLM prompt caching
slug: llm-prompt-caching
owner: user-b
co_owners: []
status: active
tags: [ai, llm, cost, caching]
created: 2026-10-06
updated: 2026-11-22
reviewed: 2026-11-22
summary: "Reducing LLM cost and latency with prompt caching: what can be cached, how to order prompts, and how to measure the hit rate."
related: [rag-chunking-strategies]
---

## TL;DR

- Put stable content first and changing content last.
- Measure hit rate per route.
- Short-lived caches suit chat; longer ones suit batch.

## Findings

- **2026-10-07** (high) Only an identical prefix is reused, so one changed token early on loses the rest. [^s1]
- **2026-10-31** (high) Moving the timestamp to the end raised our hit rate from 12% to 81%. [^s2]
- **2026-11-22** (medium) Tool definitions count toward the prefix and must keep a stable order. [^s1]

## Open Questions

## Decisions

## Sources

[^s1]: Prompt caching guide — https://example.com/llm/prompt-caching — retrieved 2026-10-07
[^s2]: Hit rate dashboard — https://example.com/internal/cache-hit-rate — retrieved 2026-10-31

## Changelog

- 2026-11-22 — @user-b added a finding (medium): Tool definitions count toward the prefix
- 2026-10-06 — @user-b created the topic
