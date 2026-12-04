# P4 Site and Catalog Implementation Plan

> **Status: built (2026-12-04)** on `nlk-p4-site-catalog`, all tests green. Open: the real-phone check and Lighthouse (Task 10, steps 3–4) with Ibrahim, and his approval of the new-copy table. The order message links to `/p/{code}` as in the frozen copy; the colour travels in the text.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **ملخص بالعربي:** دي خطة مرحلة P4: الموقع اللي الزبون بيشوفه. فيها 10 مهام بالترتيب: منطق المواعيد و"مفتوح دلوقتي"، ومنطق الكتالوج ورسالة واتساب، وصور الموقع أبيض وأسود، والـ queries، والهيكل (الهيدر والقائمة والفوتر واللغة)، والرئيسية، والكتالوج بالفلاتر والبحث، وصفحة المنتج، والـ SEO، وفي الآخر التجربة على موبايل حقيقي. كل مهمة فيها ملفاتها، والدوال وشكلها، والتستات اللي لازم تفشل الأول. النصوص كلها من الشاشات المتجمدة (`docs/spec/p2-site-copy.md`). الحاجات اللي أنا اخترتها ومحتاجة نظرتك متجمعة في قسم "Choices for Ibrahim" تحت.

**Goal:** The public site that customers use: home, catalog with filters and search, product page with a ready WhatsApp order, the "open now" status, and SEO, in Arabic (`/`) and English (`/en`), matching the frozen P2 screens on a real phone.

**Architecture:** Pure rules (opening hours, catalog query parsing, order message, prices, size spans) live in `packages/core` with unit tests. Database reads live in `packages/db/src/catalog.ts` with integration tests against real Postgres. `apps/web` renders Server Components that call those reads through `'use cache'` wrappers tagged `products` and `settings`, so P5 can refresh the site with `updateTag`. Filters are plain links and GET forms, so the catalog works before JavaScript loads. Only the side menu, the "open now" badge, the product colour/size picker, the gallery counter and the share button are client components.

**Tech Stack:** Next.js 16.5 (App Router, `cacheComponents`, `proxy.ts`), next-intl 4, Drizzle + Postgres 16, SeaweedFS (S3), sharp (photo script), `@tabler/icons-react` (Outline icons), Vitest, Playwright. Before writing Next.js code, read the matching guide in `apps/web/node_modules/next/dist/docs/` (see `apps/web/AGENTS.md`): at least `app/api-reference/directives/use-cache.md`, `functions/cacheTag.md`, `functions/updateTag.md`, `file-conventions/metadata/sitemap.md` and `robots.md`, and `getting-started/metadata-and-og-images.md`.

