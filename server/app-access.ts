// Who can use which Custom App, and how.
//
// - A company's own apps (custom_apps.company_id = the company) are always available to it.
//   Any app, a platform app (company_id NULL) or another company's, can be "installed" into a
//   company by a super-admin (app_installs): one shared app, edited only by its owner in App
//   Studio, its data, roles, email and standalone settings kept apart per company. It can't call
//   integrations that belong to another company (app-runtime.ts).
// - Assignments (app_assignments) give an app to a role or a user of a company: all its pages
//   (page_ids NULL, which includes pages added later) or a chosen set, either inside Zyphos
//   ("embedded": in the Zyphos menu) or as a standalone, white-labelled app ("standalone").
//   app_only users are kept to their standalone app.
// - Standalone settings (app_standalone) per app and company: the address
//   (/<company short code>/<path>, or a custom domain), name, logo, colour, "Powered by Zyphos".
// - Company admins (Administrator role, or roles/access-control permissions) see all of their
//   company's apps and manage them; super-admins manage every company.
// Tables are raw SQL (created at startup), so write with pool queries.
import type { Express, Request, Response, NextFunction } from "express";
import { liveModel, getModels, normalizeModel, saveModel, deleteCompanyModel, permsFor, assignedAppRoles, EMPTY_MODEL } from "./app-rbac";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import multer from "multer";
import { pool } from "./db";
import { storage } from "./storage";
import { UPLOADS_DIR, pushUpload } from "./uploads";
import { currentGuest } from "./app-guests";
import { aiApiLimiter } from "./rate-limit";
import { listHandbooks, saveDraft, approveHandbook, archiveHandbook, getMode, setMode, ownMode, clearMode, scopeChain, parentCompanyOf, companyUnits, appFacts, parseHandbook, validateHandbook, aiDown, HANDBOOK_FORMAT, type Mode } from "./handbooks";
import { getCommandSettings, saveCommandSettings, resetCommandSettings, listReports, saveReport, deleteReport, commandStats, REPORT_FORMAT } from "./app-command";
import { getEmailSettings, saveEmailSettings, getRuleSets, normalizeRules, saveRules, deleteCompanyRules, recentLog, pickEmailConfig } from "./app-email";

type Deps = {
  requireAdmin: (req: Request, res: Response, next: NextFunction) => any;
  getSessionCompanyId: (req: Request) => Promise<string | null>;
  getPlatformUserPermissions: (userId: string) => Promise<string[]>;
};

let deps: Deps | null = null;

async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    client.release();
  }
}

export async function runAppAccessMigration(): Promise<void> {
  await q(`
    CREATE TABLE IF NOT EXISTS app_installs (
      app_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      installed_by TEXT,
      installed_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (app_id, company_id)
    );
    CREATE TABLE IF NOT EXISTS app_assignments (
      id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      app_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      page_ids TEXT[],
      mode TEXT NOT NULL DEFAULT 'embedded',
      app_only BOOLEAN NOT NULL DEFAULT FALSE,
      created_by TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE (app_id, company_id, target_type, target_id)
    );
    CREATE INDEX IF NOT EXISTS app_assignments_company_idx ON app_assignments (company_id, target_type, target_id);
    CREATE TABLE IF NOT EXISTS app_standalone (
      app_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      path_slug TEXT NOT NULL,
      title TEXT,
      logo_url TEXT,
      primary_color TEXT,
      powered_by BOOLEAN NOT NULL DEFAULT TRUE,
      domain TEXT,
      updated_by TEXT,
      updated_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (app_id, company_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS app_standalone_path_idx ON app_standalone (company_id, LOWER(path_slug));
    CREATE UNIQUE INDEX IF NOT EXISTS app_standalone_domain_idx ON app_standalone (LOWER(domain)) WHERE domain IS NOT NULL;
    -- Sign-in page design: layout, the picture beside the form, and its words.
    ALTER TABLE app_standalone ADD COLUMN IF NOT EXISTS layout TEXT NOT NULL DEFAULT 'split';
    ALTER TABLE app_standalone ADD COLUMN IF NOT EXISTS hero_source TEXT;
    ALTER TABLE app_standalone ADD COLUMN IF NOT EXISTS hero_image_url TEXT;
    ALTER TABLE app_standalone ADD COLUMN IF NOT EXISTS hero_seed INTEGER;
    ALTER TABLE app_standalone ADD COLUMN IF NOT EXISTS image_prompt TEXT;
    ALTER TABLE app_standalone ADD COLUMN IF NOT EXISTS headline TEXT;
    ALTER TABLE app_standalone ADD COLUMN IF NOT EXISTS subheadline TEXT;
  `);
}

// ─── Helpers shared with the runtime, App Studio and routes ─────────────────

export async function isCompanyAdmin(userId: string): Promise<boolean> {
  const perms = deps ? await deps.getPlatformUserPermissions(userId) : [];
  if (perms.some((p) => p.startsWith("roles:") || p.startsWith("access-control:"))) return true;
  const rows = await q(
    `SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = $1 AND r.name = 'Administrator' AND r.status = 'active' LIMIT 1`,
    [userId],
  );
  return rows.length > 0;
}

export async function isInstalled(appId: string, companyId: string): Promise<boolean> {
  return (await q(`SELECT 1 FROM app_installs WHERE app_id = $1 AND company_id = $2`, [appId, companyId])).length > 0;
}

/** The company whose data a company user works with in this app, or undefined if the app isn't theirs. */
export async function appAvailableTo(app: { id: string; companyId: string | null }, companyId: string | null): Promise<boolean> {
  if (!companyId) return false;
  if ((app.companyId ?? null) === companyId) return true;
  // Any app can be installed in another company (platform apps and other companies' apps).
  if (await isInstalled(app.id, companyId)) return true;
  // A sub-company has the apps of its company.
  const parent = await parentCompanyOf(companyId);
  return !!parent && ((app.companyId ?? null) === parent || (await isInstalled(app.id, parent)));
}

type Grant = { pageIds: Set<string> | "all"; embedded: boolean; standalone: boolean; appOnly: boolean; standalonePages: Set<string> | "all" };

function addPages(into: Set<string> | "all", pageIds: string[] | null): Set<string> | "all" {
  if (into === "all" || pageIds === null) return "all";
  pageIds.forEach((id) => into.add(id));
  return into;
}

