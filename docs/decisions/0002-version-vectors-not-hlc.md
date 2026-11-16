# 0002 — Causality by version vectors; wall clock is display only

**Status:** Accepted, amended 2026-11-16 (see Amendment at the end)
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
