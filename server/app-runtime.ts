// App runtime: how pages that Claude writes in App Studio run.
//
// An "html" page is a full HTML document (the app's shared head, styles, shell and scripts
// around the page's own HTML). The client shows it in a sandboxed iframe without
// allow-same-origin, so the page cannot reach the Zyphos session, cookies or API directly.
// Everything it does goes through window.zyphos (injected by the client, see
// client/src/components/app-frame.tsx), which posts messages to the parent page; the parent
// calls the routes below with the user's own session, and they check access every time.
//
// Data lives in app_records, one JSONB row per record, scoped to app + environment:
// "draft" for the studio preview (including Claude's sample data) and "live" for the
// published app, so trying things in the preview never touches live data.
import type { Express, Request, Response, NextFunction } from "express";
import { pool } from "./db";
import { storage } from "./storage";
import { callAgent } from "./orchestration-runner";
import { appAvailableTo, userMayUseApp, isCompanyAdmin } from "./app-access";
import { liveModel, normalizeModel, permsFor, assignedAppRoles, departmentOf, EMPTY_MODEL, type AccessModel, type Perms } from "./app-rbac";
import { sendAppEmail, runEmailRules, EmailRefused } from "./app-email";

export type SharedFile = "head.html" | "styles.css" | "shell.html" | "app.js";
export const SHARED_FILES: SharedFile[] = ["head.html", "styles.css", "shell.html", "app.js"];

type RuntimeDraft = {
  name: string;
  description: string;
  pages: Array<{ key: string; name: string; menuIcon?: string; kind?: string; html?: string; navHidden?: boolean }>;
  access?: any;
  emailRules?: any;
  shared?: Partial<Record<SharedFile, string>>;
  agentIds: string[];
  integrationIds?: string[];
};

type IntegrationResult = {
  request: { url: string; method: string };
  response: { status: number | string; body: any; error?: string };
  execution_time_ms: number;
};

type Deps = {
  requireAdmin: (req: Request, res: Response, next: NextFunction) => any;
  getSessionCompanyId: (req: Request) => Promise<string | null>;
  // Latest draft of an app (latest checkpoint), for the "draft" environment.
  latestDraft: (appId: string) => Promise<RuntimeDraft | null>;
  // Calls an integration with its stored credentials (routes.ts executeIntegration).
  executeIntegration: (integration: any, variables: Record<string, any>, payload?: Record<string, any>) => Promise<IntegrationResult>;
};

export const DEFAULT_HEAD = `<script src="https://cdn.tailwindcss.com"></script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">`;

const MAX_RECORD_BYTES = 100_000;
const MAX_LIST = 500;

async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    client.release();
  }
}

export async function runAppRuntimeMigration(): Promise<void> {
  await q(`
    CREATE TABLE IF NOT EXISTS app_records (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      app_id VARCHAR NOT NULL,
      company_id VARCHAR,
      env TEXT NOT NULL,
      collection TEXT NOT NULL,
      data JSONB NOT NULL DEFAULT '{}'::jsonb,
      reference BOOLEAN NOT NULL DEFAULT false,
      created_by VARCHAR,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )`);
  await q(`CREATE INDEX IF NOT EXISTS app_records_lookup ON app_records (app_id, env, collection, created_at DESC)`);
}

// ─── Composing a page document ───────────────────────────────────────────────

// JSON that is safe inside a <script> element.
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

// The whole document for one page. `<!--ZYPHOS_RUNTIME-->` is replaced on the client by
// the window.zyphos bridge, before any of the app's own scripts run.
export function composeDocument(draft: RuntimeDraft, pageKey: string): string {
  const page = draft.pages.find((p) => p.key === pageKey);
  if (!page) throw new Error(`No page ${pageKey}`);
  const shared = draft.shared ?? {};
  const app = {
    name: draft.name,
    description: draft.description,
    page: page.key,
    pages: draft.pages
      .filter((p) => p.kind === "html" && !p.navHidden)
      .map((p) => ({ key: p.key, name: p.name, icon: p.menuIcon ?? "" })),
  };
  const shell = shared["shell.html"] || "{{page}}";
  const body = shell.includes("{{page}}") ? shell.replace("{{page}}", () => page.html ?? "") : `${shell}\n${page.html ?? ""}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.name)} · ${escapeHtml(draft.name)}</title>
<script>window.ZYPHOS_APP = ${scriptJson(app)};</script>
<!--ZYPHOS_RUNTIME-->
${shared["head.html"] ?? DEFAULT_HEAD}
<style>${(shared["styles.css"] ?? "").replace(/<\/style/gi, "<\\/style")}</style>
${shared["app.js"] ? `<script>${shared["app.js"].replace(/<\/script/gi, "<\\/script")}</script>` : ""}
</head>
<body>
${body}
</body>
</html>`;
}

