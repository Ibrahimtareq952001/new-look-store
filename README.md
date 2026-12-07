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
| Background jobs and AI | `apps/worker` (Node, BullMQ), `services/ai` (Python, FastAPI, rembg), Ollama                      |
| Edge                   | Caddy (automatic HTTPS)                                                                           |
| Quality                | Vitest, Playwright (mobile), ESLint, a logical-CSS check, GitHub Actions                          |

Design decisions are in [`docs/adr`](docs/adr).

```
apps/web        Next.js: site (/, /en) and admin (/admin)
apps/worker     background jobs: photo styling, suggestions, translation
services/ai     AI service: cutout (rembg) and suggestions (OpenAI-compatible model)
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
- `pnpm dev` listens on `localhost` only, so nothing else on the Wi-Fi can reach it.
- To try it from your phone on the same Wi-Fi, stop `pnpm dev`, run `pnpm dev:lan`, and visit `http://<your-computer-ip>:3000` (192.168.x.x and 10.x.x.x are allowed in `next.config.ts`).

  > **Warning:** `pnpm dev:lan` opens the dev site and its admin to every device on the same network, with the dev data and the dev owner account. Use it only on your own home Wi-Fi, never on a café or shared network. Stop it (Ctrl+C) and go back to `pnpm dev` when you are done.

The site starts **hidden**: every page has `noindex`, `robots.txt` disallows everything and `sitemap.xml` is empty while `SITE_PUBLIC=false`. On launch day, set `SITE_PUBLIC=true` **and rebuild**: `robots.txt` and the sitemap follow the variable at once, but the pages' `noindex` is fixed when they are built.

In production the web container is never published directly: Caddy is the only way in. It sets `X-Real-IP`, which the login rate limit trusts.

## AI: styled photos and suggestions

Status: **built and tested with fake providers and a stub AI server; not yet run end to end** with Ollama and the real models. That bring-up and the acceptance with Ibrahim wait for Task 5 (the model measurements), which needs the 15 eval photos.

What it does, and what it never does:

- On upload, a photo is cut out and put on the shop's background (the **styled** copy). The site keeps showing the P5 clean copy until the styled one passes the colour check; if the colour moved too much (`COLOR_CHANGE_LIMIT`, provisionally ΔE 6) the admin shows "لون القطعة اتغيّر" with the original beside the rejected copy.
- The rejected styled copy is kept privately in the `originals` bucket under `rejected/`. It is never on the site.
- The AI buttons never hang (decision 2026-12-07). While it runs, the worker keeps a Redis key, `<AI_QUEUE_PREFIX or bull>:worker-alive`, with a 90 s TTL refreshed every 30 s (the compose healthcheck's numbers), and deletes it on a clean stop. With no key, or a Redis that doesn't answer within 2 s, nothing is queued: "ترجم تاني من العربي" and the suggestions show their approved failure on the press's own answer, and a photo still cleaning shows FAILED. "جرّب المعالجة تاني" (and a failed photo's "جرّب تاني") touches nothing then and says "المعالجة مش متاحة دلوقتي. جرّب تاني بعد شوية." With the worker up, the site keeps a photo's previous styled copy while it is cleaned again, and if that fails: `styled_key` only ever holds a READY result. Once the worker starts an item it has 60 s for a translation, 150 s for suggestions and 3 minutes for a photo. An item still waiting fails only when the queue hasn't moved for 10 minutes (the worker finishing anything resets that clock), so a photo behind seven others is never failed wrongly; this replaces NLK-94's 10 minutes from "بتتنضّف…". Translations and suggestions go ahead of photos in the queue. The numbers live in `packages/core/src/ai.ts`, and they are provisional until Task 5.
- From the first three photos of the first colour, the add form is filled with suggestions (names, descriptions, type, occasions, colour names). The AI **never suggests the material**; it only translates what a person wrote there. Nothing is published by the AI: "انشر على الموقع" is always pressed by a person, and manual entry works with the AI off.

Run it locally (after the steps above):

```bash
# Ollama natively on the Mac (not in Docker), reachable from containers as host.docker.internal:11434
ollama serve &                      # skip if it already runs
ollama pull qwen2.5vl:7b            # provisional AI_MODEL, until Task 5's report
docker compose --profile ai up -d --wait   # builds and starts `ai` (127.0.0.1:18080) and `worker` too
pnpm dev
```

