# 0009 — Version-vector delta exchange over a star topology, JSON frames

**Status:** Accepted, amended twice on 2026-11-16, once on 2026-11-20 and once on 2026-12-13 (see the amendments at the end)
**Date:** 2026-11-14

## Context

Devices need to exchange exactly the records the other side lacks, after any length of
time apart, without sending the whole ledger.

Because each replica's sequence numbers are contiguous (ARCHITECTURE I2), a version
vector fully describes which records a party holds. "What you lack" is then a range
query per replica.

## Options

**Topology.** (a) Star: every device talks to the group's server. (b) Mesh: devices also
talk to each other. Mesh works offline between two phones in the same room, and needs
discovery, NAT traversal and per-record signatures.

**Reconciliation.** (a) Exchange vectors, send the difference. (b) Merkle or range-based
set reconciliation. (b) handles sets with gaps; we have none.

**Encoding.** (a) JSON text frames. (b) A binary format such as CBOR or a custom layout.
Binary is smaller and faster to parse, and opaque when debugging.

## Decision

**Star, vector exchange, JSON.**

Session, after authentication (ADR-0007):

1. Server sends `ready { vector }`.
2. Client sends `hello { vector }`.
3. Each side sends the records the other's vector lacks, in ascending seq per replica,
   in chunks of bounded size.
4. The receiver ingests a chunk, persists it, then acknowledges with its new vector.
5. Afterwards the socket stays open. New local records are sent as they are written.
   Records from others arrive as the server relays them.
6. `presence` frames are ephemeral and never stored.

Rules:

- Ingest is idempotent. A record already held is skipped.
- A chunk that would leave a gap is rejected and the session restarts from step 1.
- The server persists before it acknowledges or relays.
- The session logic in the core is a pure state machine: messages in, messages and
  effects out. It is tested without a network, including against a transport that drops,
  duplicates and reorders.

Mesh loses because it requires per-record signatures and connectivity work that is out of
proportion to the benefit; the server path already covers the product's claim. Range
reconciliation loses because contiguity makes vectors exact. Binary loses for now
because readable frames are worth more than bytes during development.

## Consequences

- Two phones with no signal cannot sync with each other. Stated as a limitation.
- Catch-up cost is proportional to what is missing, not to ledger size.
- Sync status needs no extra bookkeeping: "held offline" is own records above the last
  acknowledged seq.
- JSON overhead is measured, not guessed (M7 payload benchmark).

## Revisit if

- The payload benchmark shows encoding overhead dominating. Swap the frame codec; the
  session logic does not change.
- Offline device-to-device sync becomes a requirement. Needs ADR-0007's signatures first.

## Amendment — 2026-11-16

The Decision above orders records "in ascending seq per replica" and rejects a chunk
"that would leave a gap". Running the spike with records delivered one at a time in a
random order showed that this is not enough. The original text is left as written. Where
it and this section disagree, this section holds.

### What went wrong

Contiguity is a property of one replica's records. Causality runs across replicas. A
receiver can hold `B:2` without the `A:2` that the author of `B:2` had seen, with no gap
anywhere. If it then writes, its own `deps` cover `B:2` and not `A:2`. From that point
"had seen" is not transitive: a record has seen `B:2`, `B:2` has seen `A:2`, and the
record has not seen `A:2`. The fold relies on transitivity to find heads and the common
past of heads (ADR-0003). With the check below switched off, the spike's fold met a
stamp pointing at a version it did not hold within about 200 runs (seed 173968733).

### Rule

- **A record set is always causally closed.** It holds every record in the causal past
  of each record it holds (ARCHITECTURE I17).
- **Ingest declines a record whose `deps` are not all held**, as it already declines a
  gap. Declining is not dropping: the record is offered again later.
- **Deltas are ordered by `(lamport, replica, seq)`.** A record's `lamport` is one more
  than the highest its author had seen, so in this order every record follows its whole
  causal past, and every prefix of a delta is causally closed on top of a closed
  receiver. Chunks may be cut anywhere. Step 3 of the session sends in this order.
- **Storage loads use the same order**, so a set rebuilt from disk is closed at every
  step. This is part of the storage contract (ADR-0010).
- **A declined record inside a sync chunk restarts the session from step 1**, as a gap
  does. Between two correct parties it cannot happen; it means a frame was lost,
  reordered or malformed.
- **The server applies the same check.** Its set is the one every device catches up
  from, so it must be closed too.

### Alternatives

**Keep ingest as it was and fold only the causally closed prefix.** The set would hold
records the fold cannot yet see. It lost because it creates two states for a record,
held and visible, and every write would have to cite the visible vector rather than the
held one to keep `deps` honest. One rule at the door is smaller.

**Buffer out-of-order records inside ingest.** Equivalent to the above with the second
state hidden in the set. Not needed once the sender orders correctly; a restart covers
the rest.

### Consequences

