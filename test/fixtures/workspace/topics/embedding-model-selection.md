---
id: tp_01KV8WKDZ67KQGD4RB0P56112C
title: Embedding model selection
slug: embedding-model-selection
owner: user-b
co_owners: []
status: stable
tags: [ai, embeddings, search]
created: 2026-03-27
updated: 2026-08-01
reviewed: 2026-08-01
summary: "Choosing an embedding model for search and clustering: dimension, multilingual quality, hosting and re-embedding cost."
related: [rag-chunking-strategies]
---

## TL;DR

- Benchmark on your own queries.
- Smaller dimensions are usually enough.
- Plan for re-embedding before you start.

## Findings

- **2026-03-28** (medium) Public leaderboard rank did not predict rank on our queries. [^s1]
- **2026-06-09** (medium) Truncating to 512 dimensions lost under 1 point of recall. [^s1]
- **2026-08-01** (high) Re-embedding 12 million documents took 19 hours. [^s2]

## Open Questions

## Decisions

## Sources

[^s1]: Embedding bake-off — https://example.com/internal/embedding-bakeoff — retrieved 2026-03-28
[^s2]: Re-embedding run log — https://example.com/internal/reembed-log — retrieved 2026-08-01

## Changelog

- 2026-08-01 — @user-b marked stable
- 2026-03-27 — @user-b created the topic
