// Email from Custom Apps.
//
// - Pages send with zyphos.email({ to, subject, text | html, data }) (app-runtime.ts route).
// - Email rules send on their own when app records change: "when a leave-request changes to
//   approved, email its creator". Claude proposes rules in App Studio (draft.emailRules, rule
//   set_email_rules); publish makes them the app's default (company_id ''); admins edit a
//   per-company copy in Access Control → Custom Apps, which wins (like app-rbac.ts).
// - Per app and company: which email account sends (Email Service), the From name and Reply-to,
//   whether addresses outside the company are allowed, and how many emails a user may send an hour.
//
// The account is the app's chosen one, else the company's default, else the platform's own.
// In the App Studio preview (env "draft") an email goes only to the person previewing, unless
// some of its recipients are test inboxes listed in EMAIL_ALLOWED_RECIPIENTS (server/mailer.ts):
// then it goes to those. With EMAIL_DELIVERY=allowlist (a dev server), listed recipients count as
// the company's own people too, so apps can be tried end to end with test inboxes.
// Every send is logged in app_email_log. EMAIL_DELIVERY=off still applies (createMailTransport).
// Tables are raw SQL (created at startup): write with pool queries.
import { pool } from "./db";
import { storage } from "./storage";
import { createMailTransport, deliveryMode, isAllowedRecipient } from "./mailer";
import { assignedAppRoles } from "./app-rbac";
import { cacheGet, cacheSet, cacheFlushPrefix } from "./cache";
import type { EmailConfig } from "@shared/schema";

async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const client = await pool.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    client.release();
  }
}

export async function runAppEmailMigration(): Promise<void> {
  await q(`
    CREATE TABLE IF NOT EXISTS app_email_settings (
      app_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      email_config_id TEXT,
      from_name TEXT,
      reply_to TEXT,
      allow_external BOOLEAN NOT NULL DEFAULT false,
      hourly_limit INTEGER NOT NULL DEFAULT 20,
      updated_by TEXT,
      updated_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (app_id, company_id)
    );
    CREATE TABLE IF NOT EXISTS app_email_rules (
      app_id TEXT NOT NULL,
      company_id TEXT NOT NULL DEFAULT '',
      rules JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_by TEXT,
      updated_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (app_id, company_id)
    );
    CREATE TABLE IF NOT EXISTS app_email_log (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
      app_id TEXT NOT NULL,
      company_id TEXT,
      env TEXT NOT NULL,
      user_id TEXT,
      rule_key TEXT,
      recipients TEXT[] NOT NULL DEFAULT '{}',
      subject TEXT,
      status TEXT NOT NULL,
      error TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS app_email_log_recent ON app_email_log (app_id, company_id, created_at DESC);
    ALTER TABLE app_email_log ADD COLUMN IF NOT EXISTS attachments JSONB;
    CREATE INDEX IF NOT EXISTS app_email_log_user ON app_email_log (user_id, created_at DESC);
    ALTER TABLE custom_apps ADD COLUMN IF NOT EXISTS integration_ids TEXT[] DEFAULT '{}';
  `);
}

// ─── Email accounts ──────────────────────────────────────────────────────────

/** The account a company's mail goes out through: its default (or newest) active account.
 *  companyId null: the platform's own accounts (those without a company). */
export async function pickEmailConfig(companyId: string | null): Promise<EmailConfig | null> {
  const all = await storage.getEmailConfigs(companyId);
  const mine = all.filter((c) => c.isActive && (companyId ? c.companyId === companyId : !c.companyId));
  return mine.find((c) => c.isDefault) ?? mine[0] ?? null;
}

export function transportFor(cfg: EmailConfig) {
  return createMailTransport({
    host: cfg.host,
    port: cfg.port || 587,
    secure: cfg.encryption === "ssl",
    auth: { user: cfg.username, pass: cfg.password },
  });
}

// ─── Settings ────────────────────────────────────────────────────────────────

export type AppEmailSettings = {
  emailConfigId: string | null;
  fromName: string | null;
  replyTo: string | null;
  allowExternal: boolean;
  hourlyLimit: number;
};
const DEFAULT_SETTINGS: AppEmailSettings = { emailConfigId: null, fromName: null, replyTo: null, allowExternal: false, hourlyLimit: 20 };
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

