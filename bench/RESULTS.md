# Benchmarks

Written by `pnpm bench` (`bench/run.ts`); every number below is from that run unless it says
otherwise. Report what was measured: nothing here is tuned for the number.

- **Machine:** Apple M1 Pro ×8, 16 GB, node v24.6.0 darwin-arm64
- **Commit:** 9f7161b
- **Run:** 2026-12-20 09:38 UTC
- **Browsers:** chromium: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.8154.6 Safari/537.36`; webkit: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15`

## Sync payload after N minutes offline

`bench/payload.ts`. Two phones of two members share a group through the core's in-memory relay
(`MemoryHub`: the same session protocol as the server, without the authentication frames) on a
manual clock. Phone A goes offline; both write 1 record a minute each, three in
four a new expense and one in four an edit of an earlier one of their own; then A reconnects.
Counted by the `Metrics` hooks on A: frames, bytes and records each way until both hold the
same set. Seed 20261220.

| offline | written by A / B | in: frames, bytes, records | out: frames, bytes, records | bytes a record, in / out |
|---|---|---|---|---|
| 5 min | 5 / 5 | 4, 3.3 KiB, 5 | 3, 3.2 KiB, 5 | 685 / 653 |
| 30 min | 30 / 30 | 4, 18.6 KiB, 30 | 3, 17.7 KiB, 30 | 635 / 603 |
| 120 min | 120 / 120 | 4, 73.8 KiB, 120 | 3, 69.5 KiB, 120 | 630 / 593 |

## Storage per 1000 expenses

`bench/storage.ts`. The built app on a persistent browser profile, offline, 1000
expenses added through the dev hook (four members, equal split) and one in 4 of
them edited once. Measured before and after the writes: `navigator.storage.estimate()` and the
IndexedDB folder on disk. After: the stored rows (record and index fields) and the raw records,
each as JSON.

| browser | records | estimate | IndexedDB on disk | rows as JSON | records as JSON | on disk a record |
|---|---|---|---|---|---|---|
| chromium | 1256 | 2.16 MiB | 2.16 MiB | 1.00 MiB | 0.86 MiB | 1806 B |
| webkit | 1256 | 1.12 MiB | 1.77 MiB | 1.00 MiB | 0.86 MiB | 1477 B |

## Fold time at 1k and 10k records

`bench/fold.ts`: the seeded workload the convergence suite uses, folded in full; median of 21
runs at 1k, 7 at 10k, after three warm-ups. Also simplification at the exact limit (ADR-0005).

```
machine Apple M1 Pro, node v24.6.0 darwin-arm64
workload 'steady', seed 20261120, 4 peers, commit 9f7161b

records  expenses  most versions  fold ms (median)  records JSON bytes  bytes/record  view JSON bytes
   1000      559             7              9.5             407685          408          782642
  10000     5501            28             73.2            4060314          406         7570393

simplify at 12 non-zero positions (budget 50 ms)
shape        transfers  ms (median)
one part             11          0.23
six pairs             6          0.05
mixed                 8          0.02
```

## Fold time with one expense of many versions

`bench/versions.ts`. One phone adds an expense and edits it, one edit at a time, until it has N
versions; the whole set is folded. Median of 5 after one warm-up. The fold is
quadratic to cubic in versions per expense (ADR-0016), and every write refolds the group.

| versions | records | fold | records as JSON |
|---|---|---|---|
| 50 | 54 | 1.5 ms | 27.0 KiB |
| 100 | 104 | 7.7 ms | 52.9 KiB |
| 200 | 204 | 49.5 ms | 105.0 KiB |
| 400 | 404 | 350.2 ms | 209.3 KiB |
| 500 | 504 | 662.2 ms | 261.5 KiB |

Two runs on the same machine differed by up to a fifth at 400 versions (288 and 350 ms), so read
these to one significant figure. Baseline, 2026-11-17, the dev laptop, best of three in vitest:
2.0, 8.6, 53.7 and 375.8 ms at 50, 100, 200 and 400 versions.

## Convergence for 30 simultaneous reconnects

`bench/storm.ts` (ADR-0013): 30 phones join one group, go offline, write 60 expenses each, then
connect at random moments within one second; time until every phone holds every record written
before the storm. A 31st phone stays live and writes every 250 ms. Each phone is a worker thread
with its own replica, driver and WebSocket.

### Local, `wrangler dev`, full phones

