# 0013 — Full-jitter backoff, chunked catch-up, TTL presence

**Status:** Accepted
**Date:** 2026-11-14

## Context

Two things most sync demos skip.

**Reconnect storms.** Venue wifi returns and thirty devices reconnect within the same
second. Each wants to send what it wrote offline and receive what it missed. If every
client retries on the same schedule they arrive in waves. If the server answers each with
one large frame it stalls its single thread.

**Ghost presence.** A device that vanishes without closing its socket (tunnel, dead
battery, backgrounded tab) leaves "Inés is adding something" on everyone's screen.

## Options

**Backoff.** (a) Fixed delay. (b) Exponential. (c) Exponential with full jitter: wait a
uniformly random time between zero and the exponential cap. (a) and (b) synchronise
clients; (c) spreads them.

**Catch-up.** (a) One frame with everything. (b) Bounded chunks with acknowledgement.

**Broadcast.** (a) Relay each ingested record to each socket immediately. (b) Coalesce
per socket over a short window.

**Presence.** (a) Trust socket close events. (b) Heartbeat with a time-to-live.
(c) Put presence in the ledger. (c) would make ephemeral state permanent.

## Decision

- **Client:** full-jitter exponential backoff, implemented once in the core's driver
  using `Runtime` for time and randomness. Base and cap are constants. The delay resets
  after a session reaches the live phase, not merely on socket open.
- **Catch-up:** bounded chunks in both directions. The server yields between chunks so
  other sockets are served.
- **Broadcast:** the server coalesces outgoing records per socket over a short window,
  so thirty devices uploading at once produce a few frames each, not hundreds.
- **Ingest:** persist, then acknowledge, then relay. A crash loses nothing acknowledged.
- **Presence:** clients send a small heartbeat while the user is doing something others
  might care about. The server holds presence in memory with a TTL and reaps on expiry.
  Presence is never written to storage and never enters the fold.
- **Hibernation:** presence is lost when the object hibernates. That is correct: no
  traffic for that long means nobody is adding anything.

Constants (base delay, cap, chunk size, coalescing window, heartbeat interval, TTL) are
set from measurement and recorded here when chosen.

## Consequences

- A storm degrades into a queue instead of a stall.
- Presence can be up to one TTL stale. The design treats it as a whisper (sync state 05),
  so staleness of a few seconds is acceptable.
- The backoff test runs under a fake clock and asserts the distribution, not one value.
- The thirty-reconnect benchmark for the writeup is the same harness as the test.

## Revisit if

- The storm benchmark shows the server's single thread saturating below thirty devices.
- Mobile browsers throttle heartbeats in the background enough to cause visible flapping.
