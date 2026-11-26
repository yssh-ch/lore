---
id: tp_01KX8KJ6RHY8VQMM06GVN5ARVG
title: Change data capture options
slug: change-data-capture-options
owner: user-d
co_owners: []
status: active
tags: [cdc, streaming, postgres]
created: 2026-09-01
updated: 2026-11-15
reviewed: 2026-11-15
summary: >-
  Options for streaming changes out of Postgres into the warehouse: log-based
  connectors, managed services and polling, with cost and failure modes.
related: [postgres-logical-replication, kafka-consumer-lag]
---

## TL;DR

- Log-based capture is the only option that sees deletes reliably.
- Managed services cost more but remove the on-call load.
- Watch replication slots: a stuck consumer fills the disk.

## Findings

### How it works

- **2026-09-02** (high) Polling by updated_at misses hard deletes and rows changed twice between polls. [^s1]

### What we measured

- **2026-10-11** (medium) Managed capture cost about 2.3x self-hosting at our volume, before staff time. [^s2]
- **2026-11-15** (high) An abandoned replication slot retained 240 GB of WAL in staging. [^s3]

## Open Questions

## Decisions

## Sources

[^s1]: CDC patterns — https://example.com/cdc/patterns — retrieved 2026-09-02
[^s2]: Vendor quotes — https://example.com/internal/cdc-quotes — retrieved 2026-10-11
[^s3]: Staging disk alert — https://example.com/internal/staging-disk — retrieved 2026-11-15

## Changelog

- 2026-11-15 — @user-d added a finding (high): An abandoned replication slot
- 2026-09-01 — @user-d created the topic
