// Handbooks: the approved playbook of a process in a Custom App (Onboarding, Payroll …), written
// for people and for Zyphos at once, and the GRADE engine that follows it without AI:
//   Guide    – the handbook's text for each step, and a search that answers "how do I …"
//   Route    – who does each step (app roles), and which steps the signed-in user may do
//   Analyse  – each step's conditions checked against the record, with reasons
//   Decide   – the next step(s) for a record, and what blocks them
//   Execute  – the step's declared actions (update, create, code, email …), under the user's
//              own permissions, logged in handbook_runs
//
// A handbook is Markdown. Fenced ```process blocks (YAML) carry what Zyphos reads: the first holds
// the process (handbook, title, record, states …), each other one a step. The text around a block
// is that step's explanation for people. Example (the full format is in HANDBOOK_FORMAT below):
//
//   ## Confirm joining
//   When the candidate reports, HR confirms joining …
//   ```process
//   step: confirm-joining
//   who: [hr, admin]
//   from: [Accepted]
//   when: ["count(onboardingDocs where offerId = {{record.id}} and status != Verified) = 0"]
//   ask:
//     - { field: joinDate, label: Date of joining, type: date, default: "{{record.joinDate}}", required: true }
//   do:
//     - update: { joinDate: "{{inputs.joinDate}}", joinedOn: "{{inputs.joinDate}}" }
//   to: Joined
//   ```
//
// Handbooks belong to an app (company_id '' = the app's own, from its builder) or to a company
// (its own copy, which wins). Company admins and super-admins edit and approve them (Access
// Control → Custom Apps → Handbooks). Handbook mode per app and company: off, on (always follow
// the handbook, no AI), auto (only while AI fails). In handbook mode the app's AI agents answer
// from the handbook. Tables are raw SQL (runHandbookMigration).
import { parentCompanyOf } from "./company-tree";
import YAML from "yaml";
import { pool } from "./db";

const q = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows;

