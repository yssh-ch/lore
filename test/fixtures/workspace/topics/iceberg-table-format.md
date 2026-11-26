---
id: tp_01KX2A66W8ACBVP6XHA0C6B00A
title: Iceberg table format
slug: iceberg-table-format
owner: user-c
co_owners: []
status: active
tags: [lakehouse, iceberg, storage]
created: 2026-08-22
updated: 2026-11-08
reviewed: 2026-11-08
summary: "Evaluating Apache Iceberg for the data lake: snapshots, schema evolution, catalog choice, compaction and engine support."
related: [parquet-file-sizing, duckdb-for-local-analytics]
---

## TL;DR

- Schema evolution by column id is the reason to adopt it.
- Catalog choice is the hardest decision to reverse.
- Plan compaction from day one.

## Findings

- **2026-08-24** (high) Columns are tracked by id, so renames and reorders do not rewrite data. [^s1]
- **2026-10-02** (medium) Streaming writes produced 40,000 small files a day until compaction was scheduled. [^s2]
- **2026-11-08** (medium) Every engine we use can read it; write support is uneven. [^s1]

## Open Questions

## Decisions

## Sources

[^s1]: Table spec — https://example.com/iceberg/spec — retrieved 2026-08-24
[^s2]: Lake pilot notes — https://example.com/internal/lake-pilot — retrieved 2026-10-02

## Changelog

- 2026-11-08 — @user-c added a finding (medium): Every engine we use can read it
- 2026-08-22 — @user-c created the topic
