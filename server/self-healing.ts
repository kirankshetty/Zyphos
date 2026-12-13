import { db } from "./db";
import { sql } from "drizzle-orm";
import { pool } from "./db";

export type HealingSeverity = "critical" | "high" | "medium" | "low";
export type HealingCategory = "data_quality" | "performance" | "availability" | "configuration" | "security" | "ai_model";
export type HealingRiskLevel = "safe" | "moderate" | "destructive";

export interface HealingIssue {
  checkId: string;
  title: string;
  description: string;
  severity: HealingSeverity;
  category: HealingCategory;
  riskLevel: HealingRiskLevel;
  affectedTarget: string;
  diagnosis: string;
  proposedFix: string;
  fixSql?: string;
  fixPayload?: Record<string, any>;
  estimatedImpact: string;
  requiresConfirmation: boolean;
}

function log(msg: string) {
  const t = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
  console.log(`${t} [self-healing] ${msg}`);
}

async function checkOrphanedRecords(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT COUNT(*) as cnt FROM employees e
      LEFT JOIN companies c ON c.id = e.company_id
      WHERE c.id IS NULL
    `);
    const cnt = parseInt((rows as any[])[0]?.cnt ?? "0");
    if (cnt > 0) {
      issues.push({
        checkId: "orphaned_employees",
        title: "Orphaned Employee Records",
        description: `${cnt} employee record(s) reference a company_id that no longer exists.`,
        severity: "high",
        category: "data_quality",
        riskLevel: "moderate",
        affectedTarget: "employees table",
        diagnosis: `Found ${cnt} employees whose company_id does not match any entry in the companies table. Causes FK integrity failures and hidden data in reports.`,
        proposedFix: "Soft-delete orphaned records by setting status='inactive'.",
        fixSql: `UPDATE employees SET status = 'inactive' WHERE company_id NOT IN (SELECT id FROM companies);`,
        estimatedImpact: `Affects ${cnt} employee rows. Data preserved but hidden from active queries.`,
        requiresConfirmation: true,
      });
    }
  } catch {}
  return issues;
}

async function checkNullRequiredFields(companyId?: string): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  const checks = [
    { table: "employees", col: "first_name", label: "Employee first_name" },
    { table: "employees", col: "last_name", label: "Employee last_name" },
    { table: "employees", col: "email", label: "Employee email" },
  ];
  for (const c of checks) {
    try {
      const cf = companyId ? ` AND company_id = '${companyId.replace(/'/g, "''")}'` : "";
      const rows = await db.execute(sql.raw(`SELECT COUNT(*) as cnt FROM ${c.table} WHERE ${c.col} IS NULL${cf}`));
      const cnt = parseInt((rows as any[])[0]?.cnt ?? "0");
      if (cnt > 0) {
        issues.push({
          checkId: `null_field_${c.table}_${c.col}`,
          title: `Null Required Field: ${c.label}`,
          description: `${cnt} record(s) in ${c.table} have a NULL value for required column "${c.col}".`,
          severity: "medium",
          category: "data_quality",
          riskLevel: "safe",
          affectedTarget: c.table,
          diagnosis: `${cnt} rows with NULL ${c.col}. Can break UI rendering, reports, and AI insights.`,
          proposedFix: "Flag rows with a placeholder value for manual correction.",
          fixSql: `UPDATE ${c.table} SET ${c.col} = '[MISSING - Review Required]' WHERE ${c.col} IS NULL${cf};`,
          estimatedImpact: `Affects ${cnt} rows in ${c.table}. Prevents UI breakage and silent data gaps.`,
          requiresConfirmation: false,
        });
      }
    } catch {}
  }
  return issues;
}

