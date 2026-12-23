# ARCHITECTURE.md

How `chit`, the ledger core, and Chit, the app, are built. What it looks like is DESIGN.md. Why each choice was made is
docs/decisions/. This file is the map and the list of things that must stay true.

## 1. Two deliverables

1. **`chit`** — a local-first ledger core. Plain TypeScript, no DOM, no framework, no
   runtime dependencies. Runs unmodified in browsers and Node, and in Hermes after React
   Native's standard build transform, the same as any RN library. `pnpm check:hermes`
   verifies it: it applies an equivalent transform, runs the convergence workload under
   Hermes and Node, and fails unless both produce the same views.
2. **Chit, the app** — a PWA expense splitter that exists to prove the core works. In these
   docs `chit` in code type is the core and Chit is the app.

Plus a small sync server. The server is a relay with an auth boundary, not a source of
truth for merge decisions.

## 2. The idea in one paragraph

Every write is an immutable **record** added to a grow-only set. Each record carries the
**version vector** its author had seen when writing it. Devices exchange the records the
other lacks. Everything a user sees — expenses, conflicts, balances, the settlement plan —
is a **pure function of the set**, called the fold. Two devices holding the same set
compute the same answer because there is nothing else for the answer to depend on.
Convergence is set union. Meaning lives entirely in the fold.

## 3. Repository layout

```
chit/
├── packages/
│   ├── chit/                  the core (npm: chit-ledger)
│   │   ├── src/
│   │   │   ├── record.ts      record types, shape validation
│   │   │   ├── clock.ts       dots, version vectors
│   │   │   ├── set.ts         RecordSet: ingest, delta, contiguity
│   │   │   ├── money.ts       minor units, allocation, conversion
│   │   │   ├── fold/
│   │   │   │   ├── members.ts
│   │   │   │   ├── people.ts      who added whom, invites, phones (ADR-0021)
│   │   │   │   ├── expenses.ts    version graph, current changes, contested
│   │   │   │   ├── payments.ts    claim, confirm, retract, reopen, barrier
│   │   │   │   ├── balances.ts    net and pairwise
│   │   │   │   ├── simplify.ts    settlement plan
│   │   │   │   └── index.ts       fold(set) -> View
│   │   │   ├── sync.ts        protocol session (pure state machine)
│   │   │   ├── auth.ts        handshake frames, signed message, deviceId (ADR-0018)
│   │   │   ├── driver.ts      connects session + transport + backoff
│   │   │   ├── replica.ts     public API
│   │   │   ├── adapters.ts    StorageAdapter, TransportAdapter, Signer, Runtime
│   │   │   ├── memory.ts      MemoryStorage, loopback transport (for tests and Node)
│   │   │   └── metrics.ts     Metrics hook interface
│   │   └── test/
│   ├── chit-storage-idb/      npm: chit-ledger-idb (uses idb): storage, web Signer
│   └── chit-transport-ws/     npm: chit-ledger-ws
├── apps/
│   ├── server/                Cloudflare Worker + one Durable Object per group
│   └── web/                   Vite + React PWA
├── bench/                     benchmark scripts (payload, storm, storage, fold)
├── spike/                     Milestone 0, kept for the writeup
├── scripts/check-design.ts    bans off-system classes in apps/web
├── docs/design-reference/          screenshots (reference, not specification)
└── docs/decisions/                 ADRs
```

## 4. Boundaries