- A contiguous record can be declined. Callers of ingest must treat "not yet" as normal.
- Sorting a delta needs `lamport` in the server's index, not only `(replica, seq)`.
- Property tests must deliver records in arbitrary order, not only whole deltas. The
  spike declined and re-offered about 95,000 deliveries in 10,000 runs.
- Evidence: `spike/spike.test.ts`; the flag `CAUSAL_INGEST` in `spike/spike.ts`.

## Second amendment — 2026-11-16

Four refinements found while building the record set. The text above is left as
written. Where it and this section disagree, this section holds.

### 1. Lamport is derived, not sent

Records no longer carry `lamport` (ADR-0002, second amendment). Deltas are still ordered
by `(lamport, replica, seq)`; the sender uses the value its own set derived at ingest.
The receiver derives the same value as each record arrives. The order is therefore a
causal order by construction, not by trusting a field.

### 2. Storage loads in append order

The first amendment says storage loads use `(lamport, replica, seq)` order. Storage does
not know a record's lamport any more, and does not need to. A record is appended only
after ingest has added it, so append order is an order in which a closed set accepted
every record: it is causal. `load` returns records in the order they were appended, and
a set rebuilt from disk is closed at every step. This is the storage contract
(ADR-0010); its suite tests the order.

### 3. One dot, one record

"Ingest is idempotent. A record already held is skipped" assumed a dot is only ever
offered with the content already held. Ingest now compares. Same content, compared as
JSON values whatever the key order: skipped, as before. Different content: ingest
reports a **mismatch**, keeps the record it holds, and changes nothing. A mismatch is a
protocol error, not "not yet". The caller closes the session and does not offer the
record again. Between correct parties it cannot happen; it means a replica id was reused
or a record was altered.

The alternative was to keep skipping silently. It lost because two devices would then
hold different records under one dot with equal vectors, each believing it had
converged, and nothing would ever say so.

### 4. Protocol number in the handshake

`hello` becomes `hello { protocol: 1, vector }`. The server closes the socket with the
reason `protocol` if the number is lower than the lowest it supports, before sending or
accepting any record. The number changes when frames or the envelope change in a way an
older client cannot read.

It does not change when a new body `type` is added. A record whose `type` the reader
does not know is valid: it is stored, relayed and ignored by the fold (ARCHITECTURE
I11). That keeps old clients syncing, at a stated cost: until they update, devices on
different versions may compute different views of the same set. The envelope itself is
closed: a record with an unknown envelope field is rejected, so changing the envelope
means raising the protocol number.

## Third amendment — 2026-11-20

Found while building the session as a state machine and running it over a link that
drops, duplicates and delays frames. The text above is left as written. Where it and
this section disagree, this section holds.

### 1. One session, two roles

The client and the server run the same `Session` (`sync.ts`). They differ only in the
handshake: the server sends `ready` on open and waits for `hello`; the client waits for
`ready` and answers with `hello`. After that both do the same thing: send what the
peer's vector lacks, ack what they store. The server's relay of others' writes is that
same step, run when its set grows.

The alternative was a client state machine in the core and a separate server
implementation. It lost because the two would have to agree on every frame and every
edge case, and only one of them would be tested against a faulty link. The server can
still store in SQLite: a session reads its side through `Source` (`vector`, `delta`).

### 2. One chunk in flight, acked in both directions

Each side sends one chunk, then waits for an `ack` whose vector covers it before sending
the next. Records written meanwhile go in the next chunk. Each side acks every chunk
it stores, with its whole vector, after storing it.

The alternative was to send every chunk at once and ack as they land. It lost because
nothing would then bound what is queued on a slow socket. Window-of-one gives that
bound, and it coalesces live writes without a timer. The cost is one round trip per
chunk during catch-up.

What a side knows the peer holds only grows: it takes the pointwise maximum of every
vector the peer sends, plus the dot of every record the peer sends. So a stale or
duplicated ack never causes a resend, and a record is never echoed to the side it
came from.

### 3. The hello is acknowledged

The server answers `hello` with `ack { vector }`. Without it, a lost `hello` leaves both
sides idle: the server waits for the hello, and a client with nothing to send waits for
nothing.

### 4. Stalls are derived, and the driver keeps the time

A session reports `awaiting()` when it is owed a frame: the handshake is not finished,
a chunk is unacked, a received chunk is still being stored, or the peer is known to
hold records this side lacks. The session never reads a clock. A driver that sees
`awaiting()` and hears nothing for a while closes the session with `stalled` and
reconnects. On a real socket that only happens when the connection is dead without
saying so.

### 5. Close reasons

`protocol` (hello too old), `malformed` (a frame that does not parse, or arrives in the
wrong role or before the handshake), `mismatch`, `declined` (a chunk that left a record's
past out), `stalled`. `protocol` and `mismatch` stop syncing: the driver does not
reconnect, as the second amendment requires. The server's close reason reaches the
client through the transport, so a server-side mismatch stops the client too. Every
other reason is retried with backoff (ADR-0013).

