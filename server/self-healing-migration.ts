import { pool } from "./db";

export async function runSelfHealingMigration(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS self_healing_runs (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        company_id TEXT,
        started_at TIMESTAMP DEFAULT NOW(),
        completed_at TIMESTAMP,
        status TEXT NOT NULL DEFAULT 'running',
        issue_count INTEGER DEFAULT 0,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS self_healing_issues (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        run_id TEXT NOT NULL REFERENCES self_healing_runs(id),
        company_id TEXT,
        category TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'medium',
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        diagnosis TEXT NOT NULL,
        proposed_fix TEXT NOT NULL,
        fix_sql TEXT,
        estimated_impact TEXT NOT NULL,
        risk_level TEXT NOT NULL DEFAULT 'safe',
        status TEXT NOT NULL DEFAULT 'pending_review',
        approved_by TEXT,
        approved_at TIMESTAMP,
        executed_by TEXT,
        executed_at TIMESTAMP,
        verified_at TIMESTAMP,
        result_message TEXT,
        result_rows_affected INTEGER,
        created_at TIMESTAMP DEFAULT NOW()
      );

      -- Columns added to shared/schema.ts after the table was first created.
      ALTER TABLE self_healing_issues
        ADD COLUMN IF NOT EXISTS check_id TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS affected_target TEXT NOT NULL DEFAULT '',
        ADD COLUMN IF NOT EXISTS fix_payload JSONB,
        ADD COLUMN IF NOT EXISTS requires_confirmation BOOLEAN NOT NULL DEFAULT false;
    `);
    console.log("[self-healing] Migration complete: tables ensured.");
  } catch (err: any) {
    console.error("[self-healing] Migration failed:", err.message);
    throw err;
  } finally {
    client.release();
  }
}
