# 0004 — Payments are fixed amounts; the barrier is a causal classification

**Status:** Accepted, amended 2026-11-25 (twice) and 2026-12-08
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

## Amendment — 2026-11-25: the rules as built

The Decision fixes who may do what. Building it needed the details below. Where they
and the text above disagree, this section holds.

### Validity, read from `author`

- **Claim:** written by the `from` it names, to a different member, for a whole positive
  amount, with exactly the fields `paymentId, from, to, amountMinor, note`. A second claim
  under a taken `paymentId` is ignored, whoever wrote it. "First" is causal order, broken
  by dot: a record's past is smaller than its own, so the sum of its `deps` orders it
  after everything it had seen, the same on every device.
- **Confirm:** by `to`, having seen the claim.
- **Retract:** by `from`, having seen the claim, and having seen no valid confirm. A confirm
  written after seeing a valid retract needs no rule of its own: the payment is void.
- **Reopen request:** `{ paymentId, requestId, note }` by `from` or `to`, having seen a
  valid confirm. The request carries its own id, as a claim does, so the answer can name
  it. The note is the form's optional note (DESIGN §4). Ids are taken by the first valid
  request in causal order across all payments, so a request can never be answered on
  behalf of another.
- **Reopen answer:** by the party who did not ask, having seen the request.

A record that breaks one of these is stored and ignored (I11).

### Status

`void` if any valid retract stands or any request is accepted; otherwise `confirmed` if
any valid confirm stands; otherwise `in-flight`. Void is final: paying again is a new claim.

A request's answer is read from its **current answers**, the ones no other answer to it
had seen. `accepted` only if every current answer accepts. Concurrent yes and no from one
person's two phones reads as `declined`, and the payment stays confirmed. A later answer
that had seen both decides. Undoing an agreement needs an unambiguous yes; the barrier
stands until there is one.

### What the view shows

- `net` and `pairwise` count **confirmed** payments only. Claims in flight move nothing.
  They are summed per direction in `balances.inFlight`, so the screen can say "on its way,
  not done". A payment naming someone who is not a member counts for nothing and says so
  (`uncounted`), for the same reason as an expense.
- The barrier is read for one payment at a time (`Replica.barrier(paymentId)`): the
  **expense versions** in the claim's causal past, by event id. It is per version, as the
  Decision says. Whether a screen shows an expense as inside when any version is, or only
  its current one, is a display rule for the settlement screens; the core gives them the
  versions.
- Each payment has a history of the records that counted. Each event lists the events of
  the same payment its author had not seen (`unseen`), so a retract and a confirm written
  concurrently show as exactly that.

### Alternatives that lost

- **Counting claims in flight in the balance.** ARCHITECTURE §5 once read "minus non-void
  payments". A claim alone moves a balance in its author's favour, which the reversal rule
  forbids. Lost.
- **Referring to a request by its dot.** It saves a field, but no other record names
  another by dot, and an id keeps answers readable in a log. Lost.
- **The barrier listed on every payment in the view.** Simplest for a screen, but it
  grows with payments times versions: on the 10k-record benchmark the view reached 20 MB
  and the fold 530 ms, against 5.9 MB and 77 ms read on demand. A compact form would be
  the claim's version vector, which the public surface never carries. Lost.
- **Accept wins over decline.** It reopens a confirmed payment on the strength of an
  answer the same person contradicted. Lost.

## Amendment — 2026-11-25: the payee records a payment received

Someone hands the payee cash, and the payee is the one holding a phone. The payee may now
write the payment. Where this and the text above disagree, this section holds.

### The record

`payment.record { paymentId, from, to, amountMinor, note }`, the claim's fields, valid only
from `to`, under the same shape rules as a claim. Claims and records share one id space:
the first of either under an id, in causal order, takes it.

A record **counts at once**. It moves the balance against its author, so the reversal rule
lets the payee act alone, and no confirm is asked of the payer: the payer gains by it.

### Retract and reopen on a record

- `payment.confirm` and `payment.retract` name a claim. On a record they are stored and
  ignored. There is nothing to confirm, and nothing in flight to retract.
