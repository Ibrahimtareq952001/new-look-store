# ADR 0002: Database sessions, not JWTs

- Status: accepted, 2026-12-03

## Context

The admin has three users on their own phones. They must stay logged in for weeks ("افتكرني على الموبايل ده"), and the owner must be able to log a phone out, for example a lost one.

## Decision

Opaque random tokens (32 bytes) in an `HttpOnly`, `SameSite=Lax` cookie scoped to `/admin`. The database stores only the token's SHA-256. Sessions last 30 days and renew when under 15 days. Passwords use argon2id (OWASP parameters). Login is limited to 10 failures per 15 minutes per username and per IP, in Redis.

## Why not JWT

A JWT cannot be revoked before it expires without a server-side list, which brings back a database lookup anyway. With three users, one indexed lookup per admin request costs nothing and makes "log this phone out" trivial.

## Consequences

- Every admin request reads the session row. `proxy.ts` only checks that the cookie exists; `requireUser`/`requireRole` do the real check.
- A leaked database dump cannot be replayed as logins.
