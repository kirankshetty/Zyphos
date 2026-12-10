// App Studio: the chat-driven App Builder.
//
// Each app has a list of checkpoints. A checkpoint is a full snapshot of the app's
// definition (pages, agents, workflows, integrations it uses). Chatting with Claude
// changes the latest snapshot and saves a new checkpoint; restoring copies an older
// snapshot into a new checkpoint, so nothing is ever lost. Employees keep seeing the
// published checkpoint until an admin publishes a newer one.
//
// Each company also has a playbook: documents (policies, glossary, runbooks, change
// logs) that Claude reads while building that company's apps. Playbooks are scoped by
// company_id; company_id NULL is the platform (super-admin) playbook.
//
// All tables here are created by raw SQL at startup, so writes use pool queries
// (Drizzle writes on raw-SQL tables silently no-op; see CLAUDE.md).
import type { Express, Request, Response, NextFunction } from "express";
import type Anthropic from "@anthropic-ai/sdk";
import { pool } from "./db";
import { storage } from "./storage";
import { createAnthropicClient } from "./anthropic-client";
import { APP_BUILDER_MODEL, isAiQuotaError, AI_QUOTA_MESSAGE } from "./app-builder-ai";

// ─── Types ───────────────────────────────────────────────────────────────────

export type DraftPage = {
  key: string;
  name: string;
  description?: string;
  menuIcon?: string;
  content: any;
  eventBindings: any[];
};

export type Draft = {
  name: string;
  description: string;
  icon: string;
  pages: DraftPage[];
  agentIds: string[];
  workflowIds: string[];
  integrationIds: string[];
};

export type Guardrails = {
  confirmDeletes: boolean;
  maskPersonalData: boolean;
  reposReadOnly: boolean;
  publishNeedsApproval: boolean;
  monthlyCostCapUsd: number | null;
};

const DEFAULT_GUARDRAILS: Guardrails = {
  confirmDeletes: true,
  maskPersonalData: true,
  reposReadOnly: true,
  publishNeedsApproval: false,
  monthlyCostCapUsd: null,
};

type Deps = {
  requireAdmin: (req: Request, res: Response, next: NextFunction) => any;
  getSessionCompanyId: (req: Request) => Promise<string | null>;
  deductCredits: (companyId: string, amount: number, description: string, referenceId?: string) => Promise<void>;
  normalizePageContent: (raw: any) => any;
  normalizePageEventBindings: (content: any, bindings: any[], agents: Array<{ id: string; name: string; description: string }>) => any[];
  buildPageSystemPrompt: (agents: Array<{ id: string; name: string; description: string }>) => string;
};

// ─── Tables ──────────────────────────────────────────────────────────────────

