# 0013 — Full-jitter backoff, chunked catch-up, TTL presence

**Status:** Accepted, amended twice on 2026-12-11 (constants measured; presence and a dead link built; see the amendments at the end); deployed storm completed to 20 runs 2026-12-12; byte figures relabelled 2026-12-12; retry on the platform's hint 2026-12-13; activity said when the task ends 2026-12-19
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
| 0 | 742 | 92.5 MiB | 1315 / 1368 ms | 60 / 61 ms |
| 25 ms | 605 | 83.1 MiB | 1261 / 1382 ms | 57 / 64 ms |
| 50 ms | 560 | 83.0 MiB | 1251 / 1346 ms | 77 / 94 ms |
| 100 ms | 530 | 83.2 MiB | 1274 / 2436 ms | 187 / 606 ms |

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
| bare | 1170 / 1354 ms | 576 / 546 | 83.1 MiB / 3.4 MiB | 7 / 53 ms (max 104) |
| full | 4743 / 7899 ms | 527 / 497 | 83.6 MiB / 3.3 MiB | 16 / 440 ms (max 1566) |

Full-mode time is the phones' folds, not the server: 31 phones' folds share eight cores
(2.7–5.7 s of fold per phone), and `wrangler dev` shares them too. On real phones each
folds on its own CPU. Each phone downloads ~2.8 MiB, about 1.5 KiB a record against ~400 B in a
four-phone group (`bench/fold.ts`): the difference is `deps`, a vector with an entry per
phone. Out of scope here (it is the protocol), and recorded for ADR-0002.

Deployed, from GitHub Actions (ubuntu-latest, 2 vCPU AMD EPYC, Node 24.22) against the
benchmarks' Worker (the production relay in a separate namespace), bare phones, 20 runs
on two days, because the free plan allows 100,000 SQLite rows written a day and a run
writes ~4,000 (2.1 per record: the row and its unique index; deleting costs no rows).
Each run's group was deleted after it, and afterwards no object in the benchmarks'
namespace held stored data. Artifacts: `bench-deployed-2` and `bench-deployed-4`.

| runs | relay | converge median / p95 | frames in / out | bytes in / out | 31st phone's ack before / during, p95 |
|---|---|---|---|---|---|
| 1–12, 2026-12-11 | 15fc0db | 2388 / 4127 ms | 531 / 501 | 91.3 MiB / 3.6 MiB | 87 / 224 ms (max 481) |
| 13–20, 2026-12-12 | a0e7ce7 | 2072 / 2654 ms | 515 / 485 | 90.9 MiB / 3.6 MiB | 53 / 374 ms (max 470) |
| all 20 | | **2322 / 2654 ms** | 526 / 496 | 91.0 MiB / 3.6 MiB | per run: median 62 / 235 ms (max 481) |

Nineteen runs converged in 2.0–2.7 s and one in 4.1 s (run 12, 737 frames: its phones'
acks came back fast enough to split chunks); with twenty runs, p95 is the 19th, so that
outlier is the maximum, not the p95. The 31st phone's writes were acknowledged
throughout, at worst in under half a second: the single thread queues the storm, it does
not stall. The two days ran different relays: a0e7ce7 adds presence and protocol 2 but
changes nothing in ingest, chunking or relaying, and a bare storm client sends no ping or
activity. They also ran on different runner CPUs (EPYC 9V74, then 7763). Runs 13–20 used
the seeds of runs 1–8 (the workflow does not pass `--seed`), so they replay those
workloads rather than add eight new ones. The same seed converged up to 560 ms apart on the
two days (run 5: 2525, then 1968 ms), which puts the run-to-run spread in the network and
the platform, not the workload. The row in "all 20" for acks is the median of each run's p95: the script keeps
each write's latency only within a run.

Phones are bare protocol clients, not full `Replica`s, on the deployed runs. The runner
has two vCPUs for 31 phones, and a full phone's fold took 2.7–5.7 s on eight local cores,
so a full run there would time the runner's folds, not the server. On real phones each
fold runs on its own CPU, so the bare runs are the server's share of a real storm. Full
runs from a machine with more cores are left out: each run downloads ~91 MiB, and the
owner keeps deployed benches on Actions.

Free-plan cost per storm run: ~4,000 rows written, almost no rows read (the first twelve runs read
~470: each group is new and never wakes), and ~91 MiB out of Cloudflare, which is not billed.

## Amendment 2026-12-11 — presence and a dead link, built

