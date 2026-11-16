# 0001 — Hand-rolled grow-only record set, not Loro or Yjs

**Status:** Accepted 2026-11-16, on the spike's evidence (see Verdict at the end)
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

## Verdict — 2026-11-16

**Accepted.** None of the three conditions under "Revisit if" was met.

### What was run

`spike/spike.ts` holds the record set, the fold and thirteen scripted scenarios.
`spike/spike.test.ts` drives three peers with fast-check: random adds, edits, removals,
resolutions with a choice, payment claims and confirms, full syncs and partial
deliveries of one to four records in a random order. Edit values come from a pool of
three so that identical edits collide. Each run ends by delivering everything in a
random order and comparing the three serialised views. Each run is then repeated with
different device clocks, up to twelve hours either way, and a different final delivery
order, and must produce the same bytes again.

`pnpm tsx spike/spike.test.ts 10000 1`: 10,000 runs, 175,447 operations, all
byte-identical. Seed 2 and an unseeded run of 10,000 each passed as well. Runs in which
each shape occurred, seed 1:

| Shape | Runs |
|---|---|
| Concurrent removals of one expense | 4,963 |
| Concurrent identical edits to one group | 3,150 |
| Two heads merged silently, then contested on top of both | 179 |
| Two different resolutions of one contest, written concurrently | 957 |
| Money contested while a concurrent words edit merges | 615 |
| An edit that names one head of the two its author saw | 159 |
| A late expense landing after a confirmed payment | 711 |
| A confirm from someone who is not the payee, ignored | 2,959 |
| A contested expense whose interim value is "removed" | 13 |

### The three conditions

1. **A divergence that cannot be fixed inside the fold.** None found. fast-check never
   produced two peers with different views. It produced three failures of another kind:
   every peer agreeing on a value that was wrong, or that the test had not expected. They
   are listed below. One was a fault in the fold and was fixed inside the fold.
2. **A policy that needs information records plus version vectors cannot express.** None.
   The expense rules (ADR-0003 as amended) and the payment barrier (ADR-0004) are
   computed from dots and vectors alone. The spike found the opposite: a field the
   records carry, `parents`, is not needed.
3. **A public API that cannot hide version vectors.** `spike/usage.ts` is twenty lines:
   two peers, a contested expense, a resolution, a claimed and confirmed payment. It
   names no dot, vector, sequence number or parent. No method a caller uses takes or
   returns one.

The late-arrival case is scenario 9: a payment is claimed on a device whose clock is nine
hours fast and confirmed, then an expense written offline on a device five hours slow
arrives. By wall clock the expense is fourteen hours older than the claim. It is
classified after the payment, the payment stays at 30.00, and the balances are a plain
sum.

### What the spike found

- **Contiguity is not enough at ingest.** When records are delivered one at a time in an
  arbitrary order, a peer can hold a record without the records its author had seen.
  "Had seen" then stops being transitive, and the fold meets a stamp that points at a
  version it does not hold. With that check switched off, the spike's fold fails within
  a few hundred runs (seed 173968733). The spike's ingest declines a record until the
  receiver's vector covers the record's `deps`, as it already declines a gap, and sends
  in lamport order, which satisfies that in one pass. This is the item "we must get
  contiguity, idempotent ingest and delta computation right ourselves" under
  Consequences, made specific. ADR-0009 sends "in ascending seq per replica" and does not
  yet say this.
- **Heads must come from vectors, not from `parents`.** Seed -695448593, scenario 13.
  Two authors each named only one of the two heads they could see. The head they left
  out stayed a head, so the "last state everyone saw" fell back to a value older than one
  both had seen. Every peer agreed on it. The fold now takes a head to be a version that
  no other version had seen, and does not read `parents`. For authors who name every
  head the two definitions give the same answer. ADR-0003 and ARCHITECTURE §5 still
  describe heads through `parents`.
- **A contested expense can have "removed" as its interim value.** Seed -776557507,
  scenario 12. Two people each see a different edit clash with the same removal, and
  resolve their contests differently. All that both had seen is the original and the
  removal, so the rule in ADR-0003's amendment folds to "removed". The expense is
  contested and counts as nothing until someone decides. This is the rule working as
  written, and it converges, but ADR-0003 does not mention the case, and a resolution
  that keeps the expense then has no interim value to build on: it has to take a side.

The second and third need a decision recorded against ADR-0003, and the first against
ADR-0009. They refine those decisions. They do not reopen this one.

### Not covered by this evidence

- `payment.retract`, `reopen.request` and `reopen.answer` are not in the spike.
- A record whose `deps` misstate what its author had seen. The fold trusts vectors.
- More than three peers, and histories longer than sixty operations.
- The spike's fold still throws on a graph it cannot read where the core must ignore
  the record (ARCHITECTURE I11). No run reached it with causal ingest on.

### Follow-up — 2026-11-16

The three findings above are now recorded: heads and the removal rule in ADR-0003's
second amendment, causal closure in ADR-0009's amendment and ARCHITECTURE I17. The spike
was changed to match: no `parents` field, a resolution that picks a side, and a restore
operation. With those changes 10,000 runs pass on each of seeds 1, 2 and 3
(`pnpm tsx spike/spike.test.ts 10000 1`). The shape counts in the table above are from
the earlier harness and no longer reproduce exactly; merged-then-contested now occurs in
about 300 runs of 10,000, and two different restores of one removal in about 450.
