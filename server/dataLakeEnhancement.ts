import type { Express, Request, Response, NextFunction } from "express";
import { pool } from "./db";
import Anthropic from "@anthropic-ai/sdk";

type MiddlewareFn = (req: Request, res: Response, next: NextFunction) => Promise<void>;

type SilverRule = {
  rule_type: string;
  column: string;
  params: Record<string, any>;
  description?: string;
};

type MssqlPool = {
  request: () => any;
  close: () => Promise<void>;
};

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

      CREATE TABLE IF NOT EXISTS data_lake_silver_rules (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        lake_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        source_bronze_table TEXT NOT NULL,
        destination_silver_table TEXT NOT NULL,
        rules JSONB NOT NULL DEFAULT '[]',
        generated_by TEXT NOT NULL DEFAULT 'ai',
        status TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(lake_id, source_bronze_table)
      );

      CREATE TABLE IF NOT EXISTS data_lake_gold_definitions (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        lake_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        gold_table TEXT NOT NULL,
        gold_type TEXT NOT NULL DEFAULT 'view',
        description TEXT,
        source_silver_tables JSONB NOT NULL DEFAULT '[]',
        transform_sql TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        last_refreshed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(lake_id, gold_table)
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

export async function generateSilverRules(
  lakeId: string,
  companyId: string,
  bronzeTable: string,
): Promise<{ success: boolean; silverTable: string; rules: SilverRule[] }> {
  const silverTable = bronzeTable.replace(/^bronze_/, "silver_");

  // Load lake + table mapping to derive column list as fallback
  const lakeRow = await pool.query(
    `SELECT destination_db_type, destination_config, repository_id, repository_ids, table_mapping FROM data_lakes WHERE id=$1`,
    [lakeId],
  );
  const lake = lakeRow.rows[0];
  if (!lake) throw new Error("Lake not found");

  const dbType = (lake.destination_db_type || "postgresql").toLowerCase();
  const isMssql = dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server";

  // Build column list from tableMapping (known from previous sync) — no live DB needed
  const tableMappingArr: Array<{ destinationTable: string; columns?: string[]; columnAliases?: Record<string, string> }> =
    (lake.table_mapping as any) || [];
  const mappingsForTable = tableMappingArr.filter(m => m.destinationTable === bronzeTable);
  const knownColumns = mappingsForTable.flatMap(m => {
    // Prefer columnAliases values (the destination column names)
    if (m.columnAliases && Object.keys(m.columnAliases).length > 0) {
      return Object.values(m.columnAliases);
    }
    return m.columns || [];
  });

  // Try to get live sample from MSSQL destination (best effort)
  let sampleRows: Record<string, any>[] = [];
  let liveColumns: string[] = [];

  if (isMssql) {
    const destPool = await getMssqlDestPool(lakeId).catch(() => null);
    if (destPool) {
      try {
        const r = await destPool.request().query(`SELECT TOP 20 * FROM [${bronzeTable}]`);
        sampleRows = r.recordset ?? [];
        liveColumns = sampleRows[0] ? Object.keys(sampleRows[0]) : [];
        console.log(`[generateSilverRules] sampled ${sampleRows.length} rows from ${bronzeTable}`);
      } catch (e: any) {
        console.warn(`[generateSilverRules] could not sample ${bronzeTable}:`, e?.message);
      } finally {
        await destPool.close().catch(() => {});
      }
    }
  }

  // Use live columns if available, fall back to known columns from mapping
  const columns = liveColumns.length > 0 ? liveColumns : knownColumns;

  if (columns.length === 0) {
    console.warn(`[generateSilverRules] no columns found for ${bronzeTable} — skipping AI generation`);
    // Save minimal fallback rules
    const fallbackRules: SilverRule[] = [
      { rule_type: "dedup", column: "*", params: { key_column: "employee_id" }, description: "Deduplicate on employee_id" },
      { rule_type: "drop_null", column: "employee_id", params: {}, description: "Drop rows with null employee_id" },
    ];
    await pool.query(
      `INSERT INTO data_lake_silver_rules
         (lake_id, company_id, source_bronze_table, destination_silver_table, rules, generated_by, updated_at)
       VALUES ($1,$2,$3,$4,$5,'ai',NOW())
       ON CONFLICT (lake_id, source_bronze_table)
       DO UPDATE SET rules=$5, updated_at=NOW()`,
      [lakeId, companyId, bronzeTable, silverTable, JSON.stringify(fallbackRules)],
    );
    return { success: true, silverTable, rules: fallbackRules };
  }

  // Build profile from live samples or column names only
  const nullCounts: Record<string, number> = {};
  for (const col of columns) {
    nullCounts[col] = sampleRows.filter(r => r[col] === null || r[col] === undefined || r[col] === "").length;
  }
  // Compact profile — just column name + null_pct (skip sample_values to keep prompt small)
  const profile = columns.map(col => ({
    col,
    null_pct: sampleRows.length > 0 ? Math.round((nullCounts[col] / sampleRows.length) * 100) : null,
  }));

  // Date-like column detection — only columns whose names strongly imply a calendar date
  // Exclude _key, _id, candidate_id, etc. that may be stored as bigint identifiers
  const DATE_COL_PATTERN = /^(date_of_|contract_start|contract_end|last_working|resignation_date|date_of_birth|_date$|_at$)/i;
  const dateCols = columns.filter(c => DATE_COL_PATTERN.test(c) && !/(_id|_key|candidate_id)/i.test(c));
  const trimCols = columns.filter(c =>
    /^(first_name|last_name|full_name|department_name|designation|grade|employment_type|employee_status|marital_status|gender|nationality)$/.test(c),
  );
  const nullHeavyCols = profile.filter(p => p.null_pct !== null && p.null_pct > 60).map(p => p.col)
    .filter(c => !dateCols.includes(c) && !/(_id|_key)$/i.test(c));

  // Build rules deterministically
  const rules: SilverRule[] = [
    { rule_type: "dedup", column: "*", params: { key_column: "employee_id" }, description: "Deduplicate on employee_id" },
    ...columns.filter(c => c === "employee_id" || c === "employment_contract_id")
      .map(c => ({ rule_type: "drop_null" as const, column: c, params: {}, description: `Drop rows with null ${c}` })),
    ...dateCols.map(c => ({ rule_type: "cast_date" as const, column: c, params: {}, description: `Cast ${c} to DATE` })),
    ...trimCols.map(c => ({ rule_type: "trim" as const, column: c, params: {}, description: `Trim whitespace from ${c}` })),
    ...nullHeavyCols.map(c => ({ rule_type: "fill_null" as const, column: c, params: { fill_value: "Unknown" }, description: `Fill null ${c} with Unknown` })),
  ];

  await pool.query(
    `INSERT INTO data_lake_silver_rules
       (lake_id, company_id, source_bronze_table, destination_silver_table, rules, generated_by, updated_at)
     VALUES ($1,$2,$3,$4,$5,'ai',NOW())
     ON CONFLICT (lake_id, source_bronze_table)
     DO UPDATE SET rules=$5, generated_by='ai', updated_at=NOW()`,
    [lakeId, companyId, bronzeTable, silverTable, JSON.stringify(rules)],
  );

  console.log(`[generateSilverRules] ${bronzeTable} → ${silverTable}: ${rules.length} rules saved`);
  return { success: true, silverTable, rules };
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

  // ── Silver rules ───────────────────────────────────────────────────────────
  app.get("/api/data-lakes/:id/silver-rules", requireAdmin, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT id, source_bronze_table, destination_silver_table, rules, generated_by, status, created_at, updated_at
         FROM data_lake_silver_rules WHERE lake_id=$1 ORDER BY source_bronze_table ASC`,
        [req.params.id],
      );
      res.json(r.rows);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  app.post("/api/data-lakes/:id/generate-silver-rules", requireAdmin, async (req, res) => {
    const sess = req.session as any;
    const companyId = sess.companyId ?? "";
    const { bronzeTable } = req.body;
    if (!bronzeTable) return res.status(400).json({ message: "bronzeTable is required" });
    try {
      const result = await generateSilverRules(req.params.id, companyId, bronzeTable);
      res.json(result);
    } catch (err: any) {
      console.error("[generate-silver-rules] error:", err?.message);
      res.status(500).json({ message: err?.message ?? "Failed to generate Silver rules" });
    }
  });

  // ── Gold definitions ───────────────────────────────────────────────────────
  app.get("/api/data-lakes/:id/gold-definitions", requireAdmin, async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT id, gold_table, gold_type, description, source_silver_tables, transform_sql, status, last_refreshed_at, created_at
         FROM data_lake_gold_definitions WHERE lake_id=$1 ORDER BY gold_table ASC`,
        [req.params.id],
      );
      res.json(r.rows);
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });

  // ── Medallion status summary ───────────────────────────────────────────────
  app.get("/api/data-lakes/:id/medallion-status", requireAdmin, async (req, res) => {
    try {
      const lakeId = req.params.id;
      const [sr, gd, runs] = await Promise.all([
        pool.query(
          `SELECT source_bronze_table, destination_silver_table, status, updated_at,
                  COALESCE(jsonb_array_length(rules::jsonb), 0) AS rule_count
           FROM data_lake_silver_rules WHERE lake_id=$1`,
          [lakeId],
        ),
        pool.query(
          `SELECT gold_table, gold_type, description, status, last_refreshed_at FROM data_lake_gold_definitions WHERE lake_id=$1`,
          [lakeId],
        ),
        pool.query(
          `SELECT layer, status, tables_synced, rows_ingested, started_at, completed_at
           FROM data_lake_pipeline_runs WHERE lake_id=$1 ORDER BY started_at DESC LIMIT 10`,
          [lakeId],
        ),
      ]);
      res.json({
        silverRules: sr.rows,
        goldDefinitions: gd.rows,
        recentRuns: runs.rows,
      });
    } catch (err: any) {
      res.status(500).json({ message: err?.message ?? "Failed" });
    }
  });
}

