---
id: tp_01KX291GJFTDYH4Q1W49V14VQ3
title: LLM evaluation methods
slug: llm-evaluation-methods
owner: user-b
co_owners: [user-a]
status: active
tags: [ai, llm, evaluation, quality]
created: 2026-09-16
updated: 2026-11-17
reviewed: 2026-11-17
summary: "Evaluating LLM features: golden sets, model-graded rubrics, pairwise comparison, and keeping evaluation cheap enough to run on every change."
related: [rag-chunking-strategies]
---

## TL;DR

- Fifty good examples beat a thousand random ones.
- Calibrate model graders against people.
- Run the small set on every pull request, the large set weekly.

## Findings

- **2026-09-17** (high) Model graders agreed with people 87% of the time with a rubric, 64% without. [^s1]
- **2026-10-24** (medium) Pairwise comparison caught regressions that absolute scores missed. [^s1]
- **2026-11-17** (medium) A 50-example set runs in 90 seconds and catches most breakage. [^s1]

## Open Questions

## Decisions

## Sources

[^s1]: Evaluation log — https://example.com/internal/eval-log — retrieved 2026-09-17

## Changelog

- 2026-11-17 — @user-a added a finding (medium): A 50-example set runs in 90 seconds
- 2026-09-16 — @user-b created the topic
