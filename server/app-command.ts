// The Command Centre of a Custom App: people type what they want done ("add a bonus of 2,000 for
// Rahul for December", "salary register for December with only code, name, gross and net"), and
// Zyphos works out a plan, shows exactly what will change, and does it when they confirm, with the
// person's own permissions in the app (server/app-rbac.ts), never more.
//
//   Plan     – with AI (createAiClient, AI_ADVANCED): the app's collections, reports and handbook
//              steps are described to the model, which may look records up and then answers with
//              a plan (changes, handbook steps, or a report). Without AI (handbook mode on, or AI
//              failing in "auto"): the handbooks' said phrases (step say:) and saved reports by name.
//   Preview  – every change worked out to the record (for each employee …), with anything that
//              can't be done listed and left out. Nothing changes yet.
//   Run      – on confirmation, all of it in one transaction; emails after the commit.
//   Undo     – the same person, within 24 hours, if nothing has changed those records since
//              (not for handbook steps, whose emails can't be taken back).
//   Reports  – saved report definitions (app_reports: the app's own, company_id '', or a
//              company's, which wins), run over the records the person may see, with chosen
//              columns, shown and downloaded as Excel or CSV.
//
// Who: per app and company (app_command_settings, a company's row wins over the app's own),
// switched on for chosen app roles; full-access users (company admins) too when it is on.
// Guests never. Tables are raw SQL (runAppCommandMigration).
import { parentCompanyOf } from "./company-tree";
import type { Express, Request, Response, NextFunction } from "express";
import { pool } from "./db";
import { createAiClient, AI_ADVANCED } from "./ai-models";
import { aiApiLimiter } from "./rate-limit";
import { checkCreditLimit, deductCredits, aiTokenCost } from "./credits";
import {
  activeHandbooks, getMode, handbookActive, aiDown, markAiFailure, markAiSuccess, logRun, parseCondition, compare, fill, compute,
  matchSay, readMonth, type HandbookRow, type Step, type AskField, type Vars,
} from "./handbooks";

const q = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows;

export async function runAppCommandMigration(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_command_settings (
      app_id VARCHAR NOT NULL,
      company_id VARCHAR NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT false,
      roles TEXT[] NOT NULL DEFAULT '{}',
      instructions TEXT NOT NULL DEFAULT '',
      updated_by VARCHAR,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (app_id, company_id)
    );
    CREATE TABLE IF NOT EXISTS app_reports (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
      app_id VARCHAR NOT NULL,
      company_id VARCHAR NOT NULL DEFAULT '',
      key TEXT NOT NULL,
      name TEXT NOT NULL,
      spec JSONB NOT NULL,
      created_by VARCHAR,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (app_id, company_id, key)
    );
    CREATE TABLE IF NOT EXISTS app_command_log (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
      app_id VARCHAR NOT NULL,
      company_id VARCHAR,
      env TEXT NOT NULL,
      user_id VARCHAR NOT NULL,
      text TEXT NOT NULL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      reply TEXT,
      plan JSONB,
      result JSONB,
      undo JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ran_at TIMESTAMPTZ,
      undone_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS app_command_log_user ON app_command_log (app_id, user_id, created_at DESC);
    ALTER TABLE app_command_log ADD COLUMN IF NOT EXISTS tokens INTEGER;
    ALTER TABLE app_command_log ADD COLUMN IF NOT EXISTS cost NUMERIC(12, 2);
  `);
}

// ─── Settings ────────────────────────────────────────────────────────────────

/** The company's switch (on unless turned off) and instructions for the AI. Who may use it is the
 *  app's RBAC: an action with command: true (server/app-rbac.ts), or full access. */
export type CommandSettings = { enabled: boolean; instructions: string; inherited: string; combined: string; scope: "company" | "app" | "inherited" | "none"; subCompany: boolean };
/** The Command Centre setting in force. A company's copy wins over the app's. A sub-company
 *  inherits its company's AI instructions (else the app's) and adds its own: instructions is what
 *  it edits, inherited what it gets from above, combined what the AI is told. */
export async function getCommandSettings(appId: string, companyId: string | null): Promise<CommandSettings> {
  const parent = companyId ? await parentCompanyOf(companyId) : null;
  const rows = await q(`SELECT * FROM app_command_settings WHERE app_id = $1 AND company_id IN ('', $2, $3)`, [appId, companyId ?? "", parent ?? ""]);
  const own = companyId ? rows.find((r: any) => r.company_id === companyId) : undefined;
  const def = rows.find((r: any) => r.company_id === "");
  const above = parent ? rows.find((r: any) => r.company_id === parent) ?? def : def;
  const enabled = own ? !!own.enabled : above ? !!above.enabled : true;
  if (!parent) {
    const r = own ?? def;
    const text = r?.instructions ?? "";
    return { enabled, instructions: text, inherited: "", combined: text, scope: own ? "company" : def ? "app" : "none", subCompany: false };
  }
  const inherited = above?.instructions ?? "";
  const mine = own?.instructions ?? "";
  const combined = [inherited && `The company's instructions:\n${inherited}`, mine && `This sub-company's own instructions (they win where they differ):\n${mine}`].filter(Boolean).join("\n\n");
  return { enabled, instructions: mine, inherited, combined, scope: own ? "company" : above ? "inherited" : "none", subCompany: true };
}
export async function saveCommandSettings(appId: string, companyId: string, s: { enabled: boolean; instructions: string }, userId: string) {
  await q(`INSERT INTO app_command_settings (app_id, company_id, enabled, instructions, updated_by) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (app_id, company_id) DO UPDATE SET enabled = EXCLUDED.enabled, instructions = EXCLUDED.instructions,
             updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [appId, companyId, !!s.enabled, String(s.instructions ?? "").slice(0, 8000), userId]);
}
export async function resetCommandSettings(appId: string, companyId: string) {
  await q(`DELETE FROM app_command_settings WHERE app_id = $1 AND company_id = $2`, [appId, companyId]);
}

// ─── Paths and filters ───────────────────────────────────────────────────────

