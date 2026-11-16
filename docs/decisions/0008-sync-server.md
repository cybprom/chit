# 0008 — Raw Cloudflare Durable Objects, one per group

**Status:** Accepted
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
