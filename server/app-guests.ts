// Guest sign-in for Custom Apps: people who are not Zyphos users (candidates joining a company)
// open the app's standalone address with /join and sign in without an account.
//
// 1. Someone with the right in the app (an admin, or a role with an action marked guests)
//    invites a guest from a page: zyphos.guests.invite({ email, phone, name, link }). Zyphos
//    emails a link and an access code (valid until expiresOn, 30 days by default).
// 2. The guest enters their email address or mobile number and the access code; Zyphos then
//    emails them a 6-digit one-time code (10 minutes), and the guest enters it.
// 3. They get a guest session for that app and company only: the app's guest roles (roles
//    marked guest in Roles & permissions), seeing only their own records (records they created
//    or that carry their guestId, set by the invite's link) and the app's reference lists.
//    No agents, integrations or email; no Zyphos menu or other apps.
//
// Codes are stored as hashes. Five wrong access codes lock the guest for 15 minutes; five
// wrong one-time codes cancel that one-time code. Every step is logged in app_guest_log.
import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { pool } from "./db";
import { storage } from "./storage";
import { loginRateLimiter } from "./rate-limit";
import { appAvailableTo, loginShortCode } from "./app-access";
import { sendAppEmail, EmailRefused } from "./app-email";

const q = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows;

