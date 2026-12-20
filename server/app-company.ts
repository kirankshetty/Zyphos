// zyphos.company: a Custom App's Organisation page reads and edits the company's own record in
// Zyphos (companies table), so a new logo, address or GST number shows everywhere in Zyphos.
//
// What is shown: the top company of the user's organisation and its sub-companies (Zyphos
// sub-companies, parent_company_id). Who may change it: people with full access in the app
// (company administrators) or roles holding an action marked company. They may change their own
// company and its sub-companies, only contact fields and the logo (name, short code, billing and
// plan stay with super-admins), and add sub-companies under their own company. Every change is
// logged in company_change_log. The routes are in app-runtime.ts, which knows each user's access.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { pool } from "./db";
import { storage } from "./storage";
import { UPLOADS_DIR, pushUpload } from "./uploads";
import { insertCompanySchema } from "@shared/schema";
import { decodeFile, EmailRefused } from "./app-email";

const q = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows;

export async function runAppCompanyMigration(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS company_change_log (
      id BIGSERIAL PRIMARY KEY,
      company_id VARCHAR NOT NULL,
      changed_by VARCHAR,
      app_id VARCHAR,
      changes JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS company_change_log_company ON company_change_log (company_id, created_at DESC);
  `);
}

/** The fields a page may change, page name → companies column (Drizzle name). */
const EDITABLE: Record<string, string> = {
  address: "address", city: "city", state: "state", country: "country", postalCode: "postalCode",
  gstNumber: "gstNumber", email: "emailId", mobile: "contactNumber", contactPerson: "clientContact", website: "url",
};
const REQUIRED = new Set(["address", "city", "state", "country", "postalCode", "email"]);

export function companyProfile(c: any, editable: boolean) {
  return {
    id: c.id, name: c.orgName, type: c.orgType, shortCode: c.shortCode ?? null, parentId: c.parentCompanyId ?? null,
    address: c.address, city: c.city, state: c.state, country: c.country, postalCode: c.postalCode,
    gstNumber: c.gstNumber ?? null, email: c.emailId, mobile: c.contactNumber ?? null, contactPerson: c.clientContact ?? null,
    website: c.url ?? null, logoUrl: c.companyLogoUrl ?? null, status: c.status, editable,
  };
}

/** The organisation a company belongs to: its top company and that company's sub-companies. */
export async function organisationOf(companyId: string) {
  const own = await storage.getCompany(companyId);
  if (!own) return null;
  const top = own.parentCompanyId ? (await storage.getCompany(own.parentCompanyId)) ?? own : own;
  const subs = await storage.getSubCompanies(top.id);
  return { own, top, subs };
}

/** May someone of this company change that company? Their own, or its sub-companies. */
export async function mayEditCompany(userCompanyId: string, targetId: string): Promise<boolean> {
  if (targetId === userCompanyId) return true;
  const target = await storage.getCompany(targetId);
  return !!target && target.parentCompanyId === userCompanyId;
}

function clean(field: string, v: unknown): string | null {
  const s = v == null ? "" : String(v).replace(/[\r\n]+/g, field === "address" ? "\n" : " ").trim();
  if (!s) {
    if (REQUIRED.has(field)) throw new EmailRefused(`${field} can't be empty`);
    return null;
  }
  if (s.length > (field === "address" ? 500 : 200)) throw new EmailRefused(`${field} is too long`);
  if (field === "email" && !/^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/.test(s)) throw new EmailRefused("That email address doesn't look right");
  if (field === "mobile" && !/^\+?[0-9][0-9\s-]{6,18}$/.test(s)) throw new EmailRefused("That mobile number doesn't look right");
  if (field === "gstNumber") {
    const g = s.toUpperCase().replace(/\s/g, "");
    if (!/^[0-9A-Z]{8,20}$/.test(g)) throw new EmailRefused("That GST / tax number doesn't look right");
    return g;
  }
  if (field === "website" && !/^https?:\/\/[^\s]+$/i.test(s)) throw new EmailRefused("The website must start with http:// or https://");
  return s;
}