export async function runAppStudioMigration(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_checkpoints (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        app_id TEXT NOT NULL,
        company_id TEXT,
        number INTEGER NOT NULL,
        title TEXT NOT NULL,
        summary TEXT,
        snapshot JSONB NOT NULL,
        restored_from INTEGER,
        created_by TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE (app_id, number)
      );

      CREATE TABLE IF NOT EXISTS app_builder_messages (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        app_id TEXT NOT NULL,
        company_id TEXT,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        checkpoint_number INTEGER,
        meta JSONB,
        created_by TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS app_builder_messages_app_idx ON app_builder_messages (app_id, created_at);

      CREATE TABLE IF NOT EXISTS app_builder_state (
        app_id TEXT PRIMARY KEY,
        company_id TEXT,
        published_checkpoint INTEGER,
        pending_checkpoint INTEGER,
        pending_requested_by TEXT,
        pending_requested_at TIMESTAMP,
        guardrails JSONB NOT NULL DEFAULT '{}'::jsonb,
        page_map JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS playbook_docs (
        id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
        company_id TEXT,
        app_id TEXT,
        title TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'note',
        body TEXT NOT NULL DEFAULT '',
        created_by TEXT,
        updated_by TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS playbook_docs_company_idx ON playbook_docs (company_id, app_id);
    `);
    console.log("[app-studio] Migration complete: tables ensured.");
  } finally {
    client.release();
  }
}

// ─── Small helpers ───────────────────────────────────────────────────────────

async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    client.release();
  }
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "page";
}

// Hide Indian personal identifiers before text goes to the AI.
export function maskPersonalData(text: string): string {
  return text
    .replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, "[PAN]")
    .replace(/\b[2-9][0-9]{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}\b/g, "[AADHAAR]")
    .replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/g, "[IFSC]")
    .replace(/\b[0-9]{9,18}\b/g, "[ACCOUNT_NO]");
}

// Opus 5.5 list price (USD per million tokens), used to report the cost of each chat turn.
const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
function costUsd(u: { input: number; output: number; cacheRead: number; cacheWrite: number }): number {
  return (u.input * PRICE.input + u.output * PRICE.output + u.cacheRead * PRICE.cacheRead + u.cacheWrite * PRICE.cacheWrite) / 1e6;
}

type Viewer = { userId: string; isSuperAdmin: boolean; companyId: string | null };

async function viewer(req: Request, deps: Deps): Promise<Viewer> {
  const userId = (req.session as any).userId as string;
  const isSuperAdmin = !!(await storage.getUser(userId));
  return { userId, isSuperAdmin, companyId: isSuperAdmin ? null : await deps.getSessionCompanyId(req) };
}

function canAccess(v: Viewer, companyId: string | null): boolean {
  return v.isSuperAdmin || (!!v.companyId && v.companyId === companyId);
}

// ─── Checkpoints and state ───────────────────────────────────────────────────

async function getState(appId: string) {
  const [row] = await q(`SELECT * FROM app_builder_state WHERE app_id = $1`, [appId]);
  return row || null;
}

async function ensureState(appId: string, companyId: string | null) {
  await q(
    `INSERT INTO app_builder_state (app_id, company_id, guardrails) VALUES ($1, $2, $3) ON CONFLICT (app_id) DO NOTHING`,
    [appId, companyId, JSON.stringify(DEFAULT_GUARDRAILS)],
  );
  return getState(appId);
}

function guardrailsOf(state: any): Guardrails {
  return { ...DEFAULT_GUARDRAILS, ...(state?.guardrails || {}) };
}

async function latestCheckpoint(appId: string) {
  const [row] = await q(`SELECT * FROM app_checkpoints WHERE app_id = $1 ORDER BY number DESC LIMIT 1`, [appId]);
  return row || null;
}

async function checkpointByNumber(appId: string, n: number) {
  const [row] = await q(`SELECT * FROM app_checkpoints WHERE app_id = $1 AND number = $2`, [appId, n]);
  return row || null;
}

async function saveCheckpoint(appId: string, companyId: string | null, draft: Draft, title: string, summary: string, userId: string, restoredFrom?: number) {
  const [row] = await q(
    `INSERT INTO app_checkpoints (app_id, company_id, number, title, summary, snapshot, restored_from, created_by)
     VALUES ($1, $2, COALESCE((SELECT MAX(number) FROM app_checkpoints WHERE app_id = $1), 0) + 1, $3, $4, $5, $6, $7)
     RETURNING number`,
    [appId, companyId, title.slice(0, 200), summary.slice(0, 2000), JSON.stringify(draft), restoredFrom ?? null, userId],
  );
  return row.number as number;
}

// First time an app opens in the studio: turn its current live definition into checkpoint 1.
async function ensureInitialCheckpoint(app: any, userId: string) {
  const state = await ensureState(app.id, app.companyId);
  if (await latestCheckpoint(app.id)) return;
  const pageMap: Record<string, string> = {};
  const pages: DraftPage[] = [];
  for (const pageId of app.pageIds ?? []) {
    const p = await storage.getCustomPage(pageId);
    if (!p) continue;
    const key = p.slug;
    pageMap[key] = p.id;
    pages.push({
      key, name: p.name, description: p.description ?? "", menuIcon: p.menuIcon ?? "FileText",
      content: p.content, eventBindings: (p.eventBindings as any[]) ?? [],
    });
  }
  const draft: Draft = {
    name: app.name, description: app.description ?? "", icon: app.icon ?? "AppWindow", pages,
    agentIds: app.agentIds ?? [], workflowIds: app.workflowIds ?? [], integrationIds: [],
  };
  const imported = pages.length > 0 || (app.agentIds ?? []).length > 0;
  const n = await saveCheckpoint(app.id, app.companyId, draft, imported ? "Imported existing app" : "New app", "", userId);
  await q(
    `UPDATE app_builder_state SET page_map = $2, published_checkpoint = $3, updated_at = NOW() WHERE app_id = $1`,
    [app.id, JSON.stringify(pageMap), imported ? n : state?.published_checkpoint ?? null],
  );
}

// ─── Playbook ────────────────────────────────────────────────────────────────

async function playbookDocs(companyId: string | null, appId: string) {
  return q(
    `SELECT id, company_id AS "companyId", app_id AS "appId", title, kind, body, updated_by AS "updatedBy", updated_at AS "updatedAt"
     FROM playbook_docs
     WHERE company_id IS NOT DISTINCT FROM $1 AND (app_id IS NULL OR app_id = $2)
     ORDER BY (app_id IS NULL) DESC, title`,
    [companyId, appId],
  );
}

async function upsertAppDoc(companyId: string | null, appId: string, title: string, kind: string, body: string, userId: string) {
  const [existing] = await q(
    `SELECT id FROM playbook_docs WHERE company_id IS NOT DISTINCT FROM $1 AND app_id = $2 AND lower(title) = lower($3)`,
    [companyId, appId, title],
  );
  if (existing) {
    await q(`UPDATE playbook_docs SET body = $2, kind = $3, updated_by = $4, updated_at = NOW() WHERE id = $1`, [existing.id, body, kind, userId]);
    return existing.id as string;
  }
  const [row] = await q(
    `INSERT INTO playbook_docs (company_id, app_id, title, kind, body, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
    [companyId, appId, title, kind, body, userId],
  );
  return row.id as string;
}

async function appendChangeLog(companyId: string | null, appId: string, line: string, userId: string) {
  const [doc] = await q(
    `SELECT id, body FROM playbook_docs WHERE company_id IS NOT DISTINCT FROM $1 AND app_id = $2 AND kind = 'change-log'`,
    [companyId, appId],
  );
  if (doc) {
    await q(`UPDATE playbook_docs SET body = $2, updated_by = $3, updated_at = NOW() WHERE id = $1`, [doc.id, `${doc.body}\n${line}`.trim(), userId]);
  } else {
    await upsertAppDoc(companyId, appId, "Change log", "change-log", line, userId);
  }
}

// ─── Building blocks the app can use ─────────────────────────────────────────

async function buildingBlocks(companyId: string | null) {
  const [agents, workflows, integrations] = await Promise.all([
    storage.getAiAgents(),
    storage.getAiWorkflows(companyId),
    storage.getIntegrations(companyId),
  ]);
  // Without a company filter these methods return every company's rows: keep platform-level ones only.
  const own = <T extends { companyId?: string | null }>(rows: T[]) => rows.filter((r) => (r.companyId ?? null) === companyId);
  return {
    agents: agents.filter((a) => a.isActive).map((a) => ({ id: a.id, name: a.name, description: a.description ?? "", module: a.module })),
    workflows: own(workflows as any[]).map((w: any) => ({ id: w.id, name: w.name, description: w.description ?? "", agentIds: (w.steps ?? []).map((s: any) => s.agentId).filter(Boolean) })),
    integrations: own(integrations as any[]).map((i: any) => ({ id: i.id, name: i.name, description: i.description ?? "", method: i.method, endpoint: i.endpoint })),
  };
}

async function describeDraft(draft: Draft) {
  const agents = await Promise.all(draft.agentIds.map((id) => storage.getAiAgent(id)));
  const workflows = await Promise.all(draft.workflowIds.map((id) => storage.getAiWorkflow(id)));
  const integrations = await Promise.all(draft.integrationIds.map((id) => storage.getIntegration(id)));
  return {
    agents: agents.filter(Boolean).map((a: any) => ({ id: a.id, name: a.name, description: a.description ?? "" })),
    workflows: workflows.filter(Boolean).map((w: any) => ({ id: w.id, name: w.name, description: w.description ?? "" })),
    integrations: integrations.filter(Boolean).map((i: any) => ({ id: i.id, name: i.name, description: i.description ?? "" })),
  };
}

// ─── Publishing ──────────────────────────────────────────────────────────────

async function publishCheckpoint(app: any, n: number, deps: Deps) {
  const cp = await checkpointByNumber(app.id, n);
  if (!cp) throw new Error(`Checkpoint ${n} not found`);
  const draft: Draft = cp.snapshot;
  const state = await getState(app.id);
  const pageMap: Record<string, string> = { ...(state?.page_map || {}) };
  const blocks = await describeDraft(draft);
  const livePageIds: string[] = [];

  for (const pg of draft.pages) {
    const content = deps.normalizePageContent(pg.content || { layout: "single-column", sections: [] });
    const eventBindings = deps.normalizePageEventBindings(content, pg.eventBindings || [], blocks.agents);
    const existing = pageMap[pg.key] ? await storage.getCustomPage(pageMap[pg.key]) : undefined;
    if (existing && (existing.companyId ?? null) === (app.companyId ?? null)) {
      await storage.updateCustomPage(existing.id, {
        name: pg.name, description: pg.description ?? "", menuIcon: pg.menuIcon ?? "FileText",
        content, eventBindings, publishStatus: "published",
      } as any);
      livePageIds.push(existing.id);
    } else {
      const created = await storage.createCustomPage({
        name: pg.name, slug: `${app.slug}-${slugify(pg.name)}-${Math.random().toString(36).slice(2, 6)}`.slice(0, 80),
        description: pg.description ?? "", pageType: "interface", menuSection: "Custom Apps",
        menuIcon: pg.menuIcon ?? "FileText", content, eventBindings, publishStatus: "published",
        sourceType: "app-builder", generationPrompt: pg.description ?? "", companyId: app.companyId,
      } as any);
      pageMap[pg.key] = created.id;
      livePageIds.push(created.id);
    }
  }
  // Pages that were removed from the app: unpublish, never delete (their data stays).
  for (const oldId of app.pageIds ?? []) {
    if (!livePageIds.includes(oldId)) await storage.updateCustomPage(oldId, { publishStatus: "draft" } as any);
  }
  await storage.updateCustomApp(app.id, {
    name: draft.name, description: draft.description, icon: draft.icon,
    pageIds: livePageIds, agentIds: draft.agentIds, workflowIds: draft.workflowIds,
  } as any);
  await q(
    `UPDATE app_builder_state SET published_checkpoint = $2, page_map = $3, pending_checkpoint = NULL,
       pending_requested_by = NULL, pending_requested_at = NULL, updated_at = NOW() WHERE app_id = $1`,
    [app.id, n, JSON.stringify(pageMap)],
  );
}

// ─── The builder's tools ─────────────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_app",
    description: "Get the app's current draft: details, every page (with its full content JSON and event bindings) and the agents, workflows and integrations it uses. Call this before changing an existing page.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "list_building_blocks",
    description: "List existing AI agents, Orchestrator workflows or integrations this company already has. Prefer reusing these over creating new ones.",
    input_schema: { type: "object", properties: { kind: { type: "string", enum: ["agents", "workflows", "integrations"] } }, required: ["kind"] },
  },
  {
    name: "set_app_details",
    description: "Change the app's name, description or icon (a lucide-react icon name).",
    input_schema: { type: "object", properties: { name: { type: "string" }, description: { type: "string" }, icon: { type: "string" } } },
  },
  {
    name: "upsert_page",
    description: "Add a page, or replace an existing page (pass its key). `page` must follow PAGE FORMAT from the instructions: name, description, menuIcon, content, eventBindings. Always send the complete page, not a fragment.",
    input_schema: {
      type: "object",
      properties: { key: { type: "string", description: "Key of the page to replace; omit to add a new page" }, page: { type: "object" } },
      required: ["page"],
    },
  },
  {
    name: "remove_page",
    description: "Remove a page from the app. If guardrails require it, set confirmed=true only when the user's latest message explicitly confirms removing this page.",
    input_schema: { type: "object", properties: { key: { type: "string" }, confirmed: { type: "boolean" } }, required: ["key"] },
  },
  {
    name: "create_agent",
    description: "Create a new AI agent for this app (only when no existing agent fits) and attach it. Agents run on OpenAI when executed.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string", description: "PascalCase name ending in _Agent" }, description: { type: "string" }, systemPrompt: { type: "string" } },
      required: ["name", "description", "systemPrompt"],
    },
  },
  {
    name: "update_agent",
    description: "Change the description or system prompt of an agent this app created.",
    input_schema: { type: "object", properties: { agentId: { type: "string" }, description: { type: "string" }, systemPrompt: { type: "string" } }, required: ["agentId"] },
  },
  {
    name: "create_workflow",
    description: "Create an Orchestrator workflow that runs the given agents in order, and attach it to the app.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" }, description: { type: "string" }, agentIds: { type: "array", items: { type: "string" } } },
      required: ["name", "agentIds"],
    },
  },
  {
    name: "attach",
    description: "Make an existing agent, workflow or integration part of this app (from list_building_blocks).",
    input_schema: { type: "object", properties: { kind: { type: "string", enum: ["agent", "workflow", "integration"] }, id: { type: "string" } }, required: ["kind", "id"] },
  },
  {
    name: "detach",
    description: "Stop using an agent, workflow or integration in this app (it is not deleted). Needs confirmed=true like remove_page when guardrails require it.",
    input_schema: { type: "object", properties: { kind: { type: "string", enum: ["agent", "workflow", "integration"] }, id: { type: "string" }, confirmed: { type: "boolean" } }, required: ["kind", "id"] },
  },
  {
    name: "write_app_doc",
    description: "Create or update a document in this app's section of the company playbook (for example Overview, Data model, Runbook: <task>). Company-level documents are read-only for you.",
    input_schema: {
      type: "object",
      properties: { title: { type: "string" }, kind: { type: "string", enum: ["overview", "data-model", "runbook", "decision", "note"] }, body: { type: "string", description: "Markdown" } },
      required: ["title", "kind", "body"],
    },
  },
];