- A record is undone the way a confirmed payment is: `reopen.request` by either party,
  having seen the record, and an accepting answer from the other. The record stands in for
  the confirm a request must have seen.
- So the payee cannot take back their own record alone. Doing so would move the balance in
  their favour after the payer may have relied on it. A typo is fixed by a reopen the payer
  accepts, or by a second payment in the other direction.

### The duplicate

A payer says "I've sent it" while the payee, not having seen that, records the same money
arriving. Two records, one payment.

- A claim and a record are a **possible duplicate** when they name the same `from` and
  `to`, the same amount, and are concurrent: neither author had seen the other. A different
  amount, or one that had seen the other, makes them separate payments, with no question.
- Each such pair is its own question. A claim concurrent with two same-amount records is in
  two questions. A record arriving late can add a question; it never changes which pair a
  decision was about.
- **It counts once.** While any question a claim belongs to is not decided "two payments",
  the claim is **held**: it counts for nothing, in flight or confirmed, and its own events
  are kept in its history. The record counts by its own status. Because the amounts are
  equal, a late record turning a confirmed claim into a held one changes no balance.
- `payment.duplicate { claim, record, same }` decides a question. Anyone in the group may
  write it, having seen both, as with an expense conflict (ADR-0016). The view offers one
  opaque handle per answer while the question is contested; a draft whose handle no longer
  matches what the writer holds is refused as a stale view.
- The **current decisions** are the valid ones no other valid decision had seen. Agreeing,
  they decide; differing, the question is contested again, until a decision that had seen
  them all.
- **A decision is valid only if its author saw the question open**: no valid decision in
  its past, or current ones that differ. A decision written on top of a decided question is
  ignored.
- `same`: the claim stays held for good. `two`: the claim follows its own lifecycle, and
  counts once confirmed.
- A wrong answer is undone through the payments, never by re-deciding. Wrongly "same":
  the payer claims again; that claim had seen the record, so it is separate. Wrongly
  "two": the payer retracts the claim in flight, or either party asks to reopen it.

### What the view shows

- Each payment has `kind` (`claim` or `record`), `held`, and `duplicates`: per question,
  the claim, the record, the decision (`contested`, `same`, `two`) and the two handles.
- History kinds `recorded`, `same-payment` and `two-payments`. A decision appears in both
  payments' histories.
- Balances skip held claims, in flight and confirmed alike. The barrier of a record is its
  causal past, as for a claim.

### Alternatives that lost

- **A claim by the payee, read by its author.** No new record type, but a body's meaning
  would hang on who wrote it, and a log would read "claim" for two different acts. Lost.
- **The payee retracts their own record alone.** Simple, and symmetric with a payer's
  retract. Lost: a payer's retract undoes something that moved nothing; a payee's would
  undo something that already counted, in the author's favour.
- **Match each claim to at most one record**, greedily in causal order. Fewer questions,
  but a record arriving late with a smaller past would take the claim from the record a
  decision already named. Lost to one question per pair.
- **A decision that had seen another overrides it**, as an edit overrides an expense
  resolution. Lost: anyone may decide, and moving "two" to "same" after the claim was
  confirmed would drop a counted payment, in the payee's favour, by a third person.
- **Count both until someone decides.** Lost: the payer would be credited twice for one
  transfer, against the payee, who never agreed to it.

## Amendment — 2026-12-08: the payee says it has not arrived yet

Owner decision, building the claim screens. The payee's answer to a claim was "Yes, it
arrived" or silence. The design adds "Not yet" (`09-never-arrived-1` … `-3`), and the
payer's phone shows it ("Nkem hasn't received the 22.20 yet"), so it must be a record.

### The record

`payment.notyet { paymentId }`, valid only from the claim's `to`, having seen the claim.
On a record it is stored and ignored: the payee wrote that the money arrived.

- It **moves nothing**. A claim in flight counts for nothing already; saying it has not
  arrived changes no balance and no status.
- The view gives each payment `notArrived`: in flight, and a valid not-yet stands.
  Confirmed or void, it reads false. "It's arrived now" is an ordinary confirm, so a
  not-yet and a concurrent confirm from the payee's other phone read as confirmed.
