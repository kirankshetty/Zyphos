# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Zyphos is a multi-tenant "Agentic OS" web app: HR/payroll-style business modules plus configurable AI agents, an orchestrator for multi-agent workflows, a custom page builder, data lakes/repositories over external DBs, and usage-based credit billing. It was originally built on Replit; the Replit config, plugins and templates have been removed and it now runs standalone.

## Commands

```bash
npm run dev        # Express + Vite dev middleware on PORT (default 5000), via tsx
npm run check      # tsc type-check (no emit) — the only static check; there is no linter.
                   # ~286 pre-existing errors: compare error counts before/after rather than expecting 0
npm run build      # script/build.ts: vite build → dist/public, esbuild server → dist/index.cjs
npm start          # run production build
npm run db:push    # drizzle-kit push of shared/schema.ts (needs DATABASE_URL)
```

Tests are Playwright e2e only, against a running dev server at `http://127.0.0.1:5000` (start `npm run dev` first):

```bash
npx playwright test                          # runs ./tests (testDir in playwright.config.ts)
npx playwright test tests/example.spec.ts    # single file
npx playwright test -g "homepage loads"      # single test by name
```

`tests/superadmin-menu.spec.ts` opens every super-admin menu item (login from `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` in `.env`). `tests/app-studio.spec.ts` makes real Claude calls and only runs with `RUN_AI_TESTS=1`. `login.spec.ts` (root) and `pw_tests/` are outside `testDir` and must be run by explicit path/config. There are no unit tests.

Local settings live in `.env` (gitignored), loaded by `npm run dev`, drizzle-kit and Playwright. Locally `PORT=5050`, because macOS AirPlay Receiver holds port 5000. Databases are on Neon: production and dev are separate Neon projects; `.env` points at dev. `script/migrate-db.sh` copied them from Replit (connection strings in gitignored `.env.migrate*`, dumps in `backups/`).

Hosting is Render (`render.yaml`): `zyphos` (production, branch `main`) and `zyphos-dev` (branch `develop`), each with its own Neon database and a persistent disk at `UPLOADS_DIR`. The dev database is a copy of production, so dev servers and local `.env` set `EMAIL_DELIVERY=off`; send email only through `createMailTransport()` in `server/mailer.ts`, never `nodemailer.createTransport` directly. Uploaded/generated files go through `UPLOADS_DIR` (`server/uploads.ts`), not `client/public/uploads`.

Required env: `DATABASE_URL`, `SESSION_SECRET`. See `.env.example`. `REDIS_URL` is optional and switches queue/cache to Redis. AI keys: `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` call the providers directly; when unset, clients fall back to Replit's `AI_INTEGRATIONS_*_API_KEY`/`_BASE_URL` proxy vars. Always create Claude clients with `createAnthropicClient(timeoutMs)` from `server/anthropic-client.ts`, never `new Anthropic(...)` inline. Pass user-selected model IDs through `resolveClaudeModel()` (maps retired IDs) and read replies with `firstTextBlock()` (Claude 5.x models return thinking blocks first). OpenAI-style calls (features, agents, orchestrator steps) go through `createAiClient()` in `server/ai-models.ts` (`getOpenAIClient()` in routes/scheduler/runner wraps it): never `new OpenAI(...)` inline, and never hardcode a model. Use `AI_STANDARD` / `AI_ADVANCED` (or the agent's model).

## Architecture

Single Node process serving both API and client. Path aliases: `@/` → `client/src`, `@shared/` → `shared`, `@assets/` → `attached_assets`.

