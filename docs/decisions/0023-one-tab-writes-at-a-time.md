# 0023 — One tab writes at a time: a Web Lock, handed over on request

**Status:** Accepted
**Date:** 2026-12-16

## Context
A browser profile is one device: one key, one replica id (ADR-0007). Two tabs of it each
open their own `Replica` over the same IndexedDB and each count `seq` from what they
loaded. Both write `dot {replica, seq: n+1}` with different content. Since ADR-0009's fourth
amendment the second to sync is stopped with `'mismatch'`, so nothing wrong spreads. But
that phone is then stuck until it starts fresh by re-invite, and anything it wrote alone is
lost. Detection is in place. This prevents the case from happening.

A browser can freeze or discard a background tab without warning. A frozen tab runs no
code, so it cannot answer and cannot write. On Android an installed app shares storage
with Chrome's tabs (ADR-0011), so they are one device. An iPhone Home Screen app has
storage of its own (DESIGN §10.45), so it is a device of its own.

## Options
- **A. A Web Lock, handed over on request.** One exclusive lock per origin and profile.
  Only its holder opens storage. Any other tab asks for it over BroadcastChannel. The
  browser releases a lock when its tab closes, crashes or is discarded, and `steal`
  covers a frozen holder. Supported by Chromium, WebKit from 15.4 and Firefox. Costs one
  screen for the tabs that wait, and a check before each write.
- **B. Leader election through localStorage heartbeats.** No atomic acquire. Two tabs can
  both win. A frozen leader looks alive until its heartbeat goes stale, and a slow one
  looks dead while it still writes. This is the problem A's lock solves, rebuilt by hand
  and worse.
- **C. One replica in a SharedWorker, every tab a view.** All tabs could stay usable,
  which is the better end state. But Chrome on Android has no SharedWorker, so the phones
  this app is for would need A anyway. It also moves the replica, driver and stores
  behind a message boundary (ADR-0015).
- **D. A replica id per tab.** Each tab gets its own key and has to be bound like a new
  phone. Every new tab would then be an invite. That contradicts one device per profile
  (ADR-0007).
- **E. Detection only.** The status quo: the digest stops the clash, and the person
  recovers by hand.

## Decision
A.
- **The lock.** `tally:writer`, exclusive. Until a tab holds it, the device never opens
  IndexedDB, the key, a replica or a socket.
- **Opening a tab.** A tab asks for the lock and waits briefly (a short grace, 500 ms),
  not forever. A tab that is not granted the lock shows "Tally is open somewhere else"
  (DESIGN §10.46) and does not queue for it. That way, reloading the active tab finds the
  lock free again: during the grace its old page releases the lock, and no waiting tab
  can take it in between.
- **"Use Tally here".**
  1. The asking tab posts `take` on the channel.
  2. The holder answers `ack` at once and stops its sync drivers and join retries.
  3. The holder waits until no write is in progress. A write that has reached storage
     completes.
  4. The holder closes storage, releases the lock and shows the same screen.
  5. The asking tab is granted the lock through an ordinary request. Once an `ack` has
     come, it waits as long as the write takes.
  6. With no `ack` within 3 seconds, it requests again with `steal: true`.
- **A tab that has been active before** reloads to become active again, so nothing it had
  open carries over.
- **Losing the lock.** A stolen holder sees its lock request reject and stops. Its
  storage is wrapped. Before every `append` and `setMeta` it asks `navigator.locks.query()`
  whether this tab still holds `tally:writer`. Each tab holds a second, unique lock, so it
  can recognise its own `clientId` in the result. A write from a tab that no longer
  holds the lock is refused before IndexedDB sees it. The core's order (storage before
  set, ADR-0010) means a refused write leaves the replica unchanged.
- **Browsers without Web Locks** open as before. The digest still catches a clash
  there.

B is a worse version of A. C is not available on Android Chrome. D breaks ADR-0007.
E leaves the person to recover by hand.

## Consequences
- A second tab is a screen and a button, not a second working copy. Two tabs cannot
  both show the app.
- The clash ADR-0009's digest catches can now only come from a copied profile or a
  browser without Web Locks.
- **The check has a small window.** The check and the write are two steps. A steal
  that lands between them is not caught. It happens only after 3 silent seconds, and a
  tab in the middle of a write is not silent, so this is accepted rather than closed.
- **Two tabs asking at once.** Both are acked, and the second keeps waiting until the
  first hands over in turn.
- e2e tabs that share a context now contend for the lock. The suite already gives each
  phone its own context.

## Revisit if
- Chrome on Android gains SharedWorker and two usable tabs become worth the restructure
  (C).
- A stolen tab is seen writing after losing its lock.
- The grace on opening proves too short for a reload on a slow phone, and the active tab
  comes back showing the screen.