/** What one user has of each app in their company, from their own and their roles' assignments. */
export async function grantsFor(userId: string, companyId: string): Promise<Map<string, Grant>> {
  // In a sub-company, its company's assignments count too (e.g. a role given the app at company level).
  const parent = await parentCompanyOf(companyId);
  const rows = await q(
    `SELECT a.app_id, a.page_ids, a.mode, a.app_only FROM app_assignments a
      WHERE a.company_id = ANY($1) AND (
        (a.target_type = 'user' AND a.target_id = $2) OR
        (a.target_type = 'role' AND a.target_id IN (
          SELECT ur.role_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $2 AND r.status = 'active')))`,
    [[companyId, ...(parent ? [parent] : [])], userId],
  );
  const grants = new Map<string, Grant>();
  for (const r of rows) {
    const g = grants.get(r.app_id) ?? { pageIds: new Set<string>(), embedded: false, standalone: false, appOnly: false, standalonePages: new Set<string>() };
    g.pageIds = addPages(g.pageIds, r.page_ids);
    if (r.mode === "standalone") {
      g.standalone = true;
      g.standalonePages = addPages(g.standalonePages, r.page_ids);
      if (r.app_only) g.appOnly = true;
    } else {
      g.embedded = true;
    }
    grants.set(r.app_id, g);
  }
  return grants;
}

/** May this user use the live app at all (any page, either way)? */
export async function userMayUseApp(userId: string, companyId: string, appId: string): Promise<boolean> {
  if (await isCompanyAdmin(userId)) return true;
  return (await grantsFor(userId, companyId)).has(appId);
}

async function appsOfCompany(companyId: string): Promise<any[]> {
  // A sub-company has its company's apps as well as any of its own.
  const parent = await parentCompanyOf(companyId);
  const own = [...(await storage.getCustomApps(companyId)), ...(parent ? await storage.getCustomApps(parent) : [])];
  const installed = await q(
    `SELECT i.app_id FROM app_installs i WHERE i.company_id = ANY($1)`, [[companyId, ...(parent ? [parent] : [])]],
  );
  const ownIds = new Set(own.map((a) => a.id));
  const shared = (await Promise.all(installed.filter((r) => !ownIds.has(r.app_id)).map((r) => storage.getCustomApp(r.app_id))))
    .filter((a) => a && a.companyId !== companyId) as any[];
  return [...own, ...shared];
}

