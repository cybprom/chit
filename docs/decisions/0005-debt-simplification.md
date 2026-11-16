# 0005 — Exact minimum-transfer plan up to 12 people, greedy above

**Status:** Accepted, amended 2026-11-16 (see Amendment at the end)
**Date:** 2026-11-14

## Context

Given each member's net position, find the fewest payments that settle everyone. Every
device must compute the identical plan from the same state, or people see different
instructions (screens 08–10).

Finding the true minimum is NP-hard: it is equivalent to partitioning the non-zero
positions into the largest number of subsets that each sum to zero. A subset of size k
settles in k−1 payments.

## Options

**A. Greedy only.** Repeatedly match the largest debtor with the largest creditor. Fast,
at most n−1 payments, not always minimal. Simple to make deterministic.

**B. Exact by subset dynamic programming.** Enumerate subsets by bitmask, find the
maximum number of disjoint zero-sum subsets, then settle each with a chain. Exponential
in the number of members with a non-zero position. Around 2^n·n work: trivial at 9,
fine at 12, unreasonable past about 20.

**C. Exact below a threshold, greedy above.**

## Decision

**C**, threshold 12 non-zero positions.

- Input is the net vector in integer minor units of the group currency.
- Members are sorted by id (bytewise) before anything else. All iteration, and every tie,
  follows that order. Sets and maps are never iterated in insertion order.
- Exact phase: among partitions with the maximum subset count, the first found by
  ascending bitmask order wins. That is arbitrary but fixed.
- Within a zero-sum subset: greedy largest-debtor to largest-creditor, ties by member id.
- The algorithm carries a version constant. Changing its behaviour means bumping it.
- The "direct way" count shown on screen 08 is the number of member pairs with a non-zero
  pairwise balance.

A alone loses because the screen makes a specific claim ("4 payments instead of 11") and
a non-minimal answer weakens the one place the algorithm is visible. B alone loses
because one group of 25 would hang a phone.

## Consequences

- Minimal plans for every realistic group. A stated fallback above that.
- Deterministic across devices on the same algorithm version.
- Devices on different versions may compute different plans. Mitigated: a plan is advice;
  once anyone acts, the payment is a record and identical everywhere.
- The plan can route money between people who never shared an expense. The design
  explains this on screen 08.

## Amendment 2026-11-16 — what the balance rows show

The design did not say how the per-person rows on the balance screen behave once someone
pays through the plan. Raw pairwise sums go wrong: after you pay Nkem 82.20 under the
plan you are square, but the raw sums still say you owe Theo and Priya, and that Nkem
owes you.

Decision:

- A payment records how it was made: `direct` (from a person row) or `plan`.
- **Until a group has a live plan payment**, rows are raw pairwise sums: expenses and
  direct payments between the two people. This is screen 03, where you can owe Theo
  while being owed overall.
- **Once a group has any non-void plan payment**, rows are your transfers in the current
  plan, computed from net positions. A person who is square has no rows and no move.
- Net positions are always the truth. Rows are a presentation of them.

Rejected: always raw pairwise (asks a square person to pay); always plan-derived
(contradicts screen 03); rewriting debts when a plan payment lands (order-dependent,
hard to explain). Revisit when the settlement screens are built on real data: this is
the least certain decision in the set.

## Revisit if

- A user-reported plan is visibly worse than one they can find by hand.
- The fold's time budget (measured in M7) is dominated by simplification.
