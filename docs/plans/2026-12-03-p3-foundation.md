# P3 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **ملخص بالعربي:** دي خطة مرحلة P3 (الأساس). فيها 8 مهام بالترتيب. كل مهمة فيها الملفات، والدوال وشكلها، والتستات اللي لازم تفشل الأول وبعدين تعدّي. الخطة مكتوبة بالإنجليزي عشان تبقى جزء من الـ repo وتتقري في الـ CV. في آخر المرحلة: `docker compose up` بيشغّل كل حاجة، والتستات خضرا في CI، وتقدر تعمل login.

> **Status: done (2026-12-04).** Later changes: object storage is SeaweedFS, not MinIO (ADR 0004); login is by username; host ports are 15432 (Postgres) and 16379 (Redis).

> **Change 2026-12-03 (Ibrahim):** the database layer uses **Drizzle ORM + drizzle-kit SQL migrations** instead of Prisma. Prisma 7 needs engine binaries for migrations that the build environment cannot download. Read "Prisma model" below as a Drizzle table in `packages/db/src/schema.ts`, `prisma migrate` as `drizzle-kit generate` plus `pnpm --filter @newlook/db migrate`, and `P2002` as a Postgres unique-violation error. Seeds run with `pnpm db:seed` (tsx).

**Goal:** A running, tested skeleton of New Look: monorepo, local infra in Docker, the full database schema with real size data, admin login with two roles, Arabic/English routing with the frozen brand tokens, and CI.

**Architecture:** pnpm + Turborepo monorepo (approach A in the spec). `apps/web` is one Next.js App Router app for the public site and `/admin`. `packages/core` holds pure domain logic (sizes, product codes) with no I/O. `packages/db` owns the Prisma schema, migrations and seed. `apps/worker` and `services/ai` are created as empty, buildable shells now and filled in P6.

**Tech Stack:** Node 22 LTS, pnpm 9, Turborepo, TypeScript (strict), Next.js (App Router), next-intl, Prisma + PostgreSQL 16, Redis 7, MinIO, Caddy, Vitest, Playwright, ESLint + Prettier, argon2, GitHub Actions. Pin exact versions in the first task, at the time of implementation.

**Spec:** `docs/spec/new-look-design.md` (sections 4, 5, 7, 8, 10, 12), with `docs/decisions.md`, `brand/tokens.json` and `docs/workflow.md`.

## Global Constraints

- Self-hosted only: no managed services and no third-party SaaS at runtime. Fonts are self-hosted, not loaded from Google at runtime.
- Arabic is the default locale at `/` (RTL). English is at `/en` (LTR). The admin is Arabic only, at `/admin`.
- Fonts: Arabic headings Amiri 700, Arabic body IBM Plex Sans Arabic (400/500/600). English headings Playfair Display (600/700), English body IBM Plex Sans (400/500/600).
- Colours come only from `brand/tokens.json`. Crimson `#C8102E` is never a text colour on charcoal; use `#F05A70` (crimson-light) for that.
- Size systems are **data**, not code enums. Seed values:
  - Letters, in this display order: `S, M, L, XL, 2XL, 3XL, 4XL`. Admin input also accepts `XXL`, `XXXL`, `XXXXL`, and converts them to `2XL`, `3XL`, `4XL`.
  - Numbers: `30` to `54`, in steps of 1.
  - Default ranges by type:
    - shirts (قمصان): numbers `36`→`54`.
    - fabric trousers, jeans and gabardine (بنطلونات قماش، جينز، جبردين): numbers `30`→`50`.
    - blazers, wool jackets, leather jackets, overcoats, t-shirts and sweaters (بليزرات، جواكيت جوخ، جواكيت جلد، بالطوهات، تيشيرتات، بلوفرات): letters `S`→`4XL`.
