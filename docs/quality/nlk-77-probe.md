# NLK-77 probe: the product page without the cache, with and without the Next patch

Date: 2026-12-06. Measured on the local Mac against the e2e stores (`newlook_e2e`, the `newlook-e2e-*` buckets, Redis db 1). This file holds numbers only. The choice is Task 12's.

- **baseline**: `nlk-p7-quality` at 995f0da. The product page is cached as now, and the Next patch is in place.
- **A**: branch `nlk-77-probe`, commit 7d369ab. Sizes, availability and price are read at request time inside `<Suspense>` after `await connection()`. The rest of the page is cached as now, and the patch is kept.
- **B**: branch `nlk-77-probe`, commit 2efc665. This is A with the `next@16.5.0` entry removed from `patchedDependencies` and the lockfile updated.

The probe branch is not merged and not pushed. Its worktree is `../new-look-nlk77`.

## Table

| Row                                                                             | baseline                                                                                                                              | A                                         | B                                                                                                        |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1. Lighthouse mobile, median of 3, `/p/NL-0001`: performance · LCP · TBT        | 100 · 0.9 s · 20 ms                                                                                                                   | 63 · 4.1 s · 44 ms                        | 63 · 4.1 s · 41 ms                                                                                       |
| 1. Lighthouse mobile, median of 3, `/en/p/NL-0007`: performance · LCP · TBT     | 100 · 0.9 s · 30 ms                                                                                                                   | 100 · 1.1 s · 26 ms                       | 72 · 3.1 s · 31 ms                                                                                       |
| 1. CLS, median (not asked; it explains the drop) `/p/NL-0001` · `/en/p/NL-0007` | 0.007 · 0.001                                                                                                                         | 0.882 · 0.001                             | 0.882 · 0.549                                                                                            |
| 2. DB per product visit: `xact_commit` · `tup_returned` (raw delta ÷ 20)        | 1.15 · 232                                                                                                                            | 3.15 · 1136                               | 3.15 · 1136                                                                                              |
| 2. The same, less the idle window's noise (see below)                           | 1.05 · 225                                                                                                                            | 3.05 · 1130                               | 3.05 · 1130                                                                                              |
| 3. Hidden product, 404 then 200 (4 workers · 1 worker)                          | 4/4 · 4/4                                                                                                                             | 4/4 · 4/4                                 | 4/4 · 4/4                                                                                                |
| 4. "one tap closes a size…" (4 workers · 1 worker)                              | 3/4 · 4/4                                                                                                                             | 2/4 · 4/4                                 | 3/4 · 4/4                                                                                                |
| 4. "a customer who opens the page the moment a size closes…"                    | 4/4 · 4/4                                                                                                                             | 3/4 · 4/4                                 | 4/4 · 4/4                                                                                                |
| 4. "a size closed while the page is still being refreshed…"                     | 0/4 · 4/4                                                                                                                             | 3/4 · 4/4                                 | 3/4 · 4/4                                                                                                |
| 4. "a product page's first visit after a settings save…"                        | 4/4 · 4/4                                                                                                                             | 4/4 · 4/4                                 | **0/4 · 0/4**                                                                                            |
| Rows 3–4 total (4 workers · 1 worker)                                           | 15/20 · 20/20                                                                                                                         | 16/20 · 20/20                             | 14/20 · 16/20                                                                                            |
| 5. `wc -c patches/next@16.5.0.patch`                                            | 216876                                                                                                                                | 216876 (kept)                             | not applied (the file stays on disk, unused)                                                             |
| 5. `git diff --stat` (A: `995f0da 7d369ab`; B: `7d369ab 2efc665`)               | —                                                                                                                                     | 2 files, +116 −52 (`page.tsx`, `data.ts`) | 2 files, +13 −21 on top of A (`pnpm-workspace.yaml` −3, `pnpm-lock.yaml` +13 −18; see the lockfile note) |
| 5. On a Next upgrade (ADR 0005, "Consequences")                                 | pnpm stops on the patch. Check upstream for the RDC tag check and for #102637. Drop the patch or port it, then rerun the three tests. | The same as baseline: the patch is kept.  | No patch to port. The RDC failure stays in the cached shell (row 4, settings).                           |

