# 0005. Patch Next.js 16.5.0 so resumed pages respect expired cache tags

Date: 2026-12-05 · Status: accepted (NLK-66). Ibrahim approved it on 2026-12-06; the restart check is NLK-73 (P8).

## Context

After an admin save, the first visit to some product pages showed old data. This is NLK-66, and it caused the e2e test that fails now and then.

Probes on a production build (`NEXT_PRIVATE_DEBUG_CACHE=1`) found the cause:

- At build time, Next 16.5.0 prerenders a fallback shell for `/[locale]/p/[code]`. Its saved Resume Data Cache (RDC) also holds the build's results for `product('NL-0001')`, `lookFor(NL-0001)` and `shopInfo()`. NL-0001 is the first code `generateStaticParams` returns.
- When a save expires a tag (`updateTag`), the next visit to a product page resumes that fallback shell. A `'use cache'` call checks an RDC entry only against tags expired _in the same request_ (`isRevalidatedAfter` in `use-cache-wrapper.js`). It doesn't check tags that an earlier request expired.
- The result: right after a save, that first visit shows NL-0001 as it was at build time. It also shows the shop details from build time (address, hours and the WhatsApp number used by the order button) on every product page. The visit after that is right.

The visit the server makes right after a save (decision 2026-12-04) only hid this: it used up the bad render before a customer could get it. Under e2e load it sometimes didn't finish within the test's 1 s.

## Options

1. **Patch Next (chosen).** Where a `'use cache'` call reads the Resume Data Cache, and only when a request is resuming a prerender (`workUnitStore.type === 'request'`), also drop the entry if the in-process tags manifest says one of its tags expired after the entry was made (`areTagsExpired`). That's the same check the default cache handler already uses ("had expired tag"). It's a 12-line change in `dist/server` and `dist/esm`, kept in `patches/next@16.5.0.patch` with `pnpm patch`.
2. **Make product pages fully dynamic.** The page would read its data at request time. But the shell would go out before the data, so a hidden product would answer 200, not 404 (`admin-edit.spec.ts` checks the 404).
3. **Warm every product page after every save.** Racy, and heavy as the catalogue grows. It also doesn't fix the shop details after a settings save.
4. **Leave it.** Customers would sometimes see a closed size as open, or the old WhatsApp number.

## Decision

Option 1. The patch only adds a reason to drop a saved entry, so the worst case is an extra cache read.

The first version put the check in `isRevalidatedAfter`, which every render uses. That broke Next's own re-renders after a save: a re-render runs twice, and the second pass reads what the first pass just saved. A save landing in between made the patch drop those entries, and the re-render failed with `NEXT_STATIC_GEN_BAILOUT`. Mostly the visitor still got the old page, but the e2e saw one error page (run 3 of 5, 2026-12-05). Measured on the same build with `admin-products.spec.ts` run 4 times: 11 failed re-renders with the first version, 0 with the check off, and 0 with the check limited to requests.

## Consequences

- Tests (RED before the patch, GREEN after):
  - `admin-products.spec.ts`: "a customer who opens the page the moment a size closes already sees it closed".
  - `admin-settings.spec.ts`: "a product page's first visit after a settings save shows the new address and number".
- The patch is tied to `next@16.5.0`. Upgrading Next makes pnpm stop on the patch. When that happens, check whether upstream fixed this. If it did, drop the patch. If not, port it, and rerun both tests either way.
- The tags manifest is per process. This is correct for our one self-hosted server (P8). With several servers or a remote cache handler it wouldn't be enough.
- It's also in memory, so a restart forgets which tags expired. A server restarted without a new build resumes the fallback shell with the build's data again, until the next save of that kind. A deploy always builds, so this only matters for a crash or a reboot. P8 checks it (NLK-73): change the shop details, restart the server without building, and open a product page that hasn't been visited yet. If it shows the old details, warm the product pages at start-up.
- The warming after a save stays as it was. It still serves the lists, and is cheap.
- An upstream bug report is drafted in the NLK-66 comment. Posting it is Ibrahim's call, since it's public.
