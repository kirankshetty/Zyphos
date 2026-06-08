---
name: Scalability infrastructure
description: 15-point infrastructure upgrade — new files, key patterns, and why decisions were made.
---

## New files
- `server/cache.ts` — in-process TTL Map cache; cacheGet/cacheSet/cacheDel/cacheFlushPrefix
- `server/job-queue.ts` — PG-backed async job queue; `background_jobs` table; SELECT…FOR UPDATE SKIP LOCKED; `enqueueJob/getJob/hasRunningOrchestration/startJobWorker`
- `server/rate-limit.ts` — three rate-limit tiers (general 300/min, AI 30/min, orchestration 10/min per session)

## Key decisions

### Session-based orchestration rate-limit key
Use `req.session.userId ?? req.sessionID` as keyGenerator, NOT `req.ip`. Express-rate-limit throws `ERR_ERL_KEY_GEN_IPV6` for custom keyGenerators that fall back to IP. Add `validate: { xForwardedForHeader: false, ip: false }` to suppress.

### Non-blocking orchestrations
`/api/ai-workflows/:id/execute` now: validates → creates masterLog → sends `{masterLogId, status:"running"}` → runs background IIFE. Credit deduction uses the outer `companyIdExec` closure (not `await getSessionCompanyId(req)` again).

### DB indexes
Created via raw SQL in `server/job-queue.ts → initJobQueue()` at startup (CREATE INDEX IF NOT EXISTS). No drizzle-kit push required.

### Circular import prevention
`index.ts` and `routes.ts` both import rate limiters from `rate-limit.ts` (standalone). Never import from `index.ts` in `routes.ts`.

### Parallel orchestration steps
Steps with the same non-null `parallelGroup` string run concurrently via `Promise.all`. Groups are extracted by `groupConsecutiveParallel()` in `orchestration-runner.ts`.

### Cache invalidation
Short TTL (30s–2min) + explicit `cacheDel` on write paths. `/api/my-theme` cached with 2-min TTL, invalidated on PATCH.
