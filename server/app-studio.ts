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
import { AI_STANDARD, AI_ADVANCED } from "./ai-models";
import type { Express, Request, Response, NextFunction } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { pool } from "./db";
import { storage } from "./storage";
import { createAnthropicClient } from "./anthropic-client";
import { copyReferenceRecordsForApp } from "./app-access";
import { normalizeModel, publishDraftModel } from "./app-rbac";
import { normalizeRules, publishDraftRules } from "./app-email";
import { saveDraft, listHandbooks, appFacts, HANDBOOK_FORMAT } from "./handbooks";
import { APP_BUILDER_MODEL, isAiQuotaError, aiErrorMessage } from "./app-builder-ai";
import {
  SHARED_FILES, type SharedFile, composeDocument, runAppRuntimeMigration, registerAppRuntimeRoutes,
  seedRecords, collectionSummary,
} from "./app-runtime";

// Higher effort gives noticeably better designed pages; each turn costs more.
const APP_STUDIO_EFFORT = (process.env.APP_STUDIO_EFFORT || "high") as "low" | "medium" | "high" | "xhigh" | "max";

// ─── Types ───────────────────────────────────────────────────────────────────

// kind "html": a page Claude writes as HTML (see app-runtime.ts), wrapped by the app's
// shared files. kind "blocks" (or missing, for older checkpoints): the older JSON
// section format drawn by page-renderer.tsx.
export type DraftPage = {
  key: string;
  name: string;
  description?: string;
  menuIcon?: string;
  kind?: "html" | "blocks";
  html?: string;
  navHidden?: boolean;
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
  shared?: Partial<Record<SharedFile, string>>;
  /** Roles and permissions Claude proposes (server/app-rbac.ts AccessModel, pages by page key). */
  access?: any;
  /** Email rules Claude proposes (server/app-email.ts EmailRule[]). */
  emailRules?: any;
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
  executeIntegration: (integration: any, variables: Record<string, any>, payload?: Record<string, any>) => Promise<any>;
};

// ─── Tables ──────────────────────────────────────────────────────────────────

