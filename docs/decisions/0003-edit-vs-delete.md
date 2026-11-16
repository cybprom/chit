# 0003 — Expense as a version graph; concurrent edit and delete is a surfaced conflict

**Status:** Accepted, amended 2026-11-16 (see Amendment at the end)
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

## Amendment — 2026-11-16

Writing the fold for the first time found two holes in the Decision above. The original
text is left as written. Where it and this section disagree, this section holds.

### 1. The interim value is a fold, not a version

The original interim rule picks "the newest version that is in the causal past of every
head", ties broken by `(lamport, replica)`. That assumes the last state everyone saw is
held by one version. It is not always.

Counterexample. Maya edits the description to "Dinner at Luca's". Theo, concurrently,
edits the amount from 120.00 to 150.00. They sync: different groups, so the two heads
merge silently and both people see "Dinner at Luca's" at 150.00. Then Maya changes the
amount to 180.00 while Theo removes the expense, each naming both heads as parents. The
versions every head had seen are the original and the two merged edits. The two edits
have the same lamport, so the tie-break picks one by replica id. One choice shows the
old amount, the other the old description. Neither is what both people last saw.

**Rule.** The interim value of a contested group is the fold of the versions that every
head had seen. If that fold is itself contested for the group, the same rule applies to
it, recursively. It terminates because each step is a strictly smaller set and the
creating version is never contested. The rule is applied per field group: an uncontested
group uses its merged value as normal.

The alternative was to keep choosing a single version and add tie-breaks until the
counterexample passed. It lost because a tie-break chooses and this needs a merge: any
choice of one version drops a change that every party had already seen.

### 2. Agreement is not a conflict

The original rule calls a group contested when it has more than one maximal, mutually
concurrent stamp. Followed literally, two people who remove the same expense at the same
time are in conflict, and so are two people who make the same correction.

**Rule.** A group is contested only if its concurrent maximal stamps carry different
values. Two concurrent removals are a removal. Two concurrent identical edits are that
edit. A removal concurrent with any differing edit is still contested.

The alternative was to keep the literal rule and let the surface show two identical
sides. It lost because it asks a person to choose between two things that are the same,
and it holds a removal both people wanted in limbo until someone does.

### What follows from the two rules

Both were needed to make the rules above computable, and both are derived, not new
policy.

- **A removal that is one side of a contest has not taken effect in any group.** A
  removal stamps every group, so it can be the only maximal stamp in a group nobody else
  touched. If the amount is contested between an edit and a removal, the description is
  not shown as removed: it takes the interim value too.
- **A resolution stamps exactly the groups that were showing an interim value.** If it
  kept the stamps of the version it chose, a concurrent resolution that had seen that
  version would silently override it. Stamping the decided groups means two different
  resolutions written at the same time are contested again, and their interim value is
  the interim value of the contest they were resolving. Two identical resolutions agree,
  by rule 2.

### Consequences

- The interim value can be a state no single version records. Anything that displays
  it must read it from the fold, not from a version.
- Comparing values needs a canonical form for the money and words groups.
- Fewer conflicts reach a person than under the original rule.
- Evidence: `spike/spike.ts`, scenarios 5 to 8.
