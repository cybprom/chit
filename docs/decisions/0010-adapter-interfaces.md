# 0010 — Storage, Transport, Signer and Runtime interfaces

**Status:** Accepted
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
