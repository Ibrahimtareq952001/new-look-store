# 0005. Patch Next.js 16.5.0 so resumed pages respect expired cache tags

Date: 2026-12-05 · Status: accepted (engineering, NLK-66). Needs Ibrahim's look before P8.

## Context

After an admin save, the first visit to some product pages showed old data. This is NLK-66, and it caused the e2e test that fails now and then.

Probes on a production build (`NEXT_PRIVATE_DEBUG_CACHE=1`) found the cause:

- At build time, Next 16.5.0 prerenders a fallback shell for `/[locale]/p/[code]`. Its saved Resume Data Cache (RDC) also holds the build's results for `product('NL-0001')`, `lookFor(NL-0001)` and `shopInfo()`. NL-0001 is the first code `generateStaticParams` returns.
- When a save expires a tag (`updateTag`), the next visit to a product page resumes that fallback shell. A `'use cache'` call checks an RDC entry only against tags expired *in the same request* (`isRevalidatedAfter` in `use-cache-wrapper.js`). It doesn't check tags that an earlier request expired.
- The result: right after a save, that first visit shows NL-0001 as it was at build time. It also shows the shop details from build time (address, hours and the WhatsApp number used by the order button) on every product page. The visit after that is right.

The visit the server makes right after a save (decision 2026-12-04) only hid this: it used up the bad render before a customer could get it. Under e2e load it sometimes didn't finish within the test's 1 s.

## Options

1. **Patch Next (chosen).** In `isRevalidatedAfter`, also treat a tag as revalidated if the in-process tags manifest says it expired after the entry was made (`areTagsExpired`). That's the same check the default cache handler already uses ("had expired tag"). It's a 7-line change in `dist/server` and `dist/esm`, kept in `patches/next@16.5.0.patch` with `pnpm patch`.
2. **Make product pages fully dynamic.** The page would read its data at request time. But the shell would go out before the data, so a hidden product would answer 200, not 404 (`admin-edit.spec.ts` checks the 404).
3. **Warm every product page after every save.** Racy, and heavy as the catalogue grows. It also doesn't fix the shop details after a settings save.
4. **Leave it.** Customers would sometimes see a closed size as open, or the old WhatsApp number.

## Decision

Option 1. The patch only adds a reason to drop a saved entry, so the worst case is an extra cache read.

## Consequences

- Tests (RED before the patch, GREEN after):
  - `admin-products.spec.ts`: "a customer who opens the page the moment a size closes already sees it closed".
  - `admin-settings.spec.ts`: "a product page's first visit after a settings save shows the new address and number".
- The patch is tied to `next@16.5.0`. Upgrading Next makes pnpm stop on the patch. When that happens, check whether upstream fixed this. If it did, drop the patch. If not, port it, and rerun both tests either way.
- The tags manifest is per process. This is correct for our one self-hosted server (P8). With several servers or a remote cache handler it wouldn't be enough.
- The warming after a save stays as it was. It still serves the lists, and is cheap.
- An upstream bug report is drafted in the NLK-66 comment. Posting it is Ibrahim's call, since it's public.
