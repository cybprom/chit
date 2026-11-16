# 0001 — Hand-rolled grow-only record set, not Loro or Yjs

**Status:** Proposed. Becomes Accepted or Rejected at the end of the spike.
**Date:** 2026-11-14

## Context

The original plan named Loro. Three facts changed that.

1. The core must run in Hermes unmodified. Loro's npm package is Rust compiled to
   WebAssembly, and Hermes exposes no `WebAssembly` global. Loro ships a separate React
   Native binding with native code, which is a different package, not the same core.
2. The data model, once made correct, does not use general CRDT machinery. Per-field
   last-writer registers break exact splits (amount 100, shares summing to 80). Fixing
   that makes an expense version an atomic record. Supporting "edit resurrects" rules
   out the library's own delete. What remains is a set of immutable records.
3. A library that wraps Loro has to answer "what does this add over Loro?". A ledger
   whose merge semantics are its own does not.

## Options

**A. Loro.** Mature, fast, version vectors built in. Fails requirement 1 without a second
native package. Counter primitives, cited as a reason, are irrelevant: amounts are not
counters.

**B. Yjs.** Pure JavaScript, runs in Hermes. We would use a `Y.Map` of immutable entries
and ignore everything else it does. Adds a dependency and a binary update format to carry
a grow-only map.

**C. Hand-rolled.** A grow-only set of immutable records, each with a dot and the version
vector its author had seen. Sync is "send what the other vector lacks". Meaning is a pure
fold. Roughly 500 lines. We own delta sync, persistence and validation.

## Decision

**C**, conditional on the spike.

A grow-only set is the one replicated data type that is safe to write yourself: merge is
set union, which is commutative, associative and idempotent by definition, and that can
be property-tested directly. All difficulty moves into the fold, where it would be
regardless of substrate. A loses on Hermes. B loses because it adds weight and hides the
part this project exists to demonstrate.

## Consequences

- Zero runtime dependencies in the core.
- Convergence argument fits in a paragraph and a property test.
- No compaction: history grows forever. Acceptable for a ledger; measured in M7.
- No rich text, lists or other CRDT types. If the product ever needs comments with
  concurrent text editing, this substrate does not provide it.
- We must get contiguity, idempotent ingest and delta computation right ourselves.

## Revisit if

- The spike finds a divergence that cannot be fixed inside the fold.
- A policy needs information that records plus version vectors cannot express.
- The public API cannot hide version vectors from callers.

In any of those cases fall back to **B (Yjs)**, not A.
