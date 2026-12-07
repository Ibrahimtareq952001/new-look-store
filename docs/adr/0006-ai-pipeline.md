# 0006. The AI pipeline: a queue, a Python service, and an OpenAI-compatible provider

Date: 2026-12-06 · Status: accepted (plan P6, `docs/plans/2026-12-05-p6-photos-ai.md`). Not yet run end to end: the real models are measured in Task 5, and acceptance with Ibrahim comes after it.

## Context

P6 adds three things to the admin: a styled photo for each product photo, suggestions that fill the add form from the first photos, and Arabic to English translation of what was written. Rules that shape the design:

- AI never publishes. Its results only fill a form or a photo slot (§8, §9).
- Manual entry keeps working when the AI, the worker, Redis or the model is down, slow or wrong.
- True colours: no pixel colour changes. The original stays untouched, and the P5 clean copy is what the site shows until a styled photo passes the colour check.
- Self-hosted at runtime. A hosted API is allowed only by config, and is off.
- Ibrahim's Mac is an M3 with 16 GB, and Docker gets 7.8 GB.

## Decision

**A queue, a worker, and a Python service.**

- The web app adds a job to a BullMQ queue (`ai`, Redis) and returns at once. Saving and publishing never wait for a job. With Redis fully down the upload itself fails, as in P5, because the upload's rate limit needs Redis (ruling C1). Suggestions and styling degrade softly only when the queue is down after the upload: the photo stays NONE, and the person carries on by hand.
- `apps/worker` (Node, TypeScript) takes jobs, reads and writes Postgres and S3 through `@newlook/db` and `@newlook/core`, and calls the Python service over HTTP with `AI_TOKEN`. After a result it tells the site to refresh (`/api/internal/site-changed`, `INTERNAL_TOKEN`). Results are audited as system writes (`actor: null`).
- `services/ai` (Python 3.12, FastAPI, uv, `uv.lock` committed) does the parts that need Python: `/cutout` (rembg, default `birefnet-general-lite`) and `/suggest` and `/translate` through an **OpenAI-compatible** client. It only calls the model; the worker decides what to do with the answer.
- The colour check uses ΔE 2000 from `packages/core`, run by the worker (`apps/worker/src/style.ts`), between the P5 clean copy and the styled copy, measured on the interior of the piece's mask: the mask, alpha > 200, minus a soft edge band of about 3 px of the card; the same region in both. The interior is made fully opaque before the card is composited, so nothing inside the piece is blended with the background; only the edge band and the fringe outside the mask stay soft. Over `COLOR_CHANGE_LIMIT` the styled copy is rejected: it is kept **privately** in the `originals` bucket under `rejected/` (never public), the photo shows "لون القطعة اتغيّر", and the admin can compare both. The limit is 6 until Task 5's report.
- A cutout that is mostly semi-transparent inside the piece is **FAILED** before compositing (2026-12-06), since that blending is outside the interior the colour check measures. Of the visible piece (alpha > 16, so faint haze doesn't count) minus the same soft edge band at its outline, the share at alpha ≤ 200 must not pass `SOFT_MASK_LIMIT` (`packages/core`, 0.1, provisional until Task 5 calibrates it). A normal soft edge lies in the band and never counts. The photo keeps its clean copy and gets "جرّب تاني".
- A photo stuck on PENDING is marked FAILED by a sweep in the worker (NLK-94; since 2026-12-07 under the limits in the addendum below). It keeps its clean copy and gets the retry button.
- **The AI never suggests the material.** It can't be told reliably from a photo. The field stays with the person, and only what they wrote there is translated.
- Suggestions are Arabic first and rule-checked after the model answers: Arabic script only in Arabic fields, Latin only in English ones, no prices or offers (the Egyptian sale and price words included, 2026-12-06; أوفر is kept only before سايز/سايزد or a garment word in `OVER_KEPT_BEFORE_AR`, as the oversized cut). **Brand names are filtered after the model too** (2026-12-06, superseding ruling B3, which left them to the prompt): a suggested or translated field that names a brand in `BRANDS_EN` or `BRANDS_AR` (`services/ai/app/rules.py`) is `null`, matched like the forbidden words: English on word boundaries and as phrases, Arabic as whole normalised words with the attached prefixes and as phrases. A name that is also an ordinary word (polo/بولو, mango/مانجو, gap, boss alone…) is not listed. The prompt still asks for no brands. Unsure is `null`.
- **When suggestions start** (2026-12-06): on the add form, when the photos step's first three photos are stored, or on "التالي" once its uploads settle with at least one stored, whichever comes first; once per form, from the first three stored photos in order. While it runs, step 1 shows "بنجهّزلك الاسم والوصف…" with its hint and step 2 shows the title only. A suggestion that lands after "انشر" changes nothing: the worker writes it only into its `ai_jobs` row, and only the open form reads it. The "لون جديد" screen has no "التالي" and keeps its start once its uploads settle, since only the colour's name is taken from it.

**Provider.** The service speaks the OpenAI chat API to `AI_BASE_URL`. By default that is Ollama (`qwen2.5vl:7b`, provisional until Task 5). A hosted API is the same code with `AI_BASE_URL` and `AI_API_KEY` changed, and stays off because it sends photos out of our server.

**Where it runs.**

- On the Mac while we build: `ai` and `worker` in Docker Compose under the profile `ai` (`docker compose --profile ai up -d --wait`; a plain `docker compose up -d --wait` starts only Postgres, Redis and SeaweedFS), Ollama natively (Docker on a Mac has no GPU and little memory), reached from the container as `host.docker.internal:11434`. The `worker` container gets compose-network addresses for Postgres, Redis, S3 and the AI service, since `.env` holds host addresses.
- On the server (P8): the `ollama` service under the compose profile `server` (`docker compose --profile server --profile ai up -d`). Whether the worker runs on the server or on the Mac against the server's Redis is decided in P8.
- The AI service listens on `127.0.0.1:18080` only; nothing binds `0.0.0.0` on the host. rembg weights live in the `aimodels` volume (`U2NET_HOME=/models`).
- `AI_TOKEN` and `INTERNAL_TOKEN` starting with `change-me` are refused when `NODE_ENV=production`, in the worker, the AI service and the site.

**Why no model in CI.** The weights are gigabytes, CI machines have no GPU, and a model's answer isn't stable enough for a pass/fail test. CI runs the Python service's tests with fake providers, and the worker and e2e tests against a stub AI server. Model quality is measured by hand on 15 real photos (Task 5), and those photos stay outside git; only labels, results and numbers are in the repo. Task 5 will add a test that fails if an image is tracked under `services/ai/evals`; it doesn't exist yet.

## Options not taken

The reasons below are engineering reasoning for this ADR, not product decisions. Where a bullet names a plan Choice, the choice itself is the approved plan's.

- **Calling the model from Next.js.** A slow model call would live inside a request, and rembg has no good Node equivalent.
- **Python worker consuming the queue.** One language fewer to share the DB and S3 code with, but it would duplicate `@newlook/db` and the audit rules.
- **A hosted API by default.** Faster on a small machine, but photos leave our server. Built, left off; turning it on is Ibrahim's call.
- **Styling on save instead of on upload.** Decided on upload (Choice 8), so the styled photo is ready when the person finishes the form.

## Consequences

- Four processes now matter for the full flow (site, Redis, worker, AI service, plus Ollama). Each one down leaves the shop working by hand; the UI shows the "by hand" states.
- The first cutout downloads the weights, so it is slow once.
- Everything above is tested with fakes. **What isn't known yet:** the real latency of three-photo suggestions on CPU (target: median at most 60 s), the real colour drift (sets `COLOR_CHANGE_LIMIT`), and whether the compose bring-up works from a clean clone. Task 5 and the acceptance with Ibrahim settle these, and this ADR is updated with the numbers then.
- The worker's `Dockerfile` installs the pnpm workspace and runs with tsx, since `@newlook/core` and `@newlook/db` export `.ts` source.

## Addendum, 2026-12-07: the web reads a Redis heartbeat, not the worker's file

Ibrahim's decisions of 2026-12-07 (`docs/decisions.md`) say the AI buttons fail at once when the worker is down, and after a limit when it is slow. "Down" needs a signal the web app can read. The worker's P7 heartbeat is a file, `/tmp/worker-alive`, inside the worker's container: the compose healthcheck reads its age, but the site runs in another process (another container on the server, the host on the Mac) and can't see it. Docker's health status isn't readable from the site either without the Docker socket, which it must not have.

So the worker also keeps a key in Redis, which both sides already share: `<prefix>:worker-alive` (`workerAliveKey` in `packages/core`, from `AI_QUEUE_PREFIX`, so the e2e's worker and a dev worker never answer for each other), set with a 90 s TTL on every 30 s beat while `worker.isRunning()`, and deleted on a clean stop. A crashed worker's key lapses within 90 s, as the healthcheck's file goes stale. The beat uses its own Redis connection with bounded commands, and a Redis error is logged, never thrown. The file beat stays for the healthcheck.

The web reads it with one bounded `EXISTS` (2 s, as `enqueue`). No key, or no answer, is "down": nothing is queued, the job fails as `unavailable` (the queue-down path), and the start action's answer carries the failure, so the screen shows it without a poll. The jobs route, the photo-tag route and the edit screen read it too, so an item already waiting fails on the next read.

"The queue moved" (the worker finishing any item) is stored in Postgres (`ai_queue_state.moved_at`), not Redis: the items it judges are in Postgres, the worker's sweep and the web's reads apply the rule there without a Redis read, and a Redis restart doesn't forget it. Only "is a worker running", which is about a live process, is in Redis. One pure function in `packages/core` (`aiItemFailure`) applies the limits for the sweep, the reads and the jobs route alike.

Follow-ups of the same day (review of NLK-113, and Ibrahim's decision 35110ee):

- `style_pending_at` and `style_started_at` are `timestamptz(3)` (migration 0013). The sweep reads a PENDING row and fails it only if those two are still what it read; `now()` alone stores microseconds, which a JS `Date` drops, so the guard never matched and the sweep failed nothing. Milliseconds in the column make the round trip exact.
- "جرّب المعالجة تاني" checks the heartbeat before it writes anything: with the worker down the photo, its copies and its audit log stay as they were, and the screen says "المعالجة مش متاحة دلوقتي. جرّب تاني بعد شوية.".
- With the worker up, the site shows `styled_key` whenever it is set and the family didn't keep the original. `styled_key` changes only on a READY result, so a photo being cleaned again, or whose new attempt failed, keeps its previous styled copy on the site. Restyling a kept original drops the copy the family turned down, so the site keeps the clean one. StateBadImage's "الأصلية" is the clean copy (`cleanKey`), whatever the site shows.
- The worker refuses an `AI_TIMEOUT_MS` above the photo's 3-minute limit less 30 s (for the S3 reads and writes and the colour check). The text jobs need no such check: their calls get what is left of their own limit.
- The clocks are mixed (Postgres `now()` for `created_at` and `style_pending_at`, the worker's for `started_at` and `moved_at`, judged by the web's or the worker's). That is fine while they share a host, as with compose; P8 must keep the database on the same clock if it ever moves.
