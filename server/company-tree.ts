// Companies and their sub-companies (companies.parent_company_id; one level deep). A Custom App
// mapped to a company is available to its sub-companies too; a sub-company's data, roles copy,
// handbooks and Command Centre settings are its own, falling back to the company's.
import { pool } from "./db";
import { cacheGet, cacheSet } from "./cache";

const q = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows;

export type Unit = { id: string; name: string; code: string };
const codeOf = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** The sub-companies of a company (cached a minute). */
export async function companyUnits(companyId: string | null): Promise<Unit[]> {
  if (!companyId) return [];
  const key = `hbunits:${companyId}`;
  const hit = await cacheGet<Unit[]>(key);
  if (hit) return hit;
  const rows = await q(`SELECT id, org_name, short_code FROM companies WHERE parent_company_id = $1 ORDER BY org_name`, [companyId]);
  const units = rows.map((r: any) => ({ id: String(r.id), name: String(r.org_name ?? r.short_code ?? "Sub-company"), code: codeOf(r.short_code) }));
  await cacheSet(key, units, 60_000);
  return units;
}

export async function parentCompanyOf(companyId: string): Promise<string | null> {
  const key = `hbparent:${companyId}`;
  const hit = await cacheGet<{ p: string | null }>(key);
  if (hit) return hit.p;
  const [r] = await q(`SELECT parent_company_id FROM companies WHERE id = $1`, [companyId]);
  const p = r?.parent_company_id ? String(r.parent_company_id) : null;
  await cacheSet(key, { p }, 60_000);
  return p;
}

/** One of the company's sub-companies, by id or short code (any case); null if it isn't one. */
export async function findUnit(companyId: string | null, ref: unknown): Promise<Unit | null> {
  const s = String(ref ?? "").trim();
  if (!s || !companyId) return null;
  const units = await companyUnits(companyId);
  return units.find((u) => u.id === s) ?? units.find((u) => u.code && u.code === codeOf(s)) ?? null;
}
