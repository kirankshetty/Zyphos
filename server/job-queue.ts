/**
 * PostgreSQL-backed asynchronous job queue.
 *
 * Why PostgreSQL instead of Redis?
 *  - Zero new infrastructure — uses the existing DB connection pool.
 *  - Jobs survive server restarts (requirement 12).
 *  - Multi-server safe — pg advisory locks prevent double-processing.
 *  - Audit trail comes for free (every job row is persistent).
 *
 * Architecture:
 *  1. Caller enqueues a job  →  INSERT into background_jobs (status=pending).
 *  2. HTTP response is sent immediately (non-blocking, requirement 3).
 *  3. A polling worker (setInterval, 5 s) claims the oldest pending job
 *     using SELECT … FOR UPDATE SKIP LOCKED (prevents multi-worker races).
 *  4. The job handler runs, then the row is updated to completed/failed.
 *  5. A GET endpoint lets callers poll for job status.
 */

import { pool } from "./db";
import { executeOrchestration } from "./orchestration-runner";
import { getBullQueue } from "./bull-worker";
import { isIdle } from "./db-idle";

// True while jobs may be waiting: at startup (jobs survive restarts), after an enqueue, and
// until a check finds the queue empty. When it is false and Zyphos is idle, the worker stops
// querying, so the database can pause (server/db-idle.ts).
let mayHaveJobs = true;

// ── Table bootstrap ────────────────────────────────────────────────────────────

export async function initJobQueue(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS background_jobs (
      id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      type        TEXT NOT NULL,
      payload     JSONB NOT NULL DEFAULT '{}',
      status      TEXT NOT NULL DEFAULT 'pending',
      result      JSONB,
      error       TEXT,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at  TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      triggered_by TEXT
    )
  `);

  // Indexes for job queue worker polling and status queries
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_background_jobs_status_created
      ON background_jobs (status, created_at)
      WHERE status = 'pending'
  `);

  // ── Critical application indexes ──────────────────────────────────────────
  // These dramatically speed up the most-queried DB operations.
  const indexes: string[] = [
    `CREATE INDEX IF NOT EXISTS idx_employees_company_id ON employees (company_id)`,
    `CREATE INDEX IF NOT EXISTS idx_employees_status ON employees (status) WHERE status = 'active'`,
    `CREATE INDEX IF NOT EXISTS idx_attendance_employee_date ON attendance (employee_id, date DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_leave_requests_employee ON leave_requests (employee_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_payroll_records_employee ON payroll_records (employee_id, pay_period)`,
    `CREATE INDEX IF NOT EXISTS idx_payroll_records_company ON payroll_records (company_id, pay_period)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_execution_logs_workflow ON ai_execution_logs (workflow_id, started_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_execution_logs_company ON ai_execution_logs (company_id, started_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_ai_execution_logs_status ON ai_execution_logs (status, started_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, is_read, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_account_transactions_company ON account_transactions (company_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_pay_transactions_employee ON pay_transactions (employee_id, pay_period_start DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_pay_items_transaction ON pay_items (pay_transaction_id)`,
    `CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles (user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_user_roles_company_id ON user_roles (company_id)`,
    `CREATE INDEX IF NOT EXISTS idx_helpdesk_tickets_company ON helpdesk_tickets (company_id, status, created_at DESC)`,
  ];

  for (const sql of indexes) {
    try { await pool.query(sql); } catch (_) { /* ignore if column doesn't exist yet */ }
  }

  console.log("[job-queue] Table and indexes ready");
}

// ── Enqueue ────────────────────────────────────────────────────────────────────

export interface JobRecord {
  id: string;
  type: string;
  payload: Record<string, any>;
  status: "pending" | "running" | "completed" | "failed";
  result?: any;
  error?: string;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  triggeredBy?: string;
}

