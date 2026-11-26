# 0021 — Invite links carry a hint; a joined device writes its bind and name once it holds its member

**Status:** Accepted, amended 2026-11-26
**Date:** 2026-11-26

## Context

ADR-0007 fixes what an invite is and ADR-0019 how it is redeemed. Building the product
flow on them leaves five questions open.

1. What the link holds, so the join screen can say who is arriving before first contact.
2. When the joining device writes its records. ADR-0019 had it write its `device.bind`
   straight after `joined`, into an empty set. ADR-0007 also has it write a
   `member.rename` to the joiner's own name. The fold counts a rename only from an author
   who had seen the member added (members fold), and an empty set has seen nothing. A
   rename written at once would be stored and ignored.
3. How every device learns that a new phone joined, and through whose invite. ADR-0007
   promises the claimed member and the group a line saying so. It is the only safeguard
   for a link that stays valid after it is used.
4. What happens when a device opens a link for a group it is already in. Until now
   `join` redeemed again and overwrote the stored identity.
5. Who may rename another member. DESIGN §10.6 gives the principle: anyone may name a
   member with no phone yet; once they have one, only they may.

## Options

**The link.**

- **A. `https://<app>/j#<payload>`: group id, token and a hint, base64url JSON in the
  fragment.** The fragment never reaches a server, so the token stays out of request
  logs. The hint is what the inviter's phone knew when it made the link: group name,
  inviter, the invitee's label, head count, expense count, up to four faces, and when the
  invite was made.
- **B. The hint in the `invite.create` record.** The joining device cannot read the
  ledger before it has joined, so the screen would still need the link to carry it.
- **C. A short link resolved by the server.** Needs the server before the screen can show
  anything, and the server may not have the invite yet (ADR-0007: wait, not fail).

**When the joining device writes.**

- **D. Its `device.bind` and rename together, as soon as it holds its member's
  `member.add`.** What it still has to write is kept in storage meta, so a reload before
  catch-up loses nothing. Both records then have the invite and the member in their
  causal past.
- **E. At once, as ADR-0019 did.** The rename is ignored by the fold, as above.
- **F. Rename by a later, separate call from the app.** Lost if the app closes before
  catch-up, and the name the person chose on the join screen is theirs to have kept.

**How the new phone is recognised.**

- **G. The joiner's `device.bind` carries `invite: tokenHash`.** The fold matches it to
  the `invite.create` for the same member, whose author is "Priya" in "joined from
  Priya's invite". The hash is already in the ledger, so nothing new is disclosed.
- **H. Infer the invite from the bind's `deps`.** Several invites may be in its past.

**A link for a group the device is already in.**

- **I. Open the group as it is; redeem nothing.** The person is already there.
- **J. Redeem again.** At best a no-op; at worst it replaces the identity with another
  member's.

**Renaming another member.**

- **K. The replica refuses, writing nothing; the fold stays last-writer.** The same kind
  of check as a payment draft's.
- **L. The fold ignores such a rename.** Needs a rule for a rename concurrent with the
  bind, for a matter of names, among friends (ADR-0007: acceptable as a limitation).

## Decision

**A, D, G, I and K.**

- The link is built and read by the app; the core only issues the token. The hint is
  display data and may be stale. The join screen says it as of the invite (DESIGN §10.15).
- `Replica.join(options, { group, token, name? })`. On `joined` it stores the identity and
  `joining:<group>` = `{ invite: tokenHash, name? }`, and writes nothing. Once its set
  holds the member (on open, or after any receive), it writes
  `device.bind { memberId, devicePublicKey, invite }`, then `member.rename` if `name`
  differs from the member's current name, and clears the meta. A failed write leaves the
  meta for the next receive.
- `device.bind` may carry `invite`, 64 hex digits. The server does not read binds
  (ADR-0018), so nothing changes there.
- The fold gains `View.people`, in member order: who added each member (author of the
  first `member.add`), their invites (author and event), and their phones. A phone is a
  valid bind whose author is its member, listed once per key at its first bind, with the
  invite it came through (same member, same hash) and `was`: the name it replaced when
  the joining phone's next record renamed its member. Records do not show batches, so
  "next" is the next seq.
- `join` for a group with a stored identity returns that replica without connecting.
- `Replica.renameMember(id, name)` refuses `has-phone` when the member is someone else
  and has a phone; the same name writes nothing.
- `Replica.written(event)` returns a held record's wall clock, for coarse ages such as
  "invited today" (DESIGN §10.29). Display only, like every wall (ADR-0002).
- A join that waits (`offline`, `not-known`) is kept by the app, with its link and the
  chosen name, and retried with the sync driver's backoff while the app is open, and on
  every start. When to say "ask for a new link" is in ADR-0007's 2026-11-26 amendment.

B loses because the screen needs the hint before the ledger. C loses on the server
before the first screen. E loses because the rename would be ignored. F loses the name
on a closed app. H is ambiguous. J can replace an identity. L puts a social rule into
the fold for no money.

## Consequences

- Every device, the member's own included, can show "a new phone joined as Theo", whose
  invite it came through and what Theo was called before.
- A joined device writes nothing until it has caught up, so its first records always
  build on the whole group.
- An invite link is long: around 400 characters. The share sheet sends it whole.
- The hint can say things that stopped being true. Screens present it as of the invite.
- A bind with an `invite` whose hash matches no invite for that member shows a phone with
  no inviter. It cannot happen through `join`.
- Any client can still rename anyone by writing past the replica. Among friends this is
  acceptable (ADR-0007 Consequences).

## Revisit if

- Links have to be short enough to read aloud or type. Then a server-side short link,
  with the waiting rules of ADR-0007.
- Groups stop being mutually trusting. Then renames by others move into the fold, along
  with member removal.

## Amendment, 2026-11-26 (later the same day)

Three changes, after the first use.

- **A shorter link.** The payload is bytes, not JSON: version, the group id and token as
  raw bytes, the invitee's colour and face count, head count, expense count, the minute
  the invite was made, up to four faces, then the group name, the inviter's first name and
  the invitee's label. A usual link is about 120 characters on a short origin. If a link
  would pass 150, the faces go first, then the group name shortens with an ellipsis.
  JSON lost on length (around 400 characters), which the owner wanted under 150.
- **Joining a group the device is already in redeems again.** A server can lose a
  binding (a local server with a throwaway store did, GOTCHAS 2026-11-26), and then
  refuses the phone with `unauthorized`, which is final. A fresh invite for the same
  member binds it again and what it held sends. An invite for another member is refused
  and the identity stays. The screens open the group directly for a phone the server has
  not refused, so decision I stands for everyone else.
- **`Replica.records()`**, every record held, for "Save a copy" (ADR-0014).
