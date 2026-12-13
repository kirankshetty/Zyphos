import { storage } from "./storage";
import OpenAI from "openai";
import { db } from "./db";
import { sql } from "drizzle-orm";
import { executeOrchestration } from "./orchestration-runner";
import { runDataLakeSync } from "./routes";
import { runSelfHealingChecks } from "./self-healing";
import { isIdle, lastActivityAt } from "./db-idle";

// While Zyphos is idle these schedulers work from memory and query the database only when
// something is due, so it can pause (server/db-idle.ts). In use, they read fresh settings.
let payrollAgentCache: { isActive: boolean; systemPrompt: string | null } | null = null;
let lakeSchedulesCache: any[] | null = null;

const DAILY_PAYROLL_AGENT_ID = "0ecdd7ac-505f-48d0-9a53-9a217c00e1a2";
const DEFAULT_HOUR_IST = 22;
const DEFAULT_MINUTE_IST = 5;

function log(message: string, source = "scheduler") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  console.log(`${formattedTime} [${source}] ${message}`);
}

function getOpenAIClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY || process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const baseURL = process.env.OPENAI_API_KEY
    ? undefined
    : process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  if (!apiKey) throw new Error("OpenAI API key not configured");
  return new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
}

function parseTriggerTimeIST(systemPrompt?: string | null): { hour: number; minute: number } {
  if (!systemPrompt) return { hour: DEFAULT_HOUR_IST, minute: DEFAULT_MINUTE_IST };
  const match = systemPrompt.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return { hour: DEFAULT_HOUR_IST, minute: DEFAULT_MINUTE_IST };
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const meridiem = match[3].toUpperCase();
  if (meridiem === "AM") {
    if (hour === 12) hour = 0;
  } else {
    if (hour !== 12) hour += 12;
  }
  return { hour, minute };
}

function getCurrentIST(): { hour: number; minute: number; dateStr: string } {
  const now = new Date();
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const nowIST = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    hour: nowIST.getUTCHours(),
    minute: nowIST.getUTCMinutes(),
    dateStr: nowIST.toISOString().split("T")[0],
  };
}

async function hasAlreadyRunToday(dateStr: string): Promise<boolean> {
  const rows = await db.execute(sql`
    SELECT id FROM ai_execution_logs
    WHERE agent_id = ${DAILY_PAYROLL_AGENT_ID}
      AND triggered_by = 'scheduler'
      AND DATE(started_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata') = ${dateStr}::date
    LIMIT 1
  `);
  return (rows as any[]).length > 0;
}

async function runDailyPayrollScheduler(dateStr: string) {
  log(`Triggering DailyPayrollScheduler_Agent for ${dateStr}`);
  let execLog: any = null;
  try {
    const agent = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID);
    if (!agent || !agent.isActive) {
      log(`Agent not found or inactive — skipping`);
      return;
    }

    const prompt = `Run the daily payroll scheduling task for ${dateStr}. Collate attendance for all employees for the day and trigger the IndiaPayrollCalculator_Orchestration to calculate net pay. Report a structured summary including: total employees processed, any attendance gaps, payroll run status, and any errors encountered.`;

    execLog = await storage.createAiExecutionLog({
      agentId: agent.id,
      agentName: agent.name,
      module: agent.module,
      action: "daily-schedule",
      status: "running",
      input: { prompt, date: dateStr, triggeredFrom: "System Scheduler" },
      triggeredBy: "scheduler",
    });

    const openai = getOpenAIClient();
    const startTime = Date.now();
    const response = await openai.chat.completions.create({
      model: agent.model,
      messages: [
        ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
        { role: "user", content: prompt },
      ],
      max_tokens: agent.maxTokens,
    });
    const durationMs = Date.now() - startTime;
    const content = response.choices[0]?.message?.content || "";

    let output: any;
    try {
      output = JSON.parse(content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, ""));
    } catch {
      output = { response: content };
    }

    await storage.updateAiExecutionLog(execLog.id, {
      status: "completed",
      output,
      durationMs,
      completedAt: new Date(),
    });

    log(`DailyPayrollScheduler_Agent completed in ${durationMs}ms`);

    log(`Triggering IndiaPayrollCalculator_Orchestration...`);
    try {
      const orchResult = await executeOrchestration(
        "1e457df5-9dcb-4914-98e5-b482a677c6cf",
        "scheduler"
      );
      log(`IndiaPayrollCalculator_Orchestration finished — status: ${orchResult.overallStatus}`);
    } catch (orchErr: any) {
      log(`IndiaPayrollCalculator_Orchestration failed to start: ${orchErr.message}`);
    }
  } catch (err: any) {
    log(`DailyPayrollScheduler_Agent failed — ${err.message}`);
    if (execLog) {
      await storage.updateAiExecutionLog(execLog.id, {
        status: "failed",
        errorMessage: err.message,
        durationMs: 0,
        completedAt: new Date(),
      }).catch(() => {});
    }
  }
}

