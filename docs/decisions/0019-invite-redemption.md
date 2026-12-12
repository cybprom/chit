# 0019 — A signed `redeem` in place of `auth`; the server learns invites from records

**Status:** Accepted, amended 2026-11-26, 2026-12-12
**Date:** 2026-11-21

## Context

ADR-0007 fixes what an invite is: the inviter writes `invite.create { memberId,
tokenHash }` offline; the server learns the hash when that record syncs; a joining
device presents the token and its public key, signed; the server binds the device to
the invite's member. Tokens expire by the server's clock, counted from when it first
learns of the invite. An unknown token means wait, not fail. ADR-0018 left the relay's
`bind` with one caller, trust on first use, and said redemption would be the second.

It leaves open: which frame carries the token, what is signed, how the joining device
learns which member it is now, how long a token lives, and where the server keeps what
it learned while the object hibernates.

## Options

**Which frame carries the token.**

- **A. A `redeem` frame answering the challenge, in place of `auth`.** One handshake,
  one place where a socket stops being pending. A redeemed socket is then exactly an
  authenticated one.
- **B. A `redeem` frame after a successful `auth`.** The device is not bound yet, so
  its `auth` cannot succeed. B would need a third state, "verified but unbound".
- **C. An HTTP endpoint on the Worker.** A second auth surface beside the socket, with
  its own replay story, for a call made once per device.

**What the joining device learns.**

- **D. `joined { member }`, then the session continues with `ready`.** The link need
  not carry the member id, and the server, which bound it, is the one that says.
- **E. The member id in the link.** The device could claim it in a plain `auth`. Two
  sources for one fact, and a link that disagrees with its record has to be handled.

**How long a token lives.**

- **F. 7 days from when the server first learns it.** Long enough for a link sent to a
  group chat on a Friday to be opened after the weekend.
- **G. 24 hours.** A shorter bearer window (ADR-0007: whoever opens the link becomes
  that person), at the cost of more re-sent links.

**Where the server keeps learned invites.**

- **H. An `invites(hash, member, since)` table, written in the same transaction as the
  record.** One row per invite, and `since` survives hibernation and restarts.
- **I. Derive invites from `records` on each wake.** No extra row, but no first-learned
  time either: the record's `wall` is the inviter's clock, which ADR-0007 forbids.

## Decision

**A, D, F and H.**

- After `challenge { nonce }` the client sends either `auth` (ADR-0018) or
  `redeem { publicKey, token, signature }`. `token` is 16 random bytes in base64url.
  `signature` is ECDSA P-256 with SHA-256 over the ASCII bytes
  `chit-redeem-1\n<nonce>\n<token>`, in P1363 form. The prefix keeps a redeem
  signature from ever verifying as an auth one, and the reverse.
- `tokenHash` is the SHA-256 of the token's ASCII bytes, as 64 hex digits, computed by
  the core for both sides, like `deviceIdOf`.
- On storing a record whose body is `invite.create` with a printable-ASCII `memberId`
  and a well-formed `tokenHash`, the server inserts `(hash, member, now)` unless the
  hash is already there. A malformed `invite.create` is stored and not learned (I11).
  The server does not check that the member exists; that is the fold's to say.
- The server verifies the signature (else `unauthorized`), looks up the hash (else
  closes with `not-known`), and refuses with `expired` once 7 days have passed since
  `since`. A device already bound to another member is refused with `unauthorized`;
  one bound to the invite's member is admitted again. Otherwise the device is bound.
  The server then sends `joined { member }` and the session starts with `ready`, as
  after `auth`.
- `not-known` and `expired` are close reasons of the redeem only. The client's
  `Replica.join` turns them into results; the sync driver never redeems.