- Product price is nullable. A null price shows "اسأل عن السعر" / "Price on request".
- `VariantSize.quantity` exists, is nullable, and is unused.
- Roles: `OWNER` (Ibrahim) and `EDITOR`. Only `OWNER` can change shop settings, users, or the public/hidden switch.
- Hidden launch: every environment starts hidden (`SITE_PUBLIC=false`). The guard itself is built in P8, but the setting exists from P3.
- WhatsApp number in `ShopSettings` is seeded from `.env` (Ibrahim's number until launch day).
- Shop timezone: `Africa/Cairo`. Opening hours are seeded as 12:00–24:00 daily.
- Secrets live in `.env`, outside Git. `.env.example` documents every key.
- No copy anywhere about low prices, sales, discounts, or that the site is a gift.

## Review Focus

These are the inputs most likely to break for a real person, though no task's main tests cover them. Each one has its test added to the task that owns the code.

1. **Arabic-Indic digits in size input.** The family types sizes on Arabic phone keyboards, for example "٤٢" or "٤ XL". Expected: they are read as `42` and `4XL` (Task 3: `normalizeSize`).
2. **Messy letter sizes.** Input like " xxl", "2xl", "XXXXL", "xl " should become `2XL`, `2XL`, `4XL`, `XL`. Unknown input such as "5XL" or "XS" must be rejected with a clear error, never stored silently (Task 3).
3. **Running the seed twice.** Running the seed again on a database that already has data must not duplicate size systems or settings, and must not overwrite a WhatsApp number changed in the admin (Task 5).
4. **Login brute force and shared phones.** Ten wrong passwords in a row must lock that account and IP for 15 minutes. Logging in on one phone must not log another phone out (Task 6).
5. **Locale edge cases.** `/en/` with a trailing slash, `/EN`, and an unknown `/fr` must not crash. The first two go to English; `/fr` is a 404. `<html>` must always carry the right `lang` and `dir` (Task 7).

---

## File Structure

```
.
├── package.json, pnpm-workspace.yaml, turbo.json, tsconfig.base.json
├── .eslintrc.cjs, .prettierrc, .editorconfig, .nvmrc, .env.example
├── docker-compose.yml               # postgres, redis, minio, caddy (+ web in prod profile)
├── infra/caddy/Caddyfile
├── apps/web/                        # Next.js: site + /admin
│   ├── src/app/[locale]/…           # public pages (ar default, en)
│   ├── src/app/admin/…              # admin (ar only)
│   ├── src/i18n/{routing.ts,request.ts,messages/ar.json,messages/en.json}
│   ├── src/lib/auth/{password.ts,session.ts,rate-limit.ts,guard.ts}
│   ├── src/lib/seo/alternates.ts
│   ├── src/styles/tokens.css        # generated from brand/tokens.json
│   └── e2e/*.spec.ts
├── apps/worker/                     # shell, filled in P6
├── services/ai/                     # Python FastAPI shell, filled in P6
├── packages/core/src/{sizes.ts,product-code.ts,index.ts} + tests
├── packages/db/prisma/{schema.prisma,seed.ts,migrations/} + src/client.ts + tests
├── scripts/gen-tokens.ts            # brand/tokens.json → tokens.css
├── brand/tokens.json                # copied from the Claude project (source of truth)
└── .github/workflows/ci.yml
```

---

### Task 1: Monorepo skeleton and toolchain

**Files:**

- Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `.eslintrc.cjs`, `.prettierrc`, `.editorconfig`, `.nvmrc` (`22`), `.gitignore`
- Create: `packages/core/{package.json,tsconfig.json,vitest.config.ts,src/index.ts,src/index.test.ts}`
- Create: `apps/web` via `create-next-app` (TypeScript, App Router, `src/`, no Tailwind, ESLint)
- Create: `apps/worker/{package.json,src/index.ts}` with `export {}`, and `services/ai/{pyproject.toml,app/main.py}` with a FastAPI `GET /health` returning `{"ok": true}`

**Interfaces:**

- Produces: root scripts `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, each running through Turbo across all workspaces. Package names are `@newlook/web`, `@newlook/core`, `@newlook/db` and `@newlook/worker`.

- [ ] **Step 1: Write the failing test** in `packages/core/src/index.test.ts`

```ts
import { CORE_VERSION } from './index';
test('core package is wired', () => {
  expect(CORE_VERSION).toBe('0.1.0');
});
```

- [ ] **Step 2: Run** `pnpm --filter @newlook/core test`. Expected: FAIL, because `CORE_VERSION` is not exported.
- [ ] **Step 3: Implement** `export const CORE_VERSION = '0.1.0'` and the workspace configs. Strict TS everywhere (`"strict": true, "noUncheckedIndexedAccess": true`).
- [ ] **Step 4: Run** `pnpm lint && pnpm typecheck && pnpm test`. Expected: all pass.
- [ ] **Step 5: Commit** `chore: monorepo skeleton with turbo, ts strict, vitest`

---

### Task 2: Local infrastructure in Docker Compose

**Files:**

- Create: `docker-compose.yml`, `infra/caddy/Caddyfile`, `.env.example`, `scripts/wait-for-infra.ts`
- Test: `scripts/wait-for-infra.test.ts` (integration, tagged `@infra`)

**Interfaces:**

- Produces these services with healthchecks:
  - `postgres` (16, db `newlook`, port 5432).
  - `redis` (7, port 6379).
  - `minio` (port 9000, with buckets `originals` and `public` created by a one-shot `minio-init` service).
  - `caddy` (port 80, reverse proxy to `web:3000`, under the `prod` profile only).
- Env keys: `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_ORIGINALS`, `S3_BUCKET_PUBLIC`, `SESSION_SECRET`, `OWNER_EMAIL`, `OWNER_PASSWORD`, `WHATSAPP_NUMBER`, `SITE_PUBLIC=false`, `SITE_URL`.
- Produces `waitForInfra(): Promise<{ postgres: true; redis: true; minio: true }>`, which retries for up to 30 s and throws, naming the failing service.

- [ ] **Step 1: Write the failing test.** `waitForInfra()` resolves with all three set to `true` when the compose stack is up.
- [ ] **Step 2: Run** `pnpm test:infra` with the stack down. Expected: FAIL, naming `postgres`.
- [ ] **Step 3: Implement** the compose file, Caddyfile and `waitForInfra`. Data lives in named volumes. No service is exposed beyond localhost in dev.
- [ ] **Step 4: Run** `docker compose up -d && pnpm test:infra`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(infra): docker compose for postgres, redis, minio, caddy`

---

### Task 3: Size logic in `packages/core`

**Files:**

- Create: `packages/core/src/sizes.ts`, `packages/core/src/sizes.test.ts`

**Interfaces:**

- Produces:
  - `type SizeSystemDef = { key: string; kind: 'letters' | 'numbers'; values: string[] }`
  - `normalizeSize(input: string, system: SizeSystemDef): string`. It trims, uppercases, converts Arabic-Indic digits (`٠-٩`) and Persian digits (`۰-۹`) to ASCII, and maps the aliases `XXL→2XL`, `XXXL→3XL`, `XXXXL→4XL`. It throws `UnknownSizeError` (with `.input`) if the result is not in `system.values`.
  - `expandRange(system: SizeSystemDef, from: string, to: string): string[]`. Both ends are normalized and inclusive, in `system.values` order. It throws `InvalidRangeError` if `from` comes after `to`.
  - `compareSizes(system: SizeSystemDef, a: string, b: string): number`.
  - `formatRange(sizes: string[]): string`. It returns `"M – 3XL"` (en dash with spaces), or one value if there is only one.

- [ ] **Step 1: Write the failing tests** with the spec's values

```ts
const letters = {
  key: 'letters',
  kind: 'letters',
  values: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'],
} as const;
const numbers = {
  key: 'numbers',
  kind: 'numbers',
  values: Array.from({ length: 25 }, (_, i) => String(30 + i)),
} as const;

test('aliases', () => {
  expect(normalizeSize('XXL', letters)).toBe('2XL');
  expect(normalizeSize(' xxxxl ', letters)).toBe('4XL');
  expect(normalizeSize('2xl', letters)).toBe('2XL');
});
test('arabic digits', () => {
  expect(normalizeSize('٤٢', numbers)).toBe('42');
  expect(normalizeSize('٤XL', letters)).toBe('4XL');
});
test('unknown sizes are rejected', () => {
  expect(() => normalizeSize('5XL', letters)).toThrow(UnknownSizeError);
  expect(() => normalizeSize('XS', letters)).toThrow(UnknownSizeError);
  expect(() => normalizeSize('56', numbers)).toThrow(UnknownSizeError);
});
test('ranges', () => {
  expect(expandRange(numbers, '36', '54')).toHaveLength(19);
  expect(expandRange(letters, 'S', 'XXXXL')).toEqual(['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL']);
  expect(() => expandRange(letters, 'XL', 'M')).toThrow(InvalidRangeError);
  expect(formatRange(['M', 'L', 'XL', '2XL', '3XL'])).toBe('M – 3XL');
  expect(formatRange(['42'])).toBe('42');
});
```

- [ ] **Step 2: Run** `pnpm --filter @newlook/core test sizes`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `sizes.ts`. Pure functions only, with no I/O.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): size normalization and ranges`

---

### Task 4: Database schema

**Files:**

- Create: `packages/db/prisma/schema.prisma`, `packages/db/src/client.ts`, `packages/db/src/schema.test.ts` (integration)
- Create: `packages/core/src/product-code.ts` and its test

**Interfaces:**

- Produces these Prisma models (the spec's section 7, plus `Session` and `LoginAttempt` for Task 6):
  - `SizeSystem { id, key @unique, nameAr, nameEn, kind, values String[] }`
  - `ProductType { id, key @unique, nameAr, nameEn, sizeSystemId, defaultFrom, defaultTo }`
  - `Product { id, code @unique, nameAr, nameEn?, descriptionAr?, descriptionEn?, materialAr?, materialEn?, typeId, occasions Occasion[], price Int? (EGP, whole pounds), isNew, isVisible, sizeSystemId, rangeFrom, rangeTo, translationStatus (COMPLETE|MISSING|STALE), createdAt, updatedAt }`
  - `enum Occasion { WEDDINGS WORK CASUAL WINTER }`
  - `Variant { id, productId, colorNameAr, colorNameEn?, colorHex, position }`
  - `VariantSize { id, variantId, size, available Boolean, quantity Int? }`, with `@@unique([variantId, size])`
  - `ProductImage { id, variantId, originalKey, processedKey?, position, status (PENDING|PROCESSING|READY|FAILED), useOriginal Boolean @default(false) }`
  - `ShopSettings { id Int @id @default(1), whatsappNumber, addressAr, addressEn, mapsUrl?, openingHours Json, timezone @default("Africa/Cairo"), sitePublic Boolean @default(false) }`
  - `User { id, email @unique, name, passwordHash, role (OWNER|EDITOR), createdAt }`
  - `Session { id (hashed token) @id, userId, expiresAt, createdAt, userAgent? }`
  - `LoginAttempt { id, emailOrIp, succeeded, createdAt }`, with `@@index([emailOrIp, createdAt])`
  - `WalkInLog { id, createdAt, createdById }`
  - `AuditLog { id, userId, action, entity, entityId, diff Json, createdAt }`
- Produces `formatProductCode(n: number): string`, which returns `NL-0001` (4 digits, wider past 9999). Products get `code` from a Postgres sequence `product_code_seq` through a default expression in the migration. **[Claude's call:** the code format was left to the builder in the spec.]
- Produces `db` (a singleton PrismaClient) from `@newlook/db`.

- [ ] **Step 1: Write the failing tests**
  - Unit: `formatProductCode(142)` is `'NL-0142'`, and `formatProductCode(12345)` is `'NL-12345'`.
  - Integration, on a fresh test database:
    - Create a product with 2 variants and 3 sizes each. Reading it back gives 2 variants and 6 `VariantSize` rows.
    - `price` can be null.
    - Two products created back to back get different codes.
    - Inserting a duplicate `(variantId, size)` throws `P2002`.
- [ ] **Step 2: Run** `pnpm --filter @newlook/db test`. Expected: FAIL (no schema).
- [ ] **Step 3: Implement** the schema and migration with `prisma migrate dev --name init`. Add the sequence and default in the migration SQL.
- [ ] **Step 4: Run** the tests. Expected: PASS. `prisma validate` passes too.
- [ ] **Step 5: Commit** `feat(db): prisma schema for catalog, settings, auth, logs`

---

### Task 5: Seed with the real shop data

**Files:**

- Create: `packages/db/prisma/seed.ts`, `packages/db/src/seed.test.ts`

**Interfaces:**

- Consumes: the Task 3 size definitions (import the values from `@newlook/core`, so there is one source).
- Produces `seed(db): Promise<void>`. It is idempotent: it upserts by `key`, and it creates `ShopSettings` only if it is missing.
  - 2 `SizeSystem` rows: `letters` and `numbers`.
  - 10 `ProductType` rows (shirts, fabric trousers, jeans, gabardine, blazers, wool jackets, leather jackets, overcoats, t-shirts, sweaters), with the default ranges in Global Constraints and Arabic and English names.
  - `ShopSettings` with the address "العجمي – الهانوفيل، شارع رضوان" / "Radwan Street, Hanoville, Agami, Alexandria", opening hours `{ "daily": { "open": "12:00", "close": "24:00" } }`, the WhatsApp number from `WHATSAPP_NUMBER`, and `sitePublic: false`.
  - One `OWNER` user from `OWNER_EMAIL` and `OWNER_PASSWORD`, hashed with Task 6's `hashPassword`. Until Task 6 exists, inject the hash function as a parameter.

- [ ] **Step 1: Write the failing tests**
  - After `seed()`: shirts default to numbers `36`→`54`, blazers to letters `S`→`4XL`, and there is exactly one `ShopSettings` row with `sitePublic === false`.
  - Run `seed()` again after changing `whatsappNumber` to `201000000000`. Counts are unchanged, and the number is still `201000000000`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `seed.ts`. Wire it to `prisma db seed`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): idempotent seed with real size systems and shop settings`

