# Decisions

Numbered architecture decision records. One decision per file.

An accepted ADR is never rewritten. When its decision stands but is refined, add a dated
amendment section at the end, leave the original text as written, and mark the status
"Accepted, amended YYYY-MM-DD". When its decision is reversed, write a new ADR that
supersedes it and link both ways.

| # | Decision | Status |
|---|---|---|
| [0001](0001-record-set-over-crdt-library.md) | Hand-rolled grow-only record set, not Loro or Yjs | Accepted |
| [0002](0002-version-vectors-not-hlc.md) | Causality by version vectors; wall clock is display only | Accepted, amended twice 2026-11-16 |
| [0003](0003-edit-vs-delete.md) | Expense as a version graph; concurrent edit and delete is a surfaced conflict | Superseded by 0016 |
| [0004](0004-settlement-causality.md) | Payments are fixed amounts; the barrier is a causal classification | Accepted, amended 2026-11-25 (twice), 2026-12-08 and 2026-12-10 |
| [0005](0005-debt-simplification.md) | Exact minimum-transfer plan up to 12 people, greedy above | Accepted, amended 2026-11-16, 2026-11-25, 2026-12-07, 2026-12-11 |
| [0006](0006-currency.md) | Group currency; rate frozen into the expense version | Accepted, amended 2026-11-25 and 2026-12-11 (twice) |
| [0007](0007-auth-model.md) | Device keys, members separate from devices, invites in the ledger | Accepted, amended 2026-11-21, 2026-11-26 and 2026-12-04 |
| [0008](0008-sync-server.md) | Raw Cloudflare Durable Objects, one per group | Accepted, amended 2026-11-20 |
| [0009](0009-sync-protocol.md) | Version-vector delta exchange over a star topology, JSON frames | Accepted, amended 2026-11-16 (twice), 2026-11-20 and 2026-12-13 |
| [0010](0010-adapter-interfaces.md) | Storage, Transport, Signer and Runtime interfaces | Accepted, amended 2026-11-16, 2026-12-24 |
| [0011](0011-app-shell.md) | Vite SPA PWA, not Next.js | Accepted, amended 2026-11-26, 2026-12-12 |
| [0012](0012-tailwind-theme.md) | Tailwind v4 with emptied namespaces and bound type utilities | Accepted, amended 2026-11-21 and 2026-11-23; visual parts superseded by 0020 |
| [0013](0013-reconnect-and-presence.md) | Full-jitter backoff, chunked catch-up, TTL presence | Accepted, amended 2026-12-11 (twice), 2026-12-12, 2026-12-13 and 2026-12-19 |
| [0014](0014-storage-eviction.md) | Warn on risk, export, recover by re-invite | Accepted, amended 2026-12-12 |
| [0015](0015-web-state.md) | The replica is the store; no query cache, no animation library | Accepted; motion half superseded by 0025 |
| [0016](0016-expense-merge-rules.md) | Expense merge rules: a version carries only the groups it changes | Accepted, supersedes 0003; amended 2026-11-23 |
| [0017](0017-server-state-and-hibernation.md) | The relay rebuilds its set from SQLite; a session survives hibernation as a saved lower bound | Accepted |
| [0018](0018-auth-handshake.md) | A signed nonce before `ready`; only the creator's key binds an empty group | Accepted, amended 2026-12-04 |
| [0019](0019-invite-redemption.md) | A signed `redeem` in place of `auth`; the server learns invites from records | Accepted, amended 2026-11-26, 2026-12-12 |
| [0020](0020-visual-redesign.md) | Visual redesign: Kitchen Table; the rules kept, the look replaced | Accepted, supersedes the visual parts of 0012; amended 2026-11-23 (three times) |
| [0021](0021-invite-links-and-joining.md) | Invite links carry a hint; a joined device writes its bind and name once it holds its member | Accepted, amended 2026-11-26, 2026-12-12 |
| [0022](0022-removing-a-phone-and-revoking-an-invite.md) | A member removes their own phones; anyone revokes an invite; the server reads both | Accepted, amended 2026-12-05 and 2026-12-13 |
| [0023](0023-one-tab-writes-at-a-time.md) | One tab writes at a time: a Web Lock, handed over on request | Accepted, amended 2026-12-25 |
| [0024](0024-web-app-on-pages.md) | The web app is hosted on Cloudflare Pages, not as a Worker | Accepted, amended 2026-12-16 |
| [0025](0025-motion.md) | Motion shows cause and effect, built on the platform with no library | Accepted, supersedes the motion half of 0015; amended 2026-12-17, 2026-12-18 |

## Template

```md
# NNNN — Title

**Status:** Proposed | Accepted | Superseded by NNNN
**Date:** YYYY-MM-DD

## Context
What forced a decision. Facts, not opinions.

## Options
Each option, with what it costs.

## Decision
What we chose, and why the others lost.

## Consequences
What is now easier, harder, or ruled out.

## Revisit if
The observable condition that should reopen this.
```