export async function runHandbookMigration(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS handbooks (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
      app_id VARCHAR NOT NULL,
      company_id VARCHAR NOT NULL DEFAULT '',
      key TEXT NOT NULL,
      version INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      title TEXT NOT NULL,
      markdown TEXT NOT NULL,
      spec JSONB NOT NULL,
      issues JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_by VARCHAR,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      approved_by VARCHAR,
      approved_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS handbooks_app ON handbooks (app_id, company_id, key, status);
    CREATE TABLE IF NOT EXISTS handbook_settings (
      app_id VARCHAR NOT NULL,
      company_id VARCHAR NOT NULL,
      mode TEXT NOT NULL DEFAULT 'auto',
      updated_by VARCHAR,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (app_id, company_id)
    );
    CREATE TABLE IF NOT EXISTS handbook_runs (
      id BIGSERIAL PRIMARY KEY,
      app_id VARCHAR NOT NULL,
      company_id VARCHAR,
      env TEXT NOT NULL,
      handbook_id VARCHAR NOT NULL,
      handbook_version INTEGER NOT NULL,
      step TEXT NOT NULL,
      collection TEXT,
      record_id VARCHAR,
      user_id VARCHAR,
      inputs JSONB,
      result JSONB,
      ok BOOLEAN NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS handbook_runs_record ON handbook_runs (app_id, company_id, env, record_id);
  `);
}

// ─── The format ──────────────────────────────────────────────────────────────

export type AskField = {
  field: string; label: string; type: "text" | "textarea" | "date" | "month" | "number" | "email" | "choice";
  required: boolean; default?: string; options?: string[];
  optionsFrom?: { collection: string; value: string; label?: string; where?: Record<string, any> };
  help?: string;
};
export type Action = { if?: string } & (
  | { kind: "update"; collection?: string; id?: string; where?: Record<string, any>; data: Record<string, any> }
  | { kind: "upsert"; collection: string; where: Record<string, any>; data: Record<string, any> }
  | { kind: "create"; collection: string; data: Record<string, any>; as?: string }
  | { kind: "lookup"; collection: string; where: Record<string, any>; as: string }
  | { kind: "set"; values: Record<string, any> }
  | { kind: "code"; collection: string; field: string; pattern: string; ent?: string; dept?: string; start?: string; as: string }
  | { kind: "email"; to: string; subject: string; text: string }
  | { kind: "invite"; email: string; name?: string; mobile?: string; roles: string[]; days?: number; link?: Record<string, any> }
  | { kind: "note"; text: string }
  | { kind: "stop"; text: string });
export type Step = {
  id: string; name: string; who: string[]; record: string; page?: string; from: string[]; to?: string;
  when: string[]; ask: AskField[]; do: Action[]; next: string[]; ifFails?: string; starts: boolean;
  text: string; heading: string;
  /** Phrases that run the step from the Command Centre without AI: "add {code} of {amount} for {employee} [for {month}]". */
  say: string[];
};
export type HandbookSpec = {
  key: string; title: string; summary?: string; record: string; stateField: string; states: string[];
  roles: string[]; label: string; steps: Step[]; sections: { heading: string; text: string; step?: string }[];
};
export type Issue = { level: "error" | "warning"; where: string; message: string };

export const HANDBOOK_FORMAT = `A handbook is Markdown with fenced \`\`\`process blocks (YAML).
First block, the process:
  handbook: onboarding            # key, lower-case
  title: Onboarding
  record: offers                  # the collection whose records go through the process
  state-field: status             # default status
  states: [Draft, Released, Accepted, Joined, Declined]
  roles: [hr, admin]              # app roles involved
  label: candidateName            # field that names a record
Each step:
  step: confirm-joining           # id
  name: Confirm joining
  who: [hr, admin]                # app roles that do it (empty: anyone with the app)
  record: offers                  # optional, default the process record
  page: onboarding                # optional: the page where people do it
  from: [Accepted]                # states it applies in; "starts: true" for a step that creates the record
  when:                           # conditions, all must hold: path op value
    - "payGroupCode exists"
    - "inputAmount > 0"
    - "count(onboardingDocs where offerId = {{record.id}} and status != Verified) = 0"
  ask:                            # what the person enters
    - { field: joinDate, label: Date of joining, type: date, default: "{{record.joinDate}}", required: true }
    - { field: payGroupCode, type: choice, options-from: { collection: payGroups, value: code, label: name } }
  do:                             # actions in order; {{record.x}} {{inputs.x}} {{user.name}} {{today}} {{company.id}} {{<as>.x}}, {{a|fallback}}
    - lookup: { collection: companySettings, where: { companyId: "{{company.id}}" }, as: settings }
    - code: { collection: employees, field: empCode, pattern: "{{settings.codePattern|{ENT}-{SEQ4}}}", ent: "{{settings.code}}", start: "{{settings.nextSeq}}", dept: "{{record.department}}", as: empCode }
      # the next unused code after the highest in use (never below start); {{empCode_next}} is the number after it
    - create: { collection: employees, data: { empCode: "{{empCode}}", joinDate: "{{inputs.joinDate}}" }, as: employee }
    - update: { joinedOn: "{{inputs.joinDate}}" }          # the record itself (or collection + id)
    - email: { to: "{{record.candidateEmail}}", subject: "Welcome", text: "Dear {{record.candidateName}} …" }
    - invite: { email: "{{record.candidateEmail}}", name: "{{record.candidateName}}", roles: [candidate], days: 30 }
    - update: { collection: candidates, id: "{{record.candidateId}}", data: { stage: Hired }, if: "candidateId exists" }   # if: on any action
    - update: { collection: onboardingDocs, where: { offerId: "{{record.id}}" }, data: { employeeId: "{{empCode}}" } }  # every match
    - upsert: { collection: companySettings, where: { companyId: "{{company.id}}" }, data: { nextSeq: "{{empCode_next}}" } }
    - set: { probationEnd: { date: "{{inputs.joinDate}}", addMonths: "{{record.probationMonths}}", addDays: -1 }, firstName: { word: "{{record.candidateName}}", index: 0 } }
      # also { rest: X } { lower: X } { upper: X } { number: X } { first: [a, b] } { join: [a, b], with: " " } { if: "cond", then: X, else: Y }
    - note: "Send the appointment letter from the Onboarding page."
    - stop: "Payroll for {{inputs.month}} is locked"      # with if: ends the step, nothing is kept
  to: Joined                      # the state afterwards
  next: [start-plan]
  if-fails: "What to do when it can't be done."
  say:                            # optional: phrases that run the step from the Command Centre, also without AI
    - "add {code} of {amount} for {employee} [for {month}]"   # {field} = an ask field, [ … ] optional
Ask types: text, textarea, date, month (YYYY-MM), number, email, choice. options-from label may be a template: "{{firstName}} {{lastName}}".
In a said phrase, "all" (or "everyone", "all employees") for a choice runs the step once for every option.
{{month}} is the current month (YYYY-MM).
Conditions read the record's fields (payGroupCode), or record.x, inputs.x, user.x, company.id, today, and names set by earlier actions (settings.code).
Operators: = != > >= < <= exists missing in contains. Values: words, numbers, "quoted", [lists], {{templates}}.`;

const slug = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).map((x) => String(x).trim()).filter(Boolean);
const ASK_TYPES = new Set(["text", "textarea", "date", "month", "number", "email", "choice"]);

/** Reads a handbook's Markdown into its spec, with the problems found while reading. */
export function parseHandbook(markdown: string): { spec: HandbookSpec | null; issues: Issue[] } {
  const issues: Issue[] = [];
  const md = String(markdown ?? "").replace(/\r\n/g, "\n");
  const lines = md.split("\n");
  // Sections (for the guide and search): text under each heading, without the process blocks.
  type Block = { start: number; end: number; body: string };
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^```process\s*$/.test(lines[i])) {
      const start = i;
      let j = i + 1;
      while (j < lines.length && !/^```\s*$/.test(lines[j])) j++;
      if (j >= lines.length) issues.push({ level: "error", where: `line ${i + 1}`, message: "A ```process block isn't closed with ```" });
      blocks.push({ start, end: j, body: lines.slice(i + 1, j).join("\n") });
      i = j;
    }
  }
  const headingAt = (n: number) => { for (let i = n; i >= 0; i--) { const m = /^(#{1,4})\s+(.*)$/.exec(lines[i]); if (m) return { line: i, text: m[2].trim() }; } return { line: -1, text: "" }; };
  const sectionText = (from: number, blockStart: number) => {
    const out: string[] = [];
    for (let i = from + 1; i < lines.length; i++) {
      if (i > from && /^#{1,4}\s+/.test(lines[i])) break;
      if (blocks.some((b) => i >= b.start && i <= b.end)) continue;
      out.push(lines[i]);
    }
    return out.join("\n").trim();
  };

  let header: any = null;
  const steps: Step[] = [];
  for (const b of blocks) {
    let doc: any;
    try { doc = YAML.parse(b.body); } catch (e: any) { issues.push({ level: "error", where: `line ${b.start + 1}`, message: `The process block isn't valid YAML: ${e.message.split("\n")[0]}` }); continue; }
    if (!doc || typeof doc !== "object") { issues.push({ level: "error", where: `line ${b.start + 1}`, message: "Empty process block" }); continue; }
    const h = headingAt(b.start);
    if (doc.handbook !== undefined) {
      if (header) issues.push({ level: "error", where: `line ${b.start + 1}`, message: "Only one block may start with handbook:" });
      header = doc;
      continue;
    }
    if (doc.step === undefined) { issues.push({ level: "error", where: `line ${b.start + 1}`, message: "A process block needs handbook: (the process) or step: (a step)" }); continue; }
    const where = `step ${doc.step}`;
    const ask: AskField[] = (Array.isArray(doc.ask) ? doc.ask : []).map((a: any, i: number) => {
      if (!a || typeof a !== "object" || !a.field) { issues.push({ level: "error", where, message: `ask #${i + 1} needs a field` }); return null; }
      const type = String(a.type ?? (a.options || a["options-from"] ? "choice" : "text"));
      if (!ASK_TYPES.has(type)) issues.push({ level: "error", where, message: `ask ${a.field}: type must be one of ${Array.from(ASK_TYPES).join(", ")}` });
      const of = a["options-from"] ?? a.optionsFrom;
      return {
        field: String(a.field), label: String(a.label ?? a.field), type: type as AskField["type"], required: a.required === true,
        default: a.default == null ? undefined : String(a.default), options: a.options ? list(a.options) : undefined,
        optionsFrom: of ? { collection: String(of.collection ?? ""), value: String(of.value ?? "id"), label: of.label ? String(of.label) : undefined, where: of.where && typeof of.where === "object" ? of.where : undefined } : undefined,
        help: a.help ? String(a.help) : undefined,
      };
    }).filter(Boolean);
    const actions: Action[] = [];
    for (const [i, a] of (Array.isArray(doc.do) ? doc.do : doc.do ? [doc.do] : []).entries()) {
      const at = `${where}, action ${i + 1}`;
      if (typeof a === "string") { actions.push({ kind: "note", text: a }); continue; }
      const kind = a && typeof a === "object" ? Object.keys(a).find((k) => k !== "if") ?? "" : "";
      const v = a?.[kind];
      // if: next to the action, or inside it (update: { ..., if: ... })
      const inner = v && typeof v === "object" && !Array.isArray(v) && v.if != null ? v.if : undefined;
      const cond = a && typeof a === "object" && (a.if ?? inner) != null ? { if: String(a.if ?? inner) } : {};
      if (inner != null) delete v.if;
      if (cond.if) { try { parseCondition(cond.if); } catch (e: any) { issues.push({ level: "error", where: at, message: `if: ${e.message}` }); } }
      const obj = (x: any) => x && typeof x === "object" && !Array.isArray(x);
      if (kind === "update" && obj(v)) {
        const isTarget = typeof v.collection === "string" && obj(v.data);
        actions.push(isTarget ? { ...cond, kind, collection: v.collection, id: v.id ? String(v.id) : undefined, where: obj(v.where) ? v.where : undefined, data: v.data } : { ...cond, kind, data: v });
        if (isTarget && !v.id && !obj(v.where)) issues.push({ level: "error", where: at, message: "update of another collection needs id or where" });
      } else if (kind === "upsert" && v?.collection && obj(v.where) && obj(v.data)) actions.push({ ...cond, kind, collection: String(v.collection), where: v.where, data: v.data });
      else if (kind === "create" && v?.collection && obj(v.data)) actions.push({ ...cond, kind, collection: String(v.collection), data: v.data, as: v.as ? String(v.as) : undefined });
      else if (kind === "lookup" && v?.collection && v?.as) actions.push({ ...cond, kind, collection: String(v.collection), where: obj(v.where) ? v.where : {}, as: String(v.as) });
      else if (kind === "set" && obj(v)) actions.push({ ...cond, kind, values: v });
      else if (kind === "code" && v?.collection && v?.field) actions.push({ ...cond, kind, collection: String(v.collection), field: String(v.field), pattern: String(v.pattern ?? "{ENT}-{SEQ4}"), ent: v.ent != null ? String(v.ent) : undefined, dept: v.dept != null ? String(v.dept) : undefined, start: v.start != null ? String(v.start) : undefined, as: String(v.as ?? "code") });
      else if (kind === "email" && v?.to && v?.subject) actions.push({ ...cond, kind, to: String(v.to), subject: String(v.subject), text: String(v.text ?? "") });
      else if (kind === "invite" && v?.email) actions.push({ ...cond, kind, email: String(v.email), name: v.name ? String(v.name) : undefined, mobile: v.mobile ? String(v.mobile) : undefined, roles: list(v.roles), days: Number(v.days) || undefined, link: v.link && typeof v.link === "object" ? v.link : undefined });
      else if (kind === "note") actions.push({ ...cond, kind, text: String(v ?? "") });
      else if (kind === "stop" && v && (typeof v !== "object" || v.text)) actions.push({ ...cond, kind, text: String(typeof v === "object" ? v.text : v) });
      else issues.push({ level: "error", where: at, message: `Unknown or incomplete action "${kind || JSON.stringify(a)}" (use update, upsert, create, lookup, set, code, email, invite, note or stop)` });
    }
    const text = h.line >= 0 ? sectionText(h.line, b.start) : "";
    steps.push({
      id: slug(doc.step), name: String(doc.name ?? h.text ?? doc.step), who: list(doc.who), record: String(doc.record ?? ""),
      page: doc.page ? String(doc.page) : undefined, from: list(doc.from), to: doc.to != null ? String(doc.to) : undefined,
      when: list(doc.when), ask, do: actions, next: list(doc.next).map(slug), ifFails: doc["if-fails"] ? String(doc["if-fails"]) : undefined,
      starts: doc.starts === true, text, heading: h.text, say: list(doc.say),
    });
  }
  if (!header) {
    issues.push({ level: "error", where: "handbook", message: "No ```process block with handbook: (the process: key, title, record, states)" });
    return { spec: null, issues };
  }
  const record = String(header.record ?? "");
  if (!record) issues.push({ level: "error", where: "handbook", message: "record: (the collection the process follows) is missing" });
  for (const s of steps) if (!s.record) s.record = record;
  // Sections for the guide and search.
  const sections: HandbookSpec["sections"] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,4})\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    const text = sectionText(i, i);
    const step = steps.find((s) => s.heading === m[2].trim());
    sections.push({ heading: m[2].trim(), text, step: step?.id });
  }
  const spec: HandbookSpec = {
    key: slug(header.handbook), title: String(header.title ?? header.handbook), summary: header.summary ? String(header.summary) : undefined,
    record, stateField: String(header["state-field"] ?? header.stateField ?? "status"), states: list(header.states), roles: list(header.roles),
    label: String(header.label ?? "name"), steps, sections,
  };
  return { spec, issues };
}

