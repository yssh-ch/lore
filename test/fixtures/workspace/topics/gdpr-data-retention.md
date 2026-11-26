---
id: tp_01KVN2APFCD25G23T1EQZF2RV1
title: GDPR data retention
slug: gdpr-data-retention
owner: user-e
co_owners: []
status: stable
tags: [compliance, privacy, gdpr]
created: 2026-04-14
updated: 2026-10-31
reviewed: 2026-10-31
summary: How long we may keep personal data under GDPR, deletion in backups and the warehouse, and documenting a retention schedule.
related: [soc2-evidence-collection]
---

## TL;DR

- Write down a purpose and a period for each data set.
- Backups need a documented expiry, not instant deletion.
- Warehouse copies are the usual gap.

## Findings

- **2026-04-15** (high) Retention must be tied to a stated purpose rather than a fixed legal number. [^s1]
- **2026-06-27** (medium) Counsel accepts backup expiry within 35 days if restores re-apply deletions. [^s2]
- **2026-10-31** (high) Four warehouse tables held personal data past the schedule. [^s3]

## Open Questions

## Decisions

- 2026-11-04 — Retention schedule v2 adopted. Rationale: audit found four overdue tables.

## Sources

[^s1]: Regulation text and guidance — https://example.com/gdpr/retention — retrieved 2026-04-15
[^s2]: Counsel note — https://example.com/internal/counsel-retention — retrieved 2026-06-27
[^s3]: Warehouse audit — https://example.com/internal/pii-audit — retrieved 2026-10-31

## Changelog

- 2026-10-31 — @user-e re-verified
- 2026-04-14 — @user-e created the topic