export async function getEmailSettings(appId: string, companyId: string | null): Promise<AppEmailSettings> {
  const [r] = await q(`SELECT * FROM app_email_settings WHERE app_id = $1 AND company_id = $2`, [appId, companyId ?? ""]);
  if (!r) return { ...DEFAULT_SETTINGS };
  return { emailConfigId: r.email_config_id, fromName: r.from_name, replyTo: r.reply_to, allowExternal: r.allow_external, hourlyLimit: r.hourly_limit };
}

export async function saveEmailSettings(appId: string, companyId: string, input: any, userId: string): Promise<AppEmailSettings> {
  const s: AppEmailSettings = {
    emailConfigId: input?.emailConfigId ? String(input.emailConfigId) : null,
    fromName: String(input?.fromName ?? "").trim().slice(0, 80) || null,
    replyTo: String(input?.replyTo ?? "").trim().slice(0, 200) || null,
    allowExternal: input?.allowExternal === true,
    hourlyLimit: Math.min(Math.max(Math.round(Number(input?.hourlyLimit) || 20), 1), 500),
  };
  if (s.replyTo && !EMAIL_RE.test(s.replyTo)) throw new Error("Reply-to must be an email address");
  if (s.emailConfigId) {
    const cfg = await storage.getEmailConfig(s.emailConfigId);
    if (!cfg || (cfg.companyId ?? null) !== companyId) throw new Error("Choose one of this company's email accounts");
  }
  await q(
    `INSERT INTO app_email_settings (app_id, company_id, email_config_id, from_name, reply_to, allow_external, hourly_limit, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     ON CONFLICT (app_id, company_id) DO UPDATE SET email_config_id = $3, from_name = $4, reply_to = $5, allow_external = $6,
       hourly_limit = $7, updated_by = $8, updated_at = NOW()`,
    [appId, companyId, s.emailConfigId, s.fromName, s.replyTo, s.allowExternal, s.hourlyLimit, userId],
  );
  return s;
}

// ─── Rules ───────────────────────────────────────────────────────────────────

export type RecipientRef = { type: "creator" | "field" | "role" | "email"; value?: string };
export type EmailRule = {
  key: string;
  name: string;
  enabled: boolean;
  collection: string;
  event: "created" | "updated" | "deleted";
  // Only when this field equals this value (for "updated": when it changes to it).
  when?: { field: string; equals: string } | null;
  to: RecipientRef[];
  subject: string;
  body: string; // text with {{field}} placeholders; {{_appName}}, {{_link}} are filled too
};

const keyOf = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function normalizeRules(input: any, roleKeys?: string[]): EmailRule[] {
  const out: EmailRule[] = [];
  for (const r of Array.isArray(input) ? input.slice(0, 30) : []) {
    const name = String(r?.name || "").trim().slice(0, 80);
    const key = keyOf(r?.key || name);
    const collection = String(r?.collection || "").trim();
    if (!name || !key || out.some((x) => x.key === key) || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(collection)) continue;
    const event = ["created", "updated", "deleted"].includes(r.event) ? r.event : "created";
    const field = String(r?.when?.field ?? "").trim();
    const when = field && FIELD_RE.test(field) ? { field, equals: String(r.when.equals ?? "").slice(0, 200) } : null;
    const to: RecipientRef[] = [];
    for (const t of Array.isArray(r.to) ? r.to.slice(0, 10) : []) {
      const type = t?.type;
      const value = String(t?.value ?? "").trim();
      if (type === "creator") to.push({ type });
      else if (type === "field" && FIELD_RE.test(value)) to.push({ type, value });
      else if (type === "role" && value && (!roleKeys || roleKeys.includes(keyOf(value)))) to.push({ type, value: keyOf(value) });
      else if (type === "email" && EMAIL_RE.test(value)) to.push({ type, value: value.toLowerCase() });
    }
    const subject = String(r.subject ?? "").trim().slice(0, 200);
    const body = String(r.body ?? "").slice(0, 10_000);
    if (!to.length || !subject) continue;
    out.push({ key, name, enabled: r.enabled !== false, collection, event, when, to, subject, body });
  }
  return out;
}

