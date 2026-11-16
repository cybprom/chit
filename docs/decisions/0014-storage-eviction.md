# 0014 — Warn on risk, export, recover by re-invite

**Status:** Accepted
**Date:** 2026-11-14

## Context

Browsers may delete an origin's storage. Safari on iOS is the aggressive case: script-
writable storage for a site that is not installed to the home screen can be removed after
a period without use. For a local-first app, that is silent data loss of anything not yet
synced, plus the device key.

The design gives this one loud state: sync state 06 and screen 16. It appears where
something can be lost, takes clay, replaces the footer, and blocks nothing.

Eviction cannot be detected after the fact from inside the origin. Everything that could
hold a marker is deleted together. After eviction the app is indistinguishable from a
first run.

## Options

**A. Ignore it.** What most demos do.

**B. Request persistence and assume it worked.** `navigator.storage.persist()` may be
refused, and the answer varies by browser and by whether the app is installed.

**C. Treat it as a risk to be surfaced, with a way out before and a way back after.**

## Decision

**C.**

**Before (reduce the risk).** Call `navigator.storage.persist()` at the first write, not
at launch, so the request follows a user action. Record the answer.

**During (surface it).** Show state 06 only when all of these hold:
- there are records that exist only on this device, and
- persistence was not granted, and
- the app is not running as an installed PWA, or the oldest unsynced record is older
  than a threshold.

The state names the count of entries at risk and offers one action: send them now. A
secondary action exports the unsynced records as a file.

**After (recover).** A device that has been wiped starts as a first run. The person asks
anyone in the group for an invite to their existing member (ADR-0007). The new device
binds to that member and receives everything that had synced. An exported file can be
imported on the new device; the server accepts those records because their replica
belonged to the same member.

A loses for obvious reasons. B loses because it replaces knowledge with hope.

## Consequences

- The app never claims safety it does not have.
- What was not synced and not exported is gone. The README says so.
- State 06 is rare by construction, which is what lets it be loud.
- The export format is the wire format: a JSON array of records. No second format.
- An evicted device gets a new device id and replica id. Its old replica id stays in
  everyone's version vectors forever.

## Revisit if

- Browsers expose a reliable eviction signal or a durable storage tier.
- Testing on real iOS devices shows the trigger conditions are wrong in either
  direction. Thresholds are recorded here once set.
