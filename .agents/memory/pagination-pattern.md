---
name: Pagination pattern
description: How pagination works end-to-end across server and frontend in Zyphos
---

## Rule
ALL list endpoints return `{ data: T[], total: number, page: number, limit: number, pages: number }`. No endpoint returns a plain unbounded array.

**Why:** Unbounded DB reads are a scalability and latency hazard at scale. The decision was made to make pagination mandatory and always-on.

## Server helpers (server/routes.ts, module-level)
```ts
function parsePagination(req, defaultLimit = 50) {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || defaultLimit));
  return { page, limit };
}
function paginateArray(arr, page, limit) {
  return { data: arr.slice((page-1)*limit, page*limit), total: arr.length, page, limit, pages: Math.ceil(arr.length/limit)||1 };
}
```

## Two strategies
- **DB-level** (large tables): storage.*Paginated() methods use Drizzle LIMIT/OFFSET. Covered: employees, leaveRequests, attendance, jobPostings, payrollRecords, helpdeskTickets, aiExecutionLogs, notifications, accountTransactions.
- **In-memory paginateArray()** (small/medium): fetch all from DB, then slice. All other list endpoints.

## Frontend pattern
Every `useQuery` fetching a list endpoint MUST include:
```ts
select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
```
This handles both paginated `{ data: [] }` and plain array fallback. Without this, components that call `.map()`, `.filter()`, `.length` on the result will break.

**How to apply:** Any time a new list endpoint is added on the server, or a new `useQuery` is added on the client that fetches a list endpoint, apply the select transform.
