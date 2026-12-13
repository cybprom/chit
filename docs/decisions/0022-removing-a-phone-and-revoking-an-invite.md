# 0022 — A member removes their own phones; anyone revokes an invite; the server reads both

**Status:** Accepted, amended 2026-12-05 and 2026-12-13
**Date:** 2026-12-04

## Context

ADR-0007 makes an invite link a bearer credential: whoever opens it becomes the member it
names, and the only safeguard is a line saying that a new phone joined as them (ADR-0021).
A link sent to the wrong chat attaches a stranger's phone to Theo, and a lost phone stays
bound to Theo for ever. Nothing can undo either. ADR-0007 left removal out of v1 and named
it under "Revisit if". This ADR adds the two smallest undo operations, extending ADR-0007
and ADR-0018:

1. a member removes one of their own phones;
2. anyone in the group revokes an invite link that has not done harm yet.

Removing a person is a different question, about money, and stays out (ADR-0007).

Constraints:

- The server is the only enforcement (I12, I13). A removed phone that the server still
  admits has not been removed.
- Records are never deleted or mutated. A removal is a new record.
- The fold must say the same thing on every device, whatever order records arrive in.
- A removed phone still holds what it wrote and never synced. That loss has to be
  stated on that phone, not hidden.

## Options

**Where a removal lives.**

- **A. Records the server also reads: `device.revoke { deviceId }` and
  `invite.revoke { tokenHash }`.** Written offline like every other record. Every device
  sees who removed what. The server learns of them at ingest, as it learns invites
  (ADR-0019).
- **B. A server call with no record.** The other devices would not know, and the person
  sheet could not list what was removed. It would be a second auth surface (ADR-0019, C).
- **C. Records the fold reads and the server ignores.** The removed phone keeps syncing.
  Its later records would be stored and shown to everyone, and only the screens would
  pretend otherwise.

**Who may remove a phone.**

- **D. Only a device bound to the same member.** Theo's phones are Theo's to remove. A
  stranger who joined as Theo is also bound to Theo, so either phone can remove the
  other. The first removal the server stores wins, because the loser's sockets close and
  its later records are refused.
- **E. Any member.** It would let anyone cut anyone off, which "Removing a person" in
  LATER treats as a separate decision with its own reasons.

**What a revoked key can do afterwards.**

- **F. Nothing, ever. The server keeps the id in a `revoked_devices` table, and refuses
  the key's auth, redeem and records with a new close reason, `revoked`.** The phone
  has to clear its data, making a new key, to join again with a fresh link. What it held
  when it was removed is never sent.
- **G. It may redeem a fresh invite and bind again.** It would then upload what it held,
  including records written after it was removed, which is exactly what removal stops.

**What an invite revoke does.**

- **H. The server keeps the hash in `revoked_invites`. A redeem of it gets `not-known`,
  as for a link the server never learned.** The joining screen already waits on
  `not-known` and, after a day, tells the person to ask (ADR-0007, 2026-11-26).
- **I. A new `revoked` redeem refusal.** It would say more to whoever holds the link,
  and the holder of a revoked link is the person removal is aimed at.

**The fold.**

- **J. Display only, and permanent.** A phone is removed once any valid
  `device.revoke` for its key exists, from its own member. An invite is revoked once any
  `invite.revoke` for its hash exists. Order does not matter, and neither does a later
  bind. Nothing that moves money changes: records a removed phone synced before it was
  removed count, as they did.
- **K. Removal also discounts the removed phone's records.** The records already
  reached everyone and may have been built on. Discounting them is "Removing a person"
  in miniature, and the same decision.

## Decision

**A, D, F, H and J.**

**Records.**

- `device.revoke { deviceId }`. `deviceId` is 32 hex digits (ADR-0018). The fold counts
  it only if its author is the member the key is bound to by a valid `device.bind`.
- `invite.revoke { tokenHash }`. `tokenHash` is 64 hex digits. The fold counts it from
  any author.

**Server.**

- Two tables: `revoked_devices(id)` and `revoked_invites(hash)`.
- When the server stores a `device.revoke` whose target is bound to the record's author,
  in the same transaction it adds the id to `revoked_devices` and deletes the device from
  `devices`. Afterwards it closes the target's open sockets with `revoked`, before any
  socket is told the set grew.
- A `device.revoke` naming a device the server does not know, or one bound to someone
  else, is stored and not acted on (I11).
- Storing an `invite.revoke` adds its hash to `revoked_invites`, whether or not the
  server has seen the invite. The fold also counts a revoke regardless of order, so the
  two agree.
- On auth or redeem, a revoked key is closed with `revoked`. A redeem of a revoked hash
  is closed with `not-known`.
- A revoked device is not in `devices`, so any record of its replica that the server
  does not already hold fails I13. Records it synced before removal stay.
- When the object wakes, a socket whose attachment names a revoked device is closed.
- `revoked` joins `FINAL`, the driver's list of reasons that stop syncing: retrying with
  the same key cannot work.

