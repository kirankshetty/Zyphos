/**
 * Orchestration runner.
 *
 * Execution model (v2 — full parallel):
 *  • All steps without `step.sequential = true` start simultaneously via Promise.allSettled.
 *  • Steps with `step.sequential = true` run AFTER all parallel steps complete,
 *    one-by-one, with accumulated context from completed parallel steps.
 *  • This removes the old sequential-by-default model and enables full concurrency.
 *
 * AI prompt hygiene:
 *  • buildContextSummary() replaces buildPlatformData() — uses SQL aggregations
 *    instead of loading full employee + attendance arrays (prevents memory bloat).
 *  • stepOutputs passed between steps are capped at 2 KB to keep prompts lean.
 */

import { storage } from "./storage";
import { pool } from "./db";
import OpenAI from "openai";

const STEP_OUTPUT_CAP = 2_048; // bytes

function getOpenAIClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY || process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const baseURL = process.env.OPENAI_API_KEY
    ? undefined
    : process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  if (!apiKey) throw new Error("OpenAI API key not configured");
  return new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
}

function log(message: string, source = "orchestration") {
  const t = new Date().toLocaleTimeString("en-US", {
    hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true,
  });
  console.log(`${t} [${source}] ${message}`);
}

// ── AI context helpers ────────────────────────────────────────────────────────

/**
 * Cap accumulated step outputs to STEP_OUTPUT_CAP bytes so that each
 * agent prompt stays lean even when many prior steps have run.
 */
function capOutputs(outputs: Record<string, any>): string {
  const full = JSON.stringify(outputs);
  if (full.length <= STEP_OUTPUT_CAP) return full;

  const capped = Object.fromEntries(
    Object.entries(outputs).map(([k, v]) => {
      const s = JSON.stringify(v);
      return [k, s.length > 400 ? `[truncated ${s.length} chars]` : v];
    })
  );
  return JSON.stringify(capped);
}

/**
 * Build a lightweight platform context string using SQL aggregations.
 * Replaces the old buildPlatformData() which fetched FULL employee + attendance
 * arrays — this version costs two cheap COUNT/GROUP-BY queries instead.
 */
