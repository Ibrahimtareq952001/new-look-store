# CLAUDE.md: New Look

Website and admin for New Look, a menswear shop in Hanoville (Agami, Alexandria). It is Ibrahim's surprise for his father, a source of customers for the shop, and a Full Stack portfolio project.

## Read first

| File                           | What                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `docs/workflow.md`             | How we work: roles, gates, the definition of done, change requests. **Follow it.** |
| `docs/spec/new-look-design.md` | What we build and why (approved).                                                  |
| `docs/decisions.md`            | Every decision since approval. It wins over the spec where they differ.            |
| `docs/plans/`                  | One plan per code phase, written and approved before any code.                     |
| `docs/adr/`                    | Engineering decisions.                                                             |
| `brand/tokens.json`            | The frozen brand. Colours, fonts and spacing come only from here.                  |

Tasks live in **Linear**: team `NLK`, project "New Look Website". At the start of a session, read the issues that are In Progress, In Review, or labelled `needs-ibrahim`, then say in two lines where we are and what's next.

## Working with Ibrahim

- Ibrahim is the product owner. Talk to him in **Egyptian Arabic**. Code, commits, PRs, plans and ADRs are in English.
- **One question at a time.** When there are options, give each one with its trade-off and say which you recommend.
- Never make a product decision alone. Never start a phase before its gate is approved. Never deploy without his say. Merge a PR yourself only when CI is green and it carries no new product decision and no new words for the customer or the shop; tell him afterwards. A PR with a decision goes back to him (2026-12-07).
- Brand (P1) and screens (P2) are **frozen**. Any change is a Linear issue titled "طلب تغيير: …" with four lines: what, why, cost, recommendation.
- If something gets harder than expected, say so right away.
- Every piece of work has a Linear issue. Close it with a comment that holds the evidence (test output, link, screenshot).

## Hard rules for the product

- Nothing on the site may hint that it is a gift.
- No copy about low prices, sales, offers or discounts.
- Product photos keep their true colours.
- No invented history, signage or numbers.
- Arabic is the default at `/` (RTL), English at `/en` (LTR), the admin is Arabic only. Use CSS logical properties only (`pnpm lint` checks this).
- Self-hosted only: no managed services or third-party SaaS at runtime. Fonts are self-hosted.

## Code

- Monorepo: pnpm 10 + Turborepo, TypeScript strict, Next.js 16 (App Router, `proxy.ts`, cache components), next-intl, Drizzle + Postgres 16, Redis 7, SeaweedFS (S3), Vitest, Playwright.
- `apps/web` (site + `/admin`), `apps/worker` (P6), `services/ai` (Python, P6), `packages/core` (pure domain logic), `packages/db` (schema, SQL migrations, seed), `scripts/`.
- TDD: write the test, watch it fail, then make it pass.
- `main` is protected. Work on a branch per task, use conventional commits, and open a PR. CI must be green.
- Before saying something works, run it and show the output.

## Run it

```bash
cp .env.example .env
docker compose up -d --wait # Postgres 15432, Redis 16379, SeaweedFS 8333; waits until writes work (~30s cold)
pnpm install
pnpm s3:init && pnpm test:infra
pnpm db:migrate && pnpm db:seed   # refuses OWNER_PASSWORD values that start with "change-me"
pnpm dev                    # http://localhost:3000, admin at /admin/login
docker compose exec postgres createdb -U newlook newlook_test   # once, for pnpm test
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @newlook/web e2e   # Playwright; prepares and rebuilds when the build is missing, stale, unprepared or already used
(cd services/ai && uv sync --locked && uv run pytest -q)   # the Python AI service; no model runs in tests
```

**Tests on Ibrahim's Mac (2026-12-07):** run only the specific tests a change needs locally (the touched packages' unit tests, and only the e2e specs it touches). Don't wait for Daleelak's runner. The full e2e runs in GitHub CI; green there is enough. This holds for all future work.

The local e2e runs on database `newlook_e2e`, the `newlook-e2e-*` buckets and Redis database 1, never the shop's dev data (NLK-96); a `.next` built by the e2e holds e2e data. `pnpm data:count [-- --e2e]` counts either, read-only.

AI (P6), not yet run end to end: `docker compose --profile ai up -d --wait` also builds and starts `ai` (127.0.0.1:18080) and `worker`; the plain command above starts neither. Ollama runs natively on the Mac (`ollama serve`, 11434); `docker compose --profile server --profile ai up -d` adds an `ollama` container, for the server only. See the README's "AI" section and `docs/adr/0006-ai-pipeline.md`.

The host ports are not the defaults on purpose: Ibrahim's Mac also runs another project (Daleelak) and Homebrew Postgres/Redis.

## Frozen screens (P2)

The 33 approved screens are on a Claude Design canvas, version `1796298070-e112`: https://claude.ai/artifact/LPVBrQkoQHoLVCV6fxoEgb. P4 and P5 must match them. If you can't open it, ask Ibrahim for exports of the boards you need.

## Where we are

P1 to P6 are done and on `main` (P5's acceptance with Abdelrahman, NLK-61, moved to P8 with the server tests). P6 (photos and AI) was merged in #16 (plan: `docs/plans/2026-12-05-p6-photos-ai.md`; ADR `docs/adr/0006-ai-pipeline.md`); its evals (Task 5, NLK-85) and its bring-up and acceptance (NLK-91) still wait for Ibrahim's 15 photos. **P7 (quality)** is planned in `docs/plans/2026-12-06-p7-quality.md`: its [هندسية بس] tasks run on branch `nlk-p7-quality`, and the [محتاجة قرار] tasks wait for Ibrahim. Then P8 (the server).

P6 decisions since the plan (all in `docs/decisions.md`):

- The AI never suggests the material. That field stays with the person; the AI only translates what was written in it.
- The styled copy that fails the colour check is kept privately in the `originals` bucket under `rejected/` (never public), so the admin can show it beside the original.
- AI limits (NLK-113, replacing NLK-94's 10 minutes): a press fails at once when the worker has no heartbeat; once the worker starts an item, it fails after 60 s for a translation, 150 s for suggestions and 3 min for a photo; a waiting item fails only when the queue has not moved for 10 minutes. Translation and suggestions run ahead of photo styling. A failed photo keeps its clean copy and gets "جرّب تاني".
- The local e2e command is `pnpm --filter @newlook/web e2e` (NLK-97).

**Not yet done:** the clean-clone bring-up of `ai`, `worker` and Ollama, and the acceptance with Ibrahim (Task 11, steps 2 and 3). Task 11 and the final fix wave so far only validated the compose files (`docker compose config -q`, plain, with `--profile ai` and with `--profile server --profile ai`): no image has been built and no model downloaded. These wait for Task 5, which needs Ibrahim's 15 photos and his OK for installing Ollama and downloading the models. Until Task 5's report, `AI_MODEL=qwen2.5vl:7b`, `CUTOUT_MODEL=birefnet-general-lite`, `COLOR_CHANGE_LIMIT=6` and `SOFT_MASK_LIMIT=0.1` are provisional.
