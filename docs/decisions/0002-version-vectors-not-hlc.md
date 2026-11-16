# 0002 — Causality by version vectors; wall clock is display only

**Status:** Accepted, amended twice on 2026-11-16 (see the two amendments at the end)
**Date:** 2026-11-14

## Context

Two questions in this product cannot be answered by timestamps:

- Did the person who removed this expense know it had been edited?
- Was this expense known to the people who settled up, or did it arrive afterwards?

Both ask whether one event was in another's causal past, or whether the two were
concurrent. Device clocks are wrong, drift, and can be set by the user.

## Options

**A. Wall-clock timestamps.** Wrong by construction.

**B. Hybrid logical clocks.** A total order consistent with causality, close to wall
time. Compact: one number per record. But a total order cannot say "these two were
concurrent"; it always picks a winner. Detecting concurrency is exactly what we need.

**C. Version vectors.** Each record carries the highest sequence number its author had
seen from every replica. `A` is before `B` iff `B`'s vector covers `A`'s dot. Otherwise
they are concurrent. Cost: one entry per replica on every record.

**D. Explicit parent pointers only.** Smaller, and enough for the expense version graph,
but cannot answer the settlement question, which spans entities.

## Decision

**C.** Every record carries a full version vector. Expense versions also carry explicit
parents (D) because the fold needs heads cheaply, but the vector is the source of truth
for "had seen".

B loses because it erases the distinction we are building the product around. A group of
nine people with two devices each is 18 vector entries per record, which is small.

A `lamport` counter is also stored, used only as a deterministic tie-break where an
arbitrary but stable choice is needed. It never decides whether something is a conflict.

`wall` (the author's clock) is stored for display only: "marked as sent two days ago".
The fold's input type omits it, so a merge decision cannot depend on it by accident.

## Consequences

- Concurrency is detectable, so conflicts can be surfaced instead of silently resolved.
- Record size grows with the number of replicas that have ever written to a group.
- A replica that reinstalls gets a new id, so vectors accumulate dead entries.
- The user-entered expense date is an ordinary field. It orders nothing.

## Revisit if

- Measured payload size (M7) shows vectors dominating record size. First response would
  be delta-encoding vectors on the wire, not changing the model.
- Groups grow beyond a few dozen replicas.

## Amendment — 2026-11-16

The Decision keeps explicit parents on expense versions "because the fold needs heads
cheaply". They are removed. The spike showed that parents and vectors can disagree and
that the fold then gives a wrong value; heads are now derived from vectors alone
(ADR-0003, second amendment). The vector was already the source of truth. It is now the
only one. The rest of this decision stands.

The vector is trusted to be transitive, which holds only for a causally closed record
set (ADR-0009, amendment).

## Second amendment — 2026-11-16

The Decision says "a `lamport` counter is also stored". It is no longer stored in the
record or sent. The original text is left as written. Where it and this section
disagree, this section holds.

### What was wrong

A record's lamport was written by its author as one more than the highest it had seen.
The same number can be computed by anyone who holds the record's causal past, and a
causally closed set always does (ADR-0009, amendment). So the field was a second copy of
something the vector already says, and nothing checked the copy. A record that
understated its lamport was accepted, then sorted before its own past in every delta;
each catch-up containing it would be declined and restart, for every device in the
group, for good.

### Rule

- A record does not carry `lamport`. The envelope is `dot`, `deps`, `author`, `wall`,
  `body`, and an envelope with any other field is rejected.
- The record set derives it at ingest: one more than the highest lamport among the
  records its `deps` point at, or 1 if there are none. The set is closed, so those
  records are held, and the highest lamport in a record's past is always at that
  frontier. The record's own previous seq is counted whether or not `deps` names it.
- The value is kept in the set's index beside the record. It depends only on the
  record's causal past, so every set that holds the record derives the same number.
- Its use is unchanged: delta order (ADR-0009) and a stable tie-break where one is
  needed. It still never decides whether something is a conflict.

### Alternative

**Keep the field and check it at ingest.** Decline a record unless its lamport equals
the derived value. It lost because the check computes the value anyway; carrying a
number only to compare it with itself adds bytes to every record and a third reason to
refuse one. This is the reasoning that removed `parents` (first amendment): what can be
derived from the vector is derived, and the vector is the only source.

### Consequences

- One field fewer on every record and on the wire.
- The server's index must hold the derived lamport, as it had to hold the carried one.
- A set must be built by ingest, in a causal order, for the values to exist. Storage
  loads in append order, which is one (ADR-0009, second amendment).
- The spike's records still carry `lamport`. It is kept as evidence and not changed.
