# chit-ledger

A local-first ledger for money shared between people. Plain TypeScript, no framework, no
DOM, no runtime dependencies. It runs in browsers, in Node 22 and later, and unmodified in
React Native's Hermes.

Each device keeps every write as an immutable record and syncs the records the other side
lacks. Balances, the settlement plan and anything that conflicted are a pure function of
those records, so devices that hold the same records show the same numbers.

```sh
npm install chit-ledger
```

[![Two phones on the Chit demo app: an expense on one rolls both balances, eleven debts become four payments, one of two versions is chosen, and a payment is settled](https://raw.githubusercontent.com/cybprom/chit/main/docs/demo/chit-demo.png)](https://github.com/user-attachments/assets/42fa96b1-778d-4afb-8cfc-5b79f5616798)

*The demo app, built on this package: 40 seconds on two phones. Click the still to play it.*

## Three peers in one process

[`examples/three-peers.ts`](https://github.com/cybprom/chit/blob/main/packages/chit/examples/three-peers.ts)
ships with the package. Ada creates a group and invites Tobi and Inés, and each joins on
their own device. Then they all go offline. Tobi changes the boat ticket, Inés removes it,
and Ada adds dinner. When they reconnect, all three hold the same view, and the boat ticket
is waiting for someone to decide. It runs in memory on a clock that moves only when told,
so the output is the same every time:

```sh
cp node_modules/chit-ledger/examples/three-peers.ts .
node three-peers.ts
```

```
Offline, each phone has its own picture:
  Ada   Ada 108.33, Inés -54.16, Tobi -54.17
  Tobi  Ada 100.00, Inés -50.00, Tobi -50.00
  Inés  Ada 0.00, Inés 0.00, Tobi 0.00
Back online:
  Ada   Ada 108.33, Inés -54.16, Tobi -54.17  (1 needs a decision)
  Tobi  Ada 108.33, Inés -54.16, Tobi -54.17  (1 needs a decision)
  Inés  Ada 108.33, Inés -54.16, Tobi -54.17  (1 needs a decision)
All three hold the same view.
```

Node runs a `.ts` file directly from 22.18 on. On an earlier 22, add
`--experimental-strip-types`.

Until someone decides, the boat ticket counts at its value from before the conflict,
120.00, on every device. Then `resolveExpense` records the decision.

## What you provide

The core reaches the outside world through four interfaces, so a platform is a matter of
adapters:

| Interface | Does | In this package |
|---|---|---|
| `StorageAdapter` | appends and loads records, holds a few keys | `MemoryStorage` |
| `TransportAdapter` | text frames to and from the relay | `MemoryHub` (`transport()` to sync, `joins()` to redeem an invite) |
| `Signer` | a device's public key and signatures | `MemorySigner` (not a real signature) |
| `Runtime` | time, random bytes, timers | `ManualRuntime` (a clock you move) |

The memory adapters are for tests and examples. The repository has an IndexedDB adapter, a
WebSocket transport and the Cloudflare relay the demo app uses.

## Read more

- [Why records and not a CRDT library](https://github.com/cybprom/chit/blob/main/docs/decisions/0001-record-set-over-crdt-library.md)
- [How an edit and a removal of the same expense merge](https://github.com/cybprom/chit/blob/main/docs/decisions/0016-expense-merge-rules.md)
- [The adapter interfaces](https://github.com/cybprom/chit/blob/main/docs/decisions/0010-adapter-interfaces.md)
- [Architecture and invariants](https://github.com/cybprom/chit/blob/main/docs/ARCHITECTURE.md)

[MIT licence](https://github.com/cybprom/chit/blob/main/LICENSE).