/** a.b, a[0].b, and a[code=BASIC].amount (the first item of a list whose code is BASIC). */
export function pathGet(obj: any, path: string): any {
  let cur = obj;
  for (const seg of String(path).split(".")) {
    if (cur == null) return undefined;
    const m = /^([^[\]]*)((?:\[[^\]]*\])*)$/.exec(seg);
    if (!m) return undefined;
    if (m[1]) cur = cur[m[1]];
    for (const b of Array.from(m[2].matchAll(/\[([^\]]*)\]/g))) {
      if (cur == null) return undefined;
      const inner = b[1];
      const eq = /^([^=]+)=(.*)$/.exec(inner);
      if (eq) cur = Array.isArray(cur) ? cur.find((x: any) => String(x?.[eq[1].trim()] ?? "").toLowerCase() === eq[2].trim().replace(/^["']|["']$/g, "").toLowerCase()) : undefined;
      else cur = cur[Number(inner)];
    }
  }
  return cur;
}
const lc = (v: any): any => (typeof v === "string" ? v.toLowerCase() : Array.isArray(v) ? v.map(lc) : v);
/** Filters rows by conditions ("country = IN", "status != Exited", "amount > 1000", "name contains raj").
 *  Text compares ignore case. A condition whose {{template}} value is empty is left out (an unset parameter). */
export function filterRows(rows: any[], where: string[] | undefined, vars: Vars): any[] {
  const conds = (where ?? []).map((src) => {
    const c = parseCondition(src);
    if (c.kind !== "cmp") throw new Error(`count(...) can't be used here: ${src}`);
    const expected = fill(c.value, vars);
    const skip = typeof c.value === "string" && c.value.includes("{{") && (expected == null || expected === "");
    return { ...c, expected, skip };
  }).filter((c) => !c.skip);
  if (!conds.length) return rows;
  return rows.filter((row) => conds.every((c) => {
    const head = c.path.split(".")[0];
    const actual = head in vars && !(head in row) ? pathGet(vars, c.path) : pathGet(row, c.path);
    const ci = ["=", "!=", "in", "contains"].includes(c.op);
    return compare(ci ? lc(actual) : actual, c.op, ci ? lc(c.expected) : c.expected);
  }));
}
/** How a record is named in previews. */
export function labelOf(r: any): string {
  if (!r) return "";
  const code = r.empCode ?? r.employeeId ?? r.code;
  let name = "";
  for (const k of ["name", "employeeName", "candidateName", "title", "subject", "label"]) if (r[k]) { name = String(r[k]); break; }
  if (!name && (r.firstName || r.lastName)) name = `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim();
  if (name && code && !name.includes(String(code))) return `${name} (${code})`;
  return name || (code ? String(code) : String(r.id ?? ""));
}
const slug = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

// ─── Reports ─────────────────────────────────────────────────────────────────

export type ReportColumn = { label: string; path?: string; pivot?: { array: string; key: string; value: string } };
export type ReportParam = { name: string; label?: string; type?: "month" | "text"; default?: string };
export type ReportSpec = {
  key: string; name: string; description?: string; source: string; unwind?: string; where?: string[];
  params?: ReportParam[]; columns: ReportColumn[]; sort?: string[]; totals?: boolean;
};
export const REPORT_FORMAT = `A report (JSON):
{ "name": "Salary register", "description": "…",
  "source": "payrollRuns",                 // the collection
  "unwind": "lines",                       // optional: one row per item of this list; the record is "parent" (parent.month)
  "params": [{ "name": "month", "type": "month", "default": "{{month}}" }, { "name": "payGroup" }],
  "where": ["parent.month = {{params.month}}", "parent.payGroupCode = {{params.payGroup}}"],   // a condition with an empty parameter is left out
  "columns": [
    { "label": "Emp code", "path": "employeeId" },
    { "label": "Basic", "path": "earnings[code=BASIC].amount" },        // an item of a list by a field
    { "pivot": { "array": "earnings", "key": "label", "value": "amount" } },  // one column per distinct label
    { "label": "Net pay", "path": "net" } ],
  "sort": ["employeeId"], "totals": true }`;

export function normalizeReport(raw: any): ReportSpec {
  if (!raw || typeof raw !== "object") throw new Error("A report needs name, source and columns");
  const name = String(raw.name ?? "").trim().slice(0, 120);
  if (!name) throw new Error("The report needs a name");
  const source = String(raw.source ?? "").trim();
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(source)) throw new Error("source must be a collection name");
  const columns: ReportColumn[] = (Array.isArray(raw.columns) ? raw.columns : []).slice(0, 80).map((c: any) => {
    if (c?.pivot && typeof c.pivot === "object") return { label: String(c.label ?? c.pivot.array ?? ""), pivot: { array: String(c.pivot.array ?? ""), key: String(c.pivot.key ?? "label"), value: String(c.pivot.value ?? "amount") } };
    if (!c?.path && typeof c === "string") return { label: c, path: c };
    return { label: String(c?.label ?? c?.path ?? "").slice(0, 80), path: String(c?.path ?? "") };
  }).filter((c: ReportColumn) => (c.pivot ? c.pivot.array : c.path));
  if (!columns.length) throw new Error("The report needs at least one column");
  const where = (Array.isArray(raw.where) ? raw.where : []).map(String).slice(0, 20);
  for (const w of where) { const c = parseCondition(w); if (c.kind !== "cmp") throw new Error(`count(...) can't be used in a report: ${w}`); }
  return {
    key: slug(raw.key || name).slice(0, 60), name, description: raw.description ? String(raw.description).slice(0, 500) : undefined, source,
    unwind: raw.unwind ? String(raw.unwind) : undefined, where,
    params: (Array.isArray(raw.params) ? raw.params : []).slice(0, 10).map((p: any) => ({ name: String(p?.name ?? p), label: p?.label ? String(p.label) : undefined, type: p?.type === "month" ? "month" : "text", default: p?.default != null ? String(p.default) : undefined })).filter((p: ReportParam) => /^\w+$/.test(p.name)),
    columns, sort: (Array.isArray(raw.sort) ? raw.sort : raw.sort ? [raw.sort] : []).map(String).slice(0, 5), totals: raw.totals !== false,
  };
}

export type ReportResult = { key: string; name: string; params: Record<string, string>; headers: string[]; rows: any[][]; totals: any[] | null; count: number; notes: string[]; columnsUsed: ReportColumn[] };

/** Runs a report over the source records the person may see. columns: labels to keep (in that order); add: extra columns. */
export function runReport(spec: ReportSpec, records: any[], given: Record<string, any> = {}, opts: { columns?: string[]; add?: ReportColumn[]; where?: string[] } = {}): ReportResult {
  const notes: string[] = [];
  const base = { today: new Date().toISOString().slice(0, 10), month: new Date().toISOString().slice(0, 7) };
  const params: Record<string, string> = {};
  for (const p of spec.params ?? []) {
    let v = given[p.name] ?? (p.default != null ? fill(p.default, base) : "");
    v = String(v ?? "").trim();
    if (p.type === "month" && v) v = readMonth(v) || v;
    params[p.name] = v;
  }
  for (const [k, v] of Object.entries(given)) if (!(k in params) && v != null && v !== "") params[k] = String(v);
  const vars = { ...base, params };
  let rows: any[] = spec.unwind
    ? records.flatMap((r) => { const items = pathGet(r, spec.unwind!); return Array.isArray(items) ? items.map((it: any) => ({ ...(it && typeof it === "object" ? it : { value: it }), parent: r })) : []; })
    : records.slice();
  rows = filterRows(rows, [...(spec.where ?? []), ...(opts.where ?? [])], vars);
  // Columns: pivots become one column per distinct key.
  type Col = { label: string; get: (row: any) => any; def: ReportColumn };
  const cols: Col[] = [];
  for (const c of [...spec.columns, ...(opts.add ?? [])]) {
    if (c.pivot) {
      const { array, key, value } = c.pivot;
      const keys: string[] = [];
      for (const r of rows) for (const it of (pathGet(r, array) ?? []) as any[]) { const k = String(it?.[key] ?? ""); if (k && !keys.includes(k)) keys.push(k); }
      for (const k of keys) cols.push({ label: k, def: { label: k, path: `${array}[${key}=${k}].${value}` }, get: (r) => ((pathGet(r, array) ?? []) as any[]).filter((it) => String(it?.[key] ?? "") === k).reduce((n, it) => n + (Number(it?.[value]) || 0), 0) });
    } else cols.push({ label: c.label || c.path!, def: { label: c.label || c.path!, path: c.path! }, get: (r) => pathGet(r, c.path!) });
  }
  let chosen = cols;
  if (opts.columns?.length) {
    chosen = [];
    for (const want of opts.columns) {
      const w = norm(want);
      const hit = cols.find((c) => norm(c.label) === w) ?? cols.find((c) => norm(c.label).startsWith(w) || (w.length >= 3 && norm(c.label).includes(w)));
      if (hit && !chosen.includes(hit)) chosen.push(hit);
      else if (!hit) notes.push(`No column "${want}" in this report`);
    }
    if (!chosen.length) { chosen = cols; notes.push("None of the asked columns matched, so all columns are shown"); }
  }
  for (const s of (spec.sort ?? []).slice().reverse()) {
    const desc = s.startsWith("-");
    const p = desc ? s.slice(1) : s;
    rows.sort((a, b) => { const x = pathGet(a, p), y = pathGet(b, p); const r = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true }); return desc ? -r : r; });
  }
  const cell = (v: any) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : v);
  const body = rows.map((r) => chosen.map((c) => cell(c.get(r))));
  let totals: any[] | null = null;
  if (spec.totals && body.length) {
    totals = chosen.map((_, i) => (body.every((r) => typeof r[i] === "number" || r[i] === "") && body.some((r) => typeof r[i] === "number") ? Math.round(body.reduce((n, r) => n + (Number(r[i]) || 0), 0) * 100) / 100 : ""));
    if (totals[0] === "") totals[0] = "Total";
  }
  return { key: spec.key, name: spec.name, params, headers: chosen.map((c) => c.label), rows: body, totals, count: body.length, notes, columnsUsed: chosen.map((c) => c.def) };
}