// ─── Conditions and templates ────────────────────────────────────────────────

export type Vars = Record<string, any>;
const getPath = (obj: any, path: string) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

/** Fills {{path}} and {{path|fallback}}; a value that is only one template keeps its type. */
export function fill(value: any, vars: Vars): any {
  if (typeof value === "string") {
    const whole = /^\{\{\s*([^{}|]+?)\s*(?:\|([^{}]*(?:\{[^{}]*\}[^{}]*)*))?\}\}$/.exec(value);
    // {{a|b|text}}: the first of a, b … that has a value; the last one is used as text if it names nothing.
    const look = (p: string, fb?: string) => {
      const v = getPath(vars, p.trim());
      if (!(v == null || v === "")) return v;
      if (fb == null) return "";
      const alts = fb.split("|");
      for (let i = 0; i < alts.length; i++) {
        const a = alts[i].trim();
        const named = /^[A-Za-z_][\w.]*$/.test(a) ? getPath(vars, a) : undefined;
        if (!(named == null || named === "")) return named;
        if (i === alts.length - 1) return a;
      }
      return "";
    };
    if (whole) return look(whole[1], whole[2]);
    return value.replace(/\{\{\s*([^{}|]+?)\s*(?:\|([^{}]*(?:\{[^{}]*\}[^{}]*)*))?\}\}/g, (_, p, fb) => { const v = look(p, fb); return typeof v === "object" ? JSON.stringify(v) : String(v); });
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, vars));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, vars)]));
  return value;
}

