// Which AI model each Zyphos feature uses, chosen by super-admins.
//
// Features ask for a tier, not a model: AI_STANDARD ("platform:standard", the
// everyday model, formerly gpt-4o-mini) or AI_ADVANCED ("platform:advanced", the
// heavier model, formerly gpt-4o). Agents may hold a tier too, or a fixed model.
// The platform setting is the row with company_id ''; a company row overrides it
// for that (parent) company, e.g. for a premium tier.
//
// Every OpenAI-style call goes through createAiClient(), whose
// chat.completions.create():
//   - turns a tier into a model, for the company of the current request,
//   - adapts parameters to the model (GPT-5 and later reject max_tokens and any
//     temperature but 1),
//   - sends claude-* models to Anthropic and answers in the OpenAI shape
//     (streaming too), so any feature or agent can run on Claude.
import OpenAI from "openai";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Express, Request, Response, NextFunction } from "express";
import { pool } from "./db";
import { cacheGet, cacheSet, cacheFlushPrefix } from "./cache";
import { createAnthropicClient, resolveClaudeModel, firstTextBlock } from "./anthropic-client";

export type Tier = "standard" | "advanced";
export const AI_STANDARD = "platform:standard";
export const AI_ADVANCED = "platform:advanced";
const TIERS: Tier[] = ["standard", "advanced"];

// Used until a super-admin saves a choice (or for a tier left empty).
export const TIER_DEFAULTS: Record<Tier, string> = {
  standard: process.env.AI_STANDARD_MODEL || "gpt-4o-mini",
  advanced: process.env.AI_ADVANCED_MODEL || "gpt-4o",
};

// USD per million tokens (input / output), from the providers' price pages.
// Only shown as a guide in the settings page; models not listed show no price.
const PRICES: Record<string, [number, number]> = {
  "gpt-4o-mini": [0.15, 0.6],
  "gpt-4o": [2.5, 10],
  "gpt-6-luna": [0.1, 0.5],
  "gpt-6.1-terra": [1, 5],
  "gpt-6.2-sol": [2, 10],
  "gpt-6.3-astra": [8, 40],
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5": [2, 10],
};

// ── Settings ──────────────────────────────────────────────────────────────────

type TierModels = Record<Tier, string>;
type Row = { company_id: string; standard_model: string | null; advanced_model: string | null; updated_at: string | null };

export async function runAiModelsMigration() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_model_settings (
      company_id TEXT PRIMARY KEY,
      standard_model TEXT,
      advanced_model TEXT,
      updated_by TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await pool.query(`ALTER TABLE ai_agents ALTER COLUMN model SET DEFAULT '${AI_STANDARD}'`);
}

async function rows(companyId: string | null): Promise<Row[]> {
  const r = await pool.query(
    `SELECT company_id, standard_model, advanced_model, updated_at FROM ai_model_settings WHERE company_id = ANY($1::text[])`,
    [companyId ? ["", companyId] : [""]],
  );
  return r.rows;
}

/** The models a company's features use: its own choice, else the platform's, else the defaults. */
export async function tierModels(companyId: string | null): Promise<TierModels> {
  const key = `aimodel:${companyId ?? ""}`;
  const hit = await cacheGet<TierModels>(key);
  if (hit) return hit;
  const rs = await rows(companyId);
  const platform = rs.find((r) => r.company_id === "");
  const own = companyId ? rs.find((r) => r.company_id === companyId) : undefined;
  const out: TierModels = {
    standard: own?.standard_model || platform?.standard_model || TIER_DEFAULTS.standard,
    advanced: own?.advanced_model || platform?.advanced_model || TIER_DEFAULTS.advanced,
  };
  await cacheSet(key, out, 60_000);
  return out;
}

function tierOf(model: string): Tier | null {
  if (model === AI_STANDARD) return "standard";
  if (model === AI_ADVANCED) return "advanced";
  return null;
}

/** A tier becomes the model chosen for the company; any other model is kept. */
export async function resolveModel(model: string | null | undefined, companyId?: string | null): Promise<string> {
  const m = model || AI_STANDARD;
  const tier = tierOf(m);
  if (!tier) return m;
  return (await tierModels(companyId === undefined ? await currentCompanyId() : companyId))[tier];
}

// ── The company of the current request ────────────────────────────────────────
// Set per API request with a lazy lookup, so only requests that call AI pay for it.
// Work started from a request (orchestrations, agent runs) keeps its context.

const requestCompany = new AsyncLocalStorage<{ get: () => Promise<string | null> }>();