// ─── Records (used by the studio's tools too) ────────────────────────────────

function flatten(row: any) {
  return { ...(row.data || {}), id: row.id, _createdAt: row.created_at, _updatedAt: row.updated_at, _createdBy: row.created_by };
}

function cleanData(input: any): Record<string, any> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("A record must be an object");
  const { id, _createdAt, _updatedAt, _createdBy, ...rest } = input;
  if (JSON.stringify(rest).length > MAX_RECORD_BYTES) throw new Error("Record is too large (max 100 KB)");
  return rest;
}

function validCollection(name: string): string {
  const c = String(name || "").trim();
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(c)) throw new Error(`Invalid collection name "${c}" (letters, digits, _ or -, max 64)`);
  return c;
}

export async function seedRecords(appId: string, companyId: string | null, collection: string, records: any[], reference: boolean, replace: boolean, userId: string) {
  const c = validCollection(collection);
  if (!Array.isArray(records) || records.length > 300) throw new Error("records must be an array of at most 300 objects");
  const rows = records.map(cleanData);
  if (replace) await q(`DELETE FROM app_records WHERE app_id = $1 AND env = 'draft' AND collection = $2`, [appId, c]);
  for (const data of rows) {
    await q(
      `INSERT INTO app_records (app_id, company_id, env, collection, data, reference, created_by) VALUES ($1, $2, 'draft', $3, $4, $5, $6)`,
      [appId, companyId, c, JSON.stringify(data), reference, userId],
    );
  }
  return rows.length;
}

export async function collectionSummary(appId: string, env: "draft" | "live") {
  const rows = await q(
    `SELECT collection, COUNT(*)::int AS count, BOOL_OR(reference) AS reference,
            (ARRAY_AGG(data ORDER BY created_at DESC))[1] AS example
       FROM app_records WHERE app_id = $1 AND env = $2 GROUP BY collection ORDER BY collection`,
    [appId, env],
  );
  return rows.map((r) => ({ collection: r.collection, count: r.count, reference: r.reference, example: r.example }));
}

// ─── Routes the bridge calls ─────────────────────────────────────────────────