export async function runAppGuestsMigration(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_guests (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
      app_id VARCHAR NOT NULL,
      company_id VARCHAR NOT NULL,
      name TEXT,
      email TEXT NOT NULL,
      phone TEXT,
      app_roles TEXT[] NOT NULL DEFAULT '{}',
      code_hash TEXT,
      code_expires_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'invited',
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TIMESTAMPTZ,
      otp_hash TEXT,
      otp_expires_at TIMESTAMPTZ,
      otp_attempts INTEGER NOT NULL DEFAULT 0,
      invited_by VARCHAR,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS app_guests_email ON app_guests (app_id, company_id, LOWER(email));
    CREATE INDEX IF NOT EXISTS app_guests_phone ON app_guests (app_id, company_id, RIGHT(phone, 10));
    CREATE TABLE IF NOT EXISTS app_guest_log (
      id BIGSERIAL PRIMARY KEY,
      guest_id VARCHAR,
      app_id VARCHAR,
      company_id VARCHAR,
      event TEXT NOT NULL,
      ip TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS app_guest_log_guest ON app_guest_log (guest_id, created_at DESC);
  `);
}

// ─── Codes ────────────────────────────────────────────────────────────────────

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I: easy to type from an email
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const OTP_MINUTES = 10;
const OTP_MAX_TRIES = 5;
const SESSION_HOURS = 8;

function newAccessCode(): string {
  let s = "";
  for (let i = 0; i < 10; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}
const normCode = (c: unknown) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const hashCode = (guestId: string, code: string) => crypto.scryptSync(normCode(code), `zyphos-guest:${guestId}`, 32).toString("hex");
const pepper = () => crypto.createHash("sha256").update(`zyphos-guest-otp:${process.env.SESSION_SECRET ?? ""}`).digest();
const hashOtp = (guestId: string, otp: string) => crypto.createHmac("sha256", pepper()).update(`${guestId}:${String(otp).replace(/\D/g, "")}`).digest("hex");
function sameHash(a: string | null, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/;
const phoneDigits = (p: unknown) => String(p ?? "").replace(/\D/g, "");
function maskEmail(e: string): string {
  const [u, d] = e.split("@");
  return `${u.slice(0, 2)}${"•".repeat(Math.max(1, u.length - 2))}@${d}`;
}

async function log(guestId: string | null, appId: string, companyId: string, event: string, req?: Request) {
  await q(`INSERT INTO app_guest_log (guest_id, app_id, company_id, event, ip) VALUES ($1, $2, $3, $4, $5)`,
    [guestId, appId, companyId, event, req?.ip ?? null]).catch(() => {});
}

/** The guest someone signs in as: their email address, or their mobile number (last 10 digits). */
async function findGuest(appId: string, companyId: string, login: string) {
  const l = String(login ?? "").trim();
  if (l.includes("@")) {
    const [g] = await q(`SELECT * FROM app_guests WHERE app_id = $1 AND company_id = $2 AND LOWER(email) = LOWER($3)`, [appId, companyId, l]);
    return g ?? null;
  }
  const d = phoneDigits(l);
  if (d.length < 7) return null;
  const rows = await q(
    `SELECT * FROM app_guests WHERE app_id = $1 AND company_id = $2 AND phone IS NOT NULL AND RIGHT(phone, 10) = RIGHT($3, 10)
      ORDER BY (status = 'revoked'), updated_at DESC`,
    [appId, companyId, d],
  );
  return rows[0] ?? null;
}

/** A guest whose access holds now: not revoked and the access code not yet expired. */
function usable(g: any): boolean {
  return !!g && g.status !== "revoked" && !!g.code_expires_at && new Date(g.code_expires_at) > new Date();
}

/** The app's standalone address for a company: where guests sign in (/join). */
export async function guestJoinLink(appId: string, companyId: string, origin: string): Promise<string | null> {
  const [s] = await q(`SELECT * FROM app_standalone WHERE app_id = $1 AND company_id = $2 AND enabled`, [appId, companyId]);
  if (!s) return null;
  if (s.domain) return `https://${s.domain}/join`;
  const code = await loginShortCode(companyId);
  return code ? `${origin}/${code}/${s.path_slug}/join` : null;
}

async function appOpenForGuests(appId: string, companyId: string) {
  const appRow = await storage.getCustomApp(appId);
  if (!appRow || !(await appAvailableTo(appRow as any, companyId))) return null;
  const [s] = await q(`SELECT title FROM app_standalone WHERE app_id = $1 AND company_id = $2 AND enabled`, [appId, companyId]);
  if (!s) return null;
  return { appRow, title: (s.title as string) || appRow.name };
}

// ─── The guest session ───────────────────────────────────────────────────────

export type GuestSession = { id: string; appId: string; companyId: string };

/** The signed-in guest of this request for this app, if their access still holds. */
export async function currentGuest(req: Request, appId?: string): Promise<any | null> {
  const s = (req.session as any)?.guest as GuestSession | undefined;
  if (!s || (req.session as any).userId) return null;
  if (appId && s.appId !== appId) return null;
  const [g] = await q(`SELECT * FROM app_guests WHERE id = $1`, [s.id]);
  if (!usable(g) || g.app_id !== s.appId || g.company_id !== s.companyId) return null;
  return g;
}

export const publicGuest = (g: any) => ({
  id: g.id, name: g.name, email: g.email, phone: g.phone, roles: g.app_roles, status: g.status,
  expiresAt: g.code_expires_at, lastLoginAt: g.last_login_at, invitedAt: g.created_at,
});

// ─── Inviting (called from app-runtime.ts, after its access checks) ──────────

export type InviteInput = {
  appId: string; appName: string; companyId: string; invitedBy: string; origin: string;
  email: string; phone?: string | null; name?: string | null; roles: string[];
  expiresOn?: string | null; subject?: string | null; message?: string | null;
};

const DEFAULT_MESSAGE = `<p>Hello {{name}},</p>
<p>{{company}} has invited you to <b>{{app}}</b>.</p>
<p>Open <a href="{{link}}">{{link}}</a> and sign in with your email address or mobile number and this access code:</p>
<p style="font-size:20px;letter-spacing:2px"><b>{{code}}</b></p>
<p>The code is valid until {{expires}}. Each time you sign in we'll also email you a one-time code, so keep this mailbox at hand.</p>
<p>If you weren't expecting this, you can ignore this email.</p>`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export async function inviteGuest(m: InviteInput) {
  const email = String(m.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new EmailRefused("A guest needs a valid email address (codes are sent there)");
  const phone = m.phone ? phoneDigits(m.phone) : null;
  if (phone && (phone.length < 7 || phone.length > 15)) throw new EmailRefused("That mobile number doesn't look right");
  const name = m.name ? String(m.name).trim().slice(0, 120) : null;
  let expires = m.expiresOn ? new Date(m.expiresOn) : new Date(Date.now() + 30 * 86400_000);
  if (isNaN(expires.getTime())) throw new EmailRefused("expiresOn must be a date");
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(m.expiresOn ?? ""))) expires = new Date(`${m.expiresOn}T23:59:59`);
  if (expires.getTime() < Date.now() + 3600_000) throw new EmailRefused("expiresOn must be in the future");
  if (expires.getTime() > Date.now() + 120 * 86400_000) throw new EmailRefused("A guest's access can last at most 120 days");

  const link = await guestJoinLink(m.appId, m.companyId, m.origin);
  if (!link) throw new EmailRefused("Guests sign in at the app's standalone address: turn on the standalone app for this company in Access Control → Custom Apps first.");

  const [g] = await q(
    `INSERT INTO app_guests (app_id, company_id, name, email, phone, app_roles, status, invited_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'invited', $7)
     ON CONFLICT (app_id, company_id, LOWER(email)) DO UPDATE SET
       name = COALESCE(EXCLUDED.name, app_guests.name), phone = COALESCE(EXCLUDED.phone, app_guests.phone),
       app_roles = EXCLUDED.app_roles, status = CASE WHEN app_guests.status = 'active' THEN 'active' ELSE 'invited' END,
       invited_by = EXCLUDED.invited_by, updated_at = NOW()
     RETURNING *`,
    [m.appId, m.companyId, name, email, phone, m.roles, m.invitedBy],
  );
  const code = newAccessCode();
  await q(
    `UPDATE app_guests SET code_hash = $2, code_expires_at = $3, failed_attempts = 0, locked_until = NULL,
            otp_hash = NULL, otp_expires_at = NULL, otp_attempts = 0, updated_at = NOW() WHERE id = $1`,
    [g.id, hashCode(g.id, code), expires],
  );

  const company = await storage.getCompany(m.companyId);
  const vars: Record<string, string> = {
    name: name || "there", company: company?.orgName ?? "", app: m.appName, link, code,
    expires: expires.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
  };
  const fill = (t: string, html: boolean) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (k in vars ? (html ? escapeHtml(vars[k]) : vars[k]) : ""));
  let body = m.message ? String(m.message).slice(0, 20_000) : DEFAULT_MESSAGE;
  if (!/\{\{\s*code\s*\}\}/.test(body) || !/\{\{\s*link\s*\}\}/.test(body)) body += DEFAULT_MESSAGE.slice(DEFAULT_MESSAGE.indexOf("<p>Open"));
  const sent = await sendAppEmail({
    appId: m.appId, appName: m.appName, companyId: m.companyId, env: "live", userId: m.invitedBy, guestNotice: true,
    to: [email], subject: fill(m.subject ? String(m.subject) : "Your access to {{app}}", false), html: fill(body, true),
  });
  await log(g.id, m.appId, m.companyId, "invited");
  const [fresh] = await q(`SELECT * FROM app_guests WHERE id = $1`, [g.id]);
  return { guest: publicGuest(fresh), link, code, email: sent };
}