- The payer's answer is the retract as built ("Put it back"), immediate: it undoes
  something that moved nothing. Waiting longer writes nothing.
- History kind `not-yet`. The draft refuses a second one while the first stands
  (`answered`), and anything but an unheld claim in flight.

### What the settlement screens read: after, and late arrivals

The barrier says which expense versions are inside a payment. History also has to tell a
version written after seeing the payment settle from one written without seeing it (a
late arrival: assertion 18, DESIGN §10.18), so it can say why the latter is not inside.
`Replica.after(paymentId)` returns the versions whose causal past holds a settling
event: a valid confirm of a claim, or the record itself. Like the barrier it is read on
demand and is not part of the view. A version in neither is a late arrival; it lands
after the barrier all the same.

`Replica.remainder(paymentId)` says what a payment left between its two people as it
stood when it was made: each expense at its latest version inside the barrier, and the
payments in its causal past and itself, counted as they count now. Zero means it cleared
the balance between them, and only then does History call it settled (owner,
2026-12-08). Later expenses never change it.

### Alternatives that lost

- **Kept on the payee's phone only.** No record, but the payer could not see the answer
  the design shows them, and the payee's other phones would ask again. Lost.
- **A not-yet that voids the claim**, so the payer must claim again. Lost: the money may
  still arrive, and voiding moves the payment's fate to the payee alone, when it is the
  payer's claim to take back.
- **A not-yet that blocks a later confirm.** Lost: "It's arrived now" must work, and a
  confirm moves the balance against its author, which the reversal rule always allows.

## Amendment — 2026-12-10: phones in the barrier, and an order for lists

History places every entry against the settlement lines, including the line that says a
new phone joined (ADR-0007). A join drawn above every line read as if it came after a
settlement it preceded.

- `barrierOf` answers for whatever events it is asked about. `Replica.barrier(paymentId)`
  asks about expense versions and phone binds, so a join whose bind the payer had seen is
  inside, as an expense version would be. Nothing else changes: it is still read on demand
  and moves no number.
- The view gives each payment and each phone `added`, the lamport of its opening record
  (the claim or record) or its bind, as expenses already have. Lists order by it within a
  day and never show it (DESIGN §4). A payment's `added` does not move when it is
  confirmed, as an expense's does not move when it is edited.

Alternatives that lost:

- **A separate read for phones** (`Replica.phoneInside`). Two reads for one question,
  "had the payer seen this event", asked about two kinds of event. Lost.
- **Placing joins by wall clock.** Ordering by a clock is what the barrier exists to avoid
  (ADR-0002). Lost.
- **A payment ordered by its confirm**, so a long-unanswered claim rises in Recent when it
  is answered. Closer to "when it counted", but it would order payments by a different
  rule from expenses, whose `added` is their first version. Lost; revisit if Recent reads
  wrong.

## Amendment — 2026-12-10: taking a reopen request back

The pending request (`09-reopen-4-pending`) says "You can take the request back". A request
stands until answered, so taking it back needs a record.

- `reopen.withdraw { requestId }`, valid only from the request's author, having seen the
  request.
- An answer written having seen the withdraw counts for nothing.
- A withdraw written having seen the request accepted counts for nothing: the payment is
  void, and void is final.
- **A withdraw concurrent with an accept wins** (owner, 2026-12-10). The payment stays
  confirmed. It is the retract-and-confirm shape again: when two people act without seeing
  each other, the outcome that moves no money stands.
- The request reads `withdrawn`; history kind `reopen-withdrawn`. Either party may ask
  again, since only a pending request blocks a new one.
- The draft allows it only while the request is pending. The fold also accepts one after
  a decline, which stops a later change of answer from reopening the payment.

Alternatives that lost:

- **An accept concurrent with a withdraw wins.** The answerer agreed to what was asked, so
  it has a claim to stand. But it moves money on a request its author had already taken
  back, and the asker would see a reopened payment they had cancelled. Lost.
- **Withdraw as a decline by the asker** (`reopen.answer` from the author). One record
  type fewer, but an answer by the asker is exactly what the rules already forbid, and the
  history would read as a refusal. Lost.
