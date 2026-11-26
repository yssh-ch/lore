---
# Hand-maintained. Keep the comments!
title:    "Quirky: a topic with 'odd' formatting"
id: tp_01KTEST00000000000000GLD01   # never changes
slug: topic
owner: user-a
co_owners:
    - user-b      # covers holidays
status: active
tags:
- one
- 'two'
updated: 2026-11-25    # lore sets this
created:   2026-09-01
summary: >
  Folded summary that
  spans lines.

related: [ ]
x-custom: {keep: "this", and: [this, 2]}
---


# A stray top-level title

Some   text with   irregular  spacing and a hard break.  
Next line after the break.

## TL;DR
* star bullet
* another one	<-- a tab

Findings
--------

Intro paragraph that cites its source [^a].

* **2026-09-02** (high) First finding,
  wrapped by hand
  over three lines. [^a]

* **2026-09-03** (low) Second finding with `## Findings` in code. [^s2]
    ```md
    ## Sources
    [^s7]: not a real definition
    ```

* **2026-11-25** (medium) A new finding next to odd formatting. [^s3]

## Notes   (a section Lore does not know)

| a | b |
|---|:-:|
| 1 |  2|

1) ordered
2) list

> ## Changelog
> quoted, so not the real section

## Sources

[^a]: Hand-written source, no URL
[^s2]: Title — https://example.com/two — retrieved 2026-09-03

<!-- keep this comment -->

[^s3]: New page — https://example.com/new — retrieved 2026-11-25

## Changelog

+ 2026-11-25 — @user-a added a finding (medium): A new finding next to odd formatting.
+ 2026-09-03 — plus-style bullet
+ 2026-09-02 — second



