// Roles and permissions inside a Custom App (Access Control → Custom Apps → Roles & permissions).
//
// An app's access model:
//   roles    — the app's own roles (e.g. Employee, Manager, HR Admin); the default role goes to
//              people who have the app but no app role.
//   pages    — which app roles see each page (no entry: every role).
//   data     — per data collection ("*" for all others) and role: view none/own/department/all,
//              create yes/no, edit none/own/all, delete none/own/all. Enforced by the server.
//   actions  — named permissions (e.g. "approve-leave") given to roles. Pages ask zyphos.can();
//              the server also enforces an action's protected fields (changes to existing records)
//              and agents (runs), and may guard sending email (email: true) and integrations
//              (by name): once an action guards one, only its roles may use it.
// Claude proposes a model in App Studio (draft.access, pages by page key); publishing makes it the
// app's default (pages by page id). Admins edit it per company in Access Control: that saves a
// company copy, which wins over the default (a platform app can differ per company).
// Company admins and super-admins have full access; App Studio's preview can "view as" a role.
// Tables are raw SQL (created at startup), so write with pool queries.
import { parentCompanyOf } from "./company-tree";
import { pool } from "./db";
import { cacheGet, cacheSet, cacheFlushPrefix } from "./cache";

export type Scope = "none" | "own" | "department" | "all";
export type Reach = "none" | "own" | "all";
export type CollectionPerm = { view: Scope; create: boolean; edit: Reach; delete: Reach };
/** guest: a role for people who aren't Zyphos users (candidates), signed in with an access
 *  code (server/app-guests.ts). Never the default role; never given to company users. */
export type AppRole = { key: string; name: string; description?: string; guest?: boolean };
export type AppAction = {
  key: string; name: string; description?: string; roles: string[]; fields: string[]; agents: string[];
  email?: boolean; integrations?: string[];
  /** Holders may invite, list and revoke guests (zyphos.guests). Without any such action only
   *  people with full access (company admins) may. */
  guests?: boolean;
  /** Holders may change the company's details in Zyphos (zyphos.company). Without any such
   *  action only people with full access (company admins) may. */
  company?: boolean;
  /** Holders may use the Command Centre (zyphos.command, server/app-command.ts). Without any
   *  such action only people with full access (company admins) may. */
  command?: boolean;
  /** Holders may switch into the company's sub-companies and work in their data (zyphos.scope).
   *  Company admins always may; sub-company users never leave their own. */
  switchCompany?: boolean;
  /** Holders may add the company's users, give them the app and its roles (only roles they hold
   *  themselves), change and deactivate them (zyphos.users). Company admins always may. */
  users?: boolean;
};
export type AccessModel = {
  roles: AppRole[];
  defaultRole: string | null;
  pages: Record<string, string[]>;
  data: Record<string, Record<string, CollectionPerm>>;
  actions: AppAction[];
};

export const EMPTY_MODEL: AccessModel = { roles: [], defaultRole: null, pages: {}, data: {}, actions: [] };
// For a role with no rule for a collection (and no "*" rule).
const FALLBACK: CollectionPerm = { view: "own", create: true, edit: "own", delete: "none" };
const FULL: CollectionPerm = { view: "all", create: true, edit: "all", delete: "all" };
const SCOPES: Scope[] = ["none", "own", "department", "all"];
const REACHES: Reach[] = ["none", "own", "all"];

async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    client.release();
  }
}

export async function runAppRbacMigration(): Promise<void> {
  await q(`
    CREATE TABLE IF NOT EXISTS app_access_models (
      app_id TEXT NOT NULL,
      company_id TEXT NOT NULL DEFAULT '',
      model JSONB NOT NULL,
      updated_by TEXT,
      updated_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (app_id, company_id)
    );
    ALTER TABLE app_assignments ADD COLUMN IF NOT EXISTS app_roles TEXT[];
    ALTER TABLE app_records ADD COLUMN IF NOT EXISTS owner_department TEXT;
  `);
  // Records written before departments were kept: take the creator's department once.
  await q(`
    UPDATE app_records r SET owner_department = e.department
      FROM platform_users u JOIN employees e ON LOWER(e.email) = LOWER(u.email_id)
     WHERE r.owner_department IS NULL AND r.created_by = u.id AND e.company_id = r.company_id AND e.department IS NOT NULL
  `).catch((err) => console.error("[app-rbac] department backfill", err?.message));
}

