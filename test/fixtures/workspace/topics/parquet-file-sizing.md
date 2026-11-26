---
id: tp_01KX5AWY9XYPBNC7HNTZ6KXAS3
title: Parquet file sizing
slug: parquet-file-sizing
owner: user-c
co_owners: []
status: stable
tags: [storage, parquet, performance]
created: 2026-01-16
updated: 2026-05-28
reviewed: 2026-05-28
summary: What Parquet file and row group sizes work best for scans and for selective reads, and how compression codecs compare.
related: [iceberg-table-format]
---

## TL;DR

* Aim for files of 128–512 MB.
* Row groups near 128 MB balance scans and pruning.
* Zstandard level 3 is a good default.


## Findings

* **2026-01-18** (high) Many small files make planning slower than reading. [^s1]
* **2026-03-22** (medium) Zstandard level 3 was 22% smaller than Snappy with similar read time. [^s2]
* **2026-05-28** (medium) Sorting by the filter column doubled row group pruning. [^s2]


## Open Questions


## Decisions


## Sources

[^s1]: Parquet layout notes — https://example.com/parquet/layout — retrieved 2026-01-18
[^s2]: Codec benchmark — https://example.com/internal/codec-bench — retrieved 2026-03-22


## Changelog

* 2026-05-28 — @user-c marked stable
* 2026-01-16 — @user-c created the topic
