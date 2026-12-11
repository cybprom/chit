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

## Amendment 2026-12-11 (second) — Frankfurter first, dated fallback

Where this and the amendment above disagree, this one holds.

**Primary source: Frankfurter** (`https://api.frankfurter.dev/v2/rates?base=EUR`), adopted by
the owner once its terms allowed it. It needs no key. Its code is MIT. Its data is public
reference rates from 112 central banks and other official sources (Frankfurter's count). As
of 2026-12-11 it covers 154 of the 165 codes in our ISO table; the 11 it does not cover are
BOV, CHE, CHW, CLF, COU, MXV, USN, UYI, UYW, VED and XAD. NGN is covered.

- **Terms, as read 2026-12-11** (frankfurter.dev, its licence page and repository):
  - Caching is encouraged ("keep them as long as you like").
  - Commercial use is allowed, and attribution is not required.
  - There are no quotas, only rate limiting against abuse, and no SLA ("fine for production
    use if you cache responses").
  - Frankfurter does not own the rates: a provider's own terms apply to that provider's
    rates.
  - The default rate is a blend, "Frankfurter's own calculation, not an official fixing".
    We use the blend, so per-provider terms do not attach to what we serve.
  - Proxying through our own server is not addressed. Nothing forbids it, and our proxy is
    a cache in front of the public API, which is what the caching guidance asks for.
- **What it returns:** one row per currency, `{ date, base, quote, rate }`, each with its
  own date. The Worker passes the dates through (`dates`), and the app gives the age of the
  rate for the currency picked, not of the whole table.
- **Which central bank each currency comes from.** Frankfurter blends every source that
  publishes a currency. It lists them per currency at `/v2/currency/{code}`, and per rate
  with `expand=providers`. The appendix below records them for our table as of 2026-12-11.
  Example: NGN draws on 19 sources, including the Central Bank of Nigeria (CBN). EUR, as a
  quote, draws on 103, including the ECB.
- **Update times.** Frankfurter's rates "update throughout the day", as each source
  publishes on its own schedule: the ECB around 16:00 CET on working days, the Bank of Japan
  in the Tokyo morning, the Fed's H.10 around noon in New York. Of the 112 sources, 98
  publish daily, 2 weekly, 9 monthly and 1 quarterly; 2 state no cadence. Batch publishers
  can revise a blend up to about a month later. Frankfurter says major currencies "usually
  settle within 1 to 2 business days".

**Fallback: fawazahmed0, by dated URL.** If Frankfurter fails or answers malformed, the Worker
asks fawazahmed0 for today's file by date (UTC), then the previous day's:
`@fawazahmed0/currency-api@YYYY-MM-DD` on jsDelivr, then `YYYY-MM-DD.currency-api.pages.dev`,
for each date in turn. `@latest` is no longer used: jsDelivr serves it with `max-age=604800`,
so a client could be handed a week-old table. The feed updates daily, and the hour is not
documented: at about 08:00 UTC on 2026-12-11 today's file was not yet published on either
host and the previous day's was. That is why the previous day is tried. Its terms are
unchanged from the amendment above: CC0, one maintainer, provenance unstated. It covers 155
of our codes.

**Edge cache.** Whichever source answers, the Worker caches its answer for six hours. The
answer carries `source` (`frankfurter` or `fawazahmed0`) and `date` (the newest day in it).
The app keeps the last table with those dates, as before.

Alternatives that lost:

- **Frankfurter with one provider** (`providers=ECB`), an official fixing rather than a
  blend. The ECB does not publish NGN, and no single provider covers our table. Lost.
- **Keeping fawazahmed0 first.** It covers one more code, but its provenance is unknown,
  and Frankfurter's sources are named and dated. Lost.

### Appendix: Frankfurter's sources per currency (as of 2026-12-11)

From `/v2/providers`, for the codes in our ISO table that Frankfurter covers. A currency with
more than 25 sources lists only the well-known ones; the full list is at the URL given. Keys
are Frankfurter's.

| Currency | Sources | Contributing sources |
|---|---|---|
| AED | 56 | all at `/v2/currency/AED` |
| AFN | 12 | BDI, BIS, CBKKW, CBU, DAB, INFOREURO, LB, NBKR, NBP, NBT, SAMA, UST |
| ALL | 11 | BDI, BIS, BNA, CBKKW, HMRC, INFOREURO, LB, NBM, NBP, SAMA, UST |
| AMD | 18 | BDI, BIS, CBA, CBKKW, CBR, CBU, HMRC, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBRB, NBT, NBU, UST |
| AOA | 9 | BCCCD, BDI, BIS, BNA, CBKKW, HMRC, INFOREURO, NBP, UST |
| ARS | 21 | BCBO, BCP, BCRA, BCV, BDI, BIS, BNA, CBA, CBAR, CBKKW, CBU, ECB, HMRC, INFOREURO, JPC, LB, NBP, NBT, RBM, SAMA, UST |
| AUD | 89 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/AUD` |
| AWG | 7 | BCRA, BDI, BIS, CBVS, HMRC, INFOREURO, NBP |
| AZN | 18 | BDI, BIS, CBAR, CBKKW, CBR, CBU, HMRC, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBT, NBU, TCMB, UST |
| BAM | 12 | BDI, BIS, CBBH, CBKKW, HMRC, HNB, INFOREURO, LB, NBP, NBS, SAMA, UST |
| BBD | 11 | BDI, BIS, BOJA, CBKKW, CBTT, CBVS, HMRC, INFOREURO, JPC, NBP, UST |
| BDT | 18 | BB, BDI, BIS, CBKKW, CBM, CBO, CBR, CBSL, CBU, HMRC, INFOREURO, JPC, LB, NB, NBP, NBU, SAMA, UST |
| BHD | 23 | BAM, BCT, BDI, BIS, CBE, CBIC, CBKKW, CBO, CBR, CBSL, CBU, HMRC, IMF, INFOREURO, JPC, LB, NBKR, NBP, NRB, PMA, SAMA, SBP, UST |
| BIF | 13 | BCCCD, BDI, BIS, BNRRW, BOTA, BRB, CBK, CBKKW, HMRC, INFOREURO, JPC, NBP, UST |
| BMD | 6 | BDI, BNA, CBKKW, HMRC, INFOREURO, UST |
| BND | 15 | BDI, BI, BIS, BNM, BOT, CBKKW, CBM, CBSL, CBU, HMRC, IMF, INFOREURO, NBP, SAMA, UST |
| BOB | 15 | BCBO, BCP, BCRA, BCV, BDI, BIS, BNA, CBKKW, CBR, HMRC, INFOREURO, JPC, LB, NBP, UST |
| BRL | 49 | including ECB, FRED, BOC; all at `/v2/currency/BRL` |
| BSD | 9 | BDI, BIS, BNA, BOJA, CBKKW, HMRC, INFOREURO, NBP, UST |
| BTN | 6 | BDI, BIS, CBKKW, HMRC, INFOREURO, JPC |
| BWP | 14 | BDI, BIS, BM, BNA, BOB, BOTA, CBKKW, HMRC, IMF, INFOREURO, NBP, RBM, SARB, UST |
| BYN | 21 | BCBO, BDI, BIS, CBA, CBAR, CBR, CBU, HMRC, INFOREURO, LB, NB, NBG, NBK, NBKR, NBM, NBP, NBRB, NBS, NBT, NBU, UST |
| BZD | 8 | BDI, BIS, BOJA, CBKKW, HMRC, INFOREURO, NBP, UST |
| CAD | 94 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/CAD` |
| CDF | 9 | BCCCD, BDI, BIS, BNA, CBKKW, HMRC, INFOREURO, NBP, UST |
| CHF | 93 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/CHF` |
| CLP | 20 | BCBO, BCCH, BCP, BCRA, BCU, BCV, BDI, BIS, CBAR, CBKKW, HMRC, IMF, INFOREURO, JPC, LB, NBP, NBT, NBU, SAMA, UST |
| CNY | 87 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/CNY` |
| COP | 18 | BANREP, BCBO, BCP, BCRA, BCU, BCV, BDI, BIS, CBKKW, HMRC, IMF, INFOREURO, JPC, LB, NBP, NBT, SAMA, UST |
| CRC | 10 | BCBO, BCCR, BDI, BIS, BNA, CBKKW, HMRC, INFOREURO, NBP, UST |
| CUP | 12 | BCC, BDI, BNA, CBKKW, CBR, CBU, HMRC, INFOREURO, JPC, NBP, SAMA, UST |
| CVE | 9 | BDI, BDP, BIS, BNA, CBKKW, HMRC, INFOREURO, NBP, UST |
| CZK | 43 | including ECB, BOE; all at `/v2/currency/CZK` |
| DJF | 11 | BDI, BFM, BIS, CBKKW, HMRC, INFOREURO, LB, NBE, NBP, SAMA, UST |
| DKK | 78 | including ECB, FRED, BOE; all at `/v2/currency/DKK` |
| DOP | 12 | BCBO, BCV, BDI, BIS, BOJA, CBKKW, HMRC, INFOREURO, JPC, NBP, NBU, UST |
| DZD | 21 | BAM, BCBO, BCT, BDI, BIS, BOA, BOTA, CBKKW, CBR, CBU, ECB, HMRC, IMF, INFOREURO, JPC, LB, NBP, NBT, NBU, SAMA, UST |
| EGP | 30 | all at `/v2/currency/EGP` |
| ERN | 7 | BDI, BIS, CBKKW, HMRC, INFOREURO, NBP, UST |
| ETB | 15 | BDI, BIS, BNA, CBKKW, CBO, CBR, HMRC, INFOREURO, JPC, LB, NBE, NBP, RBM, SAMA, UST |
| EUR | 103 | including ECB, FRED, BOE, BOJ, RBA, BOC; all at `/v2/currency/EUR` |
| FJD | 11 | BDI, BIS, CBKKW, CBS, HMRC, INFOREURO, JPC, NBP, NRBT, RBF, UST |
| FKP | 2 | BDI, INFOREURO |
| GBP | 104 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/GBP` |
| GEL | 18 | BDI, BIS, CBA, CBAR, CBKKW, CBR, CBU, HMRC, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBT, NBU, UST |
| GHS | 12 | BDI, BIS, BOG, CBG, CBKKW, CBSL, HMRC, INFOREURO, JPC, NBP, NBU, UST |
| GIP | 5 | BAM, BDI, BOJA, INFOREURO, NBP |
| GMD | 9 | BDI, BIS, BOG, CBG, CBKKW, HMRC, INFOREURO, NBP, UST |
| GNF | 10 | BDI, BIS, CBG, CBKKW, HMRC, INFOREURO, LB, NBP, SAMA, UST |
| GTQ | 8 | BDI, BIS, CBKKW, HMRC, INFOREURO, JPC, NBP, UST |
| GYD | 11 | BDI, BIS, BOJA, CBKKW, CBTT, CBVS, HMRC, INFOREURO, JPC, NBP, UST |
| HKD | 62 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/HKD` |
| HNL | 7 | BDI, BIS, CBKKW, HMRC, INFOREURO, NBP, UST |
| HTG | 8 | BCBO, BDI, BIS, CBKKW, HMRC, INFOREURO, NBP, UST |
| HUF | 40 | including ECB, BOE; all at `/v2/currency/HUF` |
| IDR | 43 | including ECB, RBA, BOC; all at `/v2/currency/IDR` |
| ILS | 35 | including ECB, BOE; all at `/v2/currency/ILS` |
| INR | 68 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/INR` |
| IQD | 15 | BDI, BIS, BNA, BOTA, CBI, CBKKW, CBU, HMRC, INFOREURO, JPC, LB, NBP, NBT, NBU, UST |
| IRR | 22 | BDI, BIS, BOTA, CBA, CBAR, CBKKW, CBR, CBSL, CBU, DAB, IMF, INFOREURO, JPC, LB, NBG, NBK, NBKR, NBP, NBRB, NBT, NBU, UST |
| ISK | 27 | including ECB; all at `/v2/currency/ISK` |
| JMD | 12 | BDI, BIS, BNA, BOJA, CBKKW, CBTT, HMRC, INFOREURO, JPC, NBP, SBI, UST |
| JOD | 19 | BAM, BDI, BIS, BOI, CBE, CBI, CBKKW, CBO, CBSL, CBU, HMRC, INFOREURO, JPC, LB, NBP, NBT, PMA, SAMA, UST |
| JPY | 101 | including ECB, FRED, BOE, BOJ, RBA, BOC; all at `/v2/currency/JPY` |
| KES | 21 | BDI, BIS, BNA, BNRRW, BOTA, BRB, CBK, CBKKW, CBM, CBO, CBSL, HMRC, INFOREURO, JPC, LB, NBE, NBP, RBM, SAMA, SARB, UST |
| KGS | 19 | BDI, BIS, CBA, CBAR, CBKKW, CBR, CBU, HMRC, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBRB, NBT, NBU, UST |
| KHR | 11 | BDI, BIS, BNM, CBKKW, CBM, CBU, HMRC, INFOREURO, NBC, NBP, UST |
| KMF | 7 | BDI, BIS, CBKKW, HMRC, INFOREURO, NBP, UST |
| KPW | 7 | BDI, BOM, CBKKW, INFOREURO, JPC, NBU, RBM |
| KRW | 56 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/KRW` |
| KWD | 47 | all at `/v2/currency/KWD` |
| KYD | 6 | BDI, BIS, BOJA, HMRC, INFOREURO, UST |
| KZT | 23 | BDI, BIS, BNA, BOM, CBA, CBAR, CBKKW, CBR, CBU, HMRC, IMF, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBRB, NBT, NBU, TCMB, UST |
| LAK | 11 | BDI, BI, BIS, CBKKW, CBM, CBU, HMRC, INFOREURO, NBC, NBP, UST |
| LBP | 20 | BDI, BDL, BIS, BNA, BOI, CBA, CBAR, CBKKW, CBO, CBU, HMRC, INFOREURO, JPC, LB, NBP, NBT, NBU, PMA, SAMA, UST |
| LKR | 19 | BB, BDI, BIS, BNA, CBG, CBKKW, CBM, CBO, CBSL, FRED, HMRC, IMF, INFOREURO, JPC, LB, NBP, RBM, SAMA, UST |
| LRD | 8 | BDI, BIS, CBKKW, CBLLR, HMRC, INFOREURO, NBP, UST |
| LSL | 8 | BDI, BIS, BNA, CBKKW, HMRC, INFOREURO, NBP, UST |
| LYD | 14 | BAM, BCT, BDI, BIS, BOA, CBKKW, CBU, HMRC, INFOREURO, LB, NBP, NBU, SAMA, UST |
| MAD | 19 | BAM, BCT, BDI, BIS, BNA, BOA, CBKKW, CBO, CBU, ECB, HMRC, INFOREURO, JPC, LB, NBP, NBU, RB, SAMA, UST |
| MDL | 20 | BDI, BIS, BNR, CBA, CBAR, CBKKW, CBR, CBU, HMRC, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBRB, NBT, NBU, UST |
| MGA | 12 | BDI, BFM, BIS, CBKKW, HMRC, INFOREURO, JPC, LB, NBP, RBM, SAMA, UST |
| MKD | 10 | BDI, BIS, HMRC, INFOREURO, LB, NBM, NBP, NBRM, NBS, UST |
| MMK | 16 | BDI, BIS, BNM, CBKKW, CBM, CBR, CBSL, CBU, HMRC, INFOREURO, JPC, NB, NBC, NBP, SAMA, UST |
| MNT | 16 | BDI, BIS, BOM, CBKKW, CBR, CBU, HMRC, INFOREURO, JPC, LB, NBK, NBKR, NBP, NBT, NBU, UST |
| MOP | 12 | AMCM, BDI, BDP, BIS, CBKKW, CBSL, CFETS, HMRC, INFOREURO, JPC, NBP, UST |
| MRU | 8 | BAM, BCT, BDI, CBKKW, HMRC, INFOREURO, NBP, UST |
| MUR | 14 | BDI, BFM, BIS, BM, BOMU, CBKKW, CBSL, HMRC, IMF, INFOREURO, JPC, NBP, SAMA, UST |
| MVR | 9 | BDI, BIS, CBKKW, CBSL, HMRC, INFOREURO, MMA, NBP, UST |
| MWK | 12 | BDI, BIS, BM, BOTA, CBKKW, HMRC, INFOREURO, JPC, NBP, RBM, SARB, UST |
| MXN | 37 | including ECB, FRED, BOC; all at `/v2/currency/MXN` |
| MYR | 50 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/MYR` |
| MZN | 11 | BDI, BIS, BM, BNA, CBKKW, HMRC, INFOREURO, LB, NBP, RBM, UST |
| NAD | 8 | BDI, BIS, BNA, BOTA, CBKKW, INFOREURO, NBP, UST |
| NGN | 19 | BDI, BIS, BNA, BOG, BOTA, CBG, CBKKW, CBN, CBR, CBSL, HMRC, INFOREURO, JPC, NBC, NBP, NBT, SAMA, SBI, UST |
| NIO | 9 | BCRA, BCV, BDI, BIS, CBKKW, HMRC, INFOREURO, NBP, UST |
| NOK | 76 | including ECB, FRED, BOE, BOC; all at `/v2/currency/NOK` |
| NPR | 15 | BDI, BIS, BNM, BOM, CBKKW, CBM, CBSL, HMRC, IMF, INFOREURO, JPC, NBP, NBT, NRB, UST |
| NZD | 63 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/NZD` |
| OMR | 23 | BAM, BCT, BDI, BIS, CBE, CBI, CBKKW, CBO, CBR, CBSL, CBU, HMRC, IMF, INFOREURO, JPC, NBK, NBKR, NBP, NBT, NRB, SAMA, SBP, UST |
| PAB | 8 | BCBO, BDI, BIS, CBKKW, HMRC, INFOREURO, LB, NBP |
| PEN | 18 | BCBO, BCP, BCRA, BCU, BCV, BDI, BIS, BNA, BOC, CBKKW, HMRC, IMF, INFOREURO, JPC, LB, NBP, NBU, UST |
| PGK | 11 | BDI, BI, BIS, CBKKW, CBSL, HMRC, INFOREURO, JPC, NBP, RBA, UST |
| PHP | 37 | including ECB, RBA; all at `/v2/currency/PHP` |
| PKR | 28 | all at `/v2/currency/PKR` |
| PLN | 40 | including ECB, BOE, BOC; all at `/v2/currency/PLN` |
| PYG | 11 | BCBO, BCP, BCRA, BCU, BDI, BIS, CBKKW, HMRC, INFOREURO, NBP, UST |
| QAR | 31 | all at `/v2/currency/QAR` |
| RON | 32 | including ECB, BOE; all at `/v2/currency/RON` |
| RSD | 23 | BCRA, BDI, BIS, BNR, CBAR, CBBH, CBKKW, CBM, CBR, CBU, HMRC, INFOREURO, JPC, LB, MNB, NBG, NBM, NBP, NBRM, NBS, NBT, NBU, UST |
| RUB | 46 | including ECB, BOC; all at `/v2/currency/RUB` |
| RWF | 13 | BCCCD, BDI, BIS, BNRRW, BOTA, BRB, CBK, CBKKW, HMRC, INFOREURO, NBC, NBP, UST |
| SAR | 54 | including BOE, BOC; all at `/v2/currency/SAR` |
| SBD | 9 | BDI, BIS, CBKKW, CBSL, HMRC, INFOREURO, JPC, NBP, UST |
| SCR | 10 | BDI, BIS, CBKKW, CBSL, CBSSC, HMRC, INFOREURO, JPC, NBP, UST |
| SDG | 9 | BDI, BIS, BNA, CBKKW, CBU, HMRC, INFOREURO, NBP, UST |
| SEK | 80 | including ECB, FRED, BOE, BOC; all at `/v2/currency/SEK` |
| SGD | 63 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/SGD` |
| SHP | 2 | BDI, INFOREURO |
| SLE | 8 | BDI, BIS, BOG, CBG, HMRC, INFOREURO, NBP, UST |
| SOS | 7 | BDI, CBKKW, HMRC, INFOREURO, NBP, SAMA, UST |
| SRD | 9 | BDI, BIS, CBKKW, CBVS, HMRC, INFOREURO, NBP, SBI, UST |
| SSP | 5 | BDI, BIS, INFOREURO, NBP, UST |
| STN | 5 | BDI, BNA, INFOREURO, NBP, UST |
| SVC | 7 | BDI, BIS, CBKKW, HMRC, INFOREURO, NBP, UST |
| SYP | 13 | BDI, BIS, CBA, CBKKW, CBO, CBU, INFOREURO, JPC, LB, NBP, NBT, NBU, UST |
| SZL | 8 | BDI, BIS, BM, CBKKW, HMRC, INFOREURO, NBP, UST |
| THB | 50 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/THB` |
| TJS | 17 | BDI, BIS, CBA, CBAR, CBR, CBU, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBT, NBU, SAMA, UST |
| TMT | 16 | BDI, BIS, CBA, CBAR, CBR, CBU, HMRC, INFOREURO, LB, NBG, NBKR, NBM, NBP, NBT, NBU, UST |
| TND | 19 | BAM, BCBO, BCT, BDI, BIS, BOA, CBKKW, CBO, CBU, HMRC, IMF, INFOREURO, JPC, LB, NBP, NBT, NBU, SAMA, UST |
| TOP | 8 | BDI, BIS, HMRC, INFOREURO, JPC, NBP, NRBT, UST |
| TRY | 51 | including ECB, BOE, BOC; all at `/v2/currency/TRY` |
| TTD | 13 | BCV, BDI, BIS, BNA, BOJA, CBTT, CBVS, HMRC, IMF, INFOREURO, JPC, NBP, UST |
| TWD | 35 | including ECB, FRED, BOE, RBA, BOC; all at `/v2/currency/TWD` |
| TZS | 19 | BCCCD, BDI, BIS, BM, BNA, BNRRW, BOTA, BRB, CBK, CBKKW, CBO, HMRC, INFOREURO, JPC, LB, NBP, RBM, SAMA, UST |
| UAH | 23 | BDI, BIS, BNA, BNR, BOM, CBA, CBAR, CBKKW, CBR, CBU, HMRC, INFOREURO, LB, MNB, NBG, NBK, NBKR, NBM, NBP, NBRB, NBT, NBU, UST |
| UGX | 13 | BCCCD, BDI, BIS, BNRRW, BOTA, BRB, CBK, CBKKW, HMRC, INFOREURO, NBP, SAMA, UST |
| USD | 111 | including ECB, FRED, BOE, BOJ, RBA, BOC; all at `/v2/currency/USD` |
| UYU | 15 | BCBO, BCP, BCRA, BCU, BCV, BDI, BIS, CBKKW, CBU, HMRC, IMF, INFOREURO, LB, NBP, UST |
| UZS | 18 | BDI, BIS, CBA, CBAR, CBKKW, CBR, CBU, HMRC, INFOREURO, LB, NBG, NBK, NBKR, NBM, NBP, NBT, NBU, UST |
| VES | 12 | BCBO, BCV, BDI, BIS, BNA, CBU, HMRC, INFOREURO, JPC, LB, NBP, UST |
| VND | 31 | including RBA, BOC; all at `/v2/currency/VND` |
| VUV | 8 | BDI, BIS, HMRC, INFOREURO, JPC, NBP, RBV, UST |
| WST | 10 | BDI, BIS, CBKKW, CBS, HMRC, INFOREURO, JPC, NBP, NRBT, UST |
| XAF | 10 | BCCCD, BDI, BIS, BNA, HMRC, INFOREURO, LB, NBP, SAMA, UST |
| XCD | 9 | BDI, BIS, BOJA, CBVS, HMRC, INFOREURO, JPC, NBP, UST |
| XCG | 5 | BDI, CBVS, INFOREURO, NBP, UST |
| XOF | 15 | BAM, BCEAO, BDI, BIS, BOG, CBG, CBN, HMRC, INFOREURO, JPC, LB, NBP, NBU, SAMA, UST |
| XPF | 5 | BDI, HMRC, INFOREURO, JPC, NBP |
| YER | 11 | BDI, BIS, CBKKW, CBO, CBU, HMRC, INFOREURO, LB, NBP, SAMA, UST |
| ZAR | 63 | including ECB, FRED, BOE, BOC; all at `/v2/currency/ZAR` |
| ZMW | 15 | BCCCD, BDI, BIS, BM, BOTA, BOZ, CBKKW, CBSL, HMRC, INFOREURO, JPC, NBP, RBM, SARB, UST |
| ZWG | 5 | BDI, HMRC, INFOREURO, NBP, UST |

| Key | Source | Publishes |
|---|---|---|
| AMCM | Autoridade Monetária de Macau | daily |
| BAM | Bank Al-Maghrib | daily |
| BANREP | Banco de la República | daily |
| BB | Bangladesh Bank | daily |
| BCBO | Banco Central de Bolivia | daily |
| BCC | Banco Central de Cuba | daily |
| BCCCD | Banque Centrale du Congo | daily |
| BCCH | Banco Central de Chile | daily |
| BCCR | Banco Central de Costa Rica | daily |
| BCEAO | Banque Centrale des Etats de l'Afrique de l'Ouest | daily |
| BCP | Banco Central del Paraguay | daily |
| BCRA | Banco Central de la República Argentina | daily |
| BCT | Banque Centrale de Tunisie | daily |
| BCU | Banco Central del Uruguay | daily |
| BCV | Banco Central de Venezuela | daily |
| BDI | Banca d'Italia | daily |
| BDL | Banque du Liban | daily |
| BDP | Banco de Portugal | not stated |
| BFM | Banky Foiben'i Madagasikara | daily |
| BI | Bank Indonesia | daily |
| BIS | Bank for International Settlements | monthly |
| BM | Banco de Mocambique | daily |
| BNA | Banco Nacional de Angola | daily |
| BNM | Bank Negara Malaysia | daily |
| BNR | Banca Națională a României | daily |
| BNRRW | Banque Nationale du Rwanda | daily |
| BOA | Bank of Algeria | monthly |
| BOB | Bank of Botswana | daily |
| BOC | Bank of Canada | daily |
| BOE | Bank of England | daily |
| BOG | Bank of Ghana | daily |
| BOI | Bank of Israel | daily |
| BOJ | Bank of Japan | daily |
| BOJA | Bank of Jamaica | daily |
| BOM | Bank of Mongolia | monthly |
| BOMU | Bank of Mauritius | daily |
| BOT | Bank of Thailand | daily |
| BOTA | Bank of Tanzania | daily |
| BOZ | Bank of Zambia | daily |
| BRB | Banque de la Republique du Burundi | daily |
| CBA | Central Bank of Armenia | daily |
| CBAR | Central Bank of the Republic of Azerbaijan | daily |
| CBBH | Central Bank of Bosnia and Herzegovina | daily |
| CBE | Central Bank of Egypt | daily |
| CBG | Central Bank of The Gambia | daily |
| CBI | Central Bank of Iraq | daily |
| CBIC | Central Board of Indirect Taxes and Customs | monthly |
| CBK | Central Bank of Kenya | daily |
| CBKKW | Central Bank of Kuwait | daily |
| CBLLR | Central Bank of Liberia | daily |
| CBM | Central Bank of Myanmar | daily |
| CBN | Central Bank of Nigeria | daily |
| CBO | Central Bank of Oman | daily |
| CBR | Central Bank of Russia | daily |
| CBS | Central Bank of Samoa | daily |
| CBSL | Central Bank of Sri Lanka | daily |
| CBSSC | Central Bank of Seychelles | daily |
| CBTT | Central Bank of Trinidad and Tobago | daily |
| CBU | Central Bank of Uzbekistan | daily |
| CBVS | Centrale Bank van Suriname | daily |
| CFETS | China Foreign Exchange Trade System | daily |
| DAB | Da Afghanistan Bank | daily |
| ECB | European Central Bank | daily |
| FRED | Federal Reserve Bank of St. Louis | weekly |
| HMRC | HM Revenue & Customs | monthly |
| HNB | Hrvatska Narodna Banka | daily |
| IMF | International Monetary Fund | daily |
| INFOREURO | European Commission | monthly |
| JPC | Japan Customs | weekly |
| LB | Lietuvos Bankas | daily |
| MMA | Maldives Monetary Authority | daily |
| MNB | Magyar Nemzeti Bank | daily |
| NB | Norges Bank | daily |
| NBC | National Bank of Cambodia | daily |
| NBE | National Bank of Ethiopia | daily |
| NBG | National Bank of Georgia | daily |
| NBK | National Bank of Kazakhstan | daily |
| NBKR | National Bank of the Kyrgyz Republic | daily |
| NBM | National Bank of Moldova | daily |
| NBP | Narodowy Bank Polski | daily |
| NBRB | Natsyyanalny Bank Respubliki Belarus | daily |
| NBRM | Narodna Banka na Republika Severna Makedonija | daily |
| NBS | Narodna banka Srbije | daily |
| NBT | National Bank of Tajikistan | daily |
| NBU | Natsionalnyi Bank Ukrainy | daily |
| NRB | Nepal Rastra Bank | daily |
| NRBT | National Reserve Bank of Tonga | daily |
| PMA | Palestine Monetary Authority | daily |
| RB | Sveriges Riksbank | daily |
| RBA | Reserve Bank of Australia | daily |
| RBF | Reserve Bank of Fiji | daily |
| RBM | Reserve Bank of Malawi | daily |
| RBV | Reserve Bank of Vanuatu | daily |
| SAMA | Saudi Central Bank | daily |
| SARB | South African Reserve Bank | daily |
| SBI | Seðlabanki Íslands | daily |
| SBP | State Bank of Pakistan | monthly |
| TCMB | Türkiye Cumhuriyet Merkez Bankası | daily |
| UST | U.S. Department of the Treasury | quarterly |