---

### Task 6: Admin auth with two roles

**Files:**

- Create: `apps/web/src/lib/auth/{password.ts,session.ts,rate-limit.ts,guard.ts}` and tests
- Create: `apps/web/src/app/admin/login/page.tsx` (matches the frozen AdminLogin board), `apps/web/src/app/admin/login/actions.ts`, `apps/web/src/app/admin/page.tsx` (placeholder "المنتجات")
- Modify: `apps/web/src/middleware.ts` (admin routes need a session)

**Interfaces:**

- `hashPassword(plain: string): Promise<string>` and `verifyPassword(hash: string, plain: string): Promise<boolean>`, using argon2id.
- `createSession(userId: string, userAgent?: string): Promise<{ token: string; expiresAt: Date }>`. The token is 32 random bytes; the database stores only its SHA-256. The session lasts 30 days and slides when it is used.
- `validateSession(token: string): Promise<{ user: { id; name; role } } | null>`
- `invalidateSession(token: string): Promise<void>`
- `checkLoginAllowed(emailOrIp: string): Promise<{ allowed: boolean; retryAfterSec?: number }>`. It allows 10 failures in 15 minutes, counted in Redis, with `LoginAttempt` kept for the audit trail.
- `requireRole(role: 'OWNER' | 'EDITOR'): Promise<User>`, for server actions and route handlers. An `EDITOR` calling an `OWNER` action gets a 403.
- Cookie `nl_session`: `HttpOnly`, `Secure` in production, `SameSite=Lax`, `Path=/admin`.

