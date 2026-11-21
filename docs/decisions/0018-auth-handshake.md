# 0018 — A signed nonce before `ready`; the first device binds an empty group

**Status:** Proposed
**Date:** 2026-11-21

## Context

ADR-0007 fixes the model: device keys, members separate from devices, in-band
challenge-response, trust on first use for a new group, and an ingest check that a
record's replica and author belong to the connection's member (I12, I13). It leaves the
wire details open: what is signed, how the server learns the first binding, how a
`deviceId` is computed, and where the result lives while the object hibernates.

Constraints. The server is a Durable Object whose sockets outlive it (ADR-0017), so
anything a socket has proven must fit in its attachment. The core runs under Hermes,
which has no `crypto.subtle`. WebCrypto signs ECDSA as IEEE P1363 (`r ‖ s`); Android
Keystore and iOS give DER.

## Options

**Where the first binding comes from.**

- **A. The auth frame.** The client sends its public key and the member it claims. If
  the group has no devices and no records, the server binds the key to that member.
- **B. The creator's `device.bind` record.** The server lets an unbound socket into the
  session on an empty group and binds when the record arrives. The socket would receive
  `ready` before anyone knew whose it was, and I12 would then rest on ingest order.

**What the client proves.**

- **C. `auth { deviceId, signature }`**, as ARCHITECTURE §6 drew it. The server needs the
  key to verify, so it must already hold it, which an empty group does not.
- **D. `auth { publicKey, member, signature }`.** The server derives the `deviceId` from
  the key it verified against, so there is no claimed id to cross-check.

**Who computes `deviceId`.**

- **E. Each side with its platform's SHA-256.** Two or three definitions of the id that
  replica ids, the `devices` table and the I13 check all depend on. Hermes has none.
- **F. A pure SHA-256 in the core.** About fifty lines, no dependency, one definition, as
  `isRecord` is one definition of the envelope (I11).

**How a socket that never authenticates is closed.**

- **G. A Durable Object alarm.** Survives eviction. Costs a storage write per connection,
  and rows written are the scarcest free-plan resource (ADR-0008 amendment).
- **H. A timer in the object, and a sweep on every event.** The timer keeps the object
  awake for the timeout; if it is evicted anyway, the socket stays open and still
  receives nothing.

## Decision

**A, D, F and H.**

- On accept the server sends `challenge { nonce }`, 16 random bytes in base64url, and
  saves `{ nonce, since }` in the socket's attachment. Nothing else is sent until auth.
- The client answers `auth { publicKey, member, signature }`. `publicKey` is the 65-byte
  uncompressed P-256 point, base64url. `signature` is ECDSA P-256 with SHA-256 over the
  ASCII bytes `chit-auth-1\n<nonce>\n<member>`, in P1363 form. A native `Signer` converts
  from DER. Signing the member stops an observer reusing a signature to claim someone
  else; the nonce is fresh per socket, so a signature is never valid twice.
- `deviceId` is the first 16 bytes of SHA-256 of the raw key, as hex. A replica id is a
  device id (ARCHITECTURE §5), so a device's records carry it in every dot.
- The server verifies, then looks up `devices(id, member, key)`. A bound device must
  claim its bound member. An unbound device is bound only if the group has neither
  devices nor records; otherwise the socket closes with `unauthorized`. The table is the
  authority. `device.bind` records are ledger history for other devices and are not
  read by the server.
- After auth the attachment holds `{ device, member }`, which never changes, and the
  session starts with `ready` as before. The record vector shares the 8 KiB left over.
- Ingest checks I13 on every record of a chunk that the set does not already hold: its
  replica must be a device bound to the connection's member, and its author must be
  that member. A record already held is skipped, not accepted, so it is not checked.
  One failing record closes the socket with `unauthorized` and nothing in the chunk is
  stored.
- `unauthorized` is final for the client's driver, like `protocol` and `mismatch`:
  retrying with the same key cannot succeed until something binds it.
- A frame before auth that is not a valid `auth` closes with `malformed`. A socket still
  unauthenticated after 10 seconds closes with `stalled`, which the client retries.
- The relay's `bind(device, key, member)` is internal: the first device reaches it
  through trust on first use, and invite redemption will be its second caller.

A loses nothing to B except a sentence in ADR-0007 ("accepts the creator's binding"),
which A satisfies by a different path. B loses because it lets an unknown socket in. C
cannot register a new group. E would let the server and a client disagree about an id
that every dot carries. G loses on rows written; H's gap is a socket that is open but
silent, which I12 allows.

## Consequences

- No socket receives `ready` or a record before its device's signature is verified (I12).
- Anyone who learns a group id before its creator first connects can claim it. Group
  ids are 128 random bits and travel only in invite links, which are sent after the
  creator has synced. Stated, not mitigated.
- A device whose replica id is not its key's `deviceId` cannot upload; the driver checks
  this before answering a challenge and stops with `unauthorized`.
- A member's device may upload another of that member's devices' records, as I13
  allows. Nothing may upload a record of another member's device.
- Verification is asynchronous on both platforms, so the relay's `message` returns a
  promise for an auth frame and nothing for a session frame.
- The core carries a SHA-256. It is tested against published vectors and against
  WebCrypto on random input.

## Revisit if

- Per-record signatures arrive (ADR-0007 "Revisit if"). The device key and `deviceId`
  stay; the server check becomes one of two.
- Squatting a group id before first contact is observed or becomes plausible. Then the
  creator registers with the server at creation, or the first `auth` must carry a proof
  derived from the group id.