export async function listGuests(appId: string, companyId: string) {
  const rows = await q(`SELECT * FROM app_guests WHERE app_id = $1 AND company_id = $2 ORDER BY created_at DESC LIMIT 1000`, [appId, companyId]);
  return rows.map(publicGuest);
}

export async function revokeGuest(appId: string, companyId: string, guestId: string) {
  const rows = await q(
    `UPDATE app_guests SET status = 'revoked', code_hash = NULL, otp_hash = NULL, updated_at = NOW()
      WHERE id = $1 AND app_id = $2 AND company_id = $3 RETURNING id`,
    [guestId, appId, companyId],
  );
  if (rows.length) await log(guestId, appId, companyId, "revoked");
  return rows.length > 0;
}

export async function guestById(appId: string, companyId: string, guestId: string) {
  const [g] = await q(`SELECT * FROM app_guests WHERE id = $1 AND app_id = $2 AND company_id = $3`, [guestId, appId, companyId]);
  return g ?? null;
}

// ─── Public sign-in routes ───────────────────────────────────────────────────

const NO_MATCH = "That email address or mobile number and access code don't match, or the code has expired. Check the invitation email, or ask HR for a new code.";

export function registerAppGuestRoutes(app: Express) {
  const handle = (fn: (req: Request, res: Response) => Promise<any>) => async (req: Request, res: Response) => {
    try { await fn(req, res); } catch (err: any) {
      if (res.headersSent) return;
      res.status(err instanceof EmailRefused ? 400 : 500).json({ message: err?.message || "Something went wrong" });
    }
  };
  const target = (req: Request) => ({ appId: String(req.body?.appId || ""), companyId: String(req.body?.companyId || "") });

  // Step 1: email or mobile + access code → a one-time code by email.
  app.post("/api/app-guest/start", loginRateLimiter, handle(async (req, res) => {
    const { appId, companyId } = target(req);
    const open = appId && companyId ? await appOpenForGuests(appId, companyId) : null;
    if (!open) return res.status(404).json({ message: "This app isn't available." });
    const g = await findGuest(appId, companyId, String(req.body?.login || ""));
    if (g?.locked_until && new Date(g.locked_until) > new Date()) {
      await log(g.id, appId, companyId, "locked-attempt", req);
      return res.status(429).json({ message: `Too many wrong codes. Try again in ${LOCK_MINUTES} minutes, or ask HR for a new code.` });
    }
    if (!g || !usable(g) || !sameHash(g.code_hash, hashCode(g.id, String(req.body?.code || "")))) {
      if (g) {
        const fails = g.failed_attempts + 1;
        await q(`UPDATE app_guests SET failed_attempts = $2, locked_until = $3 WHERE id = $1`,
          [g.id, fails >= LOCK_AFTER ? 0 : fails, fails >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null]);
        await log(g.id, appId, companyId, fails >= LOCK_AFTER ? "locked" : "code-failed", req);
      }
      return res.status(401).json({ message: NO_MATCH });
    }
    const [{ n }] = await q(`SELECT COUNT(*)::int AS n FROM app_guest_log WHERE guest_id = $1 AND event = 'otp-sent' AND created_at > NOW() - INTERVAL '1 hour'`, [g.id]);
    if (n >= 5) return res.status(429).json({ message: "Too many sign-in codes sent. Wait an hour, or ask HR for help." });
    const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    await q(`UPDATE app_guests SET failed_attempts = 0, otp_hash = $2, otp_expires_at = $3, otp_attempts = 0 WHERE id = $1`,
      [g.id, hashOtp(g.id, otp), new Date(Date.now() + OTP_MINUTES * 60_000)]);
    const sent = await sendAppEmail({
      appId, appName: open.appRow.name, companyId, env: "live", userId: null, guestNotice: true, to: [g.email],
      subject: `${otp} is your sign-in code for ${open.title}`,
      html: `<p>Your one-time sign-in code for <b>${escapeHtml(open.title)}</b> is:</p><p style="font-size:24px;letter-spacing:4px"><b>${otp}</b></p>
             <p>It is valid for ${OTP_MINUTES} minutes. If you didn't try to sign in, ignore this email and tell HR.</p>`,
    });
    await log(g.id, appId, companyId, "otp-sent", req);
    res.json({ otpSent: true, sentTo: maskEmail(g.email), minutes: OTP_MINUTES, delivery: sent.status });
  }));

  // Step 2: the one-time code → a guest session for this app.
  app.post("/api/app-guest/verify", loginRateLimiter, handle(async (req, res) => {
    const { appId, companyId } = target(req);
    const open = appId && companyId ? await appOpenForGuests(appId, companyId) : null;
    if (!open) return res.status(404).json({ message: "This app isn't available." });
    const g = await findGuest(appId, companyId, String(req.body?.login || ""));
    const expired = !g?.otp_hash || !g.otp_expires_at || new Date(g.otp_expires_at) < new Date();
    if (!g || !usable(g) || expired) return res.status(401).json({ message: "That code has expired. Start again to get a new one." });
    if (!sameHash(g.otp_hash, hashOtp(g.id, String(req.body?.otp || "")))) {
      const tries = g.otp_attempts + 1;
      await q(`UPDATE app_guests SET otp_attempts = $2${tries >= OTP_MAX_TRIES ? ", otp_hash = NULL" : ""} WHERE id = $1`, [g.id, tries]);
      await log(g.id, appId, companyId, "otp-failed", req);
      return res.status(401).json({ message: tries >= OTP_MAX_TRIES ? "Too many wrong codes. Start again to get a new one." : "That code isn't right." });
    }
    await q(`UPDATE app_guests SET otp_hash = NULL, otp_attempts = 0, status = 'active', last_login_at = NOW() WHERE id = $1`, [g.id]);
    await new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
    (req.session as any).guest = { id: g.id, appId, companyId } satisfies GuestSession;
    req.session.cookie.maxAge = SESSION_HOURS * 3600_000;
    await new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
    await log(g.id, appId, companyId, "signed-in", req);
    res.json({ signedIn: true, guest: { name: g.name, email: g.email } });
  }));

  app.get("/api/app-guest/session", handle(async (req, res) => {
    const g = await currentGuest(req, String(req.query.appId || ""));
    res.json({ guest: g ? { id: g.id, name: g.name, email: g.email } : null });
  }));

  app.post("/api/app-guest/signout", handle(async (req, res) => {
    const s = (req.session as any)?.guest as GuestSession | undefined;
    if (s && !(req.session as any).userId) {
      await log(s.id, s.appId, s.companyId, "signed-out", req);
      await new Promise<void>((resolve) => req.session.destroy(() => resolve()));
      res.clearCookie("connect.sid");
    }
    res.json({ signedOut: true });
  }));
}