### Rows 3–4: two numbers per cell

The brief's command, run as written, uses Playwright's 4 workers. `--repeat-each 4` then runs the four copies of the same test at the same time, on the same product (NL-0001, size 42 or sizes 40/42 of أبيض). One copy closes a size while another opens it. In the baseline that gave 15/20, not the expected 20/20, and every failure was one of the NL-0001 size tests. The same command with `--workers=1` added runs the copies one after the other: the baseline then gives 20/20. Both numbers are in the table. The first is the command as written, and the second has `--workers=1` added.

`--no-deps` worked: the setup state (logins) from earlier runs was there, so it was kept.

### Row 1: per run

The medians hide a split. Each run either has no layout shift or one of about 0.88 or 0.55. The shift is the "complete the look" section (`section.h_Cmiq_look`), which is in the cached shell and is pushed down when the streamed product block arrives above it.

In every run of every build, Lighthouse's LCP element (`lcp-breakdown-insight` in the raw JSON) is the product name, `h1.h_Cmiq_title`. That name is cached data, but in A and B it sits inside the streamed boundary (see "What A's boundary holds" below). The demo products in `newlook_e2e` have no photos, so no product image is in these numbers.

`/en/p/NL-0007` scored 72 in B and 100 in A. That difference can't be told apart from noise. Each of the three runs either shifts or doesn't, and A and B render the same tree for this page. B's 72 is the median of two shifted runs and one clean run, and A happened to have three clean runs.

| Page                          | baseline (perf, LCP s, CLS)                            | A                                                      | B                                                    |
| ----------------------------- | ------------------------------------------------------ | ------------------------------------------------------ | ---------------------------------------------------- |
| `/p/NL-0001` run 1 / 2 / 3    | 100, 0.91, 0.007 · 100, 0.91, 0.007 · 100, 0.91, 0.007 | 100, 1.06, 0.003 · 63, 4.09, 0.882 · 61, 4.27, 0.882   | 62, 4.15, 0.882 · 63, 4.08, 0.882 · 64, 3.86, 0.881  |
| `/en/p/NL-0007` run 1 / 2 / 3 | 100, 0.91, 0.001 · 100, 0.91, 0.001 · 100, 0.91, 0.001 | 100, 1.06, 0.001 · 100, 1.06, 0.001 · 100, 1.06, 0.000 | 72, 3.07, 0.549 · 72, 3.07, 0.549 · 100, 1.06, 0.000 |

### Row 2: how it was read

A script reads `pg_stat_database` for `newlook_e2e`, on the e2e `DATABASE_URL` as `e2e/e2e-env.ts` derives it. It refuses any URL that isn't for `/newlook_e2e`, and it never prints the URL. Each read is one transaction, run as `BEGIN READ ONLY`, then this query, then `COMMIT`:

```sql
SELECT xact_commit::bigint AS xact_commit, xact_rollback::bigint AS xact_rollback,
       tup_returned::bigint AS tup_returned, tup_fetched::bigint AS tup_fetched,
       numbackends, now() AS at
FROM pg_stat_database WHERE datname = 'newlook_e2e'
```

The sequence:

1. `e2e:serve` on the e2e build the rows 3–4 run left in `.next`, on localhost:3100.
2. A warm-up of two GETs to `/p/NL-0001`: one timed, and one that saved the page's HTML. Then a pause of 12 s, because Postgres flushes a backend's counters up to about 10 s after it goes idle.
3. Read the counters, then run 20 × `curl -s -o /dev/null http://localhost:3100/p/NL-0001`, wait 12 s and read again.
4. Then, for noise, a window of the same length with no visits, followed by a third read.

