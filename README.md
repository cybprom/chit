# chit

**A local-first ledger for money shared between people.** Plain TypeScript. No
framework, no DOM, no dependencies. The same code runs in a browser, in Node and in
React Native: the source runs unmodified in Hermes after React Native's standard build
transform, the same as any RN library. `pnpm check:hermes` verifies this in CI.

Several people record shared expenses on their own phones with no network. When they
reconnect, everyone sees the same balances, and anything that genuinely conflicted is
shown to a person instead of being silently decided.

[![Two phones on the Chit demo app: an expense on one rolls both balances, eleven debts become four payments, one of two versions is chosen, and a payment is settled](docs/demo/chit-demo.png)](docs/demo/chit-demo.webm)

*40 seconds, recorded from the real app and sync server by
[`demo.spec.ts`](apps/web/e2e/demo.spec.ts). Click the still to play it.*

**[Try the demo app](https://chit.ilerioluwa.com)** · `npm install chit-ledger`

```ts
import { ManualRuntime, MemorySigner, MemoryStorage, Replica } from "chit-ledger"

const runtime = new ManualRuntime(1)
const ada = await Replica.createGroup(
  { storage: new MemoryStorage(), runtime, signer: new MemorySigner("ada") },
  { name: "Lisbon, March", currency: "EUR", member: "Ada" },
)
const tobi = await ada.addMember("Tobi")
const invite = await ada.createInvite(tobi)   // the token travels in a link

ada.subscribe(() => console.log(ada.getSnapshot().balances.net))
await ada.addExpense({
  amountMinor: 4250,
  payers: [{ member: ada.member, amountMinor: 4250 }],
  split: { kind: "equal", members: [ada.member, tobi] },
  description: "Dinner",
  date: "2026-03-07",
})
```

The whole run, with three people joining by invite, conflicting offline and converging, is
[`packages/chit/examples/three-peers.ts`](packages/chit/examples/three-peers.ts):
`pnpm --filter chit-ledger example`, or see the [package README](packages/chit/README.md).

## Why this is not a to-do list with money

Most sync demos merge text or toggle checkboxes, where a wrong merge is cosmetic. Here a
wrong merge is a wrong amount owed between friends, and it does not crash. It shows a
plausible number that is off, once every few hundred syncs.

Four problems had to be decided, not just implemented:

**1. Someone edits an expense while someone else deletes it.** Neither saw the other.
There is no correct automatic answer. `chit` keeps both versions, marks the expense
contested, applies a deterministic interim value so every device still agrees, and asks
a person. [ADR-0016](docs/decisions/0016-expense-merge-rules.md) ·
[Watch three phones merge](docs/demo/chit-merge.webm) (15 s,
[still](docs/demo/chit-merge.png))

**2. An expense arrives after people settled up, but was incurred before.** Device clocks
cannot decide whether it was "inside" the settlement, because device clocks are wrong.
`chit` tracks what each device had seen when it wrote each record, and answers from
that. [ADR-0002](docs/decisions/0002-version-vectors-not-hlc.md),
[ADR-0004](docs/decisions/0004-settlement-causality.md)

**3. Fewest payments to settle a group.** This is NP-hard. `chit` solves it exactly for
up to 12 people and falls back to a greedy plan above that. Every device computes the
identical plan. [ADR-0005](docs/decisions/0005-debt-simplification.md)

**4. Exchange rates fetched at different times on different devices.** If each device
converts with its own rate, identical data shows different balances. The rate is frozen
into the expense when it is written. [ADR-0006](docs/decisions/0006-currency.md)

And three things sync demos usually leave out:

- **An auth boundary enforced by the server**, with no login screen and no account.
  [ADR-0007](docs/decisions/0007-auth-model.md)
- **Reconnect storms**: thirty devices returning at once.
  [ADR-0013](docs/decisions/0013-reconnect-and-presence.md)
- **Browser storage eviction**, surfaced before it loses data, with a recovery path.
  [ADR-0014](docs/decisions/0014-storage-eviction.md)

## How it works

Every write is an immutable record in a grow-only set. Each record carries a version
vector: what its author had seen. Devices exchange the records the other lacks.
Everything shown to a user is a pure function of the set.

Convergence is set union, which is commutative, associative and idempotent by
definition. All the difficulty is in the function that gives the set meaning, and that
function is tested by generating random operations across several simulated devices in
random delivery orders and asserting every device ends byte-identical.

`chit` is deliberately not built on a general-purpose CRDT library. The reasons, and
what that costs, are in [ADR-0001](docs/decisions/0001-record-set-over-crdt-library.md).

More: [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Numbers

| Measurement | Result |
|---|---|
| Sync payload after 30 minutes offline, one write a minute on each of two phones | 18.6 KiB in, 17.7 KiB out (about 0.6 KiB a record) |
| Time for 30 simultaneous reconnects to converge, deployed | 2.3 s median, 2.7 s p95 (20 runs) |
| Storage per 1000 expenses, a quarter of them edited once | 1.8 MiB (WebKit) to 2.2 MiB (Chromium) in IndexedDB; 0.86 MiB as JSON |
| Fold time at 10 000 records | 73 ms (Apple M1 Pro, Node 24) |
| Core size, minified and gzipped | 23.4 KiB (69.8 KiB minified), the whole public API in one bundle |

Method, machine, seeds and every run: [`bench/RESULTS.md`](bench/RESULTS.md), written by `pnpm bench`.
Core size: `pnpm --filter chit-ledger build && pnpm --filter chit-ledger size`.

## Chit, the demo app

The app takes the library's name: **Chit** is the app, `chit` the library, published as
`chit-ledger`. It is a PWA expense splitter built on `chit`: groups, equal, exact and percentage splits,
balances, settling up, multiple currencies. Installable. Works from a cold start with no
network. It exists to prove the core and to be clickable.

It is not trying to replace Splitwise, which is a mature product. The difference is
narrow: Chit treats several devices diverging for a long time as the normal case, and
merges what they did, instead of queueing actions for a server to arbitrate.

The interface is light, with no shadows and two signals that each mean exactly one
thing: terracotta for your next money move, a dark card for what is contested or could
be lost. The rules are in [DESIGN.md](docs/DESIGN.md).

## Limitations

Stated plainly, because a sync library that hides these is not one to trust.

- **Not end-to-end encrypted.** The sync server stores records in plaintext.
- **No accounts, so no account recovery.** Your phone holds your identity. If you lose
  it, anyone in the group can re-invite you and you get back everything that had synced.
  Anything that had not synced and was not exported is gone.
- **Group members are trusted.** Records are not individually signed; the server checks
  who wrote what. Any member can re-invite any member.
- **Removing someone from a group is not supported.**
- **Devices sync through the server.** Two phones with no signal cannot sync directly.
- **History is never compacted.** A group's storage grows for as long as it is used.
- **Devices on different app versions may suggest different settlement plans** until
  someone acts on one.
- **No receipt scanning, bank links, recurring expenses, payments or notifications.**

## Repository

```
packages/chit                 the core
packages/chit-storage-idb     IndexedDB adapter
packages/chit-transport-ws    WebSocket adapter
apps/server                   Cloudflare Worker and Durable Objects
apps/web                      the Chit PWA
bench                         benchmarks
docs/decisions                why everything is the way it is
docs/ARCHITECTURE.md          the system and its invariants
docs/DESIGN.md                the visual system
```

```sh
pnpm install
pnpm test          # includes the convergence property suite
pnpm dev           # app and local server
pnpm bench
```

## Licence

[MIT](LICENSE). Fonts: Bricolage Grotesque and Roboto Flex, SIL Open Font License 1.1.
