/**
 * Default templates/topic.md. `{{name}}` is replaced when a topic is created;
 * inside the frontmatter the value is written as YAML.
 */
export const TOPIC_TEMPLATE = `---
id: {{id}}
title: {{title}}
slug: {{slug}}
owner: {{owner}}
co_owners: []
status: active
tags: {{tags}}
created: {{date}}
updated: {{date}}
reviewed: {{date}}
summary: {{summary}}
related: {{related}}
---

## TL;DR

<!-- 3–7 bullets a newcomer can act on. Keep this current. -->

## Findings

<!-- Dated, with a confidence tag and a source: - **2026-11-25** (high) What you learned. [^s1] -->

## Open Questions

<!-- Still being investigated: - [ ] Question text (asked by @handle, Q-0042) -->

## Decisions

<!-- What the team decided because of this research, with date and rationale. -->

## Sources

<!-- One per line: [^s1]: Title — URL — retrieved 2026-11-25 -->

## Changelog
`;
