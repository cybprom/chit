# 0009 — Version-vector delta exchange over a star topology, JSON frames

**Status:** Accepted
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