const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** set: values, filled; an object with one of these keys is worked out:
 *  { date: X, addMonths?: n, addDays?: n } → YYYY-MM-DD   { word: X, index: n } → nth word   { rest: X } → words after the first
 *  { lower: X } / { upper: X }   { first: [a, b, …] } → first non-empty   { number: X } → number   { join: [a, b], with?: " " } */
const HELPERS: string[][] = [["date", "addMonths", "addDays"], ["word", "index"], ["rest"], ["lower"], ["upper"], ["number"], ["first"], ["join", "with"], ["if", "then", "else"]];
/** An object is a helper only if it uses its first key and nothing outside that helper's keys (a field called "date" among others is data). */
const isHelper = (o: Record<string, any>) => { const ks = Object.keys(o); return HELPERS.some((h) => ks.includes(h[0]) && ks.every((k) => h.includes(k))); };
export function compute(spec: any, vars: Vars): any {
  if (Array.isArray(spec)) return spec.map((x) => compute(x, vars));
  if (!spec || typeof spec !== "object") return fill(spec, vars);
  if (!isHelper(spec)) return Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, compute(v, vars)]));
  const f = (x: any) => compute(x, vars);
  if ("date" in spec) {
    const base = String(f(spec.date) ?? "");
    if (!/^\d{4}-\d{2}-\d{2}/.test(base)) return "";
    const d = new Date(`${base.slice(0, 10)}T12:00:00`);
    const m = Number(f(spec.addMonths ?? 0)) || 0;
    if (m) { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + m); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    d.setDate(d.getDate() + (Number(f(spec.addDays ?? 0)) || 0));
    return isoDate(d);
  }
  if ("word" in spec) return String(f(spec.word) ?? "").trim().split(/\s+/)[Number(spec.index) || 0] ?? "";
  if ("rest" in spec) return String(f(spec.rest) ?? "").trim().split(/\s+/).slice(1).join(" ");
  if ("lower" in spec) return String(f(spec.lower) ?? "").toLowerCase();
  if ("upper" in spec) return String(f(spec.upper) ?? "").toUpperCase();
  if ("number" in spec) return Number(f(spec.number)) || 0;
  if ("first" in spec) return (Array.isArray(spec.first) ? spec.first : [spec.first]).map(f).find((x: any) => x != null && x !== "") ?? "";
  if ("if" in spec) {
    let ok = false;
    try { const c = parseCondition(String(spec.if)); if (c.kind === "cmp") ok = compare(resolvePath(c.path, vars), c.op, fill(c.value, vars)); } catch { ok = false; }
    return compute(ok ? spec.then : spec.else ?? "", vars);
  }
  return (Array.isArray(spec.join) ? spec.join : [spec.join]).map(f).filter((x: any) => x != null && x !== "").join(spec.with ?? " ");
}

type Cond =
  | { kind: "cmp"; path: string; op: string; value: any }
  | { kind: "count"; collection: string; filters: { path: string; op: string; value: any }[]; op: string; value: any };
const OPS = ["!=", ">=", "<=", "=", ">", "<", " in ", " contains "];

function parseValue(raw: string): any {
  const s = raw.trim();
  if (/^".*"$|^'.*'$/.test(s)) return s.slice(1, -1);
  if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(",").map((x) => parseValue(x)).filter((x) => x !== "");
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === "true" || s === "false") return s === "true";
  return s;
}
function parseSimple(s: string): { path: string; op: string; value: any } {
  const t = s.trim();
  const ex = /^(\S+)\s+(exists|missing)$/.exec(t);
  if (ex) return { path: ex[1], op: ex[2], value: null };
  for (const op of OPS) {
    const i = t.indexOf(op);
    if (i > 0) return { path: t.slice(0, i).trim(), op: op.trim(), value: parseValue(t.slice(i + op.length)) };
  }
  throw new Error(`can't read "${s}" (expected: field op value)`);
}
/** One condition, as written in when:. Throws on what it can't read. */
export function parseCondition(src: string): Cond {
  const s = String(src).trim();
  const c = /^count\(\s*([A-Za-z_][\w]*)\s*(?:where\s+(.+?))?\)\s*(!=|>=|<=|=|>|<)\s*(.+)$/i.exec(s);
  if (c) {
    const filters = c[2] ? c[2].split(/\s+and\s+/i).map(parseSimple) : [];
    return { kind: "count", collection: c[1], filters, op: c[3], value: parseValue(c[4]) };
  }
  return { kind: "cmp", ...parseSimple(s) };
}
const empty = (v: any) => v == null || v === "" || (Array.isArray(v) && v.length === 0);
export function compare(actual: any, op: string, expected: any): boolean {
  const num = (x: any) => (typeof x === "number" ? x : Number(x));
  switch (op) {
    case "exists": return !empty(actual);
    case "missing": return empty(actual);
    case "=": return String(actual ?? "") === String(expected ?? "");
    case "!=": return String(actual ?? "") !== String(expected ?? "");
    case "in": return (Array.isArray(expected) ? expected : [expected]).map(String).includes(String(actual ?? ""));
    case "contains": return Array.isArray(actual) ? actual.map(String).includes(String(expected)) : String(actual ?? "").includes(String(expected));
    default: {
      const a = num(actual), b = num(expected);
      const bothNum = !Number.isNaN(a) && !Number.isNaN(b) && actual !== "" && actual != null;
      const [x, y] = bothNum ? [a, b] : [String(actual ?? ""), String(expected ?? "")];
      return op === ">" ? x > y : op === ">=" ? x >= y : op === "<" ? x < y : x <= y;
    }
  }
}
/** A condition's left side: {{template}}, a name (record, inputs, user, company, today, or set by an earlier action), else a field of the record. */
function resolvePath(path: string, vars: Vars) {
  if (path.includes("{{")) return fill(path, vars);
  const head = path.split(".")[0];
  return head in vars ? getPath(vars, path) : getPath(vars.record, path);
}