export async function reportFile(r: ReportResult, format: "xlsx" | "csv"): Promise<{ name: string; type: string; body: Buffer }> {
  const stem = `${slug(r.name) || "report"}${Object.values(r.params).filter(Boolean).map((v) => `_${slug(v)}`).join("")}`;
  if (format === "csv") {
    const esc = (v: any) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };
    const lines = [r.headers, ...r.rows, ...(r.totals ? [r.totals] : [])].map((row) => row.map(esc).join(","));
    return { name: `${stem}.csv`, type: "text/csv", body: Buffer.from("﻿" + lines.join("\r\n"), "utf8") };
  }
  const mod: any = await import("exceljs");
  const ExcelJS = mod.default ?? mod;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.name.slice(0, 31).replace(/[\\/?*[\]:]/g, " ") || "Report");
  ws.addRow(r.headers).font = { bold: true };
  for (const row of r.rows) ws.addRow(row);
  if (r.totals) ws.addRow(r.totals).font = { bold: true };
  r.headers.forEach((h, i) => {
    const col = ws.getColumn(i + 1);
    const numeric = r.rows.some((row) => typeof row[i] === "number");
    if (numeric) col.numFmt = "#,##0.##";
    col.width = Math.min(40, Math.max(10, h.length + 2, ...r.rows.slice(0, 200).map((row) => String(row[i] ?? "").length + 2)));
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return { name: `${stem}.xlsx`, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body: Buffer.from(await wb.xlsx.writeBuffer()) };
}

export type ReportRow = { id: string; app_id: string; company_id: string; key: string; name: string; spec: ReportSpec; created_by: string | null; updated_at: string };
/** The reports a company sees: its own, and the app's own where it has none of that key. */
export async function listReports(appId: string, companyId: string | null): Promise<ReportRow[]> {
  const rows: ReportRow[] = await q(`SELECT * FROM app_reports WHERE app_id = $1 AND company_id IN ('', $2) ORDER BY name, (company_id <> '') DESC`, [appId, companyId ?? ""]);
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
}
export async function saveReport(appId: string, companyId: string, raw: any, userId: string): Promise<ReportRow> {
  const spec = normalizeReport(raw);
  const [row] = await q(`INSERT INTO app_reports (app_id, company_id, key, name, spec, created_by) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (app_id, company_id, key) DO UPDATE SET name = EXCLUDED.name, spec = EXCLUDED.spec, updated_at = NOW() RETURNING *`,
    [appId, companyId, spec.key, spec.name, JSON.stringify(spec), userId]);
  return row;
}
export async function deleteReport(appId: string, companyId: string, id: string) {
  const r = await q(`DELETE FROM app_reports WHERE id = $1 AND app_id = $2 AND company_id = $3 RETURNING id`, [id, appId, companyId]);
  if (!r.length) throw new Error("Report not found");
}

// ─── Plans ───────────────────────────────────────────────────────────────────

/** What a plan asks for (from AI or the phrases). {{item.x}} in data/set/inputs: each record of forEach. */
type Each = { collection: string; where?: string[]; ids?: string[] };
export type Op =
  | { op: "create"; collection: string; data: Record<string, any>; forEach?: Each; title?: string }
  | { op: "update"; collection: string; id?: string; where?: string[]; set: Record<string, any>; title?: string }
  | { op: "delete"; collection: string; id?: string; where?: string[]; title?: string }
  | { op: "step"; handbook: string; step: string; recordId?: string; inputs?: Record<string, any>; forEach?: Each; title?: string };
/** One change, worked out to the record. */
type Action =
  | { kind: "create"; collection: string; data: Record<string, any>; label: string }
  | { kind: "update"; collection: string; id: string; set: Record<string, any>; label: string }
  | { kind: "delete"; collection: string; id: string; label: string }
  | { kind: "step"; handbook: string; step: string; recordId: string; inputs: Record<string, any>; label: string; unit?: string | null };
type Group = { title: string; kind: Action["kind"]; collection: string; count: number; columns: string[]; sample: any[][]; skipped: { label: string; reason: string }[]; note?: string };

const MAX_ACTIONS = 1000;

/** The kit app-runtime.ts hands over: its permission-checked record helpers and the step runner. */
export type RuntimeKit = {
  context: (req: Request, res: Response) => Promise<any | null>;
  runtimeAuth: (req: Request, res: Response, next: NextFunction) => any;
  handle: (fn: (req: Request, res: Response) => Promise<any>) => (req: Request, res: Response) => Promise<any>;
  deny: (message: string) => never;
  isDenied: (e: unknown) => boolean;
  visibleRecords: (ctx: any, c: string, limit?: number, tx?: any) => Promise<any[] | null>;
  visibleRecord: (ctx: any, c: string, id: string, tx?: any) => Promise<any | null>;
  createAs: (ctx: any, c: string, data: Record<string, any>, tx?: any) => Promise<any>;
  updateAs: (ctx: any, c: string, id: string, changes: Record<string, any>, tx?: any) => Promise<any>;
  deleteAs: (ctx: any, c: string, id: string, tx: any) => Promise<any>;
  inTransaction: <T>(fn: (tx: { q: (sql: string, params?: any[]) => Promise<any[]>; after: (() => void)[] }) => Promise<T>) => Promise<T>;
  runSends: (sends: any[], done: any[], warnings: string[]) => Promise<void>;
  prepareStep: (ctx: any, hb: HandbookRow, stepId: string, recordId: string, inputs: Record<string, any>, tx?: any) => Promise<any>;
  execStep: (ctx: any, req: Request, prepared: any, tx: any, sends: any[]) => Promise<{ record: any; done: any[]; notes: string[] }>;
  isStepError: (e: unknown) => boolean;
  handbookVars: (ctx: any, record: any, inputs?: any) => Promise<Vars>;
  askOptions: (ctx: any, a: AskField, vars: Vars) => Promise<{ value: string; label: string }[] | undefined>;
  mayDo: (ctx: any, s: Step) => boolean;
  validCollection: (name: string) => string;
  flatten: (row: any) => any;
  /** The handbook a step runs under (the record's or chosen employee's sub-company, else ctx.unit). */
  handbookForStep: (ctx: any, key: string, stepId: string, recordId: string, inputs: Record<string, any>, tx?: any, memo?: Map<string, any[]>) => Promise<{ hb: HandbookRow; unit: string | null }>;
  companyUnits: (companyId: string | null) => Promise<{ id: string; name: string; code: string }[]>;
};

function cleanOps(raw: any): Op[] {
  const ops: Op[] = [];
  const obj = (x: any) => x && typeof x === "object" && !Array.isArray(x);
  const strs = (x: any) => (Array.isArray(x) ? x.map(String) : x ? [String(x)] : undefined);
  const each = (x: any): Each | undefined => (obj(x) && x.collection ? { collection: String(x.collection), where: strs(x.where), ids: strs(x.ids) } : undefined);
  for (let o of Array.isArray(raw) ? raw.slice(0, 20) : []) {
    if (!obj(o)) continue;
    // Tolerate common slips: data/inputs written inside forEach, op left out.
    if (obj(o.forEach) && (obj(o.forEach.data) || obj(o.forEach.inputs))) {
      const { data, inputs, ...fe } = o.forEach;
      o = { ...o, forEach: fe, ...(data && !o.data && !o.inputs ? (o.handbook ? { inputs: data } : { data }) : {}), ...(inputs && !o.inputs ? { inputs } : {}) };
    }
    if (!o.op) o = { ...o, op: o.handbook && o.step ? "step" : o.set ? "update" : o.data ? "create" : "" };
    const title = o.title && !String(o.title).includes("{{") ? String(o.title).slice(0, 200) : undefined;
    if (o.op === "create" && o.collection && obj(o.data)) ops.push({ op: "create", collection: String(o.collection), data: o.data, forEach: each(o.forEach), title });
    else if (o.op === "update" && o.collection && obj(o.set) && (o.id || o.where)) ops.push({ op: "update", collection: String(o.collection), id: o.id ? String(o.id) : undefined, where: strs(o.where), set: o.set, title });
    else if (o.op === "delete" && o.collection && (o.id || o.where)) ops.push({ op: "delete", collection: String(o.collection), id: o.id ? String(o.id) : undefined, where: strs(o.where), title });
    else if (o.op === "step" && o.handbook && o.step) ops.push({ op: "step", handbook: String(o.handbook), step: String(o.step), recordId: o.recordId ? String(o.recordId) : undefined, inputs: obj(o.inputs) ? o.inputs : {}, forEach: each(o.forEach), title });
  }
  return ops;
}

// ─── What the planner knows about the app ────────────────────────────────────

type Catalog = { collections: { name: string; count: number; view: string; create: boolean; edit: string; delete: string; fields: Record<string, string> }[] };
const catalogCache = new Map<string, { at: number; value: Catalog }>();
async function catalogFor(kit: RuntimeKit, ctx: any): Promise<Catalog> {
  const key = `${ctx.appRow.id}:${ctx.env}:${ctx.dataCompanyId}:${ctx.perms.full ? "*" : ctx.perms.roles.join(",")}`;
  const hit = catalogCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.value;
  const counts = await q(`SELECT collection, COUNT(*)::int AS n FROM app_records WHERE app_id = $1 AND env = $2 AND company_id IS NOT DISTINCT FROM $3 GROUP BY collection ORDER BY collection`, [ctx.appRow.id, ctx.env, ctx.dataCompanyId]);
  const names = new Set<string>([...counts.map((c: any) => c.collection), ...Object.keys(ctx.model?.data ?? {}).filter((c) => c !== "*")]);
  const out: Catalog = { collections: [] };
  for (const name of Array.from(names).sort()) {
    const p = ctx.perms.data(name);
    if (p.view === "none" && !p.create) continue;
    const sample = p.view === "none" ? [] : ((await kit.visibleRecords(ctx, name, 300)) ?? []);
    const fields: Record<string, string> = {};
    const values = new Map<string, Set<string>>();
    for (const r of sample) for (const [k, v] of Object.entries(r)) {
      if (["id", "createdAt", "updatedAt", "createdBy", "reference", "sample", "sampleOrg"].includes(k)) continue;
      if (typeof v === "string" && v.length <= 30) { const set = values.get(k) ?? new Set<string>(); if (set.size <= 12) set.add(v); values.set(k, set); }
      if (k in fields || Object.keys(fields).length >= 40) continue;
      fields[k] = Array.isArray(v) ? `list${v[0] && typeof v[0] === "object" ? ` of {${Object.keys(v[0]).slice(0, 8).join(", ")}}` : ""}` : v && typeof v === "object" ? `{${Object.keys(v).slice(0, 8).join(", ")}}` : typeof v === "number" ? `number, e.g. ${v}` : typeof v === "boolean" ? "true/false" : `e.g. ${JSON.stringify(String(v).slice(0, 24))}`;
    }
    // Fields with a few set values (status, type, country …): list them, so filters use the real values.
    for (const [k, set] of Array.from(values.entries())) if (k in fields && set.size >= 2 && set.size <= 12 && sample.length >= set.size * 2) fields[k] = `one of ${Array.from(set).map((x) => JSON.stringify(x)).join(", ")}`;
    out.collections.push({ name, count: counts.find((c: any) => c.collection === name)?.n ?? 0, view: p.view, create: !!p.create, edit: p.edit, delete: p.delete, fields });
  }
  catalogCache.set(key, { at: Date.now(), value: out });
  if (catalogCache.size > 200) catalogCache.delete(catalogCache.keys().next().value!);
  return out;
}

function stepsFor(kit: RuntimeKit, ctx: any, books: HandbookRow[]) {
  return books.flatMap((b) => b.spec.steps.filter((s) => kit.mayDo(ctx, s) && (s.do.length || s.to)).map((s) => ({ handbook: b.key, step: s.id, name: s.name, record: s.record, starts: s.starts, from: s.from, to: s.to, ask: s.ask.map((a) => ({ field: a.field, type: a.type, required: a.required, options: a.options, optionsFrom: a.optionsFrom })), say: s.say })));
}

// ─── Planning with AI ────────────────────────────────────────────────────────

const PROTOCOL = `Answer with ONE JSON object, nothing else. Either look something up first:
{"lookup": {"collection": "employees", "where": ["firstName contains rah"], "fields": ["empCode", "firstName", "lastName", "payGroupCode"], "limit": 20}}
(you get the matching records with their id; at most 5 lookups), or give your final answer:
{"final": {
  "reply": "One or two plain sentences for the person: what you understood, what will happen, or a question if something is unclear.",
  "ops": [ ...changes, see below; [] when nothing should change ],
  "report": null or {"key": "salary-register", "params": {"month": "2026-12"}, "columns": ["Emp code", "Name", "Gross", "Net pay"], "add": [{"label": "Bank", "path": "bankName"}], "where": ["department = Sales"]}
            or {"spec": { a new report, format below }, "params": {}}
}}
Changes ("ops"). Nothing runs until the person has seen the preview and confirmed it.
  {"op": "step", "handbook": "payroll-inputs", "step": "add-input", "inputs": {"employee": "HIN001", "code": "BONUS", "amount": 2000, "month": "2026-12"}, "title": "Bonus for Rahul"}
  {"op": "step", "handbook": "payroll-inputs", "step": "add-input", "forEach": {"collection": "employees", "where": ["department = Sales", "status != Exited"]}, "inputs": {"employee": "{{item.empCode}}", "code": "INCENTIVE", "amount": 500, "month": "2026-12"}, "title": "Sales incentive"}
  {"op": "step", ..., "recordId": "<id>"}  for a step on an existing record
  {"op": "create", "collection": "payrollInputs", "data": {...}, "title": "..."}
  {"op": "update", "collection": "employees", "id": "<id>" | "where": ["empCode = HIN001"], "set": {"grade": "L5"}}
  {"op": "delete", "collection": "...", "id": "<id>" | "where": [...]}
  "forEach": {"collection": "employees", "where": ["status != Exited", "country = IN"]} on create or step repeats it for every matching record: use {{item.field}} in data or inputs, e.g. "employee": "{{item.empCode}}".
Rules:
- Use a handbook step when one fits what is asked (it follows the company's process and checks); otherwise create/update/delete records directly.
- Only collections and actions the person's permissions allow (listed). Never invent ids: look records up.
- Fill every field the app's own records have (look at the fields listed and at existing records), in the same style (codes, YYYY-MM months, numbers as numbers).
- "all employees" usually means employees who haven't left: filter on their status.
- For reports, prefer a saved report and choose its columns by label; build a new spec only when none fits.
- Questions about the data ("how many …", "who …", "what is …"): always look it up first and answer only from the lookup result (it gives "total"); never guess. Values are matched ignoring case, but use the values the fields really hold (see the examples, or look up without a filter first).
- If the request is unclear or risky, ask in "reply" with no ops.
- Conditions: field op value, ops = != > >= < <= in contains exists missing; text compares ignore case.`;

/** The sub-company the person is working in: instructions about "all" mean its records only. */
async function unitLine(kit: RuntimeKit, ctx: any) {
  const u = (await kit.companyUnits(ctx.companyId)).find((x) => x.id === ctx.unit);
  if (!u) return "";
  return `The person is working in the sub-company "${u.name}" (code ${u.code || "none"}): every record you can see and change is this sub-company's.`;
}

async function planWithAi(kit: RuntimeKit, ctx: any, text: string, history: { role: string; text: string }[], settings: CommandSettings, books: HandbookRow[], reports: ReportRow[], usage: { input: number; output: number }) {
  const catalog = await catalogFor(kit, ctx);
  const user = await kit.handbookVars(ctx, {});
  const system = [
    `You are the Command Centre of "${ctx.appRow.name}", a business app. The person types instructions; you turn them into a plan that Zyphos previews and, after they confirm, carries out with their permissions.`,
    `Today: ${user.today}. Current month: ${user.month}. The person: ${user.user?.name || "a user"}; app roles: ${ctx.perms.full ? "full access" : ctx.perms.roles.join(", ") || "default"}.`,
    settings.combined ? `Company instructions (follow them):\n${settings.combined}` : "",
    ctx.unit ? await unitLine(kit, ctx) : "",
    `Collections (records the person can see; view/create/edit/delete rights; fields with examples):\n${JSON.stringify(catalog.collections)}`,
    `Saved reports:\n${JSON.stringify(reports.map((r) => ({ key: r.key, name: r.name, description: r.spec.description, source: r.spec.source, unwind: r.spec.unwind, params: r.spec.params, columns: r.spec.columns.map((c) => c.pivot ? `(one column per ${c.pivot.array} ${c.pivot.key})` : c.label) })))}`,
    `Handbook steps the person may run:\n${JSON.stringify(stepsFor(kit, ctx, books))}`,
    REPORT_FORMAT,
    PROTOCOL,
  ].filter(Boolean).join("\n\n");
  const messages: any[] = [{ role: "system", content: system }];
  for (const h of history.slice(-6)) messages.push({ role: h.role === "assistant" ? "assistant" : "user", content: String(h.text).slice(0, 2000) });
  messages.push({ role: "user", content: text });
  const ai = createAiClient(90_000);
  for (let round = 0; round < 6; round++) {
    const resp: any = await ai.chat.completions.create({ model: AI_ADVANCED, messages, response_format: { type: "json_object" }, max_tokens: 3000 } as any);
    usage.input += Number(resp.usage?.prompt_tokens) || 0;
    usage.output += Number(resp.usage?.completion_tokens) || 0;
    const content = String(resp.choices?.[0]?.message?.content ?? "").trim();
    let out: any;
    try { out = JSON.parse(content.replace(/^```(?:json)?\s*|```\s*$/g, "")); }
    catch { messages.push({ role: "assistant", content }, { role: "user", content: "That wasn't one JSON object. Answer with the JSON only." }); continue; }
    if (out.lookup && round < 5) {
      const l = out.lookup;
      let result: any;
      try {
        const c = kit.validCollection(String(l.collection ?? ""));
        const rows = (await kit.visibleRecords(ctx, c, 2000)) ?? null;
        if (!rows) result = { error: `No access to ${c}` };
        else {
          const hits = filterRows(rows, Array.isArray(l.where) ? l.where.map(String) : [], { today: user.today, month: user.month });
          const fields: string[] = Array.isArray(l.fields) && l.fields.length ? l.fields.map(String) : [];
          result = { total: hits.length, records: hits.slice(0, Math.min(Number(l.limit) || 25, 100)).map((r: any) => fields.length ? Object.fromEntries([["id", r.id], ...fields.map((f) => [f, pathGet(r, f)])]) : Object.fromEntries(Object.entries(r).filter(([, v]) => !(typeof v === "string" && v.length > 200)))) };
        }
      } catch (e: any) { result = { error: e.message }; }
      messages.push({ role: "assistant", content }, { role: "user", content: `Lookup result: ${JSON.stringify(result).slice(0, 30000)}` });
      continue;
    }
    const f = out.final ?? out;
    const ops = cleanOps(f.ops);
    const proposed = Array.isArray(f.ops) ? f.ops.length : 0;
    if (process.env.COMMAND_DEBUG) console.log("[command] AI final", JSON.stringify(f).slice(0, 3000));
    // A change the model described in a shape Zyphos can't read is reported, never guessed at.
    const dropped = proposed > ops.length ? ` (${proposed - ops.length} of the proposed changes couldn't be read, so they're left out; try saying it differently)` : "";
    return { reply: String(f.reply ?? "") + dropped, ops, report: f.report && typeof f.report === "object" ? f.report : null };
  }
  throw new Error("The AI couldn't settle on a plan; try saying it more simply");
}

// ─── Planning without AI (the GRADE way) ─────────────────────────────────────

const ALL = /^(all|everyone|everybody|all (?:the )?\w+|each \w+|every \w+)$/i;
function readNumber(v: string): number | null {
  const s = String(v).toLowerCase().replace(/[₹$€£,]|rs\.?|inr|sgd|aed|usd/g, "").trim();
  const m = /^(-?\d+(?:\.\d+)?)\s*(k|thousand|l|lakh|lakhs|m|million)?$/.exec(s);
  if (!m) return null;
  const mult = !m[2] ? 1 : /^k|thousand/.test(m[2]) ? 1e3 : /^l/.test(m[2]) ? 1e5 : 1e6;
  return Number(m[1]) * mult;
}
function pickOption(opts: { value: string; label: string }[], said: string): { one?: { value: string; label: string }; many?: { value: string; label: string }[] } {
  const w = norm(said);
  const exact = opts.filter((o) => norm(o.value) === w || norm(o.label) === w);
  if (exact.length === 1) return { one: exact[0] };
  const words = said.toLowerCase().split(/\s+/).filter(Boolean);
  const part = opts.filter((o) => { const l = `${o.label} ${o.value}`.toLowerCase(); return words.every((x) => l.includes(x)); });
  if (part.length === 1) return { one: part[0] };
  return { many: (exact.length ? exact : part).slice(0, 8) };
}

async function planWithoutAi(kit: RuntimeKit, ctx: any, text: string, books: HandbookRow[], reports: ReportRow[]): Promise<{ reply: string; ops: Op[]; report: any }> {
  const t = String(text).trim();
  // 1. A handbook step's phrase. A phrase whose values don't fit (a word where a number goes) gives way
  //    to the next one; its problem is the answer only if no phrase fits.
  let firstProblem = "";
  for (const b of books) for (const s of b.spec.steps) {
    if (!s.say.length || !kit.mayDo(ctx, s)) continue;
    phrase: for (const pattern of s.say) {
      const got = matchSay(pattern, t);
      if (!got) continue;
      const vars = await kit.handbookVars(ctx, {});
      const inputs: Record<string, any> = {};
      let eachField: { field: string; options: { value: string; label: string }[] } | null = null;
      let recordId: string | undefined;
      if (got.record) {
        const rows = (await kit.visibleRecords(ctx, kit.validCollection(s.record), 2000)) ?? [];
        const opts = rows.map((r: any) => ({ value: r.id, label: `${r[b.spec.label] ?? labelOf(r)}` }));
        const pick = pickOption(opts, got.record);
        if (!pick.one) { firstProblem ||= pick.many?.length ? `Which one: ${pick.many.map((o) => o.label).join(", ")}?` : `I couldn't find "${got.record}" in ${s.record}.`; continue phrase; }
        recordId = pick.one.value;
      }
      for (const a of s.ask) {
        const said = got[a.field];
        if (said == null) continue;
        if (a.type === "number") { const n = readNumber(said); if (n == null) { firstProblem ||= `"${said}" isn't a number (${a.label}).`; continue phrase; } inputs[a.field] = n; }
        else if (a.type === "month") { const m = readMonth(said); if (!m) { firstProblem ||= `"${said}" isn't a month (${a.label}); say e.g. December 2026 or 2026-12.`; continue phrase; } inputs[a.field] = m; }
        else if (a.type === "date") { const d = /^today$/i.test(said) ? vars.today : said; inputs[a.field] = d; }
        else if (a.type === "choice") {
          const opts = (await kit.askOptions(ctx, a, vars)) ?? [];
          if (ALL.test(said) && opts.length) { eachField = { field: a.field, options: opts }; continue; }
          const pick = pickOption(opts, said);
          if (!pick.one) { firstProblem ||= pick.many?.length ? `${a.label}: which one, ${pick.many.map((o) => `${o.label}`).join(", ")}?` : `${a.label}: I couldn't find "${said}". Options include ${opts.slice(0, 10).map((o) => o.label).join(", ")}.`; continue phrase; }
          inputs[a.field] = pick.one.value;
        } else inputs[a.field] = said;
      }
      const ops: Op[] = eachField
        ? eachField.options.map((o) => ({ op: "step", handbook: b.key, step: s.id, recordId, inputs: { ...inputs, [eachField!.field]: o.value }, title: s.name }))
        : [{ op: "step", handbook: b.key, step: s.id, recordId, inputs, title: s.name }];
      return { reply: `${s.name} (${b.title} handbook)${eachField ? `, for each of ${eachField.options.length}` : ""}.`, ops, report: null };
    }
  }
  if (firstProblem) return { reply: firstProblem, ops: [], report: null };
  // 2. A saved report by name: "salary register for December [columns a, b, c]".
  if (reports.length) {
    let body = t;
    let columns: string[] | undefined;
    const cm = /\b(?:with\s+)?(?:only\s+)?(?:the\s+)?columns?\s*:?\s+(.+)$|\bwith only\s+(.+)$|\bonly\s+(.+)$/i.exec(body);
    if (cm) { columns = (cm[1] ?? cm[2] ?? cm[3]).split(/\s*(?:,|\band\b|&)\s*/i).map((x) => x.trim()).filter(Boolean); body = body.slice(0, cm.index).trim(); }
    const words = new Set(body.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
    const scored = reports.map((r) => {
      const name = r.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
      const hit = name.filter((w) => words.has(w) || words.has(w.replace(/s$/, "")) || words.has(`${w}s`)).length;
      return { r, score: name.length ? hit / name.length : 0, hit };
    }).sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (best && best.hit && best.score >= 0.5) {
      const params: Record<string, string> = {};
      for (const p of best.r.spec.params ?? []) {
        if (p.type === "month") {
          const m = /\b(?:for|of|in)\s+([a-z]{3,9}\.?(?:\s+\d{4})?|\d{4}-\d{1,2}|\d{1,2}\/\d{4}|this month|last month|previous month)\b/i.exec(body);
          if (m && readMonth(m[1])) params[p.name] = readMonth(m[1]);
        } else {
          const label = (p.label ?? p.name).replace(/([a-z])([A-Z])/g, "$1 $2");
          const m = new RegExp(`\\b${label.replace(/\s+/g, "\\s*")}\\s*[:=]?\\s+([\\w-]+)`, "i").exec(body);
          if (m) params[p.name] = m[1];
        }
      }
      return { reply: `${best.r.name}${Object.keys(params).length ? ` (${Object.entries(params).map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}.`, ops: [], report: { key: best.r.key, params, columns } };
    }
  }
  // 3. Help.
  const phrases = books.flatMap((b) => b.spec.steps.filter((s) => s.say.length && kit.mayDo(ctx, s)).flatMap((s) => s.say.slice(0, 2)));
  return {
    reply: [
      "AI isn't in use right now, so I follow the handbooks' phrases and the saved reports. I can do:",
      ...phrases.map((p) => `• ${p}`),
      ...(reports.length ? [`• <report name> [for <month>] [columns a, b, c]: ${reports.map((r) => r.name).join(", ")}`] : []),
    ].join("\n"),
    ops: [], report: null,
  };
}

// ─── From ops to the records they change ─────────────────────────────────────

async function expandOps(kit: RuntimeKit, ctx: any, req: Request, ops: Op[], books: HandbookRow[]): Promise<{ actions: Action[]; groups: Group[] }> {
  const base = await kit.handbookVars(ctx, {});
  const actions: Action[] = [];
  const groups: Group[] = [];
  const rowsOf = async (c: string) => {
    const rows = await kit.visibleRecords(ctx, c, 5000);
    if (!rows) kit.deny(`Your role can't see ${c}.`);
    return rows!;
  };
  const targets = async (c: string, id?: string, where?: string[]) => {
    if (id) { const r = await kit.visibleRecord(ctx, c, id); return r ? [r] : []; }
    return filterRows(await rowsOf(c), where ?? [], base);
  };
  const items = async (e?: Each) => {
    if (!e) return [null];
    const c = kit.validCollection(e.collection);
    let rows = await rowsOf(c);
    if (e.ids?.length) rows = rows.filter((r: any) => e.ids!.includes(r.id));
    return filterRows(rows, e.where ?? [], base);
  };
  // A forEach of many single steps from the phrases becomes one group.
  const merged: Op[] = [];
  for (const o of ops) {
    const last = merged[merged.length - 1] as any;
    if (o.op === "step" && last?.op === "step" && last.handbook === o.handbook && last.step === o.step && !o.forEach && !last.forEach) (last.batch ??= [last.inputs]).push(o.inputs);
    else merged.push({ ...o });
  }
  for (const o of merged as any[]) {
    if (actions.length >= MAX_ACTIONS) throw new Error(`That is more than ${MAX_ACTIONS} changes at once; split it up`);
    if (o.op === "create") {
      const c = kit.validCollection(o.collection);
      if (!ctx.perms.data(c).create) kit.deny(`Your role can't add ${c}.`);
      const list = await items(o.forEach);
      const g: Group = { title: o.title || `Add ${c}`, kind: "create", collection: c, count: 0, columns: [], sample: [], skipped: [] };
      for (const it of list) {
        const data = compute(o.data, { ...base, item: it ?? {} });
        if (!g.columns.length) g.columns = Object.keys(data).slice(0, 10);
        actions.push({ kind: "create", collection: c, data, label: labelOf(data) });
        g.count++;
        if (g.sample.length < 15) g.sample.push(g.columns.map((k) => data[k] ?? ""));
      }
      if (o.forEach && !list.length) g.note = `No ${o.forEach.collection} match, so nothing will be added.`;
      groups.push(g);
    } else if (o.op === "update" || o.op === "delete") {
      const c = kit.validCollection(o.collection);
      const p = ctx.perms.data(c);
      if (o.op === "update" && p.edit === "none") kit.deny(`Your role can't change ${c}.`);
      if (o.op === "delete" && p.delete === "none") kit.deny(`Your role can't delete ${c}.`);
      const list = await targets(c, o.id, o.where);
      const g: Group = { title: o.title || `${o.op === "update" ? "Change" : "Delete"} ${c}`, kind: o.op, collection: c, count: 0, columns: [], sample: [], skipped: [] };
      for (const r of list) {
        if (o.op === "update") {
          const set = compute(o.set, { ...base, item: r });
          if (!g.columns.length) g.columns = ["Record", ...Object.keys(set).slice(0, 8)];
          actions.push({ kind: "update", collection: c, id: r.id, set, label: labelOf(r) });
          if (g.sample.length < 15) g.sample.push([labelOf(r), ...Object.keys(set).slice(0, 8).map((k) => `${fmt(r[k])} → ${fmt(set[k])}`)]);
        } else {
          g.columns = ["Record"];
          actions.push({ kind: "delete", collection: c, id: r.id, label: labelOf(r) });
          if (g.sample.length < 15) g.sample.push([labelOf(r)]);
        }
        g.count++;
      }
      if (!list.length) g.note = "No records match, so nothing will change.";
      if (o.op === "delete" && list.length) g.note = "Files attached to these records are deleted with them; Undo brings back the records, not the files.";
      groups.push(g);
    } else if (o.op === "step") {
      const hb = books.find((b) => b.key === o.handbook);
      if (!hb) throw new Error(`No handbook "${o.handbook}" is in use`);
      const step = hb.spec.steps.find((s) => s.id === o.step);
      if (!step) throw new Error(`No step "${o.step}" in the ${hb.title} handbook`);
      if (!kit.mayDo(ctx, step)) kit.deny(`"${step.name}" is done by ${step.who.join(" or ")}.`);
      const g: Group = { title: o.title || `${step.name} (${hb.title})`, kind: "step", collection: step.record, count: 0, columns: [], sample: [], skipped: [] };
      const runs: { recordId: string; inputs: Record<string, any> }[] = [];
      if (o.batch) for (const inp of o.batch) runs.push({ recordId: o.recordId ?? "", inputs: inp ?? {} });
      else for (const it of await items(o.forEach)) runs.push({ recordId: String(fill(o.recordId ?? "", { ...base, item: it ?? {} }) ?? ""), inputs: compute(o.inputs ?? {}, { ...base, item: it ?? {} }) });
      // Names for choices (employee HIN001 → Rahul Kumar) in the preview.
      const optionNames = new Map<string, Map<string, string>>();
      for (const a of step.ask) if (a.type === "choice") optionNames.set(a.field, new Map(((await kit.askOptions(ctx, a, base)) ?? []).map((x) => [x.value, x.label])));
      g.columns = [...(step.starts ? [] : ["Record"]), ...step.ask.map((a) => a.label)];
      // Defaults (e.g. the month) are fixed now, so the plan runs exactly as previewed.
      for (const r of runs) for (const a of step.ask) if ((r.inputs[a.field] == null || r.inputs[a.field] === "") && a.default != null) r.inputs[a.field] = fill(a.default, base);
      const memo = new Map<string, any[]>();
      const unitNames = new Map((await kit.companyUnits(ctx.companyId)).map((u) => [u.id, u.name]));
      for (const r of runs) {
        // Each record follows its own company's handbook (a sub-company's copy wins there).
        const { hb: own, unit } = await kit.handbookForStep(ctx, hb.key, step.id, r.recordId, r.inputs, undefined, memo);
        const shown = step.ask.map((a) => { const v = r.inputs[a.field]; return v == null || v === "" ? "" : optionNames.get(a.field)?.get(String(v)) ?? fmt(v); });
        const recLabel = r.recordId ? labelOf(await kit.visibleRecord(ctx, kit.validCollection(step.record), r.recordId)) || r.recordId : "";
        const label = [recLabel, ...shown].filter(Boolean).slice(0, 3).join(" · ");
        // A dry run: the step's checks and actions (stop: included) in a transaction that is always
        // rolled back, emails unsent, so the preview lists exactly what would fail.
        const ROLLBACK = new Error("dry run");
        try {
          await kit.inTransaction(async (tx) => {
            const p = await kit.prepareStep(ctx, own, step.id, r.recordId, r.inputs, tx);
            await kit.execStep(ctx, req, p, tx, []);
            throw ROLLBACK;
          });
        } catch (e: any) {
          if (e !== ROLLBACK) { g.skipped.push({ label: label || step.name, reason: e?.message ?? String(e) }); continue; }
        }
        actions.push({ kind: "step", handbook: hb.key, step: step.id, recordId: r.recordId, inputs: r.inputs, label: label || step.name, unit });
        if (own.company_id && own.company_id === unit && unitNames.has(unit!)) {
          const n = `${unitNames.get(unit!)} follows its own ${own.title} handbook (v${own.version}).`;
          if (!g.note?.includes(n)) g.note = [g.note, n].filter(Boolean).join(" ");
        }
        g.count++;
        if (g.sample.length < 15) g.sample.push([...(step.starts ? [] : [recLabel]), ...shown]);
      }
      groups.push(g);
    }
  }
  if (actions.length > MAX_ACTIONS) throw new Error(`That is more than ${MAX_ACTIONS} changes at once; split it up`);
  return { actions, groups };
}
const fmt = (v: any) => (v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v).slice(0, 60) : String(v));

// ─── Routes ──────────────────────────────────────────────────────────────────

export function registerAppCommandRoutes(app: Express, kit: RuntimeKit) {
  const { runtimeAuth, handle } = kit;

  /** The person's context, if the Command Centre is on for them. */
  async function commandContext(req: Request, res: Response) {
    const ctx = await kit.context(req, res);
    if (!ctx) return null;
    if (ctx.guest) { res.status(403).json({ message: "The Command Centre is for staff." }); return null; }
    const settings = await getCommandSettings(ctx.appRow.id, ctx.dataCompanyId);
    if (!settings.enabled) { res.status(403).json({ message: "The Command Centre is switched off for this company." }); return null; }
    if (!ctx.perms.commandAllowed()) { res.status(403).json({ message: "Your role in this app doesn't include the Command Centre." }); return null; }
    return { ctx, settings };
  }
  async function phrasesMode(ctx: any) {
    const mode = await getMode(ctx.appRow.id, ctx.dataCompanyId, ctx.unit);
    return { mode, phrases: handbookActive(mode) };
  }
  const reportInfo = (r: ReportRow) => ({ key: r.key, name: r.name, description: r.spec.description ?? "", params: r.spec.params ?? [], columns: r.spec.columns.map((c) => (c.pivot ? `one per ${c.pivot.array} ${c.pivot.key}` : c.label)), scope: r.company_id ? "company" : "app" });

  async function report(ctx: any, req: any, reports: ReportRow[]): Promise<ReportResult> {
    let spec: ReportSpec;
    if (req.spec) spec = normalizeReport(req.spec);
    else {
      const row = reports.find((r) => r.key === String(req.key ?? "")) ?? reports.find((r) => norm(r.name) === norm(req.key));
      if (!row) throw new Error(`No saved report "${req.key}"`);
      spec = normalizeReport(row.spec);
    }
    const c = kit.validCollection(spec.source);
    const records = await kit.visibleRecords(ctx, c, 5000);
    if (!records) kit.deny(`Your role can't see ${c}, so it can't run this report.`);
    const add = Array.isArray(req.add) && req.add.length ? normalizeReport({ name: "x", source: "x", columns: req.add }).columns : undefined;
    const r = runReport(spec, records!, req.params && typeof req.params === "object" ? req.params : {}, {
      columns: Array.isArray(req.columns) ? req.columns.map(String) : undefined, add, where: Array.isArray(req.where) ? req.where.map(String) : undefined,
    });
    // What can be saved as a report of its own: a new spec, or a saved one narrowed or extended.
    const shaped = !!req.spec || !!(req.columns?.length || req.add?.length || req.where?.length);
    const { columnsUsed, ...out } = r;
    return Object.assign(out, { spec: shaped ? { ...spec, key: undefined, name: req.spec ? spec.name : `${spec.name} (my columns)`, columns: columnsUsed, where: [...(spec.where ?? []), ...(Array.isArray(req.where) ? req.where.map(String) : [])] } : undefined }) as any;
  }

  // Is it on for me, and what can it do.
  app.get("/api/app-runtime/:appId/:env/command", runtimeAuth, handle(async (req, res) => {
    const ctx = await kit.context(req, res);
    if (!ctx) return;
    const settings = ctx.guest ? null : await getCommandSettings(ctx.appRow.id, ctx.dataCompanyId);
    const enabled = !!settings?.enabled && ctx.perms.commandAllowed();
    if (!enabled) return res.json({ enabled: false });
    const { mode, phrases } = await phrasesMode(ctx);
    const books = await activeHandbooks(ctx.appRow.id, ctx.dataCompanyId, ctx.env, ctx.unit);
    const reports = await listReports(ctx.appRow.id, ctx.dataCompanyId);
    const units = ctx.canSwitch ? await kit.companyUnits(ctx.companyId) : [];
    res.json({
      enabled: true, mode, usingAi: !phrases, ai: aiDown(),
      // The company and its sub-companies: the page may let the person pick one (zyphos.scope.set).
      units, unit: ctx.unit, unitName: units.find((u) => u.id === ctx.unit)?.name ?? null,
      phrases: books.flatMap((b) => b.spec.steps.filter((s) => s.say.length && kit.mayDo(ctx, s)).map((s) => ({ handbook: b.key, step: s.id, name: s.name, say: s.say }))),
      reports: reports.map(reportInfo),
    });
  }));

  // Plan: text → a reply, a previewed plan to confirm, and/or a report.
  app.post("/api/app-runtime/:appId/:env/command", runtimeAuth, aiApiLimiter, handle(async (req, res) => {
    const cc = await commandContext(req, res);
    if (!cc) return;
    const { ctx, settings } = cc;
    const text = String(req.body?.text ?? "").trim().slice(0, 2000);
    if (!text) return res.status(400).json({ message: "Type what you want done" });
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
    const books = await activeHandbooks(ctx.appRow.id, ctx.dataCompanyId, ctx.env, ctx.unit);
    const reports = await listReports(ctx.appRow.id, ctx.dataCompanyId);
    let { phrases } = await phrasesMode(ctx);
    let plan: { reply: string; ops: Op[]; report: any };
    let fellBack = "";
    // AI is charged to the company in credits (Pricing Config, advanced tier). Super-admins trying
    // the app aren't charged. Over the credit limit, the Command Centre works without AI.
    const payer: string | null = ctx.superAdmin ? null : ctx.dataCompanyId;
    const usage = { input: 0, output: 0 };
    if (!phrases && payer && (await checkCreditLimit(payer)).isOverLimit) {
      phrases = true;
      fellBack = "Your company's credits have run out, so I followed the handbooks without AI (top up credits to use AI). ";
    }
    if (!phrases) {
      try {
        plan = await planWithAi(kit, ctx, text, history, settings, books, reports, usage);
        markAiSuccess();
      } catch (err: any) {
        markAiFailure(err);
        const { mode } = await phrasesMode(ctx);
        if (mode === "off") return res.status(502).json({ message: `The AI isn't available: ${err?.message ?? err}` });
        phrases = true;
        fellBack = "The AI isn't available, so I followed the handbooks. ";
        plan = await planWithoutAi(kit, ctx, text, books, reports);
      }
    } else plan = await planWithoutAi(kit, ctx, text, books, reports);
    const mode = phrases ? "phrases" : "ai";
    const out: any = { reply: fellBack + plan.reply, mode };
    const warnings: string[] = [];
    if (plan.report) {
      try { out.report = await report(ctx, plan.report, reports); }
      catch (e: any) { if (kit.isDenied(e)) throw e; warnings.push(`The report couldn't run: ${e.message}`); }
    }
    if (plan.ops.length) {
      const { actions, groups } = await expandOps(kit, ctx, req, plan.ops, books);
      out.plan = { groups, total: actions.length, skipped: groups.reduce((n, g) => n + g.skipped.length, 0) };
      if (actions.length) {
        const [row] = await q(`INSERT INTO app_command_log (app_id, company_id, env, user_id, text, mode, status, reply, plan) VALUES ($1, $2, $3, $4, $5, $6, 'planned', $7, $8) RETURNING id`,
          [ctx.appRow.id, ctx.dataCompanyId, ctx.env, ctx.userId, text, mode, out.reply, JSON.stringify({ actions, groups, unit: ctx.unit })]);
        out.id = row.id;
      }
    }
    if (!out.id) {
      const [row] = await q(`INSERT INTO app_command_log (app_id, company_id, env, user_id, text, mode, status, reply, result) VALUES ($1, $2, $3, $4, $5, $6, 'answered', $7, $8) RETURNING id`,
        [ctx.appRow.id, ctx.dataCompanyId, ctx.env, ctx.userId, text, mode, out.reply, JSON.stringify(out.report ? { report: { key: out.report.key, count: out.report.count } } : {})]);
      out.logId = row.id;
    }
    const tokens = usage.input + usage.output;
    if (tokens) {
      const cost = payer ? await aiTokenCost(usage.input, usage.output, "advanced") : 0;
      if (cost > 0) await deductCredits(payer!, cost, `Command Centre — ${ctx.appRow.name}: "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}" (${tokens} AI tokens)`, out.id ?? out.logId);
      await q(`UPDATE app_command_log SET tokens = $2, cost = $3 WHERE id = $1`, [out.id ?? out.logId, tokens, cost]);
      if (cost > 0) out.usage = { tokens, cost };
    }
    delete out.logId;
    if (warnings.length) out.warnings = warnings;
    res.json(out);
  }));

  // Run a confirmed plan: everything in one transaction.
  app.post("/api/app-runtime/:appId/:env/command/:id/run", runtimeAuth, handle(async (req, res) => {
    const cc = await commandContext(req, res);
    if (!cc) return;
    const { ctx } = cc;
    const [log] = await q(`UPDATE app_command_log SET status = 'running' WHERE id = $1 AND app_id = $2 AND env = $3 AND user_id = $4 AND status = 'planned' AND created_at > NOW() - INTERVAL '30 minutes' RETURNING *`,
      [String(req.params.id), ctx.appRow.id, ctx.env, ctx.userId]);
    if (!log) return res.status(409).json({ message: "This plan has already run, was cancelled, or is more than 30 minutes old. Ask again." });
    const actions: Action[] = log.plan?.actions ?? [];
    ctx.unit = log.plan?.unit ?? null;
    const booksByUnit = new Map<string, HandbookRow[]>();
    const booksFor = async (unit: string | null | undefined) => {
      const k = unit ?? "";
      if (!booksByUnit.has(k)) booksByUnit.set(k, await activeHandbooks(ctx.appRow.id, ctx.dataCompanyId, ctx.env, unit ?? null));
      return booksByUnit.get(k)!;
    };
    const sends: any[] = [];
    const undo = { creates: [] as any[], updates: [] as any[], deletes: [] as any[], steps: 0 };
    const stepLogs: { hb: HandbookRow; step: string; collection: string; recordId: string | null; inputs: any; result: any }[] = [];
    const counts: Record<string, number> = {};
    const notes: string[] = [];
    let current = "";
    try {
      await kit.inTransaction(async (tx) => {
        for (const a of actions) {
          current = a.label;
          if (a.kind === "create") {
            const row = await kit.createAs(ctx, a.collection, a.data, tx);
            const [raw] = await tx.q(`SELECT data FROM app_records WHERE id = $1`, [row.id]);
            undo.creates.push({ collection: a.collection, id: row.id, data: raw.data });
          } else if (a.kind === "update") {
            const [before] = await tx.q(`SELECT data FROM app_records WHERE id = $1 FOR UPDATE`, [a.id]);
            await kit.updateAs(ctx, a.collection, a.id, a.set, tx);
            const [after] = await tx.q(`SELECT data FROM app_records WHERE id = $1`, [a.id]);
            undo.updates.push({ collection: a.collection, id: a.id, before: before?.data, after: after?.data });
          } else if (a.kind === "delete") {
            undo.deletes.push(await kit.deleteAs(ctx, a.collection, a.id, tx));
          } else if (a.kind === "step") {
            const hb = (await booksFor(a.unit === undefined ? ctx.unit : a.unit)).find((b) => b.key === a.handbook);
            if (!hb) throw new Error(`The ${a.handbook} handbook is no longer in use`);
            const p = await kit.prepareStep(ctx, hb, a.step, a.recordId, a.inputs, tx);
            const out = await kit.execStep(ctx, req, p, tx, sends);
            notes.push(...out.notes);
            undo.steps++;
            stepLogs.push({ hb, step: a.step, collection: p.c, recordId: out.record?.id ?? null, inputs: p.inputs, result: { done: out.done, notes: out.notes, command: log.id } });
          }
          counts[a.kind] = (counts[a.kind] ?? 0) + 1;
        }
      });
    } catch (err: any) {
      const message = `${current ? `${current}: ` : ""}${err?.message ?? err}. Nothing was changed.`;
      await q(`UPDATE app_command_log SET status = 'failed', ran_at = NOW(), result = $2 WHERE id = $1`, [log.id, JSON.stringify({ error: message })]);
      return res.status(kit.isDenied(err) ? 403 : 400).json({ message });
    }
    const done: any[] = [];
    const warnings: string[] = [];
    await kit.runSends(sends, done, warnings);
    for (const s of stepLogs) await logRun({ appId: ctx.appRow.id, companyId: ctx.dataCompanyId, env: ctx.env, handbook: s.hb, step: s.step, collection: s.collection, recordId: s.recordId, userId: ctx.userId, inputs: s.inputs, result: s.result, ok: true });
    const undoable = undo.steps === 0 && (undo.creates.length + undo.updates.length + undo.deletes.length) > 0;
    const summary = [counts.create && `${counts.create} added`, counts.update && `${counts.update} changed`, counts.delete && `${counts.delete} deleted`, counts.step && `${counts.step} handbook step${counts.step > 1 ? "s" : ""} done`].filter(Boolean).join(", ") || "Nothing to do";
    await q(`UPDATE app_command_log SET status = 'done', ran_at = NOW(), result = $2, undo = $3 WHERE id = $1`, [log.id, JSON.stringify({ summary, counts, notes, warnings, done }), undoable ? JSON.stringify(undo) : null]);
    res.json({ ok: true, summary, counts, notes, warnings, undoable });
  }));

  app.post("/api/app-runtime/:appId/:env/command/:id/cancel", runtimeAuth, handle(async (req, res) => {
    const cc = await commandContext(req, res);
    if (!cc) return;
    await q(`UPDATE app_command_log SET status = 'cancelled' WHERE id = $1 AND app_id = $2 AND user_id = $3 AND status = 'planned'`, [String(req.params.id), cc.ctx.appRow.id, cc.ctx.userId]);
    res.json({ ok: true });
  }));

  // Undo: the same person, within a day, only if those records haven't changed since.
  app.post("/api/app-runtime/:appId/:env/command/:id/undo", runtimeAuth, handle(async (req, res) => {
    const cc = await commandContext(req, res);
    if (!cc) return;
    const { ctx } = cc;
    const [log] = await q(`SELECT * FROM app_command_log WHERE id = $1 AND app_id = $2 AND env = $3 AND user_id = $4`, [String(req.params.id), ctx.appRow.id, ctx.env, ctx.userId]);
    if (!log) return res.status(404).json({ message: "Command not found" });
    if (log.status !== "done" || !log.undo) return res.status(409).json({ message: log.status === "undone" ? "Already undone." : "This command can't be undone (handbook steps, and commands that changed nothing, can't)." });
    if (Date.now() - new Date(log.ran_at).getTime() > 24 * 3600_000) return res.status(409).json({ message: "Undo is possible for 24 hours after a command; this one is older." });
    const u = log.undo;
    const changed: string[] = [];
    try {
      await kit.inTransaction(async (tx) => {
        for (const c of u.creates) {
          const r = await tx.q(`DELETE FROM app_records WHERE id = $1 AND app_id = $2 AND data = $3::jsonb RETURNING id`, [c.id, ctx.appRow.id, JSON.stringify(c.data)]);
          if (!r.length && (await tx.q(`SELECT 1 FROM app_records WHERE id = $1`, [c.id])).length) changed.push(`${labelOf(c.data)} (${c.collection})`);
        }
        for (const c of u.updates) {
          const r = await tx.q(`UPDATE app_records SET data = $3::jsonb, updated_at = NOW() WHERE id = $1 AND app_id = $2 AND data = $4::jsonb RETURNING id`, [c.id, ctx.appRow.id, JSON.stringify(c.before), JSON.stringify(c.after)]);
          if (!r.length) changed.push(`${labelOf(c.after ?? c.before)} (${c.collection})`);
        }
        for (const row of u.deletes) {
          await tx.q(`INSERT INTO app_records SELECT * FROM jsonb_populate_record(NULL::app_records, $1::jsonb) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(row)]);
        }
        if (changed.length) throw new Error("changed");
      });
    } catch (err: any) {
      if (changed.length) return res.status(409).json({ message: `Not undone: these records were changed after the command: ${changed.slice(0, 10).join(", ")}${changed.length > 10 ? " …" : ""}. Nothing was changed.` });
      throw err;
    }
    await q(`UPDATE app_command_log SET status = 'undone', undone_at = NOW() WHERE id = $1`, [log.id]);
    res.json({ ok: true, summary: `Undone: ${[u.creates.length && `${u.creates.length} removed`, u.updates.length && `${u.updates.length} put back`, u.deletes.length && `${u.deletes.length} restored`].filter(Boolean).join(", ")}` });
  }));

  // Run a report (json), or download it (format xlsx | csv).
  app.post("/api/app-runtime/:appId/:env/command/report", runtimeAuth, handle(async (req, res) => {
    const cc = await commandContext(req, res);
    if (!cc) return;
    const reports = await listReports(cc.ctx.appRow.id, cc.ctx.dataCompanyId);
    const r = await report(cc.ctx, req.body ?? {}, reports);
    const format = req.body?.format;
    if (format === "xlsx" || format === "csv") {
      const f = await reportFile(r, format);
      res.setHeader("Content-Type", f.type);
      res.setHeader("Content-Disposition", `attachment; filename="${f.name.replace(/"/g, "")}"`);
      return res.send(f.body);
    }
    res.json(r);
  }));

  // Save a report for the company (everyone with the Command Centre there sees it).
  app.post("/api/app-runtime/:appId/:env/command/reports", runtimeAuth, handle(async (req, res) => {
    const cc = await commandContext(req, res);
    if (!cc) return;
    const company = cc.ctx.env === "draft" ? "" : cc.ctx.dataCompanyId ?? "";
    const row = await saveReport(cc.ctx.appRow.id, company, req.body?.spec, cc.ctx.userId);
    res.json(reportInfo(row));
  }));

  app.get("/api/app-runtime/:appId/:env/command/history", runtimeAuth, handle(async (req, res) => {
    const cc = await commandContext(req, res);
    if (!cc) return;
    const rows = await q(`SELECT id, text, mode, status, reply, result->>'summary' AS summary, created_at AS "at", ran_at AS "ranAt", (undo IS NOT NULL AND status = 'done' AND ran_at > NOW() - INTERVAL '24 hours') AS undoable
      FROM app_command_log WHERE app_id = $1 AND env = $2 AND user_id = $3 ORDER BY created_at DESC LIMIT 30`, [cc.ctx.appRow.id, cc.ctx.env, cc.ctx.userId]);
    res.json(rows);
  }));
}

/** For the Access Control card: who changed what, and storage helpers. */
export async function commandStats(appId: string, companyId: string) {
  const [r] = await q(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE status = 'done')::int AS done, COALESCE(SUM(tokens), 0)::int AS tokens, SUM(cost) AS cost FROM app_command_log WHERE app_id = $1 AND company_id IS NOT DISTINCT FROM $2 AND created_at > NOW() - INTERVAL '30 days'`, [appId, companyId]);
  return r;
}
