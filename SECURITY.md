# Security

What the Chit app's sync server and `chit`, its core, defend against, what they do not, and the test that
proves each claim. The model is in [ADR-0007](docs/decisions/0007-auth-model.md); the wire
details are in ADRs [0018](docs/decisions/0018-auth-handshake.md),
[0019](docs/decisions/0019-invite-redemption.md) and
[0022](docs/decisions/0022-removing-a-phone-and-revoking-an-invite.md).

## The model in brief

A phone holds a P-256 key that cannot be exported. A group's members are records in its
ledger; a phone is a key bound to one member. The server is the only enforcement. It binds
a key in two ways only: the group's creator, whose key the group id commits to, and anyone
who redeems an invite that a bound phone wrote into the ledger. Every socket proves its key
by signing a fresh nonce before it hears anything. Recovery is social: anyone in the group
can invite another phone for a person, and the new phone becomes that same person.

The groups this is built for are friends who trust each other with a shared list of
expenses. The limits below follow from that.

## What is defended

Server rows are tests in `apps/server/src/relay.test.ts`, under "the auth boundary". The
"real Worker" column is `apps/server/test/wrangler-dev.ts`, run against `wrangler dev` in CI.

### I12: records go only to a phone bound to a member of the group

| Claim | Test | Real Worker |
|---|---|---|
| Before it answers the challenge, a socket hears the challenge and nothing else, while others write and across a sleep. | an unauthenticated socket receives nothing | yes |
| A socket that never answers is closed after 10 seconds, across a sleep. | is closed with stalled …; times out across a sleep | yes |
| Any other first frame, a binary frame, or a second answer while the first is checked closes the socket. | is closed with malformed … | — |
| A signature over another nonce, another member or by another key is refused. A redeem signature is never accepted as an auth one, nor the reverse. | is refused with …; refuses a redeem signature presented as an auth; refuses a signature … made for auth | — |
| A replayed answer is refused: an auth or redeem that worked once fails on any other socket, after a sleep, after a restart. Each socket gets its own random 16-byte nonce. | a replayed answer is refused (I12) | — |
| An unbound key is refused, and a bound key claiming another member. | refuses a bound device claiming another member | yes |
| Only the creator's key registers an empty group. Anyone else holding the group id and its salt is refused, as is the creator with no salt or the wrong one. | trust on first use, by genesis | yes |
| A phone of one group is refused by another; a key bound in two groups is held to the member each bound it to. | groups are separate | yes |
| An invite is redeemable only once the server has stored the record that made it, for 7 days by the server's clock from when it first learned it. An expired link binds nobody, not even another phone of the same member; a phone that redeemed in time keeps working. | invite redemption: not-known …, refuses with expired …, counts from when it learned …, keeps admitting a device that redeemed in time …, expires by its own clock across a sleep | yes (not-known) |
| A cancelled link is refused, whichever reached the server first, and even once expired. A link someone already joined through can be cancelled too; the phone that joined keeps working. | answers cancelled for a link anyone revoked …; answers cancelled for a link a phone already joined through …; e2e `recovery.spec.ts` | — |
| A removed phone is closed at once and refused for good: auth, a fresh invite, and after a restart. | removing a phone and revoking an invite | — |
| Presence reaches only authenticated sessions. | closes an unauthenticated socket that says it is adding … | — |

### I13: a record is accepted only from its own member's phones, under that member's name

| Claim | Test | Real Worker |
|---|---|---|
| A record from the socket's own replica, authored by its member, is accepted; so is one from another phone of the same member. | accepts a record from its own replica …; accepts a record of another device bound to the same member | yes |
| A record authored as another member, from another member's phone, or from a key nobody bound is refused, the socket closed, and nothing of its chunk stored or relayed. | refuses a record from … (four cases); refuses a forged record from a live client … | yes |
| The check survives a sleep. A record already held is skipped, not checked. | still checks authorship after the object sleeps; skips, rather than refuses … | — |
| A removed phone's unsynced records are refused even when another phone of the same member carries them. | refuses the removed key for good … | — |
| Only a phone's own member can remove it. A removal by anyone else is stored and has no effect. | stores a removal by another member … | — |

### Recovery and replica ids

