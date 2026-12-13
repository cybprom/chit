# 0014 — Warn on risk, export, recover by re-invite

**Status:** Accepted, amended 2026-12-12 (thresholds set, the card's actions, import; see the amendment at the end); tested on a real iPhone 2026-12-13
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

## Amendment 2026-12-12 — thresholds, the card, and bringing a copy back

### When state 06 shows

Read literally, the decision above would show the dark card in a browser tab the moment
anything was unsynced, since "not installed" alone satisfies its last condition. Every
offline save in a tab would be loud, and the state would not be rare.

State 06 shows when all of these hold (owner):

- this phone's own records are not all acknowledged by the server, and
- persistent storage was not granted, and
- the oldest of those records is older than **24 hours in a browser tab**, or **3 days in
  the installed app**.

Safari may clear a site's storage after seven days without use, so a day leaves several to
act. The age is the author's clock on the oldest unacknowledged own record
(`SyncDriver.heldSince()`), which is this phone's own clock, used for display only: it orders
and resolves nothing (ADR-0002). An open screen redraws when the wait runs out. A phone the
server refused for good shows state 07 instead (DESIGN §10.12).

**Persistence.** `navigator.storage.persist()` is asked once, at this phone's first own
write (creating a group, or any record of its own), and the answer is recorded on the device
as `{ granted, supported }`. The condition reads `persisted()` at launch and each time the
app becomes visible again, because installing can change the answer. A browser without the
storage API counts as not granted.

### What the card offers

The decision said "one action: send them now". The frames (`10-sync-5`, `-6`) draw "Save a
copy" and "Not now", and sending needs no button: what is held sends by itself as soon as
there is signal. On iPhone, outside the installed app, the card says so: "Get signal to send
them." On Android, not installed, with the browser offering its install prompt, it says
"Adding Tally to your Home Screen helps this phone keep them." with "Show me how", which opens
that prompt. Installed, or anywhere else, it has no such line (DESIGN §10.45). "Not now" folds
the card to a pill for the visit. The group list's footer gives the count.

**The file.** "Save a copy" writes every record this phone holds for the group, as state 07
already did: `{ "tally": 1, "group", "name", "saved", "records": [...] }`. The records array is
the wire format, as decided; the wrapper names the group so that a copy of another group can
be refused by name. Identity is not in it (ADR-0007).

### Bringing a copy back

On another phone of the same member, after it has joined the group by a new invite, "Add a
saved copy" in your own person sheet takes the file.

**Options.**

- **A. Add everything in the file and let the server judge.** The relay accepts a record only
  if it already holds it, or if its author is the uploading member and its replica is a
  device bound to that member (I13). Anything else closes the session `unauthorized`, which
  is final (state 07). A copy saved on someone else's phone would lock this phone out of the
  group.
- **B. Add only what the server will take.** This member's own records, from replicas the
  phone already sees bound to this member and not removed (ADR-0022). The bindings are judged
  before the import, so a bind inside the file cannot vouch for itself. Every other record in
  the file is one the server already sent, or one this phone has no right to send.

**Decision: B (owner).** `Replica.importCopy` applies it all or nothing: a copy that
disagrees with a record the phone holds is refused, as is one whose records need a record
the phone lacks. The app first waits until the phone is up to date with the server, so
anything the copy needs has had its chance to arrive. It refuses only if something is still
missing then. Offline, it keeps the file and says it will add the copy once the phone is up
to date; the file survives a reload. The server needs no change: a phone that was wiped stays
bound to its member there.

### Consequences

- An imported record belongs to the old phone's replica, so this phone's held count (state
  02) does not include it. If this phone loses signal before sending it, state 06 does not
  count it either.
- A removed phone's records are never brought back, even ones written before it was removed.

### Evidence

- `replica.test.ts` "bringing back a saved copy": adds this member's records and nothing
  twice; leaves out another member's records, records from a phone not yet seen bound, a
  record on this member's phone that names someone else as author, and what a removed phone
  wrote; refuses the whole copy when a record needs one the phone lacks, when it disagrees
  with what is held, and when it is not records. `driver.test.ts`: `heldSince()` is the
  oldest held record's clock and nothing once all are acknowledged. Mutating each check fails
  a test (eight mutants; one was equivalent and its guard was removed).
- `storage-model.test.ts`: the thresholds at their edges, the wording, the install line per
  platform.
- `e2e/storage.spec.ts`, Chromium, WebKit and the dev build, with persistence and the clock
  faked: the card at a day in a tab and not before, never with persistence, only after three
  days installed; it replaces the footer and blocks adding; Not now folds it; it goes once the
  link is back; persistence asked once, at the first write, and recorded; Save a copy's file;
  the Android and iPhone lines; a copy brought back on a second phone of the same member is
  sent, and the first phone, back in touch, has nothing held; offline, the copy waits across
  a reload; another member's copy adds nothing and leaves the phone syncing.
- **On a real iPhone (owner, 2026-12-13, preview build with two-minute waits):**
  - **In a Safari tab:** `persist()` was refused. With an entry held offline, the card
    appeared after the wait and read "Get signal to send it". Save a copy downloaded a
    file, and Add a saved copy worked on a second phone.
  - **In the Home Screen app:** `persist()` was granted, so the card never appears there,
    as designed.

  So a Safari tab is the iPhone case the card exists for, which is why it points to Add to
  Home Screen. The three-day wait for installed apps applies only where an installed app's
  storage is not persisted.

### Revisit if

- Testing on a real iPhone shows a day is too short or too long, or that Safari grants
  persistence outside the installed app.