export async function getRuleSets(appId: string, companyId: string | null) {
  const rows = await q(`SELECT company_id, rules, updated_at FROM app_email_rules WHERE app_id = $1 AND company_id IN ('', $2)`, [appId, companyId ?? ""]);
  const def = rows.find((r) => r.company_id === "");
  const own = companyId ? rows.find((r) => r.company_id === companyId) : undefined;
  return { defaultRules: def ? (def.rules as EmailRule[]) : null, companyRules: own ? (own.rules as EmailRule[]) : null };
}

async function liveRules(appId: string, companyId: string | null): Promise<EmailRule[]> {
  const key = `apprules:${appId}:${companyId ?? ""}`;
  const hit = await cacheGet<EmailRule[]>(key);
  if (hit) return hit;
  const { defaultRules, companyRules } = await getRuleSets(appId, companyId);
  const rules = companyRules ?? defaultRules ?? [];
  await cacheSet(key, rules, 30_000);
  return rules;
}

export async function saveRules(appId: string, companyId: string, rules: EmailRule[], userId: string) {
  await q(
    `INSERT INTO app_email_rules (app_id, company_id, rules, updated_by, updated_at) VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (app_id, company_id) DO UPDATE SET rules = $3, updated_by = $4, updated_at = NOW()`,
    [appId, companyId, JSON.stringify(rules), userId],
  );
  await cacheFlushPrefix(`apprules:${appId}:`);
}

export async function deleteCompanyRules(appId: string, companyId: string) {
  await q(`DELETE FROM app_email_rules WHERE app_id = $1 AND company_id = $2`, [appId, companyId]);
  await cacheFlushPrefix(`apprules:${appId}:`);
}

/** At publish: the draft's rules become the app's default. */
export async function publishDraftRules(appId: string, draftRules: any, userId: string) {
  if (!Array.isArray(draftRules)) return;
  await saveRules(appId, "", normalizeRules(draftRules), userId);
}

// ─── Sending ─────────────────────────────────────────────────────────────────

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Fill {{field}} (and {{a.b}}) from data. */
export function fillTemplate(template: string, data: Record<string, any>, html = false): string {
  return template.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_.]*)\s*\}\}/g, (_m, path: string) => {
    let v: any = data;
    for (const part of path.split(".")) v = v == null ? undefined : v[part];
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return html ? escapeHtml(s) : s;
  });
}

function asHtml(text: string) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2937">${escapeHtml(text).replace(/\n/g, "<br>")}</div>`;
}

// Strip what has no place in an email body written by an app page.
function cleanHtml(html: string) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<iframe[\s\S]*?<\/iframe>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

/** Addresses of the company's own people (users and employees), lower-case. */
async function internalAddresses(companyId: string | null, emails: string[]): Promise<Set<string>> {
  if (!companyId || !emails.length) return new Set();
  const rows = await q(
    `SELECT LOWER(email_id) AS e FROM platform_users WHERE company_id = $1 AND LOWER(email_id) = ANY($2::text[])
     UNION SELECT LOWER(email) FROM employees WHERE company_id = $1 AND LOWER(email) = ANY($2::text[])`,
    [companyId, emails],
  );
  return new Set(rows.map((r) => r.e));
}

export type SendInput = {
  appId: string;
  appName: string;
  companyId: string | null; // whose data and account (for platform apps: the company using it)
  env: "draft" | "live";
  userId: string | null; // who sent it (null: a rule run by the system)
  previewTo?: string | null; // draft: the person previewing receives every email
  to: string[];
  cc?: string[];
  subject: string;
  text?: string;
  html?: string;
  ruleKey?: string | null;
  attachments?: Attachment[];
  /** A notice to an app guest (invite, sign-in code): sent to their own address, so the
   *  company-only rule and the hourly page limit don't apply. */
  guestNotice?: boolean;
};

export class EmailRefused extends Error {}

