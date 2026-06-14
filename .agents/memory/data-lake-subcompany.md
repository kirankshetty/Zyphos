---
name: Data Lake sub-company scoping
description: Data Lakes and Repositories are configured at the parent-company level, not per sub-company; sub-company platform users must use parent companyId for lake/repo lookups.
---

## The Rule
Data Lakes (`data_lakes` table) and Data Repositories (`data_repositories` table) are always stored with `company_id` = the **parent** company. Sub-company platform users have `platform_users.sub_company_id` set, which causes `getSessionCompanyId()` to return the sub_company_id — but that sub_company_id will never match any lake or repo.

**Why:** Lakes and repos are created at the company level through admin config; sub-companies are organizational units that inherit the parent company's data infrastructure.

**How to apply:** Any endpoint that queries `getAllDataLakes(companyId)` or `getDataRepositories(companyId)` must use `getParentCompanyId(req)` (always returns `pu.companyId`, not `pu.subCompanyId`). Use `getSessionCompanyId(req)` only for data that IS sub-company scoped (e.g. employee records if multitenanted by sub-company).

## The `getParentCompanyId` helper (added to routes.ts)
```ts
async function getParentCompanyId(req: Request): Promise<string | null> {
  if (!req.session.userId) return null;
  const user = await storage.getUser(req.session.userId);
  if (user) return null;
  const pu = await storage.getPlatformUser(req.session.userId);
  if (!pu) return null;
  return pu.companyId || null;  // always parent — never subCompanyId
}
```

## Data Insights endpoint pattern
For `/api/data-insights/query`, use:
```ts
const effectiveCompanyId = parentCompanyId || companyId;  // parent wins
const repos = await storage.getDataRepositories(effectiveCompanyId!);
const allLakes = await storage.getAllDataLakes(effectiveCompanyId!);
```

## tableMapping.columns can be empty
When a lake's `tableMapping[].columns` is `[]`, the schema context text would show empty columns and confuse the AI. Fix: build destination column names from the source table's schema (in `repoSchemasMap`) + `columnAliases` map (`{sourceColName: destColName}`):
```ts
const aliases: Record<string, string> = m.columnAliases || {};
const sourceCols = sourceSchemasByName[m.sourceTable] || [];
destCols = sourceCols.map((c: any) => aliases[c.name] || c.name);
```
