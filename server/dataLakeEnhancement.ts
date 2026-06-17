import type { Express, Request, Response, NextFunction } from "express";
import { pool } from "./db";

type MiddlewareFn = (req: Request, res: Response, next: NextFunction) => Promise<void>;

export async function runDataLakeEnhancementMigration(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS data_lake_pipeline_runs (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        lake_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        trigger_type TEXT NOT NULL DEFAULT 'manual',
        layer TEXT NOT NULL DEFAULT 'full',
        status TEXT NOT NULL DEFAULT 'running',
        source_name TEXT,
        tables_synced INTEGER NOT NULL DEFAULT 0,
        rows_ingested INTEGER NOT NULL DEFAULT 0,
        rows_quarantined INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER,
        error_message TEXT,
        started_at TIMESTAMPTZ DEFAULT NOW(),
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS data_quality_rules (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        lake_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        table_pattern TEXT NOT NULL DEFAULT '*',
        rule_type TEXT NOT NULL,
        field_name TEXT NOT NULL,
        min_value NUMERIC,
        max_value NUMERIC,
        is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS data_quarantine_records (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        lake_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        pipeline_run_id TEXT,
        destination_table TEXT NOT NULL,
        rule_id TEXT,
        rule_name TEXT,
        rule_type TEXT,
        failed_field TEXT,
        violation_count INTEGER NOT NULL DEFAULT 0,
        sample_records JSONB,
        quarantined_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS data_lake_watermarks (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        lake_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        source_table TEXT NOT NULL,
        watermark_column TEXT NOT NULL DEFAULT 'updated_at',
        last_value TEXT,
        rows_at_last_sync INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(lake_id, source_table)
      );
    `);
    // Startup cleanup — any "running" run older than 10 minutes was killed by a server restart.
    // Mark them failed so the UI doesn't show a perpetual "Deploy in progress…" banner.
    const staleResult = await client.query(`
      UPDATE data_lake_pipeline_runs
         SET status = 'failed',
             error_message = 'Deploy was interrupted — the server restarted while this job was in progress.',
             completed_at  = NOW(),
             duration_ms   = FLOOR(EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)
       WHERE status = 'running'
         AND started_at < NOW() - INTERVAL '10 minutes'
    `);
    if ((staleResult.rowCount ?? 0) > 0) {
      console.log(`[data-lake-migration] Marked ${staleResult.rowCount} stale running pipeline run(s) as failed.`);
    }
    console.log("[data-lake-migration] Enhancement tables ensured.");
  } catch (err: any) {
    console.error("[data-lake-migration] Error:", err?.message);
  } finally {
    client.release();
  }
}

export async function createPipelineRun(
  lakeId: string,
  companyId: string,
  triggerType: "manual" | "scheduled" | "deploy",
  sourceName: string,
): Promise<string> {
  const client = await pool.connect();
  try {
    const r = await client.query(
      `INSERT INTO data_lake_pipeline_runs (lake_id, company_id, trigger_type, source_name, status, started_at)
       VALUES ($1, $2, $3, $4, 'running', NOW()) RETURNING id`,
      [lakeId, companyId, triggerType, sourceName || null],
    );
    return r.rows[0]?.id ?? "";
  } finally {
    client.release();
  }
}

export async function completePipelineRun(
  runId: string,
  status: "completed" | "failed" | "partial",
  tablesSynced: number,
  rowsIngested: number,
  rowsQuarantined: number,
  errorMessage?: string,
): Promise<void> {
  if (!runId) return;
  const client = await pool.connect();
  try {
    await client.query(
      `UPDATE data_lake_pipeline_runs
       SET status=$1, tables_synced=$2, rows_ingested=$3, rows_quarantined=$4,
           error_message=$5, completed_at=NOW(),
           duration_ms=FLOOR(EXTRACT(EPOCH FROM (NOW()-started_at))*1000)
       WHERE id=$6`,
      [status, tablesSynced, rowsIngested, rowsQuarantined, errorMessage ?? null, runId],
    );
  } finally {
    client.release();
  }
}

export async function upsertWatermark(
  lakeId: string,
  companyId: string,
  sourceTable: string,
  watermarkColumn: string,
  lastValue: string,
  rowsAtLastSync: number,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(
      `INSERT INTO data_lake_watermarks
         (lake_id, company_id, source_table, watermark_column, last_value, rows_at_last_sync, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,NOW())
       ON CONFLICT (lake_id, source_table)
       DO UPDATE SET watermark_column=$4, last_value=$5, rows_at_last_sync=$6, updated_at=NOW()`,
      [lakeId, companyId, sourceTable, watermarkColumn, lastValue, rowsAtLastSync],
    );
  } finally {
    client.release();
  }
}

export async function recordQuarantineViolation(
  lakeId: string,
  companyId: string,
  runId: string,
  destTable: string,
  ruleId: string,
  ruleName: string,
  ruleType: string,
  failedField: string,
  violationCount: number,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(
      `INSERT INTO data_quarantine_records
         (lake_id, company_id, pipeline_run_id, destination_table, rule_id, rule_name, rule_type, failed_field, violation_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [lakeId, companyId, runId, destTable, ruleId, ruleName, ruleType, failedField, violationCount],
    );
  } finally {
    client.release();
  }
}

export function registerDataLakeEnhancementRoutes(
  app: Express,
  requireAdmin: MiddlewareFn,
): void {
  app.get("/api/data-lakes/:id/pipeline-runs", requireAdmin, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT id, trigger_type, layer, status, source_name, tables_synced, rows_ingested,
                rows_quarantined, duration_ms, error_message, started_at, completed_at
         FROM data_lake_pipeline_runs WHERE lake_id=$1
         ORDER BY started_at DESC LIMIT 50`,
        [req.params.id],
      );
      res.json(r.rows);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  app.get("/api/data-lakes/:id/quality-rules", requireAdmin, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT id, rule_name, table_pattern, rule_type, field_name, min_value, max_value, is_enabled, created_at
         FROM data_quality_rules WHERE lake_id=$1 ORDER BY created_at ASC`,
        [req.params.id],
      );
      res.json(r.rows);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  app.post("/api/data-lakes/:id/quality-rules", requireAdmin, async (req, res) => {
    const { ruleName, tablePattern, ruleType, fieldName, minValue, maxValue } = req.body;
    if (!ruleName || !ruleType || !fieldName)
      return res.status(400).json({ message: "ruleName, ruleType and fieldName are required" });
    try {
      const sess = req.session as any;
      const companyId = sess.companyId ?? "";
      const r = await pool.query(
        `INSERT INTO data_quality_rules
           (lake_id, company_id, rule_name, table_pattern, rule_type, field_name, min_value, max_value)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [req.params.id, companyId, ruleName, tablePattern ?? "*", ruleType, fieldName, minValue ?? null, maxValue ?? null],
      );
      res.json(r.rows[0]);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  app.put("/api/data-lakes/:id/quality-rules/:ruleId", requireAdmin, async (req, res) => {
    const fields = ["is_enabled", "rule_name", "table_pattern", "rule_type", "field_name", "min_value", "max_value"];
    const keyMap: Record<string, string> = {
      isEnabled: "is_enabled", ruleName: "rule_name", tablePattern: "table_pattern",
      ruleType: "rule_type", fieldName: "field_name", minValue: "min_value", maxValue: "max_value",
    };
    const updates: string[] = [];
    const vals: any[] = [];
    let idx = 1;
    for (const [jsKey, colKey] of Object.entries(keyMap)) {
      if (req.body[jsKey] !== undefined) {
        updates.push(`${colKey}=$${idx++}`);
        vals.push(req.body[jsKey]);
      }
    }
    if (updates.length === 0) return res.status(400).json({ message: "No fields to update" });
    vals.push(req.params.ruleId);
    try {
      const r = await pool.query(
        `UPDATE data_quality_rules SET ${updates.join(",")} WHERE id=$${idx} RETURNING *`,
        vals,
      );
      res.json(r.rows[0]);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  app.delete("/api/data-lakes/:id/quality-rules/:ruleId", requireAdmin, async (req, res) => {
    try {
      await pool.query(
        `DELETE FROM data_quality_rules WHERE id=$1 AND lake_id=$2`,
        [req.params.ruleId, req.params.id],
      );
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  app.get("/api/data-lakes/:id/watermarks", requireAdmin, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT id, source_table, watermark_column, last_value, rows_at_last_sync, updated_at
         FROM data_lake_watermarks WHERE lake_id=$1 ORDER BY source_table ASC`,
        [req.params.id],
      );
      res.json(r.rows);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  app.get("/api/data-lakes/:id/quarantine-summary", requireAdmin, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT destination_table, rule_name, rule_type, SUM(violation_count)::int AS total_violations,
                MAX(quarantined_at) AS last_quarantined
         FROM data_quarantine_records WHERE lake_id=$1
         GROUP BY destination_table, rule_name, rule_type
         ORDER BY last_quarantined DESC LIMIT 20`,
        [req.params.id],
      );
      res.json(r.rows);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });
}