```
┌──────────────────────────── device ─────────────────────────────┐
│                                                                 │
│   apps/web  (React, Tailwind)                                   │
│      │  reads View snapshots, calls intent methods              │
│      ▼                                                          │
│   ┌──────────────────────── chit ─────────────────────────┐     │
│   │  Replica ── RecordSet ── fold ──► View                │     │
│   │     │            ▲                                    │     │
│   │     │            │ ingest                             │     │
│   │     ▼            │                                    │     │
│   │  SyncDriver ── SyncSession (pure)                     │     │
│   └────┬──────────────┬──────────────┬───────────┬────────┘     │
│        │              │              │           │              │
│  StorageAdapter  TransportAdapter  Signer     Runtime           │
│   (IndexedDB)     (WebSocket)    (WebCrypto) (time, random,     │
│                        │                      timers)           │
└────────────────────────┼────────────────────────────────────────┘
                         │ wss
┌────────────────────────▼────────────────────────────────────────┐
│  Cloudflare Worker: routes /g/:groupId to its Durable Object    │
│  ┌────────────── GroupObject (one per group) ───────────────┐   │
│  │  auth: device ─► member binding, challenge-response      │   │
│  │  ingest: shape + authorship + contiguity + deps held     │   │
│  │  store: SQLite (records, devices, invites)               │   │
│  │  relay: delta to joiner, broadcast to the rest           │   │
│  │  presence: in-memory, heartbeat + TTL                    │   │
│  └──────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

Rules for the boundaries:

- `packages/chit` imports nothing from the DOM, Node built-ins, React or any package.
  Its `tsconfig` sets `lib: ["ES2022"]` and `types: []`, so `window`, `document`,
  `indexedDB`, `WebSocket`, `crypto` and `setTimeout` do not type-check there.
- Everything environmental reaches the core through four interfaces (§8).
- The web app never touches records. It reads a `View` and calls intent methods
  (`addExpense`, `resolveExpense`, `claimPayment`).
- The server never runs the fold. It does not decide what an expense is worth.

## 5. Data model

### Identity

| Thing | What it is |
|---|---|
| **Group** | 128-bit id: SHA-256 of the creator's public key and a random salt, truncated (ADR-0018). One ledger, one Durable Object. |
| **Member** | A person in a group: an id and a display name. May exist before any phone is attached (`03-create-group-*`). Balances belong to members. |
| **Device** | A P-256 key pair generated on first run. `deviceId` = truncated hash of the public key. |
| **Replica** | One device's writer identity inside one group. `replicaId = deviceId`. |

A member has zero or more devices. Losing a phone loses a device, not the member.

### Dots and version vectors

- A **dot** is `(replicaId, seq)`. `seq` starts at 1 and has no gaps per replica.
- A **version vector** maps `replicaId → highest seq seen`. Because seqs are contiguous, a
  vector fully describes a set of records.
- Record `A` is in the **causal past** of record `B` iff `A.dot.seq <= B.deps[A.dot.replica]`.
- Two records are **concurrent** iff neither is in the other's past.
- A record set is **causally closed**: it holds everything in the causal past of every
  record it holds. Ingest declines a record whose `deps` are not all held (I17). This is
  what makes "had seen" transitive: if `B` had seen `A`, then whoever had seen `B` had
  seen `A`. Contiguity alone does not give that (ADR-0009, amendment).
- Every record has a **lamport**: one more than the highest lamport among the records
  its `deps` point at, or 1 if there are none. It is derived at ingest and kept in the
  set's index. It is never written into a record or sent, for the reason expense
  versions name no parents: a stored copy can disagree with the vector it comes from
  (ADR-0002, second amendment). A record's lamport is above its whole causal past.
- Records travel in `(lamport, replica, seq)` order. Storage loads in append order, which
  is the order ingest accepted them, so both orders put a record after its causal past.

### Record envelope

```ts
type Record = {
  dot: { replica: ReplicaId; seq: number }
  deps: VersionVector        // what the author had seen, excluding this record
  author: MemberId           // who acted (server-checked against the device binding)
  wall: number               // author's wall clock, ms. DISPLAY ONLY
  body: Body
}
```

`wall` is stripped before the fold runs. The fold's input type does not have the field.
Where the fold needs a stable tie-break it reads the derived lamport from the set.

### Envelope rules

Clients and the server share one check, `isRecord`. It is strict about the envelope and
open about the body.

1. **No unknown fields.** The envelope has exactly the five fields above and a dot has
   exactly two. A record is stored and relayed as it arrived, so a field nobody checked
   would be stored too.
2. **Vector entries are positive integers.** A replica never seen is absent, not zero, so
   two equal vectors are structurally equal.
3. **`deps` names exactly the author's own previous record**: `deps[dot.replica]` is
   `dot.seq - 1`, and absent when `seq` is 1. Anything else contradicts I2.
4. **A body is an object with a non-empty string `type`.** A `type` this version does
   not know is valid: the record is stored, relayed and ignored by the fold (I11). A
   newer client can therefore write a new kind of record without older devices or the
   server dropping it. Until they update, devices on different versions may compute
   different views of the same set (§12).

A dot names one record for ever. A held dot offered again with the same content is
skipped. Offered with different content, ingest reports a mismatch, keeps what it holds,
and the caller treats it as a protocol error (ADR-0009, second amendment).

### Bodies

| Type | Fields | Notes |
|---|---|---|
| `group.meta` | name, currency | last-writer by `(lamport, replica)`; not money |
| `member.add` | memberId, name | |
| `member.rename` | memberId, name | last-writer; a name is not money |
| `device.bind` | memberId, devicePublicKey, invite? | valid only from its member; `invite`, the token hash a joining device redeemed, written once it holds the member (ADR-0021) |
| `invite.create` | memberId, tokenHash | lets invites be created offline; the hint travels in the link only (ADR-0021) |
| `device.revoke` | deviceId | valid only from the member the device is bound to; the server stops admitting it (ADR-0022) |
| `invite.revoke` | tokenHash | anyone; the server forgets the link (ADR-0022) |
| `expense.rev` | expenseId, money?, words? | a version of an expense; carries only the groups it changes |
| `expense.remove` | expenseId, note | a version that removes it; changes every group |
| `payment.claim` | paymentId, from, to, amountMinor, note | "I've sent it" |
| `payment.record` | paymentId, from, to, amountMinor, note | "They paid me": valid only from `to`; counts at once |
| `payment.confirm` | paymentId | valid only from `to`, on a claim |
| `payment.retract` | paymentId | valid only from `from`, on a claim, only while unconfirmed |
| `payment.duplicate` | claim, record, same | anyone; decides whether a concurrent claim and record are one payment |
| `reopen.request` | paymentId, requestId, note | either party, once confirmed or recorded |
| `reopen.answer` | requestId, accept | valid only from the other party |

`money` = `{ amountMinor, currency, rate?, payers[], split: { kind, shares[] } }`, where a
payer is `{ member, amountMinor }`: at least one, each at least one unit, no member
twice, summing exactly to the amount (ADR-0016, amendment 2026-11-23).
`words` = `{ description, date, note? }`. `date` is a calendar date the user asserted.

`rate` = `{ to, numerator, denominator }` in minor units (ADR-0006, amendment 2026-11-25).

Known bodies are read strictly. An `expense.rev` or `expense.remove` with a field not
listed here, or a group with a field this fold does not know, is stored and ignored:
money the fold cannot fully interpret is not counted rather than counted wrongly.

Shares are worked out once, by the author, and stored as amounts; `kind` (`equal`,
`exact`, `percent`) records how they were entered and nothing recomputes them. Where an
amount does not divide, every share is rounded down and the units left over go to the
largest fractions. A tie is broken in member id order starting from the member at index
`rotation mod n`, wrapping round; `rotation` is an integer the author supplies (the
record's seq), so the odd unit does not fall on the same person every time. With no
rotation the lowest member id is first. Rotation is not stored and needs no agreement
between devices, because the shares it produced are. Percentages are basis points summing
to 10 000. Shares are listed in member id order.

### An expense is a small version graph

```
        rev1 (120.00)
        /           \
 rev2 (150.00)     remove          two heads, neither saw the other
        \           /              => contested
       rev3 (150.00)               its author had seen both
                                   => one head, resolved
