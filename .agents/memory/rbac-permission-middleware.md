---
name: RBAC requirePermission and platform_users
description: Quirks in the requirePermission middleware and platform user role system that cause 403s on AI Agents / Orchestrator pages.
---

## The Rules

### platform_users has no `role` column
The `platform_users` DB table has no `role` column. `normalizePlatformUser()` in routes.ts hardcodes `role: "admin"` for all platform users in the API response. Do NOT use `platformUser.role` to check admin status — it will always be `undefined`.

**Why:** The "role" concept for platform users comes from the RBAC `roles` + `user_roles` join tables, not a column on `platform_users`.

### requirePermission empty-perms bypass
`requirePermission(module)` in routes.ts now allows platform users through if `perms.length === 0`. This is the opt-in RBAC pattern: only enforce restrictions when roles with explicit non-empty permissions are assigned.

**Why:** A company admin assigned to a role like "Marketing" (empty permissions `{}`) would otherwise be blocked from every `requirePermission`-gated endpoint. `getPlatformUserPermissions` returns `[]` for such users, and the bypass lets them through.

**How to apply:** Whenever adding a new `requirePermission(...)` guard, remember that users with no role-permissions at all will pass through. Only users with roles that have some permissions but NOT the required module:* permission will be blocked.

### Paginated endpoints need `select` on useQuery
All list API endpoints return `{data, total, page, limit, pages}`. Frontend `useQuery` calls that expect a plain array must add:
```ts
select: (res: any) => Array.isArray(res) ? res : (res?.data ?? [])
```
Missing this causes "undefined is not a function" runtime errors when the component tries to iterate the response object.

**Why:** The global pagination pattern wraps every list response in a pagination envelope.
