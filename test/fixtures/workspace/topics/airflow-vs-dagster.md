---
id: tp_01KSW2ZWPAJ17ZV2YYKJJEGB3F
title: Airflow vs Dagster
slug: airflow-vs-dagster
owner: user-f
co_owners: []
status: stable
tags: [orchestration, pipelines]
created: 2026-03-18
updated: 2026-10-21
reviewed: 2026-10-21
summary: "Comparison of Airflow and Dagster for scheduling our pipelines: developer experience, asset lineage, backfills and what migration would cost."
related: []
---

## TL;DR

- Stay on Airflow for existing DAGs; new asset-style pipelines go to Dagster.
- Backfills are the biggest practical difference.
- Migration of all 64 DAGs was estimated at nine engineer weeks.

## Findings

### Asset lineage is built in to Dagster and an add-on in Airflow (high) [^s1]

2026-03-20. Asset lineage is built in to Dagster and an add-on in Airflow.

### Local development was faster to set up with Dagster for all three people who tried (medium) [^s2]

2026-05-07. Local development was faster to set up with Dagster for all three people who tried.

### Migration estimate: nine engineer weeks for 64 DAGs (medium) [^s2]

2026-10-21. Migration estimate: nine engineer weeks for 64 DAGs, mostly sensors.

## Open Questions

## Decisions

- 2026-10-21 — Do not migrate existing DAGs this year. Rationale: cost outweighs benefit.

## Sources

[^s1]: Orchestrator feature comparison — https://example.com/orchestration/compare — retrieved 2026-03-20
[^s2]: Team trial write-up — https://example.com/internal/orchestrator-trial — retrieved 2026-05-07

## Changelog

- 2026-10-21 — @user-f recorded the decision
- 2026-03-18 — @user-f created the topic