```

- The edges are not stored. A version does not name its parents: its `deps` already say
  what its author had seen. A **head** is a version of the expense that no other version
  of it had seen.
- Fields are grouped: **money** and **words**. A version carries only the groups it
  changes. A removal changes every group.
- **An expense begins whole.** A version is read only if it carries every group, or its
  author had seen a version that is read. An `expense.rev` carries at least one group.
- Per group, the **current changes** are the versions that changed it and that no other
  change to it had seen. If they all carry the same value, there is no conflict: take
  it. Two concurrent removals are a removal; two concurrent identical edits are that
  edit. If they carry different values, that group is **contested**. No change is
  dropped without being seen.
- Concurrent edits to different groups merge silently (`08-merged-no-clash`).
- A contested expense cannot be edited, only resolved. The resolver picks one of the
  heads, or removal (`08-conflict-2-decision`), by passing back an opaque handle from the view. If the
  heads have changed since that view, the call throws a typed stale-view error and
  writes nothing. The resolution is a new version, written having seen every head, that
  carries the picked side's values for exactly the groups that were showing an interim
  value. Two different resolutions written concurrently are therefore contested again.
  Anyone in the group may resolve.
- While contested, the expense is flagged and a contested group takes an **interim
  value**: the fold of the versions every head had seen, applied recursively if that fold
  is itself contested. An uncontested group uses its merged value as normal.
- A removal that was being contested has not taken effect. Among the heads, a removal
  that is one side of the contest takes effect in no group. In the common past, a removal
  is passed over if a live version outside that common past is concurrent with it:
  someone was contesting it, and not every head had seen that. A removal nobody was
  contesting counts, so the interim value can be "removed": the expense is contested and
  counts for nothing until someone decides.
- A removed expense can be **restored**: a live version written on top of the removal,
  carrying both groups, with values the caller supplies. An edit carries only the groups
  whose value changes; one that changes nothing writes nothing, and removing a removed
  expense is refused.
- A side of a contest and an event in the history show a whole expense: for a group the
  version left alone, the value that group had in the fold of what its author had seen.

Balances use the result of all of the above (ADR-0016).
An expense counts toward balances only if every payer and every sharer is a member, and
its currency is the group's or its rate is to the group's currency; otherwise it is
shown and counts for nothing, for the same reason as strict known bodies. A converted
expense's payers and shares are converted to sum exactly to its converted amount
(ADR-0006). Net is what a member paid minus their share.
Pairwise, sharers in member order divide their share across the payers in proportion to
what each is still owed, so pairwise rows always add up to net (ADR-0016).

### Payments and the barrier

```
 claim ──► confirm ──┬──► [reopen.request ──► reopen.answer(accept)] ──► void
                     │
 record ─────────────┘   (payee only; counts at once)

 claim ──► retract (payer only, only before confirm) ──► void
