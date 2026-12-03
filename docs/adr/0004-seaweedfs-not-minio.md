# 0004. SeaweedFS for object storage, not MinIO

Date: 2026-12-03 · Status: accepted (Ibrahim)

## Context

The spec put product photos in MinIO behind the S3 API. On Ibrahim's first `docker compose up`, the pull failed: `minio/mc` and `minio/minio` are no longer on Docker Hub (removed September 2026), quay.io stopped anonymous pulls, and MinIO's community edition no longer gets updates.

## Options

1. **SeaweedFS (chosen).** Apache 2.0, active since 2012, one container (`weed server -s3`), multi-arch images on Docker Hub. Credentials from two env vars.
2. **Chainguard's MinIO image.** Same MinIO, but the free tier is `latest` only (no pinning), and upstream is archived.
3. **Garage.** Light and good, but AGPL, and buckets and keys have to be set up by hand.
4. **Files on disk served by Caddy.** Simplest, but drops the S3 API from the spec and makes a later move harder.

## Decision

SeaweedFS `chrislusf/seaweedfs:4.55`, pinned. The app only speaks plain S3 (`@aws-sdk/client-s3`, path-style). Buckets and the public-read policy on `public` are made by `pnpm s3:init` (`scripts/ensure-buckets.ts`), not by a vendor CLI container, so moving to any other S3 later is an env change.

## Consequences

- S3 port is 8333 (was 9000). No web console on the published ports.
- `pnpm test:infra` now checks a real round trip: write/read, public bucket readable by anyone, `originals` private.
- Not verified in the cloud workspace (Docker Hub and GitHub release binaries are blocked there); verified on Ibrahim's machine.