export type CountFn = (collection: string, match: (data: any) => boolean) => Promise<number | null>;
export type CheckResult = { condition: string; ok: boolean | null; detail: string };

/** Checks conditions against a record; count(...) asks the database through countFn. */
export async function checkConditions(conds: string[], vars: Vars, countFn: CountFn): Promise<CheckResult[]> {
  const out: CheckResult[] = [];
  for (const src of conds) {
    try {
      const c = parseCondition(src);
      if (c.kind === "cmp") {
        const actual = resolvePath(c.path, vars);
        const expected = fill(c.value, vars);
        const ok = compare(actual, c.op, expected);
        out.push({ condition: src, ok, detail: ok ? "met" : c.op === "exists" ? `${c.path} is empty` : `${c.path} is ${empty(actual) ? "empty" : JSON.stringify(actual)}` });
      } else {
        const filters = c.filters.map((f) => ({ ...f, value: fill(f.value, vars) }));
        const n = await countFn(c.collection, (data) => filters.every((f) => compare(getPath(data, f.path), f.op, f.value)));
        if (n === null) { out.push({ condition: src, ok: null, detail: `can't check: no access to ${c.collection}` }); continue; }
        const ok = compare(n, c.op, fill(c.value, vars));
        out.push({ condition: src, ok, detail: ok ? `met (${n})` : `${c.collection}: ${n} found` });
      }
    } catch (e: any) {
      out.push({ condition: src, ok: null, detail: e.message });
    }
  }
  return out;
}

// ─── Checking a handbook against its app ─────────────────────────────────────

export type AppFacts = { collections: Set<string>; roles: Set<string>; pages: Set<string>; fields: Map<string, Set<string>> };

/** Problems that would stop the handbook from working, and things worth a look. */
export function validateHandbook(spec: HandbookSpec, app: AppFacts): Issue[] {
  const issues: Issue[] = [];
  const err = (where: string, message: string) => issues.push({ level: "error", where, message });
  const warn = (where: string, message: string) => issues.push({ level: "warning", where, message });
  const knownCollection = (c: string, where: string) => { if (c && !app.collections.has(c)) warn(where, `collection "${c}" has no records or access rules in this app yet`); };
  if (!spec.key) err("handbook", "handbook: needs a key");
  if (!spec.states.length) warn("handbook", "states: is empty, so steps can't move records from state to state");
  knownCollection(spec.record, "handbook");
  for (const r of spec.roles) if (app.roles.size && !app.roles.has(r)) err("handbook", `role "${r}" isn't one of the app's roles (${Array.from(app.roles).join(", ")})`);
  const ids = new Set<string>();
  for (const s of spec.steps) {
    const w = `step ${s.id}`;
    if (!s.id) { err("step", "a step has no id"); continue; }
    if (ids.has(s.id)) err(w, "two steps have this id");
    ids.add(s.id);
    if (!s.text) warn(w, "no explanation for people: write a few sentences and an example under the step's heading");
    for (const r of s.who) if (app.roles.size && !app.roles.has(r)) err(w, `who: role "${r}" isn't one of the app's roles`);
    for (const st of [...s.from, ...(s.to ? [s.to] : [])]) if (spec.states.length && !spec.states.includes(st)) err(w, `state "${st}" isn't in the handbook's states`);
    if (!s.starts && !s.from.length && s.record === spec.record && spec.states.length) warn(w, "from: is empty, so the step applies in every state");
    if (s.page && app.pages.size && !app.pages.has(s.page)) warn(w, `page "${s.page}" isn't a page of this app`);
    knownCollection(s.record, w);
    for (const c of s.when) { try { const p = parseCondition(c); if (p.kind === "count") knownCollection(p.collection, w); } catch (e: any) { err(w, `when: ${e.message}`); } }
    for (const a of s.ask) {
      if (a.optionsFrom) knownCollection(a.optionsFrom.collection, w);
      if (a.type === "choice" && !a.options?.length && !a.optionsFrom) err(w, `ask ${a.field}: a choice needs options or options-from`);
    }
    for (const a of s.do) if ("collection" in a && a.collection) knownCollection(a.collection, w);
    for (const p of s.say) for (const m of Array.from(p.matchAll(/\{(\w+)\}/g))) if (m[1] !== "record" && !s.ask.some((a) => a.field === m[1])) err(w, `say: "{${m[1]}}" isn't one of the step's ask fields ({record} names the record)`);
    if (s.say.length && !s.starts && s.record === spec.record && !s.say.some((p) => /\{record\}/.test(p))) warn(w, "say: a step on an existing record needs {record} in its phrase (the record's name)");
    if (s.starts && s.do.every((a) => !(a.kind === "create" && a.collection === s.record)) && !s.do.some((a) => a.kind === "create")) warn(w, "starts: true but the step creates no record");
    if (!s.do.length && !s.to) warn(w, "the step changes nothing (guidance only): fine if people do it on a page");
  }
  for (const s of spec.steps) for (const n of s.next) if (!ids.has(n)) err(`step ${s.id}`, `next: "${n}" isn't a step`);
  // Every state but the first should be reachable.
  const reached = new Set(spec.steps.map((s) => s.to).filter(Boolean) as string[]);
  for (const st of spec.states.slice(1)) if (!reached.has(st)) warn("handbook", `no step moves a record to "${st}"`);
  if (!spec.steps.some((s) => s.starts) && spec.states.length) warn("handbook", "no step starts the process (starts: true); records are then created on a page");
  return issues;
}

