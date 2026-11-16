# 0003 — Expense as a version graph; concurrent edit and delete is a surfaced conflict

**Status:** Accepted
**Date:** 2026-11-14

## Context

Maya changes an expense from 120.00 to 150.00 offline. Theo removes the same expense
offline. Neither saw the other. Both sync. There is no universally correct outcome, and
the answer moves money between friends.

The finished design already commits to a position: screen 06 shows both versions at
equal weight and asks a person to choose; screen 05 records how it ended; screen 07
shows the same surface when nothing clashed.

## Options

**A. Delete wins.** Simple. Silently discards an edit its author believes was saved. The
deleter never saw the new amount, so the deletion was not a judgement about it.

**B. Edit wins (resurrect).** Never loses money silently. But silently overrides a
deliberate removal; Theo sees the expense reappear with no explanation.

**C. Last writer wins by timestamp.** Arbitrary, and decided by whichever clock is wrong.

**D. Tombstone with a review queue.** The removal applies; the edit waits somewhere for
review. Honest, but the default still hides money, and a queue is a second place to look.

**E. Surface it.** Keep both versions alive. Mark the expense contested. Any member
resolves it by writing a version that descends from both. Until then, apply a
deterministic interim value.

## Decision

**E**, with **the last version everyone saw as the interim value**.

Model: an expense is a small graph of immutable versions. Each version names its parents.
A removal is a version too. More than one head means the authors did not see each other.

- Fields are grouped into **money** (amount, currency, rate, payer, split) and **words**
  (description, date, note). The money group is atomic so shares always sum to the amount.
- Each version records, per group, the dot of the version that last changed it. Across
  heads, a group is contested iff it has more than one maximal, mutually concurrent stamp.
- Concurrent edits to different groups merge without a conflict.
- A removal counts as changing every group, so removal concurrent with any edit is
  contested.
- A contested expense cannot be edited, only resolved. Resolution is a new version with
  all heads as parents. Anyone in the group may resolve. The losers "can still change it
  back", which is just another edit.
- **Interim rule:** while contested, balances use the newest version that is in the
  causal past of every head: the last state all the disagreeing parties had seen. Ties
  break by `(lamport, replica)`. In the example that is 120.00. Neither Maya's 150.00
  nor Theo's removal takes effect until someone decides. This matches screen 06's
  wording ("your share *would be* 50.00") and the reversal rule: an edit that moves a
  balance in its author's favour should not apply itself against someone who never
  saw it.
- Two people resolving differently at the same time produce two heads again: still
  contested, same rule applies. It converges because the rule is a function of the set.

A, C lose because they discard a person's action without telling anyone. D loses because
its default hides money. B loses because it overrides a decision silently. B was also
considered as the interim value and lost: it would let one side's change take effect
before anyone chose it.

## Consequences

- Nothing is lost silently, and every device shows the same interim balance.
- Balances can change when a conflict is resolved. The UI says so before the choice
  (`Your share would be 50.00`).
- "Contested" is derived from the graph, so there is no flag to forget to clear. This is
  what makes "never clay in history" (DESIGN assertion 07) true by construction.
- Edit-versus-edit on money is also a surfaced conflict, not last-writer-wins.
- Slightly more conflicts than a field-level merge would raise: changing the payer and
  the amount concurrently is contested, because they are one group.

## Revisit if

- Users see conflicts on edits they consider unrelated. Response: split the money group,
  keeping amount and shares atomic.
- The interim rule causes visible balance flapping in practice.
