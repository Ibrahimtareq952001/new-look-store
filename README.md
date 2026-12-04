# New Look

Website and admin for **New Look**, a menswear shop in Hanoville, Agami, Alexandria: a bilingual catalog (Arabic first, English at `/en`) with live size availability, orders on WhatsApp, and a phone-first admin for the family. Self-hosted end to end.

## Stack

| Part                   | Tech                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Web (site + admin)     | Next.js 16 (App Router, server actions), React 19, next-intl, CSS Modules with logical properties |
| Domain logic           | `packages/core`: sizes, product codes, passwords (pure TypeScript)                                |
| Data                   | PostgreSQL 16, Drizzle ORM, SQL migrations (`packages/db`)                                        |
| Sessions and limits    | Redis 7                                                                                           |
| Files                  | SeaweedFS (S3 API)                                                                                |
| Background jobs and AI | `apps/worker` (Node, P6), `services/ai` (Python, FastAPI, P6)                                     |
| Edge                   | Caddy (automatic HTTPS)                                                                           |
| Quality                | Vitest, Playwright (mobile), ESLint, a logical-CSS check, GitHub Actions                          |

Design decisions are in [`docs/adr`](docs/adr).

```
apps/web        Next.js: site (/, /en) and admin (/admin)
apps/worker     background jobs (P6)
services/ai     AI service (P6)
packages/core   domain logic, no I/O
packages/db     schema, migrations, seed
scripts/        infra check, design tokens, CSS checks
brand/          tokens.json (the frozen brand)
infra/          Caddy config
```

## Run it locally

You need Docker, Node 22 and pnpm 10 (`corepack enable`).

```bash
cp .env.example .env           # then set OWNER_USERNAME, OWNER_PASSWORD, WHATSAPP_NUMBER
docker compose up -d --wait    # postgres, redis, seaweedfs; returns once all three are healthy (~30s cold)
pnpm install
pnpm s3:init                   # creates the buckets (safe to re-run)
pnpm test:infra                # checks the three services, and S3 read/write/public access
pnpm db:migrate
pnpm db:seed                   # size systems, product types, shop settings, your owner account
pnpm db:seed:demo              # optional: demo products and photos, to see the site full (refuses when SITE_PUBLIC=true)
pnpm dev
```

- Site: <http://localhost:3000> (Arabic) and <http://localhost:3000/en> (English). Pages: home `/`, the catalog `/collection` and its occasions (`/collection/weddings`, `work`, `casual`, `winter`) with filters and search, and products at `/p/NL-0001`. Each has its English twin under `/en`.
- Product photos come from the public bucket at `S3_PUBLIC_URL` (`http://localhost:8333/public` locally; Caddy serves it in production).
- Admin: <http://localhost:3000/admin/login>, with `OWNER_USERNAME` and `OWNER_PASSWORD` from `.env`.
- To open it from your phone on the same Wi-Fi, run `pnpm --filter @newlook/web dev --hostname 0.0.0.0` and visit `http://<your-computer-ip>:3000` (192.168.x.x and 10.x.x.x are allowed in `next.config.ts`).

The site starts **hidden**: every page has `noindex`, `robots.txt` disallows everything and `sitemap.xml` is empty while `SITE_PUBLIC=false`. On launch day, set `SITE_PUBLIC=true` **and rebuild**: `robots.txt` and the sitemap follow the variable at once, but the pages' `noindex` is fixed when they are built.

In production the web container is never published directly: Caddy is the only way in. It sets `X-Real-IP`, which the login rate limit trusts.

## Tests

```bash
docker compose exec postgres createdb -U newlook newlook_test   # once
pnpm lint && pnpm typecheck && pnpm test         # unit + integration (real Postgres and Redis)
pnpm --filter @newlook/web e2e:prepare            # e2e data (demo products) before the build
pnpm build && pnpm --filter @newlook/web test:e2e  # Playwright: mobile, a desktop journey, and a SITE_PUBLIC=true server on :3101
```

Integration tests create a throwaway database per test file and drop it afterwards.

## Common tasks

| Task                                                    | Command                                     |
| ------------------------------------------------------- | ------------------------------------------- |
| New migration after editing `schema.ts`                 | `pnpm db:generate`                          |
| Regenerate CSS tokens after editing `brand/tokens.json` | `pnpm --filter @newlook/scripts gen:tokens` |
| Browse the database                                     | `pnpm --filter @newlook/db studio`          |
| Demo products and photos (local only)                   | `pnpm db:seed:demo`                         |