// ─── Search (the guide without AI) ───────────────────────────────────────────

const STOP = new Set("a an and are as at be by can do does for from how i in is it me my of on or the this to what when where which who why will with you your should".split(" "));
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "").replace(/e$/, "").replace(/(.)\1$/, "$1") : w.replace(/s$/, ""));
const terms = (s: string) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);

/** The handbook sections that best answer a question (BM25 over headings and text). */
export function searchHandbooks(books: { key: string; title: string; spec: HandbookSpec }[], question: string, limit = 3) {
  const docs = books.flatMap((b) => b.spec.sections.filter((s) => s.text || s.step).map((s) => ({ book: b, s, head: terms(s.heading), tokens: terms(s.text) })));
  const qt = Array.from(new Set(terms(question)));
  if (!qt.length || !docs.length) return [];
  const avg = docs.reduce((n, d) => n + d.tokens.length, 0) / docs.length;
  const df = new Map(qt.map((t) => [t, docs.filter((d) => d.tokens.includes(t)).length]));
  // (heading words are scored separately below)
  const scored = docs.map((d) => {
    let score = 0;
    for (const t of qt) {
      const f = d.tokens.filter((x) => x === t).length;
      if (!f) continue;
      const idf = Math.log(1 + (docs.length - df.get(t)! + 0.5) / (df.get(t)! + 0.5));
      score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.tokens.length / avg))));
    }
    // A question naming the section's heading ("confirm joining") points at that section.
    const inHead = qt.filter((t) => d.head.includes(t));
    score += inHead.reduce((n, t) => n + 1.5 * Math.log(1 + docs.length / (1 + docs.filter((x) => x.head.includes(t)).length)), 0);
    if (d.head.length && inHead.length === d.head.length) score *= 1.5;
    return { score, handbook: d.book.key, title: d.book.title, heading: d.s.heading, step: d.s.step, text: d.s.text };
  });
  return scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

/** A plain answer from the best sections, for agents in handbook mode. */
export function answerFromHandbooks(books: { key: string; title: string; spec: HandbookSpec }[], question: string): string {
  const hits = searchHandbooks(books, question, 2);
  if (!hits.length) return "The AI assistant isn't available right now, and the handbooks don't cover this question. Please ask HR or your administrator.";
  const parts = hits.map((h) => `**${h.title} → ${h.heading}**\n\n${h.text.slice(0, 1500)}`);
  return `The AI assistant isn't available right now. From the ${hits[0].title} handbook:\n\n${parts.join("\n\n---\n\n")}`;
}