- `bind` is private to the relay. Its callers are trust on first use and redemption.
- `Replica.createInvite(memberId)` writes the record and returns the token.
  `Replica.join(options, { group, token })` redeems over one socket. On `joined` it
  stores the member as its identity, writes its own `device.bind`, and returns the
  Replica. Otherwise it returns one of two kinds of result:

  | What the socket did | Result |
  |---|---|
  | Closed with `not-known` | `waiting`, reason `not-known` |
  | No answer within 15 seconds, or a close the sync driver would retry (`stalled`, `declined`, a dropped connection) | `waiting`, reason `offline` |
  | Closed with `expired` | `refused`, reason `expired` |
  | Closed with `unauthorized` | `refused`, reason `unauthorized` |
  | Closed with `malformed`, or any other close the driver treats as final, or sent a frame other than `challenge` then `joined` | `refused`, reason `malformed` |

  `waiting` means try again later, and is the only such result. It carries `since`:
  when this device first tried the token, by its own clock, kept in storage meta. That
  is display data for the limit ADR-0007 states ("still unknown long after the date in
  its hint"); when to say "ask for a new link" is the UI's call, and the core sets no
  deadline. `refused` is final. Both close lists are one definition shared with the
  driver.

B loses on a state with no other use. C loses on a second surface. E loses on two
sources for one fact. G is a product call the join screen's wording (screen 20) has not
made; 7 days is the smaller surprise until it does. I loses because it would read the
inviter's clock.

## Consequences

- A second device binds only through a record a bound device wrote and the server
  stored, so I12 and I13 still rest on the `devices` table alone.
- The server reads one body type. `device.bind` is still not read (ADR-0018).
- A redeemed token keeps working until it expires: double redemption binds a second
  device to the same member, as ADR-0007 intends. Its product flow is not built here.
- An invite for a member id no `member.add` names binds a device to that id. Its
  records are accepted (I13 holds) and the fold decides what they mean.
- Each `invite.create` costs one extra row written.

## Revisit if

- The join screen settles on a different expiry, or links start leaking. Then the TTL
  changes, and nothing else does.

## Amendment, 2026-11-26

On `joined`, `Replica.join` no longer writes the device's `device.bind` at once. It stores
the identity and what it still has to write, and writes the bind (now naming the invite)
and the joiner's rename once its set holds the member. A group the device is already in
opens without redeeming. Both are ADR-0021.

## Amendment, 2026-12-12: one move link for every group

On iPhone a Home Screen app shares no storage with the browser (GOTCHAS, owner's test on
iOS 18.4), so installing Tally there means moving to another phone. Asking for one link
per group from each group's person sheet makes a move of nine groups nine round trips.

**Options.**

- **A. A bundle of ordinary invites in one link, `/m#<payload>`.** Your own phone creates
  an `invite.create` for your own member in every group it holds, exactly as "Invite
  another phone" does for one, and packs the group ids and tokens into one fragment. The
  new phone redeems each with the redeem above. Nothing changes on the server or in the
  core.
- **B. A device-level link: one token that binds a phone to the same person everywhere.**
  Needs a person across groups, which v1 does not have (ADR-0007: a member exists only
  inside one group), and a server that can see across groups.
- **C. A short link the server resolves to the bundle.** Needs the server before the
  screen can show anything, and the server may not know the invites yet (ADR-0007: wait,
  not fail).

**Decision: A.**

- The payload is bytes, base64url, in the fragment so the tokens stay out of request logs:
  version, your person colour, the minute the link was made, the group count, then per
  group its id and token (16 bytes each) and one flag byte (bit 0: the group was settled
  when the link was made), then your name and the group names, each ending in NUL, so a
  link cut short anywhere reads as nothing rather than as fewer groups or a shorter name.
  It is a hint per group, display data like ADR-0021's.
- A move link is not held to ADR-0021's 150 characters: it is copied or shared to your own
  phone, never typed or read aloud. Nine groups come to about 550 characters.
- Pasting it shows every group and redeems each in turn with the existing redemption,
  as your own member and without writing your name (it is already that member's name).
  Each group is its own join: one that joins opens; one the server does not know yet, or
  that has no signal, is kept and retried like any waiting join (ADR-0021). One refused
  group does not stop the others.
- Each tap of "Move to another phone" writes fresh invites in every group. Each is a
  7-day bearer token for your member, cancellable one group at a time (ADR-0022).

B loses on a person-level identity v1 does not have. C loses on the server before the
first screen.

**Consequences.**

- Whoever opens a move link joins every group in it as you. The sheet says it is only for
  your own phones, and offers Copy and the share sheet, never an app's share button.
- Each move writes one `invite.create` per group, and one server row each.
- The new phone joins as a new device of the same member in each group; every phone in
  each group sees "a new phone joined as Ade" (ADR-0021).