| Claim | Test |
|---|---|
| A wiped phone rejoins as the same member through a fresh invite from someone else: every record that had synced arrives, balances are as they were, no second member appears, and what it writes is that member's. | `apps/web/e2e/recovery.spec.ts`; relay: recovers a member whose only phone is gone … |
| Two devices that share a replica id and wrote different records are caught: the second to connect is stopped with `mismatch` before the server sends or stores anything. | relay: closes with mismatch at hello …; `packages/chit/src/sync.test.ts`, "the digest in hello"; real Worker: refuses a hello whose digest disagrees |
| Two tabs or windows of one browser profile never write at once, so they cannot make that clash: only the holder of the writer lock opens storage, a holder hands over only after a write in flight completes, and a tab whose lock was taken writes nothing more (ADR-0023). Browsers without Web Locks fall back to the check above. | `apps/web/e2e/one-tab.spec.ts` |
| A held dot offered with different content is refused and never stored. | relay: closes with mismatch on a held dot …; real Worker |

## What is not defended

These are accepted limits, not bugs. Each follows from a decision named beside it.

- **The server reads everything.** Records are not end-to-end encrypted (ADR-0007).
- **The server is trusted with authorship.** Records are not signed one by one, so a
  compromised server could forge records, drop them, or show different phones different
  histories (ADR-0007, ARCHITECTURE §12).
- **Any member can become any other member.** Anyone in a group can invite a phone for
  someone else and open the link themselves. Every phone sees "a new phone joined as Theo".
  The real Theo can remove that phone. The intruder can also remove Theo's phone first, and
  the server keeps whichever removal it stores first (ADR-0007, ADR-0022).
- **An invite link is a bearer credential for 7 days.** Whoever opens it becomes that
  person, and redeeming a link does not use it up (ADR-0019). Anyone in the group can
  cancel it, used or not, from the person's sheet; for a used link the sheet offers this
  for 7 days from the day the link was made (ADR-0022, amendment 2026-12-13). Until a
  cancel reaches the server, the link works.
- **The preview in a link is not authenticated.** The group name, inviter and amounts
  shown before joining come from the link itself. A crafted link can show anything; the
  phone joins whatever group the token belongs to (ADR-0007, ADR-0021).
- **Anyone in a group can cancel any link**, including a recovery link (ADR-0022).
- **Recovery needs someone left.** If no phone in a group is still bound, for example a
  group of one whose only phone was wiped, nobody can invite, and the group cannot be
  reached again. A creator whose storage is lost before the group's first sync loses the
  group (ADR-0018). The defence today is a second phone of your own, added with the move
  link ("Move to another phone", ADR-0019 amendment 2026-12-12) before the first is lost.
  An identity recovered with the platform's passkey is planned after v1; it needs a person
  that exists across groups, which v1 does not have.
- **What never synced is lost with the phone.** A wiped phone's unsynced records are gone;
  a removed phone keeps its own and cannot send them (ADR-0007, ADR-0022). Save a copy is
  the only backup (ADR-0014).
- **Script in the app's origin can use the key.** The key cannot be exported, but any
  script running on the app's page can sign with it. A Content Security Policy limits what
  can run: only the app's own script and style files, no inline script or style, no eval,
  connections only to the app and the sync server (which also serves rates), no framing.
  Every built page carries it as a meta tag; the deployed app and preview also send it as a
  header with `frame-ancestors 'none'`, checked after each deploy by `scripts/check-csp.ts`.
  The e2e suite fails any test that triggers a violation (`e2e/fixtures.ts`, `csp.spec.ts`).
  It does not defend against a compromised build or dependency: those are the app's own
  files. The dev server runs without it.
- **No rate limits.** Anyone can open sockets that stay open, unauthenticated, for 10
  seconds each. A bound member can write without limit, and can ask the server to hash
  whatever part of the group a hello names. Cloudflare's platform limits are the only bound
  for now; Cloudflare rate-limiting rules are planned before launch.
- **Members cannot be removed**, only phones. Removing a phone does not recall what it
  already received (ADR-0007, ARCHITECTURE §12).
- **Replica-id checks cover a device's own records.** A difference in another device's
  records is not compared at hello. Only a server or storage fault could cause one
  (ADR-0009, fourth amendment). A client on protocol 1 or 2 is not checked at all.
- **The transport is trusted to be TLS.** A redeem frame carries the token in the clear
  inside the socket. There are no cookies or other ambient credentials, so another site
  that opens a socket to the server gains nothing without a key.
- **Exchange rates come from third parties.** A rate source that lies changes the
  suggested conversion, which is shown as approximate and frozen into the expense only
  when someone saves it (ADR-0006).

## Reporting a vulnerability

Please report privately through GitHub's private vulnerability reporting: the repository's
Security tab, "Report a vulnerability". It is enabled when the repository becomes public.
Please do not open a public issue for a vulnerability.
