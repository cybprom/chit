# 0013 — Full-jitter backoff, chunked catch-up, TTL presence

**Status:** Accepted, amended 2026-12-11 (constants measured; see the Amendment at the end)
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

## Amendment 2026-12-11 — constants, measured

**Backoff.** `base` 500 ms, `cap` 30 s, unchanged. The driver's test runs 400 drivers that
lose the server at the same instant under a fake clock: every first retry falls in
`[0, base)`, each quarter of that window takes at least 18% of them, and no millisecond
takes 4%; over fifty drivers refused for 12 s every gap stays under the exponential cap
and grows to it. Mutations caught: a fixed delay, a reset on connect, no cap. The storm
below does not exercise backoff, because a server that accepts every connection never
makes a client retry; a crowd retrying after a server restart is the case backoff exists
for, and the test is its evidence.

**Catch-up.** Chunk 256 records, one in flight per direction, as built. The server yields
between chunks because each waits for its acknowledgement: no single event sends more
than one chunk per socket.

**Broadcast coalescing.** Window 50 ms. Records ingested within the window reach each
other socket in one `grew()`; the writer is acknowledged at once (persist, ack, relay is
kept). One chunk in flight already coalesces whatever arrives during a round trip, so the
window only matters when acks come back faster than writes arrive. Measured on the
storm below with bare clients, five runs each:

| window | frames in, all phones | bytes in | converge median / p95 | 31st phone's ack during, p95 / max |
|---|---|---|---|---|
| 0 | 742 | 94.7 MB | 1315 / 1368 ms | 60 / 61 ms |
| 25 ms | 605 | 85.1 MB | 1261 / 1382 ms | 57 / 64 ms |
| 50 ms | 560 | 85.0 MB | 1251 / 1346 ms | 77 / 94 ms |
| 100 ms | 530 | 85.2 MB | 1274 / 2436 ms | 187 / 606 ms |

50 lost to 100 on the convergence tail and the 31st phone's worst ack; it costs any live
write at most 50 ms before others see it, which nobody can perceive. 0 lost on frames and
bytes. A window lost to eviction loses nothing: each resumed session sends what its
attachment says the client lacks (ADR-0017).

**Server stall.** A bound session owed a frame (handshake, a chunk unacknowledged)
that hears nothing for 15 s, the client's own `STALL_MS`, is closed with `stalled`. The
time it last heard is kept in the socket's attachment, so the wait survives a sleep. It
is swept by the same timer and every-event sweep as the auth timeout (ADR-0018, option H),
not by an alarm: an alarm would survive eviction, but costs a row written each time it is
set, and a stalled socket on a sleeping object costs nothing until the next event, which
sweeps it.

### The storm

`bench/storm.ts`: 30 phones join one group, go offline, and each writes 60 expenses (one
a minute for an hour; 1893 records in the group); then all connect at uniformly random
moments within one second. Converged: every phone holds every record written before the
storm. A 31st phone stays live throughout and writes every 250 ms; its ack latency is the
server's responsiveness. Each phone is a worker thread with its own WebSocket. "Full":
each phone is a `Replica` with a `SyncDriver`; "bare": each is the core's client `Session`
over a `RecordSet`, the same frames without a fold, which isolates the server. The 31st
phone is always bare. Seed 20261211.

Local, `wrangler dev`, Apple M1 Pro (8 cores), Node 24.6, 20 runs each:

| | converge median / p95 | frames in / out | bytes in / out | 31st phone's ack before / during, p95 |
|---|---|---|---|---|
| bare | 1170 / 1354 ms | 576 / 546 | 85.1 MB / 3.5 MB | 7 / 53 ms (max 104) |
| full | 4743 / 7899 ms | 527 / 497 | 85.6 MB / 3.4 MB | 16 / 440 ms (max 1566) |

Full-mode time is the phones' folds, not the server: 31 phones' folds share eight cores
(2.7–5.7 s of fold per phone), and `wrangler dev` shares them too. On real phones each
folds on its own CPU. Each phone downloads ~2.8 MB, about 1.5 KB a record against ~400 B in a
four-phone group (`bench/fold.ts`): the difference is `deps`, a vector with an entry per
phone. Out of scope here (it is the protocol), and recorded for ADR-0002.

Deployed, from GitHub Actions (ubuntu-latest, 2 vCPU AMD EPYC, Node 24.22) against the
benchmarks' Worker (the production relay in a separate namespace), commit 15fc0db, bare
phones, 12 runs; each run's group deleted after it:

| | converge median / p95 | frames in / out | bytes in / out | 31st phone's ack before / during, p95 |
|---|---|---|---|---|
| bare | 2388 / 4127 ms | 531 / 501 | 93.5 MB / 3.7 MB | 87 / 224 ms (max 481) |

Eleven runs converged in 2.3–2.5 s and one in 4.1 s (737 frames: its phones' acks came
back fast enough to split chunks). The 31st phone's writes were acknowledged throughout,
at worst in under half a second: the single thread queues the storm, it does not stall.
Twelve, not twenty, because the free plan allows 100,000 SQLite rows written a day and a
run writes ~4,000 (2.1 per record: the row and its unique index; deleting costs no rows);
the remaining runs, and full-Replica phones deployed, are still to do.

Free-plan cost per storm run: ~4,000 rows written, almost no rows read (twelve runs read
~470: each group is new and never wakes), and ~93 MB out of Cloudflare, which is not billed.