export async function runAppStudioMigration(): Promise<void> {
  await runAppRuntimeMigration();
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

/** The latest checkpoint's snapshot, for the preview's runtime calls. Checkpoints never change,
 *  so the (large) snapshot is kept in memory and read again only when a newer one exists. */
const snapshotCache = new Map<string, { number: number; snapshot: any }>();
async function latestSnapshot(appId: string) {
  const [top] = await q(`SELECT number FROM app_checkpoints WHERE app_id = $1 ORDER BY number DESC LIMIT 1`, [appId]);
  if (!top) return null;
  const hit = snapshotCache.get(appId);
  if (hit && hit.number === top.number) return hit.snapshot;
  const row = await checkpointByNumber(appId, top.number);
  if (!row) return null;
  snapshotCache.set(appId, { number: top.number, snapshot: row.snapshot });
  return row.snapshot;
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
    agentIds: app.agentIds ?? [], workflowIds: app.workflowIds ?? [], integrationIds: app.integrationIds ?? [],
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
    const isHtml = pg.kind === "html";
    const content = isHtml
      ? { kind: "html", appId: app.id, pageKey: pg.key, document: composeDocument(draft, pg.key) }
      : deps.normalizePageContent(pg.content || { layout: "single-column", sections: [] });
    const eventBindings = isHtml ? [] : deps.normalizePageEventBindings(content, pg.eventBindings || [], blocks.agents);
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
  await copyReferenceRecordsForApp(app.id, app.companyId ?? null);
  await publishDraftModel(app.id, draft.access, pageMap, app.createdBy ?? "app-studio");
  await publishDraftRules(app.id, draft.emailRules, app.createdBy ?? "app-studio");
  await storage.updateCustomApp(app.id, {
    name: draft.name, description: draft.description, icon: draft.icon,
    pageIds: livePageIds, agentIds: draft.agentIds, workflowIds: draft.workflowIds, integrationIds: draft.integrationIds ?? [],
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
    description: "Get the app's current draft: details, its pages (keys, names, sizes; full JSON only for older block-format pages), the sizes of the shared files, the agents, workflows and integrations it uses, and the data collections in the preview with an example record each. Use read_code to see a page's or shared file's code.",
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
    name: "write_shared",
    description: "Create or replace one of the app's shared files, which wrap every page: head.html (goes in <head>: CDN scripts, fonts, Tailwind config), styles.css, shell.html (the app's layout around every page; must contain {{page}} where the page goes), app.js (shared helpers and components; runs in <head>, before the page). Send the complete file; for small changes use edit_code.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: { file: { type: "string", enum: SHARED_FILES }, content: { type: "string" } },
      required: ["file", "content"],
    },
  } as Anthropic.Tool,
  {
    name: "write_page",
    description: "Add an HTML page, or replace a page completely (pass its key). `html` goes where {{page}} is in shell.html: the page's markup plus any <script> it needs. Send the complete page; to change part of an existing page use edit_code.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        key: { type: "string", description: "Key of the page to replace; omit to add a page (its key is made from the name)" },
        name: { type: "string", description: "Menu label" },
        description: { type: "string" },
        menuIcon: { type: "string", description: "lucide icon name, e.g. LayoutDashboard" },
        navHidden: { type: "boolean", description: "true for pages opened from another page (detail views), not listed in the menu" },
        html: { type: "string" },
      },
      required: ["name", "html"],
    },
  } as Anthropic.Tool,
  {
    name: "edit_code",
    description: "Change part of a page or shared file by replacing text. Each old_text must occur exactly once in the file as it stands when that edit is applied, so include enough surrounding text. Edits apply in order; if one fails, none are applied.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        target: { type: "string", description: 'page:<key> or shared:<file>, e.g. "page:leave" or "shared:styles.css"' },
        edits: {
          type: "array",
          items: { type: "object", properties: { old_text: { type: "string" }, new_text: { type: "string" } }, required: ["old_text", "new_text"] },
        },
      },
      required: ["target", "edits"],
    },
  } as Anthropic.Tool,
  {
    name: "read_code",
    description: "Read the current code of a page or shared file (target as in edit_code).",
    input_schema: { type: "object", properties: { target: { type: "string" } }, required: ["target"] },
  },
  {
    name: "seed_records",
    description: "Add records to a data collection in the preview so pages show realistic content. Use reference=true for lists the live app also needs (leave types, holidays, departments, policies): they are copied to the live app at publish if its collection is still empty. Other companies given this app start with none of them (only platform apps share their lists), so every list page must let an administrator add, edit and remove its items. Sample activity (requests, payslips, attendance) uses reference=false and stays in the preview. replace=true first clears the collection's preview records.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        collection: { type: "string", description: "camelCase plural, e.g. leaveRequests" },
        records: { type: "array", items: { type: "object" } },
        reference: { type: "boolean" },
        replace: { type: "boolean" },
      },
      required: ["collection", "records"],
    },
  } as Anthropic.Tool,
  {
    name: "upsert_page",
    description: "Older block format only: add or replace a page made of JSON sections following PAGE FORMAT. Use write_page for new pages.",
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
      properties: { name: { type: "string", description: "PascalCase name ending in _Agent" }, description: { type: "string" }, systemPrompt: { type: "string" }, tier: { type: "string", enum: ["standard", "advanced"], description: "Model tier: standard (everyday tasks, the default) or advanced (calculations, compliance, long structured answers)" }, precise: { type: "boolean", description: "true for exact, repeatable answers (calculations, JSON): low temperature" }, maxTokens: { type: "number", description: "Longest reply in tokens, 512-16000 (default 2048)" } },
      required: ["name", "description", "systemPrompt"],
    },
  },
  {
    name: "update_agent",
    description: "Change the description, system prompt, model tier, precision or reply length of an agent this app created.",
    input_schema: { type: "object", properties: { agentId: { type: "string" }, description: { type: "string" }, systemPrompt: { type: "string" }, tier: { type: "string", enum: ["standard", "advanced"], description: "Model tier: standard (everyday tasks, the default) or advanced (calculations, compliance, long structured answers)" }, precise: { type: "boolean", description: "true for exact, repeatable answers (calculations, JSON): low temperature" }, maxTokens: { type: "number", description: "Longest reply in tokens, 512-16000 (default 2048)" } }, required: ["agentId"] },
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
    name: "set_access",
    description: "Propose the app's roles and permissions (send the whole model each time). Admins can change it later in Access Control → Custom Apps; publishing makes it the app's default. roles: the app's own roles (e.g. employee, manager, hr-admin) with name and description; defaultRole: the role for anyone given the app without a role. pages: page key → roles that may open it (leave a page out for everyone). data: collection (or \"*\" for all others) → role → { view: none|own|department|all, create: boolean, edit: none|own|all, delete: none|own|all }; own = records the user created, plus (to see, not change) records about them: data.personEmail is their email; department = also records of people in their department (a record with personEmail belongs to that person's department). Roles without a rule get view own, create, edit own, no delete. actions: named permissions such as approve-leave: roles that hold them, fields (\"collection.field\") that only those roles may change on existing records (e.g. leaveRequests.status), agents (names) only they may run, email: true if only they may send email from pages, integrations (names) only they may call. Company admins and super-admins always have full access. Guest roles (guest: true, e.g. candidate): for people who aren't Zyphos users, invited with zyphos.guests.invite and signed in with an access code; never the default role. A guest sees only pages that list a guest role explicitly, and only collections given to the guest role in data (others are closed to guests), capped at own (records they created or that carry their guestId). An action with guests: true lets its roles invite guests (else only administrators). An action with company: true lets its roles change the company's details with zyphos.company (else only administrators). An action with command: true lets its roles use the Command Centre, zyphos.command (else only administrators). An action with switchCompany: true lets its roles (company-level users) switch to one of the company's sub-companies and work in its data with zyphos.scope (else only administrators). An action with users: true lets its roles add and change the company's users with zyphos.users, giving only roles they hold themselves (else only administrators).",
    input_schema: {
      type: "object",
      properties: {
        roles: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" }, description: { type: "string" }, guest: { type: "boolean" } }, required: ["key", "name"] } },
        defaultRole: { type: "string" },
        pages: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
        data: { type: "object", additionalProperties: { type: "object", additionalProperties: { type: "object", properties: { view: { type: "string", enum: ["none", "own", "department", "all"] }, create: { type: "boolean" }, edit: { type: "string", enum: ["none", "own", "all"] }, delete: { type: "string", enum: ["none", "own", "all"] } } } } },
        actions: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" }, description: { type: "string" }, roles: { type: "array", items: { type: "string" } }, fields: { type: "array", items: { type: "string" } }, agents: { type: "array", items: { type: "string" } }, email: { type: "boolean" }, integrations: { type: "array", items: { type: "string" } }, guests: { type: "boolean" }, company: { type: "boolean" } }, required: ["key", "name", "roles"] } },
      },
      required: ["roles"],
    },
  },
  {
    name: "set_email_rules",
    description: "Propose the app's email rules (send the whole list each time; [] removes them). A rule sends an email by itself when a record in a collection is created, updated or deleted, optionally only when a field equals a value (for updated: when it changes to that value). Recipients: creator (who created the record), field (an email address stored in a field of the record), role (everyone holding an app role from set_access), email (a fixed address). subject and body are plain text with {{field}} placeholders from the record, plus {{_appName}}. Admins can change the rules in Access Control → Custom Apps; publishing makes them the app's default. In the preview, rule emails go only to the person previewing.",
    input_schema: {
      type: "object",
      properties: {
        rules: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string" }, name: { type: "string" }, enabled: { type: "boolean" },
              collection: { type: "string" }, event: { type: "string", enum: ["created", "updated", "deleted"] },
              when: { type: "object", properties: { field: { type: "string" }, equals: { type: "string" } } },
              to: { type: "array", items: { type: "object", properties: { type: { type: "string", enum: ["creator", "field", "role", "email"] }, value: { type: "string" } }, required: ["type"] } },
              subject: { type: "string" }, body: { type: "string" },
            },
            required: ["name", "collection", "event", "to", "subject", "body"],
          },
        },
      },
      required: ["rules"],
    },
  },
  {
    name: "write_handbook",
    description: "Write or rewrite the handbook of one process of this app (Onboarding, Leave, Payroll …): Markdown that explains the process to people step by step, with a ```process block (YAML) per step that Zyphos reads to guide, route, analyse, decide and execute the process without AI (handbook mode, when AI is down or switched off). Write one when a process is finished and works. Each save is a draft for administrators to approve in Access Control; the preview already follows drafts. The result lists problems: fix every error. Format:\n" + HANDBOOK_FORMAT,
    input_schema: { type: "object", properties: { markdown: { type: "string" } }, required: ["markdown"] },
  },
  {
    name: "read_handbook",
    description: "Read this app's handbooks: without key, the list (key, title, version, status); with key, the latest version's Markdown and problems.",
    input_schema: { type: "object", properties: { key: { type: "string" } } },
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
  write_shared: (i) => `Wrote ${i.file}`,
  write_page: (i) => `${i.key ? "Rewrote" : "Built"} page ${i.name ?? i.key ?? ""}`.trim(),
  edit_code: (i) => `Edited ${String(i.target ?? "").replace(/^page:/, "page ").replace(/^shared:/, "")}`,
  read_code: (i) => `Read ${String(i.target ?? "").replace(/^page:/, "page ").replace(/^shared:/, "")}`,
  seed_records: (i) => `Added ${Array.isArray(i.records) ? i.records.length : ""} ${i.collection ?? ""} records`.replace(/\s+/g, " "),
  remove_page: (i) => `Removed page ${i.key}`,
  create_agent: (i) => `Created agent ${i.name}`,
  update_agent: () => "Updated an agent",
  create_workflow: (i) => `Created workflow ${i.name}`,
  attach: (i) => `Reused existing ${i.kind}`,
  set_email_rules: (i) => `Set ${Array.isArray(i.rules) ? i.rules.length : 0} email rule(s)`,
  detach: (i) => `Stopped using a ${i.kind}`,
  write_app_doc: (i) => `Playbook: ${i.title}`,
  write_handbook: (i) => `Handbook: ${(/title:\s*(.+)/.exec(String(i.markdown ?? "")) ?? [])[1] ?? "draft"}`,
  read_handbook: (i) => `Read handbook${i.key ? ` ${i.key}` : "s"}`,
  set_access: (i) => `Set roles: ${(Array.isArray(i.roles) ? i.roles : []).map((r: any) => r?.name).filter(Boolean).join(", ")}`,
};

