# 0016 — Expense merge rules

**Status:** Accepted, amended 2026-11-23 (several payers, see the amendment at the end). Supersedes [0003](0003-edit-vs-delete.md).
**Date:** 2026-11-17

## Context

ADR-0003 decided that a concurrent edit and removal of an expense is shown to a person
instead of being settled by a rule, and three amendments worked out what that needs. The
policy stands. What changes here is the record that carries it, and with it one result.

Under ADR-0003 an `expense.rev` held a full copy of both field groups and, per group, a
**stamp**: the dot of the version that last changed it. The fold compared stamps across
heads. Building the fold on that shape needed two rules the ADR never stated:

- a group's value had to be read from the version its stamp named, not from the version
  carrying the stamp, because the carried copy could say something else;
- a version had to be ignored unless each stamp named a version of the same expense, in
  its author's past, that had itself changed that group.

Both exist only to police a field that restates what the records already say. And the
field cannot always say it. A stamp names one version. When two people make the same
change concurrently, the group has two current changes, and a version written on top of
both can name only one of them. The other is forgotten.

**The defect.** Dinner is 120.00 and everyone has seen it.

1. Maya changes the amount to 150.00. Theo, not having seen that, also changes it to
   150.00.
2. Sam, having seen only Maya's edit, changes the amount to 180.00.
3. Theo, having seen both 150.00 edits but not Sam's, changes the description to
   "Supper".

After step 2 the expense is contested: Theo's 150.00 and Sam's 180.00 had not seen each
other. After step 3, under ADR-0003, it was not. Theo's description edit stamped the
money group with Maya's edit, the lower dot of the two that agreed. Sam had seen Maya's
edit, so Sam's 180.00 became the only maximal stamp and took effect with no contest.
Theo's amount was dropped by an edit he made to the description, against a change he had
never seen, and which of the two agreeing edits survived depended on how two replica ids
sort. Every device agreed on the result, so no convergence test saw it. Running both
folds over the same 3,300 random histories, 11 differed, all of this kind.

## Options

