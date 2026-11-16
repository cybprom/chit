# 0009 — Version-vector delta exchange over a star topology, JSON frames

**Status:** Accepted, amended twice on 2026-11-16 (see the two amendments at the end)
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
