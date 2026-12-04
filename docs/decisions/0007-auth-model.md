# 0007 — Device keys, members separate from devices, invites in the ledger

**Status:** Accepted, amended 2026-11-21, 2026-11-26 and 2026-12-04
**Date:** 2026-11-14

## Context

A login screen on a cold start with no signal ends the product's thesis at the front
door. So authentication cannot be a gate in front of the app. But the server must still
enforce who may read and write each group; a client filtering its own view is not
enforcement.

The design adds constraints: one first-run question (a name); groups and their people
can be created fully offline, with people existing as names before any phone is attached
(screen 19); joining needs signal exactly once (assertion 19); joining twice from one
link attaches to the same person (screen 20).

## Options

**A. Accounts (email and password or magic link).** Familiar, gives recovery. Requires
signal to start. Rejected by the thesis.

**B. Device is the identity.** A key pair per device; the device *is* the member. Simple.
Lose the phone, lose the person: balances are orphaned and a rejoin creates a duplicate.

**C. Device keys, with members as separate ledger entities.** A member is a record. A
device is a key bound to a member. Several devices may bind to one member.

## Decision

**C.**

**Identity.** On first run the app generates a P-256 key pair through the `Signer`
interface. On the web the private key is a non-extractable `CryptoKey` in IndexedDB.
`deviceId` is a truncated SHA-256 of the public key.

**Creating a group** needs no server. The creator writes `group.meta`, `member.add` for
each person, and `device.bind` for themself. On first contact the server sees an empty
group and accepts the creator's binding (trust on first use). Group ids are 128 random
bits, so they cannot be guessed or squatted in practice.

**An invite is for one named person.** The inviter taps a member row that has no phone
yet (`Nkem A. · NOT INVITED YET`). The link made there is tied to that member id. That
is how the join screen knows who is arriving: the link says so. Nine people means nine
links, one sent to each.

**Inviting** needs no server either. The inviter generates a random token, writes
`invite.create { memberId, tokenHash, hint }` to the ledger, and shares a link carrying
the group id, the token and the hint in the URL fragment. The server learns valid token
hashes when that record syncs. The hint (group name, inviter, head count, the invitee's
name and balance at invite time) is what lets screen 20 show anything before first
contact. It may be stale and must be presented as such.

**Joining** needs signal, once. The device presents the token and its public key, signed.
The server binds the device to the invite's member. The device then writes its own
`device.bind`. A second redemption of the same link binds another device to the same
member. Tokens expire by the server's clock, counted from when the server first learns
of the invite, never from the inviter's clock.

**The name need not match.** The inviter typed a label ("Nkem"). The joiner told their
own phone what to be called at first run ("Nkem A."). On joining, the device writes a
`member.rename` to the joiner's own name, because what people call you is yours to say.
The join screen shows that name and offers `USE A DIFFERENT NAME →` to change it for
this group. If the link is opened on a fresh install, the first-run question is
pre-filled with the inviter's label.

**An unknown token means wait, not fail.** An invite made offline may be redeemed before
the inviter's phone has synced, so the server may not know the token or even the group
yet. The server answers "not known"; the joining device keeps waiting quietly, exactly
as it does with no signal. Only "expired" is a failure. A link that is still unknown
long after the date in its hint gets one sentence: ask for a new one.

**Every connection** is authenticated in-band: the server sends a nonce, the device signs
it, the server verifies against the bound key. Browsers cannot set headers on a
WebSocket, which rules out a bearer header. Until it authenticates, a socket receives
nothing.

**Every record** is accepted only if its replica belongs to the same member as the
authenticated device and its `author` is that member (ARCHITECTURE I13).

**Recovery** is social: any member can issue a fresh invite for an existing member. The
new device binds to that member and receives everything that had synced.

A loses to the thesis. B loses because people replace phones, and because iOS can evict
the storage that holds the key.

## Consequences

- No login screen, no email, no password, no server contact before first use.
- A lost device costs only what had not synced.
- Not end-to-end encrypted: the server reads the ledger.
- Records are not individually signed. Authorship integrity rests on the server's ingest
  check. The reversal rule (ADR-0004) therefore trusts the server.
- Any member can re-invite any member, so any member can attach a device to another
  member's identity. Acceptable among friends; stated as a limitation.
- The private key cannot be exported, so "backup" means exporting records, not identity.
- Removing a member is out of scope for v1.
- An invite link is a bearer credential until it expires. Whoever opens it becomes that
  person, so a link sent to the wrong chat attaches the wrong phone. The claimed member
  and the group see a line saying a new phone joined as them.
- Sending nine separate links is more work than pasting one into a group chat. A single
  group link with "which of these is you?" was considered and lost: it lets anyone claim
  anyone, and the design ties a link to a person (screen 20). Revisit if inviting proves
  tedious in real use.

## Revisit if

- Groups stop being mutually trusting (shared with strangers, larger sums). Then:
  per-record signatures, invite approval by the claimed member, member removal.
- A second topology appears (device to device). Per-record signatures become necessary
  because the server's ingest check is no longer on the path.

## Amendment, 2026-11-21

A group id is no longer 128 random bits. It is a hash of the creator's public key and a
random salt, so trust on first use binds only the creator's key, even if an invite made
offline reaches the server first. The wire details are in ADR-0018.

## Amendment, 2026-11-26

"A link that is still unknown long after the date in its hint gets one sentence" is made
concrete (owner). An unknown link keeps waiting quietly, retried by itself. Counted from
when the invite was made, as its hint says:

- from 1 day, the waiting screen adds "This link starts working once Priya's phone has had
  signal. Ask Priya to open Tally.";
- from 7 days, it also adds "or ask Priya for a new link".

"Priya" is the inviter's name from the hint. The inviter's clock sets the date, which is
display only (ADR-0002): it decides which sentence shows, never whether the join is tried.
Only `expired`, from the server's clock, ends the wait. The link format, and what the
joining device writes and when, are in ADR-0021.

## Amendment, 2026-12-04

A member may now remove their own phones, and anyone may revoke an invite link (ADR-0022).
"Removing a member is out of scope for v1" still stands.
"An invite link is a bearer credential until it expires" now reads: until it expires, is
revoked, or the phone it attached is removed, which also revokes the link.
Recovery by a fresh invite for a member who already has a phone now has a screen.