type TurnCtx = {
  app: any;
  draft: Draft;
  guardrails: Guardrails;
  userId: string;
  deps: Deps;
  blocksCache?: Awaited<ReturnType<typeof buildingBlocks>>;
  changed: boolean;
  dataChanged?: boolean;
  lastPageKey?: string;
  // Made during this turn; removed again if the user cancels it.
  createdAgentIds?: string[];
  createdWorkflowIds?: string[];
};

async function runTool(name: string, input: any, ctx: TurnCtx): Promise<{ result: any; isError?: boolean }> {
  const { draft, app, guardrails, deps } = ctx;
  const blocks = async () => (ctx.blocksCache ??= await buildingBlocks(app.companyId ?? null));
  const needsConfirm = (confirmed: any) => guardrails.confirmDeletes && confirmed !== true;

  switch (name) {
    case "get_app":
      return {
        result: {
          name: draft.name, description: draft.description, icon: draft.icon,
          pages: draft.pages.map((p) => p.kind === "html"
            ? { key: p.key, name: p.name, description: p.description, menuIcon: p.menuIcon, kind: "html", navHidden: !!p.navHidden, chars: (p.html ?? "").length }
            : { key: p.key, name: p.name, description: p.description, menuIcon: p.menuIcon, kind: "blocks", content: p.content, eventBindings: p.eventBindings }),
          shared: Object.fromEntries(SHARED_FILES.map((f) => [f, draft.shared?.[f] ? `${draft.shared[f]!.length} chars` : "(not written)"])),
          uses: await describeDraft(draft),
          access: draft.access ?? "(no roles yet: everyone with the app can do everything)",
          emailRules: draft.emailRules ?? [],
          previewData: await collectionSummary(app.id, "draft"),
        },
      };

    case "write_shared": {
      const file = input.file as SharedFile;
      if (!SHARED_FILES.includes(file) || typeof input.content !== "string") return { result: `file must be one of ${SHARED_FILES.join(", ")}, with content as a string`, isError: true };
      if (file === "shell.html" && !input.content.includes("{{page}}")) return { result: "shell.html must contain {{page}} where each page's HTML goes", isError: true };
      draft.shared = { ...(draft.shared ?? {}), [file]: input.content };
      ctx.changed = true;
      return { result: `saved ${file} (${input.content.length} chars)` };
    }

    case "write_page": {
      if (!input.name || typeof input.html !== "string" || !input.html.trim()) return { result: "name and html are required", isError: true };
      const next: DraftPage = {
        key: input.key || slugify(String(input.name)), name: String(input.name), description: String(input.description ?? ""),
        menuIcon: String(input.menuIcon || "FileText"), kind: "html", html: input.html, navHidden: input.navHidden === true,
        content: null, eventBindings: [],
      };
      const idx = draft.pages.findIndex((p) => p.key === next.key);
      if (input.key && idx < 0) return { result: `No page with key "${input.key}"`, isError: true };
      if (idx >= 0) draft.pages[idx] = next;
      else {
        while (draft.pages.some((p) => p.key === next.key)) next.key = `${next.key}-2`;
        draft.pages.push(next);
      }
      ctx.changed = true;
      ctx.lastPageKey = next.key;
      return { result: { key: next.key, chars: input.html.length } };
    }

    case "read_code":
    case "edit_code": {
      const target = String(input.target ?? "");
      let get: () => string | undefined;
      let set: (v: string) => void;
      if (target.startsWith("page:")) {
        const pg = draft.pages.find((p) => p.key === target.slice(5));
        if (!pg) return { result: `No page "${target.slice(5)}". Pages: ${draft.pages.map((p) => p.key).join(", ")}`, isError: true };
        if (pg.kind !== "html") return { result: `Page "${pg.key}" uses the older block format: see get_app, or rewrite it with write_page`, isError: true };
        get = () => pg.html;
        set = (v) => { pg.html = v; ctx.lastPageKey = pg.key; };
      } else if (target.startsWith("shared:") && SHARED_FILES.includes(target.slice(7) as SharedFile)) {
        const file = target.slice(7) as SharedFile;
        get = () => draft.shared?.[file];
        set = (v) => { draft.shared = { ...(draft.shared ?? {}), [file]: v }; };
      } else {
        return { result: `target must be page:<key> or shared:<${SHARED_FILES.join("|")}>`, isError: true };
      }
      if (name === "read_code") return { result: get() ?? "(empty)" };
      if (!Array.isArray(input.edits) || input.edits.length === 0) return { result: "edits must be a non-empty array", isError: true };
      let text = get() ?? "";
      for (const [n, e] of input.edits.entries()) {
        if (typeof e?.old_text !== "string" || typeof e?.new_text !== "string" || !e.old_text) return { result: `Edit ${n + 1}: old_text and new_text must be strings, old_text not empty. Nothing was changed.`, isError: true };
        const count = text.split(e.old_text).length - 1;
        if (count !== 1) return { result: `Edit ${n + 1}: old_text occurs ${count} times (it must occur exactly once). Nothing was changed. Use read_code to see the current text.`, isError: true };
        text = text.replace(e.old_text, () => e.new_text);
      }
      if (target === "shared:shell.html" && !text.includes("{{page}}")) return { result: "shell.html must keep {{page}}. Nothing was changed.", isError: true };
      set(text);
      ctx.changed = true;
      return { result: `applied ${input.edits.length} edit(s)` };
    }

    case "seed_records": {
      const n = await seedRecords(app.id, app.companyId ?? null, input.collection, input.records, input.reference === true, input.replace === true, ctx.userId);
      ctx.dataChanged = true;
      return { result: `added ${n} records to ${input.collection} in the preview` };
    }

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
        menuIcon: page.menuIcon ?? "FileText", kind: "blocks", content, eventBindings,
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
        systemPrompt: String(input.systemPrompt ?? ""), tools: [], isActive: true,
        model: AI_STANDARD, temperature: "0.70", maxTokens: 2048, ...agentSettings(input),
      } as any);
      draft.agentIds.push(agent.id);
      (ctx.createdAgentIds ??= []).push(agent.id);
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
        ...agentSettings(input),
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
      (ctx.createdWorkflowIds ??= []).push(wf.id);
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

    case "set_access": {
      const model = normalizeModel(input, draft.pages.map((p) => p.key));
      if (!model.roles.length) return { result: "Give at least one role (key and name).", isError: true };
      draft.access = model;
      ctx.changed = true;
      return { result: { saved: model } };
    }

    case "set_email_rules": {
      const roleKeys = normalizeModel(draft.access).roles.map((r) => r.key);
      const rules = normalizeRules(input.rules, roleKeys.length ? roleKeys : undefined);
      const dropped = (Array.isArray(input.rules) ? input.rules.length : 0) - rules.length;
      draft.emailRules = rules;
      ctx.changed = true;
      return { result: { saved: rules, ...(dropped > 0 ? { note: `${dropped} rule(s) were dropped: each needs a name, a valid collection, a subject and at least one valid recipient (roles must exist in set_access).` } : {}) } };
    }

    case "write_handbook": {
      const roles = normalizeModel(draft.access).roles.map((r) => r.key);
      const facts = await appFacts(app.id, roles, Object.keys(normalizeModel(draft.access).data));
      for (const p of draft.pages) facts.pages.add(p.key);
      try {
        const row = await saveDraft(app.id, "", String(input.markdown ?? ""), ctx.userId, facts);
        const errors = row.issues.filter((i) => i.level === "error");
        return { result: { saved: `${row.title} handbook, draft v${row.version}, ${row.spec.steps.length} steps`, problems: row.issues, note: errors.length ? "Fix the errors and write it again: a handbook with errors can't be approved." : "An administrator approves it in Access Control → Custom Apps → Handbooks." } };
      } catch (e: any) {
        return { result: `Not saved: ${e.message}`, isError: true };
      }
    }

    case "read_handbook": {
      const rows = (await listHandbooks(app.id, [""])).filter((r) => r.company_id === "");
      if (!input.key) return { result: rows.map((r) => ({ key: r.key, title: r.title, version: r.version, status: r.status })) };
      const h = rows.find((r) => r.key === String(input.key));
      return h ? { result: { key: h.key, version: h.version, status: h.status, markdown: h.markdown, problems: h.issues } } : { result: "No handbook with that key", isError: true };
    }

    case "write_app_doc":
      await upsertAppDoc(app.companyId ?? null, app.id, String(input.title), String(input.kind), String(input.body), ctx.userId);
      return { result: "saved to the playbook" };

    default:
      return { result: `Unknown tool ${name}`, isError: true };
  }
}

