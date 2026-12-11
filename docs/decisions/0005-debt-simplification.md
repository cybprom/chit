# 0005 — Exact minimum-transfer plan up to 12 people, greedy above

**Status:** Accepted, amended 2026-11-16, 2026-11-25 and 2026-12-07 (see Amendments at the end)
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
the least certain decision in the set. **Superseded by the 2026-12-07 amendment.**

## Amendment 2026-11-25 — the rules as built (algorithm version 1)

"First found by ascending bitmask order" did not name one partition: a search can meet
the optimal partitions in several orders. Version 1 of `fold/simplify.ts` fixes it:

- Ids sort by UTF-16 code unit (`compareText`), as everywhere else in the fold, not by
  UTF-8 byte. Zero positions are dropped; bit i is the i-th remaining member.
- The threshold counts non-zero positions: exact at 12 or fewer, greedy over everyone above.
- Exact phase: for every mask, the most zero-sum parts it splits into, in about
  2^n·n steps. Then, while members remain, take the part holding the lowest remaining
  bit: the smallest-valued zero-sum submask of the remainder that contains that bit and
  leaves the most parts possible. Each step picks one part, so devices agree.
  Rejected: the smallest-valued valid submask overall. It is equally fixed, but which
  member's part comes first then depends on amounts, not ids alone.
- Within a part, and in the greedy phase: largest debtor pays largest creditor; on equal
  amounts the lower id goes first.
- Transfers are sorted by payer, then payee. A pair appears at most once.
- The plan carries `version`, `transfers`, `direct` and `exact` (false when greedy ran),
  and is part of the `View`. `direct` counts unordered pairs whose pairwise balance nets
  to non-zero.
- Positions that are not safe integers, repeat a member, or do not sum to zero throw
  `RangeError`. The fold cannot produce them (I7, I8), so a throw is a bug, not data.

Measured: 0.29 ms for the slowest of three 12-position shapes on an M1 Pro
(`bench/fold.ts`), against a 50 ms budget.

## Amendment 2026-12-07 — "my move" is what the plan asks of me

Owner decision, ahead of the settlement plan screens. It replaces the rows rule of the
2026-11-16 amendment.

- **Rows always show direct balances**: pairwise sums of expenses and payments between the
  two people, whether or not a plan payment exists. Rows no longer switch to plan
  transfers.
- **My move is what the plan asks of me.** If the plan has me paying someone, that payment
  is the one terracotta region ("Pay Nkem A. 22.20") and the button repeats it (DESIGN §4,
  assertion 04).
- **My direct debts still show**, as plain rows with no signal ("You owe Theo").
- **If the plan asks nothing of me, nothing is terracotta**, even where I owe someone
  directly.

Options:

- **Rows switch to plan transfers once a plan payment exists** (the 2026-11-16 rule). Lost:
  the rows change meaning on an event nobody sees on the balance, and the move before and
  after it is computed two different ways.
- **My move is my direct debts.** Lost: the button would ask for a sum the plan does not have
  me pay (`05-balance-nine-people-expanded`: 82.20 owed directly, 22.20 paid through the
  plan; DESIGN §9), and someone owed more overall would be asked to pay.
- **My move is the plan's payment; rows stay direct (chosen).** The terracotta pair names the
  payment the tap leads to, and the rows still say who owes whom, without asking for it.

Consequences:

- `payment.kind` (`direct` or `plan`) no longer changes what the rows show. It still records
  how a payment was made.
- After a plan payment a person can be square overall and still see direct rows, plain,
  saying they owe someone. The hero and the absence of terracotta say there is nothing
  to do; the rows say how the balance is made up.
- DESIGN §10.34 records the decision; the settlement plan screens build it.

## Amendment 2026-12-11 — the rows are the plan's payments

This replaces the 2026-12-07 rule that "rows always show direct balances". The 2026-12-07
Consequences accepted that "a person can be square overall and still see direct rows". In
use it was worse than that. Once everyone had paid as the plan said, every net was zero, but
the direct balances were not. The person everyone paid saw a row saying they owed each of
them, and the others saw rows saying people owed them. The balance did not read as square,
because "square" was tested on direct balances. Rows that say people owe each other after
everyone has paid are false.

- **The balance's rows are the plan's payments to and from me:** "You pay Nkem 22.20",
  "Inés pays you 35.00". The plan is built from net balances, so a person is only ever a
  payer or only a payee in it. My rows are therefore all "You pay" or all "pays you".
- **The terracotta region is unchanged:** my payments in the plan, less any I have said I
  sent. Up to three are washed rows (one is "Pay Nkem", several "Settle N balances", N the
  number of payments); from four, one summary row (assertion 03). "Owe you" lists the plan's
  payments to me, quiet.
- **Square means every net is zero**, not that no direct balance remains. Then no row shows a
  debt anywhere and the group reads as square, on the balance, the group list and the person
  sheet (whose "Remind" also follows the plan).
- **Direct balances stay on the every-position screen** (`09-settle-audit-2`), where the
  plan's "Why Nkem?" explains how the plan replaces them.
- A property test over random groups checks it: after every payment in the plan is
  confirmed, every net is zero and every member's rows are empty, on every phone.

Options:

- **Keep direct rows; only fix "square".** The hero would read square while rows still said
  "You owe Theo". Lost: two parts of one screen would contradict each other.
- **Rows from the plan (chosen).** The 2026-12-07 objection to plan rows was that they
  switched meaning once a plan payment existed. These rows never switch: they are always the
  plan's payments, from the first expense on.

## Revisit if

- A user-reported plan is visibly worse than one they can find by hand.
- The fold's time budget (measured in M7) is dominated by simplification.
