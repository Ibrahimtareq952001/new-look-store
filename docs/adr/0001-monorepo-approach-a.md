# ADR 0001: One monorepo with clear services (approach A)

- Status: accepted, 2026-12-02
- Deciders: Ibrahim (owner), Claude (proposal)

## Context

New Look is one shop: a public bilingual catalog, a small admin for the family, and two AI helpers (photo → product suggestions, background clean-up). It must be self-hosted on one modest server, be easy to explain in an interview, and still show the full stack.

## Options

1. **Monorepo with clear services (chosen).** Next.js for site + admin, a Node worker for background jobs, a Python service for AI, Postgres, Redis, MinIO (replaced by SeaweedFS, see ADR 0004), all in Docker Compose behind Caddy.
2. Separate frontend and backend (Next.js + React SPA + NestJS API). More "enterprise", twice the work and hard to justify for one shop.
3. A ready CMS (Payload, Medusa). Fastest, but its admin is too complex for the shop owner and the engineering would not be ours.

## Decision

Option 1. `apps/web` (Next.js App Router), `apps/worker`, `services/ai`, `packages/core` (pure domain logic), `packages/db` (schema, migrations, seed), `infra/`.

## Consequences

- Shared TypeScript types across web, worker and DB; one CI pipeline.
- The API lives inside the Next.js app (server actions and route handlers). If a second client ever appears, the domain logic is already isolated in `packages/core`.
