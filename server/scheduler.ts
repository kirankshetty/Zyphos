import { storage } from "./storage";
import OpenAI from "openai";
import { db } from "./db";
import { sql } from "drizzle-orm";
import { executeOrchestration } from "./orchestration-runner";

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
    const agent = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID);
    if (!agent || !agent.isActive) return;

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

export async function startScheduler() {
  const agent = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID).catch(() => null);
  const { hour, minute } = parseTriggerTimeIST(agent?.systemPrompt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const ampm = hour >= 12 ? "PM" : "AM";
  const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  log(`Watchdog started — DailyPayrollScheduler_Agent will fire at ${displayHour}:${pad(minute)} ${ampm} IST (checking every minute)`);

  setInterval(tick, 60_000);
}