const keyOf = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/** Checks and cleans an access model. pageKeys: the pages it may refer to (ids or keys). */
export function normalizeModel(input: any, pageKeys?: string[]): AccessModel {
  if (!input || typeof input !== "object") return { ...EMPTY_MODEL };
  const roles: AppRole[] = [];
  for (const r of Array.isArray(input.roles) ? input.roles.slice(0, 20) : []) {
    const name = String(r?.name || "").trim().slice(0, 60);
    const key = keyOf(r?.key || name);
    if (!name || !key || roles.some((x) => x.key === key)) continue;
    roles.push({ key, name, ...(r.description ? { description: String(r.description).slice(0, 200) } : {}), ...(r.guest === true ? { guest: true } : {}) });
  }
  const roleKeys = new Set(roles.map((r) => r.key));
  const onlyRoles = (list: any) => Array.from(new Set((Array.isArray(list) ? list : []).map((x: any) => keyOf(x)).filter((k: string) => roleKeys.has(k))));

  const pages: Record<string, string[]> = {};
  for (const [page, list] of Object.entries(input.pages && typeof input.pages === "object" ? input.pages : {})) {
    if (pageKeys && !pageKeys.includes(page)) continue;
    const allowed = onlyRoles(list) as string[];
    if (allowed.length < roles.length) pages[page] = allowed; // all roles = no entry
  }

  const data: Record<string, Record<string, CollectionPerm>> = {};
  for (const [collection, perRole] of Object.entries(input.data && typeof input.data === "object" ? input.data : {}).slice(0, 100)) {
    if (collection !== "*" && !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(collection)) continue;
    const out: Record<string, CollectionPerm> = {};
    for (const [role, p] of Object.entries((perRole as any) || {})) {
      if (!roleKeys.has(role) || !p || typeof p !== "object") continue;
      const v = p as any;
      out[role] = {
        view: SCOPES.includes(v.view) ? v.view : FALLBACK.view,
        create: v.create === true,
        edit: REACHES.includes(v.edit) ? v.edit : "none",
        delete: REACHES.includes(v.delete) ? v.delete : "none",
      };
    }
    if (Object.keys(out).length) data[collection] = out;
  }

  const actions: AppAction[] = [];
  for (const a of Array.isArray(input.actions) ? input.actions.slice(0, 50) : []) {
    const name = String(a?.name || "").trim().slice(0, 80);
    const key = keyOf(a?.key || name);
    if (!name || !key || actions.some((x) => x.key === key)) continue;
    const fields = (Array.isArray(a.fields) ? a.fields : []).map((f: any) => String(f).trim())
      .filter((f: string) => /^[A-Za-z][A-Za-z0-9_-]{0,63}\.[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(f)).slice(0, 20);
    const agents = (Array.isArray(a.agents) ? a.agents : []).map((x: any) => String(x).trim().slice(0, 100)).filter(Boolean).slice(0, 10);
    const integrations = (Array.isArray(a.integrations) ? a.integrations : []).map((x: any) => String(x).trim().slice(0, 100)).filter(Boolean).slice(0, 10);
    actions.push({
      key, name, ...(a.description ? { description: String(a.description).slice(0, 200) } : {}), roles: onlyRoles(a.roles) as string[], fields, agents,
      ...(a.email === true ? { email: true } : {}), ...(integrations.length ? { integrations } : {}), ...(a.guests === true ? { guests: true } : {}), ...(a.company === true ? { company: true } : {}),
      ...(a.command === true ? { command: true } : {}),
      ...(a.switchCompany === true ? { switchCompany: true } : {}),
      ...(a.users === true ? { users: true } : {}),
    });
  }

  const staffRoles = roles.filter((r) => !r.guest).map((r) => r.key);
  const defaultRole = staffRoles.includes(keyOf(input.defaultRole)) ? keyOf(input.defaultRole) : staffRoles[0] ?? null;
  return { roles, defaultRole, pages, data, actions };
}

/** companyModel: the company's own copy; defaultModel: what it falls back to, which for a
 *  sub-company is its parent company's copy if it has one, else the app's default. */
export async function getModels(appId: string, companyId: string | null) {
  const parent = companyId ? await parentCompanyOf(companyId) : null;
  const rows = await q(`SELECT company_id, model, updated_at FROM app_access_models WHERE app_id = $1 AND company_id IN ('', $2, $3)`, [appId, companyId ?? "", parent ?? ""]);
  const def = rows.find((r) => r.company_id === "");
  const own = companyId ? rows.find((r) => r.company_id === companyId) : undefined;
  const up = parent ? rows.find((r) => r.company_id === parent) : undefined;
  return {
    defaultModel: up ? (up.model as AccessModel) : def ? (def.model as AccessModel) : null,
    companyModel: own ? (own.model as AccessModel) : null,
  };
}

/** The model in force for an app in a company: the company's copy, else the app's default. */
export async function liveModel(appId: string, companyId: string | null): Promise<AccessModel> {
  const key = `appmodel:${appId}:${companyId ?? ""}`;
  const hit = await cacheGet<AccessModel>(key);
  if (hit) return hit;
  const { defaultModel, companyModel } = await getModels(appId, companyId);
  const model = companyModel ?? defaultModel ?? { ...EMPTY_MODEL };
  await cacheSet(key, model, 30_000);
  return model;
}

export async function saveModel(appId: string, companyId: string, model: AccessModel, userId: string) {
  await q(
    `INSERT INTO app_access_models (app_id, company_id, model, updated_by, updated_at) VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (app_id, company_id) DO UPDATE SET model = $3, updated_by = $4, updated_at = NOW()`,
    [appId, companyId, JSON.stringify(model), userId],
  );
  await cacheFlushPrefix(`appmodel:${appId}:`);
}

export async function deleteCompanyModel(appId: string, companyId: string) {
  await q(`DELETE FROM app_access_models WHERE app_id = $1 AND company_id = $2`, [appId, companyId]);
  await cacheFlushPrefix(`appmodel:${appId}:`);
}

/** At publish: the draft's model (pages by key) becomes the app's default (pages by page id). */
export async function publishDraftModel(appId: string, draftAccess: any, pageMap: Record<string, string>, userId: string) {
  if (!draftAccess) return;
  const m = normalizeModel(draftAccess, Object.keys(pageMap));
  const pages: Record<string, string[]> = {};
  for (const [key, roles] of Object.entries(m.pages)) if (pageMap[key]) pages[pageMap[key]] = roles;
  await saveModel(appId, "", { ...m, pages }, userId);
}

/** The app roles a company user holds, from their own and their Zyphos roles' assignments. */
/** The app roles given to a user in a company; a sub-company also honours its company's assignments. */
export async function assignedAppRoles(userId: string, companyId: string, appId: string): Promise<string[] | null> {
  const parent = await parentCompanyOf(companyId);
  const rows = await q(
    `SELECT a.app_roles FROM app_assignments a
      WHERE a.company_id = ANY($1) AND a.app_id = $3 AND (
        (a.target_type = 'user' AND a.target_id = $2) OR
        (a.target_type = 'role' AND a.target_id IN (
          SELECT ur.role_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $2 AND r.status = 'active')))`,
    [[companyId, ...(parent ? [parent] : [])], userId, appId],
  );
  if (rows.length === 0) return null;
  return Array.from(new Set(rows.flatMap((r) => (r.app_roles as string[] | null) ?? [])));
}

export type Perms = {
  full: boolean;
  roles: string[];
  data: (collection: string) => CollectionPerm;
  can: (action: string) => boolean;
  canPage: (page: string) => boolean;
  protectedBy: (collection: string, field: string) => AppAction[];
  agentAllowed: (agentName: string) => boolean;
  emailAllowed: () => boolean;
  integrationAllowed: (integration: { id: string; name: string }) => boolean;
  guestsAllowed: () => boolean;
  companyAllowed: () => boolean;
  commandAllowed: () => boolean;
  switchAllowed: () => boolean;
  usersAllowed: () => boolean;
  summary: () => any;
};

const rank = <T extends string>(order: T[], v: T) => order.indexOf(v);
const maxOf = <T extends string>(order: T[], a: T, b: T) => (rank(order, a) >= rank(order, b) ? a : b);

/** Permissions for holders of these app roles (full = no limits). */
export function permsFor(model: AccessModel, roles: string[] | null, full: boolean, asGuest = false): Perms {
  const hasModel = model.roles.length > 0;
  const isFull = full || !hasModel;
  const known = new Set(model.roles.map((r) => r.key));
  const guestRoles = new Set(model.roles.filter((r) => r.guest).map((r) => r.key));
  // Company users never hold guest roles; guests hold only guest roles (guestPerms below).
  let held = (roles ?? []).filter((r) => known.has(r) && guestRoles.has(r) === asGuest);
  if (!isFull && !asGuest && held.length === 0 && model.defaultRole) held = [model.defaultRole];

  const dataPerm = (collection: string): CollectionPerm => {
    if (isFull) return FULL;
    if (held.length === 0) return { view: "none", create: false, edit: "none", delete: "none" };
    let out: CollectionPerm | null = null;
    for (const role of held) {
      const p = model.data[collection]?.[role] ?? model.data["*"]?.[role] ?? FALLBACK;
      out = out ? {
        view: maxOf(SCOPES, out.view, p.view), create: out.create || p.create,
        edit: maxOf(REACHES, out.edit, p.edit), delete: maxOf(REACHES, out.delete, p.delete),
      } : { ...p };
    }
    return out!;
  };
  const can = (action: string) => {
    if (isFull) return true;
    const a = model.actions.find((x) => x.key === keyOf(action));
    return !!a && a.roles.some((r) => held.includes(r));
  };
  const canPage = (page: string) => {
    if (isFull) return true;
    const allowed = model.pages[page];
    return !allowed || allowed.some((r) => held.includes(r));
  };
  const protectedBy = (collection: string, field: string) => model.actions.filter((a) => a.fields.includes(`${collection}.${field}`));
  const agentAllowed = (agentName: string) => {
    const guarding = model.actions.filter((a) => a.agents.some((x) => x === agentName || x === agentName.replace(/_Agent$/, "")));
    return isFull || guarding.length === 0 || guarding.some((a) => a.roles.some((r) => held.includes(r)));
  };
  // Like agents: free for everyone with the app until an action guards it.
  const guardedBy = (guarding: AppAction[]) => isFull || guarding.length === 0 || guarding.some((a) => a.roles.some((r) => held.includes(r)));
  const emailAllowed = () => guardedBy(model.actions.filter((a) => a.email));
  const integrationAllowed = (i: { id: string; name: string }) =>
    guardedBy(model.actions.filter((a) => (a.integrations ?? []).some((x) => x === i.id || x.toLowerCase() === i.name.toLowerCase())));
  const guestsAllowed = () => isFull || model.actions.some((a) => a.guests && a.roles.some((r) => held.includes(r)));
  const companyAllowed = () => isFull || model.actions.some((a) => a.company && a.roles.some((r) => held.includes(r)));
  const commandAllowed = () => isFull || model.actions.some((a) => a.command && a.roles.some((r) => held.includes(r)));
  const switchAllowed = () => isFull || model.actions.some((a) => a.switchCompany && a.roles.some((r) => held.includes(r)));
  const usersAllowed = () => isFull || model.actions.some((a) => a.users && a.roles.some((r) => held.includes(r)));
  const summary = () => ({
    full: isFull,
    roles: held.map((k) => model.roles.find((r) => r.key === k)).filter(Boolean),
    actions: isFull ? model.actions.map((a) => a.key) : model.actions.filter((a) => a.roles.some((r) => held.includes(r))).map((a) => a.key),
    email: emailAllowed(),
    company: companyAllowed(),
    command: commandAllowed(),
    switchCompany: switchAllowed(),
    users: usersAllowed(),
    data: Object.fromEntries(Array.from(new Set([...Object.keys(model.data), "*"])).map((c) => [c, dataPerm(c)])),
  });
  return { full: isFull, roles: held, data: dataPerm, can, canPage, protectedBy, agentAllowed, emailAllowed, integrationAllowed, guestsAllowed, companyAllowed, commandAllowed, switchAllowed, usersAllowed, summary };
}

/** A guest's permissions: only the model's guest roles they were invited with, never more than
 *  their own records (plus reference lists), and no agents, integrations, email or invites. */
export function guestPerms(model: AccessModel, invitedRoles: string[]): Perms | null {
  const guestRoles = model.roles.filter((r) => r.guest).map((r) => r.key);
  let roles = invitedRoles.filter((r) => guestRoles.includes(r));
  if (!roles.length) roles = guestRoles.slice(0, 1);
  if (!roles.length) return null;
  const base = permsFor(model, roles, false, true);
  // Collections the model doesn't mention for a guest role are closed to guests (company users
  // fall back to "own"): a guest must not add records that staff then see.
  const configured = (c: string) => roles.some((r) => model.data[c]?.[r] || model.data["*"]?.[r]);
  const cap = (p: CollectionPerm): CollectionPerm => ({
    view: p.view === "none" ? "none" : "own", create: p.create,
    edit: p.edit === "none" ? "none" : "own", delete: p.delete === "none" ? "none" : "own",
  });
  const data = (c: string): CollectionPerm => (configured(c) ? cap(base.data(c)) : { view: "none", create: false, edit: "none", delete: "none" });
  return {
    ...base, full: false, data,
    // Guests see only pages that list a guest role (a page with no rule is for staff).
    canPage: (page: string) => !!model.pages[page]?.some((r) => roles.includes(r)),
    agentAllowed: () => false, emailAllowed: () => false, integrationAllowed: () => false, guestsAllowed: () => false, companyAllowed: () => false, commandAllowed: () => false, switchAllowed: () => false, usersAllowed: () => false,
    summary: () => {
      const s = base.summary();
      return { ...s, full: false, guest: true, email: false, command: false, switchCompany: false, users: false, data: Object.fromEntries(Object.keys(s.data).map((c) => [c, data(c)])) };
    },
  };
}

/** The department of the employee record with this email in the company (for "department" scope). */
export async function departmentOf(email: string | null | undefined, companyId: string | null): Promise<string | null> {
  if (!email || !companyId) return null;
  const [row] = await q(`SELECT department FROM employees WHERE LOWER(email) = LOWER($1) AND company_id = $2 LIMIT 1`, [email, companyId]);
  return row?.department || null;
}