// ── Silver/Gold pipeline engine ────────────────────────────────────────────

async function getMssqlDestPool(lakeId: string): Promise<MssqlPool | null> {
  try {
    const lakeRow = await pool.query(
      `SELECT destination_db_type, destination_config, repository_id, repository_ids FROM data_lakes WHERE id=$1`,
      [lakeId],
    );
    if (!lakeRow.rows[0]) return null;
    const lake = lakeRow.rows[0];
    const dbType = (lake.destination_db_type || "postgresql").toLowerCase();
    if (!(dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server")) return null;

    const cfg = (lake.destination_config as Record<string, any>) || {};
    const repoIds: string[] = Array.isArray(lake.repository_ids) && lake.repository_ids.length
      ? lake.repository_ids : [lake.repository_id];
    const repoRes = await pool.query(`SELECT * FROM data_repositories WHERE id = ANY($1)`, [repoIds]);
    const repo = repoRes.rows[0];

    const mssqlMod = await import("mssql");
    const mssql = (mssqlMod as any).default ?? mssqlMod;

    const host = (cfg.host || cfg.server || "localhost").replace(/,\d+$/, "");
    const port = parseInt((cfg.host || cfg.server || "").includes(",")
      ? (cfg.host || cfg.server || "").split(",")[1]
      : (cfg.port || "1433"), 10);

    const connCfg: any = {
      server: host, port,
      database: cfg.database || cfg.dbName || "master",
      user: cfg.username || cfg.user,
      password: cfg.password,
      options: { encrypt: true, trustServerCertificate: false },
      connectionTimeout: 20000,
      requestTimeout: 60000,
    };

    if (repo?.connectionConfig?.relayToken) {
      const token = repo.connectionConfig.relayToken;
      const relayHost = "relay.zyphos.com";
      const relayPort = 443;
      const net = await import("net");
      const tls = await import("tls");
      connCfg.connector = () => new Promise<any>((resolve, reject) => {
        const sock = tls.connect({ host: relayHost, port: relayPort, servername: relayHost }, () => {
          sock.write(JSON.stringify({ token, target: `${host}:${port}` }) + "\n");
          resolve(sock);
        });
        sock.on("error", reject);
        setTimeout(() => reject(new Error("relay connect timeout")), 15000);
      });
    }

    return await mssql.connect(connCfg);
  } catch (err: any) {
    console.error("[getMssqlDestPool] error:", err?.message);
    return null;
  }
}

function applySilverRulesSql(
  bronzeTable: string,
  silverTable: string,
  rules: SilverRule[],
  allColumns: string[],
): { cte: string; colList: string[] } {
  const dedupRule = rules.find(r => r.rule_type === "dedup");
  const dedupKey = dedupRule?.params?.key_column || "employee_id";
  const dropNullCols = rules.filter(r => r.rule_type === "drop_null").map(r => r.column);

  // Build per-column transform map
  const transformMap = new Map<string, string>();
  for (const rule of rules) {
    if (rule.rule_type === "dedup" || rule.rule_type === "drop_null") continue;
    if (transformMap.has(rule.column)) continue;
    const col = `[${rule.column}]`;
    if (rule.rule_type === "trim") {
      transformMap.set(rule.column, `LTRIM(RTRIM(CAST(${col} AS NVARCHAR(MAX)))) AS [${rule.column}]`);
    } else if (rule.rule_type === "cast_date") {
      transformMap.set(rule.column, `TRY_CAST(${col} AS DATE) AS [${rule.column}]`);
    } else if (rule.rule_type === "cast_int") {
      transformMap.set(rule.column, `TRY_CAST(${col} AS INT) AS [${rule.column}]`);
    } else if (rule.rule_type === "cast_bool") {
      const trueVals = (rule.params?.true_values || ["1", "True", "Yes"]).map((v: string) => `'${v}'`).join(",");
      transformMap.set(rule.column, `CASE WHEN CAST(${col} AS NVARCHAR(50)) IN (${trueVals}) THEN 1 ELSE 0 END AS [${rule.column}]`);
    } else if (rule.rule_type === "fill_null") {
      transformMap.set(rule.column, `COALESCE(${col}, '${rule.params?.fill_value ?? "Unknown"}') AS [${rule.column}]`);
    } else if (rule.rule_type === "normalise_case") {
      if (rule.params?.case === "upper") {
        transformMap.set(rule.column, `UPPER(${col}) AS [${rule.column}]`);
      } else if (rule.params?.case === "lower") {
        transformMap.set(rule.column, `LOWER(${col}) AS [${rule.column}]`);
      } else {
        transformMap.set(rule.column, `${col}`);
      }
    }
  }

  // Build explicit column list to avoid MSSQL duplicate-column error from SELECT *
  const colSet = allColumns.length > 0 ? allColumns : Array.from(new Set([dedupKey, ...transformMap.keys()]));
  const selectCols = colSet.map(c => transformMap.get(c) ?? `[${c}]`).join(",\n    ");

  const whereClause = dropNullCols.length > 0
    ? `WHERE ${dropNullCols.map(c => `[${c}] IS NOT NULL`).join(" AND ")}`
    : "";

  // Returns a CTE-based SELECT. Caller must prepend INSERT INTO if needed.
  // MSSQL pattern: WITH ranked AS (...) INSERT INTO [t] SELECT cols FROM ranked WHERE _rn=1
  return {
    cte: `WITH ranked AS (
  SELECT ${selectCols},
         ROW_NUMBER() OVER (PARTITION BY [${dedupKey}] ORDER BY [${dedupKey}] ASC) AS _rn
  FROM [${bronzeTable}]
  ${whereClause}
)`,
    colList: colSet,
  };
}

export async function runSilverGoldPipeline(
  lakeId: string,
  companyId: string,
  runId: string,
): Promise<{ silver: { table: string; rows: number; status: string }[]; gold: { table: string; rows: number; status: string }[] }> {
  const silverResults: { table: string; rows: number; status: string }[] = [];
  const goldResults: { table: string; rows: number; status: string }[] = [];

  try {
    // Load silver rules and gold defs for this lake
    const [srRes, gdRes] = await Promise.all([
      pool.query(`SELECT * FROM data_lake_silver_rules WHERE lake_id=$1 AND status='active'`, [lakeId]),
      pool.query(`SELECT * FROM data_lake_gold_definitions WHERE lake_id=$1 AND status='active'`, [lakeId]),
    ]);

    const silverRules = srRes.rows;
    const goldDefs = gdRes.rows;

    if (silverRules.length === 0 && goldDefs.length === 0) {
      console.log(`[silver-gold] Lake ${lakeId} — no silver/gold config yet, skipping`);
      return { silver: [], gold: [] };
    }

    const destPool = await getMssqlDestPool(lakeId);
    if (!destPool) {
      console.warn(`[silver-gold] Could not connect to destination for lake ${lakeId}`);
      return { silver: [], gold: [] };
    }

    // Load lake table mapping to get the known column list for silver DDL
    const lakeMapRow = await pool.query(`SELECT table_mapping FROM data_lakes WHERE id=$1`, [lakeId]);
    const tableMappingArr: Array<{ destinationTable: string; columnAliases?: Record<string, string>; columns?: string[] }> =
      (lakeMapRow.rows[0]?.table_mapping as any) || [];

    // ── Silver pass ──────────────────────────────────────────────────────────
    for (const sr of silverRules) {
      const bronzeTable = sr.source_bronze_table as string;
      const silverTable = sr.destination_silver_table as string;
      const rules: SilverRule[] = (sr.rules as SilverRule[]) || [];

      // Get the full deduplicated column list for this bronze table from mapping
      const mappingsForTable = tableMappingArr.filter(m => m.destinationTable === bronzeTable);
      const allColumnsSet = new Set<string>();
      for (const m of mappingsForTable) {
        if (m.columnAliases && Object.keys(m.columnAliases).length > 0) {
          Object.values(m.columnAliases).forEach(v => allColumnsSet.add(v as string));
        } else if (m.columns) {
          m.columns.forEach(c => allColumnsSet.add(c));
        }
      }
      const allColumns = Array.from(allColumnsSet);

      try {
        const { cte, colList } = applySilverRulesSql(bronzeTable, silverTable, rules, allColumns);
        const colSql = colList.map(c => `[${c}]`).join(", ");

        // Drop and recreate silver table to match current column list (avoids schema drift)
        await destPool.request().query(`
          IF EXISTS (SELECT 1 FROM sys.tables WHERE name='${silverTable}')
            DROP TABLE [${silverTable}]
        `);
        // Create silver table by selecting top 0 from CTE (inherits transforms)
        await destPool.request().query(`${cte}\nSELECT TOP 0 ${colSql} INTO [${silverTable}] FROM ranked`);

        // MSSQL CTE + INSERT pattern: WITH ranked AS (...) INSERT INTO [t] SELECT ... FROM ranked WHERE _rn=1
        const fullSql = `${cte}\nINSERT INTO [${silverTable}] (${colSql})\nSELECT ${colSql} FROM ranked WHERE _rn = 1`;
        console.log(`[silver] Executing insert for ${silverTable}, cols=${colList.length}, rules=${rules.length}`);
        const r = await destPool.request().query(fullSql);
        const rowsAffected = r.rowsAffected?.[0] ?? 0;

        silverResults.push({ table: silverTable, rows: rowsAffected, status: "completed" });
        console.log(`[silver] ${bronzeTable} → ${silverTable}: ${rowsAffected} rows`);
      } catch (err: any) {
        console.error(`[silver] ${bronzeTable} → ${silverTable} failed:`, err?.message);
        silverResults.push({ table: silverTable, rows: 0, status: "failed" });
      }
    }

    // ── Gold pass ────────────────────────────────────────────────────────────
    for (const gd of goldDefs) {
      const goldTable = gd.gold_table as string;
      const sql = gd.transform_sql as string;
      if (!sql) continue;

      try {
        if (gd.gold_type === "view") {
          await destPool.request().query(`
            IF EXISTS (SELECT 1 FROM sys.views WHERE name='${goldTable}')
              DROP VIEW [${goldTable}];
          `);
          await destPool.request().query(`CREATE VIEW [${goldTable}] AS ${sql}`);
          goldResults.push({ table: goldTable, rows: 0, status: "completed" });
          console.log(`[gold] VIEW ${goldTable} created/refreshed`);
        } else {
          // Always DROP + recreate to avoid schema drift from previous runs
          await destPool.request().query(`
            IF EXISTS (SELECT 1 FROM sys.tables WHERE name='${goldTable}')
              DROP TABLE [${goldTable}]
          `);
          await destPool.request().query(`SELECT TOP 0 * INTO [${goldTable}] FROM (${sql}) AS _g`);
          const r = await destPool.request().query(`INSERT INTO [${goldTable}] ${sql}`);
          const rows = r.rowsAffected?.[0] ?? 0;
          goldResults.push({ table: goldTable, rows, status: "completed" });
          console.log(`[gold] TABLE ${goldTable}: ${rows} rows`);
        }

        await pool.query(
          `UPDATE data_lake_gold_definitions SET last_refreshed_at=NOW() WHERE id=$1`,
          [gd.id],
        );
      } catch (err: any) {
        console.error(`[gold] ${goldTable} failed:`, err?.message);
        goldResults.push({ table: goldTable, rows: 0, status: "failed" });
      }
    }

    await destPool.close().catch(() => {});
  } catch (err: any) {
    console.error(`[silver-gold] pipeline error for lake ${lakeId}:`, err?.message);
  }

  return { silver: silverResults, gold: goldResults };
}

// ── AI-generate Gold definitions for a lake ────────────────────────────────
export async function generateGoldDefinitions(
  lakeId: string,
  companyId: string,
  goldTypes: string[],
): Promise<void> {
  const ai = new Anthropic({
    apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
    baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
  });

  // Load silver rules + lake table mapping to get accurate column list
  const [srRes, lakeMapRow] = await Promise.all([
    pool.query(`SELECT source_bronze_table, destination_silver_table, rules FROM data_lake_silver_rules WHERE lake_id=$1`, [lakeId]),
    pool.query(`SELECT table_mapping FROM data_lakes WHERE id=$1`, [lakeId]),
  ]);

  const silverTables = srRes.rows.map(r => ({
    silver: r.destination_silver_table as string,
    rules: r.rules as SilverRule[],
  }));

  if (silverTables.length === 0) return;

  // Get authoritative column list from table mapping (not from AI-generated rules which may be empty)
  const tableMappingArr: Array<{ destinationTable: string; columnAliases?: Record<string, string>; columns?: string[] }> =
    (lakeMapRow.rows[0]?.table_mapping as any) || [];

  const silverColInfo = silverTables.map(st => {
    // Find the bronze table this silver came from
    const bronzeTable = st.silver.replace(/^silver_/, "bronze_");
    const mappings = tableMappingArr.filter(m => m.destinationTable === bronzeTable);
    const colSet = new Set<string>();
    for (const m of mappings) {
      if (m.columnAliases && Object.keys(m.columnAliases).length > 0) {
        Object.values(m.columnAliases).forEach(v => colSet.add(v as string));
      } else if (m.columns) {
        m.columns.forEach(c => colSet.add(c));
      }
    }
    // Fallback to rule columns if no mapping found
    if (colSet.size === 0) {
      st.rules.filter(r => r.column !== "*").forEach(r => colSet.add(r.column));
    }
    return `${st.silver}: [${Array.from(colSet).join(", ")}]`;
  }).join("\n");

  const goldTypesList = goldTypes.join(", ");
  const prompt = `You are a data engineering AI. Generate Gold layer SQL definitions for an HR data lake.

Silver tables available (with their exact column names):
${silverColInfo}

IMPORTANT: Use ONLY the column names listed above. Do not invent columns. There is only ONE silver table — do not reference any table not listed above.

Generate the following Gold layer outputs: ${goldTypesList}

For each output, return a JSON object with:
- "gold_table": table name prefixed with gold_ZP (e.g. gold_ZPActiveEmployees)
- "gold_type": "view" or "table"
- "description": one sentence
- "source_silver_tables": array containing only silver table names listed above
- "transform_sql": MSSQL T-SQL SELECT (no CREATE TABLE/VIEW — just the SELECT body)

Guidelines:
1. gold_ZPActiveEmployees — SELECT from the silver table WHERE COALESCE(is_resigned, 0) = 0 AND COALESCE(contract_status, 1) = 1
2. gold_ZPDimEmployee — SELECT employee identity columns (employee_id, first_name, last_name, gender, date_of_birth, nationality, marital_status, employee_code, employee_status)
3. gold_ZPDimDepartment — SELECT DISTINCT department_name, grade from the silver table WHERE department_name IS NOT NULL
4. gold_ZPDimDesignation — SELECT DISTINCT designation from the silver table WHERE designation IS NOT NULL

Do NOT join tables. Do NOT use columns that are not in the list above.
Return ONLY a JSON array, no markdown, no explanation.`;

  try {
    const msg = await ai.messages.create({
      model: "claude-opus-4-5",
      max_tokens: 3000,
      messages: [{ role: "user", content: prompt }],
    });
    const raw = (msg.content[0] as any).text?.trim() ?? "[]";
    const jsonStart = raw.indexOf("[");
    const jsonEnd = raw.lastIndexOf("]");
    const defs = JSON.parse(jsonStart >= 0 ? raw.slice(jsonStart, jsonEnd + 1) : "[]");

    for (const def of defs) {
      if (!def.gold_table || !def.transform_sql) continue;
      await pool.query(
        `INSERT INTO data_lake_gold_definitions
           (lake_id, company_id, gold_table, gold_type, description, source_silver_tables, transform_sql, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
         ON CONFLICT (lake_id, gold_table)
         DO UPDATE SET transform_sql=$7, gold_type=$4, description=$5, source_silver_tables=$6, updated_at=NOW()`,
        [
          lakeId, companyId, def.gold_table, def.gold_type || "view",
          def.description || "", JSON.stringify(def.source_silver_tables || []),
          def.transform_sql,
        ],
      );
    }
    console.log(`[generateGoldDefinitions] lake ${lakeId} — ${defs.length} gold definitions saved`);
  } catch (err: any) {
    console.error("[generateGoldDefinitions] error:", err?.message);
  }
}
