# 0003 — Expense as a version graph; concurrent edit and delete is a surfaced conflict

**Status:** Superseded by [0016](0016-expense-merge-rules.md). Kept as history: the policy here stands, the record shape and the rules built on stamps do not. Amended three times on 2026-11-16 before that.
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

## Second amendment — 2026-11-16

Running the model under random interleavings (three peers, 10,000 runs, see ADR-0001's
verdict) found two more faults and settled two open points. Everything above is left as
written. Where it and this section disagree, this section holds.

### 1. Versions do not name parents; heads are derived

The Decision says "each version names its parents" and finds heads from that. A version
also carries the vector of what its author had seen. That is two statements of one
relation, and they can disagree.

Counterexample (seed -695448593). Maya and Theo both change the description to "Dinner
at Luca's": two heads that agree. Each then changes it again, to different values, and
each names only one of the two heads as its parent. The head they left out stays a head.
It had not seen the other first edit, so the versions every head had seen shrink to the
original, and the interim description is "Dinner": older than what both people were
looking at. Every device agreed on it.

**Rule.** `parents` is removed from `expense.rev` and `expense.remove`. A head is a
version of the expense that no other version of it had seen. For authors who would have
named every head, this gives the same heads.

The alternative was to keep `parents` and validate it against the vector. It lost
because a field that must always equal something derivable is a field that can only be
wrong.

### 2. A removal that was being contested has not taken effect

Counterexample (seed -776557507). Sam removes the expense. Maya's edit clashes with that
removal on her phone; Theo's edit clashes with it on Sam's. Maya resolves hers by
removing, Sam resolves his by keeping. The two resolutions are concurrent and differ, so
the expense is contested again. The only versions both resolvers had seen are the
original and Sam's removal, and those fold to "removed". But neither resolver ever saw
that removal stand unopposed. Each saw it as one side of a contest.

**Rule.** When folding a common past, a removal is passed over if a live version of the
expense outside that common past is concurrent with it. Someone was contesting the
removal, and not every head had seen that. The group then takes the value from one level
further down, by the same recursion as the first amendment. A removal that no such
version is concurrent with still counts.

The first amendment's derived rule, "a removal that is one side of a contest has not
taken effect in any group", is this rule seen from the heads: there, both sides of the
contest are present, and the removal is held back in every group. This section extends
it to removals whose contest lies outside the versions being folded.

What the rule gives:

- The counterexample counts at the original value, 120.00.
- A removal everyone saw, followed by two different concurrent restores, is contested at
  "removed". The last state everyone saw really was a removal. So the interim value can
  be "removed", and anything that displays a contested expense must allow for that.
- Two people who each remove the expense, each after an edit the other had not seen,
  have removed it. Agreement is not a conflict.
- Two different concurrent resolutions of an edit against a removal still count at the
  interim value of the contest they were resolving, as the first amendment says.

Two wider rules were tried and lost.

*Pass over any removal that any live version is concurrent with, at every level.* The
random run broke it in under forty runs: two people who both remove, each after a
different edit, would show the expense as live with nothing contested and so nothing for
anyone to resolve.

*Drop every such removal from the common past before folding it.* For a removal whose
challenger is outside the common past this is the rule above. For one whose challenger
is inside, it would let the edit side of an unresolved contest take effect: two
different resolutions of 150.00 against a removal would count at 150.00, which is option
B, rejected in the Decision as the interim value.

### 3. A resolution picks a side

The resolver picks one of the head versions, or removal. The resolution takes the picked
version's values for the groups that were showing an interim value, stamps exactly those
groups, and keeps the merged value and stamp of the rest. Picking a head that is a
removal is a removal.

A resolution does not build on the interim value. The interim value can be "removed",
and then it holds no payer or split to build on. The view lists the sides of a contested
expense so that a caller picks by position and never handles a version identifier.

### 4. Restore

"Can still change it back" needs an operation the model did not have: a live version
written on top of a removal. It stamps both groups, because the removal did. It starts
from what was removed, which is the fold of the versions every removing head had seen.
The core needs it; the spike has it as `restoreExpense`.

### 5. Two rules for the write API

- **An edit that changes no value stamps nothing.** A group whose value is unchanged
  keeps its stamp, and an edit that changes nothing writes no record. Otherwise opening
  an expense and saving it untouched would contest a concurrent removal.
- **Removing a removed expense is refused.** A second removal on top of the first would
  be a version concurrent with any restore, and would contest it for no reason.

### Consequences

- Records are smaller, and one class of malformed graph cannot be written.
- Finding heads compares versions pairwise. Expenses have few versions; the fold
  benchmark will say if it matters.
- The interim value is "removed" in about 5% of random runs once restore exists. It is
  not a corner case.
- A restore over two agreeing removals starts from the last state both removers had
  seen, which can be older than what either of them removed.
- Evidence: `spike/spike.ts` scenarios 12, 13, 13b, 13c and 14, and the expectations in
  `spike/spike.test.ts`.

## Third amendment — 2026-11-16

Two points the second amendment left as the spike had them. Both are decided here for
the core. Where this section and the second amendment disagree, this section holds. The
removal rule in the second amendment's §2 stands as written.

### 1. A restore takes explicit values

The second amendment's §4 has a restore start "from what was removed", which the core
would have to work out. Over two agreeing removals with different pasts, that is the
last state both removers had seen, which can be older than what either of them removed.

**Rule.** `restoreExpense` takes the values of the restored expense from the caller, as
an edit does. The core does not infer them. It writes a live version on top of the
removal and stamps both groups.

The alternative was to infer the pre-removal state in the core. It lost because there
is no single such state when the removals had different pasts, and any choice between
them is the core deciding what a person meant to bring back. The caller has a screen in
front of a person; the core does not.

### 2. A resolution takes a handle from the view, and refuses a stale one

The second amendment's §3 has the caller pick a side by its position in the view. A
position means something only for the list it came from. If another head arrives
between reading the view and resolving, the same position names a different version,
and the resolution would also claim to have decided against a side its author never
saw.

**Rule.** For a contested expense the view carries an opaque handle for each choice.
The handle identifies the set of sides that was shown, plus the choice among them, or
removal. `resolveExpense` takes that handle. If the heads have changed since the view
it came from, it throws a typed stale-view error and writes nothing. The caller reads
the view again and asks again.

The handle is opaque to the caller. It is not a dot or a vector as far as the API is
concerned, and nothing may be read out of it.

The alternative was to resolve against whatever heads exist at the time of the call. It
lost because the record would say a person chose between sides they were not shown.

### Consequences

- The conflict screen must handle one more outcome of resolving: the view moved, show
  it again. That is a re-render from the new view, not an error surface.
- A restore is as easy to get wrong as an edit, and no easier: the caller supplies the
  split, and the constructor checks it sums to the amount.
- The spike still infers a restore's values and resolves by position. It is evidence
  for the fold, not for these two API rules.
