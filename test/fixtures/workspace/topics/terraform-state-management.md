---
id: tp_01KVHBDZDDH2Q170R1MHCWAG1E
title: Terraform state management
slug: terraform-state-management
owner: user-f
co_owners: []
status: stable
tags: [terraform, infrastructure]
created: 2026-02-25
updated: 2026-10-12
reviewed: 2026-10-12
summary: "Structuring Terraform state for several teams: remote backends, locking, splitting stacks, and recovering from drift."
related: []
---

## TL;DR

- One state per environment and system.
- Lock everything, always.
- Detect drift nightly.

## Findings

- **2026-02-26** (high) A single shared state made every plan slow and every mistake wide. [^s1]
- **2026-05-30** (medium) Nightly drift detection found 17 manual changes in the first week. [^s2]
- **2026-10-12** (medium) Moved blocks let us split a stack without recreating resources. [^s1]

## Open Questions

## Decisions

## Sources

[^s1]: State guidance — https://example.com/terraform/state — retrieved 2026-02-26
[^s2]: Drift report — https://example.com/internal/drift-report — retrieved 2026-05-30

## Changelog

- 2026-10-12 — @user-f re-verified
- 2026-02-25 — @user-f created the topic