export function aiCompanyContext(lookup: (req: Request) => Promise<string | null>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    let p: Promise<string | null> | null = null;
    requestCompany.run({ get: () => (p ??= lookup(req).catch(() => null)) }, next);
  };
}

async function currentCompanyId(): Promise<string | null> {
  const store = requestCompany.getStore();
  return store ? store.get() : null;
}

/** Run work (e.g. a background agent run) as a given company. */
export function withAiCompany<T>(companyId: string | null, fn: () => T): T {
  return requestCompany.run({ get: async () => companyId }, fn);
}

// ── Calling the models ────────────────────────────────────────────────────────

const isClaude = (m: string) => m.startsWith("claude-");
// GPT-4.x / 3.5 take the classic parameters; newer GPT models are reasoning models.
const isClassicGpt = (m: string) => /^(gpt-4|gpt-3\.5|chatgpt-4o)/.test(m) && !/^gpt-4\.5/.test(m);

/** Fit an OpenAI chat request to what the model accepts. */
export function adaptOpenAIParams(body: any): any {
  const b = { ...body };
  if (isClassicGpt(b.model)) return b;
  const cap = b.max_completion_tokens ?? b.max_tokens;
  delete b.max_tokens;
  // Reasoning tokens count against the cap: leave room so answers aren't cut off.
  if (cap != null) b.max_completion_tokens = Number(cap) + 2048;
  if (b.temperature != null && b.temperature !== 1) delete b.temperature;
  delete b.top_p;
  delete b.frequency_penalty;
  delete b.presence_penalty;
  delete b.logprobs;
  delete b.top_logprobs;
  if (b.reasoning_effort == null) b.reasoning_effort = "low";
  return b;
}

function anthropicContent(content: any): any {
  if (typeof content === "string" || content == null) return content ?? "";
  return (content as any[]).map((part) => {
    if (part.type === "text") return { type: "text", text: part.text };
    if (part.type === "image_url") {
      const url: string = part.image_url?.url ?? "";
      const m = url.match(/^data:([^;]+);base64,(.*)$/);
      return m
        ? { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } }
        : { type: "image", source: { type: "url", url } };
    }
    return { type: "text", text: JSON.stringify(part) };
  });
}

function anthropicRequest(body: any) {
  const system: string[] = [];
  const messages: any[] = [];
  for (const msg of body.messages ?? []) {
    if (msg.role === "system" || msg.role === "developer") {
      system.push(typeof msg.content === "string" ? msg.content : (msg.content ?? []).map((p: any) => p.text ?? "").join("\n"));
      continue;
    }
    const role = msg.role === "assistant" ? "assistant" : "user";
    const last = messages[messages.length - 1];
    const content = anthropicContent(msg.content);
    // Claude needs alternating turns: join consecutive messages of one role.
    if (last && last.role === role) {
      const toBlocks = (c: any) => (typeof c === "string" ? [{ type: "text", text: c }] : c);
      last.content = [...toBlocks(last.content), ...toBlocks(content)];
    } else messages.push({ role, content });
  }
  if (body.response_format?.type === "json_object" || body.response_format?.type === "json_schema") {
    system.push("Reply with one valid JSON object only: no prose and no code fences.");
  }
  const model = resolveClaudeModel(body.model);
  const modern = /^claude-(opus|sonnet|haiku|fable)-5/.test(model) || /^claude-opus-4-[678]/.test(model);
  const cap = Number(body.max_completion_tokens ?? body.max_tokens ?? 4096);
  return {
    model,
    max_tokens: cap + (modern ? 4096 : 0), // room for thinking, which shares the cap
    ...(system.length ? { system: system.join("\n\n") } : {}),
    messages: messages.length ? messages : [{ role: "user", content: "" }],
    ...(modern ? { thinking: { type: "adaptive" }, output_config: { effort: "low" } } : {}),
  };
}

