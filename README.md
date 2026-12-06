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
pnpm --filter @newlook/web e2e                    # Playwright: mobile, a desktop journey, and a SITE_PUBLIC=true server on :3101
```

`e2e` prepares the e2e data and builds first whenever the build is missing, older than the code, not made right after `e2e:prepare` (a plain `pnpm build` holds dev data), or already used by an e2e run (a used build fails a second run with no real bug). Arguments pass through: `pnpm --filter @newlook/web e2e e2e/admin-add.spec.ts --project=admin`. A bare `playwright test` refuses to start on such a build locally (`E2E_ALLOW_STALE_BUILD=1` overrides it). CI builds right before its single run and is unaffected.

Integration tests create a throwaway database per test file and drop it afterwards.

## Backups

`pnpm backup` makes one backup of the database and the photos, outside Docker. It only reads from the shop.

- **What:** `pg_dump -Fc` of `newlook` (run inside the compose `postgres` service), row counts of every table, and a mirror of the `originals` and `public` buckets. Photos are downloaded only when missing or a different size, and are never deleted locally.
- **Where:** `~/Backups/newlook` (override with `BACKUP_DIR`). One folder per day (`YYYY-MM-DD`, Cairo time) holding `newlook.dump` and `manifest.json`; photos live once in `objects/<bucket>/<key>`. A day folder without `manifest.json` is not a backup. The folder is private (mode 0700): the dump holds password hashes and sessions.
- **Retention:** the last 14 days plus the oldest backup of each month.
- **Disk:** it refuses to run with less than 2 GB free plus the size of the new photos.
- **Check:** `pnpm backup:check` restores the newest backup into a scratch database `newlook_restore_check`, compares row and photo counts with the manifest, drops the scratch database, prints `OK` or the differences (non-zero exit).
- **Daily at 03:00:** `pnpm backup:schedule` fills in the launchd template and prints the two commands to install it (it does not run them). Output goes to `<backup dir>/backup.log`.
  - **Asleep at 03:00:** launchd runs the missed backup as soon as the Mac wakes. The backup waits up to 5 minutes for Docker and its Postgres to be ready; after that it fails with "Docker isn't running" and writes nothing.
  - **Off at 03:00:** the job also runs at login, with `--if-missing`, so it backs up only when today has no backup yet.

Restore by hand:

```bash
docker compose exec -T postgres createdb -U newlook newlook_restored
docker compose exec -T postgres pg_restore --no-owner --no-privileges -U newlook -d newlook_restored < ~/Backups/newlook/<day>/newlook.dump
```

Photos: upload each file in `objects/<bucket>/` back to the same bucket and key with the S3 API (for example `aws s3 sync objects/originals s3://originals --endpoint-url http://localhost:8333`).

Copying `~/Backups/newlook` to an external disk or Time Machine is yours to set up: a backup on the same Mac does not survive losing the Mac.

## Common tasks

| Task                                                    | Command                                     |
| ------------------------------------------------------- | ------------------------------------------- |
| New migration after editing `schema.ts`                 | `pnpm db:generate`                          |
| Regenerate CSS tokens after editing `brand/tokens.json` | `pnpm --filter @newlook/scripts gen:tokens` |
| Browse the database                                     | `pnpm --filter @newlook/db studio`          |
| Demo products and photos (local only)                   | `pnpm db:seed:demo`                         |
