import { storage } from "./storage";
import OpenAI from "openai";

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

function msUntilNextIST(hour: number, minute: number): number {
  const now = new Date();
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const nowIST = new Date(now.getTime() + IST_OFFSET_MS);

  const targetIST = new Date(nowIST);
  targetIST.setUTCHours(hour, minute, 0, 0);

  if (targetIST <= nowIST) {
    targetIST.setUTCDate(targetIST.getUTCDate() + 1);
  }

  return targetIST.getTime() - nowIST.getTime();
}

async function runDailyPayrollScheduler() {
  const today = new Date().toISOString().split("T")[0];
  log(`Triggering DailyPayrollScheduler_Agent for ${today}`);

  let execLog: any = null;
  try {
    const agent = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID);
    if (!agent || !agent.isActive) {
      log(`DailyPayrollScheduler_Agent not found or inactive — skipping`);
      return;
    }

    const prompt = `Run the daily payroll scheduling task for ${today}. Collate attendance for all employees for the day and trigger the IndiaPayrollCalculator_Orchestration to calculate net pay. Report a structured summary including: total employees processed, any attendance gaps, payroll run status, and any errors encountered.`;

    execLog = await storage.createAiExecutionLog({
      agentId: agent.id,
      agentName: agent.name,
      module: agent.module,
      action: "daily-schedule",
      status: "running",
      input: { prompt, date: today, triggeredFrom: "System Scheduler" },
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

async function scheduleNextRun() {
  try {
    const agent = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID);
    const { hour, minute } = parseTriggerTimeIST(agent?.systemPrompt);
    const ms = msUntilNextIST(hour, minute);

    const nextRunUTC = new Date(Date.now() + ms);
    const nextRunIST = nextRunUTC.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    log(`DailyPayrollScheduler_Agent scheduled — next run at ${nextRunIST} IST (in ${Math.round(ms / 60000)} min)`);

    setTimeout(async () => {
      await runDailyPayrollScheduler();
      await scheduleNextRun();
    }, ms);
  } catch (err: any) {
    log(`Failed to schedule next run — ${err.message}. Retrying in 60 seconds.`);
    setTimeout(scheduleNextRun, 60_000);
  }
}

export function startScheduler() {
  scheduleNextRun();
}
