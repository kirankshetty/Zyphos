import { storage } from "./storage";
import OpenAI from "openai";

function getOpenAIClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY || process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const baseURL = process.env.OPENAI_API_KEY
    ? undefined
    : process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  if (!apiKey) throw new Error("OpenAI API key not configured");
  return new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
}

function log(message: string, source = "orchestration") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  console.log(`${formattedTime} [${source}] ${message}`);
}

async function callAgent(agent: any, prompt: string): Promise<{ output: any; durationMs: number }> {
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
  return { output, durationMs };
}

async function buildPlatformData(): Promise<string> {
  const allEmployees = await storage.getEmployees();
  const allAttendance = await storage.getAttendanceRecords();
  const employeeData = allEmployees.map(e => ({
    id: e.id, firstName: e.firstName, lastName: e.lastName,
    department: e.department, salary: e.salary,
    employmentType: e.employmentType, status: e.status,
  }));
  const attendanceData = allAttendance.map(a => ({
    employeeId: a.employeeId, date: a.date, checkIn: a.checkIn,
    checkOut: a.checkOut, status: a.status,
  }));
  return `\n\n--- PLATFORM DATA ---\nEmployees:\n${JSON.stringify(employeeData, null, 2)}\n\nAttendance Records:\n${JSON.stringify(attendanceData, null, 2)}`;
}

async function executeStepWithRetry(
  agent: any, fullPrompt: string, maxRetries: number
): Promise<{ output: any; durationMs: number; retryCount: number }> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await callAgent(agent, fullPrompt);
      return { ...result, retryCount: attempt };
    } catch (error: any) {
      lastError = error;
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export async function executeOrchestration(
  workflowId: string,
  triggeredBy: string = "scheduler"
): Promise<{ masterLogId: string; results: any[]; overallStatus: string }> {
  const wf = await storage.getAiWorkflow(workflowId);
  if (!wf) throw new Error(`Workflow ${workflowId} not found`);
  if (!wf.isActive) throw new Error(`Workflow ${wf.name} is inactive`);

  const steps = (wf.steps as any[]) || [];
  const supervisorConfig = (wf as any).supervisorConfig || {};
  const maxRetries = supervisorConfig.maxRetries ?? 2;
  const errorEscalation = supervisorConfig.errorEscalation || "stop";
  const results: any[] = [];
  const stepOutputs: Record<string, any> = {};

  log(`Starting ${wf.name} — ${steps.length} steps`);

  const masterLog = await storage.createAiExecutionLog({
    agentId: null as any,
    workflowId: wf.id,
    agentName: "Supervisor Orchestrator",
    module: "orchestrator",
    action: "execute",
    status: "running",
    input: { triggeredBy, stepCount: steps.length, orchestrationType: "sequential" },
    triggeredBy,
  });

  const platformData = await buildPlatformData();

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!step.agentId) {
      results.push({ step: step.name, stepIndex: i, status: "skipped", reason: "No agent assigned" });
      continue;
    }

    const agent = await storage.getAiAgent(step.agentId);
    if (!agent || !agent.isActive) {
      results.push({ step: step.name, stepIndex: i, status: "skipped", reason: "Agent not found or inactive" });
      continue;
    }

    const previousOutputsSummary = Object.keys(stepOutputs).length > 0
      ? `\n\nOutputs from previous steps:\n${JSON.stringify(stepOutputs, null, 2)}`
      : "";
    const stepPrompt = step.input?.prompt || "";
    const fullPrompt = stepPrompt + previousOutputsSummary + platformData;
    const stepRetries = step.retryOnFailure ? maxRetries : 0;

    const stepLog = await storage.createAiExecutionLog({
      agentId: agent.id,
      workflowId: wf.id,
      agentName: agent.name,
      module: agent.module,
      action: step.action || "execute",
      status: "running",
      input: { prompt: stepPrompt },
      triggeredBy: "workflow",
      parentLogId: masterLog.id,
      stepIndex: i,
    } as any);

    log(`Step ${i + 1}/${steps.length}: ${step.name} (${agent.name})`);

    try {
      const { output, durationMs, retryCount } = await executeStepWithRetry(agent, fullPrompt, stepRetries);
      stepOutputs[step.name] = output;
      await storage.updateAiExecutionLog(stepLog.id, {
        status: "completed", output, durationMs, completedAt: new Date(),
        state: { accumulatedOutputs: { ...stepOutputs } },
      } as any);
      results.push({ step: step.name, stepIndex: i, status: "completed", output, durationMs, retryCount });
      log(`  Step ${i + 1} completed in ${durationMs}ms`);
    } catch (error: any) {
      await storage.updateAiExecutionLog(stepLog.id, {
        status: "failed", errorMessage: error.message, durationMs: 0, completedAt: new Date(),
      } as any);
      results.push({ step: step.name, stepIndex: i, status: "failed", error: error.message });
      log(`  Step ${i + 1} FAILED: ${error.message}`);
      if (step.stopOnError && errorEscalation !== "skip") break;
    }
  }

  const failedCount = results.filter(r => r.status === "failed").length;
  const overallStatus = failedCount === 0 ? "completed" : failedCount === results.length ? "failed" : "completed_with_errors";

  await storage.updateAiExecutionLog(masterLog.id, {
    status: overallStatus,
    output: { results, stepCount: steps.length, completedSteps: results.filter(r => r.status === "completed").length, failedSteps: failedCount },
    completedAt: new Date(),
  } as any);

  log(`${wf.name} finished — status: ${overallStatus}`);
  return { masterLogId: masterLog.id, results, overallStatus };
}