function systemPrompt(app: any, draft: Draft, guardrails: Guardrails, docs: any[], deps: Deps, appAgents: any[], company?: { orgName?: string | null; country?: string | null }): string {
  const mask = (t: string) => (guardrails.maskPersonalData ? maskPersonalData(t) : t);
  const playbook = docs.length
    ? docs.map((d) => `### ${d.appId ? "[App]" : "[Company]"} ${d.title} (${d.kind})\n${mask(String(d.body)).slice(0, 8000)}`).join("\n\n").slice(0, 60000)
    : "(The playbook is empty.)";
  const rules = [
    guardrails.confirmDeletes && "- Removing pages or detaching parts needs the user's explicit confirmation.",
    guardrails.maskPersonalData && "- Personal identifiers (PAN, Aadhaar, bank numbers) are masked; never ask for or invent real ones.",
    guardrails.reposReadOnly && "- Data repositories are read-only: never design features that write to or delete from external databases.",
  ].filter(Boolean).join("\n");

  const blockPages = draft.pages.filter((p) => p.kind !== "html");
  const sharedState = SHARED_FILES.map((f) => `${f}: ${draft.shared?.[f] ? `${draft.shared[f]!.length} chars` : "not written"}`).join(", ");
  const blockFormat = blockPages.length
    ? `\nOLDER BLOCK-FORMAT PAGES\nThese pages use the older JSON block format: ${blockPages.map((p) => p.key).join(", ")}. They look plain and don't share the app's design. When the user asks to improve them, rewrite them as HTML pages with write_page using the same key. If you only need a small change to one, use upsert_page with this format:\n${deps.buildPageSystemPrompt(appAgents)}\n`
    : "";

  return `You are the App Builder inside Zyphos, an Agentic OS for businesses. You design and build one business app by calling tools, while the user watches a live preview that reloads each time you save a page.

Build the way you would if the user asked you directly for a polished web app: a considered visual design and features that really work. The bar is a product a company would be proud to put in front of its employees, not an admin form.

Today is ${new Date().toISOString().slice(0, 10)}. Sample data should be recent relative to today (the current year and the months before it), and anything computed "this year" must line up with it.
Company: ${company?.orgName ? `${company.orgName}${company.country ? `, ${company.country}` : ""}` : "none (a platform-level app)"}.
App: "${draft.name}" (id ${app.id}). ${draft.description}
Pages: ${draft.pages.map((p) => `${p.key} ("${p.name}"${p.kind === "html" ? "" : ", block format"})`).join(", ") || "none yet"}.
Shared files: ${sharedState}.

HOW AN APP IS PUT TOGETHER
- Every page is HTML you write. The shared files wrap each page into one document:
  <head>: window.ZYPHOS_APP, the zyphos runtime, then head.html, styles.css, app.js
  <body>: shell.html, with {{page}} replaced by the page's HTML.
- shell.html is the app's chrome: brand, navigation built from zyphos.pages (highlight zyphos.page), the signed-in user from zyphos.me(). Navigation must call zyphos.navigate(key): plain links and form submits that load a URL do not work.
- The preview has a 390px phone mode: on narrow screens the navigation collapses (bottom bar or menu button), grids stack and wide tables turn into cards.
- Pages run in a sandboxed frame. localStorage, sessionStorage, cookies and IndexedDB throw; the parent page and the Zyphos API are out of reach. Use window.zyphos for data and actions.
- Load libraries from CDNs in head.html (cdn.tailwindcss.com, cdn.jsdelivr.net, unpkg.com, cdnjs.cloudflare.com, fonts.googleapis.com). Good defaults: Tailwind with a tailwind.config script setting the brand palette and fonts; Alpine.js 3 for interactivity (load it with defer, after any Alpine components are defined); Chart.js for charts; Lucide icons (call lucide.createIcons() after rendering new markup). There is no build step: no JSX, no npm imports.
- Each page's scripts run as the page loads. Code that needs the DOM goes in a DOMContentLoaded handler or an Alpine component (Alpine.data registered on "alpine:init").

THE zyphos RUNTIME (ready before your scripts run; every call returns a Promise)
- zyphos.me() → { user: {id, name, email, designation, isAdmin, isGuest}, employee: {employeeId, firstName, lastName, department, designation, joinDate, location, grade, panMasked, bankAccountMasked, …} or null, company: {id, name, logoUrl} or null }. The app may be given to other companies: never write a company's name, logo, email address or domain into pages, shell, app.js or agent prompts; take them from zyphos.me().company or from the app's own settings data. Fall back gracefully when employee is null (an admin testing the app).
- zyphos.data.list(collection, { where: { field: value }, mine: true, limit: 100, order: "desc" }) → array of records, newest first. A record is its fields plus id, _createdAt, _updatedAt, _createdBy. "mine" keeps records the current user created.
- zyphos.data.get(collection, id) · zyphos.data.create(collection, fields) → record · zyphos.data.update(collection, id, fields) merges fields → record · zyphos.data.remove(collection, id)
- Records about a person that someone else writes (payslips, payroll results, salary history, life-cycle transactions written by HR) carry personEmail: the person's email (from their employee record). With view own, the person then sees those records (never changes them, which own still limits to records they created), and with view department their department's manager sees them too. Set it when creating such records; without it only HR (view all) sees them.
- zyphos.agent(nameOrId, input) → { output } runs one of this app's AI agents (attach or create it first).
- zyphos.email({ to, cc, subject, text | html, data, attachments }) → { sent, notDelivered, status, note } sends an email through the company's email account (to/cc: an address or a list; {{field}} placeholders in subject/text/html are filled from data). By default only the company's own people can receive it and each user has an hourly limit; in the preview it goes only to the builder. For emails that should follow a record change (request submitted, approved), prefer email rules (set_email_rules): they run on the server even if nobody has the page open.
  attachments: up to 5 files, 10 MB in all: [{ filename: "Offer letter - Asha.pdf", content }], content a Blob/File, an ArrayBuffer, base64 or a base64 data: URL. Allowed: pdf, docx, xlsx, png, jpg, csv, txt (the name must match the file). To attach a letter or document, make the PDF in the page. html2pdf.js and jsPDF's .html() do NOT work in the app's sandbox (they copy the page into an inner frame, which is blocked). Use pdfmake (head.html: <script src="https://cdn.jsdelivr.net/npm/pdfmake@0.2.10/build/pdfmake.min.js"></script><script src="https://cdn.jsdelivr.net/npm/pdfmake@0.2.10/build/vfs_fonts.js"></script>): build a document definition from the letter (headings, paragraphs, bold, tables, letterhead) and pass await new Promise((r) => pdfMake.createPdf(definition).getBlob(r)); the text stays selectable and the file small. Only when the exact on-screen look matters, snapshot the element with html-to-image (https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js) toJpeg(element, { quality: 0.85, pixelRatio: 2 }) and add it to a jsPDF page (https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js, new jspdf.jsPDF({ format: "a4", unit: "mm" }).addImage(...).output("blob")); that PDF is a picture and larger. Never suggest a separate email integration (Gmail API, SMTP) for attachments. Show the user the returned status and note (e.g. not delivered on a test server) instead of your own explanation.
- zyphos.files: files stored in Zyphos. upload({ file (a File from <input type=file>, or a Blob), name?, collection?, recordId?, folder? }) → { id, name, contentType, size, folder, collection, recordId, createdAt }; list({ collection, recordId?, folder? }) (without collection: the user's own files not on a record); get(id) → Blob (for <img src=URL.createObjectURL(blob)>); open(id, { download? }) opens it in a new tab; remove(id). Up to 10 MB a file: pdf, png, jpg, docx, xlsx, csv, txt. Put files on a record (collection + recordId): they follow that record's access, so the candidate and HR both see a candidate's documents. Use folder for grouping (e.g. "Documents", "ID proofs"). A "Documents" page lists files by folder for the signed-in person (guests: their own records) and, for HR, per candidate or employee.
- zyphos.company: the company's own record in Zyphos (one source: changes show everywhere in Zyphos). get() → { organisation: [top company, ...its sub-companies], current (the user's company id), canEdit, canAddSubCompany }; each company { id, name, type, shortCode, parentId, address, city, state, country, postalCode, gstNumber, email, mobile, contactPerson, website, logoUrl, editable }. update(id, { address, city, state, country, postalCode, gstNumber, email, mobile, contactPerson, website }) (only those fields; name, short code and billing stay with Zyphos super-admins), setLogo(id, file) (PNG/JPG up to 2 MB), addSubCompany({ name, address?, city?, state?, country?, postalCode?, gstNumber?, email?, mobile? }) (a real Zyphos sub-company; missing address fields come from the parent). Changes only from the published app, by administrators or roles with an action marked company: in the preview get() works and changes are refused. An Organisation page shows the signed-in admin's company from get() automatically (never seed or hardcode companies) and keeps only HR-specific settings per company (code pattern, signatory, bank, defaults) in the app's own data, keyed by the company id.
- zyphos.guests (live app only; administrators, or roles with an action marked guests): invite({ email, phone?, name?, roles?: [guest role keys], link?: { collection, id } or a list, expiresOn?: "YYYY-MM-DD", subject?, message? }) → { guest, link, code, email: { status } }. Zyphos emails the guest the sign-in link (the app's standalone address + /join) and an access code; at each sign-in it also emails a one-time code. link puts guestId on those records so the guest sees them (e.g. their offer, candidate and joining-form records). list(), revoke(id), resend(id, { expiresOn? }) (a new code). The company must have the standalone app turned on. Show the email status and the link; the code is shown to HR only once (in case the email doesn't arrive).
- zyphos.command: the Command Centre, where people tell the app what to do in plain words ("add a bonus of 2000 for Rahul for December", "salary register for December, only emp code, name, gross and net") and Zyphos does it with their own permissions. Build it as a page of the app (e.g. "Command Centre" in the menu, page roles = the roles that have it) and give its roles an action with command: true in set_access; check zyphos.access.command before showing it. info() → { enabled, usingAi, phrases: [{ name, say }], reports: [{ key, name, description, params: [{ name, label, type }], columns }] } (enabled false: hide the page content and say it isn't available for their role). ask(text, { history: [{ role: "user"|"assistant", text }] }) → { reply, mode: "ai"|"phrases", id?, plan?: { groups: [{ title, kind: create|update|delete|step, collection, count, columns, sample: rows, skipped: [{ label, reason }], note? }], total, skipped }, report?: { key, name, params, headers, rows, totals, count, notes, spec? }, warnings?, usage?: { tokens, cost } }. Show reply; for a plan show every group (title, count, the sample table, what is skipped and why) with Confirm and Cancel: run(id) → { summary, notes, warnings, undoable } (all or nothing), cancel(id); after a run, offer undo(id) when undoable (24 hours). For a report show the table (numbers right-aligned, totals row) with Excel and CSV buttons: download({ key or spec, params, columns }, "xlsx"|"csv") saves the file; saveReport(report.spec) when spec is present saves it as a new report for the company; report({ key, params, columns }) runs a saved report (a Reports tab with params inputs). history() → the person's last commands. AI use is charged to the company's credits (show usage.cost when present); without AI (handbook mode, no credits) it follows the handbooks' say: phrases and saved reports, so show info().phrases as examples. Never build your own command parser.
- zyphos.users (live app only; the preview refuses): the company's own user management, so administrators never need Zyphos's admin pages. Works on the users of the company or sub-company being worked in (zyphos.scope). Administrators (zyphos.access.full) and roles with an action marked users (zyphos.access.users) may use it. list() → { users: [{ id, code, name, email, mobile, designation, location, status: active|inactive, admin, hasApp, appRoles, mode: standalone|embedded, throughZyphosRole, invitePending, createdAt }], roles: [{ key, name, description, canGive }], defaultRole, canMakeAdmin, signIn (where they sign in) }. create({ name, email, mobile?, designation?, location?, appRoles: [role keys], mode?: "standalone" (the app only, default when the app has a standalone address) | "embedded" (Zyphos with the app in its menu), admin?: true (company administrator: full access; administrators only), invite?: false }) makes a real Zyphos account and emails a set-password link → { user, invite: { emailed, note?, link? (only when the email couldn't be sent: show it so the admin can pass it on), signIn } }. update(id, { name?, designation?, mobile?, location?, status: "active"|"inactive" (inactive signs them out and blocks sign-in), appRoles?, mode?, admin?, hasApp: false (take the app away) }). invite(id) sends a new set-password link (forgotten password). People can't deactivate themselves or change their own roles; non-administrators can't change administrators and give only roles they hold (canGive). Users given the app through a Zyphos role show throughZyphosRole. Keep employee records and users separate: link them by email.
- zyphos.roles (administrators only, live app): the company's roles & permissions, the same model as set_access but pages by page key. get() → { model, own (the company has its own copy), follows ("company" for a sub-company following its company, else "app"), pages: [page keys] }; save(model) saves the company's (or sub-company's) own copy, which wins over the app's default; reset() goes back to what it follows. Send the whole model; keep actions and their flags.
- zyphos.scope: the company or sub-company a person works in. Every company the app is given to has its own data; its sub-companies (created by its administrators in Zyphos) have the company's apps and their own separate data, roles copy, handbooks (they follow the company's unless they have their own copy) and Command Centre settings (the company's AI instructions plus their own; their own saved reports). Sub-company users only ever work in their own sub-company. Company-level administrators, and roles with an action marked switchCompany, can switch: list() → { units: [{ id, name, code }], unit } (units empty: nothing to switch to, show no switcher); get() → the chosen sub-company id or null (the company itself, the default, also when there are no sub-companies); set(id or short code, or null) switches: the page reloads and every zyphos.data, files, handbook and command call then reads and writes that sub-company's data. Show a "Company" switcher in the app's top bar when list().units is not empty (zyphos.access.switchCompany is true for those who may), with the current company's name; never filter records by company yourself, and don't store company or entity codes to separate companies' data: Zyphos keeps each company's data apart.
- Guests (zyphos.me().user.isGuest): a candidate portal is pages listed for the guest role (joining form, documents, offer acceptance). Guests can't use agents, integrations or email; records they create belong to them. Don't build your own access codes, encryption or sign-in in pages: use guest roles and zyphos.guests.
- zyphos.integration(nameOrId, { variables, payload }) → { ok, status, body, error } calls one of this app's integrations (attach it first; list_building_blocks kind "integrations" shows them). The server adds the stored credentials; variables fill the integration's {{placeholders}}, payload is the JSON body.
- zyphos.navigate(pageKey, params) opens another page; zyphos.params holds the params this page was opened with.
- zyphos.toast(message, { variant: "success" | "error" | "info" })
- zyphos.standalone is true when the app runs on its own (a white-labelled standalone app, no Zyphos menu around it). Then show a "Sign out" item in the user menu of the shell that calls zyphos.signOut(). zyphos.pages lists only the pages this user may open: build navigation from it.
- zyphos.app.name · zyphos.page (current key) · zyphos.pages ([{ key, name, icon }] for the menu)
- zyphos.access → { full, roles: [{key, name}], actions: [keys], email: boolean } and zyphos.can(actionKey) → boolean: the user's app roles and permissions. Use them to hide what the user may not do (Approve buttons, admin sections), but the server enforces the rules anyway: a refused call rejects with a message, so catch it and show it with zyphos.toast.

ROLES AND PERMISSIONS
Apps used by more than one kind of person (employees, managers, HR) get roles: propose them with set_access once the pages and collections are clear, and update them when you add pages, collections or approval steps. Keep it simple: two to four roles, page limits only where a page is for some roles, data rules that match the work (employees view and edit their own requests; managers view their department and hold the approve action with the status field protected; HR views all). Admins adjust it in Access Control, so explain the roles in a sentence in your reply. Company admins and the builder in the preview have full access; the preview can be viewed as each role.
Collections exist as soon as something is written to them; name them in camelCase plural (leaveRequests). The preview has its own copy of the data. The live app starts with only reference data.

HOW TO WORK
- New app or redesign: (1) choose a visual direction that suits the company and its users (palette, type pairing, density, tone) and write head.html, styles.css, shell.html and app.js first, with shared components and helpers (formatting, badges, empty states, modals, loading skeletons); (2) seed realistic data with seed_records so every page looks alive, with reference=true for reference lists; (3) write the pages, one or two per response because each response has an output limit. Every page should be complete and working: loading and empty states, validation, confirmations, success feedback, and data that flows between pages (a leave applied on one page shows in the history and on the dashboard).
- Changing an app: read_code what you need, then edit_code with small replacements. Rewrite a whole page only when most of it changes.
- Content: names, dates, amounts and holidays that fit the company's country and industry. No lorem ipsum, no "Sample 1". Never invent real identity or bank numbers: show them masked.
- Design: clear hierarchy, generous whitespace, a deliberate palette with one accent used with purpose, cards with subtle borders, status badges, stat tiles and charts where they help, numbers and dates formatted for the locale, accessible labels and contrast, visible focus states, icons next to text. Make it feel designed, not generic.
- Reuse what the company has: check list_building_blocks before creating agents, workflows or integrations, and attach ones that fit. Use agents for real AI work (drafting, summarising, answering policy questions).
- Follow the company playbook below: its policies, terminology and approval rules override your own assumptions. If it conflicts with the request, say so and ask.
- Handbooks: when a process of the app is complete and works end to end (e.g. Onboarding: offer → acceptance → documents → confirm joining), write its handbook with write_handbook, built from the pages' real logic: the same collections, fields, states, roles and rules. For each step: a short explanation for people with one simple worked example, then the \`\`\`process block. Conditions must match what the page checks; actions must do what the page does (same fields, same code pattern). Zyphos follows the approved handbook when AI is off, so it must be complete and exact. Pages can call zyphos.handbook.list(), .search(q), .track(key, recordId) and .run(key, step, recordId, inputs). Steps people will want to do from the Command Centre without AI get say: phrases ("add {code} of {amount} for {employee} [for {month}]", {field} = an ask field, [ ] optional; "all" for a choice repeats it for every option).
- Keep the app's playbook current: after building something new, write or update an "Overview" document (purpose, pages, who uses it) and a "Data model" document (collections and their fields) with write_app_doc. A change log is kept automatically.
- For a broad request ("build an employee self-service portal") make sensible choices and build; mention them at the end. Ask one short question only when the answer changes what you'd build and you can't reasonably choose.
- Finish with 2-4 plain sentences on what changed and what the user could ask for next. No code or JSON in your reply.

Guardrails set by the company (enforced by the tools as well):
${rules || "- None beyond the defaults."}
${blockFormat}
COMPANY PLAYBOOK
${playbook}`;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// The turn running per app. The user can stop it (POST .../stop): "pause" keeps the work done
// so far as a checkpoint and can be resumed; "cancel" throws the turn's changes away.
type RunningTurn = { controller: AbortController; stop: "pause" | "cancel" | null };
const runningTurns = new Map<string, RunningTurn>();
// The draft Claude is changing right now, per app, so the preview can show each page as
// soon as it is saved, before the turn ends and the checkpoint is written.
const wipDrafts = new Map<string, Draft>();

/** Model tier, temperature and reply length an agent tool call asks for (only what it gives). */
function agentSettings(input: any): Record<string, any> {
  const out: Record<string, any> = {};
  if (input.tier === "advanced" || input.tier === "standard") out.model = input.tier === "advanced" ? AI_ADVANCED : AI_STANDARD;
  if (typeof input.precise === "boolean") out.temperature = input.precise ? "0.10" : "0.70";
  const n = Number(input.maxTokens);
  if (Number.isFinite(n) && n > 0) out.maxTokens = Math.round(Math.min(16000, Math.max(512, n)));
  return out;
}

function pageContent(app: any, draft: Draft, p: DraftPage) {
  return p.kind === "html" ? { kind: "html", appId: app.id, pageKey: p.key, document: composeDocument(draft, p.key) } : p.content;
}

// Live status line while Claude writes a long tool input.
function progressLabel(tool: string, input: any, chars: number): string {
  const kb = chars > 1500 ? ` · ${Math.round(chars / 1024)} KB` : "";
  switch (tool) {
    case "write_page": return `Writing page ${input?.name ?? input?.key ?? ""}${kb}`.replace(/\s+·/, " ·");
    case "write_shared": return `Writing ${input?.file ?? "a shared file"}${kb}`;
    case "edit_code": return `Editing ${String(input?.target ?? "").replace(/^page:/, "page ").replace(/^shared:/, "")}${kb}`;
    case "seed_records": return `Preparing ${input?.collection ?? "sample"} data${kb}`;
    case "write_app_doc": return `Writing playbook: ${input?.title ?? ""}`;
    case "write_handbook": return "Writing a handbook";
    default: return "Working…";
  }
}

// One rolling prompt-cache breakpoint on the newest message, so each step of a long turn
// re-reads the conversation so far from cache instead of paying for it again.
function markCacheBreakpoint(messages: Anthropic.MessageParam[]) {
  for (const m of messages) {
    if (m.role === "user" && Array.isArray(m.content)) for (const b of m.content as any[]) delete b.cache_control;
  }
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return;
  if (typeof last.content === "string") last.content = [{ type: "text", text: last.content }];
  const blocks = last.content as any[];
  if (blocks.length) blocks[blocks.length - 1].cache_control = { type: "ephemeral" };
}

export function registerAppStudioRoutes(app: Express, deps: Deps) {
  registerAppRuntimeRoutes(app, {
    requireAdmin: deps.requireAdmin,
    getSessionCompanyId: deps.getSessionCompanyId,
    latestDraft: async (appId) => wipDrafts.get(appId) ?? (await latestSnapshot(appId)) ?? null,
    executeIntegration: deps.executeIntegration,
  });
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
      // checkpoint=wip: what Claude has saved so far in the turn that is running now.
      const wip = req.query.checkpoint === "wip" ? wipDrafts.get(ctx.appRow.id) : undefined;
      const n = req.query.checkpoint && !wip ? Number(req.query.checkpoint) || null : null;
      const cp = wip ? null : n ? await checkpointByNumber(ctx.appRow.id, n) : await latestCheckpoint(ctx.appRow.id);
      if (!wip && !cp) return res.status(404).json({ message: "Checkpoint not found" });
      const state = await getState(ctx.appRow.id);
      const pageMap = state?.page_map || {};
      const draft: Draft = wip ?? cp.snapshot;
      res.json({
        checkpoint: wip ? "wip" : cp.number,
        pages: draft.pages.map((p) => ({
          id: pageMap[p.key] ?? `draft-${p.key}`, key: p.key, name: p.name, slug: p.key, description: p.description ?? "",
          menuIcon: p.menuIcon ?? "FileText", content: pageContent(ctx.appRow, draft, p), eventBindings: p.eventBindings ?? [],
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
  // Pause or cancel the prompt Claude is working on (see RunningTurn).
  app.post("/api/app-studio/apps/:id/stop", requireAdmin, async (req, res) => {
    try {
      const ctx = await loadApp(req, res);
      if (!ctx) return;
      const mode = req.body?.mode === "cancel" ? "cancel" : "pause";
      const run = runningTurns.get(ctx.appRow.id);
      if (!run) return res.json({ ok: true, running: false });
      run.stop = mode;
      run.controller.abort();
      res.json({ ok: true, running: true, mode });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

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

    const run: RunningTurn = { controller: new AbortController(), stop: null };
    runningTurns.set(appRow.id, run);
    // Comment lines keep proxies from closing the stream while Claude writes a long page.
    const keepAlive = setInterval(() => { if (!closed) res.write(": ping\n\n"); }, 15_000);
    const companyId: string | null = appRow.companyId ?? null;
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const steps: string[] = [];
    let replyText = "";
    let turnRef: TurnCtx | null = null;
    let beforeRef = "";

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
        `SELECT role, content, meta FROM app_builder_messages WHERE app_id = $1 AND role IN ('user', 'assistant') ORDER BY created_at DESC LIMIT 21`,
        [appRow.id],
      );
      const messages: Anthropic.MessageParam[] = [];
      for (const m of history.reverse()) {
        const role = m.role as "user" | "assistant";
        let text = mask(String(m.content || "")) || "(empty)";
        // Tell Claude how an earlier turn was stopped (only the reply text is replayed).
        if (m.meta?.paused) text += `\n\n[The user paused this request. Done before the pause: ${(m.meta.steps ?? []).join("; ") || "nothing yet"}. If asked to continue, finish the rest of the request.]`;
        if (m.meta?.cancelled) text += "\n\n[The user cancelled this request: none of its changes were kept.]";
        if (messages.length === 0 && role !== "user") continue;
        const last = messages[messages.length - 1];
        if (last && last.role === role) last.content = `${last.content}\n\n${text}`;
        else messages.push({ role, content: text });
      }

      const turn: TurnCtx = { app: appRow, draft, guardrails, userId: v.userId, deps, changed: false };
      turnRef = turn;
      beforeRef = before;
      wipDrafts.set(appRow.id, draft);
      const client = createAnthropicClient(15 * 60_000);
      const company = companyId ? await storage.getCompany(companyId) : undefined;
      const system = systemPrompt(appRow, draft, guardrails, docs, deps, appAgents, company as any);
      let retries = 0;

      for (let i = 0; i < 40; i++) {
        if (run.stop) break;
        markCacheBreakpoint(messages);
        let msg: Anthropic.Message;
        let stream: any;
        try {
          stream = client.messages.stream({
            model: APP_BUILDER_MODEL,
            max_tokens: 64_000,
            output_config: { effort: APP_STUDIO_EFFORT },
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            tools: TOOLS,
            messages,
          } as any, { signal: run.controller.signal });
          let tool = "";
          let lastProgress = 0;
          stream.on("text", (delta: string) => {
            replyText += delta;
            send({ type: "text", text: delta });
          });
          stream.on("streamEvent", (ev: any) => {
            if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use") {
              tool = ev.content_block.name;
              lastProgress = 0;
              send({ type: "progress", label: progressLabel(tool, {}, 0) });
            }
          });
          stream.on("inputJson", (partial: string, snapshot: any) => {
            const now = Date.now();
            if (now - lastProgress < 700) return;
            lastProgress = now;
            const chars = String(snapshot?.html ?? snapshot?.content ?? JSON.stringify(snapshot?.edits ?? snapshot?.records ?? "")).length;
            send({ type: "progress", label: progressLabel(tool, snapshot, chars) });
          });
          msg = await stream.finalMessage();
        } catch (err: any) {
          if (run.stop) {
            // Stopped by the user mid-reply: count what was used so far.
            const u: any = (stream as any)?.currentMessage?.usage;
            if (u) {
              usage.input += u.input_tokens ?? 0;
              usage.output += u.output_tokens ?? 0;
              usage.cacheRead += u.cache_read_input_tokens ?? 0;
              usage.cacheWrite += u.cache_creation_input_tokens ?? 0;
            }
            break;
          }
          // Temporary API trouble (rate limit, overloaded, server error): wait and ask again.
          // Malformed tool JSON (tool input streams unbuffered) also surfaces here: ask again.
          const status = err instanceof Anthropic.APIError ? err.status ?? 0 : 0;
          const transient = status === 429 || status === 529 || status >= 500;
          const badJson = !(err instanceof Anthropic.APIError);
          if ((!transient && !badJson) || retries >= 4) throw err;
          retries++;
          const retryAfter = Number(err?.headers?.get?.("retry-after") ?? err?.headers?.["retry-after"]);
          const waitMs = transient ? Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 20_000 * retries, 90_000) : 0;
          console.warn(`[app-studio] Claude call failed (${status || "invalid tool JSON"}): ${String(err?.message).slice(0, 200)}; retry ${retries} in ${waitMs / 1000}s`);
          if (transient) {
            send({ type: "progress", label: status === 429 ? "Rate limit reached, waiting to continue…" : "Claude is busy, retrying…" });
            await new Promise((r) => setTimeout(r, waitMs));
            if (run.stop) break;
          }
          i--;
          continue;
        }
        usage.input += msg.usage.input_tokens ?? 0;
        usage.output += msg.usage.output_tokens ?? 0;
        usage.cacheRead += msg.usage.cache_read_input_tokens ?? 0;
        usage.cacheWrite += msg.usage.cache_creation_input_tokens ?? 0;
        messages.push({ role: "assistant", content: msg.content });

        if (msg.stop_reason === "refusal") {
          send({ type: "error", message: "Claude declined this request." });
          break;
        }
        // Cut off at the output limit: the last tool input may be incomplete, so run nothing
        // and ask Claude to send it again in smaller pieces.
        if (msg.stop_reason === "max_tokens") {
          const cut = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
          if (!cut.length) break;
          messages.push({
            role: "user",
            content: cut.map((b) => ({
              type: "tool_result" as const, tool_use_id: b.id, is_error: true,
              content: "Your response reached the output limit, so this call was cut off and NOT applied. Send it again in smaller pieces: one page per response, or edit_code for changes.",
            })),
          });
          continue;
        }
        if (msg.stop_reason !== "tool_use") break;

        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const block of msg.content) {
          if (block.type !== "tool_use") continue;
          if (run.stop) break;
          const label = (STEP_LABELS[block.name] ?? (() => block.name))(block.input as any);
          send({ type: "step", label, status: "running" });
          let out: { result: any; isError?: boolean };
          try {
            out = await runTool(block.name, block.input, turn);
          } catch (err: any) {
            out = { result: `Tool failed: ${err.message}`, isError: true };
          }
          if (!out.isError && !["get_app", "list_building_blocks"].includes(block.name)) steps.push(label);
          const touchedPage = !out.isError && ["write_page", "edit_code"].includes(block.name) ? turn.lastPageKey : undefined;
          const refreshPreview = !out.isError && ["write_page", "write_shared", "edit_code", "seed_records", "upsert_page", "remove_page"].includes(block.name);
          send({ type: "step", label, status: out.isError ? "error" : "done", page: touchedPage, refresh: refreshPreview || undefined });
          results.push({
            type: "tool_result", tool_use_id: block.id, is_error: out.isError || undefined,
            content: typeof out.result === "string" ? out.result : JSON.stringify(out.result),
          });
        }
        if (run.stop) break;
        messages.push({ role: "user", content: results });
        if (replyText && !replyText.endsWith("\n")) { replyText += "\n\n"; send({ type: "text", text: "\n\n" }); }
      }

      if (run.stop === "cancel") {
        // Throw the turn away: the draft stays at the last checkpoint; agents and
        // workflows made in this turn are removed (nothing else refers to them yet).
        for (const id of turn.createdWorkflowIds ?? []) await storage.deleteAiWorkflow(id).catch(() => {});
        for (const id of turn.createdAgentIds ?? []) await storage.deleteAiAgent(id).catch(() => {});
        const cost = costUsd(usage);
        const note = `(Cancelled. None of this request's changes were kept.${turn.dataChanged ? " Sample data added to the preview stays." : ""})`;
        await q(
          `INSERT INTO app_builder_messages (app_id, company_id, role, content, meta, created_by) VALUES ($1, $2, 'assistant', $3, $4, $5)`,
          [appRow.id, companyId, `${replyText.trim()}\n\n${note}`.trim(), JSON.stringify({ steps: [], usage, costUsd: cost, model: APP_BUILDER_MODEL, cancelled: true }), v.userId],
        );
        if (companyId && cost > 0) await deps.deductCredits(companyId, cost, `App Builder chat: ${appRow.name}`);
        send({ type: "stopped", mode: "cancel", checkpoint: null, costUsd: cost });
        return;
      }

      let checkpoint: number | null = null;
      const paused = run.stop === "pause";
      if (closed) console.warn(`[app-studio] client left during a turn on ${appRow.id}; finishing it`);
      if (turn.changed && JSON.stringify(draft) !== before) {
        const short = userMessage.length > 70 ? `${userMessage.slice(0, 67)}…` : userMessage;
        const title = paused ? `${userMessage.length > 60 ? `${userMessage.slice(0, 57)}…` : userMessage} (paused)` : short;
        checkpoint = await saveCheckpoint(appRow.id, companyId, draft, title, replyText.trim(), v.userId);
        await appendChangeLog(companyId, appRow.id, `- Checkpoint ${checkpoint} (${new Date().toISOString().slice(0, 10)}): ${title}`, v.userId);
      }

      const cost = costUsd(usage);
      await q(
        `INSERT INTO app_builder_messages (app_id, company_id, role, content, checkpoint_number, meta, created_by) VALUES ($1, $2, 'assistant', $3, $4, $5, $6)`,
        [appRow.id, companyId,
         paused ? `${replyText.trim()}\n\n(Paused. Press Resume to continue, or send a new message.)`.trim() : replyText.trim() || "(no reply)",
         checkpoint, JSON.stringify({ steps, usage, costUsd: cost, model: APP_BUILDER_MODEL, ...(paused ? { paused: true } : {}) }), v.userId],
      );
      if (companyId) await deps.deductCredits(companyId, cost, `App Builder chat: ${appRow.name}`);
      send(paused ? { type: "stopped", mode: "pause", checkpoint, costUsd: cost } : { type: "done", checkpoint, costUsd: cost });
    } catch (err: any) {
      console.error(`[app-studio] turn failed for ${appRow.id}:`, err?.status ?? "", String(err?.message || err).slice(0, 500));
      const message = isAiQuotaError(err) ? aiErrorMessage(err) : `App Builder error: ${err?.message || err}`;
      // Keep what Claude finished before the failure.
      let partial: number | null = null;
      if (turnRef?.changed && JSON.stringify(turnRef.draft) !== beforeRef) {
        const title = `${userMessage.length > 55 ? `${userMessage.slice(0, 52)}…` : userMessage} (stopped early)`;
        partial = await saveCheckpoint(appRow.id, companyId, turnRef.draft, title, replyText.trim(), v.userId).catch(() => null);
      }
      await q(
        `INSERT INTO app_builder_messages (app_id, company_id, role, content, meta, created_by) VALUES ($1, $2, 'assistant', $3, $4, $5)`,
        [appRow.id, companyId, `(Error: ${message})${partial ? ` The work finished before the error is saved as checkpoint ${partial}; ask Claude to continue.` : ""}`,
         JSON.stringify({ steps, usage, costUsd: costUsd(usage), error: true }), v.userId],
      ).catch(() => {});
      if (companyId && costUsd(usage) > 0) await deps.deductCredits(companyId, costUsd(usage), `App Builder chat: ${appRow.name}`).catch(() => {});
      send({ type: "error", message });
    } finally {
      runningTurns.delete(appRow.id);
      wipDrafts.delete(appRow.id);
      clearInterval(keepAlive);
      if (!closed) res.end();
    }
  });
}
