# 0006 — Group currency; rate frozen into the expense version

**Status:** Accepted
**Date:** 2026-11-14

## Context

An expense in one currency, a group in another, rates fetched at different moments on
different devices. If each device converts with whatever rate it last fetched, two
devices holding identical records show different balances. That is divergence by another
name.

The design settles part of this: a group has one currency ("EVERYTHING IN € EUR", screen
19; "currency belongs to a group, not a person", screen 22). An expense can still be
entered in another currency (the tappable glyph on screen 01).

## Options

**A. Resolve at read time.** Each device converts using its own latest rate. Diverges.

**B. Shared rate table in the ledger.** Rates are records; conversion looks up the rate
for the expense date. Converges, but needs a rule for which of several concurrent rate
records wins, and an edited rate silently changes old expenses.

**C. Freeze the rate into the expense version.** The author's device attaches the rate it
used. The rate is part of the atomic money group (ADR-0003).

**D. No conversion.** Per-currency balances only. Converges trivially. Contradicts the
design, which shows one figure per person.

## Decision

**C.**

- Every expense version whose currency differs from the group's carries a rate.
- The rate is a ratio of two integers. Conversion is integer arithmetic with
  round-half-even, using BigInt. No floats (ARCHITECTURE I7).
- Shares are stored in the expense's own currency and sum exactly to its amount. Each
  share is converted, and the rounding remainder is allocated deterministically so
  converted shares sum exactly to the converted amount.
- Fetched rates live in a local cache outside the ledger. They are a convenience for
  filling in the field, not shared state.
- No rate available offline: use the cached rate of any age; if there is none, the user
  types one. An expense is never saved without a rate.
- Changing a rate is an edit to the expense, with all that implies: visible in history,
  conflict-detected like any other money edit.
- Minor-unit exponents come from a fixed ISO 4217 table shipped in the core.
- Payments are always in the group currency.

A loses on convergence. B loses because it adds a second conflict domain for no gain and
lets one write alter many expenses. D loses to the design.

## Consequences

- Balances converge because rates are data.
- The rate used may be stale. The person who paid can correct it. This is honest: at a
  dinner table with no signal, nobody knows the true rate.
- Two people cannot disagree about a rate invisibly.
- Hermes must support BigInt. To be verified before the currency work.

## Revisit if

- BigInt is unavailable on a target runtime. Fallback: bounded integer ratio with a
  documented maximum amount.
- Users want a group-wide rate ("we all changed money at 1 650"). That is option B for a
  specific pair, added as an explicit record type.