async function buildContextSummary(companyId?: string | null): Promise<string> {
  try {
    const cond = companyId ? "WHERE company_id = $1" : "";
    const params = companyId ? [companyId] : [];

    const [empStats, deptStats, attStats] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'active')::int AS active,
                COUNT(*) FILTER (WHERE status = 'inactive')::int AS inactive
         FROM employees ${cond}`,
        params
      ),
      pool.query(
        `SELECT COALESCE(department,'Unassigned') AS dept, COUNT(*)::int AS cnt
         FROM employees ${cond}
         GROUP BY dept ORDER BY cnt DESC LIMIT 8`,
        params
      ),
      pool.query(
        `SELECT status, COUNT(*)::int AS cnt
         FROM attendance
         WHERE date >= NOW() - INTERVAL '7 days'
         ${companyId ? "AND company_id = $1" : ""}
         GROUP BY status`,
        params
      ),
    ]);

    const e = empStats.rows[0] ?? { total: 0, active: 0, inactive: 0 };
    const depts = deptStats.rows.map((r: any) => `${r.dept}(${r.cnt})`).join(", ") || "none";
    const att = attStats.rows.map((r: any) => `${r.status}:${r.cnt}`).join(", ") || "no data";

    return (
      `\n\n--- PLATFORM CONTEXT (summary) ---` +
      `\nEmployees: total=${e.total}, active=${e.active}, inactive=${e.inactive}` +
      `\nDepartments: ${depts}` +
      `\nAttendance last 7 days: ${att}`
    );
  } catch {
    return "\n\n--- PLATFORM CONTEXT: unavailable ---";
  }
}

// ── Agent call ────────────────────────────────────────────────────────────────

export async function callAgent(
  agent: any,
  prompt: string
): Promise<{ output: any; durationMs: number }> {
  const openai = getOpenAIClient();
  const start = Date.now();
  const response = await openai.chat.completions.create({
    model: agent.model,
    messages: [
      ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
      { role: "user", content: prompt },
    ],
    max_tokens: agent.maxTokens,
  });
  const durationMs = Date.now() - start;
  const content = response.choices[0]?.message?.content || "";
  let output: any;
  try {
    output = JSON.parse(content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, ""));
  } catch {
    output = { response: content };
  }
  return { output, durationMs };
}

async function executeStepWithRetry(
  agent: any,
  fullPrompt: string,
  maxRetries: number
): Promise<{ output: any; durationMs: number; retryCount: number }> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await callAgent(agent, fullPrompt);
      return { ...result, retryCount: attempt };
    } catch (error: any) {
      lastError = error;
      if (attempt < maxRetries) await new Promise(r => setTimeout(r, 1_000 * (attempt + 1)));
    }
  }
  throw lastError;
}

// ── Service step ──────────────────────────────────────────────────────────────

async function executeServiceStep(
  step: any,
  stepOutputs: Record<string, any>,
  parentLogId: string,
  workflowId: string,
  triggeredBy: string
): Promise<{ output: any; durationMs: number }> {
  const start = Date.now();
  const serviceType = step.serviceType || step.serviceConfig?.type;
  if (!serviceType) throw new Error("Service step has no serviceType defined");

  if (serviceType === "trigger-payroll-run") {
    const PAYROLL_ORCH_ID = step.serviceConfig?.orchestrationId || "1e457df5-9dcb-4914-98e5-b482a677c6cf";
    const SCHEDULER_AGENT_ID = step.serviceConfig?.agentId || "0ecdd7ac-505f-48d0-9a53-9a217c00e1a2";
    const today = new Date().toISOString().split("T")[0];
    const agent = await storage.getAiAgent(SCHEDULER_AGENT_ID);
    if (agent && agent.isActive) {
      const prompt = `Run the daily payroll scheduling task for ${today}. Context:\n${capOutputs(stepOutputs)}`;
      const { output: agentOutput } = await callAgent(agent, prompt);
      const orchResult = await executeOrchestration(PAYROLL_ORCH_ID, triggeredBy, parentLogId);
      return {
        output: { agentOutput, orchestrationStatus: orchResult.overallStatus },
        durationMs: Date.now() - start,
      };
    }
    throw new Error("Payroll scheduler agent not found or inactive");
  }

  if (serviceType === "trigger-orchestration") {
    const targetId = step.serviceConfig?.orchestrationId || step.workflowId;
    if (!targetId) throw new Error("trigger-orchestration requires an orchestrationId");
    const result = await executeOrchestration(targetId, triggeredBy, parentLogId);
    return { output: result, durationMs: Date.now() - start };
  }

  if (serviceType === "trigger-agent") {
    const agentId = step.serviceConfig?.agentId || step.agentId;
    if (!agentId) throw new Error("trigger-agent requires an agentId");
    const agent = await storage.getAiAgent(agentId);
    if (!agent || !agent.isActive) throw new Error(`Agent ${agentId} not found or inactive`);
    const prompt = (step.serviceConfig?.prompt || step.input?.prompt || "Execute your task") +
      `\n\nContext: ${capOutputs(stepOutputs)}`;
    const result = await callAgent(agent, prompt);
    return { output: result.output, durationMs: Date.now() - start };
  }

  if (serviceType === "http-request") {
    const { url, method = "GET", headers = {}, body } = step.serviceConfig || {};
    if (!url) throw new Error("http-request requires a url");
    const fetchRes = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(body && method !== "GET" ? { body: JSON.stringify(body) } : {}),
    });
    const data = await fetchRes.json().catch(() => ({ status: fetchRes.status }));
    return { output: { status: fetchRes.status, data }, durationMs: Date.now() - start };
  }

  throw new Error(`Unknown service type: ${serviceType}`);
}

// ── Main orchestration ────────────────────────────────────────────────────────

export async function executeOrchestration(
  workflowId: string,
  triggeredBy: string = "scheduler",
  parentLogId?: string
): Promise<{ masterLogId: string; results: any[]; overallStatus: string }> {
  const wf = await storage.getAiWorkflow(workflowId);
  if (!wf) throw new Error(`Workflow ${workflowId} not found`);
  if (!wf.isActive) throw new Error(`Workflow ${wf.name} is inactive`);

  const steps = (wf.steps as any[]) || [];
  const supervisorConfig = (wf as any).supervisorConfig || {};
  const maxRetries = supervisorConfig.maxRetries ?? 2;
  const results: any[] = [];

  log(`Starting ${wf.name} — ${steps.length} steps (parallel-first)`);

  const masterLog = await storage.createAiExecutionLog({
    agentId: null as any,
    workflowId: wf.id,
    agentName: "Supervisor Orchestrator",
    module: "orchestrator",
    action: "execute",
    status: "running",
    input: { triggeredBy, stepCount: steps.length, orchestrationType: "parallel" },
    triggeredBy,
    ...(parentLogId ? { parentLogId } : {}),
  } as any);

  // Build lightweight platform context once (shared across all steps)
  const platformContext = await buildContextSummary();

  // ── Execute one step ───────────────────────────────────────────────────────

  async function executeOneStep(
    step: any,
    i: number,
    sharedOutputs: Record<string, any>
  ): Promise<any> {
    const stepType: string = step.stepType || "agent";

    if (stepType === "orchestration") {
      const targetId = step.workflowId || step.serviceConfig?.orchestrationId;
      if (!targetId) return { step: step.name, stepIndex: i, status: "skipped", reason: "No workflowId" };
      const stepLog = await storage.createAiExecutionLog({
        agentId: null as any, workflowId: wf.id, agentName: `Sub-Orchestration: ${step.name}`,
        module: "orchestrator", action: step.action || "sub-orchestrate", status: "running",
        input: { targetWorkflowId: targetId }, triggeredBy: "workflow",
        parentLogId: masterLog.id, stepIndex: i,
      } as any);
      log(`Step ${i + 1}/${steps.length}: [ORCHESTRATION] ${step.name} → ${targetId}`);
      try {
        const subResult = await executeOrchestration(targetId, "workflow", masterLog.id);
        await storage.updateAiExecutionLog(stepLog.id, { status: "completed", output: { subOrchestrationStatus: subResult.overallStatus }, durationMs: 0, completedAt: new Date() } as any);
        return { step: step.name, stepIndex: i, status: "completed", output: subResult, type: "orchestration" };
      } catch (err: any) {
        await storage.updateAiExecutionLog(stepLog.id, { status: "failed", errorMessage: err.message, durationMs: 0, completedAt: new Date() } as any);
        return { step: step.name, stepIndex: i, status: "failed", error: err.message, type: "orchestration" };
      }
    }

    if (stepType === "service") {
      const stepLog = await storage.createAiExecutionLog({
        agentId: null as any, workflowId: wf.id, agentName: `Service: ${step.serviceType || step.name}`,
        module: "orchestrator", action: step.action || "service-call", status: "running",
        input: { serviceType: step.serviceType }, triggeredBy: "workflow",
        parentLogId: masterLog.id, stepIndex: i,
      } as any);
      log(`Step ${i + 1}/${steps.length}: [SERVICE] ${step.name} (${step.serviceType})`);
      try {
        const { output, durationMs } = await executeServiceStep(step, sharedOutputs, masterLog.id, wf.id, triggeredBy);
        await storage.updateAiExecutionLog(stepLog.id, { status: "completed", output, durationMs, completedAt: new Date() } as any);
        return { step: step.name, stepIndex: i, status: "completed", output, durationMs, type: "service" };
      } catch (err: any) {
        await storage.updateAiExecutionLog(stepLog.id, { status: "failed", errorMessage: err.message, durationMs: 0, completedAt: new Date() } as any);
        return { step: step.name, stepIndex: i, status: "failed", error: err.message, type: "service" };
      }
    }

    // Default: agent step
    if (!step.agentId) return { step: step.name, stepIndex: i, status: "skipped", reason: "No agent assigned" };
    const agent = await storage.getAiAgent(step.agentId);
    if (!agent || !agent.isActive) return { step: step.name, stepIndex: i, status: "skipped", reason: "Agent not found or inactive" };

    const priorCtx = Object.keys(sharedOutputs).length > 0
      ? `\n\nOutputs from completed steps (capped):\n${capOutputs(sharedOutputs)}`
      : "";
    const stepPrompt = step.input?.prompt || (typeof step.input === "string" ? step.input : "");
    const fullPrompt = stepPrompt + priorCtx + platformContext;
    const stepRetries = step.retryOnFailure ? maxRetries : 0;

    const stepLog = await storage.createAiExecutionLog({
      agentId: agent.id, workflowId: wf.id, agentName: agent.name, module: agent.module,
      action: step.action || "execute", status: "running", input: { prompt: stepPrompt },
      triggeredBy: "workflow", parentLogId: masterLog.id, stepIndex: i,
    } as any);

    log(`Step ${i + 1}/${steps.length}: [AGENT] ${step.name} (${agent.name})${step.sequential ? " [sequential]" : " [parallel]"}`);
    try {
      const { output, durationMs, retryCount } = await executeStepWithRetry(agent, fullPrompt, stepRetries);
      await storage.updateAiExecutionLog(stepLog.id, { status: "completed", output, durationMs, completedAt: new Date() } as any);
      log(`  Step ${i + 1} completed in ${durationMs}ms`);
      return { step: step.name, stepIndex: i, status: "completed", output, durationMs, retryCount, type: "agent" };
    } catch (error: any) {
      await storage.updateAiExecutionLog(stepLog.id, { status: "failed", errorMessage: error.message, durationMs: 0, completedAt: new Date() } as any);
      log(`  Step ${i + 1} FAILED: ${error.message}`);
      return { step: step.name, stepIndex: i, status: "failed", error: error.message, type: "agent" };
    }
  }

  // ── Parallel-first execution model ────────────────────────────────────────
  //
  // Phase 1: All steps WITHOUT sequential=true run concurrently via Promise.allSettled.
  //          Parallel steps receive empty sharedOutputs (they are independent by design).
  //
  // Phase 2: Steps WITH sequential=true run one-at-a-time AFTER phase 1 completes,
  //          receiving accumulated outputs from completed steps.

  const parallelItems = steps.map((s, i) => ({ step: s, i })).filter(x => !x.step.sequential);
  const sequentialItems = steps.map((s, i) => ({ step: s, i })).filter(x => x.step.sequential);

  if (parallelItems.length > 0) {
    log(`Running ${parallelItems.length} steps in parallel`);
    const settled = await Promise.allSettled(
      parallelItems.map(({ step, i }) => executeOneStep(step, i, {}))
    );
    for (const r of settled) {
      const res = r.status === "fulfilled" ? r.value : { status: "failed", error: (r as any).reason?.message };
      results.push(res);
    }
  }

  // Accumulated outputs from all completed parallel steps
  const accumulated: Record<string, any> = {};
  for (const r of results) {
    if (r.status === "completed" && r.output !== undefined) {
      accumulated[r.step] = r.output;
    }
  }

  if (sequentialItems.length > 0) {
    log(`Running ${sequentialItems.length} sequential steps in order`);
    for (const { step, i } of sequentialItems) {
      const r = await executeOneStep(step, i, accumulated);
      results.push(r);
      if (r.status === "completed" && r.output !== undefined) {
        accumulated[r.step] = r.output;
      }
    }
  }

  // Sort results by original step index for consistent ordering in logs
  results.sort((a, b) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0));

  const failedCount = results.filter(r => r.status === "failed").length;
  const overallStatus = failedCount === 0 ? "completed" : failedCount === results.length ? "failed" : "completed_with_errors";

  await storage.updateAiExecutionLog(masterLog.id, {
    status: overallStatus,
    output: {
      results,
      stepCount: steps.length,
      completedSteps: results.filter(r => r.status === "completed").length,
      failedSteps: failedCount,
      parallelSteps: parallelItems.length,
      sequentialSteps: sequentialItems.length,
    },
    completedAt: new Date(),
  } as any);

  log(`${wf.name} finished — status: ${overallStatus}`);
  return { masterLogId: masterLog.id, results, overallStatus };
}