**Server (`server/`)**
- `index.ts` — boot order matters: `initJobQueue()` (creates `background_jobs` table + DB indexes via raw SQL) → `runSelfHealingMigration()` → `registerRoutes()` (also runs `seedDatabase()`) → WebSocket relay (`relay.ts`, for the Local Connector) → BullMQ worker + PG job worker → `scheduler.ts` → Vite middleware (dev) or static (prod).
- `routes.ts` (~14k lines) — virtually all API endpoints, plus the auth/tenant helpers, AI client factories, multer configs, credit deduction. Search it by endpoint path rather than reading it whole.
- `storage.ts` — `IStorage` interface + `DatabaseStorage` (Drizzle) singleton `storage`; includes `*Paginated()` methods for large tables.
- `shared/schema.ts` — Drizzle tables + drizzle-zod insert schemas, shared by client and server.
- `orchestration-runner.ts` — executes orchestrator workflows; steps run in parallel by default (`Promise.allSettled`), `step.sequential=true` chains, same `parallelGroup` runs together. Execution endpoints return `{masterLogId, status:"running"}` immediately and run in the background.
- `job-queue.ts` / `bull-worker.ts` — PG `SELECT … FOR UPDATE SKIP LOCKED` queue; BullMQ when `REDIS_URL` is set (the PG worker self-skips then).
- `ai-models.ts` — which AI models Zyphos uses (super-admin page `/ai-models`). Features ask for a tier, `AI_STANDARD` ("platform:standard", formerly gpt-4o-mini) or `AI_ADVANCED` ("platform:advanced", formerly gpt-4o); agents hold a tier or a fixed model. `ai_model_settings` (raw SQL) holds the platform choice (`company_id` '') and per-company overrides (parent company, e.g. a premium plan), cached 60 s (`aimodel:`). The company comes from the request through AsyncLocalStorage (`aiCompanyContext`, lazy lookup); scheduled and queued work uses the platform choice. `createAiClient()` resolves the tier, adapts parameters (GPT-5 and later reject `max_tokens` and any `temperature` but 1; they get `max_completion_tokens` with headroom and `reasoning_effort: "low"`), and sends `claude-*` models to Anthropic, answering in the OpenAI shape, streaming included. Defaults: `AI_STANDARD_MODEL` / `AI_ADVANCED_MODEL` env, else gpt-4o-mini / gpt-4o. A saved model must be listed by the provider and pass a test call.
- `db-idle.ts` — lets Neon pause when nobody uses Zyphos. API requests count as activity; after `DB_IDLE_MINUTES` (default 10) without one, background timers stop querying: the PG job queue polls only while jobs may wait (set on enqueue and at startup), the payroll and data-lake schedulers work from cached settings and query only when something is due, insight emails wait for the earliest `next_run_at`, billing runs once a day, and self-healing scans and session pruning wait for activity. New periodic database work must follow the same rule, or the database never pauses.
- `cache.ts` — TTL Map cache (`cacheGet/Set/Del/FlushPrefix`), Redis tier when configured. Writes must `cacheDel` the relevant keys (e.g. `perms:<userId>`).
- `rate-limit.ts` — general / AI / orchestration / login limiters. Standalone module to avoid a circular import: never import from `index.ts` in `routes.ts`.
- `dataLakeEnhancement.ts`, `self-healing*.ts` — features whose tables are created by raw `CREATE TABLE IF NOT EXISTS` at startup, not via Drizzle.
- `app-studio.ts` — App Studio, the chat-driven App Builder (`/app-builder/studio/:id`, preview at `/app-preview/:id`). Claude edits a draft through tools (pages, agents, workflows, integrations, app playbook docs). Every change is a checkpoint: a full app snapshot in `app_checkpoints`, and restoring copies an old snapshot into a new checkpoint. Employees see the published checkpoint until publish writes the snapshot into `custom_pages` / `custom_apps`. The user can stop a running prompt (`POST .../stop`, `runningTurns` holds an AbortController per app): pause aborts the Claude call, saves the work so far as a checkpoint and marks the reply `meta.paused` (Resume sends "Continue where you left off"; the history tells Claude what was done); cancel keeps no checkpoint and deletes agents and workflows that the turn created (preview sample data and playbook notes stay). Guardrails (`app_builder_state.guardrails`) are enforced in the tools, not only the prompt. Playbooks (`playbook_docs`) are per company (`company_id` NULL = platform); Claude may only write app-level docs. Its tables are raw SQL (`runAppStudioMigration` at startup), so write with pool queries.
- `app-runtime.ts` — how App Studio pages run. Claude writes pages as HTML (`kind: "html"`) plus shared files (`head.html`, `styles.css`, `shell.html` with `{{page}}`, `app.js`); `composeDocument()` joins them into one document. The client shows it in `components/app-frame.tsx`: an iframe sandboxed without `allow-same-origin`, whose `window.zyphos` bridge (data, me, agent, navigate, toast) posts messages to the parent, which calls `/api/app-runtime/:appId/:env/...` with the user's session. App data is in `app_records` (JSONB rows per app and collection), with env `draft` for the studio preview and `live` for the published app; at publish, `reference` records are copied to live collections that are still empty. Older apps' pages use the JSON block format drawn by `page-renderer.tsx`.
- `app-access.ts` — who can use which Custom App (Access Control → Custom Apps). Platform apps (`custom_apps.company_id` NULL) are installed into companies (`app_installs`, a shared install: one app, each company's data kept apart by `app_records.company_id`). `app_assignments` give an app to a role or user, with all pages (`page_ids` NULL, includes later pages) or chosen ones, `embedded` (Zyphos menu, via `/api/my-apps`) or `standalone`; `app_only` users are redirected to their standalone app. `app_standalone` holds the white-label settings per app and company: `/<company short code>/<path>` (`pages/standalone-app.tsx`, routed in `App.tsx`) or a custom domain (resolved from the host on first load; the domain must also be added in Render and pointed at it by DNS). The sign-in page (`components/standalone-sign-in.tsx`, live preview in the settings) is split-screen or centred; the picture is a brand pattern drawn from the colour, an upload, a link, or a free AI image from Pollinations.ai (no key, about one image per 45 s per server IP; the prompt leaves Zyphos), saved under `UPLOADS_DIR/standalone`. Company admins (Administrator role or roles/access-control permissions) manage their company's apps; super-admins all companies, installs and domains. Pages that App Studio published are edited only in App Studio: `blockStudioPageEdit` refuses edits and deletes from the Pages editor (publish/unpublish still allowed).
- `app-rbac.ts` — roles and permissions inside a Custom App (Access Control → Custom Apps → Roles & permissions, `components/app-roles-editor.tsx`). An access model has app roles, page → roles, per collection and role `view` none/own/department/all, `create`, `edit`/`delete` none/own/all, and actions (roles, protected `collection.field`s, agents). Claude proposes it in App Studio (`set_access`, `draft.access`, pages by key); publish saves it as the app's default (`app_access_models`, `company_id` ''), pages by id; company admins and super-admins edit a per-company copy that wins. `app_assignments.app_roles` gives app roles (empty: the default role). `app-runtime.ts` enforces it on every record call (own = `created_by`; department = `app_records.owner_department`, from the creator's employee record by email; seeing also includes `reference` records; edit/delete never reach past view), protected fields on updates, and agent runs. Company admins, super-admins, the builder in the preview and apps without roles have full access; the preview can view as a role (`?as=`). Pages read `zyphos.access` / `zyphos.can()` (`components/app-frame.tsx`, which also filters `zyphos.pages`); menus filter pages with `pagesForAppRoles`. Models are cached 30 s (`appmodel:` prefix).
- `app-builder-ai.ts` — the retired App Builder endpoints (`/api/app-builder/plan`, `refine-plan`, `build-stream`, `enhance`; no longer called by the client) call Claude through `appBuilderComplete()`; model from `APP_BUILDER_MODEL` (default `claude-opus-5-5`). The `/app-builder` page now only starts App Studio apps (its prompt is sent as the studio's first message via `sessionStorage`) and lists, edits, shares and deletes apps.

**Auth & tenancy (in `routes.ts`)**
- Session auth (`req.session.userId`). Two kinds of users: super-admin `users` and company `platform_users`. Helpers check `storage.getUser()` first; a hit means super-admin.
- `getSessionCompanyId(req)` returns the sub-company id if set, else the company id (null for super-admins). `getParentCompanyId(req)` always returns the parent company. Data lakes/repositories are parent-scoped — use `getParentCompanyId` for them.
- `platform_users` has no `role` column; `normalizePlatformUser()` hardcodes `role: "admin"`. Real permissions come from `roles` + `user_roles` (`getPlatformUserPermissions`, cached 5 min).
- `requirePermission(module)` lets platform users with zero permissions through (opt-in RBAC). Only users with some permissions but no `module:*` permission are blocked.
- Companies log in through short-code URLs (e.g. `/<shortcode>/`, handled by `company-login.tsx`).

**Client (`client/src/`)**
- React 18 + wouter routing (all routes in `App.tsx`), TanStack Query, shadcn/ui (`components/ui/`), Tailwind. Sidebar/nav is filtered by the server-side RBAC endpoints.
- `lib/queryClient.ts`: the default query function fetches `queryKey.join("/")`, so query keys are URL segments. Use `apiRequest(method, url, data)` for mutations. A 401 clears the cache and reloads the page.

## Conventions that bite

- **Pagination is mandatory**: every list endpoint returns `{ data, total, page, limit, pages }` (use `parsePagination` / `paginateArray` in `routes.ts`). Every client `useQuery` hitting a list endpoint needs `select: (res: any) => Array.isArray(res) ? res : (res?.data ?? [])`, or `.map` will crash.
- **Drizzle writes on raw-SQL tables silently no-op**: for tables created by raw SQL rather than `db:push` (e.g. `data_semantic_layers`), do INSERT/UPDATE/DELETE with `pool.connect()` + `client.query()` and parameterized SQL. Drizzle reads work.
- After a DELETE, use `queryClient.removeQueries` instead of `invalidateQueries` where `staleTime: Infinity` would serve stale lists.
- Wrap whole async route handlers that call AI in try/catch. Guard AI output fields before inserting them (null strings fail drizzle-zod `z.string()`).
- Wrap async `setInterval` ticks in `.catch()`. An unhandled rejection crashes the Node 20 process.
- File uploads must check both extension and MIME type (see the multer instances in `routes.ts`). Spreadsheet exports use `exceljs`; `xlsx` is only for reading.
- The request logger redacts sensitive paths (`SENSITIVE_PATHS` in `index.ts`). Add new PII endpoints there.

`.agents/memory/` holds detailed design notes from earlier agent sessions (MSSQL SOCKS5 proxy, data-lake sync errors, semantic layer generation, security hardening, scalability). Read the relevant one before changing those areas. Some entries in its `MEMORY.md` index point to files that don't exist.