**Replica.**

- `removePhone(device)` takes the key as `PhoneView.device` gives it. It writes
  `device.revoke`, plus `invite.revoke` for the invite the phone joined through if that
  invite is still live, so the same link cannot attach another phone.
  - Refused with `not-yours` for a phone of another member, and with `this-phone` for
    the calling device.
  - Writes nothing for a phone that is already removed.
- `revokeInvites(member)` revokes every live invite of that member that no phone has
  joined through. It writes nothing if there are none.
- `Replica.join` turns a `revoked` close into `refused`, reason `revoked`.
- `renameMember`'s `has-phone` test counts only phones not removed.

**View.**

- `PhoneView.removed`: the event of the first revoke, or null.
- `InviteView.revoked`: the event and author of the first revoke, or null.
- `InviteView.hash`: the token hash. It is already in the ledger.

**Screens.** These are DESIGN §3, state 07, and §10.

- A removed phone shows state 07 with its own copy, and offers only Save a copy.
- Removing a phone and cancelling a link use the short undo (§10.36).
- Any member can invite another phone for someone who has already joined. This is the
  social recovery of ADR-0007, which had no screen.

B loses because the other devices would not see removals. C loses because a phone that
still syncs has not been removed. E is the separate question of removing a person. G
undoes the removal. I tells the wrong holder more. K changes money for a matter of
access.

## Consequences

- A stranger who joined as Theo can remove Theo's real phone before Theo removes theirs.
  The server keeps whichever removal it stores first, and the "new phone joined" line
  tells everyone else that something happened. Among friends this is acceptable; per
  device approval is the stronger fix (ADR-0007, "Revisit if").
- What a removed phone wrote and never synced is lost to the group. That phone says so
  and offers Save a copy.
- A phone removed by mistake comes back only by clearing its data and joining with a
  fresh link. The short undo is the guard against a mis-tap.
- The server reads three body types now: `invite.create`, `invite.revoke` and
  `device.revoke`.
- Each revoke costs one extra row written.
- A revoked link looks to its holder exactly like a link that never reached the server.

## Revisit if

- Groups stop being mutually trusting. Then removing a phone may need the other members'
  agreement, and removing a person arrives with its money rules.
- A removed phone needs a way back with its unsynced records, for example a reviewed
  import from Save a copy.

## Amendment, 2026-12-05

A revoked link is said plainly (owner). Decision H, "a redeem of a revoked hash gets
`not-known`", is reversed: it gets a new redeem refusal, `cancelled`, and `Replica.join`
returns `refused`, reason `cancelled`. The joining screen says "This invite was
cancelled", "This link was cancelled. Ask Priya for a new one; …", with the same
"Ask Priya for a new link" as an expired link.

I lost because it misled the people a cancel is mostly for: the real invitee holding an
old link waited, and after a day was told to ask the inviter to open Tally, which cannot
help. Telling a stranger that a link is dead gives away nothing worth keeping. The sentence
names no one as having cancelled it, because whoever cancelled may not be the inviter.

A cancel written offline still takes effect only once it reaches the server; until then
the link works.

## Amendment, 2026-12-13: a used link can be cancelled

`revokeInvites(member)` revoked only links "that no phone has joined through". But a used
link keeps working until it expires (ADR-0019: redeeming does not use a link up), so a
recovery link that leaked could attach another phone as that person for the rest of its 7
days, and nothing short of removing the phone that used it could stop it (owner).

**Options.**

- **A. Cancel reaches used links too.** `revokeInvites` writes `invite.revoke` for every
  link of the member not yet revoked. The server already stores a revoke for any hash, so
  nothing changes there: a later redeem is refused with `cancelled`, as for an unused link
  (amendment 2026-12-05). Phones that already joined are untouched; removing one stays a
  separate action.
- **B. A link stops working once one phone has joined through it.** Shuts the gap with no
  tap, but breaks "a second redemption of the same link binds another device to the same
  member" (ADR-0007), which the invite flow and the tests rely on.
- **C. Cancelling a used link also removes the phone that used it.** Joins two actions with
  different costs: removal loses that phone's unsynced records.

**Decision: A.**

- The person sheet offers "Cancel this link" while any link of that person is not revoked
  and either no phone has joined through it, as before, or it was made within the last 7
  days. That is when a used link can still bind someone. The date is the inviter's clock,
  display data only (ADR-0002); it decides whether the row shows, never whether a revoke
  is written.
- A cancel writes a revoke for every such link of the person, used or not, older or not.

B loses because a second phone joining by the same link is intended. C loses because
cancelling a link must never cost anyone their records.

**Consequences.**

- After a recovery, the person sheet of the recovered member offers "Cancel this link" for
  up to a week. Tapping it changes nothing for the phone that joined.
- A revoked link answers `cancelled` whether or not anyone used it.