const stripFences = (s: string) => s.replace(/^\s*```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");

async function claudeCompletion(body: any, timeoutMs?: number): Promise<any> {
  const client = createAnthropicClient(timeoutMs ?? 120_000);
  const req: any = anthropicRequest(body);
  const json = !!body.response_format;
  if (body.stream) {
    const stream = client.messages.stream(req);
    const id = `claude-${Date.now()}`;
    return (async function* () {
      for await (const ev of stream as any) {
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
          yield { id, object: "chat.completion.chunk", model: req.model, choices: [{ index: 0, delta: { content: ev.delta.text }, finish_reason: null }] };
        }
      }
      yield { id, object: "chat.completion.chunk", model: req.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
    })();
  }
  const msg = await client.messages.create(req);
  const text = firstTextBlock(msg as any);
  const inTok = msg.usage?.input_tokens ?? 0;
  const outTok = msg.usage?.output_tokens ?? 0;
  return {
    id: msg.id,
    object: "chat.completion",
    model: msg.model,
    choices: [{
      index: 0,
      message: { role: "assistant", content: json ? stripFences(text) : text },
      finish_reason: msg.stop_reason === "max_tokens" ? "length" : "stop",
    }],
    usage: { prompt_tokens: inTok, completion_tokens: outTok, total_tokens: inTok + outTok },
  };
}

/**
 * The OpenAI client for every Zyphos AI feature. Pass AI_STANDARD / AI_ADVANCED
 * (or an agent's model) as `model`; the call goes to the chosen model.
 */
export function createAiClient(timeoutMs?: number): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY || process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  const baseURL = process.env.OPENAI_API_KEY ? undefined : process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
  const client = new OpenAI({ apiKey: apiKey || "missing", ...(baseURL ? { baseURL } : {}), ...(timeoutMs ? { timeout: timeoutMs } : {}) });
  const completions: any = client.chat.completions;
  const original = completions.create.bind(completions);
  completions.create = (body: any, options?: any) => {
    // The SDK returns an APIPromise; returning a plain promise keeps `await` and
    // `for await` working, which is all Zyphos uses.
    return (async () => {
      const model = await resolveModel(body.model);
      if (isClaude(model)) return claudeCompletion({ ...body, model }, timeoutMs);
      if (!apiKey) throw new Error("OpenAI API key not configured");
      return original(adaptOpenAIParams({ ...body, model }), options);
    })();
  };
  return client;
}

// ── Models the accounts offer ────────────────────────────────────────────────

export type ModelChoice = { id: string; provider: "openai" | "anthropic"; label: string; price?: [number, number] };
let available: { at: number; models: ModelChoice[]; errors: string[] } | null = null;

const SKIP_OPENAI = /(audio|realtime|transcribe|tts|image|search|live|-pro|codex|embedding|instruct|\d{4}-\d{2}-\d{2}$|-\d{4}$)/;

export async function availableModels(force = false): Promise<{ models: ModelChoice[]; errors: string[] }> {
  if (!force && available && Date.now() - available.at < 3_600_000) return available;
  const models: ModelChoice[] = [];
  const errors: string[] = [];
  try {
    if (!process.env.OPENAI_API_KEY && !process.env.AI_INTEGRATIONS_OPENAI_API_KEY) throw new Error("no API key");
    const oa = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY || process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
      ...(process.env.OPENAI_API_KEY ? {} : { baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL }),
      timeout: 20_000,
    });
    for await (const m of oa.models.list()) {
      if (m.id.startsWith("gpt-") && !SKIP_OPENAI.test(m.id)) models.push({ id: m.id, provider: "openai", label: m.id, price: PRICES[m.id] });
    }
  } catch (e: any) {
    errors.push(`OpenAI: ${e?.message ?? e}`);
  }
  try {
    const an = createAnthropicClient(20_000);
    for await (const m of an.models.list({ limit: 100 })) {
      models.push({ id: m.id, provider: "anthropic", label: m.display_name || m.id, price: PRICES[m.id] });
    }
  } catch (e: any) {
    errors.push(`Anthropic: ${e?.message ?? e}`);
  }
  const rank = (id: string) => {
    const v = id.match(/(\d+(?:[.-]\d+)?)/)?.[1]?.replace("-", ".");
    return v ? -parseFloat(v) : 0;
  };
  models.sort((a, b) => a.provider.localeCompare(b.provider) || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  // Keep the last good list when a provider is briefly unreachable.
  if (models.length || !available) available = { at: Date.now(), models, errors };
  return available ?? { models, errors };
}

/** A short real call, so a model that the account can't use is never saved. */
async function tryModel(model: string): Promise<string | null> {
  try {
    const client = createAiClient(30_000);
    const r: any = await client.chat.completions.create({ model, messages: [{ role: "user", content: "Reply with the word ok." }], max_tokens: 20 });
    return r?.choices?.[0]?.message ? null : "no reply";
  } catch (e: any) {
    return e?.message ?? String(e);
  }
}

// ── Routes (super-admin only) ─────────────────────────────────────────────────

type Deps = { isSuperAdmin: (req: Request) => Promise<boolean> };

export function registerAiModelRoutes(app: Express, deps: Deps) {
  const guard = async (req: Request, res: Response, next: NextFunction) => {
    if (!req.session?.userId) return res.status(401).json({ message: "Authentication required" });
    if (!(await deps.isSuperAdmin(req))) return res.status(403).json({ message: "Only super-admins manage AI models" });
    next();
  };

  app.get("/api/ai-models/settings", guard, async (_req, res) => {
    try {
      const all = (await pool.query(
        `SELECT s.company_id, s.standard_model, s.advanced_model, s.updated_at, c.org_name AS company_name
           FROM ai_model_settings s LEFT JOIN companies c ON c.id::text = s.company_id
          ORDER BY s.company_id = '' DESC, c.org_name`,
      )).rows;
      const platform = all.find((r: any) => r.company_id === "");
      const agents = (await pool.query(`SELECT model, COUNT(*)::int AS count FROM ai_agents GROUP BY model ORDER BY count DESC`)).rows;
      const companies = (await pool.query(`SELECT id, org_name AS name FROM companies ORDER BY org_name`)).rows;
      res.json({
        defaults: TIER_DEFAULTS,
        platform: { standard: platform?.standard_model ?? null, advanced: platform?.advanced_model ?? null, updatedAt: platform?.updated_at ?? null },
        effective: await tierModels(null),
        overrides: all.filter((r: any) => r.company_id !== "").map((r: any) => ({
          companyId: r.company_id, companyName: r.company_name ?? r.company_id,
          standard: r.standard_model, advanced: r.advanced_model, updatedAt: r.updated_at,
        })),
        agents,
        companies,
        prices: PRICES,
      });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  app.get("/api/ai-models/available", guard, async (req, res) => {
    try {
      res.json(await availableModels(req.query.refresh === "1"));
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  // Save the platform choice (companyId '' or absent) or a company override.
  // A null/empty tier means "use the platform's" (or, for the platform, the default).
  app.put("/api/ai-models/settings", guard, async (req, res) => {
    try {
      const companyId = String(req.body?.companyId ?? "");
      const chosen: Partial<Record<Tier, string | null>> = {};
      const { models } = await availableModels();
      const known = new Set(models.map((m) => m.id));
      for (const t of TIERS) {
        const v = req.body?.[t];
        if (v == null || v === "") { chosen[t] = null; continue; }
        if (typeof v !== "string") return res.status(400).json({ message: `Invalid ${t} model` });
        if (known.size && !known.has(v)) return res.status(400).json({ message: `${v} is not offered by your OpenAI or Anthropic account` });
        chosen[t] = v;
      }
      if (companyId) {
        const c = await pool.query(`SELECT 1 FROM companies WHERE id::text = $1`, [companyId]);
        if (!c.rowCount) return res.status(404).json({ message: "Company not found" });
      }
      const current = (await rows(companyId || null)).find((r) => r.company_id === companyId);
      for (const t of TIERS) {
        const v = chosen[t];
        const before = t === "standard" ? current?.standard_model : current?.advanced_model;
        if (v && v !== before) {
          const err = await tryModel(v);
          if (err) return res.status(400).json({ message: `${v} did not answer a test call: ${err}` });
        }
      }
      if (companyId && !chosen.standard && !chosen.advanced) {
        await pool.query(`DELETE FROM ai_model_settings WHERE company_id = $1`, [companyId]);
      } else {
        await pool.query(
          `INSERT INTO ai_model_settings (company_id, standard_model, advanced_model, updated_by, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (company_id) DO UPDATE SET standard_model = $2, advanced_model = $3, updated_by = $4, updated_at = NOW()`,
          [companyId, chosen.standard, chosen.advanced, req.session.userId],
        );
      }
      await cacheFlushPrefix("aimodel:");
      res.json({ ok: true, effective: await tierModels(companyId || null) });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  app.delete("/api/ai-models/settings/:companyId", guard, async (req, res) => {
    try {
      await pool.query(`DELETE FROM ai_model_settings WHERE company_id = $1 AND company_id <> ''`, [req.params.companyId]);
      await cacheFlushPrefix("aimodel:");
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  // Make agents that name a model directly follow a platform tier instead.
  app.post("/api/ai-models/agents/follow", guard, async (req, res) => {
    try {
      const from = String(req.body?.from ?? "");
      const tier = req.body?.tier === "advanced" ? AI_ADVANCED : AI_STANDARD;
      if (!from || tierOf(from)) return res.status(400).json({ message: "Pick the model the agents use now" });
      const r = await pool.query(`UPDATE ai_agents SET model = $1, updated_at = NOW() WHERE model = $2`, [tier, from]);
      res.json({ ok: true, updated: r.rowCount });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });
}
