---
name: Drizzle ORM silent insert failure
description: db.insert().values().returning() silently returns [] for tables created via raw SQL migration, not drizzle-kit push
---

## Rule
For any table added to the schema via raw SQL (not through drizzle-kit push/migrate), do NOT use `db.insert(table).values(data).returning()` — it silently returns `[]` and writes nothing to the database. No error is thrown; the route returns 200 with an empty body.

**Why:** Drizzle's ORM layer appears to have an internal reconciliation issue with tables that exist in the database but were not created through Drizzle's own migration tooling. The `returning()` call executes but PostgreSQL returns 0 rows, implying the INSERT never ran (no error, no data).

**How to apply:** For tables added via raw SQL migration (e.g. `data_semantic_layers`, `data_semantic_entities`), use `pool.connect()` + `client.query()` with parameterized raw SQL for all write operations (INSERT, UPDATE, DELETE). Read operations (`db.select()`, `db.query()`) are unaffected and work fine.

```typescript
// WRONG — silently returns [] for raw-SQL-migrated tables
const [row] = await db.insert(dataSemanticLayers).values(data).returning();

// CORRECT — use pool directly
import { pool } from "./db";
const client = await pool.connect();
try {
  const result = await client.query(
    `INSERT INTO data_semantic_layers (repository_id, name, ...) VALUES ($1, $2, ...) RETURNING *`,
    [data.repositoryId, data.name, ...]
  );
  return result.rows[0];
} finally {
  client.release();
}
```

The fix was confirmed working: `data_semantic_layers` create/update/delete all switched to raw SQL via pool; select operations left on Drizzle ORM as they work fine.