export async function enqueueJob(
  type: string,
  payload: Record<string, any>,
  triggeredBy = "system"
): Promise<string> {
  // When Redis is available, route through BullMQ for push-based processing
  const bullQueue = getBullQueue();
  if (bullQueue) {
    const job = await bullQueue.add(type, { type, ...payload, triggeredBy });
    return `bull:${job.id}`;
  }
  // PG polling fallback
  mayHaveJobs = true;
  const { rows } = await pool.query(
    `INSERT INTO background_jobs (type, payload, triggered_by) VALUES ($1, $2, $3) RETURNING id`,
    [type, JSON.stringify(payload), triggeredBy]
  );
  return rows[0].id as string;
}

export async function getJob(jobId: string): Promise<JobRecord | null> {
  const { rows } = await pool.query(
    `SELECT id, type, payload, status, result, error,
            created_at AS "createdAt", started_at AS "startedAt",
            completed_at AS "completedAt", triggered_by AS "triggeredBy"
     FROM background_jobs WHERE id = $1`,
    [jobId]
  );
  return rows[0] ?? null;
}

// ── Worker ─────────────────────────────────────────────────────────────────────

const MAX_CONCURRENT = 3;
let activeJobs = 0;

async function processNextJob(): Promise<void> {
  if (activeJobs >= MAX_CONCURRENT) return;

  // Fast-path check — avoids acquiring a client when there's nothing to do.
  // pool.query() auto-acquires and releases a connection for this single query.
  const { rows: peek } = await pool.query(
    `SELECT 1 FROM background_jobs WHERE status = 'pending' LIMIT 1`
  );
  if (peek.length === 0) {
    if (activeJobs === 0) mayHaveJobs = false;
    return;
  }

  // Claim the job inside a transaction using FOR UPDATE SKIP LOCKED so
  // multiple server instances never pick the same job (req 1, 15).
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(`
      SELECT id, type, payload, triggered_by AS "triggeredBy"
      FROM background_jobs
      WHERE status = 'pending'
      ORDER BY created_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `);
    if (rows.length === 0) { await client.query("ROLLBACK"); client.release(); return; }

    const job = rows[0];
    await client.query(
      `UPDATE background_jobs SET status = 'running', started_at = NOW() WHERE id = $1`,
      [job.id]
    );
    await client.query("COMMIT");
    client.release();

    activeJobs++;
    runJob(job).finally(() => { activeJobs--; });
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) {}
    try { client.release(); } catch (_) {}
  }
}

async function runJob(job: { id: string; type: string; payload: any; triggeredBy: string }): Promise<void> {
  try {
    let result: any;

    if (job.type === "orchestration") {
      const { workflowId, triggeredBy } = job.payload;
      result = await executeOrchestration(workflowId, triggeredBy || job.triggeredBy);
    } else {
      throw new Error(`Unknown job type: ${job.type}`);
    }

    await pool.query(
      `UPDATE background_jobs SET status = 'completed', result = $1, completed_at = NOW() WHERE id = $2`,
      [JSON.stringify(result), job.id]
    );
  } catch (err: any) {
    await pool.query(
      `UPDATE background_jobs SET status = 'failed', error = $1, completed_at = NOW() WHERE id = $2`,
      [err.message, job.id]
    );
  }
}

// ── Start worker ───────────────────────────────────────────────────────────────

export function startJobWorker(): void {
  // When Redis is available, BullMQ handles processing — skip PG polling
  if (getBullQueue()) {
    console.log("[job-queue] Redis detected — PG polling worker skipped (BullMQ active)");
    return;
  }
  // Wrap each tick in .catch() so a DB timeout or network blip never
  // produces an unhandled promise rejection that crashes Node.js (req 2).
  const interval = setInterval(() => {
    if (!mayHaveJobs && activeJobs === 0 && isIdle()) return;
    processNextJob().catch((err: any) => {
      console.error("[job-queue] Worker tick error (non-fatal):", err.message);
    });
  }, 5_000);
  interval.unref(); // don't keep process alive for worker alone
  console.log("[job-queue] Worker started — polling every 5 s while in use or while jobs wait");
}

// ── Concurrency guard ─────────────────────────────────────────────────────────

export async function hasRunningOrchestration(triggeredBy: string): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM background_jobs
     WHERE type = 'orchestration' AND status IN ('pending','running')
       AND triggered_by = $1
     LIMIT 1`,
    [triggeredBy]
  );
  return rows.length > 0;
}