Two things share one mechanism: who is adding something, and noticing that an idle live
socket has died while still looking open. A link that dies silently (a phone changing
networks, Chromium's offline emulation) leaves the socket open on both ends. The client's
stall watchdog runs only while it is owed a frame, so an idle live session never noticed,
and the footer said "Up to date" over a dead link.

### Options

**Noticing a dead link.**

- **A. Rely on TCP.** The socket closes when the operating system gives up, minutes later.
- **B. The client pings; the relay answers.** Every ping wakes the object. A wake rebuilds
  the set from SQLite (ADR-0017), and a ping every few seconds keeps the object awake for
  as long as any tab is open, which spends the free plan's duration allowance on idle
  groups.
- **C. The client pings; the platform answers.** `setWebSocketAutoResponse` answers one
  exact frame with another without waking the object or running its code. The group keeps
  sleeping.
- **D. The server pings.** It needs a timer per object, which keeps the object awake.

**Presence state on a phone.**

- **E. The server's word alone.** Told on change; the phone shows it until told otherwise.
  If the object is evicted with sockets open, the last list stays on screen for good.
- **F. The server's word, with its own TTL on the phone.** The server repeats the list each
  time it hears a heartbeat; a phone forgets anyone it has not been told about for one TTL.

### Decision

**C and F.**

- **Ping.** While a session is live, the client sends `{"t":"ping"}` every `PING_MS`
  (10 s). The object answers `{"t":"pong"}` through `setWebSocketAutoResponse`. If no frame
  of any kind arrives within `PONG_MS` (5 s) of a ping, the client drops the session as
  `stalled` and reconnects with backoff. A dead link stops reading "Up to date" within
  15 s. The relay answers the same ping itself, for anything that runs it without the
  platform (tests, the in-memory hub).
- **Activity.** While the new-expense form is open and the page visible, the client sends
  `activity { adding: true }` at once and again every `HEARTBEAT_MS` (5 s), and
  `activity { adding: false }` when it leaves. A hidden page is not adding, and its timers
  are throttled anyway.
- **Presence.** The relay keeps, per socket, the member and a deadline one
  `PRESENCE_TTL_MS` (15 s) after that socket's last heartbeat. It lives in memory and is
  never written. The relay sends `presence { adding: [members] }` to every other session
  that understands it: each time anyone's heartbeat arrives while anyone is adding, and
  once when nobody is. A session that arrives late hears it after its hello. A device is
  never told about its own member. Expired entries are reaped by the existing sweep, on its
  timer and on every event (ADR-0018 option H). Closing a socket clears its entry.
- **On the phone.** The driver keeps what it was last told, each member for one TTL, and
  forgets everything when its own session drops. A tab killed mid-add with no close frame
  is therefore cleared within one TTL by the server's reap, or by the phone's own TTL if the
  object was evicted in between.
- **Protocol 2.** These frames raise `PROTOCOL` to 2. The server still serves protocol 1
  (`MIN_PROTOCOL`) and sends presence only to a session whose hello said 2 or later. The
  hello's protocol is kept in the socket's attachment, so it survives a sleep. A new client
  talking to an old server would have its frames closed as `malformed`, so the server is
  deployed first.

Three heartbeats fit in one TTL, so a single late or lost heartbeat does not make the
whisper flicker. The constants are chosen by that reasoning, not measured on phones.

### Evidence

- `driver.test.ts` "a live link, heartbeat and presence": pings while live, none before;
  leaves live within one ping and its wait once the link goes silent, then recovers; says
  activity at once, each heartbeat, and once when it stops; says it again after a
  reconnect; forgets a member one TTL after the last word and on its own drop.
- `relay.test.ts` "presence": tells others but never a device its own member; only
  protocol 2 sessions; clears at once, on close, and on reap one TTL after the last
  heartbeat; tells a late arrival; one entry per member however many phones; protocol kept
  across a sleep; forgotten on a sleep; zero SQL writes and an unchanged record set
  through all of it; an unauthenticated socket that sends activity is closed `malformed`.
- `test/wrangler-dev.ts`: an unauthenticated socket's ping gets a pong and is not closed.
  The relay would close it, so only the platform can be answering. Removing the
  auto-response fails the check. Presence then passes between two real drivers.
- `e2e/presence.spec.ts`, Chromium and WebKit through `wrangler dev`: "Theo B. is adding
  something" appears within one heartbeat and goes on Cancel; with Theo's link silenced
  (socket open, nothing crossing) it clears in 10–15 s; with Aleks's idle link silenced it
  leaves "Up to date" within 15 s and returns once the link does. With the pong wait
  removed, that last test fails.
- Mutations caught: 13 in the core, 13 in the relay.

### Deployed

`bench/idle.ts`, from GitHub Actions against the benchmarks' Worker (the production relay
in its own namespace), commit 4253532 plus the bench. One real driver uploaded 302
records, then sat live and idle for three minutes and wrote once. Its group was deleted
afterwards. Client side: 18 pings, 18 pongs, no other frame, one connect, still live.
Cloudflare's per-minute analytics for that object (`durableObjectsPeriodicGroups`,
`durableObjectsInvocationsAdaptiveGroups`), read once afterwards:

| minute (UTC) | what happened | requests | active time | duration | rows read | rows written |
|---|---|---|---|---|---|---|
| 23:41 | upload, then idle | 5 | 10.0 s | 1.28 GB-s | 8 | 621 |
| 23:42–23:44 | idle, 6 pings a minute, all answered | none recorded | none | none | none | none |
| 23:45 | one write after the idle | 3 | 0.08 s | 0.01 GB-s | 305 | 2 |