A restart "from step 1" is a new connection, not a second handshake on the same one.
That way frames from an old session can never be read as part of a new one.

### Consequences

- With one chunk in flight, a delayed or duplicated frame cannot reorder records within
  a direction. Over a faulty link the restarts come from `stalled` and from `malformed`
  (records that overtook their hello), not from `declined`. A decline means the sender
  is wrong.
- A mismatch is caught only when one side offers a dot the other already holds. Vector
  exchange never offers a dot the peer's vector covers, so two parties holding
  different content under one dot, with equal vectors, are not caught by sync. This
  limit was already implied above; now it is stated.
- "Held offline" is `own seq − the peer's seq for own replica`, read from the session.
- Evidence: `sync.test.ts`; `driver.test.ts`, "convergence over a faulty link". In 200
  runs with 2–4 devices: 26,675 frames, 15% dropped, 12% duplicated, 901 delivered
  out of order, 3,722 reconnects. Every run converges.

## Fourth amendment — 2026-12-13: a digest in `hello`

The text above is left as written. Where it and this section disagree, this section holds.

### What was missing

The third amendment states the limit: a mismatch is caught only when one side offers a dot
the other already holds, so two parties holding different records under one dot are never
caught while vector exchange has nothing to offer. Two devices that share a replica id do
exactly this. Two tabs of one browser profile share the device key, so they share the
replica id, and each can write `R:5` with different content. If one has synced, the other's
vector equals the server's, and both believe they have converged.

### Options

**What the digest covers.**

- **A. The whole record set, compared only when the vectors are equal.** Misses the same
  divergence once either side has written one more record.
- **B. Everything both sides hold: the meet of the two vectors.** Catches divergence
  anywhere, at any vector. The cost is a hash over every shared record. Measured on an M1
  Pro under Node 24, with the core's SHA-256 and records shaped like real expenses: 142 ms
  for 5,000 records (4 MiB), 528 ms for 20,000, the first time a set is asked. The server
  rebuilds its set on every wake (ADR-0017), so it would pay this again after each sleep.
  A phone is several times slower.
- **C. The client's own replica's records within the meet.** A reused replica id can only
  show in that replica's records, and the device that reuses it is the one saying hello.
  The cost scales with what one phone wrote, not with the group's history.

**How it is computed.**

- **D. SHA-256 over every covered record's canonical JSON, in dot order.** One pass, no
  cache: every hello pays for every byte.
- **E. SHA-256 over each covered record's own SHA-256, in dot order.** Each record's hash is
  computed once per process and kept beside it in the set; a later hello hashes 32 bytes a
  record. Order-independent like D, because dot order is fixed by the dots.
- **F. A sum of per-record hashes.** Incremental, but a weaker fingerprint for no gain here.

### Decision

**C, with B's wire shape, and E.**

- `hello` becomes `hello { protocol: 3, vector, common, digest }`. `common` is a vector;
  `digest` is 64 lowercase hex digits. A hello with neither field is still valid, as
  protocols 1 and 2 send it; a hello with one but not the other is malformed.
- The client sets `common` from the `ready` it answers: the meet of its own vector and the
  server's, kept to its own replica's entry. A session given no replica covers the whole
  meet, which the tests use; the driver always gives it the Replica's.
- `RecordSet.digest(vector)` is SHA-256 over the concatenated SHA-256 of each record the
  vector covers, replicas in `compareText` order, seqs ascending, as hex. A record is hashed
  as JSON with its keys sorted at every depth, encoded as UTF-8, so key order does not count,
  as `sameContent` already decides. A vector naming a record the set lacks is an error.
- The server checks a hello that carries a digest before it sends a record. If `common` is
  not within both the hello's vector and its own, the session closes with `malformed`. If
  its own digest of `common` differs, it closes with `mismatch`, which is final (third
  amendment, §5). The server checks whatever `common` names; it does not hold clients to
  their own replica.
- `PROTOCOL` is 3. `MIN_PROTOCOL` stays 1. Deploy the server before the web app: an older
  server reads the new hello as malformed and the client retries until it is deployed.

A loses because one more write hides the divergence again. B loses on cost, paid on every
wake of the server, to catch altered records in other replicas, which this amendment was
not for. D loses to E on repeated hellos. F is weaker and saves nothing measurable.

### Consequences

- Of two devices sharing a replica id, the second to say hello after their records
  diverge is stopped with `mismatch` and shows the refused card ("This phone and the server
  disagree about what was saved"). The first keeps syncing. Both writing while live is
  already caught at ingest.
- Divergence in another replica's records is not compared. Only a server or storage fault
  could cause it.
- A client on protocol 1 or 2 is not checked until it updates.
- A record's hash is kept in memory for the life of the set: 32 bytes a record.
- Evidence: `set.test.ts` and `sync.test.ts` ("the digest in hello"), `digest.test.ts`,
  `driver.test.ts`, the relay's integration test of two devices with one key, and the
  wrangler-dev check against the real Worker.
