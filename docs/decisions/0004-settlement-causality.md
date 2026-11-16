# 0004 — Payments are fixed amounts; the barrier is a causal classification

**Status:** Accepted
**Date:** 2026-11-14

## Context

Someone settles up at 4pm. Someone else, offline since morning, adds an expense they
incurred at 2pm and syncs at 6pm. Was that expense inside the settlement?

The design answers in words on screen 12: it is "older by his clock and later by
causality", so it lands after the settlement and starts the next round. The design also
fixes who may do what (the reversal rule, DESIGN §4) and shows a two-step payment: the
payer says "I've sent it", the payee confirms (screen 11).

## Options

**A. Settlement as a snapshot ("we are square as of now").** Then the late expense must
be assigned to one side of the snapshot, and the balance depends on that assignment. This
is the version of the problem where a wrong ordering produces a wrong balance.

**B. Settlement as a timestamped cutoff.** A with wall clocks. Wrong.

**C. Payment as a fixed-amount record.** A payment says "X paid Y this much". Balances are
a plain sum of expense shares minus payments. A late expense changes the residual and
never touches the payment. No ordering is needed for the arithmetic at all.

## Decision

**C**, plus a causal classification for display.

- `payment.claim { from, to, amountMinor }` is written by the payer.
- `payment.confirm` is valid only if authored by the payee.
- `payment.retract` is valid only if authored by the payer and not causally after a
  confirm it had seen. It is self-adverse, so it is unilateral.
- A confirmed payment is a two-party agreement. Undoing it takes `reopen.request` from
  either party and `reopen.answer { accept: true }` from the other.
- Validity is evaluated in the fold from `author`. An invalid record is ignored
  identically on every device.
- **The barrier:** an expense version is *inside* a confirmed payment iff it is in the
  causal past of the claim (version-vector containment, ADR-0002). Anything else is
  *after* it. This drives where it is drawn and the sentence that explains it. It does
  not change any number.
- Concurrent `retract` and `confirm`: the retract is valid (it had not seen the confirm),
  the payment is void, and the history says so.
- The view exposes confirmed balances and in-flight claims separately, so the UI can show
  "on its way, not done".

A loses because it turns an ordering question into a balance question. The honest
finding is that the famous hard problem mostly disappears if a settlement is modelled as
what it physically is: a transfer of a fixed sum.

## Consequences

- Balance arithmetic is commutative. It cannot be wrong because of ordering.
- "Nothing that arrives later will change it" is true by immutability, not by policy.
- The causal check is still required, and still the centre of the writeup, but its job
  is explanation: telling people why an old-looking expense appears after the line.
- The reversal rule is enforced in the core, so no UI can bypass it.
- An unconfirmed claim is visible to everyone as in flight. There is no private state.

## Revisit if

- The product needs "close the books" semantics where late items are rejected rather
  than carried forward. That would require option A and real coordination.
- Authorship stops being trustworthy (see ADR-0007): validity-by-author would then need
  per-record signatures.