/** Change a company's contact details; returns the new profile. Unknown fields are refused. */
export async function updateCompanyDetails(companyId: string, input: Record<string, unknown>, by: string, appId: string) {
  const c = await storage.getCompany(companyId);
  if (!c) throw new EmailRefused("Company not found");
  const unknown = Object.keys(input).filter((k) => !(k in EDITABLE));
  if (unknown.length) throw new EmailRefused(`These can't be changed here: ${unknown.join(", ")} (only ${Object.keys(EDITABLE).join(", ")}, and the logo)`);
  const set: Record<string, any> = {};
  const changes: Record<string, { from: any; to: any }> = {};
  for (const [k, v] of Object.entries(input)) {
    const col = EDITABLE[k];
    const value = clean(k, v);
    if (((c as any)[col] ?? null) === value) continue;
    set[col] = value;
    changes[k] = { from: (c as any)[col] ?? null, to: value };
  }
  if (Object.keys(set).length) {
    await storage.updateCompany(companyId, set as any);
    await q(`INSERT INTO company_change_log (company_id, changed_by, app_id, changes) VALUES ($1, $2, $3, $4)`, [companyId, by, appId, JSON.stringify(changes)]);
  }
  return companyProfile((await storage.getCompany(companyId))!, true);
}

/** A new logo (png or jpg, at most 2 MB), saved where Zyphos keeps uploads. */
export async function setCompanyLogo(companyId: string, file: unknown, by: string, appId: string) {
  const c = await storage.getCompany(companyId);
  if (!c) throw new EmailRefused("Company not found");
  const f = decodeFile(file, "The logo");
  if (!/^image\/(png|jpeg)$/.test(f.contentType)) throw new EmailRefused("The logo must be a PNG or JPG picture");
  if (f.content.length > 2 * 1024 * 1024) throw new EmailRefused("The logo may be at most 2 MB");
  const dir = path.join(UPLOADS_DIR, "company-logos");
  fs.mkdirSync(dir, { recursive: true });
  const name = `${companyId}-${crypto.randomBytes(6).toString("hex")}.${f.contentType === "image/png" ? "png" : "jpg"}`;
  fs.writeFileSync(path.join(dir, name), f.content);
  await pushUpload(path.join(dir, name));
  const url = `/uploads/company-logos/${name}`;
  await storage.updateCompany(companyId, { companyLogoUrl: url } as any);
  await q(`INSERT INTO company_change_log (company_id, changed_by, app_id, changes) VALUES ($1, $2, $3, $4)`,
    [companyId, by, appId, JSON.stringify({ logo: { from: c.companyLogoUrl ?? null, to: url } })]);
  return companyProfile((await storage.getCompany(companyId))!, true);
}

/** A Zyphos sub-company under this company (it signs in through the parent's address). */
export async function addSubCompany(parentId: string, input: Record<string, unknown>, by: string, appId: string) {
  const parent = await storage.getCompany(parentId);
  if (!parent) throw new EmailRefused("Company not found");
  if (parent.parentCompanyId) throw new EmailRefused("A sub-company can't have sub-companies of its own");
  if ((await storage.getSubCompanies(parentId)).length >= 50) throw new EmailRefused("A company can have at most 50 sub-companies");
  const name = String(input.name ?? "").trim().slice(0, 120);
  if (!name) throw new EmailRefused("A sub-company needs a name");
  const v: Record<string, any> = {};
  for (const k of Object.keys(EDITABLE)) if (input[k] !== undefined) v[EDITABLE[k]] = clean(k, input[k]);
  const parsed = insertCompanySchema.safeParse({
    orgName: name, orgType: parent.orgType, parentCompanyId: parentId, currency: parent.currency,
    address: v.address ?? parent.address, city: v.city ?? parent.city, state: v.state ?? parent.state,
    country: v.country ?? parent.country, postalCode: v.postalCode ?? parent.postalCode, emailId: v.emailId ?? parent.emailId,
    contactNumber: v.contactNumber ?? null, gstNumber: v.gstNumber ?? null, clientContact: v.clientContact ?? null, url: v.url ?? null,
    customerType: parent.customerType, status: "active",
  });
  if (!parsed.success) throw new EmailRefused(`The sub-company is missing details: ${parsed.error.errors.map((e) => e.path.join(".")).join(", ")}`);
  const sub = await storage.createCompany(parsed.data);
  await q(`INSERT INTO company_change_log (company_id, changed_by, app_id, changes) VALUES ($1, $2, $3, $4)`,
    [parentId, by, appId, JSON.stringify({ subCompanyAdded: { from: null, to: { id: sub.id, name } } })]);
  return companyProfile(sub, true);
}
