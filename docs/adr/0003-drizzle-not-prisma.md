# ADR 0003: Drizzle ORM instead of Prisma

- Status: accepted, 2026-12-03 (change request; the design doc first said Prisma)

## Context

Prisma 7 downloads native engine binaries for migrations. The build environment cannot reach the download host, so database tests could not run where the code is written, only in CI.

## Decision

Drizzle ORM with drizzle-kit. The schema is TypeScript (`packages/db/src/schema.ts`); migrations are plain SQL files in `packages/db/migrations`, applied by Drizzle's migrator.

## Consequences

- No native binaries: the same tests run on a laptop, in CI and in the container, and the Docker image is smaller.
- Migrations are readable SQL; custom SQL (the product-code sequence and `next_product_code()`) sits next to the generated migrations.
- Integration tests create a throwaway database per test file.