async function checkDataInconsistencies(companyId?: string): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const cf = companyId ? ` AND company_id = '${companyId.replace(/'/g, "''")}'` : "";
    const r = await db.execute(sql.raw(`SELECT COUNT(*) as cnt FROM payroll_records WHERE gross_salary < 0${cf}`));
    const cnt = parseInt((r as any[])[0]?.cnt ?? "0");
    if (cnt > 0) {
      issues.push({
        checkId: "negative_salary",
        title: "Negative Salary Values Detected",
        description: `${cnt} payroll record(s) have impossible negative gross_salary values.`,
        severity: "critical",
        category: "data_quality",
        riskLevel: "moderate",
        affectedTarget: "payroll_records",
        diagnosis: `${cnt} payroll_records have gross_salary < 0. Mathematically impossible — likely a payroll engine bug or data entry error.`,
        proposedFix: "Set negative values to 0 and flag for manual review.",
        fixSql: `UPDATE payroll_records SET gross_salary = 0, net_salary = 0 WHERE gross_salary < 0${cf};`,
        estimatedImpact: `Corrects ${cnt} impossible payroll records. Manual root-cause review recommended.`,
        requiresConfirmation: true,
      });
    }
  } catch {}
  try {
    const cf = companyId ? ` AND company_id = '${companyId.replace(/'/g, "''")}'` : "";
    const r = await db.execute(sql.raw(`SELECT COUNT(*) as cnt FROM employees WHERE date_of_joining > NOW() + INTERVAL '1 year'${cf}`));
    const cnt = parseInt((r as any[])[0]?.cnt ?? "0");
    if (cnt > 0) {
      issues.push({
        checkId: "future_join_date",
        title: "Implausible Future Join Dates",
        description: `${cnt} employee(s) have a date_of_joining more than 1 year in the future.`,
        severity: "medium",
        category: "data_quality",
        riskLevel: "safe",
        affectedTarget: "employees",
        diagnosis: `${cnt} employees have join dates > 1 year ahead — almost certainly a data entry error (year typo).`,
        proposedFix: "Flag records for manual review. No automatic date change applied.",
        estimatedImpact: `Surfaces ${cnt} misconfigured employee records for HR review.`,
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkSlowQueries(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT query, mean_exec_time, calls, total_exec_time
      FROM pg_stat_statements
      WHERE mean_exec_time > 500 AND calls > 10 AND query NOT LIKE '%pg_stat%'
      ORDER BY mean_exec_time DESC LIMIT 5
    `);
    const slow = rows as any[];
    if (slow.length > 0) {
      const w = slow[0];
      const shortQ = (w.query as string).slice(0, 200).replace(/\s+/g, " ");
      issues.push({
        checkId: "slow_query_detected",
        title: `Slow Query Detected (avg ${Math.round(w.mean_exec_time)}ms)`,
        description: `${slow.length} query(ies) averaging >500ms. Worst: ${Math.round(w.mean_exec_time)}ms over ${w.calls} calls.`,
        severity: w.mean_exec_time > 2000 ? "high" : "medium",
        category: "performance",
        riskLevel: "safe",
        affectedTarget: "PostgreSQL query execution",
        diagnosis: `Worst query: "${shortQ}..."\nMean: ${Math.round(w.mean_exec_time)}ms | Calls: ${w.calls} | Total: ${Math.round(w.total_exec_time / 1000)}s`,
        proposedFix: "Run EXPLAIN ANALYZE on the slow query and add targeted indexes or rewrite as JOIN.",
        fixSql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${shortQ};`,
        estimatedImpact: `Reducing avg time 50% saves ~${Math.round(w.total_exec_time / 2000)}s cumulative execution time.`,
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkMissingIndexes(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT tablename, seq_scan, seq_tup_read, COALESCE(idx_scan, 0) as idx_scan
      FROM pg_stat_user_tables
      WHERE seq_scan > 500
        AND (idx_scan IS NULL OR idx_scan < seq_scan * 0.1)
        AND tablename IN ('employees','payroll_records','leave_requests','attendance_records','ai_execution_logs','background_jobs')
      ORDER BY seq_scan DESC LIMIT 5
    `);
    for (const t of rows as any[]) {
      issues.push({
        checkId: `missing_index_${t.tablename}`,
        title: `High Sequential Scan: "${t.tablename}"`,
        description: `"${t.tablename}" has ${t.seq_scan} sequential scans vs ${t.idx_scan} index scans — full table reads occurring.`,
        severity: parseInt(t.seq_scan) > 5000 ? "high" : "medium",
        category: "performance",
        riskLevel: "safe",
        affectedTarget: t.tablename,
        diagnosis: `seq_scan=${t.seq_scan}, idx_scan=${t.idx_scan}, seq_tup_read=${t.seq_tup_read}. Missing indexes on common filter columns (company_id, status).`,
        proposedFix: `Create a concurrent composite index on ${t.tablename}(company_id, status).`,
        fixSql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_${t.tablename}_company_status ON ${t.tablename}(company_id, status);`,
        estimatedImpact: "Converts full table scans to index lookups — 10–100× speedup on filtered queries.",
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkFailedJobs(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT COUNT(*) as cnt, job_type, MAX(error_message) as last_error
      FROM background_jobs
      WHERE status = 'failed' AND created_at > NOW() - INTERVAL '24 hours'
      GROUP BY job_type ORDER BY cnt DESC LIMIT 5
    `);
    for (const f of rows as any[]) {
      issues.push({
        checkId: `failed_jobs_${f.job_type}`,
        title: `Failed Background Jobs: ${f.job_type}`,
        description: `${f.cnt} "${f.job_type}" job(s) failed in the last 24 hours.`,
        severity: parseInt(f.cnt) > 5 ? "high" : "medium",
        category: "availability",
        riskLevel: "safe",
        affectedTarget: `background_jobs (${f.job_type})`,
        diagnosis: `Last error: ${(f.last_error || "unknown").slice(0, 300)}`,
        proposedFix: "Reset failed jobs to 'pending' so the queue worker can retry them.",
        fixSql: `UPDATE background_jobs SET status = 'pending', started_at = NULL, error_message = NULL WHERE status = 'failed' AND job_type = '${String(f.job_type).replace(/'/g, "''")}' AND created_at > NOW() - INTERVAL '24 hours';`,
        estimatedImpact: `Retries ${f.cnt} failed ${f.job_type} job(s). Workers pick up within 5s poll cycle.`,
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkAiAgentErrorRate(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT agent_id, agent_name,
        COUNT(*) as total,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failures,
        ROUND(100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*), 1) as error_rate
      FROM ai_execution_logs
      WHERE started_at > NOW() - INTERVAL '7 days'
      GROUP BY agent_id, agent_name
      HAVING COUNT(*) >= 5 AND 100.0 * SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) / COUNT(*) > 30
      ORDER BY error_rate DESC LIMIT 5
    `);
    for (const a of rows as any[]) {
      issues.push({
        checkId: `agent_error_rate_${a.agent_id}`,
        title: `High Error Rate: AI Agent "${a.agent_name}"`,
        description: `Agent "${a.agent_name}" has ${a.error_rate}% error rate over 7 days (${a.failures}/${a.total} runs failed).`,
        severity: parseFloat(a.error_rate) > 60 ? "critical" : "high",
        category: "ai_model",
        riskLevel: "safe",
        affectedTarget: `AI Agent: ${a.agent_name}`,
        diagnosis: `${a.failures}/${a.total} executions failed (${a.error_rate}%). Possible: model overload, bad system prompt, token limit, or API rate limiting.`,
        proposedFix: "Deactivate agent temporarily to prevent cascading failures. Re-enable after config review.",
        fixSql: `UPDATE ai_agents SET is_active = false WHERE id = '${a.agent_id}';`,
        fixPayload: { agentId: a.agent_id, agentName: a.agent_name, errorRate: a.error_rate },
        estimatedImpact: "Prevents further failed executions. Agent must be manually re-enabled after root cause review.",
        requiresConfirmation: true,
      });
    }
  } catch {}
  return issues;
}

async function checkDataLakeSyncHealth(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT s.id, s.lake_id, s.frequency, s.last_run_status, s.last_run_log, s.last_run_at, l.name as lake_name
      FROM data_lake_sync_schedules s
      LEFT JOIN data_lakes l ON l.id = s.lake_id
      WHERE s.is_active = true AND (
        s.last_run_status = 'error'
        OR (s.last_run_at < NOW() - INTERVAL '48 hours' AND s.frequency = 'daily')
        OR (s.last_run_at < NOW() - INTERVAL '4 hours' AND s.frequency = 'hourly')
      )
    `);
    for (const r of rows as any[]) {
      const isError = r.last_run_status === "error";
      issues.push({
        checkId: `data_lake_sync_${r.id}`,
        title: isError ? `Data Lake Sync Failed: "${r.lake_name}"` : `Stale Data Lake: "${r.lake_name}"`,
        description: isError
          ? `Sync for lake "${r.lake_name}" last run ended with an error.`
          : `Lake "${r.lake_name}" (${r.frequency}) hasn't synced within its scheduled period.`,
        severity: isError ? "high" : "medium",
        category: "availability",
        riskLevel: "safe",
        affectedTarget: `Data Lake: ${r.lake_name}`,
        diagnosis: isError
          ? `Last sync error: ${(r.last_run_log || "unknown").slice(0, 300)}`
          : `Last sync: ${r.last_run_at ? new Date(r.last_run_at).toLocaleString() : "never"}. Frequency: ${r.frequency}.`,
        proposedFix: "Reset sync schedule's last_run_at to force immediate re-sync on next scheduler tick (within 60s).",
        fixSql: `UPDATE data_lake_sync_schedules SET last_run_at = NULL, last_run_status = NULL, last_run_log = NULL WHERE id = '${r.id}';`,
        fixPayload: { scheduleId: r.id, lakeId: r.lake_id },
        estimatedImpact: "Forces this Data Lake sync to run within 60 seconds via the scheduler watchdog.",
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkFailedOrchestrations(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT workflow_id, workflow_name,
        COUNT(*) as total_runs,
        SUM(CASE WHEN overall_status = 'failed' THEN 1 ELSE 0 END) as failures
      FROM orchestration_runs
      WHERE started_at > NOW() - INTERVAL '7 days'
      GROUP BY workflow_id, workflow_name
      HAVING SUM(CASE WHEN overall_status = 'failed' THEN 1 ELSE 0 END) >= 3
      ORDER BY failures DESC LIMIT 5
    `);
    for (const w of rows as any[]) {
      issues.push({
        checkId: `orch_failures_${w.workflow_id}`,
        title: `Repeated Orchestration Failures: "${w.workflow_name}"`,
        description: `Workflow "${w.workflow_name}" failed ${w.failures} of ${w.total_runs} runs in the last 7 days.`,
        severity: parseInt(w.failures) >= 5 ? "high" : "medium",
        category: "availability",
        riskLevel: "safe",
        affectedTarget: `Orchestration: ${w.workflow_name}`,
        diagnosis: `${w.failures}/${w.total_runs} runs failed. Review step-level errors in Execution Logs.`,
        proposedFix: "Review workflow steps in Orchestrator and fix the failing step. No automatic change applied.",
        fixPayload: { workflowId: w.workflow_id, workflowName: w.workflow_name },
        estimatedImpact: "Surfaces repeated failures for targeted review. No data deleted.",
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkConfigurationErrors(companyId?: string): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const cf = companyId ? ` AND company_id = '${companyId.replace(/'/g, "''")}'` : "";
    const emailRows = await db.execute(sql.raw(`SELECT id FROM email_service_configs WHERE is_active = true${cf} LIMIT 1`));
    if ((emailRows as any[]).length === 0) {
      issues.push({
        checkId: "missing_email_config",
        title: "No Active Email Configuration",
        description: "No active email service configuration. Notification emails cannot be sent.",
        severity: "high",
        category: "configuration",
        riskLevel: "safe",
        affectedTarget: "email_service_configs",
        diagnosis: "email_service_configs has no active record. Password resets, payroll notifications, and alerts will fail silently.",
        proposedFix: "Navigate to Configuration → Email Service to configure an email provider.",
        estimatedImpact: "Email notifications disabled until configured.",
        requiresConfirmation: false,
      });
    }
  } catch {}
  try {
    const noCode = await db.execute(sql`SELECT COUNT(*) as cnt FROM companies WHERE short_code IS NULL OR short_code = ''`);
    const cnt = parseInt((noCode as any[])[0]?.cnt ?? "0");
    if (cnt > 0) {
      issues.push({
        checkId: "missing_short_code",
        title: `${cnt} Company(ies) Missing Short Code`,
        description: `${cnt} company record(s) have no short_code. Users cannot log in via the /[shortcode] URL.`,
        severity: "high",
        category: "configuration",
        riskLevel: "safe",
        affectedTarget: "companies",
        diagnosis: "Companies without a short_code cannot be reached via the company login URL.",
        proposedFix: "Assign short codes to all companies via Companies → Edit.",
        estimatedImpact: `Affects ${cnt} company login URL(s). Manual correction required.`,
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkModelDrift(): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const rows = await db.execute(sql`
      SELECT agent_id, agent_name,
        ROUND(AVG(duration_ms)) as avg_duration,
        COUNT(*) as runs,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as successes
      FROM ai_execution_logs
      WHERE started_at > NOW() - INTERVAL '30 days' AND duration_ms IS NOT NULL
      GROUP BY agent_id, agent_name
      HAVING COUNT(*) >= 10 AND AVG(duration_ms) > 30000
      ORDER BY avg_duration DESC LIMIT 3
    `);
    for (const d of rows as any[]) {
      const avgSec = Math.round(parseFloat(d.avg_duration) / 1000);
      issues.push({
        checkId: `model_drift_${d.agent_id}`,
        title: `Model Drift: "${d.agent_name}" (avg ${avgSec}s/run)`,
        description: `Agent "${d.agent_name}" averages ${avgSec}s per run over ${d.runs} executions — above the 30s performance threshold.`,
        severity: "medium",
        category: "ai_model",
        riskLevel: "safe",
        affectedTarget: `AI Agent: ${d.agent_name}`,
        diagnosis: `Avg: ${avgSec}s over ${d.runs} runs. Success rate: ${Math.round((parseInt(d.successes) / parseInt(d.runs)) * 100)}%. Suggests prompt bloat, token pressure, or API degradation.`,
        proposedFix: "Trim agent system prompt. Consider a faster model (for example the platform standard model in AI Models).",
        fixPayload: { agentId: d.agent_id, agentName: d.agent_name, avgDurationMs: d.avg_duration },
        estimatedImpact: "Trimming system prompt 30% typically cuts execution time proportionally and reduces API costs.",
        requiresConfirmation: false,
      });
    }
  } catch {}
  return issues;
}

async function checkCorruptedRecords(companyId?: string): Promise<HealingIssue[]> {
  const issues: HealingIssue[] = [];
  try {
    const cf = companyId ? ` AND company_id = '${companyId.replace(/'/g, "''")}'` : "";
    const dupes = await db.execute(sql.raw(`
      SELECT email, COUNT(*) as cnt FROM employees
      WHERE email IS NOT NULL${cf}
      GROUP BY email HAVING COUNT(*) > 1 LIMIT 10
    `));
    const dupCount = (dupes as any[]).length;
    if (dupCount > 0) {
      const examples = (dupes as any[]).slice(0, 3).map((d: any) => `${d.email} (${d.cnt}×)`).join(", ");
      issues.push({
        checkId: "duplicate_employee_emails",
        title: `Duplicate Employee Emails (${dupCount} conflict${dupCount > 1 ? "s" : ""})`,
        description: `${dupCount} email address(es) shared by multiple employee records — breaks authentication and notifications.`,
        severity: "high",
        category: "data_quality",
        riskLevel: "moderate",
        affectedTarget: "employees table",
        diagnosis: `Duplicate emails: ${examples}. Likely from re-importing employee CSV without unique constraints.`,
        proposedFix: "Keep most recently created record per email; soft-delete older duplicates.",
        fixSql: companyId
          ? `UPDATE employees SET status = 'inactive' WHERE id IN (SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY email ORDER BY created_at DESC) as rn FROM employees WHERE email IS NOT NULL AND company_id = '${companyId.replace(/'/g, "''")}') t WHERE rn > 1);`
          : `UPDATE employees SET status = 'inactive' WHERE id IN (SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY email ORDER BY created_at DESC) as rn FROM employees WHERE email IS NOT NULL) t WHERE rn > 1);`,
        estimatedImpact: `Deduplicates ${dupCount} email conflicts. Keeps newest record active.`,
        requiresConfirmation: true,
      });
    }
  } catch {}
  return issues;
}

export async function runSelfHealingChecks(companyId?: string): Promise<HealingIssue[]> {
  log(`Running ${companyId ? `company-scoped (${companyId})` : "platform-wide"} health checks...`);
  const start = Date.now();

  const results = await Promise.allSettled([
    checkOrphanedRecords(),
    checkNullRequiredFields(companyId),
    checkDataInconsistencies(companyId),
    checkSlowQueries(),
    checkMissingIndexes(),
    checkFailedJobs(),
    checkAiAgentErrorRate(),
    checkDataLakeSyncHealth(),
    checkFailedOrchestrations(),
    checkConfigurationErrors(companyId),
    checkModelDrift(),
    checkCorruptedRecords(companyId),
  ]);

  const issues: HealingIssue[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") issues.push(...r.value);
    else log(`Check failed: ${(r as any).reason?.message}`);
  }

  log(`Checks complete in ${Date.now() - start}ms — found ${issues.length} issue(s)`);
  return issues;
}

export async function executeFix(fixSql: string): Promise<{ rowsAffected: number; message: string }> {
  const client = await (pool as any).connect();
  try {
    const result = await client.query(fixSql);
    return {
      rowsAffected: result.rowCount ?? 0,
      message: `Fix executed successfully. Rows affected: ${result.rowCount ?? 0}`,
    };
  } finally {
    client.release();
  }
}
