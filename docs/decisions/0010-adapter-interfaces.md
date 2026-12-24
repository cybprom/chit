# 0010 — Storage, Transport, Signer and Runtime interfaces

**Status:** Accepted, amended 2026-11-16 and 2026-12-24 (see Amendments at the end)
**Date:** 2026-11-14

## Context

The core must run in a browser, in Node and in Hermes without modification, and an Expo
app must later reuse it by swapping storage. Anything the core takes from its environment
is a place where that promise can break.

## Options

**A. Two adapters (storage, transport), as the brief proposed.** Leaves key handling,
time, randomness and timers reaching for globals. `crypto.subtle` does not exist in
Hermes. `crypto.getRandomValues` needs a polyfill there. `setTimeout` makes backoff
untestable without real waiting.

**B. Four interfaces: Storage, Transport, Signer, Runtime.** Everything environmental is
injected.

**C. Platform-specific entry points** (`chit/web`, `chit/native`) with conditional
exports. Convenient for users; hides the seam and makes "unmodified" untrue.

## Decision

**B.** Signatures are in ARCHITECTURE §8.

- **StorageAdapter** is append-only and batch-oriented: `load` streams batches,
  `append` is atomic and idempotent by dot. No update, no delete, no query. That is the
  smallest surface IndexedDB, SQLite and MMKV can all implement well.
- **TransportAdapter** deals in text frames and three events. Reconnection policy lives
  in the core's driver, not in the adapter, so every platform backs off the same way.
- **Signer** exposes a public key and `sign`. It never exposes the private key, which
  lets the web implementation use a non-extractable key and a native one use the
  Keychain.
- **Runtime** provides `now`, `randomBytes`, `setTimer`, `clearTimer`. Tests pass a fake
  clock and a seeded generator, so a backoff test or a thirty-peer simulation runs in
  milliseconds and replays exactly.

A shared **contract test suite** is exported from the core. Every adapter implementation
runs it. An adapter that passes is assumed correct.

A loses on Hermes and on testability. C loses because the brief's central claim is one
core, unmodified.

## Consequences

- The core type-checks with no DOM or Node types at all (ARCHITECTURE I14).
- Property tests are deterministic and fast.
- Slightly more setup for a library user: four things to pass in. A `createWebReplica`
  helper in the web package covers the common case.
- A React Native port is a storage adapter, a signer, and a UI.

## Revisit if

- An adapter needs a capability the interface lacks (for example, storage that can
  report eviction). Extend with an optional method, as `estimate?()` already is.
- The append-only storage contract blocks a needed optimisation such as snapshotting.

## Amendment — 2026-11-16

The Decision says `load` streams batches and does not say in what order. The order is
part of the contract. The text above is left as written.

### Rule

- **`load` returns records in the order they were appended**: batch by batch, and within
  a batch in the order given to `append`.
- **`append` is idempotent by dot and does not move a record.** A dot already stored
  keeps its first position and its first content.
- **The core appends a record only when its record set adds it**: a local write, or a
  received record that ingest accepted. A declined or mismatched record is never
  appended.

### Why that order is causal

A record set adds a record only when it already holds everything the record's author had
seen (ARCHITECTURE I17). So in the order a set added its records, every record comes
after its whole causal past. Append order is that order. A set rebuilt by ingesting a
load from first to last therefore declines nothing, is causally closed at every step,
and derives the same lamport for each record as the set that wrote the log (ADR-0002,
second amendment).

### Alternative

**Load in `(lamport, replica, seq)` order**, as ADR-0009's first amendment said. It lost
when lamport stopped being a field of the record: storage would have to derive it or be
handed it, and index on it, to produce an order that append order already gives for
free. Insertion order is also the one order IndexedDB (an auto-increment key), SQLite
(rowid) and an append-only file all provide without extra work.

### Consequences

- The contract suite checks: load order equals append order across batches; appending a
  held dot again changes neither order nor content; a set built from a load declines
  nothing.
- An adapter may not reorder, for example by sorting on `(replica, seq)` as a primary
  key. One that keys by dot needs a separate insertion counter.
- Two devices holding the same set may store it in different orders. Nothing reads
  meaning from storage order; the fold sorts for itself (I5).
- A log copied or imported from elsewhere must be written in a causal order, such as a
  delta's.

## Amendment — 2026-12-24: the in-memory relay redeems invites

### Context

`MemoryHub` stood in for the relay's sync but not for its invite check. A second device could
only become a different member by writing the identity key into its storage directly, which
the benchmarks do and which is not public API. A Node example built on that would teach a
shortcut no real app can take.

### Rule

- **`MemoryHub.joins()` is a `TransportAdapter` for `Replica.join`.** It sends a challenge,
  reads one `redeem`, and answers from the records the hub holds, as the relay answers from
  its table (ADR-0019): `joined` with the invite's member; `cancelled` if an
  `invite.revoke` names the token's hash; `not-known` if no `invite.create` does;
  `malformed` for any other frame; `offline` while the hub is offline.
- **It checks no signature, binds no device and lets no invite expire.** The hub checks no
  auth on sync either. The relay's tests (I12, I13) cover those; this is for tests and Node
  runs.
- Sync stays on `hub.transport()`. A join and a sync are two sockets, as against the relay.

### Alternative

**Export the identity key** and let a device be given a member directly. It lost because it is
the shortcut the amendment exists to avoid: an example would show writing a member id into
storage, which against the relay gets a device refused. **Running the example against the
local Worker** lost because it needs the repository cloned and a server running, so a
published package could not be tried from npm alone.

### Consequences

- The three-peer example in `packages/chit/examples` uses only the public API.
- The hub duplicates the relay's lookup in about twenty lines. If ADR-0019's answers change,
  both change.