The idle window moved the counters by 2 transactions and 126 rows in all three builds: the reader's own transaction plus background work. Raw and net values are both in the table.

All 20 visits answered 200 in every build. A mean visit took 6 ms on the baseline and 19 ms on A and B.

The baseline's one transaction per visit is the proxy's `isListedCode` check, which runs on every `/p/` visit. A and B add the two uncached queries of `getListedProduct`: the product, then its colours with sizes.

## Exact commands

The baseline ran in `new-look-p7`; A and B ran in `new-look-nlk77`.

```sh
# Rows 3–4, as in the brief (4 workers):
pnpm --filter @newlook/web e2e e2e/admin-products.spec.ts e2e/admin-settings.spec.ts e2e/admin-edit.spec.ts \
  --project=admin --project=admin-publish --no-deps --repeat-each 4 \
  -g "hiding a product takes it off the site at once; showing it brings it back|one tap closes a size on the site, a second tap opens it|a customer who opens the page the moment a size closes already sees it closed|a size closed while the page is still being refreshed after another save is closed on the site too|a product page's first visit after a settings save shows the new address and number" \
  --reporter=list
# Rows 3–4, the second number: the same command with --workers=1 added.

# Row 2: server, then the counters (the script derives the URL as e2e/e2e-env.ts does and never prints it).
pnpm --filter @newlook/web e2e:serve            # started detached in its own process group; stopped with kill -TERM -<pgid>
curl -s -o /dev/null http://localhost:3100/p/NL-0001   # warm-up GET 1 (timed)
curl -s http://localhost:3100/p/NL-0001 > <scratch>.html   # warm-up GET 2 (saves the HTML), then 12 s
#   read pg_stat_database (the SELECT above, inside BEGIN READ ONLY … COMMIT)
for i in $(seq 1 20); do curl -s -o /dev/null http://localhost:3100/p/NL-0001; done   # then 12 s
#   read again; then an idle window of the same length; read a third time

# Row 1:
pnpm --filter @newlook/web lighthouse --runs 3 --pages /p/NL-0001,/en/p/NL-0007 --label <baseline|A|B> --out <scratch file>

# Row 5:
wc -c patches/next@16.5.0.patch
git -C ../new-look-nlk77 diff 995f0da 7d369ab --stat   # A
git -C ../new-look-nlk77 diff 7d369ab 2efc665 --stat   # B on top of A

# Variant B:
#   remove "patchedDependencies: next@16.5.0: patches/next@16.5.0.patch" from pnpm-workspace.yaml, then
pnpm install
```

Load average (`uptime`, 1/5/15 min) at each measurement, start → end:

| Measurement                      | baseline                               | A                                   | B                                   |
| -------------------------------- | -------------------------------------- | ----------------------------------- | ----------------------------------- |
| Rows 3–4, 4 workers              | 20.86, 9.75, 8.42 → 19.33, 11.01, 8.96 | 5.58, 7.35, 7.83 → 8.31, 7.68, 7.91 | 3.96, 5.13, 6.65 → 5.12, 5.32, 6.60 |
| Rows 3–4, 1 worker               | 12.88, 10.24, 8.75 → 6.31, 9.00, 8.46  | 7.80, 7.58, 7.87 → 4.21, 6.64, 7.49 | 4.87, 5.26, 6.58 → 4.68, 5.09, 6.34 |
| Row 2                            | 6.32, 7.91, 8.07 → 6.64, 7.70, 7.98    | 3.06, 5.92, 7.17 → 2.75, 5.51, 6.97 | 4.21, 4.97, 6.27 → 3.45, 4.67, 6.10 |
| Row 1 (Lighthouse's own figures) | 8.61, 8.05, 8.10 → 5.89, 7.44, 7.87    | 4.37, 5.69, 7.00 → 3.34, 5.12, 6.68 | 5.02, 4.97, 6.19 → 5.36, 4.98, 6.10 |

The baseline's 4-worker run started right after `pnpm install` in the new worktree, which is where its high load came from.

## Variant A: what changed and what broke

`data.ts` gains `liveProduct(code)`, which is `await connection()` followed by the uncached `getListedProduct`, wrapped in React `cache()` so a request reads it once. The page keeps its cached reads (`product`, `lookFor`, `shopInfo`) and its `notFound()`, outside any boundary. Two `<Suspense fallback={null}>` boundaries take each variant's sizes and availability, and the price, from the live read; names, photos and text stay the cached read's. The two boundaries are:

- the product block (`ProductView`, with the price in its `info`);
- the JSON-LD (its price and stock).

### What A's boundary holds

The brief asked for only sizes, availability and price at request time, with "the rest of the page cached as now". A's product boundary is wider than that. It wraps the whole `ProductView` (`page.tsx` at 7d369ab, lines 102–104), which contains:

- the gallery, with its badge;
- the info block: breadcrumb, name (`h1`), code, material, price and occasions;
- the colour and size pickers;
- the order and sold-out sections;
- the description.

Only the price and the sizes with their availability come from the live read. The rest inside the boundary is cached data, but it renders only when the boundary does.

Why it was drawn that wide: `ProductView` is one client component that takes all the variants, with their sizes, as props. In `Picker.tsx`, lines 90–94, the colour the page opens on is the first colour in stock. That colour picks the gallery's photos, its badge and the sizes shown, so stock decides more than the size buttons. The boundary was put around the whole component so the component itself didn't change.

So the Row 1 LCP and CLS for A and B measure this wide boundary with an empty fallback. They include the cached name (the LCP element) and the "complete the look" section being pushed down. A narrow boundary, holding only the sizes, their availability and the price, was not built or measured.

The page has no skeleton, so the fallback renders nothing. The final markup and copy are the same, delivered as two streamed boundaries (`<template id="B:0">`, `B:1`) in the same response. The build now marks `/ar/p/NL-0001` as a partial prerender (◐) instead of static (○).

Nothing in rows 3–4 broke: 20/20 on one worker. On 4 workers, its 4 failures are the same NL-0001 size tests that fail on the baseline, through copies of one test running at the same time.

What changed is row 1 and row 2. Each visit now costs two more transactions and about 900 more rows read, because `getListedProduct` reads the product with its colours, sizes and photo keys. And when the streamed block lands after the first paint, the "complete the look" section below it moves down. That gave a CLS of 0.88 and an LCP of about 4 s in 2 of 3 runs on `/p/NL-0001`. It didn't happen in the `/en/p/NL-0007` runs for A.

## Variant B: what changed and what broke

B builds and runs; only the patch entry and the lockfile differ from A. The size tests pass without the patch, because the sizes are no longer cached. The hidden-product test passes too, but it hides a product it has just published, which is not in the build's prerender. In any build, the 404 for a hidden product comes from `proxy.ts`. Its `isListedCode` check runs uncached on every `/p/` visit and rewrites to the not-found page before the page renders, so this test doesn't depend on the page's cache or on the patch.

The settings test fails 4/4 on both worker counts. The first visit to `/p/NL-0002` after a settings save shows the old footer address. The test expected "قصاد المخبز" and got "…العجمي – الهانوفيل، شارع رضوان", the address from build time. The test stops at that check, so it never reached the WhatsApp number check after it.

This is the RDC failure in ADR 0005: the cached shell (footer, `shopInfo()`) is resumed from the build's Resume Data Cache without checking tags that an earlier request expired. A doesn't move the shop details out of the cache, so they still depend on the patch.

B's lockfile change came from a plain (not frozen) `pnpm install`. Besides dropping the patch and its hash from the `next` entries, it rewrote the peer-dependency suffixes of `eslint-plugin-import`, `eslint-import-resolver-typescript` and `eslint-module-utils`. That part is unrelated to the patch.

Lighthouse on B shows the same layout-shift split as A. In B it also appeared on `/en/p/NL-0007`, in 2 of 3 runs.