// ─── Attachments (zyphos.email({ attachments })) ──────────────────────────────
// A page sends files as base64 (or a data: URL; app-frame.tsx converts Blobs). Each file's
// extension must be allowed and its first bytes must match it, so a renamed file is refused.
export type Attachment = { filename: string; content: Buffer; contentType: string };
export const ATTACHMENT_LIMITS = { files: 5, totalBytes: 10 * 1024 * 1024 };
const ATTACHMENT_TYPES: Record<string, { mime: string; magic?: (b: Buffer) => boolean }> = {
  pdf: { mime: "application/pdf", magic: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  png: { mime: "image/png", magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: "image/jpeg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: "image/jpeg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: (b) => b[0] === 0x50 && b[1] === 0x4b },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: (b) => b[0] === 0x50 && b[1] === 0x4b },
  csv: { mime: "text/csv", magic: (b) => !b.subarray(0, 4096).includes(0) },
  txt: { mime: "text/plain", magic: (b) => !b.subarray(0, 4096).includes(0) },
};

/** Check and decode one file a page sent (attachment or zyphos.files upload). Throws EmailRefused. */
export function decodeFile(a: any, label = "The file"): Attachment {
  const filename = String(a?.filename ?? a?.name ?? "").split(/[\\/]/).pop()!.replace(/[\r\n"<>:*?|]/g, "").trim().slice(0, 120);
  if (!filename) throw new EmailRefused(`${label} needs a filename`);
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const type = filename.includes(".") ? ATTACHMENT_TYPES[ext] : undefined;
  if (!type) throw new EmailRefused(`${filename}: only ${Object.keys(ATTACHMENT_TYPES).join(", ")} files are allowed`);
  let raw = String(a?.content ?? "");
  const dataUrl = raw.match(/^data:([^;,]*)(;[^,]*)?,/);
  if (dataUrl) {
    if (!/;base64/.test(dataUrl[2] ?? "")) throw new EmailRefused(`${filename}: a data URL must be base64`);
    raw = raw.slice(dataUrl[0].length);
  }
  const declared = String(a?.contentType ?? dataUrl?.[1] ?? "").toLowerCase().split(";")[0].trim();
  if (declared && declared !== type.mime && declared !== "application/octet-stream")
    throw new EmailRefused(`${filename}: the file type (${declared}) does not match its name`);
  if (!/^[A-Za-z0-9+/=\s_-]*$/.test(raw)) throw new EmailRefused(`${filename}: content must be base64`);
  const content = Buffer.from(raw, "base64");
  if (!content.length) throw new EmailRefused(`${filename} is empty`);
  if (type.magic && !type.magic(content)) throw new EmailRefused(`${filename} is not a real .${ext} file`);
  return { filename, content, contentType: type.mime };
}

/** Check and decode the attachments a page sent. Throws EmailRefused with a reason. */
export function parseAttachments(input: unknown): Attachment[] {
  if (input == null) return [];
  const list = Array.isArray(input) ? input : [input];
  if (list.length > ATTACHMENT_LIMITS.files) throw new EmailRefused(`At most ${ATTACHMENT_LIMITS.files} attachments per email`);
  let total = 0;
  return list.map((a: any, n) => {
    const file = decodeFile(a, `Attachment ${n + 1}`);
    total += file.content.length;
    if (total > ATTACHMENT_LIMITS.totalBytes) throw new EmailRefused(`Attachments may total at most ${ATTACHMENT_LIMITS.totalBytes / 1024 / 1024} MB per email`);
    return file;
  });
}

export async function sendAppEmail(m: SendInput): Promise<{ sent: number; notDelivered: number; status: string; note?: string; previewOnly?: boolean }> {
  const settings = await getEmailSettings(m.appId, m.companyId);
  const subject = String(m.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  if (!subject) throw new EmailRefused("An email needs a subject");
  let to = Array.from(new Set(m.to.map((e) => String(e).trim().toLowerCase()).filter(Boolean)));
  let cc = Array.from(new Set((m.cc ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean)));
  const bad = [...to, ...cc].filter((e) => !EMAIL_RE.test(e));
  if (bad.length) throw new EmailRefused(`Not an email address: ${bad.slice(0, 3).join(", ")}`);
  if (!to.length) throw new EmailRefused("An email needs at least one recipient");
  if (to.length + cc.length > 20) throw new EmailRefused("At most 20 recipients per email");

  if (m.userId && !m.ruleKey && !m.guestNotice) {
    const [{ n }] = await q(
      `SELECT COUNT(*)::int AS n FROM app_email_log WHERE user_id = $1 AND app_id = $2 AND env = $3 AND rule_key IS NULL AND status = 'sent' AND created_at > NOW() - INTERVAL '1 hour'`,
      [m.userId, m.appId, m.env],
    );
    if (n >= settings.hourlyLimit) throw new EmailRefused(`You can send at most ${settings.hourlyLimit} emails an hour from this app`);
  }

  const previewOnly = m.env === "draft";
  let previewNote: string | null = null;
  if (previewOnly) {
    const testInboxes = [...to, ...cc].filter(isAllowedRecipient);
    if (testInboxes.length) {
      to = testInboxes;
      cc = [];
      previewNote = "preview: sent only to test inboxes";
    } else {
      if (!m.previewTo) throw new EmailRefused("Preview emails go to you, but your account has no email address");
      to = [m.previewTo.toLowerCase()];
      cc = [];
      previewNote = "preview: sent to the builder";
    }
  } else if (!settings.allowExternal && !m.guestNotice) {
    const all = [...to, ...cc];
    const inside = await internalAddresses(m.companyId, all);
    const outside = all.filter((e) => !inside.has(e) && !(deliveryMode === "allowlist" && isAllowedRecipient(e)));
    if (outside.length) throw new EmailRefused(`This app may only email the company's own people (not ${outside.slice(0, 3).join(", ")}). An admin can allow outside addresses.`);
  }

  let cfg: EmailConfig | null = null;
  if (settings.emailConfigId) {
    const chosen = await storage.getEmailConfig(settings.emailConfigId);
    if (chosen?.isActive && (chosen.companyId ?? null) === m.companyId) cfg = chosen;
  }
  cfg ??= (await pickEmailConfig(m.companyId)) ?? (await pickEmailConfig(null));
  if (!cfg) throw new EmailRefused("No email account is set up. Add one in Email Service.");

  const fromName = (settings.fromName || cfg.fromName || m.appName).replace(/["\r\n]/g, "");
  const html = m.html ? cleanHtml(m.html) : asHtml(m.text ?? "");
  const log = async (status: string, error?: string) =>
    q(
      `INSERT INTO app_email_log (app_id, company_id, env, user_id, rule_key, recipients, subject, status, error, attachments) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [m.appId, m.companyId, m.env, m.userId, m.ruleKey ?? null, [...to, ...cc], subject, status, error?.slice(0, 500) ?? null,
        m.attachments?.length ? JSON.stringify(m.attachments.map((a) => ({ name: a.filename, size: a.content.length }))) : null],
    ).catch((e) => console.error("[app-email] log failed", e?.message));
  try {
    const info: any = await transportFor(cfg).sendMail({
      from: `"${fromName}" <${cfg.fromEmail}>`,
      to, ...(cc.length ? { cc } : {}),
      replyTo: settings.replyTo || cfg.replyToEmail || undefined,
      subject: previewOnly ? `[Preview] ${subject}` : subject,
      html,
      ...(m.text ? { text: m.text } : {}),
      ...(m.attachments?.length ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })) } : {}),
    });
    // Say what really happened: a dev server may log an email instead of sending it.
    const delivered = Number(info?.zyphosDelivered ?? to.length + cc.length);
    const held = Number(info?.zyphosHeld ?? 0);
    const why = deliveryMode === "off" ? "email sending is switched off on this server (EMAIL_DELIVERY=off)"
      : "not in EMAIL_ALLOWED_RECIPIENTS on this server";
    const status = held === 0 ? "sent" : delivered === 0 ? "not-delivered" : "partly-sent";
    const note = [previewNote, held ? `${held} recipient(s) not delivered: ${why}` : null].filter(Boolean).join("; ") || undefined;
    await log(status, note);
    return { sent: delivered, notDelivered: held, status, ...(note ? { note } : {}), ...(previewOnly ? { previewOnly } : {}) };
  } catch (err: any) {
    await log("failed", err?.message);
    throw new Error(`The email could not be sent: ${err?.message ?? err}`);
  }
}

// ─── Running rules when records change ───────────────────────────────────────

type RuleEvent = {
  appId: string;
  appName: string;
  companyId: string | null;
  env: "draft" | "live";
  event: "created" | "updated" | "deleted";
  collection: string;
  record: Record<string, any>; // after the change (the deleted record for "deleted")
  before?: Record<string, any> | null;
  createdBy: string | null;
  actorUserId: string;
  previewTo?: string | null;
  draftRules?: any; // draft env: the draft's own rules
};

function matches(rule: EmailRule, ev: RuleEvent) {
  if (!rule.enabled || rule.collection !== ev.collection || rule.event !== ev.event) return false;
  if (!rule.when) return true;
  const now = String(ev.record?.[rule.when.field] ?? "");
  if (now.toLowerCase() !== rule.when.equals.toLowerCase()) return false;
  if (ev.event === "updated") return String(ev.before?.[rule.when.field] ?? "").toLowerCase() !== rule.when.equals.toLowerCase();
  return true;
}

async function emailOfUser(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  if (userId.startsWith("guest:")) {
    const [g] = await q(`SELECT email FROM app_guests WHERE id = $1 AND status <> 'revoked'`, [userId.slice(6)]).catch(() => []);
    return g?.email ?? null;
  }
  const pu = await storage.getPlatformUser(userId);
  if (pu?.emailId) return pu.emailId;
  return (await storage.getUser(userId))?.email ?? null;
}

async function usersWithAppRole(appId: string, companyId: string | null, role: string): Promise<string[]> {
  if (!companyId) return [];
  const users = await q(`SELECT id, email_id FROM platform_users WHERE company_id = $1 AND status = 'active' AND email_id IS NOT NULL LIMIT 500`, [companyId]);
  const out: string[] = [];
  for (const u of users) {
    const roles = await assignedAppRoles(u.id, companyId, appId);
    if (roles?.includes(role)) out.push(u.email_id);
  }
  return out;
}

/** Send the emails that rules ask for after a record change. Never throws (logs instead). */
export async function runEmailRules(ev: RuleEvent): Promise<void> {
  try {
    const rules = ev.env === "draft" ? normalizeRules(ev.draftRules) : await liveRules(ev.appId, ev.companyId);
    for (const rule of rules.filter((r) => matches(r, ev))) {
      const to: string[] = [];
      for (const ref of rule.to) {
        if (ref.type === "creator") { const e = await emailOfUser(ev.createdBy); if (e) to.push(e); }
        else if (ref.type === "field") { const v = ev.record?.[ref.value!]; for (const e of Array.isArray(v) ? v : [v]) if (typeof e === "string" && EMAIL_RE.test(e.trim())) to.push(e.trim()); }
        else if (ref.type === "role") to.push(...(await usersWithAppRole(ev.appId, ev.companyId, ref.value!)));
        else if (ref.type === "email") to.push(ref.value!);
      }
      if (!to.length) continue;
      const data = { ...ev.record, _appName: ev.appName, _event: ev.event, _collection: ev.collection };
      try {
        await sendAppEmail({
          appId: ev.appId, appName: ev.appName, companyId: ev.companyId, env: ev.env, userId: ev.actorUserId, previewTo: ev.previewTo,
          to: to.slice(0, 20), subject: fillTemplate(rule.subject, data), text: fillTemplate(rule.body || rule.subject, data), ruleKey: rule.key,
        });
      } catch (err: any) {
        if (err instanceof EmailRefused) {
          await q(
            `INSERT INTO app_email_log (app_id, company_id, env, user_id, rule_key, recipients, subject, status, error) VALUES ($1, $2, $3, $4, $5, $6, $7, 'refused', $8)`,
            [ev.appId, ev.companyId, ev.env, ev.actorUserId, rule.key, to.slice(0, 20), fillTemplate(rule.subject, data).slice(0, 200), err.message.slice(0, 500)],
          ).catch(() => {});
        }
        console.warn(`[app-email] rule ${rule.key} on ${ev.appId}: ${err?.message ?? err}`);
      }
    }
  } catch (err: any) {
    console.error("[app-email] rules failed", err?.message ?? err);
  }
}

export async function recentLog(appId: string, companyId: string | null, limit = 30) {
  return q(
    `SELECT env, rule_key AS "ruleKey", recipients, subject, status, error, attachments, created_at AS "createdAt"
       FROM app_email_log WHERE app_id = $1 AND company_id IS NOT DISTINCT FROM $2 ORDER BY created_at DESC LIMIT $3`,
    [appId, companyId, limit],
  );
}
