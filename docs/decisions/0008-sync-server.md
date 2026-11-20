# 0008 — Raw Cloudflare Durable Objects, one per group

**Status:** Accepted, amended 2026-11-20 (see the amendment at the end)
**Date:** 2026-11-14

## Context

The server relays records between a group's devices, stores them so a late joiner can
catch up, and enforces the auth boundary. It needs a single consistency point per group
and must not fall over when thirty devices reconnect at once.

The brief asked for a comparison of Durable Objects and PartyKit. That comparison has
changed: Cloudflare acquired PartyKit in 2024, and its successor, PartyServer, is a
library that runs on Durable Objects. The choice is now between the platform and a thin
layer on the same platform.

## Options

**A. Raw Durable Objects.** One object per group id. Single-threaded, so ingest is
serialised without locks. SQLite storage inside the object. Hibernating WebSockets, so an
idle group costs nothing. More boilerplate: routing, socket lifecycle, hibernation
attachment state.

**B. PartyServer on Durable Objects.** Same runtime. Adds room routing, lifecycle hooks,
broadcast helpers, and a unified hibernation API. Less code. One more dependency between
us and the behaviour we need to reason about.

**C. A Node process with `ws` and SQLite on a VPS.** Everything explicit, runs anywhere.
We would build sharding, single-writer-per-group and scale-to-zero ourselves.

## Decision

**A.**

The parts PartyServer hides are the parts this project needs to show it understands:
how a socket survives hibernation, where per-connection state lives, what happens to
in-memory presence when the object is evicted. The server is small enough that the saved
boilerplate is a few dozen lines. B loses on that trade, not on quality. C loses because
one-object-per-group already gives the sharding and the single-threaded consistency
point for free.

## Consequences

- Natural sharding and no cross-group contention.
- Vendor-specific server. The protocol (ADR-0009) is plain JSON over WebSocket, so the
  client and the core do not know or care.
- In-memory state (presence, pending broadcasts) is lost on hibernation or eviction and
  must be reconstructible or disposable.
- Local development uses `wrangler dev`. Benchmarks must be run against the deployed
  service as well, because local timing is not representative.
- Free-plan limits apply. To be checked before anything depends on them.

## Revisit if

- A requirement appears that needs cross-group queries or a long-lived process.
- Hibernation makes presence reaping unreliable in a way alarms cannot fix.
- Someone wants to self-host. Then implement option C against the same protocol.

## Amendment — 2026-11-20: free-plan limits, checked

The Consequences say free-plan limits are "to be checked before anything depends on
them". Checked against Cloudflare's Durable Objects pricing and limits pages on
2026-11-20. The text above is left as written.

| Limit (Workers Free) | Value | What it means here |
|---|---|---|
| Storage backend | SQLite-backed classes only | `new_sqlite_classes` in the migration |
| Requests | 100,000 a day | Incoming WebSocket messages count at 20:1; outgoing are free |
| Duration | 13,000 GB-s a day | Hibernation avoids it for idle sockets |
| SQLite rows read | 5 million a day | The relay reads every row on each wake (ADR-0017) |
| SQLite rows written | 100,000 a day | One row per record; whether the `(replica, seq)` index counts as a second is not stated, and is to be measured |
| Stored data | 5 GB per account | Records are never deleted (I1) |
| Received WebSocket message | 32 MiB | A 256-record chunk is far below it |
| Socket attachment | 16 KiB | The relay saves at most 8 KiB (ADR-0017) |
| CPU | 30 s per event, reset by each message | Not near it |

Two points the documentation leaves open: the per-object storage limit on the free plan
(the limits table says 10 GB, an FAQ on the same page says 1 GB), and whether local
`wrangler dev` evicts hibernated objects. Neither affects anything built so far.

Limits reset daily at 00:00 UTC, and an operation past a limit fails with an error.
The limits are per account, so every group on it stops syncing for the rest of the
day rather than costing money. The
client's driver treats the resulting close as retryable and backs off.