**A. Keep full copies and stamps; make a stamp a list.** Fixes the defect. Keeps both
unstated rules, adds a third (the list must be exactly the current changes in the
author's past), and every one of them checks a stored value against a derivable one.

**B. Keep full copies, drop stamps; a version changed a group if its copy differs from
what its author had seen.** No stamps, but "changed" then depends on folding the past
of every version, and a restore to the same values as before the removal would change
nothing.

**C. A version carries only the groups it changes.** What a version changed is what it
carries. Nothing is restated, so nothing needs checking against the graph.

## Decision

**C.** The same reasoning removed `parents` from these records and `lamport` from the
envelope: a field that must always equal something derivable can only be wrong. A and B
lose because they keep, or reintroduce, something to derive and then verify.

The whole model follows. It replaces ADR-0003 and its amendments; nothing there needs to
be read to apply it.

### Policy

Two people who change the same thing without having seen each other have a conflict
that moves money between friends, and no rule can know which of them is right. It is
shown to a person, both sides at equal weight, and until someone decides the expense
counts at the last state all of them had seen. A change in its author's favour does not
apply itself against someone who never saw it. Agreement is not a conflict.

### Records

```
expense.rev     { expenseId, money?, words? }
expense.remove  { expenseId, note }
```

- Fields are in two groups. **money** is amount, currency, payer and split; it is atomic
  so shares always sum to the amount. **words** is description, date and note.
- A **version** is one of these records. An `expense.rev` carries the groups it changes
  and no others. A removal changes every group.
- Record-shape rules. A record that breaks one is stored and ignored (I11):
  1. **An expense begins whole.** A version is read only if it carries every group, or
     its author had seen a version of the expense that is read. So the first version
     is an add, and a removal or a partial edit of an expense nobody has added is
     nothing.
  2. An `expense.rev` carries at least one group.
  3. Known bodies are read strictly: exactly the fields above and, inside a group,
     exactly the fields this fold knows. Money it cannot fully interpret is not
     counted rather than counted wrongly. Shares must sum to the amount (I6).
- Versions name no parents. A version's `deps` already say what its author had seen.

### Reading the graph

- A **head** is a version no other version of the expense had seen.
- For each group, the **current changes** are the versions that changed it and that no
  other change to that group had seen.
- If the current changes of a group all carry the same value, that is the group's
  value. Two concurrent removals are a removal; two concurrent identical edits are that
  edit. If they differ, the group is **contested**.
- Concurrent changes to different groups therefore merge without a conflict, and a
  removal concurrent with any differing edit is contested.
- **No change is dropped without being seen.** Every change to a group either was seen
  by a later change to that group or is one of the current ones.

### The interim value

While any group is contested, a contested group takes the fold of **the versions every
head had seen**. If that fold is itself contested, the same rule applies to it. It
terminates: each step folds strictly fewer versions, and an expense begins with one
whole version. The interim value can be a state no single version records.

A removal that was being contested has not taken effect:

- Among the heads, if any group is contested, a group whose current changes are all
  removals takes the interim value too. A removal that is one side of a contest takes
  effect in no group.
- In a common past, a removal is passed over if a live version outside that common past
  is concurrent with it: someone was contesting it, and not every head had seen that.
  The group takes the value one level further down.
- A removal nobody was contesting counts. The interim value can be "removed": the
  expense is contested and counts for nothing until someone decides.

The groups showing an interim value are the **open** groups. An expense is live only if
every group has a value; otherwise it is removed as a whole.

### Writing

Each write is refused, and nothing is written, when its rule fails.

- **Add** carries both groups.
- **Edit** carries the groups whose value differs from what the writer sees, and is
  refused if none does: a no-op edit would contest a concurrent removal for nothing. An
  edit of a contested or removed expense is refused.
- **Remove** is refused on a removed expense, where it would contest any restore, and
  on a contested one.
- **Restore** writes a live version on a removal. It carries every group, because the
  removal changed every group, and takes its values from the caller. The core does not
  infer what was removed: two agreeing removals can have different pasts, and choosing
  between them would be the core deciding what a person meant to bring back.
- **Resolve** is the only write to a contested expense. The view offers one opaque
  handle per head and one for removal. The resolution carries the picked side's values
  for exactly the open groups, or is a removal. If the heads are no longer the ones the
  handle was issued for, it is refused as a stale view: the record must not say a
  person chose between sides they were not shown. Anyone in the group may resolve, and
  the side that lost can change it back with an ordinary edit.
- Two different resolutions written concurrently are two differing current changes to
  the groups they decided: contested again, at the interim value of the contest they
  were resolving. Two identical resolutions agree.

### What a version shows

A side of a contest, or an event in the history, shows a whole expense. For a group the
version left alone, that is the group's value in the fold of what its author had seen.
This is derived when shown; it is not a rule about what is valid.

### What the fold does not check

A version is not checked against the fold of its own past: an edit written on a
contest, a restore of a live expense, a second removal. Those converge and mean what the
rules above make of them. Only the write rules prevent them.

## Consequences

- **The case in Context is contested**, between Theo's 150.00 and Sam's 180.00, and
  counts at 150.00, which both heads had seen, until someone decides. Step 3 changes
  the description and nothing else. More conflicts reach a person than before; each one
  is a change that was previously discarded without anyone being told.
- Reading a value at its stamp, and stamp validity, are gone. One shape rule replaces
  them: an expense begins whole.
- Records are about 45% smaller for an expense edited one group at a time.
- The fold's cost is unchanged in kind: still between quadratic and cubic in versions
  per expense. Finding current changes compares all changes to a group, not only the
  heads, and measured about 40% slower on one expense with 400 versions (376 ms against
  256 ms). The benchmark decides whether it matters.
- A version written after an ignored one is read by what it carries. Under stamps it
  could be ignored for pointing at the ignored version.
- `spike/` still writes the superseded shape. It is evidence for the policy and for the
  interim rules, which its scripted scenarios exercise and this fold reproduces. It
  has the defect above.
- Evidence: `packages/chit/src/fold/expenses.test.ts`. The case above and a second one
  found by the comparison (seed 20261116) are named tests. A property checks, on every
  peer after every step of every random run, that the current changes are exactly the
  changes no other change had seen and that a group is contested iff they differ.

## Revisit if

- Users see conflicts on edits they consider unrelated. Response: split the money group,
  keeping amount and shares atomic.
- The interim rule causes visible balance flapping in practice.
- A third field group is added: "begins whole" and "a removal changes every group" then
  need a rule for versions written before the group existed.

## Amendment — 2026-11-23: several payers

An expense can be paid by more than one person: two people split a restaurant bill at
the till, and the group shares the whole of it. The Decision above says money holds "a
payer". Where it and this section disagree, this section holds.

### Record

The money group carries `payers: [{ member, amountMinor }]` in place of `paidBy`.

- At least one payer. Each paid at least one unit. No member appears twice. The amounts
  sum exactly to the expense amount. A group that breaks one of these is stored and
  ignored, as an unbalanced split is (I6, I11).
- The fold reads payers in member order, so two lists that differ only in order are the
  same value and do not make a conflict.
- Payers are inside the money group. Amount, payers and shares change together or not at
  all, so the merge and conflict rules above are unchanged: a different payer list is a
  different money value, like a different amount.
- The single-payer shape (`paidBy`) is not read. The record format has not been
  released, so nothing is migrated; a version in the old shape is ignored under rule 3.

### Balances

- **Net:** each payer is credited what they paid; each sharer is debited their share.
- **Pairwise:** sharers are taken in member id order. Each divides their share across
  the payers in proportion to what each payer is **still owed** from this expense,
  by the largest-remainder allocation in `money.ts`, ties to the lower member id. The
  last sharer therefore takes exactly what is left. A portion a payer owes themselves
  is not a debt.
- `uncounted` is `unknown-member` if any payer, not only any sharer, is not a member.

### Options

- **Strictly proportional, each share on its own.** Divide every sharer's share by what
  each payer paid. Lost: rounding does not respect what payers paid. At 0.03, paid
  0.01 by X and 0.02 by Y and shared three ways, every leftover unit goes to Y: X then
  owes Y 0.01 though X's net is zero. Pairwise rows would no longer add up to net, and
  the balance screen shows both.
- **Strictly proportional, net derived from pairwise.** Lost: net would no longer be
  paid minus share.
- **Sequential, by what is still owed (chosen).** Every sharer pays exactly their share
  and every payer receives exactly what they paid, so pairwise rows add up to net.

### Consequences

- A payer's portion of one sharer's share can differ from strict proportion by more
  than one unit. Measured worst case: 1.95 units with up to 8 sharers and 5 payers,
  2.6 units with up to 24 sharers (random cases, amounts up to 50.00). The property
  test bounds it at 3 units for the sizes it generates.
- `money.ts` computes `x * y / by` by long multiplication over `y`'s bits, so a weight
  can be any safe amount, not only basis points, without leaving the safe range (I7).
- Evidence: `packages/chit/src/money.test.ts` (validation, the 0.03 case, exact row and
  column totals, order independence), `fold/balances.test.ts` (net, pairwise and the
  0.03 case through the fold; pairwise adds up to net under property test with several
  payers in most runs), `fold/expenses.test.ts` (malformed payers and the old shape
  ignored), and the convergence suite, whose generator writes one, two and three payers.