// ─── Codes ───────────────────────────────────────────────────────────────────

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The next code for a pattern such as {ENT}{SEQ3} or HF-{YYYY}-{SEQ4}, after the highest in use. */
export function nextCode(pattern: string, ent: string, existing: string[], opts: { date?: Date; dept?: string; start?: number } = {}): { code: string; seq: number } {
  const date = opts.date ?? new Date();
  const dept = String(opts.dept ?? "").replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase();
  const parts = pattern.split(/(\{SEQ\d?\}|\{ENT\}|\{YYYY\}|\{YY\}|\{MM\}|\{DEPT\})/);
  const yyyy = String(date.getFullYear()), mm = String(date.getMonth() + 1).padStart(2, "0");
  const re = new RegExp("^" + parts.map((p) => (/^\{SEQ/.test(p) ? "(\\d+)" : p === "{ENT}" ? reEsc(ent) : p === "{YYYY}" ? "\\d{4}" : p === "{YY}" || p === "{MM}" ? "\\d{2}" : p === "{DEPT}" ? "[A-Z]*" : reEsc(p))).join("") + "$", "i");
  let max = 0;
  for (const c of existing) { const m = re.exec(String(c ?? "")); if (m) max = Math.max(max, Number(m[1])); }
  const used = new Set(existing.map((c) => String(c).toUpperCase()));
  for (let seq = Math.max(max + 1, Number(opts.start) || 1); ; seq++) {
    const code = pattern.replace(/\{SEQ(\d)?\}/g, (_, n) => String(seq).padStart(Number(n) || 4, "0")).replace(/\{ENT\}/g, ent)
      .replace(/\{YYYY\}/g, yyyy).replace(/\{YY\}/g, yyyy.slice(2)).replace(/\{MM\}/g, mm).replace(/\{DEPT\}/g, dept);
    if (!used.has(code.toUpperCase()) || seq > 1e7) return { code, seq };
  }
}

// ─── Storage ─────────────────────────────────────────────────────────────────

/** What a handbook is checked against: the app's collections, roles and pages. */
export async function appFacts(appId: string, roles: string[], modelCollections: string[]): Promise<AppFacts> {
  const cols = await q(`SELECT DISTINCT collection FROM app_records WHERE app_id = $1`, [appId]);
  const [app] = await q(`SELECT page_ids FROM custom_apps WHERE id = $1`, [appId]);
  const pages = app?.page_ids?.length ? await q(`SELECT slug FROM custom_pages WHERE id = ANY($1)`, [app.page_ids]) : [];
  const pageKeys = new Set<string>();
  for (const p of pages) { pageKeys.add(p.slug); const m = /^[^-]+-[^-]+-(.+)-[a-z0-9]{4}$/.exec(p.slug); if (m) pageKeys.add(m[1]); }
  return { collections: new Set([...cols.map((c: any) => c.collection), ...modelCollections.filter((c) => c !== "*")]), roles: new Set(roles), pages: pageKeys, fields: new Map() };
}

export type HandbookRow = {
  id: string; app_id: string; company_id: string; key: string; version: number; status: "draft" | "approved" | "archived";
  title: string; markdown: string; spec: HandbookSpec; issues: Issue[]; created_by: string | null; created_at: string;
  approved_by: string | null; approved_at: string | null;
};

// ─── Sub-companies ───────────────────────────────────────────────────────────
// A company's handbooks also apply to its sub-companies (Zyphos companies whose parent it is), and a
// sub-company may have its own copy of a handbook, or handbooks of its own, that win there. Which
// copy applies: the most specific of sub-company → company (→ its parent) → the app's own ('').

export { companyUnits, findUnit, parentCompanyOf, type Unit } from "./company-tree";

/** Scopes from the most specific: the sub-company, the company, its parent company, the app (''). */
export async function scopeChain(companyId: string | null, unit?: string | null): Promise<string[]> {
  const out: string[] = [];
  if (unit) out.push(unit);
  if (companyId) {
    out.push(companyId);
    // A sub-company that uses the app itself still follows its parent company's copies.
    const parent = await parentCompanyOf(companyId);
    if (parent) out.push(parent);
  }
  out.push("");
  return Array.from(new Set(out));
}

/** Every handbook row of these scopes (for the admin screens), most specific scope first. */
export async function listHandbooks(appId: string, scopes: string[]): Promise<HandbookRow[]> {
  return q(`SELECT * FROM handbooks WHERE app_id = $1 AND company_id = ANY($2) ORDER BY key, array_position($2::varchar[], company_id), version DESC`, [appId, scopes]);
}

/** What the app follows: per key, the most specific scope's approved handbook. Drafts too in the preview. */
export async function activeHandbooks(appId: string, companyId: string | null, env: "draft" | "live", unit?: string | null): Promise<HandbookRow[]> {
  const scopes = await scopeChain(companyId, unit);
  const rows: HandbookRow[] = await q(
    `SELECT * FROM handbooks WHERE app_id = $1 AND company_id = ANY($2) AND status ${env === "draft" ? "IN ('approved', 'draft')" : "= 'approved'"}
      ORDER BY key, array_position($2::varchar[], company_id), (status = 'approved') ${env === "draft" ? "ASC" : "DESC"}, version DESC`,
    [appId, scopes],
  );
  const seen = new Set<string>();
  // Handbooks saved before steps had say: get an empty list.
  for (const r of rows) for (const st of r.spec?.steps ?? []) st.say ??= [];
  return rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
}

export async function saveDraft(appId: string, companyId: string, markdown: string, userId: string, facts: AppFacts): Promise<HandbookRow> {
  if (String(markdown ?? "").length > 400_000) throw new Error("The handbook is too long (400 KB at most)");
  const { spec, issues } = parseHandbook(markdown);
  if (!spec) throw new Error(issues.map((i) => i.message).join("; "));
  const all = [...issues, ...validateHandbook(spec, facts)];
  const [{ v }] = await q(`SELECT COALESCE(MAX(version), 0) + 1 AS v FROM handbooks WHERE app_id = $1 AND company_id = $2 AND key = $3`, [appId, companyId, spec.key]);
  // One draft per handbook: a new save replaces the unapproved draft.
  await q(`DELETE FROM handbooks WHERE app_id = $1 AND company_id = $2 AND key = $3 AND status = 'draft'`, [appId, companyId, spec.key]);
  const [row] = await q(
    `INSERT INTO handbooks (app_id, company_id, key, version, status, title, markdown, spec, issues, created_by)
     VALUES ($1, $2, $3, $4, 'draft', $5, $6, $7, $8, $9) RETURNING *`,
    [appId, companyId, spec.key, v, spec.title, markdown, JSON.stringify(spec), JSON.stringify(all), userId],
  );
  return row;
}

export async function approveHandbook(id: string, appId: string, companyId: string, userId: string, facts: AppFacts): Promise<HandbookRow> {
  const [h]: HandbookRow[] = await q(`SELECT * FROM handbooks WHERE id = $1 AND app_id = $2 AND company_id = $3`, [id, appId, companyId]);
  if (!h) throw new Error("Handbook not found");
  if (h.status !== "draft") throw new Error("Only a draft can be approved");
  const { spec, issues } = parseHandbook(h.markdown);
  const all = spec ? [...issues, ...validateHandbook(spec, facts)] : issues;
  const errors = all.filter((i) => i.level === "error");
  if (!spec || errors.length) throw new Error(`Fix these first: ${errors.map((e) => `${e.where}: ${e.message}`).join("; ")}`);
  await q(`UPDATE handbooks SET status = 'archived' WHERE app_id = $1 AND company_id = $2 AND key = $3 AND status = 'approved'`, [appId, companyId, h.key]);
  const [row] = await q(`UPDATE handbooks SET status = 'approved', spec = $2, issues = $3, approved_by = $4, approved_at = NOW() WHERE id = $1 RETURNING *`,
    [id, JSON.stringify(spec), JSON.stringify(all), userId]);
  return row;
}

export async function archiveHandbook(id: string, appId: string, companyId: string) {
  const r = await q(`UPDATE handbooks SET status = 'archived' WHERE id = $1 AND app_id = $2 AND company_id = $3 RETURNING id`, [id, appId, companyId]);
  if (!r.length) throw new Error("Handbook not found");
}

export type Mode = "off" | "on" | "auto";
/** Handbook mode: the most specific scope that set one (sub-company, company, parent), else "auto". */
export async function getMode(appId: string, companyId: string | null, unit?: string | null): Promise<Mode> {
  const scopes = (await scopeChain(companyId, unit)).filter(Boolean);
  if (!scopes.length) return "auto";
  const [r] = await q(`SELECT mode FROM handbook_settings WHERE app_id = $1 AND company_id = ANY($2) ORDER BY array_position($2::varchar[], company_id) LIMIT 1`, [appId, scopes]);
  return (r?.mode as Mode) ?? "auto";
}
/** The mode set exactly for this scope (admin screens), or null when it follows the next one up. */
export async function ownMode(appId: string, scope: string): Promise<Mode | null> {
  const [r] = await q(`SELECT mode FROM handbook_settings WHERE app_id = $1 AND company_id = $2`, [appId, scope]);
  return (r?.mode as Mode) ?? null;
}
export async function clearMode(appId: string, scope: string) {
  await q(`DELETE FROM handbook_settings WHERE app_id = $1 AND company_id = $2`, [appId, scope]);
}
export async function setMode(appId: string, companyId: string, mode: Mode, userId: string) {
  if (!["off", "on", "auto"].includes(mode)) throw new Error("mode must be off, on or auto");
  await q(`INSERT INTO handbook_settings (app_id, company_id, mode, updated_by) VALUES ($1, $2, $3, $4)
           ON CONFLICT (app_id, company_id) DO UPDATE SET mode = EXCLUDED.mode, updated_by = EXCLUDED.updated_by, updated_at = NOW()`, [appId, companyId, mode, userId]);
}

export async function logRun(r: { appId: string; companyId: string | null; env: string; handbook: HandbookRow; step: string; collection: string | null; recordId: string | null; userId: string; inputs: any; result: any; ok: boolean }) {
  await q(`INSERT INTO handbook_runs (app_id, company_id, env, handbook_id, handbook_version, step, collection, record_id, user_id, inputs, result, ok)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [r.appId, r.companyId, r.env, r.handbook.id, r.handbook.version, r.step, r.collection, r.recordId, r.userId, JSON.stringify(r.inputs ?? {}), JSON.stringify(r.result ?? {}), r.ok]);
}
export async function recordRuns(appId: string, companyId: string | null, env: string, recordId: string) {
  return q(`SELECT step, ok, user_id AS "userId", created_at AS "at", result FROM handbook_runs WHERE app_id = $1 AND company_id IS NOT DISTINCT FROM $2 AND env = $3 AND record_id = $4 ORDER BY created_at DESC LIMIT 50`,
    [appId, companyId, env, recordId]);
}

// ─── Is AI working? (handbook mode "auto") ───────────────────────────────────

let lastAiFailure = 0, lastAiSuccess = 0, lastAiError = "";
export function markAiFailure(err: unknown) { lastAiFailure = Date.now(); lastAiError = String((err as any)?.message ?? err).slice(0, 200); }
export function markAiSuccess() { lastAiSuccess = Date.now(); }
/** AI counts as down after a failure with no success since, for 15 minutes. */
export function aiDown(): { down: boolean; since?: string; error?: string } {
  const down = lastAiFailure > lastAiSuccess && Date.now() - lastAiFailure < 15 * 60_000;
  return down ? { down, since: new Date(lastAiFailure).toISOString(), error: lastAiError } : { down: false };
}
/** In "auto", calls go to the handbooks for a minute after a failure, then try AI again: a
 *  success ends the outage, another failure starts the next minute. Without the retry, one
 *  error (or credit topped up later) would keep every agent on handbooks for 15 minutes. */
const AI_RETRY_MS = 60_000;
export const handbookActive = (mode: Mode) =>
  mode === "on" || (mode === "auto" && aiDown().down && Date.now() - lastAiFailure < AI_RETRY_MS);

// ─── Said phrases (the Command Centre without AI) ────────────────────────────

/** Matches a phrase such as "add {code} of {amount} for {employee} [for {month}]" against what was typed.
 *  Words match case-insensitively; {x} takes one or more words; [ … ] is optional. The values, or null. */
export function matchSay(pattern: string, text: string): Record<string, string> | null {
  const names: string[] = [];
  const toRe = (p: string): string => {
    let out = "";
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === "[") {
        let depth = 1, j = i + 1;
        while (j < p.length && depth) { if (p[j] === "[") depth++; else if (p[j] === "]") depth--; j++; }
        // The space before an optional part belongs to it: "for {employee} [for {month}]".
        const lead = /\\s\+$/.test(out) ? (out = out.slice(0, -3), "\\s+") : "";
        out += `(?:${lead}${toRe(p.slice(i + 1, j - 1).trim())})?`;
        i = j - 1;
      } else if (ch === "{") {
        const j = p.indexOf("}", i);
        names.push(p.slice(i + 1, j));
        out += "(.+?)";
        i = j;
      } else if (/\s/.test(ch)) {
        out += "\\s+";
        while (i + 1 < p.length && /\s/.test(p[i + 1])) i++;
      } else out += ch.replace(/[.*+?^${}()|\\]/g, "\\$&");
    }
    return out;
  };
  const re = new RegExp(`^\\s*(?:please\\s+)?${toRe(pattern.trim())}\\s*[.!]?\\s*$`, "i");
  const m = re.exec(String(text ?? "").replace(/\s+/g, " "));
  if (!m) return null;
  const out: Record<string, string> = {};
  names.forEach((n, i) => { if (m[i + 1] != null && m[i + 1].trim()) out[n] = m[i + 1].trim(); });
  return out;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** "December", "dec 2026", "2026-12", "12/2026", "this month", "last month" → YYYY-MM (or "" when it isn't a month). */
export function readMonth(text: string, now = new Date()): string {
  const t = String(text ?? "").trim().toLowerCase();
  const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
  let m = /^(\d{4})-(\d{1,2})$/.exec(t);
  if (m) return ym(Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})[/-](\d{4})$/.exec(t);
  if (m) return ym(Number(m[2]), Number(m[1]));
  if (/^this month$|^current month$/.test(t)) return ym(now.getFullYear(), now.getMonth() + 1);
  if (/^(last|previous) month$/.test(t)) { const d = new Date(now.getFullYear(), now.getMonth() - 1, 1); return ym(d.getFullYear(), d.getMonth() + 1); }
  if (/^next month$/.test(t)) { const d = new Date(now.getFullYear(), now.getMonth() + 1, 1); return ym(d.getFullYear(), d.getMonth() + 1); }
  m = /^([a-z]{3,9})\.?,?\s*(\d{4})?$/.exec(t);
  if (m) {
    const i = MONTHS.findIndex((x) => x.startsWith(m![1]) && m![1].length >= 3);
    if (i >= 0) return ym(m[2] ? Number(m[2]) : now.getFullYear(), i + 1);
  }
  return "";
}