- **Auto-answered pings cost nothing.** The three idle minutes carried 18 pings and their
  pongs, and Cloudflare recorded no request, message, active time or duration for them.
- **A group with an idle open tab still sleeps.** The object stayed awake 10 s after the
  upload. The write after the idle read 305 rows, the whole 302-record set rebuilt from
  SQLite (ADR-0017), which happens only on a wake.

## Note 2026-12-12 — byte figures relabelled

`bench/storm.ts` prints bytes in KiB (1,024 bytes). Until today the storm's tables and
prose divided that number by 1,000 and called it MB, so "93.5 MB" was 93,517 KiB, which is
91.3 MiB (95.8 MB). Every storm byte figure above is now in KiB or MiB. Only the labels
changed, not the measurements. The deployed figures are converted from each run's KiB.
The coalescing and local tables kept only the rounded figure, so they are converted from
that and are good to about 0.1 MiB. The ~400 B per record comes from `bench/fold.ts`,
which counts plain bytes, and is unchanged.

## Amendment 2026-12-13 — retry when the platform says the network may be back

Turning airplane mode off on an iPhone left the app offline for a long time, until it was
closed and reopened. During an outage every attempt fails, so the full-jitter backoff
grows to its 30 s cap. When the network returns, the next attempt can still be up to 30 s
away. A phone that was asleep or in the background also has its timers throttled, so the
wait is longer still. Reopening the app worked only because a new page starts at attempt 0.

### Options

- **A. Wait out the backoff.** Simple, and correct eventually. It is the delay reported.
- **B. Lower the cap.** Every phone in an outage would retry more often for as long as it
  lasts. That is the load the cap exists to bound (the storm above).
- **C. Show the browser's guess.** Rejected again (ARCHITECTURE §9): `navigator.onLine` is
  wrong in both directions, as the footer tests show.
- **D. Use the platform's events as a hint to retry now.** The `online` event,
  `visibilitychange` to visible, and `pageshow`. Each resets the backoff and schedules the
  next attempt in the first window, `[0, BACKOFF.base)`. Phones that all hear `online`
  together are still spread by the jitter.

### Decision

**D.** `SyncDriver.nudge()`:

- **Waiting on a retry:** it replaces that retry with one in the first window and resets
  the attempt count.
- **A socket that has not opened:** it replaces the socket the same way. One opened just
  before the network went away may never report open or close.
- **An open session still catching up:** it leaves the session alone.
- **A live session:** it sends a ping. A link that died while the phone slept then leaves
  "Up to date" within `PONG_MS`, not the full ping interval plus `PONG_MS`.
- **Once stopped:** it does nothing.
- **Many nudges in a row:** they make one attempt.

The web app calls it for every group from `ledger/reconnect.ts`, and also restarts the
backoff of any waiting join. A nudge never sets a state. The footer still comes only from
the socket, so a hint that is wrong costs one refused attempt and nothing on screen.

### Evidence

- **Unit tests** (`driver.test.ts`, "a nudge from the platform"):
  - **After a two-minute outage:** a nudge goes live within 600 ms, for each of 20 seeds.
    Without one, more than 15 of the 20 are still waiting a second later.
  - **The other cases:** the ping while live, the unopened socket, the session that is
    catching up, the stopped driver, and many nudges.
- **E2E** (`offline.spec.ts`, "the network back after a long outage"):
  - **Live within 1.5 s:** after six refused attempts, the footer reads "Up to date" within
    1.5 s of each hint: `online`, `visibilitychange` and `pageshow`.
  - **A wrong hint:** with the link still cut, `online` causes one more refused attempt
    and the footer stays at "Saved on this phone".
  - **Mutation check:** with the listeners removed, all four tests fail.
- **On a real iPhone (owner, 2026-12-13, production):** after airplane mode was turned off,
  the app synced at once, both as the Home Screen app and in a Safari tab.


## Amendment 2026-12-19 — activity is said when the task ends

The client said each change in activity the moment it happened. A form unmounted and
mounted again in one task, which React StrictMode does to every effect on the dev server,
sent `adding: true`, `false`, `true` in the same millisecond, and the other phones read
"adding", then "Up to date", then "adding" again within about 20 ms. The e2e test for the
TTL caught the gap and failed about 2 runs in 24.

**Decision.** `SyncDriver.adding` now says the state once the current task ends, through
`Runtime.setTimer(0)`, and only if it differs from what that connection was last told. A
change undone within the task sends nothing. The heartbeat is untouched. Going live still
says it at once.

**Alternative: delay the `false` in the web app's hook.** Rejected. It would fix only this
screen, and any other caller of the driver would still flicker. Presence belongs to the
driver, and the driver is where it is tested.

**Evidence.** `driver.test.ts`, "says nothing of a change undone before the task ends",
failed against the old driver with `[true, false, true]`. Hand mutations of the new
checks: three killed, two equivalent. `e2e/presence.spec.ts`, "a phone that vanishes
mid-add": 4 failures in 48 runs before the fix, 150 passes in 150 after (Chromium, WebKit
and the dev server, 8 workers).
