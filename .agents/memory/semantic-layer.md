---
name: Semantic Layer Generation Route
description: Notes on the /api/data-repositories/:id/generate-semantic-layer endpoint — what works and what fails.
---

## The Problem
- 612 tables → raw schema text ~620KB → slicing to 12000 chars gave OpenAI a truncated/useless schema
- Route body was NOT wrapped in outer try-catch → async errors outside inner try-catch were unhandled rejections
- AI could return null/undefined for required string fields (entityName, businessName) → Zod `z.string()` validation failure → "The string did not match the expected pattern."

## The Fix
1. Wrap the ENTIRE route handler in `try { ... } catch (err) { res.status(500).json({ message: err.message }) }`
2. Select 60 most relevant tables: score = fkCount×3 + colCount, sort desc, take top 60 tables + 5 views
3. Use compact schema format: `TableName[type]: PK:col | FK:col→ref | col:type,...`
4. Add `safeStr(v, fallback)` guard: `(typeof v === "string" && v.trim() ? v.trim() : fallback)` for all required string inserts
5. Check Array.isArray() for all jsonb array inserts before passing

## Result
65 tables selected → 66KB schema text → OpenAI gpt-4o (12s) → 5 entities + 3 inferred relationships

**Why:** Drizzle-zod generates z.string() for text/varchar notNull columns; passing null from AI response fails with "The string did not match the expected pattern." (Zod's generic string mismatch error).
