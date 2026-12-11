# 0017 — The relay rebuilds its set from SQLite; a session survives hibernation as a saved lower bound

**Status:** Accepted, amended 2026-12-11 (hibernation observed; see the Amendment at the end)
**Date:** 2026-11-20

## Context

The server runs the core's `Session('server')` per socket over a `Source` (ADR-0009, third
amendment). Two questions follow from running it inside a Durable Object with
hibernatable WebSockets (ADR-0008).

**Where does the `Source` live?** A session reads `vector()` and `delta(vector)`
synchronously, and ingest needs the same checks a client makes: envelope, seq gap, deps
held, one dot one record (I11, I17). SQLite in a Durable Object is synchronous too.

**What happens to a session when the object hibernates?** The platform keeps the socket
open and evicts the object. The constructor runs again on the next event. Everything in
memory is gone, including each session's knowledge of what its client holds. Each socket
can carry a small serialised attachment (16 KiB) that survives.

## Options

**Source.**

- **A. A `RecordSet` in memory, rebuilt from SQLite on every wake.** Records are read in
  insertion order, which is causal (ADR-0010 amendment), and ingested one by one. Ingest
  is then literally the client's code: `preview`, `ingest`, `lamportOf`. Cost: every wake
  reads every row.
- **B. A SQL-backed `Source`.** Vector in a table, `delta` as an ordered query with a
  limit, deps checked by primary-key lookups. Reads proportional to the work done. Costs a
  second implementation of the set's classification and lamport derivation, in SQL, which
  I11 says must be shared, and which could drift from the one the property suites test.

**Session across hibernation.**

- **C. Close every socket on wake.** Nothing to save. Every idle period ends in a
  reconnect of every device in the group, which is the storm ADR-0013 exists to avoid,
  repeated on a timer.
- **D. Save each session's state in SQLite.** Survives anything, but writes a row per
  acknowledged chunk, and rows written are the scarcest free-plan resource.
- **E. Save a lower bound of the peer's vector in the socket's attachment, and rebuild
  with `Session.resume(source, peer)`.** A session's peer vector is already a lower bound
  that only grows. Any pointwise-lower vector is also a safe starting point: whatever it
  understates is sent again, and the client's ingest skips it as held. So the attachment
  may be stale, or trimmed to fit, and stay correct. The chunk in flight is not saved; it
  is resent.
- **F. Do not hibernate.** Duration is billed for as long as any socket is open.

## Decision

**A and E.**

A wins because the server's set is the one every device catches up from (ADR-0009,
first amendment), and the strongest guarantee available is that it accepts exactly what
a client accepts, by running the same code. B loses on that, not on speed. Its cost is
stated below and has a trigger.

E wins because it keeps sockets open across sleep at the price of a possible resend, and
the price is paid only when the bound is stale. C loses on reconnect storms, D on rows
written, F on duration.

Details:

- The attachment is `{ peer: VersionVector | null }`, rewritten after every frame the
  session handles. `null` means the hello has not arrived: the session is rebuilt as a
  fresh server session without sending `ready` again. Vectors over 8 KiB drop their
  lowest entries first, which keeps the bound valid and the resend small.
- On the first event after waking, every socket's session is rebuilt at once, because a
  write on one socket is relayed to all. `open()` on a resumed session sends what the
  bound says is missing.
- `records(id, replica, seq, lamport, json)`. `id` is append order. `lamport` is the
  set's derived value (ADR-0002, second amendment), kept so option B stays possible
  without a migration.
- A chunk is stored in one `transactionSync` before the session acknowledges it. The
  platform's output gate holds outgoing frames until that write is durable, so persist,
  then acknowledge, then relay (ADR-0013) holds without awaiting anything.
- If a write fails after the set took the records, the set is ahead of the disk. The
  relay refuses all further work and the object calls `ctx.abort()`: sockets drop,
  clients back off and reconnect, and a new instance rebuilds from what was stored.
- Session closes use WebSocket code 4000 with the `CloseReason` as the close reason, so
  the client's driver can tell `protocol` and `mismatch` from retryable reasons.

## Consequences

- The relay is plain TypeScript over two small interfaces (`Sql`, `Socket`), tested under
  Node's built-in SQLite, including a simulated sleep: a new relay over the same database
  and the same open sockets.
- `MemoryHub` gained a `hibernate` fault that rebuilds every server session from a
  random lower bound of its peer vector. The faulty-link convergence suite runs it: 714
  sleeps in 200 runs, all converging, with no extra reconnects.
- Rows read per wake equal the group's record count. On the free plan (5 million rows read
  a day) a group of 10,000 records can wake 500 times a day before reads run out.
- Memory holds the whole set. Fine at the sizes the fold can handle anyway (bench: 10k
  records).
- Not observed: a real hibernation in `wrangler dev` or in production. The resume path
  is evidenced by the unit tests and the hub fault, not by the platform.

## Revisit if

- Rows read from rebuilding approach the daily limit, or wake latency becomes visible on
  a large group. Then implement B against the stored `lamport` column, and run both
  against the same property suite before switching.
- A per-connection state appears that cannot be recovered from a lower bound (device
  authentication will add some). It goes in the attachment too, within the
  remaining 8 KiB.

## Amendment 2026-12-11 — a real hibernation, observed

`bench/wake.ts`, run from GitHub Actions (ubuntu-latest) against the deployed benchmarks'
Worker (the production relay in a separate namespace, `wrangler.bench.jsonc`), commit
15fc0db. One device uploaded 10,000 records (~400 B each) over one socket in 3.3 s, then
left the socket idle for 70 s, three times, writing once after each idle.

- **The object slept and woke.** The account's rows read for the day went from 118 to
  30,250: three rebuilds of the 10,000-row table, one per idle, and none while busy.
- **Resume from the attachment.** The socket stayed open across every sleep; the client
  connected once in all; each write after a wake was acknowledged without a new hello.
- **Wake cost at 10,000 records.** First ack after the idle 136, 166, 112 ms against
  58–68 ms warm (the round trip from the runner): about 50–100 ms to rebuild the set
  from SQLite and resume. Rows read per wake: 10,000, as predicted above.

The earlier "Not observed" consequence no longer holds for production; `wrangler dev`
still never evicts. The object's constructor now logs one `start` line with the record
and socket counts, for `wrangler tail`.

