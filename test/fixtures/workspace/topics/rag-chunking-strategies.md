---
id: tp_01KSYSV67H94BZ46SC49AK8Y5Q
title: RAG chunking strategies
slug: rag-chunking-strategies
owner: user-b
co_owners: []
status: active
tags: [ai, rag, search]
created: 2026-08-18
updated: 2026-11-11
reviewed: 2026-11-11
summary: "How to split documents for retrieval-augmented generation: fixed size, structural and semantic chunking, overlap, and adding context to chunks."
related: [embedding-model-selection, llm-evaluation-methods]
---

## TL;DR

- Split on document structure first.
- Prepend the heading path to every chunk.
- Overlap helps less than people expect.

## Findings

- **2026-08-19** (high) Splitting on headings beat fixed 512-token chunks on our support set by 14 points of recall. [^s1]

  ```python
  # not a section: ## Findings
  chunks = split_on_headings(doc, max_tokens=512)
  ```

- **2026-09-25** (medium) Prepending the heading path added 6 points more. [^s1]

  | strategy | recall |
  | --- | ---: |
  | fixed | 0.61 |
  | headings | 0.75 |

- **2026-11-11** (low) Overlap above 10% changed nothing measurable. [^s1]

## Open Questions

- [ ] Do tables need their own strategy? (asked by @user-e, Q-0013)

## Decisions

## Sources

[^s1]: Retrieval evaluation — https://example.com/internal/rag-eval — retrieved 2026-08-19

## Changelog

- 2026-11-11 — @user-b added a finding (low): Overlap above 10% changed nothing
- 2026-08-18 — @user-b created the topic
