# 0006 — Group currency; rate frozen into the expense version

**Status:** Accepted, amended 2026-11-25 (see the Amendment at the end)
**Date:** 2026-11-14

## Context

An expense in one currency, a group in another, rates fetched at different moments on
different devices. If each device converts with whatever rate it last fetched, two
devices holding identical records show different balances. That is divergence by another
name.

The design settles part of this: a group has one currency ("EVERYTHING IN € EUR", screen
19; "currency belongs to a group, not a person", screen 22). An expense can still be
entered in another currency (the tappable glyph on screen 01).

## Options

**A. Resolve at read time.** Each device converts using its own latest rate. Diverges.

**B. Shared rate table in the ledger.** Rates are records; conversion looks up the rate
for the expense date. Converges, but needs a rule for which of several concurrent rate
records wins, and an edited rate silently changes old expenses.

**C. Freeze the rate into the expense version.** The author's device attaches the rate it
used. The rate is part of the atomic money group (ADR-0003).

**D. No conversion.** Per-currency balances only. Converges trivially. Contradicts the
design, which shows one figure per person.

## Decision

**C.**

- Every expense version whose currency differs from the group's carries a rate.
- The rate is a ratio of two integers. Conversion is integer arithmetic with
  round-half-even, using BigInt. No floats (ARCHITECTURE I7).
- Shares are stored in the expense's own currency and sum exactly to its amount. Each
  share is converted, and the rounding remainder is allocated deterministically so
  converted shares sum exactly to the converted amount.
- Fetched rates live in a local cache outside the ledger. They are a convenience for
  filling in the field, not shared state.
- No rate available offline: use the cached rate of any age; if there is none, the user
  types one. An expense is never saved without a rate.
- Changing a rate is an edit to the expense, with all that implies: visible in history,
  conflict-detected like any other money edit.
- Minor-unit exponents come from a fixed ISO 4217 table shipped in the core.
- Payments are always in the group currency.

A loses on convergence. B loses because it adds a second conflict domain for no gain and
lets one write alter many expenses. D loses to the design.

## Consequences

- Balances converge because rates are data.
- The rate used may be stale. The person who paid can correct it. This is honest: at a
  dinner table with no signal, nobody knows the true rate.
- Two people cannot disagree about a rate invisibly.
- Hermes must support BigInt. To be verified before the currency work.

## Amendment 2026-11-25 — the rate as built

"A ratio of two integers" did not say a ratio of what. As built:

- **The rate is in minor units and names its target.** `money.rate` =
  `{ to, numerator, denominator }`: `amountMinor` of the expense's currency is
  `amountMinor × numerator ÷ denominator` minor units of `to`. The writer turns the rate
  a person reads ("1 CHF = 1.0654 EUR") into this form once, through the ISO 4217
  table, and reduces it to lowest terms, so one rate has one spelling.
  Rejected: a rate between major units, converted through the table in the fold. Then
  the table is fold input, and two app versions whose tables differ (a code withdrawn,
  an exponent changed) compute different balances from identical records. In minor
  units the fold never reads the table; it serves writers and screens only.
  `to` is there because the group's currency is last-writer state (`group.meta`): a rate
  written against EUR must not be applied once the group says GBP.
- **The fold reads a rate strictly.** Exactly those three fields; `to` a name other than
  the expense's own currency; numerator and denominator safe integers of at least 1.
  Anything else and the money is unreadable, so the version is stored and ignored (I11).
- **What counts.** Money in the group's currency counts at face value; a rate it carries
  is not applied, since the amount already needs no conversion. Money in another
  currency counts only if its rate's `to` is the group's currency, converted; otherwise
  it is uncounted (`foreign-currency`), as is one whose converted amount is not a safe
  integer.
- **Conversion.** The amount is converted with BigInt, to the nearest minor unit, ties
  to even. Payers and shares are then each converted by largest remainder over that
  total: rounded down, the units left over to the largest fractions, ties counted from
  the member at index `seq mod n`, where `seq` is that of the version that wrote the
  money shown, as the split's rotation was. Among agreeing current changes that is the
  lowest dot; while money is contested, the interim value's version. Otherwise the
  lowest id would take every tied unit. The view carries it as `rotation`. Both sum exactly to the converted amount, so I6 and I8 hold after conversion
  and pairwise still adds up to net (ADR-0016). An expense worth less than half a minor
  unit converts to zero and counts nothing.
  Rejected: rounding each share half-even on its own and patching the sum. It needs a
  second rule for where the patch goes; largest remainder is already the split rule.
- **Not stored.** Converted amounts are derived by the fold on every read, never
  written: a stored conversion would be a second copy of the rate that could disagree.

`Replica.addExpense` and `editExpense` take an optional `currency` and a `rate` in major
units, and refuse another currency without a rate, the group's currency with one, and a
code outside the table. An edit giving the same rate in other terms keeps the money as
it was; any other rate is a money edit.

## Revisit if

- BigInt is unavailable on a target runtime. Fallback: bounded integer ratio with a
  documented maximum amount.
- Users want a group-wide rate ("we all changed money at 1 650"). That is option B for a
  specific pair, added as an explicit record type.

## Amendment 2026-12-11 — where suggested rates come from

**Source.** `fawazahmed0/exchange-api`, chosen by coverage (owner, 2026-12-11). ECB-based feeds
leave out the naira, and NGN is required. This feed has 200+ currencies, needs no key, has no
rate limits, updates daily and is CC0, so proxying it, caching it and passing it to clients
are all allowed, with no attribution. **Known limits, recorded as agreed:** it has one
maintainer, and its README does not say where the rates come from. It asks clients to fall
back from `cdn.jsdelivr.net` to `currency-api.pages.dev`, and the Worker does that.

- **Proxied through the Worker** (`GET /rates/:code`). The Worker returns the code's table
  filtered to the ISO table, as decimal strings to six significant digits, with the feed's
  date, and caches it at the edge for six hours. Clients never call the feed themselves.
- **Cached on the phone with its age.** The last table for the group's currency is kept in
  storage meta. Offline, the cached table of any age is used. With none, the person types
  the rate before anything saves.
- **A suggestion, never a fact** (owner, 2026-12-11). The rate fills a field the person can
  change, and the screen says how old it is ("today's rate", "the rate from 3 days ago"),
  by the feed's own date.
- **One table per group currency.** "1 CHF = x EUR" is read by inverting the EUR table,
  exactly, then rounding to six significant digits. A stored rate therefore always reads
  back exactly (`rateText`), and saving an edit with the rate shown changes nothing.

Alternatives that lost:

- **ExchangeRate-API's open endpoint.** A better-known provider. But its terms forbid
  redistribution and "any product or service that offers programmatic or automatic access
  to exchange rate data", which a Worker endpoint arguably is, and they require a visible
  attribution link the design does not have. Lost.
- **Fetching the feed from the phone directly.** No Worker code. But each phone would then
  depend on two third-party hosts and their fallback rules, with no edge cache, and a
  change of source would need an app update. Lost.
- **A table per expense currency** (base CHF for a CHF expense). Fresher for that pair, but
  offline it covers only the currencies already fetched, where the group currency's one
  table covers them all. Lost.

Revisit if the feed stops updating, or if its provenance becomes a problem for anyone
relying on a suggested rate. The Worker is the only place that names the source.