async function tick() {
  try {
    if (!isIdle() || !payrollAgentCache) {
      const fresh = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID);
      payrollAgentCache = fresh ? { isActive: !!fresh.isActive, systemPrompt: fresh.systemPrompt ?? null } : { isActive: false, systemPrompt: null };
    }
    const agent = payrollAgentCache;
    if (!agent.isActive) return;

    const { hour: triggerHour, minute: triggerMinute } = parseTriggerTimeIST(agent.systemPrompt);
    const { hour, minute, dateStr } = getCurrentIST();

    if (hour === triggerHour && minute === triggerMinute) {
      const alreadyRan = await hasAlreadyRunToday(dateStr);
      if (!alreadyRan) {
        await runDailyPayrollScheduler(dateStr);
      }
    }
  } catch (err: any) {
    log(`Watchdog tick error — ${err.message}`);
  }
}

// ── Data Lake Sync Scheduler ──────────────────────────────────────────────

function isDue(schedule: { frequency: string; lastRunAt: Date | null; startTime?: string | null; startDate?: string | null }): boolean {
  const now = new Date();

  // If there's a specific start time, check if we're within the correct minute.
  // startTime is treated as IST — consistent with the rest of the scheduler (payroll uses IST).
  if (schedule.startTime) {
    const [hStr, mStr] = schedule.startTime.split(":");
    const targetHour = parseInt(hStr, 10);
    const targetMin = parseInt(mStr, 10);
    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const nowIST = new Date(now.getTime() + IST_OFFSET_MS);
    const nowHour = nowIST.getUTCHours();
    const nowMin = nowIST.getUTCMinutes();
    // Only fire if we're in the right minute window
    if (nowHour !== targetHour || nowMin !== targetMin) return false;
  }

  if (!schedule.lastRunAt) return true; // Never ran — fire now

  const msAgo = now.getTime() - new Date(schedule.lastRunAt).getTime();
  const hrsAgo = msAgo / 3_600_000;

  switch ((schedule.frequency || "daily").toLowerCase()) {
    case "hourly":   return hrsAgo >= 0.9;
    case "daily":    return hrsAgo >= 23;
    case "weekly":   return hrsAgo >= 167;
    case "monthly":  return hrsAgo >= 719;
    default:         return hrsAgo >= 23;
  }
}

function computeNextRunAt(frequency: string, startTime?: string | null): Date {
  const now = new Date();
  const next = new Date(now);
  switch ((frequency || "daily").toLowerCase()) {
    case "hourly":  next.setUTCHours(now.getUTCHours() + 1, 0, 0, 0); break;
    case "weekly":  next.setUTCDate(now.getUTCDate() + 7); break;
    case "monthly": next.setUTCMonth(now.getUTCMonth() + 1); break;
    default: { // daily
      next.setUTCDate(now.getUTCDate() + 1);
      if (startTime) {
        const [h, m] = startTime.split(":").map(Number);
        next.setUTCHours(isNaN(h) ? 0 : h, isNaN(m) ? 0 : m, 0, 0);
      }
    }
  }
  return next;
}

// Track which schedules are already syncing to avoid overlap
const runningSyncs = new Set<string>();

