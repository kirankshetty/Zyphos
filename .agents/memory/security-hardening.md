---
name: Security hardening
description: Security decisions made during the audit hardening pass — login, file upload, AI calls, RBAC cache, xlsx CVE.
---

## Login rate limiting + account lockout
- `loginRateLimiter` exported from `server/rate-limit.ts`: 10 req / 15 min per IP, `skipSuccessfulRequests: true`
- Applied as second middleware on `POST /api/auth/login`
- `loginFailures` Map (keyed by lowercase email) tracks per-account failures; locks after 5 failures for 15 min
- On successful login: `loginFailures.delete(email)`. On failure: increment count, set lockedUntil when threshold reached.

**Why:** IP-only rate limiting is bypassable; per-account lockout stops credential stuffing against a single target account.

## Multer file-type hardening
Three multer instances — all now check MIME type AND file extension:
- `upload` (logo uploads): `ALLOWED_IMAGE_EXTS` + `ALLOWED_IMAGE_MIMES` (PNG/JPG/GIF/SVG/WebP)
- `importUpload` (employee bulk import): `ALLOWED_IMPORT_EXTS` + `ALLOWED_IMPORT_MIMES` (.xlsx/.xls/.csv)
- `templateUpload` (templates): `ALLOWED_TEMPLATE_EXTS` + `ALLOWED_TEMPLATE_MIMES` (office + pdf)
Extension-only checks are trivially bypassed by renaming; MIME must also be validated.

## RBAC permissions cache
`getPlatformUserPermissions(userId)` now reads from / writes to cache key `perms:<userId>` with 300s TTL.
Cache is invalidated (`cacheDel`) in:
- `POST /api/platform-users/:id/roles` (role assigned)
- `DELETE /api/platform-users/:userId/roles/:roleId` (role removed)

**Why:** This function is called on every `requirePermission()` check and on every `/api/my-sections` request. Without caching it does 2 DB queries per authenticated request.

## xlsx → exceljs write path (CVE fix)
- SheetJS (xlsx) 0.18.x has prototype-pollution CVEs
- The XLSX.write() export path (`generate_report` action) replaced with exceljs `Workbook` + `wb.xlsx.writeBuffer()`
- The XLSX.read() import path is kept for template parsing (admin-uploaded files, lower risk)
- `exceljs` package is installed

## AI call timeouts
`AI_CALL_TIMEOUT_MS = 45_000` passed to both `getOpenAIClient()` (OpenAI SDK `timeout` option) and `getAnthropicClient()` (Anthropic SDK `timeout` option).
`aiApiLimiter` added to `GET /api/employees/ai-insights` which was previously uncovered.

## .env.example
Created at project root. Documents all required and optional env vars without any real values.