```
machine Apple M1 Pro ×8, node v24.6.0 darwin-arm64
server wrangler dev (local); commit 9f7161b
30 phones + 1 live observer; 60 expenses each written offline (one a minute for an hour); connect within 1 s; phones are full Replicas; the observer is bare
client chunk 256, backoff base 500 cap 30000; seed 20261211

run   converge  first  records  frames in/out   bytes in/out        max in/phone  connects  fold/phone  ack before p95  ack during p95/max
  1    3899 ms 1886 ms    1893        541/511  85592 KiB/3433 KiB      2859 KiB        30     2817 ms           13 ms       236 ms/236 ms
  2    4830 ms 2275 ms    1893        584/554  88046 KiB/3571 KiB      2946 KiB        30     3514 ms           14 ms       340 ms/340 ms
  3    4488 ms 2370 ms    1893        616/586  85187 KiB/3505 KiB      2845 KiB        30     3187 ms           16 ms       357 ms/357 ms
  4    4714 ms 1979 ms    1893        593/563  88652 KiB/3599 KiB      2965 KiB        30     3019 ms            9 ms       230 ms/230 ms
  5    4834 ms 2163 ms    1893        583/553  85526 KiB/3479 KiB      2856 KiB        30     3477 ms           13 ms       551 ms/551 ms
  6    4103 ms 2062 ms    1893        600/570  85039 KiB/3483 KiB      2839 KiB        30     2821 ms           11 ms       379 ms/379 ms
  7    3934 ms 2091 ms    1893        580/550  85398 KiB/3472 KiB      2852 KiB        30     2621 ms           16 ms       239 ms/239 ms
  8    4708 ms 2119 ms    1893        608/578  85539 KiB/3507 KiB      2856 KiB        30     3265 ms           11 ms       279 ms/279 ms
  9    4405 ms 2018 ms    1893        586/556  85416 KiB/3480 KiB      2853 KiB        30     2883 ms           13 ms       268 ms/268 ms
 10    3493 ms 1915 ms    1893        537/507  85222 KiB/3417 KiB      2846 KiB        30     2470 ms           12 ms       245 ms/245 ms
 11    4207 ms 2023 ms    1893        582/552  85488 KiB/3477 KiB      2856 KiB        30     2728 ms           13 ms       322 ms/322 ms
 12    4503 ms 1981 ms    1893        569/539  85283 KiB/3455 KiB      2847 KiB        30     3169 ms           20 ms       298 ms/298 ms
 13    4078 ms 1895 ms    1893        594/564  85443 KiB/3492 KiB      2853 KiB        30     2767 ms           12 ms       294 ms/294 ms
 14    4435 ms 2172 ms    1893        602/572  85416 KiB/3496 KiB      2853 KiB        30     2972 ms           15 ms       335 ms/335 ms
 15    4225 ms 1814 ms    1893        566/536  85845 KiB/3473 KiB      2868 KiB        30     2854 ms           12 ms       454 ms/454 ms
 16    4008 ms 2205 ms    1893        589/559  85633 KiB/3491 KiB      2859 KiB        30     2694 ms           27 ms       304 ms/304 ms
 17    8269 ms 7024 ms    1893        514/484  84866 KiB/3397 KiB      2834 KiB        30     2039 ms         5506 ms       334 ms/334 ms
 18    3936 ms 2426 ms    1893        500/470  85157 KiB/3374 KiB      2844 KiB        30     2665 ms           22 ms       504 ms/504 ms
 19    5454 ms 2584 ms    1893        574/544  85392 KiB/3459 KiB      2852 KiB        30     4069 ms           23 ms       273 ms/375 ms
 20    4219 ms 1951 ms    1893        528/498  85504 KiB/3414 KiB      2856 KiB        30     3024 ms           13 ms       207 ms/207 ms

over 20 runs (median / p95):
  time to convergence     4225 ms / 5454 ms
  frames, all phones      in 582, out 552 (median)
  bytes, all phones       in 85416 KiB, out 3477 KiB (median)
  31st phone's write acked before the storm  p50 6 ms, p95 13 ms, max 5506 ms (231 writes)
  31st phone's write acked during the storm  p50 48 ms, p95 279 ms, max 551 ms (315 writes)
```

### Deployed

Not re-run by `pnpm bench`: it runs from GitHub Actions against the benchmarks' Worker
(`.github/workflows/bench-deployed.yml`), within the free plan's daily SQLite allowance. The last
complete run, from ADR-0013: 20 runs on 2026-12-11 and 2026-12-12, relay commits 15fc0db and
a0e7ce7, ubuntu-latest (2 vCPU AMD EPYC), bare phones: converge median **2322 ms**, p95
**2654 ms**; 526 frames in and 496 out across all phones; 91.0 MiB in, 3.6 MiB out.

## Candidates, not done

What these numbers point at. None was attempted here: measuring came first.

- **Memoise each expense's history.** The fold is about cubic in versions per expense (see above),
  and every write refolds the group, so an expense edited hundreds of times makes every write slow.
- **Fold incrementally.** Every write refolds the whole group; at 10k records that is the full fold
  time per write.
- **Shrink `deps`.** Each record carries a vector with an entry per phone that has written. In the
  storm's 30-phone group a phone downloads about 1.5 KiB a record, against about 400 B in the
  four-phone fold workload (ADR-0013).
- **Compress the socket.** Frames are plain JSON; the payload above is mostly repeated keys.
- **Store less per row.** Each IndexedDB row holds the record and its index fields; on disk a
  record costs two to two and a half times its JSON.
