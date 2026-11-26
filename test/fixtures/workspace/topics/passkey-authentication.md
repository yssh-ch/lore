---
id: tp_01KV14FZWEG868TX57F9BK2E44
title: "Passkey authentication"
slug: passkey-authentication
owner: user-d
co_owners: []
status: active
tags: [security, authentication, passkeys]
created: 2026-10-02
updated: "2026-11-21"
reviewed: 2026-11-21
summary: "Adding passkeys to sign-in: platform support, account recovery, cross-device flows and how to phase out passwords."
related: []
ticket: SEC-118
---

## TL;DR

- Offer passkeys after a successful sign-in, not before.
- Recovery is the hard part, not sign-in.
- Keep a second factor for support-assisted recovery.

## Findings

- **2026-10-03** (high) Passkeys resist phishing because the credential is bound to the domain. [^s1]
- **2026-10-27** (medium) Prompting right after sign-in got 4x the enrolment of the settings page. [^s2]
- **2026-11-21** (low) Cross-device sign-in confused two of five people in hallway tests. [^s2]

## Open Questions

- [ ] What does support do when someone loses every device? (asked by @user-e, Q-0011)

## Decisions

## Sources

[^s1]: Passkey primer — https://example.com/passkeys/primer — retrieved 2026-10-03
[^s2]: Enrolment experiment — https://example.com/internal/passkey-enrolment — retrieved 2026-10-27

## Changelog

- 2026-11-21 — @user-d added a finding (low): Cross-device sign-in confused two of five
- 2026-10-02 — @user-d created the topic