export function registerAppRuntimeRoutes(app: Express, deps: Deps) {
  const { requireAdmin } = deps;

  async function context(req: Request, res: Response) {
    const userId = (req.session as any).userId as string;
    const superAdmin = await storage.getUser(userId);
    const companyId = superAdmin ? null : await deps.getSessionCompanyId(req);
    const appRow = await storage.getCustomApp(String(req.params.appId));
    const env = String(req.params.env || "live");
    if (env !== "draft" && env !== "live") {
      res.status(400).json({ message: "env must be draft or live" });
      return null;
    }
    const owner = appRow ? (appRow.companyId ?? null) : null;
    // Draft (the App Studio preview): the app's builders only. Live: the owning company, or a
    // company the platform app is installed in, whose own data it then uses; employees who
    // aren't company admins also need the app assigned to them or their role.
    let allowed = false;
    let dataCompanyId: string | null = owner;
    if (appRow && superAdmin) allowed = true;
    else if (appRow && companyId && env === "draft") allowed = companyId === owner;
    else if (appRow && companyId && (await appAvailableTo(appRow as any, companyId))) {
      allowed = await userMayUseApp(userId, companyId, appRow.id);
      dataCompanyId = companyId;
    }
    if (!appRow || !allowed) {
      res.status(404).json({ message: "App not found" });
      return null;
    }
    // Roles and permissions inside the app (server/app-rbac.ts). Super-admins and company admins
    // have full access; in the preview a builder can "view as" one of the draft's roles.
    let model: AccessModel = EMPTY_MODEL;
    let full = true;
    let roles: string[] | null = null;
    const viewAs = env === "draft" && typeof req.query.as === "string" && req.query.as ? String(req.query.as) : null;
    if (env === "draft") {
      // The builder has full access; the draft (a large snapshot) is read only to view as a role.
      if (viewAs) {
        model = normalizeModel((await deps.latestDraft(appRow.id))?.access);
        full = false;
        roles = [viewAs];
      }
    } else {
      model = await liveModel(appRow.id, dataCompanyId);
      full = !model.roles.length || !!superAdmin || (!!companyId && (await isCompanyAdmin(userId)));
      if (!full && companyId) roles = await assignedAppRoles(userId, companyId, appRow.id);
    }
    const perms: Perms = permsFor(model, roles, full);
    let dept: string | null | undefined;
    const department = async () => {
      if (dept !== undefined) return dept;
      const email = superAdmin ? superAdmin.email : (await storage.getPlatformUser(userId))?.emailId ?? null;
      return (dept = await departmentOf(email, dataCompanyId));
    };
    return { userId, superAdmin, companyId, appRow, dataCompanyId, env: env as "draft" | "live", model, perms, department };
  }

  type Ctx = NonNullable<Awaited<ReturnType<typeof context>>>;
  class Denied extends Error {}
  /** SQL condition limiting records to what the user may reach ("own", "department", "all").
   *  Seeing (forView) also includes the collection's reference records (leave types, holidays …). */
  async function scopeSql(ctx: Ctx, scope: string, params: any[], forView = false): Promise<string> {
    if (scope === "all") return "";
    const ref = forView ? " OR reference" : "";
    params.push(ctx.userId);
    const own = `created_by = $${params.length}`;
    if (scope === "department") {
      const d = await ctx.department();
      if (d) {
        params.push(d);
        return ` AND (${own} OR owner_department = $${params.length}${ref})`;
      }
    }
    return ` AND (${own}${ref})`;
  }
  /** Changing or deleting never reaches further than seeing: "all" is capped at the view scope. */
  function reachScope(reach: string, view: string): string {
    if (reach !== "all") return reach;
    return view === "all" || view === "department" ? view : "own";
  }
  function deny(message: string): never {
    throw new Denied(message);
  }
  /** Fields of existing records that only some roles may change (an action's protected fields). */
  function checkProtected(ctx: Ctx, collection: string, fields: string[]) {
    for (const f of fields) {
      const guards = ctx.perms.protectedBy(collection, f);
      if (guards.length && !guards.some((a) => ctx.perms.can(a.key))) deny(`Your role can't change "${f}" (needs: ${guards.map((a) => a.name).join(" or ")}).`);
    }
  }

  /** The email address of the person using the app (preview emails go to them). */
  async function userEmail(ctx: Ctx): Promise<string | null> {
    if (ctx.superAdmin) return ctx.superAdmin.email ?? null;
    return (await storage.getPlatformUser(ctx.userId))?.emailId ?? null;
  }

  /** Email rules (server/app-email.ts) run after the response, so a slow mail server never
   *  holds up the page. */
  function afterChange(ctx: Ctx, event: "created" | "updated" | "deleted", collection: string, row: any, before?: any) {
    setImmediate(async () => {
      const draftRules = ctx.env === "draft" ? (await deps.latestDraft(ctx.appRow.id))?.emailRules : undefined;
      if (ctx.env === "draft" && !(Array.isArray(draftRules) && draftRules.length)) return;
      await runEmailRules({
        appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId, env: ctx.env, event, collection,
        record: { ...(row?.data ?? {}), id: row?.id }, before: before ?? null, createdBy: row?.created_by ?? null,
        actorUserId: ctx.userId, previewTo: ctx.env === "draft" ? await userEmail(ctx) : null, draftRules,
      });
    });
  }

  const handle = (fn: (req: Request, res: Response) => Promise<any>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err: any) {
      if (res.headersSent) return;
      if (err instanceof Denied) return res.status(403).json({ message: err.message });
      if (err instanceof EmailRefused) return res.status(400).json({ message: err.message });
      res.status(400).json({ message: err?.message || String(err) });
    }
  };

  // Who is using the app, and their employee record when there is one (identifiers masked).
  app.get("/api/app-runtime/:appId/:env/me", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const companyId = ctx.dataCompanyId;
    const company = companyId ? await storage.getCompany(companyId) : undefined;
    let user: any;
    if (ctx.superAdmin) {
      user = { id: ctx.userId, name: [ctx.superAdmin.firstName, ctx.superAdmin.lastName].filter(Boolean).join(" ") || "Admin", email: ctx.superAdmin.email, isAdmin: true };
    } else {
      const pu = await storage.getPlatformUser(ctx.userId);
      user = { id: ctx.userId, name: pu?.name ?? "", email: pu?.emailId ?? "", designation: pu?.designation ?? "", isAdmin: await isCompanyAdmin(ctx.userId) };
    }
    let employee: any = null;
    if (user.email && companyId) {
      const [e] = await q(
        `SELECT employee_id, first_name, last_name, email, phone, department, designation, employment_type, status,
                join_date, location, grade, avatar_url, pan, bank_account
           FROM employees WHERE LOWER(email) = LOWER($1) AND company_id = $2 LIMIT 1`,
        [user.email, companyId],
      );
      if (e) {
        const mask = (s: string | null) => (s ? `${"•".repeat(Math.max(0, s.length - 4))}${s.slice(-4)}` : null);
        employee = {
          employeeId: e.employee_id, firstName: e.first_name, lastName: e.last_name, email: e.email, phone: e.phone,
          department: e.department, designation: e.designation, employmentType: e.employment_type, status: e.status,
          joinDate: e.join_date, location: e.location, grade: e.grade, avatarUrl: e.avatar_url,
          panMasked: mask(e.pan), bankAccountMasked: mask(e.bank_account),
        };
      }
    }
    res.json({ user, employee, company: company ? { id: company.id, name: company.orgName, logoUrl: (company as any).companyLogoUrl ?? null } : null, env: ctx.env });
  }));

  // The user's roles and permissions in the app, for zyphos.access / zyphos.can() and page lists.
  app.get("/api/app-runtime/:appId/:env/access", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    let pages: string[];
    if (ctx.env === "draft") {
      pages = ((await deps.latestDraft(ctx.appRow.id))?.pages ?? []).map((p) => p.key).filter((k) => ctx.perms.canPage(k));
    } else {
      // Live pages are rules by page id; the app's frame works with page keys (App Studio's page_map).
      const [state] = await q(`SELECT page_map FROM app_builder_state WHERE app_id = $1`, [ctx.appRow.id]);
      const live = new Set((ctx.appRow.pageIds as string[]) ?? []);
      pages = Object.entries((state?.page_map ?? {}) as Record<string, string>)
        .filter(([, id]) => live.has(id) && ctx.perms.canPage(id)).map(([key]) => key);
    }
    res.json({ ...ctx.perms.summary(), appRoles: ctx.model.roles, pages });
  }));

  // List: ?limit=&order=asc|desc&mine=1&where={"status":"Pending"} (equality on fields)
  app.get("/api/app-runtime/:appId/:env/records/:collection", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const c = validCollection(String(req.params.collection));
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), MAX_LIST);
    const order = req.query.order === "asc" ? "ASC" : "DESC";
    const params: any[] = [ctx.appRow.id, ctx.env, c, ctx.dataCompanyId];
    const view = ctx.perms.data(c).view;
    if (view === "none") deny(`Your role can't see ${c}.`);
    let where = await scopeSql(ctx, view, params, true);
    if (req.query.where) {
      const filter = JSON.parse(String(req.query.where));
      if (filter && typeof filter === "object" && !Array.isArray(filter)) {
        params.push(JSON.stringify(filter));
        where += ` AND data @> $${params.length}::jsonb`;
      }
    }
    if (req.query.mine === "1" || req.query.mine === "true") {
      params.push(ctx.userId);
      where += ` AND created_by = $${params.length}`;
    }
    params.push(limit);
    const rows = await q(
      `SELECT * FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND company_id IS NOT DISTINCT FROM $4${where}
        ORDER BY created_at ${order} LIMIT $${params.length}`,
      params,
    );
    res.json(rows.map(flatten));
  }));

  app.get("/api/app-runtime/:appId/:env/records/:collection/:id", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const c = validCollection(String(req.params.collection));
    const view = ctx.perms.data(c).view;
    if (view === "none") deny(`Your role can't see ${c}.`);
    const params: any[] = [ctx.appRow.id, ctx.env, c, String(req.params.id), ctx.dataCompanyId];
    const scope = await scopeSql(ctx, view, params, true);
    const [row] = await q(
      `SELECT * FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $5${scope}`,
      params,
    );
    if (!row) return res.status(404).json({ message: "Record not found" });
    res.json(flatten(row));
  }));

  app.post("/api/app-runtime/:appId/:env/records/:collection", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const c = validCollection(String(req.params.collection));
    if (!ctx.perms.data(c).create) deny(`Your role can't add ${c}.`);
    const [row] = await q(
      `INSERT INTO app_records (app_id, company_id, env, collection, data, created_by, owner_department) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [ctx.appRow.id, ctx.dataCompanyId, ctx.env, c, JSON.stringify(cleanData(req.body)), ctx.userId, await ctx.department()],
    );
    res.json(flatten(row));
    afterChange(ctx, "created", c, row);
  }));

  // Update merges the given fields into the record.
  app.patch("/api/app-runtime/:appId/:env/records/:collection/:id", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const c = validCollection(String(req.params.collection));
    const edit = ctx.perms.data(c).edit;
    if (edit === "none") deny(`Your role can't change ${c}.`);
    const changes = cleanData(req.body);
    checkProtected(ctx, c, Object.keys(changes));
    const params: any[] = [ctx.appRow.id, ctx.env, c, String(req.params.id), JSON.stringify(changes), ctx.dataCompanyId];
    const scope = await scopeSql(ctx, reachScope(edit, ctx.perms.data(c).view), params);
    // The record before the change too, so rules can tell "changed to approved".
    const [row] = await q(
      `WITH old AS (SELECT data FROM app_records WHERE id = $4)
       UPDATE app_records SET data = data || $5::jsonb, updated_at = NOW()
        WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $6${scope}
        RETURNING app_records.*, (SELECT data FROM old) AS before_data`,
      params,
    );
    if (!row) return res.status(404).json({ message: "Record not found" });
    const { before_data, ...updated } = row;
    res.json(flatten(updated));
    afterChange(ctx, "updated", c, updated, before_data);
  }));

  app.delete("/api/app-runtime/:appId/:env/records/:collection/:id", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const c = validCollection(String(req.params.collection));
    const del = ctx.perms.data(c).delete;
    if (del === "none") deny(`Your role can't delete ${c}.`);
    const params: any[] = [ctx.appRow.id, ctx.env, c, String(req.params.id), ctx.dataCompanyId];
    const scope = await scopeSql(ctx, reachScope(del, ctx.perms.data(c).view), params);
    const rows = await q(
      `DELETE FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $5${scope} RETURNING *`,
      params,
    );
    res.json({ deleted: rows.length });
    if (rows[0]) afterChange(ctx, "deleted", c, rows[0]);
  }));

  // Run one of the app's own AI agents (only agents attached to the app, by id or name).
  app.post("/api/app-runtime/:appId/:env/agents/:agent/run", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const agentIds: string[] = ctx.env === "draft"
      ? (await deps.latestDraft(ctx.appRow.id))?.agentIds ?? []
      : (ctx.appRow.agentIds as string[]) ?? [];
    const wanted = String(req.params.agent);
    const agents = (await Promise.all(agentIds.map((id) => storage.getAiAgent(id)))).filter(Boolean) as any[];
    const agent = agents.find((a) => a.id === wanted || a.name === wanted || a.name.replace(/_Agent$/, "") === wanted);
    if (!agent) return res.status(404).json({ message: `This app has no agent "${wanted}"` });
    if (!ctx.perms.agentAllowed(agent.name)) deny(`Your role can't use ${agent.name.replace(/_Agent$/, "")}.`);
    const input = req.body?.input;
    const prompt = typeof input === "string" ? input : JSON.stringify(input ?? {});
    if (prompt.length > 50_000) return res.status(400).json({ message: "Input too large" });
    const { output, durationMs } = await callAgent(agent, prompt);
    res.json({ output, durationMs, agent: agent.name });
  }));

  // Send an email from a page (zyphos.email). Account, limits and allowed recipients come from
  // the app's email settings (server/app-email.ts); in the preview it goes to the builder only.
  app.post("/api/app-runtime/:appId/:env/email", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    if (!ctx.perms.emailAllowed()) deny("Your role can't send email from this app.");
    const b = req.body ?? {};
    const list = (v: any) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;]/) : []).map((x: any) => String(x).trim()).filter(Boolean);
    const data = b.data && typeof b.data === "object" ? b.data : {};
    const { fillTemplate } = await import("./app-email");
    const text = typeof b.text === "string" ? fillTemplate(b.text, data) : undefined;
    const html = typeof b.html === "string" ? fillTemplate(b.html, data, true) : undefined;
    if (!text && !html) throw new EmailRefused("An email needs text or html");
    if ((text?.length ?? 0) + (html?.length ?? 0) > 200_000) throw new EmailRefused("The email is too long");
    const { parseAttachments } = await import("./app-email");
    const attachments = parseAttachments(b.attachments);
    const result = await sendAppEmail({
      appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId, env: ctx.env, userId: ctx.userId,
      previewTo: ctx.env === "draft" ? await userEmail(ctx) : null,
      to: list(b.to), cc: list(b.cc), subject: fillTemplate(String(b.subject ?? ""), data), text, html, attachments,
    });
    res.json(result);
  }));

  // Call one of the app's integrations (zyphos.integration). The server adds the stored
  // credentials, which never reach the page. Variables fill the integration's {{placeholders}}.
  app.post("/api/app-runtime/:appId/:env/integrations/:integration/call", requireAdmin, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const ids: string[] = ctx.env === "draft"
      ? (await deps.latestDraft(ctx.appRow.id))?.integrationIds ?? []
      : ((ctx.appRow as any).integrationIds as string[]) ?? [];
    const wanted = String(req.params.integration);
    const list = (await Promise.all(ids.map((id) => storage.getIntegration(id)))).filter(Boolean) as any[];
    const integration = list.find((i) => i.id === wanted || i.name.toLowerCase() === wanted.toLowerCase());
    if (!integration) return res.status(404).json({ message: `This app has no integration "${wanted}"` });
    if (integration.status && integration.status !== "active") return res.status(400).json({ message: `${integration.name} is switched off` });
    // An app given to another company must not use its owner's credentials (their systems, their
    // account): only platform integrations and the using company's own ones may be called.
    if (integration.companyId && ctx.dataCompanyId && integration.companyId !== ctx.dataCompanyId)
      return res.status(403).json({ message: `${integration.name} belongs to the company that built this app, so it can't be used here. Ask your administrator to connect your own.` });
    if (!ctx.perms.integrationAllowed(integration)) deny(`Your role can't use ${integration.name}.`);
    // Values only fill placeholders: encoded, so they can't change where the call goes.
    const variables: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.body?.variables && typeof req.body.variables === "object" ? req.body.variables : {}).slice(0, 50)) {
      variables[k] = encodeURIComponent(String(v ?? "").slice(0, 2000));
    }
    const payload = req.body?.payload && typeof req.body.payload === "object" ? req.body.payload : undefined;
    if (payload && JSON.stringify(payload).length > 500_000) return res.status(400).json({ message: "Payload too large" });
    const result = await deps.executeIntegration(integration, variables, payload);
    await storage.createIntegrationLog({
      integrationId: integration.id, integrationName: integration.name,
      requestUrl: result.request.url, requestMethod: result.request.method,
      requestHeaders: (result.request as any).headers, requestPayload: (result.request as any).payload,
      responseStatus: typeof result.response.status === "number" ? result.response.status : null,
      responseBody: result.response.body, responseError: result.response.error || null,
      executionTimeMs: result.execution_time_ms, triggeredBy: ctx.userId,
    } as any).catch((e: any) => console.error("[app-runtime] integration log failed", e?.message));
    const status = typeof result.response.status === "number" ? result.response.status : 0;
    const body = JSON.stringify(result.response.body ?? null).length > 1_000_000 ? { _truncated: true } : result.response.body;
    res.json({ ok: status >= 200 && status < 300, status, body, error: result.response.error || null, durationMs: result.execution_time_ms });
  }));
}