async function publishedPagesById(ids: string[]): Promise<any[]> {
  if (ids.length === 0) return [];
  const rows = await q(
    `SELECT id, name, slug, menu_icon AS "menuIcon", publish_status AS "publishStatus" FROM custom_pages WHERE id = ANY($1)`,
    [ids],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

/** The short code people sign in with: a sub-company's users sign in at the parent company's address. */
export async function loginShortCode(companyId: string): Promise<string | null> {
  const company = await storage.getCompany(companyId);
  if (!company) return null;
  if ((company as any).parentCompanyId) {
    const parent = await storage.getCompany((company as any).parentCompanyId);
    return (parent?.shortCode as string) ?? null;
  }
  return (company.shortCode as string) ?? null;
}

function standaloneUrl(s: any, shortCode: string | null): string | null {
  if (!s?.enabled) return null;
  if (s.domain) return `https://${s.domain}/`;
  return shortCode ? `/${shortCode}/${s.path_slug}` : null;
}

async function standaloneRow(appId: string, companyId: string) {
  const [row] = await q(`SELECT * FROM app_standalone WHERE app_id = $1 AND company_id = $2`, [appId, companyId]);
  return row ?? null;
}

/** Pages of App Studio apps: they are edited only in App Studio. */
export async function studioAppOfPage(pageId: string): Promise<{ appId: string; appName: string } | null> {
  const [row] = await q(
    `SELECT s.app_id, a.name FROM app_builder_state s JOIN custom_apps a ON a.id = s.app_id
      WHERE EXISTS (SELECT 1 FROM jsonb_each_text(s.page_map) m WHERE m.value = $1) LIMIT 1`,
    [pageId],
  );
  return row ? { appId: row.app_id, appName: row.name } : null;
}

/** Where another company's app still names the company that built it (pages, menu, agents). */
export async function ownerMentions(app: any): Promise<{ owner: string; pages: number; agents: number } | null> {
  if (!app?.companyId) return null;
  const owner = (await storage.getCompany(app.companyId))?.orgName?.trim();
  if (!owner || owner.length < 3) return null;
  const like = `%${owner.replace(/[\\%_]/g, (c: string) => `\\${c}`)}%`;
  const [p] = await q(`SELECT COUNT(*)::int AS n FROM custom_pages WHERE id = ANY($1) AND content::text ILIKE $2`, [(app.pageIds as string[]) ?? [], like]);
  const [a] = await q(
    `SELECT COUNT(*)::int AS n FROM ai_agents WHERE id = ANY($1) AND (system_prompt ILIKE $2 OR description ILIKE $2)`,
    [(app.agentIds as string[]) ?? [], like],
  );
  return p.n || a.n ? { owner, pages: p.n, agents: a.n } : null;
}

// At publish: reference data (lists of leave types, holidays, departments …) goes live for
// collections that have no live data yet, for the app's company and, for platform apps, every
// company that installed it. Sample data stays in the preview.
export async function copyReferenceRecordsToLive(appId: string, companyId: string | null) {
  await q(
    `INSERT INTO app_records (app_id, company_id, env, collection, data, reference, created_by)
     SELECT app_id, $2::text, 'live', collection, data, true, created_by FROM app_records d
      WHERE d.app_id = $1 AND d.env = 'draft' AND d.reference
        AND NOT EXISTS (SELECT 1 FROM app_records l WHERE l.app_id = $1 AND l.env = 'live'
                          AND l.company_id IS NOT DISTINCT FROM $2::text AND l.collection = d.collection)`,
    [appId, companyId],
  );
}

export async function copyReferenceRecordsForApp(appId: string, appCompanyId: string | null) {
  await copyReferenceRecordsToLive(appId, appCompanyId);
  // Only platform apps share their starting lists; a company's lists stay with that company.
  if (appCompanyId) return;
  for (const r of await q(`SELECT company_id FROM app_installs WHERE app_id = $1`, [appId])) {
    await copyReferenceRecordsToLive(appId, r.company_id);
  }
}

// ─── Sign-in page design ────────────────────────────────────────────────────

const HERO_SOURCES = ["ai", "upload", "link", "pattern", "none"];
const HERO_URL_PREFIX = "/uploads/standalone";

function design(s: any) {
  return {
    layout: s.layout || "split", heroSource: s.hero_source || "pattern", heroImageUrl: s.hero_image_url || null,
    heroSeed: s.hero_seed ?? 1, imagePrompt: s.image_prompt || null, headline: s.headline || null, subheadline: s.subheadline || null,
  };
}

/** The picture's type from its first bytes (not its name), or null if it isn't JPG, PNG or WebP. */
function imageExt(b: Buffer): "jpg" | "png" | "webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  return null;
}

function saveHeroImage(appId: string, companyId: string, buf: Buffer, ext: string): string {
  const dir = path.join(UPLOADS_DIR, "standalone");
  fs.mkdirSync(dir, { recursive: true });
  const name = `${appId.slice(0, 8)}-${companyId.slice(0, 8)}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf);
  void pushUpload(path.join(dir, name));
  return `${HERO_URL_PREFIX}/${name}`;
}

// ─── Routes ─────────────────────────────────────────────────────────────────

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "app";
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Of these pages of an app, the ones the user's app roles may open (company admins: all). */
export async function pagesForAppRoles(userId: string, companyId: string, appId: string, companyAdmin: boolean, ids: string[]): Promise<string[]> {
  if (companyAdmin) return ids;
  const model = await liveModel(appId, companyId);
  if (!model.roles.length) return ids;
  const perms = permsFor(model, await assignedAppRoles(userId, companyId, appId), false);
  return ids.filter((id) => perms.canPage(id));
}

export function registerAppAccessRoutes(app: Express, d: Deps) {
  deps = d;
  const { requireAdmin } = d;

  const handle = (fn: (req: Request, res: Response) => Promise<any>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err: any) {
      if (res.headersSent) return;
      if (err instanceof HttpError) return res.status(err.status).json({ message: err.message });
      if (err?.code === "23505") return res.status(409).json({ message: "That address or domain is already used by another app." });
      console.error("[app-access]", err);
      res.status(500).json({ message: err?.message || "Something went wrong" });
    }
  };

  async function who(req: Request) {
    const userId = (req.session as any).userId as string;
    const superAdmin = !!(await storage.getUser(userId));
    const companyId = superAdmin ? null : await d.getSessionCompanyId(req);
    const companyAdmin = !superAdmin && !!companyId && (await isCompanyAdmin(userId));
    return { userId, superAdmin, companyId, companyAdmin };
  }

  /** The company an admin is managing: any company for super-admins, their own for company admins. */
  async function managedCompany(req: Request) {
    const w = await who(req);
    if (w.superAdmin) {
      const companyId = String(req.query.companyId || req.body?.companyId || "");
      if (!companyId) throw new HttpError(400, "Choose a company");
      if (!(await storage.getCompany(companyId))) throw new HttpError(404, "Company not found");
      return { ...w, companyId };
    }
    if (!w.companyAdmin || !w.companyId) throw new HttpError(403, "Only company administrators can manage Custom Apps");
    // A company's administrators also manage its sub-companies (companyId = the sub-company).
    const asked = String(req.query.companyId || req.body?.companyId || "");
    if (asked && asked !== w.companyId) {
      if ((await parentCompanyOf(asked)) !== w.companyId) throw new HttpError(403, "That isn't your company or one of its sub-companies");
      return { ...w, companyId: asked };
    }
    return { ...w, companyId: w.companyId };
  }

  async function appForCompany(appId: string, companyId: string) {
    const appRow = await storage.getCustomApp(appId);
    if (!appRow || !(await appAvailableTo(appRow as any, companyId))) throw new HttpError(404, "App not found for this company");
    return appRow as any;
  }

  // Everything the Access Control "Custom Apps" tab shows for one company.
  app.get("/api/app-access/company", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const apps = await appsOfCompany(m.companyId);
    // The company's sub-companies, each managed on its own (companyId = the sub-company).
    const topId = (await parentCompanyOf(m.companyId)) ?? m.companyId;
    const subCompanies = await companyUnits(topId);
    const assignments = await q(
      `SELECT id, app_id AS "appId", target_type AS "targetType", target_id AS "targetId", page_ids AS "pageIds", mode, app_only AS "appOnly",
              COALESCE(app_roles, '{}') AS "appRoles"
         FROM app_assignments WHERE company_id = $1 ORDER BY created_at`, [m.companyId]);
    const standalone = await q(`SELECT * FROM app_standalone WHERE company_id = $1`, [m.companyId]);
    const studioApps = new Set((await q(`SELECT app_id FROM app_builder_state`)).map((r) => r.app_id));
    const shortCode = await loginShortCode(m.companyId);
    const company = await storage.getCompany(m.companyId);
    const parentCo = await parentCompanyOf(m.companyId);
    const roles = await q(
      `SELECT id, name FROM roles WHERE status = 'active' AND (company_id = ANY($1) OR company_id IS NULL) ORDER BY name`, [[m.companyId, ...(parentCo ? [parentCo] : [])]]);
    const users = await q(
      `SELECT id, name, email_id AS "emailId" FROM platform_users
        WHERE status = 'active' AND (company_id = $1 OR sub_company_id = $1) ORDER BY name`, [m.companyId]);
    let installable: any[] = [];
    if (m.superAdmin) {
      const installedIds = new Set(apps.map((a) => a.id));
      const names = new Map((await q(`SELECT id, org_name FROM companies`)).map((c) => [c.id, c.org_name as string]));
      installable = (await storage.getCustomApps(null))
        .filter((a: any) => a.companyId !== m.companyId && !installedIds.has(a.id) && (a.status ?? "active") !== "archived")
        .map((a: any) => ({ id: a.id, name: a.name, description: a.description, owner: a.companyId ? names.get(a.companyId) ?? "another company" : null }))
        .sort((x: any, y: any) => (x.owner ?? "").localeCompare(y.owner ?? "") || x.name.localeCompare(y.name));
    }
    const out = [];
    for (const a of apps) {
      const pages = await publishedPagesById((a.pageIds as string[]) ?? []);
      const s = standalone.find((r) => r.app_id === a.id);
      const { defaultModel, companyModel } = await getModels(a.id, m.companyId);
      const collections = (await q(
        `SELECT DISTINCT collection FROM app_records WHERE app_id = $1 AND (env = 'draft' OR company_id IS NOT DISTINCT FROM $2) ORDER BY collection`,
        [a.id, m.companyId],
      )).map((r) => r.collection as string);
      out.push({
        id: a.id, name: a.name, description: a.description, icon: a.icon,
        platform: !a.companyId, studio: studioApps.has(a.id),
        installed: a.companyId !== m.companyId,
        sharedFrom: a.companyId && a.companyId !== m.companyId ? (await storage.getCompany(a.companyId))?.orgName ?? "another company" : null,
        ownerMentions: a.companyId && a.companyId !== m.companyId ? await ownerMentions(a) : null,
        pages,
        assignments: assignments.filter((x) => x.appId === a.id),
        standalone: s ? {
          enabled: s.enabled, pathSlug: s.path_slug, title: s.title, logoUrl: s.logo_url,
          primaryColor: s.primary_color, poweredBy: s.powered_by, domain: s.domain, url: standaloneUrl(s, shortCode),
          ...design(s),
        } : null,
        suggestedSlug: slugify(a.name),
        access: {
          model: companyModel ?? defaultModel ?? EMPTY_MODEL,
          customized: !!companyModel,
          hasDefault: !!defaultModel,
          collections,
          agents: ((await Promise.all(((a.agentIds as string[]) ?? []).map((id) => storage.getAiAgent(id)))).filter(Boolean) as any[]).map((g) => g.name),
          integrations: ((await Promise.all(((a.integrationIds as string[]) ?? []).map((id) => storage.getIntegration(id)))).filter(Boolean) as any[]).map((g) => g.name),
        },
      });
    }
    res.json({
      company: { id: m.companyId, name: company?.orgName, shortCode, logoUrl: company?.companyLogoUrl ?? null, parentId: topId === m.companyId ? null : topId },
      subCompanies, canInstall: m.superAdmin && topId === m.companyId, canSetDomain: m.superAdmin,
      apps: out, installable, roles, users,
    });
  }));

  // Super-admin: give a platform app to a company (shared install: one app, the company's own data).
  app.post("/api/app-access/installs", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    if (!m.superAdmin) throw new HttpError(403, "Only super-admins give apps to companies");
    const appRow = await storage.getCustomApp(String(req.body?.appId || ""));
    if (!appRow) throw new HttpError(404, "App not found");
    if (appRow.companyId === m.companyId) throw new HttpError(400, "This company already owns the app");
    await q(`INSERT INTO app_installs (app_id, company_id, installed_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [appRow.id, m.companyId, m.userId]);
    // Another company's app brings only its pages and features: its lists (templates, pay groups,
    // policies, holidays …) are that company's own, so the new company starts with none.
    if (!appRow.companyId) await copyReferenceRecordsToLive(appRow.id, m.companyId);
    res.json({ installed: true, startingData: !appRow.companyId, ownerMentions: await ownerMentions(appRow) });
  }));

  // Super-admin: take a platform app away from a company. Its data stays, in case it is installed again.
  app.delete("/api/app-access/installs/:appId", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    if (!m.superAdmin) throw new HttpError(403, "Only super-admins take apps away from companies");
    const appId = String(req.params.appId);
    await q(`DELETE FROM app_installs WHERE app_id = $1 AND company_id = $2`, [appId, m.companyId]);
    await q(`DELETE FROM app_assignments WHERE app_id = $1 AND company_id = $2`, [appId, m.companyId]);
    await q(`DELETE FROM app_standalone WHERE app_id = $1 AND company_id = $2`, [appId, m.companyId]);
    res.json({ removed: true });
  }));

  // Replace who has an app in a company: [{ targetType, targetId, pageIds|null, mode, appOnly }]
  app.put("/api/app-access/apps/:appId/assignments", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const list = Array.isArray(req.body?.assignments) ? req.body.assignments : null;
    if (!list || list.length > 500) throw new HttpError(400, "assignments must be a list");
    const appPages = new Set<string>((appRow.pageIds as string[]) ?? []);
    const parentCo = await parentCompanyOf(m.companyId);
    const roleIds = new Set((await q(`SELECT id FROM roles WHERE company_id = ANY($1) OR company_id IS NULL`, [[m.companyId, ...(parentCo ? [parentCo] : [])]])).map((r) => r.id));
    const userIds = new Set((await q(`SELECT id FROM platform_users WHERE company_id = $1 OR sub_company_id = $1`, [m.companyId])).map((r) => r.id));
    const roleKeys = new Set((await liveModel(appRow.id, m.companyId)).roles.map((r) => r.key));
    const seen = new Set<string>();
    const clean = list.map((a: any) => {
      const targetType = a?.targetType === "user" ? "user" : a?.targetType === "role" ? "role" : null;
      const targetId = String(a?.targetId || "");
      if (!targetType || !(targetType === "role" ? roleIds : userIds).has(targetId)) throw new HttpError(400, "Unknown role or user for this company");
      const k = `${targetType}:${targetId}`;
      if (seen.has(k)) throw new HttpError(400, "Each role or user can be listed once per app");
      seen.add(k);
      let pageIds: string[] | null = null;
      if (Array.isArray(a.pageIds)) {
        pageIds = a.pageIds.map(String).filter((id: string) => appPages.has(id));
        if (pageIds!.length === 0) throw new HttpError(400, "Choose at least one page");
      }
      const mode = a.mode === "standalone" ? "standalone" : "embedded";
      const appRoles = Array.from(new Set((Array.isArray(a.appRoles) ? a.appRoles : []).map(String).filter((k: string) => roleKeys.has(k)))) as string[];
      return { targetType, targetId, pageIds, mode, appOnly: mode === "standalone" && a.appOnly === true, appRoles };
    });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM app_assignments WHERE app_id = $1 AND company_id = $2`, [appRow.id, m.companyId]);
      for (const a of clean) {
        await client.query(
          `INSERT INTO app_assignments (app_id, company_id, target_type, target_id, page_ids, mode, app_only, created_by, app_roles)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [appRow.id, m.companyId, a.targetType, a.targetId, a.pageIds, a.mode, a.appOnly, m.userId, a.appRoles],
        );
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    res.json({ saved: clean.length });
  }));

  // The app's roles and permissions in a company. Company admins and super-admins may change
  // them; the change is the company's own copy (the app's default stays for other companies).
  app.put("/api/app-access/apps/:appId/roles", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const model = normalizeModel(req.body?.model, (appRow.pageIds as string[]) ?? []);
    await saveModel(appRow.id, m.companyId, model, m.userId);
    res.json({ model });
  }));

  // Go back to the app's default roles (from App Studio).
  app.delete("/api/app-access/apps/:appId/roles", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    await deleteCompanyModel(appRow.id, m.companyId);
    res.json({ reset: true });
  }));

  // Handbooks (server/handbooks.ts): the approved playbooks the app follows, and handbook mode.
  async function handbookFacts(appId: string, companyId: string) {
    const model = await liveModel(appId, companyId);
    return appFacts(appId, model.roles.map((r) => r.key), Object.keys(model.data));
  }
  app.get("/api/app-access/apps/:appId/handbooks", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    // A sub-company sees its own copies, its company's (which it follows) and the app's.
    const parent = await parentCompanyOf(m.companyId);
    const rows = await listHandbooks(appRow.id, await scopeChain(m.companyId));
    const scopeOf = (c: string) => (c === "" ? "app" : c === m.companyId ? (parent ? "sub-company" : "company") : "company");
    res.json({
      mode: await getMode(appRow.id, m.companyId), ownMode: await ownMode(appRow.id, m.companyId), ai: aiDown(), format: HANDBOOK_FORMAT,
      canEditAppDefault: m.superAdmin || appRow.companyId === m.companyId, subCompany: !!parent,
      handbooks: rows.map((r) => ({ id: r.id, key: r.key, title: r.title, version: r.version, status: r.status, scope: scopeOf(r.company_id),
        markdown: r.markdown, issues: r.issues, steps: r.spec?.steps?.length ?? 0, createdAt: r.created_at, approvedAt: r.approved_at })),
    });
  }));
  // Save a draft. scope "app" (the app's own handbook, for every company) needs the app's owner or a super-admin.
  app.post("/api/app-access/apps/:appId/handbooks", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const scope = req.body?.scope === "app" ? "" : m.companyId;
    if (scope === "" && !(m.superAdmin || appRow.companyId === m.companyId)) throw new HttpError(403, "Only the app's owner edits its own handbooks; save a copy for your company instead");
    try {
      const row = await saveDraft(appRow.id, scope, String(req.body?.markdown ?? ""), m.userId, await handbookFacts(appRow.id, m.companyId));
      res.json({ id: row.id, key: row.key, version: row.version, issues: row.issues });
    } catch (err: any) { throw new HttpError(400, err.message); }
  }));
  // Check without saving.
  app.post("/api/app-access/apps/:appId/handbooks/check", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const { spec, issues } = parseHandbook(String(req.body?.markdown ?? ""));
    const all = spec ? [...issues, ...validateHandbook(spec, await handbookFacts(appRow.id, m.companyId))] : issues;
    res.json({ key: spec?.key ?? null, title: spec?.title ?? null, steps: spec?.steps.map((s) => ({ id: s.id, name: s.name, who: s.who, from: s.from, to: s.to })) ?? [], states: spec?.states ?? [], issues: all });
  }));
  app.post("/api/app-access/apps/:appId/handbooks/:id/approve", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const scope = req.body?.scope === "app" ? "" : m.companyId;
    if (scope === "" && !(m.superAdmin || appRow.companyId === m.companyId)) throw new HttpError(403, "Only the app's owner approves its own handbooks");
    try { const row = await approveHandbook(String(req.params.id), appRow.id, scope, m.userId, await handbookFacts(appRow.id, m.companyId)); res.json({ id: row.id, version: row.version, status: row.status }); }
    catch (err: any) { throw new HttpError(400, err.message); }
  }));
  app.post("/api/app-access/apps/:appId/handbooks/:id/archive", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const scope = req.body?.scope === "app" ? "" : m.companyId;
    if (scope === "" && !(m.superAdmin || appRow.companyId === m.companyId)) throw new HttpError(403, "Only the app's owner archives its own handbooks");
    try { await archiveHandbook(String(req.params.id), appRow.id, scope); res.json({ archived: true }); }
    catch (err: any) { throw new HttpError(404, err.message); }
  }));
  app.put("/api/app-access/apps/:appId/handbooks/mode", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    // "inherit": a sub-company follows its company's mode again.
    try {
      if (req.body?.mode === "inherit") await clearMode(appRow.id, m.companyId);
      else await setMode(appRow.id, m.companyId, String(req.body?.mode) as Mode, m.userId);
      res.json({ mode: await getMode(appRow.id, m.companyId), ownMode: await ownMode(appRow.id, m.companyId) });
    }
    catch (err: any) { throw new HttpError(400, err.message); }
  }));

  // The Command Centre (server/app-command.ts): on/off, for which app roles, instructions, saved reports.
  app.get("/api/app-access/apps/:appId/command", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const model = await liveModel(appRow.id, m.companyId);
    const own = (await q(`SELECT company_id FROM app_command_settings WHERE app_id = $1 AND company_id = $2`, [appRow.id, m.companyId])).length > 0;
    res.json({
      settings: await getCommandSettings(appRow.id, m.companyId), companyCopy: own,
      canEditAppDefault: m.superAdmin || appRow.companyId === m.companyId,
      // Who may use it: the app's RBAC, actions marked command (Roles & permissions).
      actions: model.actions.filter((a) => a.command).map((a) => ({ key: a.key, name: a.name, roles: a.roles.map((k) => model.roles.find((r) => r.key === k)?.name ?? k) })),
      hasRoles: model.roles.length > 0,
      reports: (await listReports(appRow.id, m.companyId)).map((r) => ({ id: r.id, key: r.key, name: r.name, scope: r.company_id ? "company" : "app", spec: r.spec, updatedAt: r.updated_at })),
      stats: await commandStats(appRow.id, m.companyId), reportFormat: REPORT_FORMAT,
    });
  }));
  // scope "app": the app's own setting for every company (owner or super-admin); else this company's.
  app.put("/api/app-access/apps/:appId/command", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const scope = req.body?.scope === "app" ? "" : m.companyId;
    if (scope === "" && !(m.superAdmin || appRow.companyId === m.companyId)) throw new HttpError(403, "Only the app's owner changes its own setting; save one for your company instead");
    if (req.body?.reset) await resetCommandSettings(appRow.id, m.companyId);
    else await saveCommandSettings(appRow.id, scope, { enabled: !!req.body?.enabled, instructions: String(req.body?.instructions ?? "") }, m.userId);
    res.json({ settings: await getCommandSettings(appRow.id, m.companyId) });
  }));
  app.post("/api/app-access/apps/:appId/command/reports", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const scope = req.body?.scope === "app" ? "" : m.companyId;
    if (scope === "" && !(m.superAdmin || appRow.companyId === m.companyId)) throw new HttpError(403, "Only the app's owner edits its own reports; save a copy for your company instead");
    try { const r = await saveReport(appRow.id, scope, req.body?.spec, m.userId); res.json({ id: r.id, key: r.key }); }
    catch (err: any) { throw new HttpError(400, err.message); }
  }));
  app.delete("/api/app-access/apps/:appId/command/reports/:id", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const scope = req.query.scope === "app" ? "" : m.companyId;
    if (scope === "" && !(m.superAdmin || appRow.companyId === m.companyId)) throw new HttpError(403, "Only the app's owner deletes its own reports");
    try { await deleteReport(appRow.id, scope, String(req.params.id)); res.json({ ok: true }); }
    catch (err: any) { throw new HttpError(404, err.message); }
  }));

  // Email from the app (server/app-email.ts): sender account and limits, email rules, recent sends.
  app.get("/api/app-access/apps/:appId/email", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const accounts = (await storage.getEmailConfigs(m.companyId)).filter((c) => c.companyId === m.companyId)
      .map((c) => ({ id: c.id, name: c.name, fromEmail: c.fromEmail, fromName: c.fromName, isDefault: c.isDefault, isActive: c.isActive }));
    const companyDefault = await pickEmailConfig(m.companyId);
    const platform = companyDefault ? null : await pickEmailConfig(null);
    const { defaultRules, companyRules } = await getRuleSets(appRow.id, m.companyId);
    const model = await liveModel(appRow.id, m.companyId);
    res.json({
      settings: await getEmailSettings(appRow.id, m.companyId),
      accounts,
      fallback: companyDefault ? { kind: "company", name: companyDefault.name, fromEmail: companyDefault.fromEmail }
        : platform ? { kind: "platform", name: platform.name, fromEmail: platform.fromEmail } : null,
      rules: companyRules ?? defaultRules ?? [],
      customized: !!companyRules,
      hasDefault: !!defaultRules,
      roles: model.roles,
      log: await recentLog(appRow.id, m.companyId),
    });
  }));

  app.put("/api/app-access/apps/:appId/email/settings", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    try {
      res.json({ settings: await saveEmailSettings(appRow.id, m.companyId, req.body?.settings ?? req.body, m.userId) });
    } catch (err: any) {
      throw new HttpError(400, err.message);
    }
  }));

  app.put("/api/app-access/apps/:appId/email/rules", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const model = await liveModel(appRow.id, m.companyId);
    const rules = normalizeRules(req.body?.rules, model.roles.length ? model.roles.map((r) => r.key) : undefined);
    const sent = Array.isArray(req.body?.rules) ? req.body.rules.length : 0;
    if (rules.length < sent) throw new HttpError(400, "Each rule needs a name, a collection, a subject and at least one valid recipient");
    await saveRules(appRow.id, m.companyId, rules, m.userId);
    res.json({ rules });
  }));

  // Go back to the app's default email rules (from App Studio).
  app.delete("/api/app-access/apps/:appId/email/rules", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    await deleteCompanyRules(appRow.id, m.companyId);
    res.json({ reset: true });
  }));

  // Standalone (white-labelled) settings for an app in a company.
  app.put("/api/app-access/apps/:appId/standalone", requireAdmin, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const b = req.body ?? {};
    const pathSlug = String(b.pathSlug || "").trim().toLowerCase();
    if (!SLUG_RE.test(pathSlug)) throw new HttpError(400, "The address must be 2–40 lowercase letters, digits or dashes");
    const title = String(b.title || "").trim().slice(0, 80) || null;
    const logoUrl = String(b.logoUrl || "").trim().slice(0, 500) || null;
    if (logoUrl && !/^(https:\/\/|\/)/.test(logoUrl)) throw new HttpError(400, "The logo must be an https:// address or a path on this site");
    const primaryColor = String(b.primaryColor || "").trim() || null;
    if (primaryColor && !COLOR_RE.test(primaryColor)) throw new HttpError(400, "Colour must look like #1f6f5c");
    const layout = b.layout === "centered" ? "centered" : "split";
    const heroSource = HERO_SOURCES.includes(b.heroSource) ? b.heroSource : "pattern";
    const heroImageUrl = String(b.heroImageUrl || "").trim().slice(0, 500) || null;
    if (heroSource === "link" && heroImageUrl && !/^https:\/\//.test(heroImageUrl)) throw new HttpError(400, "The picture link must start with https://");
    if ((heroSource === "ai" || heroSource === "upload") && heroImageUrl && !heroImageUrl.startsWith(`${HERO_URL_PREFIX}/`)) throw new HttpError(400, "Generate or upload the picture first");
    if ((heroSource === "ai" || heroSource === "upload" || heroSource === "link") && !heroImageUrl) throw new HttpError(400, "Add a picture, or choose a pattern or no picture");
    const heroSeed = Number.isInteger(b.heroSeed) ? Math.abs(b.heroSeed) % 1_000_000 : 1;
    const imagePrompt = String(b.imagePrompt || "").trim().slice(0, 600) || null;
    const headline = String(b.headline || "").trim().slice(0, 120) || null;
    const subheadline = String(b.subheadline || "").trim().slice(0, 300) || null;
    const existing = await standaloneRow(appRow.id, m.companyId);
    let domain: string | null = existing?.domain ?? null;
    if (m.superAdmin && "domain" in b) {
      domain = String(b.domain || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") || null;
      if (domain && !DOMAIN_RE.test(domain)) throw new HttpError(400, "That doesn't look like a domain name (e.g. hub.example.com)");
    }
    await q(
      `INSERT INTO app_standalone (app_id, company_id, enabled, path_slug, title, logo_url, primary_color, powered_by, domain, updated_by, updated_at,
                                   layout, hero_source, hero_image_url, hero_seed, image_prompt, headline, subheadline)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), $11, $12, $13, $14, $15, $16, $17)
       ON CONFLICT (app_id, company_id) DO UPDATE SET enabled = $3, path_slug = $4, title = $5, logo_url = $6,
         primary_color = $7, powered_by = $8, domain = $9, updated_by = $10, updated_at = NOW(),
         layout = $11, hero_source = $12, hero_image_url = $13, hero_seed = $14, image_prompt = $15, headline = $16, subheadline = $17`,
      [appRow.id, m.companyId, b.enabled === true, pathSlug, title, logoUrl, primaryColor, b.poweredBy !== false, domain, m.userId,
       layout, heroSource, heroSource === "pattern" || heroSource === "none" ? null : heroImageUrl, heroSeed, imagePrompt, headline, subheadline],
    );
    res.json({ saved: true, url: standaloneUrl({ enabled: b.enabled === true, path_slug: pathSlug, domain }, await loginShortCode(m.companyId)) });
  }));

  // A picture for the sign-in page from a free AI image service (Pollinations.ai, no key; about
  // one image every 45 seconds per server). The image is copied into Zyphos's uploads.
  app.post("/api/app-access/apps/:appId/standalone/generate-image", requireAdmin, aiApiLimiter, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const prompt = String(req.body?.prompt || "").replace(/\s+/g, " ").trim();
    if (prompt.length < 3 || prompt.length > 600) throw new HttpError(400, "Describe the picture in 3–600 characters");
    const seed = crypto.randomInt(1, 1_000_000);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1280&nologo=true&private=true&nofeed=true&seed=${seed}`;
    let r!: globalThis.Response;
    // The free service is sometimes busy (5xx): try once more after a short pause.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        r = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      } catch {
        throw new HttpError(504, "The free image service didn't answer in time. Try again in a minute.");
      }
      if (r.status < 500 || attempt === 1) break;
      await new Promise((ok) => setTimeout(ok, 4000));
    }
    if (r.status === 402 || r.status === 429) {
      const body = await r.json().catch(() => ({} as any));
      const wait = /Retry after (\d+)s/.exec(body?.error?.message || "")?.[1];
      throw new HttpError(429, `The free image service allows one picture about every 45 seconds. Try again${wait ? ` in ${wait} seconds` : " shortly"}.`);
    }
    if (!r.ok) throw new HttpError(502, `The free image service is busy (${r.status}). Try again in a minute, or use a brand pattern or an uploaded picture.`);
    const buf = Buffer.from(await r.arrayBuffer());
    const ext = imageExt(buf);
    if (!ext || buf.length > 10 * 1024 * 1024) throw new HttpError(502, "The image service sent something that isn't a picture. Try again.");
    res.json({ url: saveHeroImage(appRow.id, m.companyId, buf, ext), seed });
  }));

  // An uploaded picture for the sign-in page (JPG, PNG or WebP, up to 5 MB).
  const heroUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      const okExt = /\.(jpe?g|png|webp)$/i.test(file.originalname);
      const okMime = ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype);
      cb(null, okExt && okMime);
    },
  });
  app.post("/api/app-access/apps/:appId/standalone/upload-image", requireAdmin, (req, res, next) => {
    heroUpload.single("image")(req, res, (err: any) => {
      if (err) return res.status(400).json({ message: err.code === "LIMIT_FILE_SIZE" ? "The picture must be 5 MB or smaller" : "Upload failed" });
      next();
    });
  }, handle(async (req, res) => {
    const m = await managedCompany(req);
    const appRow = await appForCompany(String(req.params.appId), m.companyId);
    const file = (req as any).file as { buffer: Buffer } | undefined;
    if (!file) throw new HttpError(400, "Choose a JPG, PNG or WebP picture");
    const ext = imageExt(file.buffer);
    if (!ext) throw new HttpError(400, "That file isn't a JPG, PNG or WebP picture");
    res.json({ url: saveHeroImage(appRow.id, m.companyId, file.buffer, ext) });
  }));

  // Which app each page belongs to, for the Pages list (badges, filter, App Studio lock).
  app.get("/api/app-access/page-apps", requireAdmin, handle(async (req, res) => {
    const w = await who(req);
    const apps = w.superAdmin ? await storage.getCustomApps(null) : w.companyId ? await appsOfCompany(w.companyId) : [];
    const studioApps = new Set((await q(`SELECT app_id FROM app_builder_state`)).map((r) => r.app_id));
    const map: Record<string, { appId: string; appName: string; studio: boolean }> = {};
    for (const a of apps as any[]) {
      for (const id of (a.pageIds as string[]) ?? []) map[id] = { appId: a.id, appName: a.name, studio: studioApps.has(a.id) };
    }
    // Pages App Studio once published and since removed from the app stay locked too.
    for (const r of await q(`SELECT s.app_id, a.name, m.value AS page_id FROM app_builder_state s
                               JOIN custom_apps a ON a.id = s.app_id, jsonb_each_text(s.page_map) m`)) {
      if (!map[r.page_id] && (w.superAdmin || (apps as any[]).some((a) => a.id === r.app_id))) {
        map[r.page_id] = { appId: r.app_id, appName: r.name, studio: true };
      }
    }
    res.json(map);
  }));

  // The signed-in user's apps: for the Zyphos menu, links to standalone apps, and app-only users.
  app.get("/api/my-apps", requireAdmin, handle(async (req, res) => {
    const w = await who(req);
    if (w.superAdmin || !w.companyId) return res.json({ apps: [], appOnlyUrl: null, appPageIds: [] });
    const apps = await appsOfCompany(w.companyId);
    const grants = w.companyAdmin ? null : await grantsFor(w.userId, w.companyId);
    const shortCode = await loginShortCode(w.companyId);
    const out: any[] = [];
    let appOnlyUrl: string | null = null;
    for (const a of apps) {
      if ((a.status ?? "active") !== "active") continue;
      const g = grants ? grants.get(a.id) : null;
      if (grants && !g) continue;
      const all = ((a.pageIds as string[]) ?? []);
      const byAssignment = !g || g.pageIds === "all" ? all : all.filter((id) => (g.pageIds as Set<string>).has(id));
      const allowed = await pagesForAppRoles(w.userId, w.companyId, a.id, w.companyAdmin, byAssignment);
      const pages = (await publishedPagesById(allowed)).filter((p) => p.publishStatus === "published");
      const s = await standaloneRow(a.id, w.companyId);
      const url = (!g || g.standalone) ? standaloneUrl(s, shortCode) : null;
      if (g?.appOnly && url && !appOnlyUrl) appOnlyUrl = url;
      out.push({
        id: a.id, name: s?.title || a.name, icon: a.icon,
        embedded: !g || g.embedded, pages: (!g || g.embedded) ? pages : [],
        standaloneUrl: url,
      });
    }
    const appPageIds = apps.flatMap((a) => (a.pageIds as string[]) ?? []);
    res.json({ apps: out, appOnlyUrl: w.companyAdmin ? null : appOnlyUrl, appPageIds });
  }));

  // Public: the branding of a standalone app, for its sign-in page. Nothing private.
  app.get("/api/app-standalone/resolve", handle(async (req, res) => {
    let row: any;
    if (req.query.host) {
      [row] = await q(`SELECT * FROM app_standalone WHERE enabled AND LOWER(domain) = LOWER($1)`, [String(req.query.host)]);
    } else {
      const company = await storage.getCompanyByShortCode(String(req.query.shortCode || "").toLowerCase());
      if (company) {
        [row] = await q(
          `SELECT s.* FROM app_standalone s JOIN companies c ON c.id = s.company_id
            WHERE s.enabled AND LOWER(s.path_slug) = LOWER($1) AND (c.id = $2 OR c.parent_company_id = $2) LIMIT 1`,
          [String(req.query.slug || ""), company.id],
        );
      }
    }
    if (!row) return res.status(404).json({ message: "App not found" });
    const appRow = await storage.getCustomApp(row.app_id);
    const company = await storage.getCompany(row.company_id);
    if (!appRow || !company) return res.status(404).json({ message: "App not found" });
    res.json({
      appId: appRow.id, companyId: row.company_id, shortCode: await loginShortCode(row.company_id),
      title: row.title || appRow.name, logoUrl: row.logo_url || company.companyLogoUrl || null,
      primaryColor: row.primary_color || null, poweredBy: row.powered_by, onDomain: !!req.query.host,
      pathSlug: row.path_slug, ...design(row),
    });
  }));

  // Guests (server/app-guests.ts) reach only this endpoint and the app's runtime.
  const standaloneAuth = (req: Request, res: Response, next: NextFunction) =>
    (req.session as any)?.userId || !(req.session as any)?.guest ? requireAdmin(req, res, next) : next();
  /** A guest's pages: those of their guest roles (pages with no role rule are for staff only). */
  async function guestPages(g: any) {
    const appRow = await storage.getCustomApp(g.app_id);
    const s = appRow ? await standaloneRow(appRow.id, g.company_id) : null;
    if (!appRow || !s?.enabled || !(await appAvailableTo(appRow as any, g.company_id))) throw new HttpError(403, "This app isn't available.");
    const model = await liveModel(appRow.id, g.company_id);
    const roles = (g.app_roles as string[]).filter((r) => model.roles.some((x) => x.key === r && x.guest));
    const pages = [];
    for (const id of (appRow.pageIds as string[]) ?? []) {
      const allowed = model.pages[id];
      if (!allowed || !allowed.some((r) => roles.includes(r))) continue;
      const p = await storage.getCustomPage(id);
      if (p && p.publishStatus === "published") pages.push({ id: p.id, name: p.name, slug: p.slug, menuIcon: p.menuIcon, content: p.content });
    }
    return { app: { id: appRow.id, name: s.title || appRow.name }, pages, user: { name: g.name ?? "", email: g.email }, guest: true };
  }

  // The pages a signed-in user may open in the standalone app, with their content.
  app.get("/api/app-standalone/:appId/pages", standaloneAuth, handle(async (req, res) => {
    const guest = await currentGuest(req, String(req.params.appId));
    if (guest) return res.json(await guestPages(guest));
    const w = await who(req);
    if (w.superAdmin || !w.companyId) throw new HttpError(403, "Sign in with a company account to use this app.");
    const appRow = await storage.getCustomApp(String(req.params.appId));
    if (!appRow || !(await appAvailableTo(appRow as any, w.companyId))) throw new HttpError(403, "This app isn't available to your company.");
    const s = await standaloneRow(appRow.id, w.companyId);
    if (!s?.enabled) throw new HttpError(403, "This app isn't available to your company.");
    let ids = (appRow.pageIds as string[]) ?? [];
    if (!w.companyAdmin) {
      const g = (await grantsFor(w.userId, w.companyId)).get(appRow.id);
      if (!g || !g.standalone) throw new HttpError(403, "You don't have access to this app. Ask your administrator.");
      if (g.standalonePages !== "all") ids = ids.filter((id) => (g.standalonePages as Set<string>).has(id));
      ids = await pagesForAppRoles(w.userId, w.companyId, appRow.id, false, ids);
    }
    const pages = [];
    for (const id of ids) {
      const p = await storage.getCustomPage(id);
      if (p && p.publishStatus === "published") pages.push({ id: p.id, name: p.name, slug: p.slug, menuIcon: p.menuIcon, content: p.content });
    }
    const pu = await storage.getPlatformUser(w.userId);
    res.json({ app: { id: appRow.id, name: s.title || appRow.name }, pages, user: { name: pu?.name ?? "", email: pu?.emailId ?? "" } });
  }));
}

/** Middleware for the Pages editor endpoints: App Studio pages are edited only in App Studio. */
export async function blockStudioPageEdit(req: Request, res: Response, next: NextFunction) {
  try {
    const pageId = String(req.params.id || req.params.pageId || "");
    // Publishing or unpublishing alone is allowed.
    const keys = Object.keys(req.body ?? {});
    if (req.method === "PATCH" && keys.length > 0 && keys.every((k) => k === "publishStatus")) return next();
    const owner = pageId ? await studioAppOfPage(pageId) : null;
    if (owner) {
      return res.status(409).json({
        message: `This page belongs to the Custom App "${owner.appName}", built in App Studio. Edit it in App Studio (App Builder → ${owner.appName} → Open in App Studio), then publish.`,
        appId: owner.appId, studio: true,
      });
    }
    next();
  } catch (err) {
    next(err);
  }
}