```

- A payment is a fixed amount between two members. It never recomputes.
- **Balance arithmetic is a plain sum**: shares of live expenses minus confirmed payments.
  A claim in flight moves nothing and is shown apart. A late expense changes the
  residual; it never changes a payment.
- A claim and a payee's record between the same two people, for the same amount,
  written concurrently, count once: the record counts, the claim is held until someone
  decides "two payments" (ADR-0004, second amendment).
- The **barrier** is a classification, not arithmetic. An expense version is *inside* a
  confirmed payment iff it is in the causal past of the claim. Otherwise it lands after
  the barrier (`09-settle-4-confirmed-history`). Wall-clock time plays no part.
- Validity is decided in the fold from `author`: a confirm not written by the payee is
  ignored, everywhere, identically. This is the reversal rule (DESIGN §4) as code. The
  full rules are ADR-0004's amendment.

## 6. Data flow

### A local write

```
UI intent ─► Replica.addExpense()
               ├─ build record (next seq, deps = current vector)
               ├─ StorageAdapter.append()   ◄── durable before anything else
               ├─ RecordSet.ingest()
               ├─ fold ─► new View ─► subscribers (UI re-renders)
               └─ SyncDriver.notify()       ◄── sends if connected, else nothing
```

The UI updates after the local append, never after the network. There is no pending
state for a write, because locally it is not pending.

### A sync session

```
client                                   server (GroupObject)
  │ ── open socket ───────────────────────► │
  │ ◄─ challenge { nonce } ──────────────── │  nothing else until auth
  │ ── auth { publicKey, member, sig } ───► │  verify; deviceId from key;
  │                                         │  bound, or creator's genesis
  │                                         │  on an empty group
  │ ─ or redeem { publicKey, token, sig } ► │  invite known and unexpired:
  │ ◄─ joined { member } ────────────────── │  bind (ADR-0019)
  │ ◄─ ready { vector: serverVector } ───── │
  │ ── hello { protocol: 3, vector,       ► │  refused if the protocol is too old;
  │            common, digest }             │  mismatch if its records under
  │                                         │  `common` differ (ADR-0009, 4th)
  │ ◄─ records [...] (chunks, causal order) │  what client lacks
  │ ── records [...] (chunks) ────────────► │  what server lacks
  │ ◄─ ack { vector } ───────────────────── │  after durable write
  │            ... live ...                 │
  │ ◄─ records [...]  (others' writes) ──── │
  │ ── presence { activity } ─────────────► │  ephemeral, never stored
```

Both roles run the same `Session` in `sync.ts`. Each side keeps one chunk in flight and
acks every chunk it stores, and the server acks the hello (ADR-0009, third amendment).

Sync status in the footer is derived, not tracked: `held offline` = own records with
`seq` above the last acked seq.

## 7. Invariants

These must hold. A change that breaks one needs an ADR first. Each names its test.

| # | Invariant | Enforced by |
|---|---|---|
| I1 | Records are immutable and never deleted. | No API to do either; storage contract test |
| I2 | Per replica, seqs are contiguous from 1, and the set is causally closed (I17). Ingest declines a record that would leave a gap or whose `deps` are not all held. Together these let a version vector describe a set exactly and make "had seen" transitive. | `set.ts`; property test |
| I3 | Merge is commutative, associative and idempotent. | fast-check on `RecordSet` |
| I4 | The fold is a pure function of the record set. Same set, same `View`, byte for byte. | fast-check: N peers, random interleavings, compare serialised views |
| I5 | The fold never reads wall-clock time, randomness, locale or insertion order. | Input type has no `wall`; fold iterates in dot order |
| I6 | For every expense version, split shares sum exactly to the amount. | Constructor; fold ignores violators deterministically |
| I7 | All money is integer minor units. No floats in `money.ts` or the fold. | `scripts/check-integer-money.mjs` in lint; tests |
| I8 | Net balances across a group sum to zero. | Property test |
| I9 | The settlement plan is a pure function of net balances and member ids. | Property test: permute input order |
| I10 | A payment's amount never changes after it is written. | Immutability (I1) |
| I11 | Ingest checks shape and authorship. Only the fold decides meaning. A semantically invalid record, or one whose body `type` is unknown, is stored and ignored, never dropped. | Server and client share `record.ts` validation |
| I12 | The server sends a group's records only to a socket authenticated as a device bound to a member of that group. | `relay.ts`; relay integration tests; wrangler-dev check (ADR-0018); each row in `SECURITY.md` |
| I13 | The server accepts a record only if its replica belongs to the same member as the authenticated device, and `author` is that member. | `relay.ts`; relay integration tests; wrangler-dev check (ADR-0018); each row in `SECURITY.md` |
| I14 | `packages/chit` has zero runtime dependencies and no DOM or Node types. | `tsconfig`, CI check on `package.json` |
| I15 | A local write is durable before the UI shows it. A short undo window (DESIGN §10.36) shows only an intention: balances, cards and history change only once its record is written. Known limit: closing the app during the window, including swiping it away on iOS, can lose the action; the screen then still shows it as not done, so nothing false is shown (owner, 2026-12-08). | Storage contract test |
| I16 | An incremental fold, if ever added, equals the full fold. | Property test, added with the optimisation |
| I17 | The record set is always causally closed: it holds every record in the causal past of each record it holds. Clients and the server both decline a record whose `deps` are not all held. Deltas are ordered by `(lamport, replica, seq)`, with lamport derived at ingest from `deps`, never carried; storage loads in append order. A declined record in a sync chunk restarts the session. | `set.ts`; property test with random delivery order; storage contract test; server integration test |
| I18 | A device never stores a record its peers would refuse. A local write rounds `wall` down to whole milliseconds and runs the same envelope check (`isRecord`) that sync applies to received records, on every record, before appending; if any fails, the write throws `ReplicaError('malformed')` and nothing is stored. | `replica.ts`; tests with a clock giving fractional, non-finite and unsafe values; wrangler-dev check runs on `performance.now()` |

## 8. Interfaces

Defined in `packages/chit/src/adapters.ts`. These are the seam for React Native later.

```ts
interface StorageAdapter {
  groups(): Promise<GroupId[]>
  load(group: GroupId): AsyncIterable<Record[]>               // append order, I17
  append(group: GroupId, records: Record[]): Promise<void>   // atomic, idempotent by dot
  getMeta(key: string): Promise<string | undefined>
  setMeta(key: string, value: string): Promise<void>
  estimate?(): Promise<{ bytes: number }>
}

interface TransportAdapter {
  connect(url: string, on: {
    open(): void
    message(text: string): void
    close(reason: string): void
  }): { send(text: string): void; close(): void }
}

interface Signer {
  publicKey(): Promise<Uint8Array>
  sign(bytes: Uint8Array): Promise<Uint8Array>
}

interface Runtime {
  now(): number
  randomBytes(n: number): Uint8Array
  setTimer(ms: number, fn: () => void): unknown
  clearTimer(handle: unknown): void
}
```

| Interface | Web | Node (tests, bench) | React Native (later) |
|---|---|---|---|
| StorageAdapter | IndexedDB via `idb` | `MemoryStorage` | SQLite or MMKV |
| TransportAdapter | `WebSocket` | loopback, or `ws` | `WebSocket` |
| Signer | WebCrypto, non-extractable key in IndexedDB (`IdbSigner`) | generated in memory | Keychain / Keystore |
| Runtime | browser globals | fake clock, seeded random | RN globals |

`Runtime` exists so tests control time and randomness, and because Hermes does not
provide `crypto.getRandomValues` without a polyfill.

## 9. Web app

- **Vite SPA**, React, TypeScript strict, Tailwind v4. Installed as a PWA through
  `vite-plugin-pwa`; the shell, both fonts and all routes are precached (ADR-0011).
- **State.** The replica is the store. Components subscribe with `useSyncExternalStore`
  to an immutable `View` snapshot. No TanStack Query: there is no server cache to manage.
  Zustand only for ephemeral UI state that is not in the ledger (ADR-0015).
- **Signal colour is computed once per screen.** A screen-level function derives the
  single obligation from the `View` and passes it down. Components do not decide to be
  terracotta (DESIGN failure mode 1).
- **Motion** is CSS, the Web Animations API and same-document View Transitions, using the
  duration tokens. No animation library. Motion in script lives in one module, and no motion
  holds up a write, a navigation or a tap (ADR-0025).
- **Online detection** comes from the socket's state, never `navigator.onLine`.

## 10. Server

- One **Durable Object per group**, addressed by group id. Single-threaded, so ingest
  needs no locking.
- **SQLite storage** in the object: `records(id, replica, seq, lamport, json)`, `devices`,
  `invites`, `revoked_devices`, `revoked_invites`. The relay rebuilds its record set from `records` on each wake (ADR-0017).
- **Hibernating WebSockets**, so idle groups cost nothing. Each socket's attachment holds a
  lower bound of what its client holds; the session resumes from it (ADR-0017).
- **Auth** is an in-band challenge-response on the socket (browsers cannot set WebSocket
  headers). Unauthenticated sockets receive nothing and are closed after 10 seconds. The
  `devices` table is the authority on bindings; on an empty group only the key the group
  id commits to binds, by trust on first use (ADR-0018). Any other device binds by
  redeeming an invite whose hash the server learned from an `invite.create` record;
  tokens expire 7 days after the server learns them, by its own clock (ADR-0019). A
  `device.revoke` from its own member closes that device's sockets and refuses its key
  for good; an `invite.revoke` makes its link unknown (ADR-0022).
- **Reconnect storms**: clients use full-jitter exponential backoff; the server sends
  catch-up in bounded chunks and coalesces broadcasts (ADR-0013).
- **Presence** is in memory only, with heartbeat and TTL reaping. An idle live client
  pings; the platform answers without waking the object, so a dead link is noticed and the
  group still sleeps (ADR-0013).

## 11. What to measure from day one

`Metrics` is an optional hook object passed to the replica and the server. It costs
nothing when absent.

| Hook | Feeds benchmark |
|---|---|
| `syncBytes(direction, n)` | payload size after N minutes offline |
| `syncRecords(direction, n)` | same, in records |
| `sessionMs(phase, ms)` | convergence time for 30 simultaneous reconnects |
| `foldMs(records, ms)` | fold cost at 1k and 10k records |
| `storageBytes(n)` | storage footprint per 1000 expenses |

Scripts in `bench/` drive these with a seeded workload so results are reproducible. The
workload generator is the same one the property tests use. `pnpm bench` runs them all and
writes `bench/RESULTS.md`, with the machine, browsers, seeds and commit beside the numbers.
The deployed storm runs from GitHub Actions instead (ADR-0013).

## 12. Known limits of this design

Stated here so nobody discovers them later and calls them bugs.

- **No end-to-end encryption.** The server stores plaintext records.
- **Members are trusted to be who the server says.** Records are not individually signed.
  A compromised server could forge authorship.
- **Removing a member** is not in v1. Stopping their sync would not recall their copy.
- **Star topology.** Devices sync through the server, never directly with each other.
- **History is never compacted.** Acceptable for a ledger of this size; measured in M7.
- **Views are per fold version.** A record type an older version does not know is
  stored and ignored there (I11). Until every device updates, a newer and an older
  device can show different views of the same set. The server can refuse a client whose
  protocol is too old (ADR-0009, second amendment); it does not force an update sooner.
- **The record format is not stable until the first npm release.** Until then a body
  shape can change without migration; records in an older shape are stored and ignored
  under the strict-bodies rule, and a development device clears its storage once.
- **Plan determinism is per algorithm version.** Devices on different app versions could
  compute different plans. Once someone acts, the payment is data and is the same for all.