const STEP_LABELS: Record<string, (i: any) => string> = {
  get_app: () => "Read the app",
  list_building_blocks: (i) => `Looked up existing ${i.kind}`,
  set_app_details: () => "Updated app details",
  upsert_page: (i) => `${i.key ? "Updated" : "Added"} page ${i.page?.name ?? i.key ?? ""}`.trim(),
  remove_page: (i) => `Removed page ${i.key}`,
  create_agent: (i) => `Created agent ${i.name}`,
  update_agent: () => "Updated an agent",
  create_workflow: (i) => `Created workflow ${i.name}`,
  attach: (i) => `Reused existing ${i.kind}`,
  detach: (i) => `Stopped using a ${i.kind}`,
  write_app_doc: (i) => `Playbook: ${i.title}`,
};

type TurnCtx = {
  app: any;
  draft: Draft;
  guardrails: Guardrails;
  userId: string;
  deps: Deps;
  blocksCache?: Awaited<ReturnType<typeof buildingBlocks>>;
  changed: boolean;
};

async function runTool(name: string, input: any, ctx: TurnCtx): Promise<{ result: any; isError?: boolean }> {
  const { draft, app, guardrails, deps } = ctx;
  const blocks = async () => (ctx.blocksCache ??= await buildingBlocks(app.companyId ?? null));
  const needsConfirm = (confirmed: any) => guardrails.confirmDeletes && confirmed !== true;

  switch (name) {
    case "get_app":
      return { result: { ...draft, uses: await describeDraft(draft) } };

    case "list_building_blocks": {
      const b = await blocks();
      const list = (b as any)[input.kind] ?? [];
      return { result: list.slice(0, 300) };
    }

    case "set_app_details":
      if (input.name) draft.name = String(input.name);
      if (input.description) draft.description = String(input.description);
      if (input.icon) draft.icon = String(input.icon);
      ctx.changed = true;
      return { result: "ok" };

    case "upsert_page": {
      const page = input.page || {};
      if (!page.name || !page.content) return { result: "page.name and page.content are required", isError: true };
      const content = deps.normalizePageContent(page.content);
      const agents = (await describeDraft(draft)).agents;
      const eventBindings = deps.normalizePageEventBindings(content, Array.isArray(page.eventBindings) ? page.eventBindings : [], agents);
      const next: DraftPage = {
        key: input.key || slugify(page.name), name: String(page.name), description: page.description ?? "",
        menuIcon: page.menuIcon ?? "FileText", content, eventBindings,
      };
      const idx = draft.pages.findIndex((p) => p.key === next.key);
      if (input.key && idx < 0) return { result: `No page with key "${input.key}"`, isError: true };
      if (idx >= 0) draft.pages[idx] = next;
      else {
        while (draft.pages.some((p) => p.key === next.key)) next.key = `${next.key}-2`;
        draft.pages.push(next);
      }
      ctx.changed = true;
      return { result: { key: next.key } };
    }

    case "remove_page": {
      if (!draft.pages.some((p) => p.key === input.key)) return { result: `No page with key "${input.key}"`, isError: true };
      if (needsConfirm(input.confirmed)) {
        return { result: "Guardrail: removing a page needs the user's confirmation. Ask the user, and only call again with confirmed=true after they explicitly confirm.", isError: true };
      }
      draft.pages = draft.pages.filter((p) => p.key !== input.key);
      ctx.changed = true;
      return { result: "removed (the live page is unpublished at the next publish, not deleted)" };
    }

    case "create_agent": {
      const agentName = String(input.name).replace(/[^A-Za-z0-9_]/g, "");
      const agent = await storage.createAiAgent({
        name: agentName.endsWith("_Agent") ? agentName : `${agentName}_Agent`,
        module: app.slug, description: String(input.description ?? ""),
        systemPrompt: String(input.systemPrompt ?? ""), model: "gpt-4o-mini", tools: [],
        temperature: "0.70", maxTokens: 2048, isActive: true,
      } as any);
      draft.agentIds.push(agent.id);
      ctx.blocksCache = undefined;
      ctx.changed = true;
      return { result: { agentId: agent.id, name: agent.name } };
    }

    case "update_agent": {
      const agent = await storage.getAiAgent(input.agentId);
      if (!agent || !draft.agentIds.includes(agent.id) || agent.module !== app.slug) {
        return { result: "You can only change agents this app created. To change a shared agent, create a new one instead.", isError: true };
      }
      await storage.updateAiAgent(agent.id, {
        ...(input.description ? { description: String(input.description) } : {}),
        ...(input.systemPrompt ? { systemPrompt: String(input.systemPrompt) } : {}),
      } as any);
      ctx.changed = true;
      return { result: "ok" };
    }

    case "create_workflow": {
      const agents = await Promise.all((input.agentIds ?? []).map((id: string) => storage.getAiAgent(id)));
      if (agents.some((a) => !a)) return { result: "One or more agentIds do not exist", isError: true };
      const wf = await storage.createAiWorkflow({
        name: String(input.name), description: String(input.description ?? ""), triggerType: "manual",
        steps: agents.map((a: any, i: number) => ({
          id: `step-${i + 1}`, name: a.name.replace(/_Agent$/, "").replace(/_/g, " "), agentId: a.id, agentName: a.name,
          roleLabel: "General", prompt: "", stepType: "agent",
        })),
        isActive: true, publishStatus: "draft", companyId: app.companyId ?? null,
        orchestrationType: "sequential", supervisorConfig: {}, metadata: { appId: app.id },
      } as any);
      draft.workflowIds.push(wf.id);
      ctx.blocksCache = undefined;
      ctx.changed = true;
      return { result: { workflowId: wf.id } };
    }

    case "attach": {
      const b = await blocks();
      const list = input.kind === "agent" ? b.agents : input.kind === "workflow" ? b.workflows : b.integrations;
      if (!list.some((x: any) => x.id === input.id)) return { result: `No ${input.kind} with id ${input.id} is available to this company`, isError: true };
      const key = input.kind === "agent" ? "agentIds" : input.kind === "workflow" ? "workflowIds" : "integrationIds";
      if (!draft[key].includes(input.id)) draft[key].push(input.id);
      ctx.changed = true;
      return { result: "attached" };
    }

    case "detach": {
      if (needsConfirm(input.confirmed)) {
        return { result: "Guardrail: detaching needs the user's confirmation. Ask first, then call again with confirmed=true.", isError: true };
      }
      const key = input.kind === "agent" ? "agentIds" : input.kind === "workflow" ? "workflowIds" : "integrationIds";
      draft[key] = draft[key].filter((id: string) => id !== input.id);
      ctx.changed = true;
      return { result: "detached" };
    }

    case "write_app_doc":
      await upsertAppDoc(app.companyId ?? null, app.id, String(input.title), String(input.kind), String(input.body), ctx.userId);
      return { result: "saved to the playbook" };

    default:
      return { result: `Unknown tool ${name}`, isError: true };
  }
}