- `ai` and `worker` are under the compose profile `ai`, so a plain `docker compose up -d --wait` starts only Postgres, Redis and SeaweedFS, as before P6. The `--profile ai` command has not been run end to end yet: the first build and bring-up are Task 5's.
- Set `AI_TOKEN` and `INTERNAL_TOKEN` in `.env` (any values in dev; with `NODE_ENV=production` a value starting with `change-me` is refused by the worker, the AI service and the site). The `worker` container overrides the host addresses in `.env` with the compose service names; the site runs on the host, so the worker reaches it at `host.docker.internal:3000`.
- The first photo downloads the cutout weights into the `aimodels` volume (`U2NET_HOME=/models`), so it is slow once.
- `AI_QUEUE_PREFIX` must be the same for the site and the worker. Leave it empty; only the e2e sets it (`e2e`).
- A hosted OpenAI-compatible API works through `AI_BASE_URL` and `AI_API_KEY`. It is off, and turning it on sends photos out of our server, so it is Ibrahim's decision.
- On the server (P8), `docker compose --profile server --profile ai up -d` adds an `ollama` container.
- The Python service's tests: `cd services/ai && uv sync --locked && uv run pytest -q`. No model runs in CI.

See [`docs/adr/0006-ai-pipeline.md`](docs/adr/0006-ai-pipeline.md).

## Tests

```bash
docker compose exec postgres createdb -U newlook newlook_test   # once
pnpm lint && pnpm typecheck && pnpm test         # unit + integration (real Postgres and Redis)
pnpm --filter @newlook/web e2e                    # (the local e2e command, NLK-97) Playwright: mobile, a desktop journey, and a SITE_PUBLIC=true server on :3101
```

`e2e` prepares the e2e data and builds first whenever the build is missing, older than the code, not made right after `e2e:prepare` (a plain `pnpm build` holds dev data), or already used by an e2e run (a used build fails a second run with no real bug). Arguments pass through: `pnpm --filter @newlook/web e2e e2e/admin-add.spec.ts --project=admin`. A bare `playwright test` refuses to start on such a build locally (`E2E_ALLOW_STALE_BUILD=1` overrides it). CI builds right before its single run and is unaffected.

The local e2e never touches the shop's dev data (NLK-96). It runs on its own stores, derived from `.env` by `apps/web/e2e/e2e-env.ts`: database `newlook_e2e`, buckets `newlook-e2e-originals` and `newlook-e2e-public` (and `S3_PUBLIC_URL` ending in that bucket), Redis database 1; only those names change. `e2e:prepare` creates the database and the buckets when missing. `playwright.config.ts`, `e2e:prepare` and `e2e` switch to them however the run was started, and refuse to start on `newlook`, the `originals`/`public` buckets or Redis database 0. A `.next` built by the e2e prerenders from `newlook_e2e`: run `pnpm build` again before serving the shop's own data. CI keeps its throwaway services, and its names.

`pnpm --filter @newlook/web e2e:serve` serves the current `.next` the same way, on `localhost:3100` only (or `E2E_PORT`), for tools outside Playwright such as Lighthouse; it does not build. Stop it by the PID of its `tsx` process: pnpm does not pass the signal on.

`pnpm data:count` prints the row count of every table in `newlook` and the object count of each dev bucket; `pnpm data:count -- --e2e` does the same for the e2e stores. It only reads, and prints names, never a connection string.

`pnpm clean:test-data` is a one-off cleanup of what the old e2e left in `newlook` and its buckets: the accounts `e2e-owner`, `e2e-editor` and `e2e-new-*` with their rows, the "تجربة" products, and objects no remaining row uses. It runs only on `newlook`, the `originals`/`public` buckets and a local S3. It is a dry run by default (prints the plan and a hash, changes nothing); then `pnpm clean:test-data -- --yes --expect-hash <the hash it printed>` deletes exactly that plan, and refuses if the plan has changed since.

Integration tests create a throwaway database per test file and drop it afterwards.

## Backups

`pnpm backup` makes one backup of the database and the photos, outside Docker. It only reads from the shop.

- **What:** `pg_dump -Fc` of `newlook` (run inside the compose `postgres` service), row counts of every table, and a mirror of the `originals` and `public` buckets. Photos are downloaded only when missing or a different size, and are never deleted locally.
- **Where:** `~/Backups/newlook` (override with `BACKUP_DIR`). One folder per day (`YYYY-MM-DD`, Cairo time) holding `newlook.dump` and `manifest.json`; photos live once in `objects/<bucket>/<key>`. A day folder without `manifest.json` is not a backup. The folder is private (mode 0700): the dump holds password hashes and sessions.
- **Retention:** the last 14 days plus the oldest backup of each month.
- **Prune:** `pnpm backup:prune` deletes the photos in `objects/` that no kept backup lists (the days retention keeps). Dry run by default (counts, bytes, a few example keys); `pnpm backup:prune -- --yes` deletes. It refuses, and deletes nothing, when a kept day's `objects.json` is missing or unreadable, a `.tmp-*` folder exists, or there are no backups. `pnpm backup` runs it with deletion on after retention; if it refuses, the backup still counts as OK.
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