- [ ] **Step 1: Write the failing tests**
  - Unit: `verifyPassword(await hashPassword('x'), 'x')` is true, and with `'y'` it is false.
  - Integration:
    - A valid login returns a session. A second login for the same user on another user agent leaves the first session valid.
    - An expired session returns null.
    - The 11th wrong password within 15 minutes returns `allowed: false` with `retryAfterSec` above 0.
    - An editor calling `requireRole('OWNER')` throws `ForbiddenError`.
  - e2e (Playwright):
    - `/admin` redirects to `/admin/login`.
    - A wrong password shows "الإيميل أو الباسورد مش مظبوط" (one message, which doesn't say which one was wrong).
    - A correct login lands on `/admin` with `<html lang="ar" dir="rtl">`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** The login form is a server action, with no client-side token handling.
- [ ] **Step 4: Run** unit, integration and e2e. Expected: PASS.
- [ ] **Step 5: Commit** `feat(auth): argon2 sessions, rate-limited login, owner/editor roles`

---

### Task 7: i18n routing, fonts and brand tokens

**Files:**

- Create: `apps/web/src/i18n/{routing.ts,request.ts}`, `apps/web/src/i18n/messages/{ar.json,en.json}`
- Create: `apps/web/src/app/[locale]/{layout.tsx,page.tsx,not-found.tsx}` (placeholder home: logo and the tagline "للملابس الراقية" / "Fine Menswear")
- Create: `apps/web/src/lib/seo/alternates.ts` and its test
- Create: `scripts/gen-tokens.ts`, which writes `apps/web/src/styles/tokens.css`, and its test
- Create: `apps/web/public/fonts/*` (the four families, woff2, subset), loaded with `next/font/local`
- Copy: `brand/tokens.json` and the final logo SVGs into `apps/web/public/brand/`

**Interfaces:**

- `routing`: next-intl `defineRouting({ locales: ['ar','en'], defaultLocale: 'ar', localePrefix: 'as-needed' })`, so Arabic has no prefix.
- `alternates(path: string): { canonical: string; languages: { ar: string; en: string; 'x-default': string } }`, built from `SITE_URL`.
- `genTokens(json: TokensFile): string`. It returns CSS custom properties, `--color-<name>` for each colour and `--space-<n>`, and font stacks as `--font-ar-display`, `--font-ar-body`, `--font-en-display` and `--font-en-body`.

- [ ] **Step 1: Write the failing tests**
  - Unit:
    - `alternates('/catalog')` with `SITE_URL=https://example.test` gives `ar: 'https://example.test/catalog'`, `en: 'https://example.test/en/catalog'` and `'x-default'` equal to the Arabic URL.
    - `genTokens` output contains `--color-crimson: #C8102E;` and `--color-crimson-light: #F05A70;`.
  - e2e:
    - `/` has `lang="ar" dir="rtl"`.
    - `/en` and `/en/` have `lang="en" dir="ltr"`.
    - `/EN` redirects to `/en`.
    - `/fr` returns 404.
    - The page `<head>` has `hreflang` links for `ar`, `en` and `x-default`.
    - The page `<head>` has `<meta name="robots" content="noindex">` while `SITE_PUBLIC=false`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use CSS logical properties only (`margin-inline-start`, never `margin-left`). Add an ESLint rule (`stylelint-use-logical` or a custom check in CI) that fails on physical left/right properties in `apps/web/src`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): ar/en routing, self-hosted fonts, brand tokens, hreflang`

---

### Task 8: CI and README

**Files:**

- Create: `.github/workflows/ci.yml`, `README.md`, `docs/adr/0001-monorepo-approach-a.md`, `docs/adr/0002-sessions-not-jwt.md`

**Interfaces:**

- Consumes: every script above.
- Produces a CI job on every push and PR. It runs these steps in order:
  1. `pnpm install --frozen-lockfile`.
  2. lint, then typecheck.
  3. unit tests.
  4. integration tests against `postgres:16` and `redis:7` service containers.
  5. `prisma migrate deploy` and seed.
  6. Playwright e2e on a production build.

  It uploads the Playwright report on failure. `main` is protected and needs this job to pass.

- [ ] **Step 1: Write the failing check.** Push a branch with a deliberately failing unit test. Expected: CI is red at the unit step.
- [ ] **Step 2: Remove the failing test.** Expected: CI is green from start to end.
- [ ] **Step 3: Write the README.** It covers what New Look is (in one line, with no mention of a gift), the stack, `cp .env.example .env`, `docker compose up -d`, `pnpm i`, `pnpm db:migrate && pnpm db:seed`, `pnpm dev`, and how to log in. Write the two ADRs, half a page each.
- [ ] **Step 4: Verify** on a clean clone that the README steps alone reach a working login.
- [ ] **Step 5: Commit** `ci: lint, typecheck, unit, integration, e2e; docs: readme and ADRs`

---

## P3 is done when

- `docker compose up -d && pnpm db:migrate && pnpm db:seed && pnpm dev` works on Ibrahim's machine from the README alone.
- CI is green on `main`.
- Ibrahim logs in at `/admin/login` from his phone over the local network. `/` is Arabic RTL, and `/en` is English LTR, in the final fonts.
- Each of the 8 tasks has a closed Linear issue under P3 with its evidence.