function systemPrompt(app: any, draft: Draft, guardrails: Guardrails, docs: any[], deps: Deps, appAgents: any[]): string {
  const mask = (t: string) => (guardrails.maskPersonalData ? maskPersonalData(t) : t);
  const playbook = docs.length
    ? docs.map((d) => `### ${d.appId ? "[App]" : "[Company]"} ${d.title} (${d.kind})\n${mask(String(d.body)).slice(0, 8000)}`).join("\n\n").slice(0, 60000)
    : "(The playbook is empty.)";
  const rules = [
    guardrails.confirmDeletes && "- Removing pages or detaching parts needs the user's explicit confirmation.",
    guardrails.maskPersonalData && "- Personal identifiers (PAN, Aadhaar, bank numbers) are masked; never ask for or invent real ones.",
    guardrails.reposReadOnly && "- Data repositories are read-only: never design features that write to or delete from external databases.",
  ].filter(Boolean).join("\n");

  return `You are the App Builder inside Zyphos, an Agentic OS for businesses. You build and change one business app by calling tools, while the user watches a live preview that refreshes after your turn.

App: "${draft.name}" (id ${app.id}, slug ${app.slug}). ${draft.description}
Pages in the draft: ${draft.pages.map((p) => `${p.key} ("${p.name}")`).join(", ") || "none yet"}.

How to work:
- Make the change the user asks for with the fewest tool calls. Call get_app before editing an existing page, then send the complete updated page to upsert_page.
- Reuse what the company already has: check list_building_blocks before creating agents, workflows or integrations, and attach existing ones that fit.
- Follow the company playbook below: its policies, terminology and approval rules override your own assumptions. If it conflicts with the request, say so and ask.
- Keep the app's playbook up to date: after building something new, write or update an "Overview" document (purpose, pages, who uses it) and a "Data model" document with write_app_doc. A change log is kept automatically.
- If the request is ambiguous in a way that changes what you'd build, ask one short question instead of guessing.
- Finish with 1-3 plain sentences saying what changed. No JSON in your reply.

Guardrails set by the company (enforced by the tools as well):
${rules || "- None beyond the defaults."}

PAGE FORMAT for upsert_page (the "page" object):
${deps.buildPageSystemPrompt(appAgents)}

COMPANY PLAYBOOK
${playbook}`;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

const runningTurns = new Set<string>();

export function registerAppStudioRoutes(app: Express, deps: Deps) {
  const { requireAdmin } = deps;

  async function loadApp(req: Request, res: Response) {
    const v = await viewer(req, deps);
    const appRow = await storage.getCustomApp(req.params.id as string);
    if (!appRow || !canAccess(v, appRow.companyId ?? null)) {
      res.status(404).json({ message: "App not found" });
      return null;
    }
    return { v, appRow };
  }

  // Create an empty app and open it in the studio.
  app.post("/api/app-studio/apps", requireAdmin, async (req, res) => {
    try {
      const v = await viewer(req, deps);
      const name = String(req.body?.name || "").trim();
      if (!name) return res.status(400).json({ message: "name is required" });
      let companyId = v.companyId;
      if (v.isSuperAdmin && req.body?.companyId) {
        const company = await storage.getCompany(String(req.body.companyId));
        if (!company) return res.status(400).json({ message: "Company not found" });
        companyId = company.id;
      }
      const created = await storage.createCustomApp({
        companyId, name, slug: `${slugify(name)}-${Math.random().toString(36).slice(2, 6)}`,
        description: String(req.body?.description || ""), icon: "AppWindow", prompt: String(req.body?.description || ""),
        agentIds: [], workflowIds: [], pageIds: [], accessibleTo: [], status: "active", createdBy: v.userId,
      } as any);
      await ensureInitialCheckpoint(created, v.userId);
      res.json(created);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Everything the studio screen needs.
  app.get("/api/app-studio/apps/:id", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const { appRow, v } = ctx;
      await ensureInitialCheckpoint(appRow, v.userId);
      const [state, latest, checkpoints, messages] = await Promise.all([
        getState(appRow.id),
        latestCheckpoint(appRow.id),
        q(`SELECT number, title, summary, restored_from AS "restoredFrom", created_at AS "createdAt" FROM app_checkpoints WHERE app_id = $1 ORDER BY number DESC`, [appRow.id]),
        q(`SELECT role, content, checkpoint_number AS "checkpointNumber", meta, created_at AS "createdAt" FROM app_builder_messages WHERE app_id = $1 ORDER BY created_at ASC LIMIT 200`, [appRow.id]),
      ]);
      const draft: Draft = latest.snapshot;
      let companyName: string | null = null;
      if (appRow.companyId) companyName = (await storage.getCompany(appRow.companyId))?.orgName ?? null;
      res.json({
        app: appRow,
        companyName,
        draft: { ...draft, pages: draft.pages.map((p) => ({ key: p.key, name: p.name, description: p.description })) },
        uses: await describeDraft(draft),
        current: latest.number,
        published: state?.published_checkpoint ?? null,
        pending: state?.pending_checkpoint ? { checkpoint: state.pending_checkpoint, requestedBy: state.pending_requested_by, mine: state.pending_requested_by === v.userId } : null,
        guardrails: guardrailsOf(state),
        checkpoints,
        messages,
        model: APP_BUILDER_MODEL,
        busy: runningTurns.has(appRow.id),
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Page definitions of one checkpoint, for the live preview.
  app.get("/api/app-studio/apps/:id/preview", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const n = req.query.checkpoint ? Number(req.query.checkpoint) : null;
      const cp = n ? await checkpointByNumber(ctx.appRow.id, n) : await latestCheckpoint(ctx.appRow.id);
      if (!cp) return res.status(404).json({ message: "Checkpoint not found" });
      const state = await getState(ctx.appRow.id);
      const pageMap = state?.page_map || {};
      const draft: Draft = cp.snapshot;
      res.json({
        checkpoint: cp.number,
        pages: draft.pages.map((p) => ({
          id: pageMap[p.key] ?? `draft-${p.key}`, key: p.key, name: p.name, slug: p.key, description: p.description ?? "",
          menuIcon: p.menuIcon ?? "FileText", content: p.content, eventBindings: p.eventBindings ?? [],
          pageType: "interface", publishStatus: "draft",
        })),
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Restore an older checkpoint by copying it into a new one.
  app.post("/api/app-studio/apps/:id/checkpoints/:n/restore", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      if (runningTurns.has(ctx.appRow.id)) return res.status(409).json({ message: "Claude is still working on this app. Try again when it finishes." });
      const n = Number(req.params.n);
      const cp = await checkpointByNumber(ctx.appRow.id, n);
      if (!cp) return res.status(404).json({ message: "Checkpoint not found" });
      const newN = await saveCheckpoint(ctx.appRow.id, ctx.appRow.companyId ?? null, cp.snapshot, `Restored checkpoint ${n}`, cp.title, ctx.v.userId, n);
      await q(
        `INSERT INTO app_builder_messages (app_id, company_id, role, content, checkpoint_number, created_by) VALUES ($1, $2, 'system', $3, $4, $5)`,
        [ctx.appRow.id, ctx.appRow.companyId ?? null, `Restored the app to checkpoint ${n}. Saved as checkpoint ${newN}; nothing was deleted.`, newN, ctx.v.userId],
      );
      await appendChangeLog(ctx.appRow.companyId ?? null, ctx.appRow.id, `- Checkpoint ${newN} (${new Date().toISOString().slice(0, 10)}): restored checkpoint ${n}`, ctx.v.userId);
      res.json({ checkpoint: newN });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Publish the latest checkpoint (or ask for approval when the guardrail is on).
  app.post("/api/app-studio/apps/:id/publish", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const latest = await latestCheckpoint(ctx.appRow.id);
      const n = req.body?.checkpoint ? Number(req.body.checkpoint) : latest.number;
      const guardrails = guardrailsOf(await getState(ctx.appRow.id));
      if (guardrails.publishNeedsApproval && !ctx.v.isSuperAdmin) {
        await q(
          `UPDATE app_builder_state SET pending_checkpoint = $2, pending_requested_by = $3, pending_requested_at = NOW() WHERE app_id = $1`,
          [ctx.appRow.id, n, ctx.v.userId],
        );
        return res.json({ status: "pending", checkpoint: n });
      }
      await publishCheckpoint(ctx.appRow, n, deps);
      await appendChangeLog(ctx.appRow.companyId ?? null, ctx.appRow.id, `- Published checkpoint ${n} (${new Date().toISOString().slice(0, 10)})`, ctx.v.userId);
      res.json({ status: "published", checkpoint: n });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // A second admin approves a pending publish.
  app.post("/api/app-studio/apps/:id/publish/approve", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const state = await getState(ctx.appRow.id);
      if (!state?.pending_checkpoint) return res.status(400).json({ message: "Nothing is waiting for approval" });
      if (state.pending_requested_by === ctx.v.userId) return res.status(403).json({ message: "Another admin has to approve your publish request" });
      const n = state.pending_checkpoint;
      await publishCheckpoint(ctx.appRow, n, deps);
      await appendChangeLog(ctx.appRow.companyId ?? null, ctx.appRow.id, `- Published checkpoint ${n} after approval (${new Date().toISOString().slice(0, 10)})`, ctx.v.userId);
      res.json({ status: "published", checkpoint: n });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.put("/api/app-studio/apps/:id/guardrails", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const b = req.body || {};
      const next: Guardrails = {
        confirmDeletes: b.confirmDeletes !== false,
        maskPersonalData: b.maskPersonalData !== false,
        reposReadOnly: b.reposReadOnly !== false,
        publishNeedsApproval: b.publishNeedsApproval === true,
        monthlyCostCapUsd: b.monthlyCostCapUsd === null || b.monthlyCostCapUsd === "" || b.monthlyCostCapUsd === undefined
          ? null : Math.max(0, Number(b.monthlyCostCapUsd) || 0),
      };
      await ensureState(ctx.appRow.id, ctx.appRow.companyId ?? null);
      await q(`UPDATE app_builder_state SET guardrails = $2, updated_at = NOW() WHERE app_id = $1`, [ctx.appRow.id, JSON.stringify(next)]);
      res.json(next);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Playbook ──
  app.get("/api/app-studio/apps/:id/playbook", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const docs = await playbookDocs(ctx.appRow.companyId ?? null, ctx.appRow.id);
      res.json({ data: docs, total: docs.length, page: 1, limit: docs.length, pages: 1 });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/app-studio/apps/:id/playbook", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const title = String(req.body?.title || "").trim();
      if (!title) return res.status(400).json({ message: "title is required" });
      const appScoped = req.body?.scope !== "company";
      const [row] = await q(
        `INSERT INTO playbook_docs (company_id, app_id, title, kind, body, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
        [ctx.appRow.companyId ?? null, appScoped ? ctx.appRow.id : null, title, String(req.body?.kind || "note"), String(req.body?.body || ""), ctx.v.userId],
      );
      res.json({ id: row.id });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  async function loadDoc(req: Request, res: Response) {
    const v = await viewer(req, deps);
    const [doc] = await q(`SELECT * FROM playbook_docs WHERE id = $1`, [req.params.docId]);
    if (!doc || !canAccess(v, doc.company_id ?? null)) {
      res.status(404).json({ message: "Document not found" });
      return null;
    }
    return { v, doc };
  }

  app.patch("/api/app-studio/playbook/:docId", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadDoc(req, res);
      if (!ctx) return;
      const title = req.body?.title !== undefined ? String(req.body.title).trim() : ctx.doc.title;
      const body = req.body?.body !== undefined ? String(req.body.body) : ctx.doc.body;
      const kind = req.body?.kind !== undefined ? String(req.body.kind) : ctx.doc.kind;
      await q(`UPDATE playbook_docs SET title = $2, body = $3, kind = $4, updated_by = $5, updated_at = NOW() WHERE id = $1`, [ctx.doc.id, title || ctx.doc.title, body, kind, ctx.v.userId]);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/app-studio/playbook/:docId", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadDoc(req, res);
      if (!ctx) return;
      await q(`DELETE FROM playbook_docs WHERE id = $1`, [ctx.doc.id]);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // ── Chat: one turn of Claude changing the app, streamed as server-sent events ──
  app.post("/api/app-studio/apps/:id/chat", requireAdmin, async (req, res) => {
    const ctx = await loadApp(req, res).catch((err) => {
      res.status(500).json({ message: err.message });
      return null;
    });
    if (!ctx) return;
    const { appRow, v } = ctx;
    const userMessage = String(req.body?.message || "").trim();
    if (!userMessage) return res.status(400).json({ message: "message is required" });
    if (runningTurns.has(appRow.id)) return res.status(409).json({ message: "Claude is already working on this app" });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    let closed = false;
    res.on("close", () => { closed = true; });
    const send = (event: object) => {
      if (closed) return;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
      (res as any).flush?.();
    };

    runningTurns.add(appRow.id);
    const companyId: string | null = appRow.companyId ?? null;
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const steps: string[] = [];
    let replyText = "";

    try {
      await ensureInitialCheckpoint(appRow, v.userId);
      const state = await getState(appRow.id);
      const guardrails = guardrailsOf(state);

      if (guardrails.monthlyCostCapUsd !== null) {
        const [spent] = await q(
          `SELECT COALESCE(SUM((meta->>'costUsd')::numeric), 0) AS total FROM app_builder_messages
           WHERE app_id = $1 AND role = 'assistant' AND created_at >= date_trunc('month', NOW())`,
          [appRow.id],
        );
        if (Number(spent.total) >= guardrails.monthlyCostCapUsd) {
          send({ type: "error", message: `This app has reached its monthly AI limit of $${guardrails.monthlyCostCapUsd}. Raise it in Guardrails to continue.` });
          return;
        }
      }

      const latest = await latestCheckpoint(appRow.id);
      const draft: Draft = JSON.parse(JSON.stringify(latest.snapshot));
      const before = JSON.stringify(draft);
      const docs = await playbookDocs(companyId, appRow.id);
      const appAgents = (await describeDraft(draft)).agents;
      const mask = (t: string) => (guardrails.maskPersonalData ? maskPersonalData(t) : t);

      await q(
        `INSERT INTO app_builder_messages (app_id, company_id, role, content, created_by) VALUES ($1, $2, 'user', $3, $4)`,
        [appRow.id, companyId, userMessage, v.userId],
      );

      // Earlier turns as plain text (tool details are not replayed: the draft itself carries the state).
      const history = await q(
        `SELECT role, content FROM app_builder_messages WHERE app_id = $1 AND role IN ('user', 'assistant') ORDER BY created_at DESC LIMIT 21`,
        [appRow.id],
      );
      const messages: Anthropic.MessageParam[] = [];
      for (const m of history.reverse()) {
        const role = m.role as "user" | "assistant";
        const text = mask(String(m.content || "")) || "(empty)";
        if (messages.length === 0 && role !== "user") continue;
        const last = messages[messages.length - 1];
        if (last && last.role === role) last.content = `${last.content}\n\n${text}`;
        else messages.push({ role, content: text });
      }

      const turn: TurnCtx = { app: appRow, draft, guardrails, userId: v.userId, deps, changed: false };
      const client = createAnthropicClient(10 * 60_000);
      const system = systemPrompt(appRow, draft, guardrails, docs, deps, appAgents);

      for (let i = 0; i < 25; i++) {
        const stream = client.messages.stream({
          model: APP_BUILDER_MODEL,
          max_tokens: 32_000,
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          tools: TOOLS,
          messages,
        });
        stream.on("text", (delta) => {
          replyText += delta;
          send({ type: "text", text: delta });
        });
        const msg = await stream.finalMessage();
        usage.input += msg.usage.input_tokens ?? 0;
        usage.output += msg.usage.output_tokens ?? 0;
        usage.cacheRead += msg.usage.cache_read_input_tokens ?? 0;
        usage.cacheWrite += msg.usage.cache_creation_input_tokens ?? 0;
        messages.push({ role: "assistant", content: msg.content });

        if (msg.stop_reason === "refusal") {
          send({ type: "error", message: "Claude declined this request." });
          break;
        }
        if (msg.stop_reason !== "tool_use") break;

        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const block of msg.content) {
          if (block.type !== "tool_use") continue;
          const label = (STEP_LABELS[block.name] ?? (() => block.name))(block.input as any);
          send({ type: "step", label, status: "running" });
          let out: { result: any; isError?: boolean };
          try {
            out = await runTool(block.name, block.input, turn);
          } catch (err: any) {
            out = { result: `Tool failed: ${err.message}`, isError: true };
          }
          if (!out.isError && !["get_app", "list_building_blocks"].includes(block.name)) steps.push(label);
          send({ type: "step", label, status: out.isError ? "error" : "done" });
          results.push({
            type: "tool_result", tool_use_id: block.id, is_error: out.isError || undefined,
            content: typeof out.result === "string" ? out.result : JSON.stringify(out.result),
          });
        }
        messages.push({ role: "user", content: results });
        if (replyText && !replyText.endsWith("\n")) { replyText += "\n\n"; send({ type: "text", text: "\n\n" }); }
      }

      let checkpoint: number | null = null;
      if (turn.changed && JSON.stringify(draft) !== before) {
        const title = userMessage.length > 70 ? `${userMessage.slice(0, 67)}…` : userMessage;
        checkpoint = await saveCheckpoint(appRow.id, companyId, draft, title, replyText.trim(), v.userId);
        await appendChangeLog(companyId, appRow.id, `- Checkpoint ${checkpoint} (${new Date().toISOString().slice(0, 10)}): ${title}`, v.userId);
      }

      const cost = costUsd(usage);
      await q(
        `INSERT INTO app_builder_messages (app_id, company_id, role, content, checkpoint_number, meta, created_by) VALUES ($1, $2, 'assistant', $3, $4, $5, $6)`,
        [appRow.id, companyId, replyText.trim() || "(no reply)", checkpoint, JSON.stringify({ steps, usage, costUsd: cost, model: APP_BUILDER_MODEL }), v.userId],
      );
      if (companyId) await deps.deductCredits(companyId, cost, `App Builder chat: ${appRow.name}`);
      send({ type: "done", checkpoint, costUsd: cost });
    } catch (err: any) {
      const message = isAiQuotaError(err) ? AI_QUOTA_MESSAGE : `App Builder error: ${err?.message || err}`;
      await q(
        `INSERT INTO app_builder_messages (app_id, company_id, role, content, meta, created_by) VALUES ($1, $2, 'assistant', $3, $4, $5)`,
        [appRow.id, companyId, `(Error: ${message})`, JSON.stringify({ steps, usage, costUsd: costUsd(usage), error: true }), v.userId],
      ).catch(() => {});
      send({ type: "error", message });
    } finally {
      runningTurns.delete(appRow.id);
      if (!closed) res.end();
    }
  });
}
