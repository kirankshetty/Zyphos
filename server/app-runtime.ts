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
import { appAvailableTo, userMayUseApp, isCompanyAdmin, copyReferenceRecordsToLive } from "./app-access";
import { parentCompanyOf } from "./company-tree";
import { cacheGet, cacheSet } from "./cache";
import { liveModel, normalizeModel, saveModel, deleteCompanyModel, getModels, permsFor, guestPerms, assignedAppRoles, departmentOf, EMPTY_MODEL, type AccessModel, type Perms } from "./app-rbac";
import { sendAppEmail, runEmailRules, EmailRefused, decodeFile } from "./app-email";
import { currentGuest, inviteGuest, listGuests, revokeGuest, guestById } from "./app-guests";
import { FILE_LIMITS, FILE_COLUMNS, storedBytes, deleteRecordFiles, storeFileContent, readFileContent, deleteFileById } from "./app-files";
import { organisationOf, companyProfile, mayEditCompany, updateCompanyDetails, setCompanyLogo, addSubCompany } from "./app-company";
import crypto from "node:crypto";
import { activeHandbooks, getMode, companyUnits, findUnit, handbookActive, aiDown, searchHandbooks, answerFromHandbooks, checkConditions, fill, compute, nextCode, logRun, recordRuns, markAiFailure, markAiSuccess, type CountFn, type Vars, type Step, type AskField, type HandbookRow } from "./handbooks";
import { registerAppCommandRoutes, type RuntimeKit } from "./app-command";
import { listUsers, createUser, updateUser, resendInvite, signInUrl, UsersForbidden, type UsersScope, type UserManager } from "./app-users";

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
  // Zyphos users, or a guest signed in to this very app (server/app-guests.ts).
  const runtimeAuth = (req: Request, res: Response, next: NextFunction) => {
    if ((req.session as any)?.userId) return requireAdmin(req, res, next);
    const g = (req.session as any)?.guest;
    if (g && g.appId === String(req.params.appId)) return next();
    return res.status(401).json({ message: "Unauthorized" });
  };

  /** A guest's context: live app only, their company's data, guest roles capped to their own records. */
  async function guestContext(req: Request, res: Response) {
    const appId = String(req.params.appId);
    const guest = await currentGuest(req, appId);
    const appRow = guest ? await storage.getCustomApp(appId) : undefined;
    if (!guest || !appRow || String(req.params.env) !== "live" || !(await appAvailableTo(appRow as any, guest.company_id))) {
      res.status(401).json({ message: "Your guest access has ended. Sign in again." });
      return null;
    }
    const model = await liveModel(appRow.id, guest.company_id);
    const perms = guestPerms(model, guest.app_roles ?? []);
    if (!perms) {
      res.status(403).json({ message: "This app has no guest access." });
      return null;
    }
    return {
      userId: `guest:${guest.id}` as string, superAdmin: undefined as Awaited<ReturnType<typeof storage.getUser>>, companyId: guest.company_id as string | null,
      appRow, dataCompanyId: guest.company_id as string | null, unit: null as string | null, canSwitch: false, env: "live" as "draft" | "live", model, perms,
      department: async () => null as string | null, email: async () => (guest.email ?? null) as string | null, guest,
    };
  }

  async function context(req: Request, res: Response) {
    if (!(req.session as any).userId && (req.session as any).guest) return guestContext(req, res);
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
    // Viewing the preview as a guest role shows what a guest gets.
    const asGuestRole = !!viewAs && model.roles.some((r) => r.key === viewAs && r.guest);
    let perms: Perms = (asGuestRole && guestPerms(model, [viewAs!])) || permsFor(model, roles, full);
    // Working in a sub-company (?unit=, by id or short code; zyphos.scope): a company's users whose
    // app role may switch (an action with switchCompany, or full access) then see and change only
    // that sub-company's data, under its roles copy, handbooks and settings. Sub-company users stay
    // in their own sub-company. The preview has one set of sample data, so it ignores it.
    const canSwitch = env === "live" && !!companyId && !superAdmin && dataCompanyId === companyId
      && perms.switchAllowed() && !(await parentCompanyOf(companyId));
    let unit: string | null = null;
    const ref = env === "live" && typeof req.query.unit === "string" ? req.query.unit : "";
    if (ref && ref !== dataCompanyId) {
      const u = await findUnit(companyId, ref);
      if (!u) {
        res.status(400).json({ message: "That isn't one of your company's sub-companies." });
        return null;
      }
      if (!canSwitch) {
        res.status(403).json({ message: "Your role in this app can't switch to a sub-company." });
        return null;
      }
      unit = dataCompanyId = u.id;
      model = await liveModel(appRow.id, u.id);
      if (!full && companyId) roles = (await assignedAppRoles(userId, u.id, appRow.id)) ?? roles;
      perms = permsFor(model, roles, full);
    }
    // A sub-company starts with the app's starting lists (leave types, holidays …) in its own data.
    if (env === "live" && dataCompanyId && (unit || (await parentCompanyOf(dataCompanyId)))) await starterLists(appRow.id, dataCompanyId);
    let mail: string | null | undefined;
    const email = async (): Promise<string | null> => {
      if (mail !== undefined) return mail;
      return (mail = superAdmin ? superAdmin.email ?? null : (await storage.getPlatformUser(userId))?.emailId ?? null);
    };
    let dept: string | null | undefined;
    const department = async () => {
      if (dept !== undefined) return dept;
      return (dept = await departmentOf(await email(), dataCompanyId));
    };
    return { userId, superAdmin, companyId, appRow, dataCompanyId, unit, canSwitch, env: env as "draft" | "live", model, perms, department, email, guest: null as any };
  }
  /** Copies the app's starting lists into a sub-company's empty collections, once in a while. */
  async function starterLists(appId: string, companyId: string) {
    const key = `appstarter:${appId}:${companyId}`;
    if (await cacheGet(key)) return;
    await copyReferenceRecordsToLive(appId, companyId).catch(() => {});
    await cacheSet(key, 1, 600_000);
  }

  type Ctx = NonNullable<Awaited<ReturnType<typeof context>>>;
  class Denied extends Error {}
  /** SQL condition limiting records to what the user may reach ("own", "department", "all").
   *  Seeing (forView) also includes the collection's reference records (leave types, holidays …)
   *  and the records about the user (data.personEmail is their email, e.g. a payslip HR wrote);
   *  "own" changes and deletes reach only records the user created. */
  async function scopeSql(ctx: Ctx, scope: string, params: any[], forView = false): Promise<string> {
    if (scope === "all") return "";
    const ref = forView ? " OR reference" : "";
    params.push(ctx.userId);
    let own = `created_by = $${params.length}`;
    if (ctx.guest) {
      // A guest's own records: theirs, and those an invite linked to them (data.guestId).
      params.push(ctx.guest.id);
      own = `(${own} OR data->>'guestId' = $${params.length})`;
    } else if (forView) {
      const mine = await ctx.email();
      if (mine) {
        params.push(mine.trim().toLowerCase());
        own = `(${own} OR LOWER(data->>'personEmail') = $${params.length})`;
      }
    }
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
  /** The department of the person a record is about (data.personEmail, looked up in the
   *  employees of the company being worked in); null when the data names nobody. */
  async function personDepartment(ctx: Ctx, data: Record<string, any>): Promise<string | null> {
    if (ctx.guest || typeof data.personEmail !== "string" || !data.personEmail.trim()) return null;
    return departmentOf(data.personEmail.trim(), ctx.dataCompanyId);
  }
  /** A new record belongs to the department of the person it is about, else of its creator. */
  async function ownerDepartment(ctx: Ctx, data: Record<string, any>): Promise<string | null> {
    return (await personDepartment(ctx, data)) ?? ctx.department();
  }
  /** Guests can't link records to guests (data.guestId is set by invites). */
  function guestSafe(ctx: Ctx, data: Record<string, any>) {
    if (ctx.guest) delete data.guestId;
    return data;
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
    if (ctx.guest) return ctx.guest.email ?? null;
    if (ctx.superAdmin) return ctx.superAdmin.email ?? null;
    return (await storage.getPlatformUser(ctx.userId))?.emailId ?? null;
  }

  /** Email rules (server/app-email.ts) run after the response, so a slow mail server never
   *  holds up the page. */
  function afterChange(ctx: Ctx, event: "created" | "updated" | "deleted", collection: string, row: any, before?: any) {
    // Runs after the response: an error here must never reach the process (it would crash it).
    setImmediate(() => {
      void (async () => {
        const draftRules = ctx.env === "draft" ? (await deps.latestDraft(ctx.appRow.id))?.emailRules : undefined;
        if (ctx.env === "draft" && !(Array.isArray(draftRules) && draftRules.length)) return;
        await runEmailRules({
          appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId, env: ctx.env, event, collection,
          record: { ...(row?.data ?? {}), id: row?.id }, before: before ?? null, createdBy: row?.created_by ?? null,
          actorUserId: ctx.userId, previewTo: ctx.env === "draft" ? await userEmail(ctx) : null, draftRules,
        });
      })().catch((err) => console.error(`[app-email] rules after a ${event} in ${collection} failed:`, err?.message));
    });
  }

  const handle = (fn: (req: Request, res: Response) => Promise<any>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err: any) {
      if (res.headersSent) return;
      if (err instanceof Denied || err instanceof UsersForbidden) return res.status(403).json({ message: err.message });
      if (err instanceof EmailRefused) return res.status(400).json({ message: err.message });
      res.status(400).json({ message: err?.message || String(err) });
    }
  };

  // Who is using the app, and their employee record when there is one (identifiers masked).
  app.get("/api/app-runtime/:appId/:env/me", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const companyId = ctx.dataCompanyId;
    const company = companyId ? await storage.getCompany(companyId) : undefined;
    let user: any;
    if (ctx.guest) {
      user = { id: ctx.userId, name: ctx.guest.name ?? "", email: ctx.guest.email, phone: ctx.guest.phone ?? null, isAdmin: false, isGuest: true };
    } else if (ctx.superAdmin) {
      user = { id: ctx.userId, name: [ctx.superAdmin.firstName, ctx.superAdmin.lastName].filter(Boolean).join(" ") || "Admin", email: ctx.superAdmin.email, isAdmin: true };
    } else {
      const pu = await storage.getPlatformUser(ctx.userId);
      user = { id: ctx.userId, name: pu?.name ?? "", email: pu?.emailId ?? "", designation: pu?.designation ?? "", isAdmin: await isCompanyAdmin(ctx.userId) };
    }
    let employee: any = null;
    if (user.email && companyId && !ctx.guest) {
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
  app.get("/api/app-runtime/:appId/:env/access", runtimeAuth, handle(async (req, res) => {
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
    // switchCompany: may this person switch to a sub-company (judged in their own company).
    res.json({ ...ctx.perms.summary(), switchCompany: !!ctx.canSwitch, unit: ctx.unit, appRoles: ctx.model.roles, pages });
  }));

  // List: ?limit=&order=asc|desc&mine=1&where={"status":"Pending"} (equality on fields)
  app.get("/api/app-runtime/:appId/:env/records/:collection", runtimeAuth, handle(async (req, res) => {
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

  app.get("/api/app-runtime/:appId/:env/records/:collection/:id", runtimeAuth, handle(async (req, res) => {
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

  app.post("/api/app-runtime/:appId/:env/records/:collection", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const c = validCollection(String(req.params.collection));
    if (!ctx.perms.data(c).create) deny(`Your role can't add ${c}.`);
    const data = guestSafe(ctx, cleanData(req.body));
    const [row] = await q(
      `INSERT INTO app_records (app_id, company_id, env, collection, data, created_by, owner_department) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [ctx.appRow.id, ctx.dataCompanyId, ctx.env, c, JSON.stringify(data), ctx.userId, await ownerDepartment(ctx, data)],
    );
    res.json(flatten(row));
    afterChange(ctx, "created", c, row);
  }));

  // Update merges the given fields into the record.
  app.patch("/api/app-runtime/:appId/:env/records/:collection/:id", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const c = validCollection(String(req.params.collection));
    const edit = ctx.perms.data(c).edit;
    if (edit === "none") deny(`Your role can't change ${c}.`);
    const changes = guestSafe(ctx, cleanData(req.body));
    checkProtected(ctx, c, Object.keys(changes));
    const params: any[] = [ctx.appRow.id, ctx.env, c, String(req.params.id), JSON.stringify(changes), ctx.dataCompanyId, await personDepartment(ctx, changes)];
    const scope = await scopeSql(ctx, reachScope(edit, ctx.perms.data(c).view), params);
    // The record before the change too, so rules can tell "changed to approved".
    // Naming the person it is about (personEmail) moves it to their department.
    const [row] = await q(
      `WITH old AS (SELECT data FROM app_records WHERE id = $4)
       UPDATE app_records SET data = data || $5::jsonb, owner_department = COALESCE($7, owner_department), updated_at = NOW()
        WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $6${scope}
        RETURNING app_records.*, (SELECT data FROM old) AS before_data`,
      params,
    );
    if (!row) return res.status(404).json({ message: "Record not found" });
    const { before_data, ...updated } = row;
    res.json(flatten(updated));
    afterChange(ctx, "updated", c, updated, before_data);
  }));

  app.delete("/api/app-runtime/:appId/:env/records/:collection/:id", runtimeAuth, handle(async (req, res) => {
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
    if (rows[0]) await deleteRecordFiles(ctx.appRow.id, ctx.dataCompanyId, ctx.env, c, rows[0].id);
    res.json({ deleted: rows.length });
    if (rows[0]) afterChange(ctx, "deleted", c, rows[0]);
  }));

  // Run one of the app's own AI agents (only agents attached to the app, by id or name).
  app.post("/api/app-runtime/:appId/:env/agents/:agent/run", runtimeAuth, handle(async (req, res) => {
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
    // Handbook mode (server/handbooks.ts): no AI, or AI failing in "auto": answer from the handbooks.
    const mode = await getMode(ctx.appRow.id, ctx.dataCompanyId, ctx.unit);
    const fromHandbooks = async () => {
      const books = await activeHandbooks(ctx.appRow.id, ctx.dataCompanyId, ctx.env, ctx.unit);
      return answerFromHandbooks(books.map((b) => ({ key: b.key, title: b.title, spec: b.spec })), prompt);
    };
    if (handbookActive(mode)) return res.json({ output: await fromHandbooks(), durationMs: 0, agent: agent.name, fallback: "handbook" });
    try {
      const { output, durationMs } = await callAgent(agent, prompt);
      markAiSuccess();
      res.json({ output, durationMs, agent: agent.name });
    } catch (err: any) {
      markAiFailure(err);
      if (mode === "auto") return res.json({ output: await fromHandbooks(), durationMs: 0, agent: agent.name, fallback: "handbook" });
      throw err;
    }
  }));

  // Send an email from a page (zyphos.email). Account, limits and allowed recipients come from
  // the app's email settings (server/app-email.ts); in the preview it goes to the builder only.
  app.post("/api/app-runtime/:appId/:env/email", runtimeAuth, handle(async (req, res) => {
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
  app.post("/api/app-runtime/:appId/:env/integrations/:integration/call", runtimeAuth, handle(async (req, res) => {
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

  // ─── Files (zyphos.files, server/app-files.ts) ─────────────────────────────

  /** Can this user see (view) or change (edit) this record? Files on a record follow it. */
  async function recordReach(ctx: Ctx, collection: string, recordId: string, mode: "view" | "edit"): Promise<boolean> {
    const perm = ctx.perms.data(collection);
    const scope = mode === "view" ? perm.view : reachScope(perm.edit, perm.view);
    if (scope === "none") return false;
    const params: any[] = [ctx.appRow.id, ctx.env, collection, recordId, ctx.dataCompanyId];
    const where = await scopeSql(ctx, scope, params, mode === "view");
    const rows = await q(
      `SELECT 1 FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $5${where}`, params);
    return rows.length > 0;
  }
  async function fileRow(ctx: Ctx, id: string, withContent = false) {
    const [f] = await q(
      `SELECT ${FILE_COLUMNS}${withContent ? `, content, storage_key AS "storageKey"` : ""} FROM app_files
        WHERE id = $1 AND app_id = $2 AND env = $3 AND company_id IS NOT DISTINCT FROM $4`,
      [id, ctx.appRow.id, ctx.env, ctx.dataCompanyId],
    );
    return f ?? null;
  }
  async function maySeeFile(ctx: Ctx, f: any) {
    if (f.recordId) return recordReach(ctx, f.collection, f.recordId, "view");
    return ctx.perms.full || f.uploadedBy === ctx.userId;
  }
  const cleanFolder = (v: unknown) => (v == null || v === "" ? null : String(v).replace(/[\r\n]/g, " ").trim().slice(0, 80) || null);

  // Upload: { name, content (base64 or data URL; the bridge converts a File/Blob), contentType?,
  // collection?, recordId?, folder? }. On a record: needs the right to change it, or to add
  // records to its collection and see it.
  app.post("/api/app-runtime/:appId/:env/files", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const b = req.body ?? {};
    const file = decodeFile({ name: b.name ?? b.filename, content: b.content, contentType: b.contentType });
    if (file.content.length > FILE_LIMITS.fileBytes) throw new EmailRefused(`${file.filename} is larger than ${FILE_LIMITS.fileBytes / 1024 / 1024} MB`);
    let collection: string | null = null, recordId: string | null = null;
    if (b.recordId || b.collection) {
      collection = validCollection(String(b.collection || ""));
      recordId = String(b.recordId || "");
      if (!recordId) throw new Error("recordId is needed with collection");
      const ok = (await recordReach(ctx, collection, recordId, "edit"))
        || (ctx.perms.data(collection).create && (await recordReach(ctx, collection, recordId, "view")));
      if (!ok) deny(`You can't add files to that ${collection} record.`);
    }
    if ((await storedBytes(ctx.appRow.id, ctx.dataCompanyId, ctx.env)) + file.content.length > FILE_LIMITS.appCompanyBytes)
      throw new Error("This app has no file space left for your company. Ask your administrator.");
    const id = crypto.randomUUID();
    const stored = await storeFileContent({ id, app_id: ctx.appRow.id, company_id: ctx.dataCompanyId, env: ctx.env }, file.content);
    const [row] = await q(
      `INSERT INTO app_files (id, app_id, company_id, env, collection, record_id, folder, name, content_type, size, sha256, content, storage_key, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING ${FILE_COLUMNS}`,
      [id, ctx.appRow.id, ctx.dataCompanyId, ctx.env, collection, recordId, cleanFolder(b.folder), file.filename, file.contentType,
        file.content.length, crypto.createHash("sha256").update(file.content).digest("hex"), stored.content, stored.storageKey, ctx.userId],
    );
    res.json(row);
  }));

  // List: ?collection=&recordId=&folder= . With a collection: files on its records the user may
  // see (one record with recordId). Without: the user's own files not on a record.
  app.get("/api/app-runtime/:appId/:env/files", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const params: any[] = [ctx.appRow.id, ctx.env, ctx.dataCompanyId];
    let where = "";
    if (req.query.collection) {
      const c = validCollection(String(req.query.collection));
      const view = ctx.perms.data(c).view;
      if (view === "none") deny(`Your role can't see ${c}.`);
      params.push(c);
      const ci = params.length;
      where += ` AND f.collection = $${ci}`;
      if (req.query.recordId) {
        params.push(String(req.query.recordId));
        where += ` AND f.record_id = $${params.length}`;
      }
      const sub: any[] = [];
      const scope = await scopeSql(ctx, view, sub, true);
      // Renumber the scope's parameters after ours.
      const shifted = scope.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + params.length}`);
      params.push(...sub);
      where += ` AND f.record_id IN (SELECT r.id FROM app_records r WHERE r.app_id = $1 AND r.env = $2 AND r.company_id IS NOT DISTINCT FROM $3
                   AND r.collection = $${ci}${shifted.replace(/\b(created_by|owner_department|reference|data)\b/g, "r.$1")})`;
    } else {
      where += " AND f.record_id IS NULL";
      if (!ctx.perms.full) {
        params.push(ctx.userId);
        where += ` AND f.uploaded_by = $${params.length}`;
      }
    }
    if (req.query.folder) {
      params.push(String(req.query.folder));
      where += ` AND f.folder = $${params.length}`;
    }
    const rows = await q(
      `SELECT ${FILE_COLUMNS.replace(/(^|,\s*)(\w+)/g, "$1f.$2")} FROM app_files f
        WHERE f.app_id = $1 AND f.env = $2 AND f.company_id IS NOT DISTINCT FROM $3${where} ORDER BY f.created_at DESC LIMIT 500`,
      params,
    );
    res.json(rows);
  }));

  // The file itself: shown in the browser for PDFs and pictures, downloaded otherwise.
  app.get("/api/app-runtime/:appId/:env/files/:fileId/content", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const f = await fileRow(ctx, String(req.params.fileId), true);
    if (!f || !(await maySeeFile(ctx, f))) return res.status(404).json({ message: "File not found" });
    const inline = /^(application\/pdf|image\/(png|jpeg))$/.test(f.contentType) && req.query.download !== "1";
    res.setHeader("Content-Type", f.contentType);
    res.setHeader("Content-Length", String(f.size));
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    if (f.contentType.startsWith("image/")) res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    const bytes = await readFileContent(f);
    if (!bytes) return res.status(404).json({ message: "File not found" });
    res.end(bytes);
  }));

  app.delete("/api/app-runtime/:appId/:env/files/:fileId", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const f = await fileRow(ctx, String(req.params.fileId));
    if (!f || !(await maySeeFile(ctx, f))) return res.status(404).json({ message: "File not found" });
    const mayDelete = ctx.perms.full || f.uploadedBy === ctx.userId || (f.recordId && (await recordReach(ctx, f.collection, f.recordId, "edit")));
    if (!mayDelete) deny("You can't delete this file.");
    await deleteFileById(f.id);
    res.json({ deleted: 1 });
  }));

  const origin = (req: Request) => `${req.protocol}://${req.get("host")}`;

  // ─── Handbooks: the GRADE engine (server/handbooks.ts) ─────────────────────
  // Guide, route, analyse, decide and execute a process from its approved handbook, without AI,
  // with the user's own permissions (zyphos.handbook in pages, and the Handbook panel).
  const today = () => new Date().toISOString().slice(0, 10);
  async function handbookVars(ctx: Ctx, record: any, inputs: any = {}) {
    let name = "", email: string | null = null;
    if (ctx.guest) { name = ctx.guest.name ?? ""; email = ctx.guest.email ?? null; }
    else if (ctx.superAdmin) { name = `${ctx.superAdmin.firstName ?? ""} ${ctx.superAdmin.lastName ?? ""}`.trim(); email = ctx.superAdmin.email ?? null; }
    else { const p = await storage.getPlatformUser(ctx.userId); name = p?.name ?? ""; email = p?.emailId ?? null; }
    return { record: record ?? {}, inputs, user: { id: ctx.userId, name, email, roles: ctx.perms.roles }, company: { id: ctx.dataCompanyId }, today: today(), month: today().slice(0, 7), now: new Date().toISOString() } as Vars;
  }
  /** A step runs in one transaction: its writes go through tx.q, and email rules, emails and invitations wait for the commit. */
  type Tx = { q: (sql: string, params?: any[]) => Promise<any[]>; after: (() => void)[] };
  /** Records of a collection the user may see (data plus id). */
  async function visibleRecords(ctx: Ctx, c: string, limit = 2000, tx?: Tx) {
    const view = ctx.perms.data(c).view;
    if (view === "none") return null;
    const params: any[] = [ctx.appRow.id, ctx.env, c, ctx.dataCompanyId];
    const where = await scopeSql(ctx, view, params, true);
    params.push(limit);
    const rows = await (tx?.q ?? q)(`SELECT * FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND company_id IS NOT DISTINCT FROM $4${where} ORDER BY created_at DESC LIMIT $${params.length}`, params);
    return rows.map(flatten);
  }
  async function visibleRecord(ctx: Ctx, c: string, id: string, tx?: Tx) {
    const view = ctx.perms.data(c).view;
    if (view === "none") return null;
    const params: any[] = [ctx.appRow.id, ctx.env, c, id, ctx.dataCompanyId];
    const scope = await scopeSql(ctx, view, params, true);
    const [row] = await (tx?.q ?? q)(`SELECT * FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $5${scope}`, params);
    return row ? flatten(row) : null;
  }
  const countFor = (ctx: Ctx, tx?: Tx): CountFn => async (c, match) => {
    const rows = await visibleRecords(ctx, validCollection(c), 2000, tx);
    return rows ? rows.filter((r: any) => match(r)).length : null;
  };
  async function createAs(ctx: Ctx, c: string, data: Record<string, any>, tx?: Tx) {
    if (!ctx.perms.data(c).create) deny(`Your role can't add ${c}.`);
    const clean = guestSafe(ctx, cleanData(data));
    const [row] = await (tx?.q ?? q)(
      `INSERT INTO app_records (app_id, company_id, env, collection, data, created_by, owner_department) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [ctx.appRow.id, ctx.dataCompanyId, ctx.env, c, JSON.stringify(clean), ctx.userId, await ownerDepartment(ctx, clean)],
    );
    if (tx) tx.after.push(() => afterChange(ctx, "created", c, row)); else afterChange(ctx, "created", c, row);
    return flatten(row);
  }
  async function updateAs(ctx: Ctx, c: string, id: string, changes: Record<string, any>, tx?: Tx) {
    const edit = ctx.perms.data(c).edit;
    if (edit === "none") deny(`Your role can't change ${c}.`);
    const clean = guestSafe(ctx, cleanData(changes));
    checkProtected(ctx, c, Object.keys(clean));
    const params: any[] = [ctx.appRow.id, ctx.env, c, id, JSON.stringify(clean), ctx.dataCompanyId, await personDepartment(ctx, clean)];
    const scope = await scopeSql(ctx, reachScope(edit, ctx.perms.data(c).view), params);
    const [row] = await (tx?.q ?? q)(
      `WITH old AS (SELECT data FROM app_records WHERE id = $4)
       UPDATE app_records SET data = data || $5::jsonb, owner_department = COALESCE($7, owner_department), updated_at = NOW()
        WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $6${scope}
        RETURNING app_records.*, (SELECT data FROM old) AS before_data`, params);
    if (!row) deny(`You can't change that ${c} record.`);
    const { before_data, ...updated } = row;
    if (tx) tx.after.push(() => afterChange(ctx, "updated", c, updated, before_data)); else afterChange(ctx, "updated", c, updated, before_data);
    return flatten(updated);
  }
  async function deleteAs(ctx: Ctx, c: string, id: string, tx: Tx) {
    const del = ctx.perms.data(c).delete;
    if (del === "none") deny(`Your role can't delete ${c}.`);
    const params: any[] = [ctx.appRow.id, ctx.env, c, id, ctx.dataCompanyId];
    const scope = await scopeSql(ctx, reachScope(del, ctx.perms.data(c).view), params);
    const [row] = await tx.q(`DELETE FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND id = $4 AND company_id IS NOT DISTINCT FROM $5${scope} RETURNING *`, params);
    if (!row) deny(`You can't delete that ${c} record.`);
    tx.after.push(() => { deleteRecordFiles(ctx.appRow.id, ctx.dataCompanyId, ctx.env, c, row.id).catch(() => {}); afterChange(ctx, "deleted", c, row); });
    return row;
  }
  async function handbookFor(ctx: Ctx, key: string, unit: string | null = ctx.unit) {
    const books = await activeHandbooks(ctx.appRow.id, ctx.dataCompanyId, ctx.env, unit);
    const hb = books.find((b) => b.key === key);
    if (!hb) throw new Error(`No approved handbook "${key}" for this app`);
    return hb;
  }
  /** The handbook a step runs under: the working company's (a sub-company's own copy, else its company's, else the app's). */
  async function handbookForStep(ctx: Ctx, key: string, _stepId?: string, _recordId?: string, _inputs?: Record<string, any>, _tx?: Tx, _memo?: Map<string, any[]>) {
    return { hb: await handbookFor(ctx, key), unit: ctx.unit };
  }
  const mayDo = (ctx: Ctx, s: Step) => ctx.perms.full || !s.who.length || s.who.some((r) => ctx.perms.roles.includes(r));
  const stepInfo = (ctx: Ctx, s: Step) => ({ id: s.id, name: s.name, who: s.who, mine: mayDo(ctx, s), record: s.record, page: s.page, from: s.from, to: s.to, starts: s.starts, next: s.next, ask: s.ask, actions: s.do.length, text: s.text, ifFails: s.ifFails });
  async function askOptions(ctx: Ctx, a: AskField, vars: Vars) {
    if (a.options?.length) return a.options.map((o) => ({ value: o, label: o }));
    if (!a.optionsFrom) return undefined;
    const rows = (await visibleRecords(ctx, validCollection(a.optionsFrom.collection), 500)) ?? [];
    const where = fill(a.optionsFrom.where ?? {}, vars);
    return rows.filter((r: any) => Object.entries(where).every(([k, v]) => String(r[k] ?? "") === String(v)))
      .map((r: any) => {
        const lf = a.optionsFrom!.label ?? a.optionsFrom!.value;
        // A label may be a template: "{{firstName}} {{lastName}}".
        const label = lf.includes("{{") ? String(fill(lf, r) ?? "").trim() : String(r[lf] ?? "");
        return { value: String(r[a.optionsFrom!.value] ?? ""), label: label || String(r[a.optionsFrom!.value] ?? "") };
      })
      .filter((o) => o.value);
  }

  // Guide: the handbooks the app follows, their steps (who, mine), and the mode.
  app.get("/api/app-runtime/:appId/:env/handbook", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    const mode = await getMode(ctx.appRow.id, ctx.dataCompanyId, ctx.unit);
    const books = ctx.guest ? [] : await activeHandbooks(ctx.appRow.id, ctx.dataCompanyId, ctx.env, ctx.unit);
    res.json({
      mode, active: handbookActive(mode), ai: aiDown(),
      // Sub-companies the person may switch to (zyphos.scope); none for those who can't.
      units: ctx.canSwitch ? await companyUnits(ctx.companyId) : [], unit: ctx.unit,
      handbooks: books.map((b) => ({ key: b.key, title: b.title, version: b.version, status: b.status, record: b.spec.record, label: b.spec.label, states: b.spec.states, stateField: b.spec.stateField, summary: b.spec.summary, steps: b.spec.steps.map((s) => stepInfo(ctx, s)), sections: b.spec.sections.map((s) => ({ heading: s.heading, step: s.step })) })),
    });
  }));

  app.get("/api/app-runtime/:appId/:env/handbook/search", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    if (ctx.guest) return res.json([]);
    const books = await activeHandbooks(ctx.appRow.id, ctx.dataCompanyId, ctx.env, ctx.unit);
    res.json(searchHandbooks(books.map((b) => ({ key: b.key, title: b.title, spec: b.spec })), String(req.query.q ?? ""), 5));
  }));

  // Route + analyse + decide: one record's state, each step's checks, what is next and for whom.
  // Without recordId: the process's records with their state.
  app.get("/api/app-runtime/:appId/:env/handbook/:key/track", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    if (ctx.guest) deny("Handbooks are for staff.");
    let hb = await handbookFor(ctx, String(req.params.key));
    let spec = hb.spec;
    const recordId = String(req.query.recordId ?? "");
    if (!recordId) {
      const rows = (await visibleRecords(ctx, validCollection(spec.record), 300)) ?? [];
      return res.json({ handbook: hb.key, records: rows.map((r: any) => ({ id: r.id, label: String(r[spec.label] ?? r.name ?? r.id), state: r[spec.stateField] ?? null })), starts: spec.steps.filter((s) => s.starts).map((s) => stepInfo(ctx, s)) });
    }
    const record = await visibleRecord(ctx, validCollection(spec.record), recordId);
    if (!record) return res.status(404).json({ message: "Record not found" });
    const state = record[spec.stateField] ?? null;
    const vars = await handbookVars(ctx, record);
    const steps = [];
    for (const s of spec.steps.filter((x) => x.record === spec.record && !x.starts)) {
      const applies = !s.from.length || s.from.includes(String(state));
      const checks = applies ? await checkConditions(s.when, vars, countFor(ctx)) : [];
      const ready = applies && checks.every((c) => c.ok === true);
      const ask = [];
      for (const a of s.ask) ask.push({ ...a, default: a.default != null ? fill(a.default, vars) : undefined, choices: await askOptions(ctx, a, vars) });
      steps.push({ ...stepInfo(ctx, s), ask, applies, ready, checks, blockedBy: checks.filter((c) => c.ok !== true).map((c) => c.detail) });
    }
    const next = steps.filter((s) => s.ready);
    res.json({
      handbook: hb.key, version: hb.version, scope: hb.company_id ? (hb.company_id === ctx.dataCompanyId && ctx.unit ? "sub-company" : "company") : "app", unit: ctx.unit,
      record: { id: record.id, label: String(record[spec.label] ?? record.id), state }, states: spec.states,
      decision: next.length
        ? { status: "ready", steps: next.map((s) => ({ id: s.id, name: s.name, who: s.who, mine: s.mine })), message: `Next: ${next.map((s) => s.name + (s.mine ? "" : ` (by ${s.who.join(" or ")})`)).join(" or ")}` }
        : { status: steps.some((s) => s.applies) ? "blocked" : "done", steps: [], message: steps.some((s) => s.applies) ? "Waiting: the next steps' conditions aren't met yet." : `Nothing more to do in state "${state}".` },
      steps, history: await recordRuns(ctx.appRow.id, ctx.dataCompanyId, ctx.env, record.id),
    });
  }));

  // Execute: checks who, state, conditions and inputs again, then runs the step's actions in order.
  class StepError extends Error { constructor(public status: number, message: string, public extra: Record<string, any> = {}) { super(message); } }
  type Prepared = { hb: HandbookRow; step: Step; c: string; record: any; inputs: Record<string, any>; vars: Vars };
  type Send = { label: string; run: () => Promise<any> };
  /** Checks a step can run now (who, state, inputs, conditions); tx lets a command see its own earlier changes. */
  async function prepareStep(ctx: Ctx, hb: HandbookRow, stepId: string, recordId: string, raw: Record<string, any>, tx?: Tx): Promise<Prepared> {
    const spec = hb.spec;
    const step = spec.steps.find((s) => s.id === stepId);
    if (!step) throw new StepError(404, `No step "${stepId}" in the ${hb.title} handbook`);
    if (!mayDo(ctx, step)) deny(`"${step.name}" is done by ${step.who.join(" or ")}.`);
    const c = validCollection(step.record);
    let record: any = null;
    if (!step.starts) {
      if (!recordId) throw new StepError(400, `"${step.name}" needs a record (recordId)`);
      record = await visibleRecord(ctx, c, recordId, tx);
      if (!record) throw new StepError(404, "Record not found");
      const state = String(record[spec.stateField] ?? "");
      if (c === spec.record && step.from.length && !step.from.includes(state)) throw new StepError(400, `"${step.name}" applies when the state is ${step.from.join(" or ")}; it is ${state || "empty"}.`);
    }
    let vars = await handbookVars(ctx, record ?? {});
    const inputs: Record<string, any> = {};
    for (const a of step.ask) {
      let v = raw?.[a.field];
      if ((v == null || v === "") && a.default != null) v = fill(a.default, vars);
      if (v == null || v === "") { if (a.required) throw new StepError(400, `${a.label} is required`); continue; }
      v = String(v).trim();
      if (a.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new StepError(400, `${a.label} must be a date (YYYY-MM-DD)`);
      if (a.type === "month" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new StepError(400, `${a.label} must be a month (YYYY-MM)`);
      if (a.type === "number") { if (Number.isNaN(Number(v))) throw new StepError(400, `${a.label} must be a number`); v = Number(v); }
      if (a.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new StepError(400, `${a.label} must be an email address`);
      if (a.type === "choice") { const opts = await askOptions(ctx, a, vars); if (opts && !opts.some((o) => o.value === v)) throw new StepError(400, `${a.label}: choose one of ${opts.slice(0, 30).map((o) => o.label).join(", ")}`); }
      inputs[a.field] = v;
    }
    vars = { ...vars, inputs };
    const checks = await checkConditions(step.when, vars, countFor(ctx, tx));
    const failing = checks.filter((x) => x.ok !== true);
    if (failing.length) throw new StepError(409, `Not yet: ${failing.map((f) => f.detail).join("; ")}`, { checks });
    return { hb, step, c, record, inputs, vars };
  }
  /** Runs a prepared step's actions inside tx. Emails and invitations go into sends, for after the commit. */
  async function execStep(ctx: Ctx, req: Request, p: Prepared, tx: Tx, sends: Send[]) {
    const { step, c, hb } = p;
    const spec = hb.spec;
    let record = p.record;
    const vars = p.vars;
    const done: any[] = [];
    const notes: string[] = [];
    const where = (col: string, w: Record<string, any>, limit: number, cols = "*") =>
      tx.q(`SELECT ${cols} FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND company_id IS NOT DISTINCT FROM $4 AND data @> $5::jsonb ORDER BY updated_at DESC NULLS LAST LIMIT ${limit}`, [ctx.appRow.id, ctx.env, col, ctx.dataCompanyId, JSON.stringify(w)]);
    for (const a of step.do) {
      if (a.if) {
        const [chk] = await checkConditions([a.if], vars, countFor(ctx, tx));
        if (chk.ok !== true) { done.push({ action: a.kind, skipped: `if ${a.if}: ${chk.detail}` }); continue; }
      }
      if (a.kind === "set") {
        for (const [k, v] of Object.entries(a.values)) vars[k] = compute(v, vars);
        done.push({ action: "set", names: Object.keys(a.values) });
      } else if (a.kind === "upsert") {
        const col = validCollection(a.collection);
        const w = fill(a.where, vars);
        const [row] = await where(col, w, 1, "id");
        const data = compute(a.data, vars);
        const out = row ? await updateAs(ctx, col, row.id, data, tx) : await createAs(ctx, col, { ...w, ...data }, tx);
        done.push({ action: row ? "update" : "create", collection: col, id: out.id });
      } else if (a.kind === "lookup") {
        const [row] = await where(validCollection(a.collection), fill(a.where, vars), 1);
        vars[a.as] = row ? flatten(row) : {};
        done.push({ action: "lookup", collection: a.collection, found: !!row });
      } else if (a.kind === "code") {
        const col = validCollection(a.collection);
        // One code at a time per app, collection and field, so two people never get the same code.
        await tx.q(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`hbcode:${ctx.appRow.id}:${ctx.env}:${ctx.dataCompanyId}:${col}:${a.field}`]);
        const rows = await tx.q(`SELECT data->>$5 AS v FROM app_records WHERE app_id = $1 AND env = $2 AND collection = $3 AND company_id IS NOT DISTINCT FROM $4`, [ctx.appRow.id, ctx.env, col, ctx.dataCompanyId, a.field]);
        const pattern = String(fill(a.pattern, vars) || "{ENT}-{SEQ4}");
        const { code, seq } = nextCode(pattern, String(fill(a.ent ?? "", vars) ?? ""), rows.map((r) => r.v).filter(Boolean), { dept: a.dept ? String(fill(a.dept, vars)) : "", start: Number(fill(a.start ?? "", vars)) || 1 });
        vars[a.as] = code;
        vars[`${a.as}_next`] = seq + 1;
        done.push({ action: "code", code });
      } else if (a.kind === "create") {
        const col = validCollection(a.collection);
        const row = await createAs(ctx, col, compute(a.data, vars), tx);
        if (a.as) vars[a.as] = row;
        if (step.starts && col === c && !record) { record = row; vars.record = row; }
        done.push({ action: "create", collection: col, id: row.id });
      } else if (a.kind === "update") {
        const col = validCollection(a.collection ?? c);
        const data = compute(a.data, vars);
        if (a.where) {
          const rows = await where(col, fill(a.where, vars), 500, "id");
          for (const r of rows) await updateAs(ctx, col, r.id, data, tx);
          done.push({ action: "update", collection: col, count: rows.length, fields: Object.keys(a.data) });
          continue;
        }
        const id = a.id ? String(fill(a.id, vars)) : record?.id;
        if (!id) throw new Error("update: no record to change");
        const row = await updateAs(ctx, col, id, data, tx);
        if (col === c && id === record?.id) { record = row; vars.record = row; }
        done.push({ action: "update", collection: col, id, fields: Object.keys(a.data) });
      } else if (a.kind === "email") {
        if (!ctx.perms.emailAllowed()) deny("Your role can't send email from this app.");
        const to = String(fill(a.to, vars)).split(/[,;]/).map((x) => x.trim()).filter(Boolean);
        const subject = String(fill(a.subject, vars)), text = String(fill(a.text, vars));
        sends.push({ label: `email to ${to.join(", ")}`, run: async () => {
          const r = await sendAppEmail({ appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId, env: ctx.env, userId: ctx.userId,
            previewTo: ctx.env === "draft" ? await userEmail(ctx) : null, to, subject, text });
          return { action: "email", to, status: r.status };
        } });
      } else if (a.kind === "invite") {
        if (ctx.env !== "live") { done.push({ action: "invite", skipped: "guests are invited from the published app" }); continue; }
        if (!ctx.perms.guestsAllowed()) deny("Your role can't invite guests.");
        const guestRoles = ctx.model.roles.filter((r) => r.guest).map((r) => r.key);
        if (!guestRoles.length) throw new Error("This app has no guest role to invite with");
        const roles = a.roles.filter((r) => guestRoles.includes(r));
        const m = { email: String(fill(a.email, vars)), name: a.name ? String(fill(a.name, vars)) : undefined, phone: a.mobile ? String(fill(a.mobile, vars)) || undefined : undefined };
        const linkId = record?.id;
        sends.push({ label: `portal invitation to ${m.email}`, run: async () => {
          const out = await inviteGuest({ appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId!, invitedBy: ctx.userId, origin: origin(req), ...m,
            roles: roles.length ? roles : guestRoles.slice(0, 1), expiresOn: a.days ? new Date(Date.now() + a.days * 86400_000).toISOString().slice(0, 10) : undefined } as any);
          if (linkId) await updateAs(ctx, c, linkId, { guestId: out.guest.id });
          return { action: "invite", guest: out.guest.id };
        } });
      } else if (a.kind === "note") {
        notes.push(String(fill(a.text, vars)));
      } else if (a.kind === "stop") {
        throw new Error(String(fill(a.text, vars)));
      }
    }
    if (step.to && record?.id) {
      record = await updateAs(ctx, c, record.id, { [spec.stateField]: step.to }, tx);
      done.push({ action: "state", to: step.to });
    }
    return { record, done, notes };
  }
  /** Runs fn in one transaction; on any error nothing is kept. After the commit: email rules (tx.after). */
  async function inTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    const tx: Tx = { q: async (sql, params = []) => (await client.query(sql, params)).rows, after: [] };
    try {
      await client.query("BEGIN");
      const out = await fn(tx);
      await client.query("COMMIT");
      client.release();
      for (const f of tx.after) f();
      return out;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      client.release();
      throw err;
    }
  }
  async function runSends(sends: Send[], done: any[], warnings: string[]) {
    for (const snd of sends) {
      try { done.push(await snd.run()); }
      catch (err: any) { warnings.push(`The ${snd.label} failed: ${err?.message ?? err}`); }
    }
  }

  app.post("/api/app-runtime/:appId/:env/handbook/:key/steps/:step/run", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    if (ctx.guest) deny("Handbooks are for staff.");
    const recordId = req.body?.recordId ? String(req.body.recordId) : "";
    const rawInputs = req.body?.inputs && typeof req.body.inputs === "object" ? req.body.inputs : {};
    const { hb, unit } = await handbookForStep(ctx, String(req.params.key), String(req.params.step), recordId, rawInputs);
    ctx.unit = unit;
    let p: Prepared;
    try {
      p = await prepareStep(ctx, hb, String(req.params.step), recordId, rawInputs);
    } catch (err: any) {
      if (err instanceof StepError) return res.status(err.status).json({ message: err.message, ...err.extra });
      throw err;
    }
    const { step, c } = p;
    const warnings: string[] = [];
    const log = (ok: boolean, recordId: string | null, result: any) => logRun({ appId: ctx.appRow.id, companyId: ctx.dataCompanyId, env: ctx.env, handbook: hb, step: step.id, collection: c, recordId, userId: ctx.userId, inputs: p.inputs, result, ok });
    // All of the step's changes in one transaction: if any action fails, nothing is kept.
    // Emails and invitations are sent after the commit (they can't be taken back).
    const sends: Send[] = [];
    let out: Awaited<ReturnType<typeof execStep>>;
    try {
      out = await inTransaction((tx) => execStep(ctx, req, p, tx, sends));
    } catch (err: any) {
      await log(false, p.record?.id ?? null, { error: err?.message, rolledBack: true });
      if (err instanceof Denied) throw err;
      return res.status(400).json({ message: `${err?.message ?? err}. Nothing was changed.`, ifFails: step.ifFails });
    }
    const { record, done, notes } = out;
    await runSends(sends, done, warnings);
    await log(true, record?.id ?? null, { done, notes, warnings });
    res.json({ ok: true, step: step.id, record: record ? { id: record.id, state: record[hb.spec.stateField] ?? null } : null, done, notes, warnings, next: step.next });
  }));

  // ─── The Command Centre (server/app-command.ts) ─────────────────────────────
  const kit: RuntimeKit = {
    context: context as any, runtimeAuth, handle, deny, isDenied: (e: unknown) => e instanceof Denied,
    visibleRecords: visibleRecords as any, visibleRecord: visibleRecord as any, createAs: createAs as any, updateAs: updateAs as any, deleteAs: deleteAs as any,
    inTransaction: inTransaction as any, runSends, prepareStep: prepareStep as any, execStep: execStep as any,
    isStepError: (e: unknown): e is { status: number; message: string } => e instanceof StepError,
    handbookVars: handbookVars as any, askOptions: askOptions as any, mayDo: mayDo as any, validCollection, flatten,
    handbookForStep: handbookForStep as any, companyUnits,
  };
  registerAppCommandRoutes(app, kit);

  // ─── The company (zyphos.company, server/app-company.ts) ────────────────────

  // { organisation: [top company, ...its sub-companies], current, canEdit }. Guests get only
  // their company's name and logo.
  app.get("/api/app-runtime/:appId/:env/company", runtimeAuth, handle(async (req, res) => {
    const ctx = await context(req, res);
    if (!ctx) return;
    if (!ctx.dataCompanyId) return res.json({ organisation: [], current: null, canEdit: false });
    const org = await organisationOf(ctx.dataCompanyId);
    if (!org) return res.json({ organisation: [], current: null, canEdit: false });
    if (ctx.guest) return res.json({ organisation: [{ id: org.own.id, name: org.own.orgName, logoUrl: org.own.companyLogoUrl ?? null }], current: org.own.id, canEdit: false });
    const canEdit = ctx.perms.companyAllowed();
    const list = [org.top, ...org.subs];
    const out = [];
    for (const c of list) out.push(companyProfile(c, canEdit && (await mayEditCompany(ctx.dataCompanyId, c.id))));
    res.json({ organisation: out, current: ctx.dataCompanyId, canEdit, canAddSubCompany: canEdit && !org.own.parentCompanyId });
  }));

  async function companyEditor(req: Request, res: Response, targetId?: string) {
    const ctx = await context(req, res);
    if (!ctx) return null;
    if (ctx.guest || !ctx.perms.companyAllowed()) deny("Your role can't change the company's details.");
    if (ctx.env !== "live") throw new Error("The company's details are real Zyphos data: change them from the published app, not the preview.");
    if (!ctx.dataCompanyId) throw new Error("Open the app as a company user to change company details.");
    if (targetId && !(await mayEditCompany(ctx.dataCompanyId, targetId))) deny("You can change only your own company and its sub-companies.");
    return ctx;
  }

  // Contact details: address, city, state, country, postalCode, gstNumber, email, mobile, contactPerson, website.
  app.patch("/api/app-runtime/:appId/:env/company/:companyId", runtimeAuth, handle(async (req, res) => {
    const ctx = await companyEditor(req, res, String(req.params.companyId));
    if (!ctx) return;
    res.json(await updateCompanyDetails(String(req.params.companyId), req.body ?? {}, ctx.userId, ctx.appRow.id));
  }));

  // The logo: { name, content (base64; the bridge converts a File) }, PNG or JPG up to 2 MB.
  app.post("/api/app-runtime/:appId/:env/company/:companyId/logo", runtimeAuth, handle(async (req, res) => {
    const ctx = await companyEditor(req, res, String(req.params.companyId));
    if (!ctx) return;
    res.json(await setCompanyLogo(String(req.params.companyId), req.body ?? {}, ctx.userId, ctx.appRow.id));
  }));

  // A sub-company under the user's own company: { name, address?, city?, …, gstNumber?, email?, mobile? }
  // (missing address fields are taken from the parent).
  app.post("/api/app-runtime/:appId/:env/company-subs", runtimeAuth, handle(async (req, res) => {
    const ctx = await companyEditor(req, res);
    if (!ctx) return;
    res.json(await addSubCompany(ctx.dataCompanyId!, req.body ?? {}, ctx.userId, ctx.appRow.id));
  }));

  // ─── Users and roles (zyphos.users, zyphos.roles; server/app-users.ts) ──────
  // The company's administrators (and roles with an action marked `users`) manage the users of
  // the company or sub-company they work in, from the live app; administrators also edit its
  // roles & permissions. Real Zyphos accounts: never from the preview.

  async function userManager(req: Request, res: Response): Promise<{ ctx: Ctx; scope: UsersScope; by: UserManager } | null> {
    const ctx = await context(req, res);
    if (!ctx) return null;
    if (ctx.guest) deny("Guests can't manage users.");
    if (ctx.env !== "live") throw new Error("Users are real Zyphos accounts: manage them from the published app, not the preview.");
    if (!ctx.dataCompanyId || ctx.superAdmin) throw new Error("Open the app as one of the company's users to manage its users.");
    if (!ctx.perms.usersAllowed()) deny("Your role can't manage users.");
    return {
      ctx,
      scope: { appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId, model: ctx.model, origin: origin(req) },
      by: { userId: ctx.userId, full: ctx.perms.full, roles: ctx.perms.roles },
    };
  }

  app.get("/api/app-runtime/:appId/:env/users", runtimeAuth, handle(async (req, res) => {
    const m = await userManager(req, res);
    if (!m) return;
    const roles = m.ctx.model.roles.filter((r) => !r.guest).map((r) => ({ key: r.key, name: r.name, description: r.description ?? "", canGive: m.by.full || m.by.roles.includes(r.key) }));
    res.json({
      users: await listUsers(m.scope), roles, defaultRole: m.ctx.model.defaultRole,
      canMakeAdmin: m.by.full, signIn: await signInUrl(m.scope.appId, m.scope.companyId, m.scope.origin),
    });
  }));

  app.post("/api/app-runtime/:appId/:env/users", runtimeAuth, handle(async (req, res) => {
    const m = await userManager(req, res);
    if (!m) return;
    res.json(await createUser(m.scope, m.by, req.body ?? {}));
  }));

  app.patch("/api/app-runtime/:appId/:env/users/:userId", runtimeAuth, handle(async (req, res) => {
    const m = await userManager(req, res);
    if (!m) return;
    res.json(await updateUser(m.scope, m.by, String(req.params.userId), req.body ?? {}));
  }));

  app.post("/api/app-runtime/:appId/:env/users/:userId/invite", runtimeAuth, handle(async (req, res) => {
    const m = await userManager(req, res);
    if (!m) return;
    res.json(await resendInvite(m.scope, m.by, String(req.params.userId)));
  }));

  // Roles & permissions of the working company (its own copy, else what it follows), pages by key.
  async function roleEditor(req: Request, res: Response) {
    const ctx = await context(req, res);
    if (!ctx) return null;
    if (ctx.guest || !ctx.perms.full) deny("Only administrators can change roles & permissions.");
    if (ctx.env !== "live") throw new Error("The preview's roles come from App Studio: change the company's roles in the published app.");
    if (!ctx.dataCompanyId || ctx.superAdmin) throw new Error("Open the app as one of the company's users to change its roles.");
    const [state] = await q(`SELECT page_map FROM app_builder_state WHERE app_id = $1`, [ctx.appRow.id]);
    const live = new Set((ctx.appRow.pageIds as string[]) ?? []);
    const keyToId: Record<string, string> = {};
    for (const [k, id] of Object.entries((state?.page_map ?? {}) as Record<string, string>)) if (live.has(id)) keyToId[k] = id;
    const idToKey = Object.fromEntries(Object.entries(keyToId).map(([k, id]) => [id, k]));
    return { ctx, keyToId, idToKey };
  }
  const pagesByKey = (m: AccessModel, idToKey: Record<string, string>): AccessModel =>
    ({ ...m, pages: Object.fromEntries(Object.entries(m.pages ?? {}).filter(([id]) => idToKey[id]).map(([id, r]) => [idToKey[id], r])) });

  app.get("/api/app-runtime/:appId/:env/roles", runtimeAuth, handle(async (req, res) => {
    const e = await roleEditor(req, res);
    if (!e) return;
    const { companyModel, defaultModel } = await getModels(e.ctx.appRow.id, e.ctx.dataCompanyId);
    res.json({
      model: pagesByKey(e.ctx.model, e.idToKey),
      own: !!companyModel,
      follows: companyModel ? null : (e.ctx.unit || (await parentCompanyOf(e.ctx.dataCompanyId!))) && defaultModel ? "company" : "app",
      pages: Object.keys(e.keyToId),
    });
  }));

  app.put("/api/app-runtime/:appId/:env/roles", runtimeAuth, handle(async (req, res) => {
    const e = await roleEditor(req, res);
    if (!e) return;
    const input = req.body?.model ?? req.body ?? {};
    const pages: Record<string, unknown> = {};
    for (const [k, r] of Object.entries(input.pages && typeof input.pages === "object" ? input.pages : {})) {
      if (!e.keyToId[k]) throw new Error(`Unknown page: ${k}`);
      pages[e.keyToId[k]] = r;
    }
    const model = normalizeModel({ ...input, pages }, Object.values(e.keyToId));
    if (!model.roles.some((r) => !r.guest)) throw new Error("Keep at least one role for the company's users.");
    await saveModel(e.ctx.appRow.id, e.ctx.dataCompanyId!, model, e.ctx.userId);
    res.json({ model: pagesByKey(model, e.idToKey), own: true });
  }));

  app.delete("/api/app-runtime/:appId/:env/roles", runtimeAuth, handle(async (req, res) => {
    const e = await roleEditor(req, res);
    if (!e) return;
    await deleteCompanyModel(e.ctx.appRow.id, e.ctx.dataCompanyId!);
    const model = await liveModel(e.ctx.appRow.id, e.ctx.dataCompanyId);
    res.json({ model: pagesByKey(model, e.idToKey), own: false });
  }));

  // ─── Guests (zyphos.guests, server/app-guests.ts) ──────────────────────────

  async function guestManager(req: Request, res: Response) {
    const ctx = await context(req, res);
    if (!ctx) return null;
    if (ctx.guest) deny("Guests can't manage guests.");
    if (ctx.env !== "live") throw new Error("Guests are invited from the published app (the preview has no guest sign-in). Publish, then invite from the live app.");
    if (!ctx.dataCompanyId) throw new Error("Open the app as a company user to invite guests.");
    if (!ctx.perms.guestsAllowed()) deny("Your role can't invite guests.");
    return ctx;
  }

  // { email, phone?, name?, roles?: [guest role keys], link?: {collection, id} | [...],
  //   expiresOn?: "YYYY-MM-DD", subject?, message? ({{name}} {{link}} {{code}} {{expires}} {{company}} {{app}}) }
  app.post("/api/app-runtime/:appId/:env/guests", runtimeAuth, handle(async (req, res) => {
    const ctx = await guestManager(req, res);
    if (!ctx) return;
    const b = req.body ?? {};
    const guestRoles = ctx.model.roles.filter((r) => r.guest).map((r) => r.key);
    if (!guestRoles.length) throw new Error("This app has no guest role. Add one (e.g. Candidate, marked guest) in Roles & permissions.");
    const roles = (Array.isArray(b.roles) ? b.roles : b.role ? [b.role] : []).map(String).filter((r: string) => guestRoles.includes(r));
    if ((Array.isArray(b.roles) && b.roles.length && !roles.length)) throw new Error(`Unknown guest role. Guest roles: ${guestRoles.join(", ")}`);
    const links = (Array.isArray(b.link) ? b.link : b.link ? [b.link] : []).slice(0, 10).map((l: any) => ({ collection: validCollection(String(l?.collection || "")), id: String(l?.id || "") }));
    for (const l of links) if (!l.id || !(await recordReach(ctx, l.collection, l.id, "edit"))) deny(`You can't link the guest to that ${l.collection} record.`);
    const out = await inviteGuest({
      appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId!, invitedBy: ctx.userId, origin: origin(req),
      email: b.email, phone: b.phone, name: b.name, roles: roles.length ? roles : [guestRoles[0]],
      expiresOn: b.expiresOn, subject: b.subject, message: b.message,
    });
    for (const l of links) {
      await q(`UPDATE app_records SET data = data || $5::jsonb, updated_at = NOW() WHERE app_id = $1 AND env = 'live' AND collection = $2 AND id = $3 AND company_id = $4`,
        [ctx.appRow.id, l.collection, l.id, ctx.dataCompanyId, JSON.stringify({ guestId: out.guest.id })]);
    }
    res.json(out);
  }));

  app.get("/api/app-runtime/:appId/:env/guests", runtimeAuth, handle(async (req, res) => {
    const ctx = await guestManager(req, res);
    if (!ctx) return;
    res.json(await listGuests(ctx.appRow.id, ctx.dataCompanyId!));
  }));

  app.post("/api/app-runtime/:appId/:env/guests/:guestId/revoke", runtimeAuth, handle(async (req, res) => {
    const ctx = await guestManager(req, res);
    if (!ctx) return;
    if (!(await revokeGuest(ctx.appRow.id, ctx.dataCompanyId!, String(req.params.guestId)))) return res.status(404).json({ message: "Guest not found" });
    res.json({ revoked: true });
  }));

  // A new access code (the old one stops working), by email again.
  app.post("/api/app-runtime/:appId/:env/guests/:guestId/resend", runtimeAuth, handle(async (req, res) => {
    const ctx = await guestManager(req, res);
    if (!ctx) return;
    const g = await guestById(ctx.appRow.id, ctx.dataCompanyId!, String(req.params.guestId));
    if (!g) return res.status(404).json({ message: "Guest not found" });
    const b = req.body ?? {};
    res.json(await inviteGuest({
      appId: ctx.appRow.id, appName: ctx.appRow.name, companyId: ctx.dataCompanyId!, invitedBy: ctx.userId, origin: origin(req),
      email: g.email, phone: g.phone, name: g.name, roles: g.app_roles, expiresOn: b.expiresOn, subject: b.subject, message: b.message,
    }));
  }));
}