async function tickDataLakeSyncs() {
  try {
    if (!isIdle() || !lakeSchedulesCache) {
      lakeSchedulesCache = await storage.getAllActiveDataLakeSyncSchedules().catch(() => lakeSchedulesCache ?? []);
    }
    const schedules = lakeSchedulesCache ?? [];
    for (const sch of schedules) {
      if (runningSyncs.has(sch.id)) continue;
      if (!isDue(sch as any)) continue;

      runningSyncs.add(sch.id);
      // The cached copy must not look due again while idle (the database row is updated below).
      (sch as any).lastRunAt = new Date();
      log(`[lake-scheduler] Firing sync for lake ${sch.lakeId} (schedule ${sch.id}, freq=${sch.frequency})`, "lake-scheduler");

      runDataLakeSync(sch.lakeId)
        .then(async (result) => {
          log(`[lake-scheduler] Lake ${sch.lakeId} sync done — ${result.message}`, "lake-scheduler");
          await storage.updateDataLakeSyncSchedule(sch.id, {
            lastRunAt: new Date() as any,
            lastRunStatus: result.success ? "success" : "error",
            lastRunLog: result.message,
            nextRunAt: computeNextRunAt((sch as any).frequency, (sch as any).startTime) as any,
          } as any).catch(() => {});
        })
        .catch(async (err: any) => {
          log(`[lake-scheduler] Lake ${sch.lakeId} sync error — ${err?.message}`, "lake-scheduler");
          await storage.updateDataLakeSyncSchedule(sch.id, {
            lastRunAt: new Date() as any,
            lastRunStatus: "error",
            lastRunLog: err?.message || String(err),
            nextRunAt: computeNextRunAt((sch as any).frequency, (sch as any).startTime) as any,
          } as any).catch(() => {});
        })
        .finally(() => { runningSyncs.delete(sch.id); });
    }
  } catch (err: any) {
    log(`[lake-scheduler] tick error — ${err?.message}`, "lake-scheduler");
  }
}

export async function startScheduler() {
  const agent = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID).catch(() => null);
  const { hour, minute } = parseTriggerTimeIST(agent?.systemPrompt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const ampm = hour >= 12 ? "PM" : "AM";
  const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  log(`Watchdog started — DailyPayrollScheduler_Agent will fire at ${displayHour}:${pad(minute)} ${ampm} IST (checking every minute)`);

  setInterval(() => { tick().catch(() => {}); }, 60_000);
  setInterval(() => { tickDataLakeSyncs().catch(() => {}); }, 60_000);
  // Run lake sync check immediately on startup too
  tickDataLakeSyncs().catch(() => {});

  // ── Self-healing tick every 15 minutes ──
  const SELF_HEALING_INTERVAL_MS = 15 * 60_000;
  let healingRunning = false;
  let lastHealingAt = 0;
  async function tickSelfHealing() {
    if (healingRunning) return;
    // Nothing changes while nobody uses Zyphos: scan only after activity since the last scan.
    if (lastHealingAt && lastActivityAt() < lastHealingAt) return;
    lastHealingAt = Date.now();
    healingRunning = true;
    try {
      log("[self-healing] Starting scheduled scan...", "self-healing");
      const companies = await storage.getCompanies();
      for (const company of companies) {
        const run = await storage.createSelfHealingRun({ companyId: company.id, status: "running" });
        try {
          const issues = await runSelfHealingChecks(company.id);
          await storage.updateSelfHealingRun(run.id, { issueCount: issues.length, status: "completed", completedAt: new Date() });
          for (const issue of issues) {
            await storage.createSelfHealingIssue({ ...issue, runId: run.id, companyId: company.id });
          }
          log(`[self-healing] Company ${company.id} scan done — ${issues.length} issue(s) found`, "self-healing");
        } catch (err: any) {
          await storage.updateSelfHealingRun(run.id, { status: "failed", errorMessage: err.message });
          log(`[self-healing] Company ${company.id} scan error — ${err.message}`, "self-healing");
        }
      }
    } catch (err: any) {
      log(`[self-healing] tick error — ${err.message}`, "self-healing");
    } finally {
      healingRunning = false;
    }
  }
  setInterval(() => { tickSelfHealing().catch(() => {}); }, SELF_HEALING_INTERVAL_MS);
  // Run self-healing check immediately on startup too
  tickSelfHealing().catch(() => {});
}
