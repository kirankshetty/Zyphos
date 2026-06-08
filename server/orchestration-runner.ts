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

export async function callAgent(agent: any, prompt: string): Promise<{ output: any; durationMs: number }> {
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

async function executeServiceStep(
  step: any,
  stepOutputs: Record<string, any>,
  parentLogId: string,
  workflowId: string,
  triggeredBy: string
): Promise<{ output: any; durationMs: number }> {
  const startTime = Date.now();
  const serviceType = step.serviceType || step.serviceConfig?.type;

  if (!serviceType) throw new Error("Service step has no serviceType defined");

  if (serviceType === "trigger-payroll-run") {
    const PAYROLL_ORCH_ID = step.serviceConfig?.orchestrationId || "1e457df5-9dcb-4914-98e5-b482a677c6cf";
    const SCHEDULER_AGENT_ID = step.serviceConfig?.agentId || "0ecdd7ac-505f-48d0-9a53-9a217c00e1a2";
    const today = new Date().toISOString().split("T")[0];

    const agent = await storage.getAiAgent(SCHEDULER_AGENT_ID);
    if (agent && agent.isActive) {
      const prompt = `Run the daily payroll scheduling task for ${today}. Context from previous steps:\n${JSON.stringify(stepOutputs, null, 2)}`;
      const { output: agentOutput } = await callAgent(agent, prompt);
      log(`  Service: payroll scheduler agent completed`);
      const orchResult = await executeOrchestration(PAYROLL_ORCH_ID, triggeredBy, parentLogId);
      log(`  Service: payroll orchestration ${orchResult.overallStatus}`);
      return {
        output: { agentOutput, orchestrationStatus: orchResult.overallStatus, orchestrationResults: orchResult.results },
        durationMs: Date.now() - startTime,
      };
    }
    throw new Error("Payroll scheduler agent not found or inactive");
  }

  if (serviceType === "trigger-orchestration") {
    const targetWorkflowId = step.serviceConfig?.orchestrationId || step.workflowId;
    if (!targetWorkflowId) throw new Error("trigger-orchestration requires an orchestrationId");
    log(`  Service: triggering sub-orchestration ${targetWorkflowId}`);
    const result = await executeOrchestration(targetWorkflowId, triggeredBy, parentLogId);
    return { output: result, durationMs: Date.now() - startTime };
  }

  if (serviceType === "trigger-agent") {
    const agentId = step.serviceConfig?.agentId || step.agentId;
    if (!agentId) throw new Error("trigger-agent requires an agentId");
    const agent = await storage.getAiAgent(agentId);
    if (!agent || !agent.isActive) throw new Error(`Agent ${agentId} not found or inactive`);
    const prompt = (step.serviceConfig?.prompt || step.input?.prompt || step.input || "Execute your task") +
      `\n\nContext from previous steps:\n${JSON.stringify(stepOutputs, null, 2)}`;
    const result = await callAgent(agent, prompt);
    return { output: result.output, durationMs: Date.now() - startTime };
  }

  if (serviceType === "http-request") {
    const { url, method = "GET", headers = {}, body } = step.serviceConfig || {};
    if (!url) throw new Error("http-request requires a url");
    log(`  Service: HTTP ${method} ${url}`);
    const fetchRes = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(body && method !== "GET" ? { body: JSON.stringify(body) } : {}),
    });
    const responseData = await fetchRes.json().catch(() => ({ status: fetchRes.status, statusText: fetchRes.statusText }));
    return { output: { status: fetchRes.status, data: responseData }, durationMs: Date.now() - startTime };
  }

  throw new Error(`Unknown service type: ${serviceType}`);
}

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
    ...(parentLogId ? { parentLogId } : {}),
  } as any);

  const platformData = await buildPlatformData();

  // ── Parallel execution support (req 9) ────────────────────────────────────
  // Steps with the same non-null `parallelGroup` string run concurrently.
  // All other steps (no group, or solo) execute sequentially as before.
  // This lets workflow designers mark independent AI steps to run at the same
  // time, dramatically reducing total latency.
  function groupConsecutiveParallel(steps: any[]): Array<{ parallel: boolean; items: any[]; indices: number[] }> {
    const groups: Array<{ parallel: boolean; items: any[]; indices: number[] }> = [];
    let i = 0;
    while (i < steps.length) {
      const group = steps[i].parallelGroup;
      if (group) {
        const items: any[] = [];
        const indices: number[] = [];
        while (i < steps.length && steps[i].parallelGroup === group) {
          items.push(steps[i]);
          indices.push(i);
          i++;
        }
        groups.push({ parallel: true, items, indices });
      } else {
        groups.push({ parallel: false, items: [steps[i]], indices: [i] });
        i++;
      }
    }
    return groups;
  }

  async function executeOneStep(step: any, i: number): Promise<any> {
    const stepType: string = step.stepType || "agent";

    if (stepType === "orchestration") {
      const targetId = step.workflowId || step.serviceConfig?.orchestrationId;
      if (!targetId) return { step: step.name, stepIndex: i, status: "skipped", reason: "No workflowId for orchestration step" };
      const stepLog = await storage.createAiExecutionLog({
        agentId: null as any, workflowId: wf.id, agentName: `Sub-Orchestration: ${step.name}`,
        module: "orchestrator", action: step.action || "sub-orchestrate", status: "running",
        input: { targetWorkflowId: targetId }, triggeredBy: "workflow", parentLogId: masterLog.id, stepIndex: i,
      } as any);
      log(`Step ${i + 1}/${steps.length}: [ORCHESTRATION] ${step.name} → ${targetId}`);
      try {
        const subResult = await executeOrchestration(targetId, "workflow", masterLog.id);
        stepOutputs[step.name] = subResult;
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
        input: { serviceType: step.serviceType, serviceConfig: step.serviceConfig },
        triggeredBy: "workflow", parentLogId: masterLog.id, stepIndex: i,
      } as any);
      log(`Step ${i + 1}/${steps.length}: [SERVICE] ${step.name} (${step.serviceType})`);
      try {
        const { output, durationMs } = await executeServiceStep(step, stepOutputs, masterLog.id, wf.id, triggeredBy);
        stepOutputs[step.name] = output;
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

    const previousOutputsSummary = Object.keys(stepOutputs).length > 0
      ? `\n\nOutputs from previous steps:\n${JSON.stringify(stepOutputs, null, 2)}`
      : "";
    const stepPrompt = step.input?.prompt || (typeof step.input === "string" ? step.input : "");
    const fullPrompt = stepPrompt + previousOutputsSummary + platformData;
    const stepRetries = step.retryOnFailure ? maxRetries : 0;

    const stepLog = await storage.createAiExecutionLog({
      agentId: agent.id, workflowId: wf.id, agentName: agent.name, module: agent.module,
      action: step.action || "execute", status: "running", input: { prompt: stepPrompt },
      triggeredBy: "workflow", parentLogId: masterLog.id, stepIndex: i,
    } as any);

    log(`Step ${i + 1}/${steps.length}: [AGENT] ${step.name} (${agent.name})${step.parallelGroup ? ` [parallel:${step.parallelGroup}]` : ""}`);
    try {
      const { output, durationMs, retryCount } = await executeStepWithRetry(agent, fullPrompt, stepRetries);
      stepOutputs[step.name] = output;
      await storage.updateAiExecutionLog(stepLog.id, { status: "completed", output, durationMs, completedAt: new Date(), state: { accumulatedOutputs: { ...stepOutputs } } } as any);
      log(`  Step ${i + 1} completed in ${durationMs}ms`);
      return { step: step.name, stepIndex: i, status: "completed", output, durationMs, retryCount, type: "agent" };
    } catch (error: any) {
      await storage.updateAiExecutionLog(stepLog.id, { status: "failed", errorMessage: error.message, durationMs: 0, completedAt: new Date() } as any);
      log(`  Step ${i + 1} FAILED: ${error.message}`);
      return { step: step.name, stepIndex: i, status: "failed", error: error.message, type: "agent" };
    }
  }

  // Execute step groups — sequential groups run one-at-a-time,
  // parallel groups (same parallelGroup label) fan out with Promise.all (req 9)
  const stepGroups = groupConsecutiveParallel(steps);
  for (const group of stepGroups) {
    if (group.parallel) {
      log(`Parallel group [${steps[group.indices[0]].parallelGroup}]: running ${group.items.length} steps concurrently`);
      const groupResults = await Promise.all(group.items.map((step, gi) => executeOneStep(step, group.indices[gi])));
      for (const r of groupResults) {
        results.push(r);
        if (r.status === "failed" && errorEscalation !== "skip") break;
      }
    } else {
      const result = await executeOneStep(group.items[0], group.indices[0]);
      results.push(result);
      if (result.status === "failed" && (group.items[0].stopOnError) && errorEscalation !== "skip") break;
    }
  }

  const failedCount = results.filter(r => r.status === "failed").length;
  const overallStatus = failedCount === 0 ? "completed" : failedCount === results.length ? "failed" : "completed_with_errors";

  await storage.updateAiExecutionLog(masterLog.id, {
    status: overallStatus,
    output: {
      results,
      stepCount: steps.length,
      completedSteps: results.filter(r => r.status === "completed").length,
      failedSteps: failedCount,
    },
    completedAt: new Date(),
  } as any);

  log(`${wf.name} finished — status: ${overallStatus}`);
  return { masterLogId: masterLog.id, results, overallStatus };
}