**Spec:** `docs/spec/new-look-design.md` sections 5, 6, 7 and 12, with `docs/decisions.md`, `brand/tokens.json`, the frozen canvas `1796298070-e112` (https://claude.ai/artifact/LPVBrQkoQHoLVCV6fxoEgb) and its words in `docs/spec/p2-site-copy.md`.

## Global Constraints

- Arabic at `/` (RTL) is the default and always opens first. English is at `/en` (LTR). Every page exists in both languages, with `hreflang` for both and `x-default` = Arabic.
- Copy comes from `docs/spec/p2-site-copy.md`, word for word, except: (1) accepted changes in `docs/decisions.md` (NLK-38: the weddings card reads "بليزر، قميص، بنطلون قماش" / "Blazers, shirts, tailored trousers"), and (2) the new strings listed in "New copy" below, which Ibrahim reviews before merge. All copy goes in `apps/web/src/i18n/messages/{ar,en}.json`, never inline.
- No copy about low prices, sales, offers or discounts. Nothing hints that the site is a gift. No invented history, numbers or signage.
- Colours, fonts and spacing only from `brand/tokens.json` (CSS variables in `tokens.css`). Crimson `#C8102E` is never text on charcoal; crimson text on dark is `--color-crimson-light`. Body copy is at least 17px (`typeScale.body`); small meta lines (card sizes, breadcrumbs) follow the frozen screens. Touch targets are at least `--touch-min` (48px).
- CSS logical properties only (`pnpm lint` checks this). No `left`/`right`/`margin-left`, and so on.
- Icons: Tabler Outline, stroke 1.5 on the site. Crimson icons: WhatsApp, map, alterations.
- Product photos keep their true colours: never filter, tint or recolour them. Brand and mood photos are true greyscale.
- Self-hosted only: no Google Maps embed, no external fonts, scripts, analytics or image CDNs at runtime. Plain outbound links (wa.me, the maps link) are fine.
- Prices are whole Egyptian pounds and nullable. Null shows "اسأل عن السعر" / "Price on request".
- Size labels display as stored (`2XL`, `3XL`, `4XL`; numbers `30`–`54`). Product codes look like `NL-0142`.
- Shop time zone is `Africa/Cairo`. Opening hours, address, WhatsApp number and maps link come from `shop_settings`, never from code.
- The site stays hidden while `SITE_PUBLIC` is not `true`: `noindex`, an empty sitemap, and `Disallow: /` in robots.
- Product URLs are `/p/NL-0142` and `/en/p/NL-0142`. The catalog is `/collection` and `/collection/{weddings|work|casual|winter}`.

## Choices for Ibrahim

The frozen screens and the spec leave these open. This plan takes the option shown. Say if you want any of them changed before execution starts.

1. **Search** (your decision, 2026-12-04): the search icon in the catalog header opens a search field in place of the page title, with results in the same grid (`?q=`). A product code typed in any form (`NL-0142`, `nl0142`, `٠١٤٢`) goes straight to that product.
2. **When a product shows on the site:** it is visible, and at least one colour has at least one available size **and** at least one ready photo. The frozen sold-out board already says a product stays while any colour is in stock and disappears when all colours sell out. The photo condition is new: it stops empty grey cards.
3. **The size line under a card** (`38 – 46`) is the span of sizes available now across all colours, not the product's full range.
4. **Sort options:** "الأحدث" (default), "السعر: من الأقل للأعلى", "السعر: من الأعلى للأقل". Products with no price come last. If "الأقل" feels too close to price talk, we drop the price sorts and keep only "الأحدث".
5. **Arabic digits:** prices, counts and years use Arabic-Indic digits in Arabic (`١٬٢٥٠ ج.م`, `٦ قطع`), as the screens do for `٤٠` and `٢٠١٦`. Sizes and codes stay Latin (`2XL`, `NL-0142`), also as in the screens.
6. **"٤٠ سنة"** is worked out as the current year in Cairo minus 1986, so it stays true in 2027 and after. This covers both the hero line and the numbers section.
7. **The story photo caption** "صورة مؤقتة: مكانها صورة أ/ طارق بعد موافقته" is a design note, so the site doesn't show it. The placeholder photo stays until P9.
8. **The map:** there is no embedded map (self-hosted rule, and NLK-21 is still open). The desktop map panel shows the address with "افتح الخريطة". The map button is hidden while `maps_url` is empty.
9. **WhatsApp text:** only the product order has a prefilled message (the frozen one). The header, menu, visit and catalog WhatsApp buttons open an empty chat.
10. **Paging:** 24 products per page, with a "اعرض أكتر" link under "بتشوف ٢٤ من ٦٠".
11. **Language memory:** choosing English remembers it, so `/` opens `/en` next time. Choosing "عربي" goes back. Deep links (a shared product link) always open in their own language.
12. **English type chips** use the type's English name from the database ("Blazer"), where the English mockup shows plurals ("Blazers").

### New copy (not on any frozen screen, review before merge)

| Key                                                                                                     | Arabic                                                                                                                                            | English                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `catalog.allTitle`                                                                                      | التشكيلة                                                                                                                                          | The collection                                                                                                         |
| `catalog.searchPlaceholder`                                                                             | ابحث بالاسم أو الكود                                                                                                                              | Search by name or code                                                                                                 |
| `catalog.searchResults`                                                                                 | {count, plural, zero {مفيش نتايج} one {نتيجة واحدة} two {نتيجتين} few {# نتايج} other {# نتيجة}} لـ "{q}"                                         | {count, plural, one {# result} other {# results}} for "{q}"                                                            |
| `catalog.count`                                                                                         | {count, plural, one {قطعة واحدة} two {قطعتين} few {# قطع} other {# قطعة}}                                                                         | {count, plural, one {# piece} other {# pieces}}                                                                        |
| `catalog.countInSize`                                                                                   | {count, plural, one {قطعة واحدة متوفر منها {size}} two {قطعتين متوفر منهم {size}} few {# قطع متوفر منها {size}} other {# قطعة متوفر منها {size}}} | {count, plural, one {# piece available in {size}} other {# pieces available in {size}}}                                |
| `catalog.showMore`                                                                                      | اعرض أكتر                                                                                                                                         | Show more                                                                                                              |
| `catalog.sort.priceAsc` / `priceDesc`                                                                   | السعر: من الأقل للأعلى / السعر: من الأعلى للأقل                                                                                                   | Price: low to high / Price: high to low                                                                                |
| `catalog.empty.titleType`                                                                               | مفيش {type} {size} دلوقتي                                                                                                                         | No {type} in {size} right now                                                                                          |
| `catalog.empty.titleSize`                                                                               | مفيش قطع مقاس {size} دلوقتي                                                                                                                       | Nothing in {size} right now                                                                                            |
| `catalog.empty.titleAny`                                                                                | مفيش قطع هنا دلوقتي                                                                                                                               | Nothing here right now                                                                                                 |
| `catalog.empty.body`                                                                                    | (frozen Arabic)                                                                                                                                   | New pieces arrive every week. Message us on WhatsApp and we’ll tell you when your size is in, or see the nearest size. |
| `catalog.empty.ask` / `nearest` / `clear`                                                               | (frozen Arabic)                                                                                                                                   | Ask us on WhatsApp / See size {size} ({count}) / Clear filters                                                         |
| `visit.closed`                                                                                          | (frozen Arabic)                                                                                                                                   | Closed now · opens at {time}                                                                                           |
| `visit.closedBody` / `closedCta`                                                                        | (frozen Arabic)                                                                                                                                   | Message us now on WhatsApp, and we’ll reply as soon as we open. / Send a message                                       |
| `product.soldOutBadge`                                                                                  | (frozen Arabic)                                                                                                                                   | This colour is sold out                                                                                                |
| `product.soldOutTitle`                                                                                  | كل مقاسات اللون {color} خلصت                                                                                                                      | Every size in {color} is sold out                                                                                      |
| `product.soldOutBody`                                                                                   | نفس القطعة موجودة بلون {color} من {from} لـ {to}. أو ابعتلنا ونقولك لو هيوصل تاني.                                                                | The same piece is available in {color}, {from} to {to}. Or message us and we’ll tell you if it’s coming back.          |
| `product.soldOutSee` / `soldOutAsk`                                                                     | شوف لون {color} / اسأل عليه                                                                                                                       | See {color} / Ask about it                                                                                             |
| `product.shareCopied`                                                                                   | اللينك اتنسخ                                                                                                                                      | Link copied                                                                                                            |
| `product.shareCopyLabel` / `shareClose` (share, when the clipboard can’t take the link)                 | انسخ اللينك ده / اقفل                                                                                                                             | Copy this link / Close                                                                                                 |
| `product.pickSize` (the product button before a size is chosen)                                         | اختار المقاس واطلب على واتساب                                                                                                                     | Choose a size and order on WhatsApp                                                                                    |
| `meta.productFallback` (search snippet when a product has no description)                               | {type} من نيو لوك للملابس الراقية في العجمي                                                                                                       | {type} from New Look, fine menswear in Agami, Alexandria                                                               |
| `catalog.apply` (desktop filters, without JavaScript)                                                   | اعرض النتايج                                                                                                                                      | Show results                                                                                                           |
| `catalog.countInSize`, the `zero` case                                                                  | مفيش قطع متوفر منها {size}                                                                                                                        | (English has no zero case: "0 pieces available in {size}")                                                             |
| Screen-reader labels: `catalog.searchClose` / `catalog.occasionsNav` / `nav.breadcrumb` / `card.colors` | اقفل البحث / المناسبات / مسار الصفحة / الألوان: {names}                                                                                           | Close search / Occasions / Breadcrumb / Colours: {names}                                                               |
| `nav.closeMenu` (screen-reader label of the side menu’s close button)                                   | اقفل القائمة                                                                                                                                      | Close menu                                                                                                             |

The frozen sold-out board says "كل مقاسات النبيتي خلصت" and "نفس البليزر موجود بالكحلي". Colour and type names are data, so their grammar can't be generated safely. The templates above are the closest wording that works for any colour.

## Review Focus

These inputs are the most likely to break for a real person, though no task's main tests cover them. Each one has its test in the task that owns the code.

1. **Midnight in Cairo, and summer time.** At 23:59 Cairo the shop is "open, until midnight". At 00:00 it is "closed, opens at 12 noon". This must hold both in winter (UTC+2) and in Egypt's summer time (UTC+3), whatever the server's time zone is (Task 1).
2. **A code typed the way people type it.** A customer pastes "nl0142", "NL 142", "٠١٤٢" or "NL-٠١٤٢" from a WhatsApp chat. Each should reach `/p/NL-0142`. A plain "42" must stay a normal search, because it is also a size. Four or more digits count as a code (Task 2, Task 7).
3. **Arabic spelling in search.** "بليزر" finds "البليزر الكحلي". "جاكت" and "جاكيت" both find "جاكيت جوخ". Hamza forms (أ إ آ ا), ta marbuta (ة/ه) and alef maqsura (ى/ي) match each other, and tashkeel is ignored (Task 2 and Task 4 share the same normalization).
4. **Junk in the URL.** `?page=-3`, `?page=abc`, `?sort=hack`, `?size=99`, `?size=xxl`, 200 repeated `type=` params, and `/collection/fr` must never crash. They mean page 1, newest, an empty result, `2XL`, the first 10 values, and 404 (Task 2, Task 7).
5. **English page, product not translated yet.** On `/en/p/NL-0142` with no English name, the Arabic name shows with `lang="ar" dir="rtl"` on that element. No field is ever blank, and the WhatsApp message uses the Arabic name (Task 8).

---

## File Structure

```
packages/core/src/
  shop.ts              # openStatus, formatClock, yearsOfExpertise           (Task 1)
  catalog.ts           # occasions, parseCatalogQuery, catalogHref, codeFromSearch,
                       # normalizeArabic, nearestSize, sizeSpan                (Task 2)
  order.ts             # orderMessage, whatsappLink, formatPrice              (Task 2)
packages/db/
  migrations/0003_search_normalize.sql   # nl_normalize(text) IMMUTABLE        (Task 4)
  src/catalog.ts       # listCatalog, newArrivals, getListedProduct,
                       # completeTheLook, getShopInfo, listedCodes            (Task 4)
  src/demo.ts          # seedDemo (local and CI only)                          (Task 4)
scripts/
  gen-site-photos.ts   # greyscale site photos + og.jpg                       (Task 3)
  seed-demo.ts         # pnpm db:seed:demo: demo data + demo images to S3     (Task 4)
apps/web/
  public/photos/*.jpg  # generated, committed                                 (Task 3)
  src/lib/site/        # cache-tags.ts, data.ts ('use cache'), paths.ts, media.ts (Task 5)
  src/components/site/ # Header, SideMenu, Footer, LanguageSwitch, OpenStatus,
                       # Icon, ProductCard, Price                              (Task 5)
  src/app/[locale]/
    page.tsx + home/*            # home sections                               (Task 6)
    collection/[[...occasion]]/  # catalog page, loading.tsx, filters          (Task 7)
    p/[code]/                    # product page, picker, gallery, share        (Task 8)
    not-found.tsx                # 404 with image and two buttons              (Task 5)
  src/app/sitemap.ts, robots.ts, src/lib/seo/jsonld.ts                        (Task 9)
  e2e/site-*.spec.ts                                                          (Tasks 5–10)
```

---

### Task 1: Shop facts: open now, clock labels, years of expertise

**Files:**

- Create: `packages/core/src/shop.ts`, `packages/core/src/shop.test.ts`
- Modify: `packages/core/src/index.ts` (export), `packages/db/src/schema.ts` (import `OpeningHours` from core and delete the local type)

**Interfaces:**

- Produces:
  - `type OpeningHours = { daily: { open: string; close: string } }`. Times are `"HH:MM"`, and `close` may be `"24:00"`. A close earlier than open means the shop closes after midnight.
  - `type OpenStatus = { open: true; closesAt: string } | { open: false; opensAt: string }`. The time is `"HH:MM"` from the settings.
  - `openStatus(hours: OpeningHours, timeZone: string, now: Date): OpenStatus`. Read the wall-clock time in `timeZone` with `Intl.DateTimeFormat` (`hourCycle: 'h23'`), never with the server's offset.
  - `formatClock(hhmm: string, locale: 'ar' | 'en'): string`.
  - `yearsOfExpertise(now: Date): number` returns the year in `Africa/Cairo` minus `1986`.

- [ ] **Step 1: Write the failing tests**

```ts
const hours = { daily: { open: '12:00', close: '24:00' } };
const cairo = 'Africa/Cairo';
// Winter: UTC+2. Summer time (late April to late October): UTC+3.
test.each([
  ['2026-01-10T09:59:00Z', { open: false, opensAt: '12:00' }], // 11:59 Cairo
  ['2026-01-10T10:00:00Z', { open: true, closesAt: '24:00' }], // 12:00
  ['2026-01-10T21:59:00Z', { open: true, closesAt: '24:00' }], // 23:59
  ['2026-01-10T22:00:00Z', { open: false, opensAt: '12:00' }], // 00:00
  ['2026-07-10T20:59:00Z', { open: true, closesAt: '24:00' }], // 23:59 summer
  ['2026-07-10T21:00:00Z', { open: false, opensAt: '12:00' }], // 00:00 summer
])('open status at %s', (iso, expected) => {
  expect(openStatus(hours, cairo, new Date(iso))).toEqual(expected);
});
test('hours past midnight', () => {
  const late = { daily: { open: '12:00', close: '02:00' } };
  expect(openStatus(late, cairo, new Date('2026-01-10T23:30:00Z'))).toEqual({
    open: true,
    closesAt: '02:00',
  }); // 01:30
  expect(openStatus(late, cairo, new Date('2026-01-11T00:00:00Z'))).toEqual({
    open: false,
    opensAt: '12:00',
  }); // 02:00
});
test('clock labels', () => {
  expect(formatClock('12:00', 'ar')).toBe('١٢ الظهر');
  expect(formatClock('24:00', 'ar')).toBe('١٢ بالليل');
  expect(formatClock('00:00', 'ar')).toBe('١٢ بالليل');
  expect(formatClock('09:00', 'ar')).toBe('٩ الصبح');
  expect(formatClock('15:30', 'ar')).toBe('٣:٣٠ العصر');
  expect(formatClock('20:00', 'ar')).toBe('٨ بالليل');
  expect(formatClock('12:00', 'en')).toBe('12 noon');
  expect(formatClock('24:00', 'en')).toBe('midnight');
  expect(formatClock('09:00', 'en')).toBe('9 am');
  expect(formatClock('15:30', 'en')).toBe('3:30 pm');
});
test('years of expertise follow the Cairo calendar', () => {
  expect(yearsOfExpertise(new Date('2026-06-01T12:00:00Z'))).toBe(40);
  expect(yearsOfExpertise(new Date('2026-12-31T22:30:00Z'))).toBe(41); // already 2027 in Cairo
});
```

Arabic periods: 00–04 "بالليل", 05–11 "الصبح", 12–14 "الظهر", 15–17 "العصر", 18–23 "بالليل". Digits use `ar-EG` numbering.

- [ ] **Step 2: Run** `pnpm --filter @newlook/core test shop`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `shop.ts`. Pure functions with no I/O. Move `OpeningHours` here and import it in `schema.ts` with `import type`.
- [ ] **Step 4: Run** `pnpm --filter @newlook/core test && pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): open-now status, clock labels and years of expertise`

---

### Task 2: Catalog rules and the WhatsApp order

**Files:**

- Create: `packages/core/src/catalog.ts`, `packages/core/src/catalog.test.ts`, `packages/core/src/order.ts`, `packages/core/src/order.test.ts`
- Modify: `packages/core/src/sizes.ts` (export `cleanSize`), `packages/core/src/index.ts`

**Interfaces:**

- Consumes: `normalizeSize`, `compareSizes`, `formatRange`, `SizeSystemDef`, `parseProductCode`, `formatProductCode` (P3).
- Produces (`catalog.ts`):
  - `type Occasion = 'WEDDINGS' | 'WORK' | 'CASUAL' | 'WINTER'`, `type OccasionSlug = 'weddings' | 'work' | 'casual' | 'winter'`, `OCCASIONS: readonly { key: Occasion; slug: OccasionSlug }[]` in the home page order, `occasionFromSlug(slug: string): Occasion | null`.
  - `type CatalogSort = 'newest' | 'price-asc' | 'price-desc'`.
  - `type CatalogQuery = { occasion: Occasion | null; types: string[]; sizes: string[]; colors: string[]; q: string | null; sort: CatalogSort; page: number }`.
  - `parseCatalogQuery(params: Record<string, string | string[] | undefined>, occasion: Occasion | null): CatalogQuery`. Sizes go through `cleanSize`. Each list is deduplicated and capped at 10 values. `q` is trimmed, capped at 60 characters, and empty becomes `null`. `page` is an integer from 1 to 100, and anything else becomes 1. An unknown sort becomes `newest`.
  - `catalogHref(locale: 'ar' | 'en', current: CatalogQuery, change: Partial<CatalogQuery>): string`. It returns the path plus a sorted query string. Changing anything but `page` resets `page` to 1. Defaults are left out, so the bare `/collection` stays clean.
  - `codeFromSearch(q: string): string | null`. It accepts `NL-0142`, `nl0142`, `NL 142`, Arabic-Indic digits, and four or more digits alone (`0142`, `٠١٤٢`), and returns `"NL-0142"`. One to three digits alone return `null`, because `42` is a size. The caller redirects only when that code is listed, and otherwise searches normally.
  - `normalizeArabic(s: string): string`. It lowercases, removes tashkeel (U+064B–U+065F, U+0670) and tatweel, maps `أ إ آ ٱ → ا`, `ة → ه`, `ى → ي`, `ؤ → و`, `ئ → ي`, and collapses spaces. Then, per word: it strips a leading `ال` when the word is longer than 3 letters, and applies `WORD_SYNONYMS = { جاكيت: 'جاكت' }`. The SQL `nl_normalize` (Task 4) must give the same result.
  - `nearestSize(values: readonly string[], wanted: string, counts: ReadonlyMap<string, number>): { size: string; count: number } | null`. It returns the closest size in `values` order with `count > 0`. On a tie, the larger size wins.
  - `sizeSpan(system: SizeSystemDef, sizes: readonly string[]): string` returns `formatRange` of the unique sizes, sorted by `compareSizes`.
- Produces (`order.ts`):
  - `orderMessage(i: { locale: 'ar' | 'en'; name: string; code: string; color: string; size: string; url: string }): string`. The text is the frozen one:
    - ar: `السلام عليكم، عايز:\n{name} ({code})\nاللون: {color} · المقاس: {size}\n{url}`
    - en: `Hello, I’d like to order:\n{name} ({code})\nColour: {color} · Size: {size}\n{url}`
  - `whatsappLink(number: string, text?: string): string` returns `https://wa.me/{digits}` plus `?text=` encoded with `encodeURIComponent` when there is text. Non-digits are stripped from the number.
  - `formatPrice(price: number, locale: 'ar' | 'en'): string` returns `١٬٢٥٠ ج.م` / `EGP 1,250`.

- [ ] **Step 1: Write the failing tests**

```ts
test('junk in the URL never throws (Review Focus 4)', () => {
  const q = parseCatalogQuery(
    { page: '-3', sort: 'hack', size: ['xxl', '٤٢', 'XXL'], type: Array(200).fill('blazer') },
    null,
  );
  expect(q).toMatchObject({ page: 1, sort: 'newest', sizes: ['2XL', '42'], types: ['blazer'] });
  expect(parseCatalogQuery({ page: 'abc', q: '   ' }, 'WORK')).toMatchObject({
    page: 1,
    q: null,
    occasion: 'WORK',
  });
});
test('hrefs drop defaults and reset the page', () => {
  const q = parseCatalogQuery({ page: '3', size: 'XL' }, 'WEDDINGS');
  expect(catalogHref('ar', q, { types: ['blazer'] })).toBe('/collection/weddings?size=XL&type=blazer');
  expect(catalogHref('en', q, { page: 4 })).toBe('/en/collection/weddings?page=4&size=XL');
  expect(catalogHref('ar', parseCatalogQuery({}, null), {})).toBe('/collection');
});
test.each(['NL-0142', 'nl0142', 'NL 142', 'NL-٠١٤٢', 'nl-٠١٤٢', '0142', '٠١٤٢'])(
  'code %s (Review Focus 2)',
  (input) => {
    expect(codeFromSearch(input)).toBe('NL-0142');
  },
);
test('short digits are a search, not a code', () => {
  expect(codeFromSearch('42')).toBeNull();
  expect(codeFromSearch('٤٢')).toBeNull();
  expect(codeFromSearch('بليزر')).toBeNull();
});
test('Arabic spellings meet (Review Focus 3)', () => {
  expect(normalizeArabic('البليزر الكحلي')).toContain(normalizeArabic('بليزر'));
  expect(normalizeArabic('جاكيت جوخ')).toBe(normalizeArabic('جاكت جوخ'));
  expect(normalizeArabic('إسْكَارف')).toBe(normalizeArabic('اسكارف'));
  expect(normalizeArabic('بدلة')).toBe(normalizeArabic('بدله'));
});
test('nearest size', () => {
  const letters = ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'];
  expect(
    nearestSize(
      letters,
      '4XL',
      new Map([
        ['3XL', 2],
        ['M', 5],
      ]),
    ),
  ).toEqual({ size: '3XL', count: 2 });
  expect(
    nearestSize(
      letters,
      'L',
      new Map([
        ['M', 1],
        ['XL', 1],
      ]),
    ),
  ).toEqual({ size: 'XL', count: 1 });
  expect(nearestSize(letters, 'L', new Map())).toBeNull();
});
test('order message is the frozen one, and the link survives & # and new lines', () => {
  const text = orderMessage({
    locale: 'ar',
    name: 'قميص كلاسيك قطن',
    code: 'NL-0142',
    color: 'أبيض',
    size: '42',
    url: 'https://x.test/p/NL-0142',
  });
  expect(text).toBe(
    'السلام عليكم، عايز:\nقميص كلاسيك قطن (NL-0142)\nاللون: أبيض · المقاس: 42\nhttps://x.test/p/NL-0142',
  );
  const link = whatsappLink('+20 100 000 0000', 'A & B #1\nline');
  expect(link).toBe('https://wa.me/201000000000?text=A%20%26%20B%20%231%0Aline');
  expect(decodeURIComponent(new URL(link).searchParams.get('text')!)).toBe('A & B #1\nline');
});
test('prices', () => {
  expect(formatPrice(1250, 'ar')).toBe('١٬٢٥٠ ج.م');
  expect(formatPrice(1250, 'en')).toBe('EGP 1,250');
});
```

- [ ] **Step 2: Run** `pnpm --filter @newlook/core test catalog order`. Expected: FAIL (modules not found).
- [ ] **Step 3: Implement** both files. `cleanSize(input)` is the cleaning and alias part of `normalizeSize` without the system check. `normalizeSize` then calls it, so the P3 tests still pass.
- [ ] **Step 4: Run** `pnpm --filter @newlook/core test`. Expected: PASS, with the P3 tests too.
- [ ] **Step 5: Commit** `feat(core): catalog query rules, search normalization and the WhatsApp order`

---

### Task 3: Greyscale site photos

**Files:**

- Create: `scripts/gen-site-photos.ts`, `scripts/gen-site-photos.test.ts`, `apps/web/public/photos/*.jpg` (generated)
- Modify: `scripts/package.json` (add `sharp` and a `gen:photos` script)

**Interfaces:**

- Produces:
  - `SITE_PHOTOS: Record<SitePhoto, string>` maps each slot to its source file name from spec §5: `hero-desktop` (Monochrome Tailor’s Workspace), `hero-mobile` (Vintage Tailor’s Atelier Still Life), `occasion-weddings`, `occasion-work`, `occasion-casual`, `occasion-winter`, `numbers`, `service`, `story`, `not-found`, `og`.
  - `makeSitePhoto(input: string, output: string, maxSide = 2400): Promise<{ width: number; height: number }>`. It converts to greyscale, limits the longest side without enlarging, strips metadata, and writes a progressive JPEG at quality 82.
  - `makeOgImage(input: string, output: string): Promise<void>` writes a greyscale 1200×630 cover crop.
  - CLI: `pnpm --filter @newlook/scripts gen:photos -- --src <folder>` writes `apps/web/public/photos/{slot}.jpg` and `og.jpg`. The sources stay outside Git (they are in `~/Downloads/NewLook`). Only the outputs are committed.

- [ ] **Step 1: Write the failing tests.** Build a 3000×2000 red-and-blue PNG and an 800×600 one with sharp in a temp folder. Assert: the big one comes out 2400×1600, the small one stays 800×600, every sampled pixel has `r === g === b`, the OG image is exactly 1200×630, and `Object.keys(SITE_PHOTOS)` has the 11 slots above.
- [ ] **Step 2: Run** `pnpm --filter @newlook/scripts test gen-site-photos`. Expected: FAIL.
- [ ] **Step 3: Implement** the script.
- [ ] **Step 4: Run** the tests (expected: PASS). Then run `pnpm --filter @newlook/scripts gen:photos -- --src ~/Downloads/NewLook` and check that `ls -la apps/web/public/photos` shows 12 files, none over 900 KB.
- [ ] **Step 5: Commit** `feat(site): greyscale site photos from the approved set`

Upscaling to about 2400px (Real-ESRGAN) stays in P6. The sources are 1122–1733px, which is enough for a phone at 3x.

---

### Task 4: Catalog reads and demo data

**Files:**

- Create: `packages/db/migrations/0003_search_normalize.sql` (via `pnpm db:generate --custom`), `packages/db/src/catalog.ts`, `packages/db/src/catalog.test.ts`, `packages/db/src/demo.ts`, `scripts/seed-demo.ts`
- Modify: `packages/db/package.json` (export `./catalog` and `./demo`), root `package.json` (`db:seed:demo`), `apps/web/e2e/global-setup.ts` (call `seedDemo` without uploads), `.env.example` (`S3_PUBLIC_URL=http://localhost:8333/public`)

**Interfaces:**

- Consumes: `CatalogQuery`, `Occasion`, `normalizeArabic`, `sizeSpan`, `codeFromSearch` (Task 2), `OpeningHours` (Task 1).
- Produces:
  - SQL `nl_normalize(text) RETURNS text IMMUTABLE`, doing the same mapping as `normalizeArabic`.
  - **Listed rule:** a product is listed when `is_visible`, and some variant has at least one `available` size **and** at least one image with `status = 'READY'` and `processed_key IS NOT NULL`. A variant with no ready image is left out of the product entirely. A variant with ready images and no available size stays (sold-out colour). The display key is always `processed_key`. P6 writes it, including when the family picks the original.
  - `type CardColor = { nameAr: string; nameEn: string | null; hex: string }`
  - `type CatalogCard = { code: string; nameAr: string; nameEn: string | null; price: number | null; isNew: boolean; sizeSpan: string; colors: CardColor[]; coverKey: string }`
  - `type CatalogFacets = { types: { key: string; nameAr: string; nameEn: string; count: number }[]; sizes: { systemKey: string; nameAr: string; nameEn: string; values: { size: string; count: number }[] }[]; colors: CardColor[] }`. Each facet counts with every filter applied except its own, so a chip never leads to an empty page by surprise.
  - `listCatalog(db: Db, q: CatalogQuery, pageSize = 24): Promise<{ items: CatalogCard[]; total: number; facets: CatalogFacets }>`. Search matches `nl_normalize(name_ar)`, `lower(name_en)` and `code`. Sort `newest` is `created_at DESC, code DESC`. Price sorts put nulls last.
  - `newArrivals(db: Db, limit = 4): Promise<CatalogCard[]>`
  - `type ProductDetail = { code; nameAr; nameEn; descriptionAr; descriptionEn; materialAr; materialEn; price; isNew; occasions: Occasion[]; type: { key; nameAr; nameEn }; systemValues: string[]; variants: { id: string; nameAr: string; nameEn: string | null; hex: string; sizes: { size: string; available: boolean }[]; imageKeys: string[] }[]; updatedAt: Date }`. Variants are in `position` order, sizes in system order, and images in `position` order.
  - `getListedProduct(db: Db, code: string): Promise<ProductDetail | null>`. It returns null for unknown, hidden or unlisted products.
  - `completeTheLook(db: Db, p: ProductDetail, limit = 4): Promise<CatalogCard[]>` returns listed products that share an occasion with `p` but have a different type, newest first.
  - `type ShopInfo = { whatsappNumber: string; addressAr: string; addressEn: string; mapsUrl: string | null; openingHours: OpeningHours; timezone: string }` and `getShopInfo(db: Db): Promise<ShopInfo>`.
  - `listedCodes(db: Db): Promise<{ code: string; updatedAt: Date }[]>`
  - `DEMO: readonly DemoProduct[]` (the fixture, exported so tests compute expected results from it) and `seedDemo(db: Db, extra = 0): Promise<{ imageKeys: string[] }>`. It adds 10 demo products built from the mockup names, colours, sizes and prices (including one without a price, one with a sold-out colour, one hidden, and one with no ready image), and marks their images READY under `demo/{code}-{n}.svg`. `extra` adds that many more plain listed products, for paging tests. 8 of the 10 are listed. `scripts/seed-demo.ts` uploads a plain silhouette SVG for each key to the public bucket. It refuses to run when `SITE_PUBLIC=true`.

- [ ] **Step 1: Write the failing integration tests** (`createTestDb()` + `seed()` + `seedDemo()`)

```ts
test('only listed products show: visible, in stock, with a ready photo', async () => {
  const { items, total } = await listCatalog(db, parseCatalogQuery({}, null));
  expect(items.map((i) => i.code)).not.toContain(hiddenCode);
  expect(items.map((i) => i.code)).not.toContain(noPhotoCode);
  expect(total).toBe(8);
});
test('a sold-out colour keeps the product; its span covers the colours in stock', async () => {
  const p = await getListedProduct(db, soldOutColourCode);
  expect(p!.variants.some((v) => v.sizes.every((s) => !s.available))).toBe(true);
});
test('filters and facets', async () => {
  const r = await listCatalog(db, parseCatalogQuery({ size: 'XL', type: 'blazer' }, 'WEDDINGS'));
  expect(r.items.map((i) => i.nameAr).sort()).toEqual(
    expectedFromDemo({ occasion: 'WEDDINGS', type: 'blazer', size: 'XL' }),
  );
  expect(
    r.facets.sizes.find((s) => s.systemKey === 'letters')!.values.find((v) => v.size === '2XL')!.count,
  ).toBeGreaterThan(0);
});
test.each([['بليزر'], ['البليزر'], ['جاكت'], ['NAVY'], ['nl-0001']])(
  'search %s finds something (Review Focus 3)',
  async (q) => {
    expect((await listCatalog(db, parseCatalogQuery({ q }, null))).total).toBeGreaterThan(0);
  },
);
test('nl_normalize and normalizeArabic agree', async () => {
  for (const s of ['إسْكَارف', 'جاكيت جوخ', 'بدلة', 'مُوَظَّف']) {
    const { rows } = await pool.query('select nl_normalize($1) as n', [s]);
    expect(rows[0].n).toBe(normalizeArabic(s));
  }
});
test('price sort puts no-price last; paging is stable', async () => {
  const r = await listCatalog(db, parseCatalogQuery({ sort: 'price-asc' }, null), 3);
  expect(r.items.at(-1)!.price).not.toBeNull();
  const all = await listCatalog(db, parseCatalogQuery({ sort: 'price-asc' }, null), 50);
  expect(all.items.at(-1)!.price).toBeNull();
});
test('hidden and unknown codes are null', async () => {
  expect(await getListedProduct(db, hiddenCode)).toBeNull();
  expect(await getListedProduct(db, 'NL-9999')).toBeNull();
});
```

- [ ] **Step 2: Run** `pnpm --filter @newlook/db test catalog`. Expected: FAIL.
- [ ] **Step 3: Write the migration** (`nl_normalize` with `translate`, `regexp_replace` for tashkeel and the leading `ال`), then `pnpm db:migrate`.
- [ ] **Step 4: Implement** `catalog.ts` and `demo.ts` with Drizzle's query builder, plus `sql` for `nl_normalize` and the `EXISTS` checks. No N+1 queries: one query for the page, one for the facets, and one for the variants of the page's products.
- [ ] **Step 5: Run** `pnpm --filter @newlook/db test`. Expected: PASS. Then `pnpm db:seed:demo` locally, and check that `curl -sI $S3_PUBLIC_URL/demo/<a key>.svg` returns `200`.
- [ ] **Step 6: Commit** `feat(db): catalog reads, Arabic search normalization and demo data`

---

### Task 5: Site shell: header, menu, footer, language, open status, 404

**Files:**

- Create: `apps/web/src/lib/site/{cache-tags.ts,data.ts,paths.ts,paths.test.ts,media.ts}`, `apps/web/src/components/site/{Header.tsx,SideMenu.tsx,Footer.tsx,LanguageSwitch.tsx,OpenStatus.tsx,Icon.tsx,ProductCard.tsx,Price.tsx,site.module.css}`, `apps/web/e2e/site-shell.spec.ts`
- Modify: `apps/web/src/proxy.ts` (language memory), `apps/web/src/app/[locale]/layout.tsx`, `apps/web/src/app/[locale]/not-found.tsx`, `apps/web/src/i18n/messages/{ar,en}.json`, `apps/web/package.json` (`@tabler/icons-react`)

**Interfaces:**

- Consumes: Task 1 (`openStatus`, `formatClock`), Task 2 (`whatsappLink`, `formatPrice`), Task 4 (all reads).
- Produces:
  - `TAGS = { products: 'products', settings: 'settings' } as const`. P5 calls `updateTag(TAGS.products)` after any product edit, and `updateTag(TAGS.settings)` after a settings edit.
  - `data.ts`: `shopInfo()`, `catalog(q)`, `arrivals()`, `product(code)`, `lookFor(p)`, `codes()`. Each is `'use cache'` with `cacheTag` of the right tag and `cacheLife('hours')`, and calls `getDb()` inside.
  - `paths.ts`:
    - `localePath(locale: AppLocale, path: string): string` (`/p/NL-0142` → `/en/p/NL-0142`)
    - `switchHref(pathname: string, search: string, to: AppLocale): string`. It keeps the same page and query. Switching to Arabic adds `lang=ar`, which the proxy reads.
    - `LANG_COOKIE = 'nl_lang'`
  - `mediaUrl(key: string): string` returns `${S3_PUBLIC_URL}/${key}`. Product photos render with `<img loading="lazy" decoding="async">` and width/height set. They are not resized until P6.
  - `<Header variant="home" | "catalog" | "product" locale />`
    - Mobile, as in the frozen screens: the menu button, the logo, EN/عربي, then a variant icon: WhatsApp (home), search (catalog), back and share (product).
    - Desktop (≥ 1024px): the nav links "الرئيسية، التشكيلة، حكايتنا، في خدمتك، زورنا", the language link, and the "واتساب" button.
  - `<SideMenu>` is a client `<dialog>` that matches `StateMenu`. It has the links, the occasions, `<OpenStatus>`, the WhatsApp button, and the language line. It closes on Escape, on outside tap and on navigation, and returns focus to the menu button.
  - `<OpenStatus hours timezone locale variant="badge" | "line" />` is a client component. It renders a fixed-size empty slot on the server, then the status after hydration, and updates every minute. It shows "مفتوح دلوقتي" with the success dot, or "مقفول دلوقتي · بيفتح الساعة {time}". The menu adds "· لحد {time}".
  - `<ProductCard card locale />` matches the catalog card: photo on `product-bg`, the "جديد" badge, name, size span, price or "اسأل عن السعر", and colour dots.
  - Proxy language memory: `/` with `nl_lang=en` redirects `307` to `/en`. Any `/en/...` response sets `nl_lang=en`. Any request with `?lang=ar` sets `nl_lang=ar` and redirects to the same URL without the parameter. No other path ever redirects by cookie.

- [ ] **Step 1: Write the failing tests**
  - `paths.test.ts`: `switchHref('/p/NL-0142', '?color=x', 'en')` is `/en/p/NL-0142?color=x`. `switchHref('/en/collection/work', '?size=XL', 'ar')` is `/collection/work?lang=ar&size=XL`. `localePath('en', '/')` is `/en`.
  - `site-shell.spec.ts` (Pixel 7):
    1. The menu opens, lists the five links and four occasions, and closes on Escape with focus back on the button.
    2. EN from `/collection/work` lands on `/en/collection/work`.
    3. After visiting `/en`, a fresh `/` lands on `/en`. Then "عربي" lands on `/` and stays there on reload.
    4. A shared `/p/<code>` opens in Arabic even with `nl_lang=en`.
    5. `/does-not-exist` is a 404 with "الشماعة دي فاضية", the hanger photo, and the "شوف التشكيلة" link to `/collection`.
    6. With the clock faked to 00:30 Cairo (`page.clock.setFixedTime`), the menu shows "مقفول دلوقتي · بيفتح الساعة ١٢ الظهر".
- [ ] **Step 2: Run** `pnpm --filter @newlook/web test paths && pnpm --filter @newlook/web test:e2e site-shell`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above. Copy comes from `p2-site-copy.md` (Main, StateMenu, NotFound, and the desktop headers and footers). Icons are imported one by one from `@tabler/icons-react` with `stroke={1.5}`.
- [ ] **Step 4: Run** the same commands, then `pnpm lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site): header, side menu, footer, language memory, open status and 404`

---

### Task 6: Home

**Files:**

- Create: `apps/web/src/app/[locale]/home/{Hero.tsx,Occasions.tsx,NewArrivals.tsx,Numbers.tsx,Story.tsx,Service.tsx,Visit.tsx,home.module.css}`, `apps/web/e2e/site-home.spec.ts`
- Modify: `apps/web/src/app/[locale]/page.tsx` (replace the P3 placeholder), `apps/web/e2e/locale.spec.ts` (the home h1 is now "أناقة الرجل / بخبرة ٤٠ سنة"), messages

**Interfaces:**

- Consumes: `arrivals()`, `shopInfo()`, `<ProductCard>`, `<OpenStatus>`, `formatClock`, `yearsOfExpertise`, `whatsappLink`, `OCCASIONS`, `catalogHref`, `/photos/*.jpg`.
- Produces the home sections in the frozen order: Hero, Occasions, New arrivals, Numbers, Story (`id="story"`), Service (`id="service"`), Visit (`id="visit"`).
  - Photos are `next/image` with `sizes` set. Only the hero is `priority`.
  - The hero uses `hero-mobile` under 1024px and `hero-desktop` above, with `<picture>`-style art direction (`getImageProps`).
  - "Explore the collection" goes to `/collection`. Each occasion card goes to `/collection/{slug}`.
  - The visit hours line is built from the settings: "كل يوم من {open} لـ {close}" / "Open daily, {open} to {close}".
  - If New arrivals is empty, the section is not rendered.

- [ ] **Step 1: Write the failing e2e** (`site-home.spec.ts`, demo data):
  1. The h1 reads "أناقة الرجل بخبرة ٤٠ سنة" in Arabic and "The Gentleman’s Wardrobe Forty years of expertise" in English.
  2. The four occasion cards link to `/collection/weddings|work|casual|winter`, and the weddings card's subtitle is "بليزر، قميص، بنطلون قماش" (NLK-38).
  3. New arrivals shows 4 cards. The demo product without a price shows "اسأل عن السعر".
  4. The visit section shows the address and the "كل يوم من ١٢ الظهر لـ ١٢ بالليل" line from the settings, and "كلّمنا واتساب" has `href` starting `https://wa.me/201000000000`.
  5. The page has no text "صورة مؤقتة", and no crimson (`rgb(200, 16, 46)`) text on a charcoal background (computed-style check on every text node in dark sections).
  6. At 1440×900 the desktop nav is visible and the menu button is hidden.
- [ ] **Step 2: Run** `pnpm --filter @newlook/web test:e2e site-home locale`. Expected: FAIL.
- [ ] **Step 3: Implement** the sections against `Main.dc.html` (390px) and `DeskMain.dc.html` (1440px). The type scale comes from `brand/tokens.json` `typeScale` with `clamp()`.
- [ ] **Step 4: Run** the e2e again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site): home page`

---

### Task 7: Catalog, filters and search

**Files:**

- Create: `apps/web/src/app/[locale]/collection/[[...occasion]]/{page.tsx,loading.tsx,Filters.tsx,SortSelect.tsx,SearchBox.tsx,EmptyState.tsx,catalog.module.css}`, `apps/web/e2e/site-catalog.spec.ts`
- Modify: messages, `Header.tsx` (the search button toggles `SearchBox`)

**Interfaces:**

- Consumes: `parseCatalogQuery`, `catalogHref`, `codeFromSearch`, `nearestSize`, `occasionFromSlug` (Task 2), `catalog()` (Task 5), `<ProductCard>`.
- Produces:
  - Routes: `/collection` (all), `/collection/{slug}`, plus `/en`. Anything else under `/collection/` is a 404.
  - The page is a Server Component that reads `searchParams`. The grid sits inside `<Suspense fallback={<loading skeleton>}>`. The skeleton follows `StateLoading`: text first, grey photo boxes.
  - If `q` matches a code with `codeFromSearch` and that product is listed, the page redirects `307` to `/p/{code}`.
  - Filters, mobile (`Catalog.dc.html`):
    - Occasion tabs, including "الكل".
    - "النوع" chips (the types in the facets).
    - "مقاسي": the three sizes with the most pieces, then "مقاسات تانية" (a `<details>` with the rest), grouped by system when both appear.
    - The count line, and the sort control.
  - Filters, desktop (`DeskCatalog.dc.html`): a sidebar `<form method="get">` with type checkboxes, sizes grouped "بليزر وجواكيت وتيشيرتات" / "قمصان وبنطلونات" (labels built from the facet's system), colour swatches with the colour name as `aria-label`, and "امسح الفلاتر".
  - Every chip is an `<a href={catalogHref(...)}>` with `aria-pressed` styling. JavaScript only auto-submits the desktop form and the sort select.
  - Below the grid: "بتشوف {shown} من {total}", then "اعرض أكتر" when there are more, then "مش لاقي مقاسك؟ اسألنا واتساب".
  - The empty state follows `StateCatalogEmpty`:
    - The title picks `titleType`, `titleSize` or `titleAny`.
    - The body text is the frozen one.
    - The buttons are "اسألنا على واتساب", "شوف مقاس {size} ({count})" from `nearestSize` over the size facet, and "امسح الفلاتر".
  - Metadata: the title is the occasion name or "التشكيلة", with `alternates` for the same path. Pages with any filter or `q` are `noindex`.

- [ ] **Step 1: Write the failing e2e** (`site-catalog.spec.ts`, demo data):
  1. `/collection/weddings` has the h1 "أفراح ومناسبات" and the weddings tab selected, and every card links to `/p/NL-`.
  2. Tapping "XL" updates the URL to `?size=XL`, and the count line reads "… متوفر منها XL".
  3. Tapping a type chip, then another occasion tab, keeps `size=XL` and resets the page.
  4. `?type=overcoat&size=4XL` shows "مفيش بالطو 4XL دلوقتي", a "شوف مقاس 3XL (…)" link, and "امسح الفلاتر", which lands on `/collection/winter`.
  5. The search box "جاكت" finds the demo "جاكيت جوخ". Searching "nl0001" lands on `/p/NL-0001`. Searching "42" stays on the catalog (Review Focus 2).
  6. `/collection/fr` is a 404. `?page=-3&sort=hack&size=99` renders page 1 with no error (Review Focus 4).
  7. The same filters work with JavaScript disabled (`test.use({ javaScriptEnabled: false })`): tapping chips and submitting the desktop form changes the results.
  8. With `seedDemo(db, 22)` (30 listed products), "بتشوف ٢٤ من ٣٠" and "اعرض أكتر" leads to page 2 with 6 cards.
- [ ] **Step 2: Run** `pnpm --filter @newlook/web test:e2e site-catalog`. Expected: FAIL.
- [ ] **Step 3: Implement** against `Catalog.dc.html`, `CatalogEn.dc.html`, `DeskCatalog.dc.html`, `StateCatalogEmpty.dc.html` and `StateLoading.dc.html`.
- [ ] **Step 4: Run** the e2e again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site): catalog with filters, search and the empty state`

---

### Task 8: Product page and the WhatsApp order

**Files:**

- Create: `apps/web/src/app/[locale]/p/[code]/{page.tsx,Gallery.tsx,Picker.tsx,ShareButton.tsx,product.module.css}`, `apps/web/e2e/site-product.spec.ts`
- Modify: messages, `proxy.ts` (code canonicalization)

**Interfaces:**

- Consumes: `product()`, `lookFor()`, `shopInfo()` (Task 5), `orderMessage`, `whatsappLink`, `formatPrice`, `sizeSpan` (Task 2), `mediaUrl`, `localePath`.
- Produces:
  - In the proxy, `/p/nl-0142`, `/p/NL-142` and `/p/NL-٠١٤٢` redirect `308` to `/p/NL-0142` (`parseProductCode` + `formatProductCode`). A product that isn't listed is a 404.
  - `<Gallery images alt />` is client: a horizontal `scroll-snap` strip, a "١ / ٤" counter that follows the scroll, and the "جديد" badge. On desktop it is a thumbnail column (`DeskProduct`). Only the first image is eager.
  - `<Picker product locale whatsappNumber siteUrl />` is client and follows `Product.dc.html`:
    - The colour buttons start on the first colour that has an available size. Choosing a colour swaps the gallery and the sizes.
    - Sold-out sizes are struck through with `aria-disabled` and the `"{size} خلصان"` label. One size can be chosen.
    - The CTA is "اختار المقاس واطلب على واتساب" until a size is chosen. Then it is "اطلب مقاس {size} على واتساب", linking to `whatsappLink(number, orderMessage(...))`.
    - The message preview box shows the exact text.
    - An all-sold-out colour shows the `StateSoldOut` block, with "شوف لون {color}" switching to the first colour in stock.
    - `?color=<variant id>` preselects a colour, so a shared link opens on that colour.
  - The rest of the page:
    - "جرّبه في المحل" goes to `/#visit`. The alterations line is the frozen one.
    - "التفاصيل" shows the description. The section is not rendered when there is no description.
    - "كمّل الطقم" shows up to 4 cards from `lookFor`. The section is not rendered when there are none.
  - `<ShareButton>` uses `navigator.share({ title, url })` and falls back to the clipboard with "اللينك اتنسخ". "اللينك اتنسخ" shows only after the clipboard took the link; otherwise the link shows in a selected box labelled "انسخ اللينك ده", with "اقفل" (change 2026-12-04).
  - On `/en`, every product field falls back to Arabic when its English value is null. The fallback renders inside `<span lang="ar" dir="rtl">`.

- [ ] **Step 1: Write the failing e2e** (`site-product.spec.ts`, demo data):
  1. The h1, "كود NL-…", the price, and "يناسب: …" with the occasion names in order.
  2. The CTA reads "اختار المقاس واطلب على واتساب". After choosing 42 it reads "اطلب مقاس 42 على واتساب", and its `href` decodes to exactly `orderMessage({ locale: 'ar', name, code, color, size: '42', url: SITE_URL + '/p/' + code })`.
  3. A sold-out size can't be chosen, and its accessible name ends in "خلصان".
  4. Switching colour changes the first image `src` and resets the chosen size if it's sold out in the new colour.
  5. The demo product with an all-sold-out colour shows "اللون ده خلصان" and "كل مقاسات اللون … خلصت" when that colour is chosen, and "شوف لون …" switches to the colour in stock.
  6. `/p/nl-0001` redirects to `/p/NL-0001`. The hidden demo product and `/p/NL-9999` are 404s.
  7. On `/en/p/<untranslated code>` the h1 is the Arabic name with `lang="ar"`, and the WhatsApp text starts "Hello, I’d like to order:" followed by the Arabic name (Review Focus 5).
  8. "كمّل الطقم" cards don't include the product itself or its own type.
- [ ] **Step 2: Run** `pnpm --filter @newlook/web test:e2e site-product`. Expected: FAIL.
- [ ] **Step 3: Implement** against `Product.dc.html`, `ProductEn.dc.html`, `DeskProduct.dc.html` and `StateSoldOut.dc.html`.
- [ ] **Step 4: Run** the e2e again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site): product page with colour, size and the WhatsApp order`

---

### Task 9: SEO: metadata, Open Graph, structured data, sitemap, robots

**Files:**

- Create: `apps/web/src/lib/seo/jsonld.ts`, `apps/web/src/lib/seo/jsonld.test.ts`, `apps/web/src/app/sitemap.ts`, `apps/web/src/app/robots.ts`, `apps/web/e2e/site-seo.spec.ts`
- Modify: the `generateMetadata` of home, catalog and product, and `layout.tsx` (default OG image `/photos/og.jpg`)

**Interfaces:**

- Consumes: `alternates` (P3), `shopInfo()`, `product()`, `codes()`, `mediaUrl`.
- Produces:
  - `localBusinessJsonLd(shop: ShopInfo, locale, siteUrl): object` returns a schema.org `ClothingStore` with the name, address, telephone (the WhatsApp number in `+20…` form), `openingHoursSpecification` from the settings, URL and logo.
  - `productJsonLd(p: ProductDetail, locale, siteUrl): object` returns a `Product` with name, sku (the code), image URLs, and `offers` only when there is a price (`priceCurrency: 'EGP'`, `availability: InStock` when any size is available).
  - Metadata:
    - Every page has a title, a description, `alternates` (canonical plus `hreflang`), and `openGraph` (the type, the locale `ar_EG`/`en_US`, and the image: the product cover or `og.jpg`).
    - The product description is the first 155 characters of its description, or "{type} من نيو لوك للملابس الراقية في العجمي".
  - `sitemap.ts` lists home, `/collection`, the four occasions and every listed product, in both languages with `alternates.languages`. It is **empty** while `SITE_PUBLIC !== 'true'`.
  - `robots.ts` returns `Disallow: /` while hidden. When public, it allows everything except `/admin`, and adds the sitemap URL.

- [ ] **Step 1: Write the failing tests**
  - `jsonld.test.ts`: the product with no price has no `offers`. The opening hours `12:00–24:00` become `opens: '12:00', closes: '23:59'`. The telephone is `+201000000000`.
  - `site-seo.spec.ts`:
    - The home JSON-LD parses and is a `ClothingStore`.
    - The product page has `og:image` pointing to its cover and `og:title` set to the name.
    - The `hreflang` links on the product point to `/p/` and `/en/p/`.
    - `/sitemap.xml` has no `<url>` and `/robots.txt` has `Disallow: /` (hidden).
    - With `SITE_PUBLIC=true` (a separate Playwright project on its own port), the sitemap lists the listed demo codes and none of the hidden ones.
- [ ] **Step 2: Run** `pnpm --filter @newlook/web test jsonld && pnpm --filter @newlook/web test:e2e site-seo`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same commands. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site): metadata, Open Graph, JSON-LD, sitemap and robots`

---

### Task 10: The whole path, on a real phone

**Files:**

- Create: `apps/web/e2e/site-journey.spec.ts`
- Modify: `README.md` (P4 pages, `pnpm db:seed:demo`, `S3_PUBLIC_URL`), `CLAUDE.md` ("Where we are"), `docs/workflow.md` §8 (status), `docs/plans/2026-12-04-p4-site-catalog.md` (status line)

- [ ] **Step 1: Write the journey e2e:** home → "أفراح ومناسبات" → filter XL → open a product → choose a colour and XL → check the WhatsApp `href` → EN → the same product in English → back to Arabic. Run it in both the mobile (Pixel 7) and desktop (1440×900) projects.
- [ ] **Step 2: Run** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @newlook/web test:e2e`. Expected: all green, locally and in CI.
- [ ] **Step 3: Real phone check** (Ibrahim's phone, same Wi-Fi, `pnpm --filter @newlook/web dev --hostname 0.0.0.0`, demo data, `WHATSAPP_NUMBER` set to Ibrahim's own number):
  1. Every page against its frozen board, side by side, in Arabic and English. Record a screenshot pair per board in the Linear issue.
  2. Send a real order from the product page. It arrives in WhatsApp with the name, code, colour, size and a link that opens the same product and colour.
  3. Throttle to slow 3G in desktop Chrome on the same build: the text shows first and the photos load one by one (`StateLoading`).
- [ ] **Step 4: Spot Lighthouse** (mobile, on `pnpm build && pnpm start`): note Performance, Accessibility, Best Practices and SEO for `/`, `/collection` and one product in the Linear issue. Fix anything under 90 in Accessibility now. Performance tuning is P7.
- [ ] **Step 5: Commit** `test(site): the full customer journey; docs: P4 status`

---

## P4 is done when

- Every site board on the frozen canvas (home, catalog, product, 404, the menu, closed, sold out, empty, loading) is built in Arabic and English, on mobile and desktop, and matches side by side on Ibrahim's phone.
- A WhatsApp order sent from Ibrahim's phone arrives with the right product, colour, size and link.
- CI is green on `main`: lint, typecheck, unit, integration and e2e (`site-*` specs included).
- The new copy table above is approved, and NLK-38 is in the messages.
- Each task has a closed Linear issue under P4 with its evidence (test output, screenshot pairs, the Lighthouse numbers).

## Notes for P5 and P6

- After any product, variant, size or image change, P5 calls `updateTag('products')`. After a settings change, it calls `updateTag('settings')`.
- P6 writes `processed_key` (public bucket) and `status = 'READY'` for every image that should show, including the case where the family keeps the original. P4 shows nothing else.
- `S3_PUBLIC_URL` is the public bucket's base URL. In production, Caddy will serve it (P8).
