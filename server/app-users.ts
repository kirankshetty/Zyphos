// Users of a Custom App, managed from the app itself (zyphos.users): a company's administrators,
// and app roles with an action marked `users`, add Zyphos users to the company or sub-company they
// work in, give them the app with app roles, change and deactivate them, and send set-password
// links, without Zyphos's own admin pages. Roles & permissions are edited with zyphos.roles
// (routes in app-runtime.ts, administrators only).
//
// A new user gets an unusable random password and an email with a link to /setup-password
// (token hashed in app_user_invites, 7 days, one use); after setting it they're sent to the app's
// sign-in address. Changes are logged in app_user_log.
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { pool } from "./db";
import { storage } from "./storage";
import { cacheDel } from "./cache";
import { parentCompanyOf } from "./company-tree";
import { isCompanyAdmin, loginShortCode } from "./app-access";
import { sendAppEmail, EmailRefused } from "./app-email";
import type { AccessModel } from "./app-rbac";

export class UsersForbidden extends Error {}

const INVITE_DAYS = 7;
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    client.release();
  }
}

export async function runAppUsersMigration(): Promise<void> {
  await q(`
    CREATE TABLE IF NOT EXISTS app_user_invites (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      app_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      next_url TEXT,
      expires_at TIMESTAMP NOT NULL,
      used_at TIMESTAMP,
      created_by TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS app_user_invites_user ON app_user_invites (user_id);
    CREATE TABLE IF NOT EXISTS app_user_log (
      id SERIAL PRIMARY KEY,
      app_id TEXT, company_id TEXT, actor_id TEXT, user_id TEXT, action TEXT, detail JSONB,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);
}

/** Who is managing: full access (company admins) or a role holder with the `users` action. */
export type UserManager = { userId: string; full: boolean; roles: string[] };
export type UsersScope = { appId: string; appName: string; companyId: string; model: AccessModel; origin: string };

const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
const clean = (v: unknown, max = 120) => (v == null ? "" : String(v).replace(/[\r\n\t]+/g, " ").trim().slice(0, max));

/** Users of the working company: a sub-company's own users, or the company's (not its sub-companies'). */
async function scopeSql(companyId: string): Promise<{ where: string; top: string; sub: string | null }> {
  const parent = await parentCompanyOf(companyId);
  return parent
    ? { where: "u.sub_company_id = $1", top: parent, sub: companyId }
    : { where: "u.company_id = $1 AND u.sub_company_id IS NULL", top: companyId, sub: null };
}

async function administratorRoleId(): Promise<string | null> {
  const [r] = await q(`SELECT id FROM roles WHERE name = 'Administrator' AND status = 'active' ORDER BY company_id NULLS FIRST LIMIT 1`);
  return r?.id ?? null;
}

/** Where the company's people sign in to this app: its standalone address, else the company's Zyphos sign-in. */
export async function signInUrl(appId: string, companyId: string, origin: string): Promise<string> {
  const parent = await parentCompanyOf(companyId);
  const rows = await q(`SELECT company_id, enabled, domain, path_slug FROM app_standalone WHERE app_id = $1 AND company_id = ANY($2) AND enabled`, [appId, [companyId, ...(parent ? [parent] : [])]]);
  const s = rows.find((r) => r.company_id === companyId) ?? rows[0];
  const code = await loginShortCode(companyId);
  if (s?.domain) return `https://${s.domain}/`;
  if (s && code) return `${origin}/${code}/${s.path_slug}`;
  return code ? `${origin}/${code}` : `${origin}/`;
}

function staffRoles(model: AccessModel) {
  return model.roles.filter((r) => !r.guest);
}

/** The company's users and their access to this app. */
export async function listUsers(s: UsersScope) {
  const sc = await scopeSql(s.companyId);
  const companies = [s.companyId, ...(sc.sub ? [sc.top] : [])];
  const rows = await q(
    `SELECT u.id, u.code, u.name, u.email_id, u.mobile_number, u.designation, u.location, u.status, u.created_at,
       EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name = 'Administrator' AND r.status = 'active') AS admin,
       (SELECT json_agg(json_build_object('roles', a.app_roles, 'mode', a.mode, 'appOnly', a.app_only, 'direct', a.target_type = 'user' AND a.company_id = $1))
          FROM app_assignments a WHERE a.app_id = $2 AND a.company_id = ANY($3) AND (
            (a.target_type = 'user' AND a.target_id = u.id) OR
            (a.target_type = 'role' AND a.target_id IN (SELECT ur.role_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.status = 'active')))) AS grants,
       EXISTS (SELECT 1 FROM app_user_invites i WHERE i.user_id = u.id AND i.used_at IS NULL AND i.expires_at > NOW()) AS invite_pending
     FROM platform_users u WHERE ${sc.where} ORDER BY LOWER(u.name) LIMIT 2000`,
    [s.companyId, s.appId, companies],
  );
  const known = new Set(staffRoles(s.model).map((r) => r.key));
  return rows.map((r) => {
    const grants = (r.grants as any[] | null) ?? [];
    const direct = grants.find((g) => g.direct);
    const appRoles = Array.from(new Set(grants.flatMap((g) => (g.roles as string[] | null) ?? []))).filter((k) => known.has(k));
    return {
      id: r.id as string, code: r.code as string, name: r.name as string, email: r.email_id as string,
      mobile: r.mobile_number ?? null, designation: r.designation ?? null, location: r.location ?? null,
      status: r.status === "active" ? "active" : "inactive", admin: !!r.admin,
      hasApp: !!r.admin || grants.length > 0,
      appRoles: appRoles.length || !grants.length ? appRoles : (s.model.defaultRole ? [s.model.defaultRole] : []),
      mode: direct ? (direct.mode === "standalone" ? "standalone" : "embedded") : grants[0]?.mode ?? null,
      // Given through a Zyphos role (Access Control) rather than here: shown, changed there.
      throughZyphosRole: grants.some((g) => !g.direct),
      invitePending: !!r.invite_pending,
      createdAt: r.created_at,
    };
  });
}

async function userInScope(s: UsersScope, userId: string) {
  const sc = await scopeSql(s.companyId);
  const [u] = await q(`SELECT u.* FROM platform_users u WHERE ${sc.where} AND u.id = $2`, [s.companyId, userId]);
  if (!u) throw new UsersForbidden("That isn't one of this company's users.");
  return u;
}

/** Roles a manager may give: any staff role (administrators), else only the roles they hold. */
function checkRoles(s: UsersScope, by: UserManager, input: unknown): string[] {
  const staff = staffRoles(s.model).map((r) => r.key);
  const list = Array.from(new Set((Array.isArray(input) ? input : input ? [input] : []).map((x) => String(x))));
  const unknown = list.filter((k) => !staff.includes(k));
  if (unknown.length) throw new EmailRefused(`Unknown app role: ${unknown.join(", ")}. Roles: ${staff.join(", ")}`);
  if (!by.full) {
    const beyond = list.filter((k) => !by.roles.includes(k));
    if (beyond.length) throw new UsersForbidden(`You can only give roles you hold yourself (not ${beyond.join(", ")}).`);
  }
  return list;
}

async function setAppAccess(s: UsersScope, userId: string, roles: string[], mode: "standalone" | "embedded", by: string) {
  await q(`DELETE FROM app_assignments WHERE app_id = $1 AND company_id = $2 AND target_type = 'user' AND target_id = $3`, [s.appId, s.companyId, userId]);
  await q(
    `INSERT INTO app_assignments (app_id, company_id, target_type, target_id, page_ids, mode, app_only, created_by, app_roles)
     VALUES ($1, $2, 'user', $3, NULL, $4, $5, $6, $7)`,
    [s.appId, s.companyId, userId, mode, mode === "standalone", by, roles],
  );
}

async function setAdministrator(userId: string, on: boolean) {
  const roleId = await administratorRoleId();
  if (!roleId) throw new EmailRefused("Zyphos has no Administrator role.");
  await q(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2`, [userId, roleId]);
  if (on) await q(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [userId, roleId]);
  await cacheDel(`perms:${userId}`);
}

async function log(s: UsersScope, actor: string, userId: string, action: string, detail: Record<string, unknown>) {
  await q(`INSERT INTO app_user_log (app_id, company_id, actor_id, user_id, action, detail) VALUES ($1, $2, $3, $4, $5, $6)`,
    [s.appId, s.companyId, actor, userId, action, JSON.stringify(detail)]);
}

/** A new set-password link (earlier unused ones stop working), emailed to the user.
 *  The link itself is returned only for someone who has never set a password. */
async function sendInvite(s: UsersScope, user: any, by: string, kind: "welcome" | "reset") {
  const neverSet = kind === "welcome" || (await q(
    `SELECT 1 FROM app_user_invites WHERE user_id = $1 HAVING COUNT(*) > 0 AND COUNT(used_at) = 0`, [user.id])).length > 0;
  await q(`UPDATE app_user_invites SET expires_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [user.id]);
  const token = crypto.randomBytes(32).toString("base64url");
  const next = await signInUrl(s.appId, s.companyId, s.origin);
  await q(`INSERT INTO app_user_invites (token_hash, user_id, app_id, company_id, next_url, expires_at, created_by) VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '${INVITE_DAYS} days', $6)`,
    [hashToken(token), user.id, s.appId, s.companyId, next, by]);
  const link = `${s.origin}/setup-password?token=${token}`;
  const company = await storage.getCompany(s.companyId);
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const intro = kind === "welcome"
    ? `${esc(company?.orgName ?? "Your company")} has given you access to ${esc(s.appName)}.`
    : `Here is a link to set a new password for ${esc(s.appName)}.`;
  let sent = { sent: 0, notDelivered: 1, status: "failed" } as any;
  try {
    sent = await sendAppEmail({
      appId: s.appId, appName: s.appName, companyId: s.companyId, env: "live", userId: by, guestNotice: true,
      to: [user.email_id],
      subject: kind === "welcome" ? `Your ${s.appName} account` : `Set your ${s.appName} password`,
      html: `<p>Hello ${esc(user.name)},</p><p>${intro}</p><p><a href="${esc(link)}">Set your password</a> (the link works once, for ${INVITE_DAYS} days).</p><p>Then sign in at <a href="${esc(next)}">${esc(next)}</a> with ${esc(user.email_id)}.</p>`,
    });
  } catch (e: any) {
    sent = { sent: 0, notDelivered: 1, status: "failed", note: e?.message };
  }
  const delivered = (sent.sent ?? 0) > 0;
  return {
    emailed: delivered,
    ...(delivered ? {} : { note: sent.note ?? "The email could not be sent." }),
    ...(neverSet && !delivered ? { link } : {}),
    signIn: next,
  };
}

/** { name, email, mobile?, designation?, location?, appRoles?, mode?: standalone|embedded, admin?, invite? (default true) } */
export async function createUser(s: UsersScope, by: UserManager, input: any) {
  const name = clean(input?.name);
  const email = clean(input?.email, 200).toLowerCase();
  if (!name) throw new EmailRefused("A user needs a name");
  if (!EMAIL_RE.test(email)) throw new EmailRefused("A user needs a valid email address");
  if (input?.admin === true && !by.full) throw new UsersForbidden("Only administrators can make someone an administrator.");
  const roles = checkRoles(s, by, input?.appRoles ?? (s.model.defaultRole ? [s.model.defaultRole] : []));
  if (await storage.getUserByEmail(email)) throw new EmailRefused("That address belongs to a Zyphos platform administrator.");
  const existing = await storage.getPlatformUserByEmail(email);
  if (existing) {
    const sc = await scopeSql(s.companyId);
    const mine = sc.sub ? existing.subCompanyId === sc.sub : existing.companyId === sc.top && !existing.subCompanyId;
    throw new EmailRefused(mine ? "That person is already a user here: change them instead." : "That address already has a Zyphos account in another company.");
  }
  const sc = await scopeSql(s.companyId);
  const mode = input?.mode === "embedded" ? "embedded" : input?.mode === "standalone" ? "standalone" : await defaultMode(s);
  const password = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
  let user: any = null;
  for (let i = 0; i < 5 && !user; i++) {
    const code = "USR-" + crypto.randomBytes(4).toString("hex").toUpperCase();
    [user] = await q(
      `INSERT INTO platform_users (code, name, designation, email_id, mobile_number, location, password, status, company_id, sub_company_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9) ON CONFLICT (code) DO NOTHING RETURNING *`,
      [code, name, clean(input?.designation) || "Member", email, clean(input?.mobile, 20) || null, clean(input?.location) || null, password, sc.top, sc.sub],
    );
  }
  if (!user) throw new Error("Could not create the user; try again.");
  await setAppAccess(s, user.id, roles, mode, by.userId);
  if (input?.admin === true) await setAdministrator(user.id, true);
  await log(s, by.userId, user.id, "create", { email, roles, mode, admin: input?.admin === true });
  const invite = input?.invite === false ? null : await sendInvite(s, user, by.userId, "welcome");
  const out = (await listUsers(s)).find((u) => u.id === user.id);
  return { user: out, invite };
}

async function defaultMode(s: UsersScope): Promise<"standalone" | "embedded"> {
  const parent = await parentCompanyOf(s.companyId);
  const rows = await q(`SELECT 1 FROM app_standalone WHERE app_id = $1 AND company_id = ANY($2) AND enabled`, [s.appId, [s.companyId, ...(parent ? [parent] : [])]]);
  return rows.length ? "standalone" : "embedded";
}

/** { name?, designation?, mobile?, location?, status?: active|inactive, appRoles?, mode?, admin?, hasApp?: false removes the app } */
export async function updateUser(s: UsersScope, by: UserManager, userId: string, input: any) {
  const u = await userInScope(s, userId);
  const self = userId === by.userId;
  const targetAdmin = await isCompanyAdmin(userId);
  if (!by.full && targetAdmin) throw new UsersForbidden("Only administrators can change an administrator.");
  const changes: Record<string, unknown> = {};

  const fields: Record<string, string> = { name: "name", designation: "designation", mobile: "mobile_number", location: "location" };
  for (const [k, col] of Object.entries(fields)) {
    if (input?.[k] === undefined) continue;
    const v = clean(input[k], k === "mobile" ? 20 : 120);
    if (k === "name" && !v) throw new EmailRefused("A user needs a name");
    await q(`UPDATE platform_users SET ${col} = $2 WHERE id = $1`, [userId, v || (k === "designation" ? "Member" : null)]);
    changes[k] = v;
  }

  if (input?.status !== undefined) {
    const status = input.status === "active" ? "active" : input.status === "inactive" ? "inactive" : null;
    if (!status) throw new EmailRefused("status must be active or inactive");
    if (self && status === "inactive") throw new UsersForbidden("You can't deactivate yourself.");
    if (status !== u.status) {
      await q(`UPDATE platform_users SET status = $2 WHERE id = $1`, [userId, status]);
      if (status === "inactive") await q(`DELETE FROM session WHERE sess->>'userId' = $1`, [userId]).catch(() => undefined);
      changes.status = status;
    }
  }

  if (input?.admin !== undefined) {
    if (!by.full) throw new UsersForbidden("Only administrators can make someone an administrator.");
    if (self && input.admin !== true) throw new UsersForbidden("You can't remove your own administrator access.");
    await setAdministrator(userId, input.admin === true);
    changes.admin = input.admin === true;
  }

  if (input?.hasApp === false) {
    if (self) throw new UsersForbidden("You can't take the app away from yourself.");
    await q(`DELETE FROM app_assignments WHERE app_id = $1 AND company_id = $2 AND target_type = 'user' AND target_id = $3`, [s.appId, s.companyId, userId]);
    changes.hasApp = false;
  } else if (input?.appRoles !== undefined || input?.mode !== undefined || input?.hasApp === true) {
    if (self && !by.full) throw new UsersForbidden("You can't change your own roles.");
    const [cur] = await q(`SELECT app_roles, mode FROM app_assignments WHERE app_id = $1 AND company_id = $2 AND target_type = 'user' AND target_id = $3 LIMIT 1`, [s.appId, s.companyId, userId]);
    const roles = input?.appRoles !== undefined ? checkRoles(s, by, input.appRoles) : ((cur?.app_roles as string[]) ?? (s.model.defaultRole ? [s.model.defaultRole] : []));
    const mode = input?.mode === "embedded" || input?.mode === "standalone" ? input.mode : cur?.mode === "standalone" || cur?.mode === "embedded" ? cur.mode : await defaultMode(s);
    await setAppAccess(s, userId, roles, mode, by.userId);
    changes.appRoles = roles;
    changes.mode = mode;
  }

  await cacheDel(`perms:${userId}`);
  if (Object.keys(changes).length) await log(s, by.userId, userId, "update", changes);
  return { user: (await listUsers(s)).find((x) => x.id === userId) };
}

/** A new set-password link by email (for a forgotten password, or an invitation that expired). */
export async function resendInvite(s: UsersScope, by: UserManager, userId: string) {
  const u = await userInScope(s, userId);
  if (!by.full && (await isCompanyAdmin(userId))) throw new UsersForbidden("Only administrators can change an administrator.");
  if (u.status !== "active") throw new EmailRefused("Reactivate the user first.");
  const invite = await sendInvite(s, u, by.userId, "reset");
  await log(s, by.userId, userId, "invite", { emailed: invite.emailed });
  return { invite };
}

// ─── /setup-password with an app invitation (routes.ts) ──────────────────────

export async function inviteInfo(token: string): Promise<{ name: string; email: string; app: string; next: string | null } | "expired" | null> {
  const [i] = await q(
    `SELECT i.*, u.name, u.email_id, u.status, a.name AS app_name FROM app_user_invites i
       JOIN platform_users u ON u.id = i.user_id LEFT JOIN custom_apps a ON a.id = i.app_id WHERE i.token_hash = $1`,
    [hashToken(token)],
  );
  if (!i || i.used_at || i.status !== "active") return null;
  if (new Date(i.expires_at) < new Date()) return "expired";
  return { name: i.name, email: i.email_id, app: i.app_name ?? "", next: i.next_url ?? null };
}

export async function acceptInvite(token: string, password: string): Promise<boolean> {
  const info = await inviteInfo(token);
  if (!info || info === "expired") return false;
  const hashed = await bcrypt.hash(password, 10);
  const [i] = await q(`UPDATE app_user_invites SET used_at = NOW() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id, app_id, company_id`, [hashToken(token)]);
  if (!i) return false;
  await q(`UPDATE platform_users SET password = $2 WHERE id = $1`, [i.user_id, hashed]);
  await q(`UPDATE app_user_invites SET expires_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [i.user_id]);
  await q(`INSERT INTO app_user_log (app_id, company_id, actor_id, user_id, action, detail) VALUES ($1, $2, $3, $3, 'password-set', '{}')`, [i.app_id, i.company_id, i.user_id]);
  return true;
}
