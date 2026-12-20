import type { Express, Request, Response, NextFunction } from "express";
import mssqlLib from "mssql";
import { createServer, type Server } from "http";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { isIdle } from "./db-idle";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import multer from "multer";
import path from "path";
import { sql, eq, inArray, and } from "drizzle-orm";
import { storage } from "./storage";
import { seedDatabase } from "./seed";
import { registerToken, generateToken, isRelayActive, openRelaySocket, getRelayScript, getServerIp } from "./relay";
import { cacheGet, cacheSet, cacheDel } from "./cache";
import { enqueueJob, getJob, hasRunningOrchestration } from "./job-queue";
import { aiApiLimiter, orchestrationLimiter, loginRateLimiter } from "./rate-limit";
import {
  loginSchema, insertEmployeeSchema, insertLeaveRequestSchema,
  insertAttendanceSchema, insertJobPostingSchema,
  insertCompanySchema, insertRoleSchema, insertPlatformUserSchema,
  insertAnnouncementSchema, insertCountryPayrollConfigSchema,
  insertInvoiceTemplateSchema, insertInvoiceSchema, insertPaymentMethodSchema,
  insertPlatformAlertSchema, insertHelpdeskTicketSchema, insertEmailConfigSchema,
  insertCustomPageSchema, insertPageSectionSchema, insertAiAgentModuleSchema, insertAiAgentSchema, insertAiOrchestratorWorkflowSchema, insertAiExecutionLogSchema,
  userRoles, creditNotes, documentTemplates, payItems, payTransactions,
  insertRegistrationRequestSchema, registrationRequests, companies,
  users, resourceAccessMappings, roles,
} from "@shared/schema";
import { pool, db } from "./db";
import { runSelfHealingChecks, executeFix } from "./self-healing";
import {
  runDataLakeEnhancementMigration,
  registerDataLakeEnhancementRoutes,
  createPipelineRun,
  completePipelineRun,
  upsertWatermark,
  recordQuarantineViolation,
  runSilverGoldPipeline,
  generateGoldDefinitions,
  generateSilverRules,
} from "./dataLakeEnhancement";
import OpenAI from "openai";
import { executeOrchestration } from "./orchestration-runner";
import { createAnthropicClient, resolveClaudeModel, firstTextBlock } from "./anthropic-client";
import { appBuilderComplete, isAiQuotaError, AI_QUOTA_MESSAGE } from "./app-builder-ai";
import { registerAppStudioRoutes } from "./app-studio";
import { registerAppAccessRoutes, blockStudioPageEdit, grantsFor, isCompanyAdmin, pagesForAppRoles } from "./app-access";
import { registerAppGuestRoutes } from "./app-guests";
import { UPLOADS_DIR, readUpload, pushUpload } from "./uploads";
import { createMailTransport } from "./mailer";
import { createAiClient, AI_STANDARD, AI_ADVANCED, aiCompanyContext, registerAiModelRoutes } from "./ai-models";
import { pickEmailConfig, transportFor } from "./app-email";
import { maskStoredSecrets, mergeSecrets } from "./secret-box";

const AI_CALL_TIMEOUT_MS = 45_000;

// Every OpenAI-style call: models come from the super-admin's AI model settings
// (AI_STANDARD / AI_ADVANCED), and claude-* models are sent to Anthropic.
function getOpenAIClient() {
  return createAiClient(AI_CALL_TIMEOUT_MS);
}

function getAnthropicClient() {
  return createAnthropicClient(AI_CALL_TIMEOUT_MS);
}

// Longer-timeout client for heavy generation tasks (DDL, large schema gen).
function getAnthropicClientLong() {
  return createAnthropicClient(180_000);
}

declare module "express-session" {
  interface SessionData {
    userId: string;
  }
}

// Allowed image MIME types and extensions for logo uploads
const ALLOWED_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp"]);
const ALLOWED_IMAGE_MIMES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp",
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (_req, file, cb) => {
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      cb(null, uniqueSuffix + path.extname(file.originalname));
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_IMAGE_EXTS.has(ext) && ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only image files (PNG, JPG, GIF, SVG, WebP) are allowed"));
    }
  },
});

// Allowed spreadsheet/CSV MIME types for bulk import uploads
const ALLOWED_IMPORT_EXTS = new Set([".xlsx", ".xls", ".csv"]);
const ALLOWED_IMPORT_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "application/csv",
  "text/plain", // some OS/browsers send CSV as text/plain
]);

// In-memory account lockout tracker (keyed by email)
const loginFailures = new Map<string, { count: number; lockedUntil: number }>();
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60_000;

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}

function normalizePlatformUser(pu: any, permissions?: string[]) {
  const nameParts = (pu.name || "").split(" ");
  const perms = permissions || [];
  return {
    id: pu.id,
    email: pu.emailId,
    firstName: nameParts[0] || "",
    lastName: nameParts.slice(1).join(" ") || "",
    role: "admin",
    avatarUrl: null,
    isActive: pu.status === "active",
    password: pu.password,
    _isPlatformUser: true,
    _isAdmin: perms.some(p => p.startsWith("roles:") || p.startsWith("access-control:")),
    code: pu.code,
    designation: pu.designation,
    companyId: pu.companyId,
    permissions: perms,
  };
}

// Ensures every AI-generated page has all appropriate control elements (buttons, actions, etc.)
function normalizePageContent(raw: any): any {
  if (!raw || !Array.isArray(raw.sections)) return raw;

  raw.sections = raw.sections.map((section: any) => {
    const actions: any[] = Array.isArray(section.actions) ? [...section.actions] : [];
    const hasAction = (re: RegExp) => actions.some(a => re.test((a.id || "") + " " + (a.label || "")));

    // FORM: must have a primary submit action + a secondary reset/cancel
    if (section.type === "form" && Array.isArray(section.fields) && section.fields.length > 0) {
      if (!hasAction(/submit|save|confirm|send|upload|add|create|process/i)) {
        actions.push({ id: "submit-form", label: "Submit", variant: "default" });
      }
      if (!hasAction(/cancel|reset|clear/i)) {
        actions.push({ id: "reset-form", label: "Reset", variant: "outline" });
      }
    }

    // TABLE: must have Add + Export
    if (section.type === "table") {
      if (!hasAction(/add|new|create|insert/i)) {
        const entity = (section.title || "Record").replace(/s$/i, "").trim();
        actions.push({ id: "add-record", label: `Add ${entity}`, variant: "default" });
      }
      if (!hasAction(/export|download|csv/i)) {
        actions.push({ id: "export-csv", label: "Export CSV", variant: "outline" });
      }
    }

    // LIST: must have an Add/New action
    if (section.type === "list") {
      if (!hasAction(/add|new|create/i)) {
        const entity = (section.title || "Record").replace(/s$/i, "").trim();
        actions.push({ id: "add-item", label: `Add ${entity}`, variant: "default" });
      }
    }

    // STATS: ensure a Refresh action so data can be reloaded
    if ((section.type === "stats" || section.type === "cards") && Array.isArray(section.items)) {
      if (!hasAction(/refresh|reload/i)) {
        actions.push({ id: "refresh-stats", label: "Refresh", variant: "ghost" });
      }
    }

    return actions.length !== (Array.isArray(section.actions) ? section.actions.length : 0)
      ? { ...section, actions }
      : section;
  });

  return raw;
}

// Build a dynamic page system prompt that includes the app's agents for eventBindings generation
function buildPageSystemPrompt(appAgents: Array<{id:string,name:string,description:string}>): string {
  const agentList = appAgents.length > 0
    ? `\nAPP AGENTS — use these for eventBindings:\n${JSON.stringify(appAgents, null, 2)}`
    : "";
  const eventBindingsRule = appAgents.length > 0
    ? `eventBindings: Wire EVERY interactive button to the most relevant agent from APP AGENTS above.
  Format: [{ "elementId": "<exact action button id>", "eventType": "click", "targetType": "agent", "targetId": "<agent id>", "targetName": "<agent name>", "description": "<what it does>" }]
  Rules:
  - elementId MUST exactly match the button's "id" in the section's "actions" array (e.g. "submit-form", "download-excel")
  - Match EVERY action button to the agent whose description best fits what that button does
  - Submit/Process/Analyze/Identify/Classify/Extract/Run → bind to the primary processing/analysis agent
  - Download/Export Excel/Export CSV → bind to the output/storage/export agent (e.g. ExcelStorage, ExportAgent)
  - Import/Upload+Process → bind to the ingestion or file-processing agent
  - Only skip bindings for: Reset, Cancel, Clear (form reset actions need NO binding — renderer handles them natively)
  - Multiple agents for same button: create one binding per agent (they run in sequence)
  - EXAMPLE submit: { "elementId": "submit-form", "eventType": "click", "targetType": "agent", "targetId": "abc-123", "targetName": "DataExtractor", "description": "Extract data from URL" }
  - EXAMPLE download: { "elementId": "download-excel", "eventType": "click", "targetType": "agent", "targetId": "def-456", "targetName": "ExcelStorage_Agent", "description": "Format extracted data and trigger Excel download" }`
    : `eventBindings: [] (no agents available for this app)`;

  return `You are an expert UI/UX designer building business application pages. Generate a page definition as a JSON object.

ROOT FIELDS: "name" (string), "slug" (lowercase-hyphens), "description" (string), "pageType": "interface", "menuSection": "Custom Apps", "menuIcon": (lucide icon), "content": { layout, title, subtitle, sections }, "eventBindings": [...]
${agentList}

CONTENT.layout: "dashboard-grid" for dashboards with KPI cards/charts, "single-column" for lists and forms, "two-column" for form-heavy.
CONTENT.sections: array of { id, type, title, spanFull (bool), columns (1-4), items/fields/actions/chartData/chartType }
Section types: "stats" (KPI cards), "chart" (bar/line/pie/bar-horizontal), "list" (record rows with avatar+meta), "table", "form", "actions"

━━━ MANDATORY CONTROL ELEMENTS — include ALL relevant ones automatically ━━━

FORM SECTIONS:
  Valid field types ONLY: "text"|"email"|"number"|"date"|"textarea"|"select"|"checkbox"|"file"
  NEVER use: "button", "drag-drop", "image-preview", "submit" as field types.
  "select" requires: options:[{label,value}]
  "file" for uploads — add accept:"image/*" for images (shows preview automatically)
  ALWAYS include an "actions" array with:
    • A primary submit/save button  { id:"submit-form", label:"Submit", variant:"default" }
    • A secondary reset button      { id:"reset-form",  label:"Reset",  variant:"outline" }
  File-upload forms: also include { id:"clear-file", label:"Clear", variant:"ghost" }
  Search/filter forms: use { id:"search-btn", label:"Search", variant:"default" } + { id:"clear-search", label:"Clear Filters", variant:"outline" }

TABLE SECTIONS:
  ALWAYS include "actions": [
    { id:"add-record", label:"Add [Entity]", variant:"default" },
    { id:"export-csv", label:"Export CSV", variant:"outline" }
  ]
  Optional: { id:"refresh-data", label:"Refresh", variant:"ghost" }
  "fields": [{ id, label, type:"text"|"number"|"date"|"select"|"checkbox", options? }]

LIST SECTIONS:
  ALWAYS include "actions": [{ id:"add-item", label:"Add [Entity]", variant:"default" }]
  Optional: { id:"refresh-list", label:"Refresh", variant:"ghost" }
  "items": [{ id, name, initials, subtitle, meta:[{label,value}] }]

STATS/KPI SECTIONS:
  items: [{ id, title, value, icon, color:"blue"|"purple"|"green"|"amber"|"pink"|"cyan" }]
  Include "actions":[{ id:"refresh-stats", label:"Refresh", variant:"ghost" }]

CHART SECTIONS:
  { chartType:"bar"|"line"|"pie"|"bar-horizontal", chartData:{ labels, datasets:[{label,color,data}] } }

STANDALONE ACTIONS SECTION (top-level primary actions for the page):
  { id:"page-actions", type:"actions", spanFull:true, actions:[...primary page buttons...] }
  Use for: dashboards (Export Report, Date Range), list pages (Import, Export, Bulk Delete), detail pages (Save All, Discard)

━━━ PAGE PATTERNS — use the right pattern for each use-case ━━━

DASHBOARD page ("dashboard-grid" layout):
  1. stats section (spanFull:true, 4 KPI cards with real metric names + placeholder values)
  2. chart section(s) (spanFull:false, relevant chart type)
  3. actions section at top (spanFull:true) with Export/Refresh buttons

FORM page ("single-column" or "two-column" layout):
  1. form section with all relevant fields + submit + reset actions
  2. If results needed: table section below the form for results

LIST/TABLE page ("single-column" layout):
  1. actions section at top (Add, Import, Export)
  2. Optional: form section for filters (Search + Clear Filters actions)
  3. table or list section with appropriate fields

UPLOAD/PROCESSING page ("single-column"):
  1. form section with file field (type:"file", accept as needed) + Submit + Reset actions
  2. stats section below for results/status (optional)

━━━ EVENT BINDINGS ━━━
${eventBindingsRule}

CRITICAL: Generate exactly ONE page definition. Return ONLY valid JSON, no markdown.`;
}

// Post-process generated eventBindings: ensure every primary submit/process action has a binding
function normalizePageEventBindings(
  content: any,
  eventBindings: any[],
  appAgents: Array<{id:string,name:string,description:string}>
): any[] {
  if (appAgents.length === 0) return eventBindings;
  const bindings = [...(Array.isArray(eventBindings) ? eventBindings : [])];
  const boundIds = new Set(bindings.map((b: any) => b.elementId));
  const primaryAgent = appAgents[0]; // fallback: use first agent
  const submitRe = /submit|process|analyze|identify|classify|send|confirm|run|generate|search|download|extract|import|upload/i;
  const skipRe = /reset|cancel|clear|add|refresh|close|back/i;

  const allActions: any[] = [];
  for (const section of (content?.sections || [])) {
    // Scan section.actions (canonical location)
    if (Array.isArray(section.actions)) {
      for (const action of section.actions) {
        allActions.push({ ...action, _sectionType: section.type });
      }
    }
    // Also scan field-type buttons (legacy pages generated before the prompt fix)
    if (Array.isArray(section.fields)) {
      for (const field of section.fields) {
        if (field.type === "button") {
          allActions.push({ id: field.id, label: field.label || "", action: field.action, _sectionType: section.type, _fromField: true });
        }
      }
    }
  }

  for (const action of allActions) {
    const label = (action.label || "") + " " + (action.id || "");
    if (!boundIds.has(action.id) && submitRe.test(label) && !skipRe.test(label)) {
      // Find best matching agent
      const best = appAgents.find(a =>
        label.toLowerCase().split(/\s+/).some((w: string) =>
          a.description?.toLowerCase().includes(w) || a.name?.toLowerCase().includes(w)
        )
      ) || primaryAgent;
      bindings.push({
        elementId: action.id,
        eventType: "click",
        targetType: "agent",
        targetId: best.id,
        targetName: best.name,
        description: `${action.label} via ${best.name}`,
      });
      boundIds.add(action.id);
    }
  }
  return bindings;
}


async function getPlatformUserPermissions(userId: string): Promise<string[]> {
  const cacheKey = `perms:${userId}`;
  const cached = await cacheGet(cacheKey);
  if (Array.isArray(cached)) return cached as string[];

  const userRoleRows = await db.select().from(userRoles).where(eq(userRoles.userId, userId));
  if (userRoleRows.length === 0) {
    await cacheSet(cacheKey, [], 300);
    return [];
  }
  const roleIds = userRoleRows.map(r => r.roleId);
  const allRoles = await storage.getRoles();
  const matchedRoles = allRoles.filter(r => roleIds.includes(r.id) && r.status === "active");
  const perms = new Set<string>();
  for (const role of matchedRoles) {
    if (role.permissions) {
      for (const p of role.permissions) perms.add(p);
    }
  }
  const result = [...perms];
  await cacheSet(cacheKey, result, 300);
  return result;
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  const user = await storage.getUser(req.session.userId);
  if (user && (user.role === "admin" || user.role === "super-admin")) {
    return next();
  }
  const platformUser = await storage.getPlatformUser(req.session.userId);
  if (platformUser && platformUser.status === "active") {
    return next();
  }
  return res.status(403).json({ message: "Forbidden: admin access required" });
}

function requirePermission(module: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
    const user = await storage.getUser(req.session.userId);
    if (user) return next();
    const platformUser = await storage.getPlatformUser(req.session.userId);
    if (!platformUser || platformUser.status !== "active") {
      return res.status(403).json({ message: "Forbidden" });
    }
    const perms = await getPlatformUserPermissions(platformUser.id);
    // If no permissions are configured at all for this user, allow full access (unrestricted).
    // Only enforce module restrictions when roles with explicit permissions are assigned.
    if (perms.length === 0) return next();
    const hasAccess = perms.some(p => p.startsWith(`${module}:`));
    if (!hasAccess) {
      return res.status(403).json({ message: "You do not have permission to access this module" });
    }
    return next();
  };
}

async function getSessionCompanyId(req: Request): Promise<string | null> {
  if (!req.session.userId) return null;
  const user = await storage.getUser(req.session.userId);
  if (user) return null;
  const pu = await storage.getPlatformUser(req.session.userId);
  if (!pu) return null;
  // Sub-company users are scoped to their sub-company, not the parent company
  return pu.subCompanyId || pu.companyId || null;
}

// Data Lakes are configured at the parent-company level, not per sub-company.
// This helper always returns the top-level companyId for lake/repository lookups.
async function getParentCompanyId(req: Request): Promise<string | null> {
  if (!req.session.userId) return null;
  const user = await storage.getUser(req.session.userId);
  if (user) return null;
  const pu = await storage.getPlatformUser(req.session.userId);
  if (!pu) return null;
  return pu.companyId || null;
}

async function deductCredits(companyId: string, amount: number, description: string, referenceId?: string) {
  try {
    await storage.createAccountTransaction({
      companyId,
      type: "debit",
      description,
      amount: amount.toFixed(2),
      currency: "USD",
      referenceId: referenceId || null,
      status: "completed",
    });
  } catch (e) {
    console.error("Failed to deduct credits:", e);
  }
}

async function checkCreditLimit(companyId: string): Promise<{ balance: number; limit: number; isOverLimit: boolean }> {
  const [transactions, company] = await Promise.all([
    storage.getAccountTransactions(companyId),
    storage.getCompany(companyId),
  ]);
  const totalCredited = transactions.filter((t: any) => t.type === "credit").reduce((sum: number, t: any) => sum + parseFloat(t.amount || "0"), 0);
  const totalDebited = transactions.filter((t: any) => t.type === "debit").reduce((sum: number, t: any) => sum + Math.abs(parseFloat(t.amount || "0")), 0);
  const balance = totalCredited - totalDebited;
  const limit = parseFloat(company?.creditLimit || "-100");
  return { balance, limit, isOverLimit: balance < limit };
}

async function ensureSeedCredits(companyId: string) {
  const existing = await storage.getAccountTransactions(companyId);
  if (existing.length === 0) {
    await storage.createAccountTransaction({
      companyId,
      type: "credit",
      description: "Welcome bonus — platform onboarding credits",
      amount: "500.00",
      currency: "USD",
      referenceId: "seed-welcome-bonus",
      status: "completed",
    });
    await storage.createAccountTransaction({
      companyId,
      type: "credit",
      description: "Promotional credit — early adopter reward",
      amount: "250.00",
      currency: "USD",
      referenceId: "seed-promo-credit",
      status: "completed",
    });
  }
}

const DAILY_USAGE_COSTS = {
  platformBaseFee: 1.50,
  perActiveUser: 0.25,
  perEmployee: 0.10,
  perActiveWorkflow: 0.20,
  perAiAgent: 0.15,
  storageBase: 0.50,
};

async function runDailyUsageDeductions() {
  const today = new Date().toISOString().split("T")[0];
  try {
    const companies = await storage.getCompanies();
    for (const company of companies) {
      const transactions = await storage.getAccountTransactions(company.id);
      const alreadyDeducted = transactions.some(
        (t: any) => t.type === "debit" && t.referenceId === `daily-usage-${today}`
      );
      if (alreadyDeducted) continue;

      const platformUsers = (await storage.getPlatformUsers()).filter(
        (pu: any) => pu.companyId === company.id
      );
      const employees = await storage.getEmployees(company.id);
      const workflows = (await storage.getAiWorkflows(company.id)).filter(
        (w: any) => w.isActive
      );
      const agents = (await storage.getAiAgents()).filter(
        (a: any) => a.isActive
      );

      const activeUserCount = platformUsers.length;
      const employeeCount = employees.length;
      const activeWorkflowCount = workflows.length;
      const totalCompanies = companies.length || 1;
      const agentCount = Math.ceil(agents.length / totalCompanies);

      let totalDailyCost = DAILY_USAGE_COSTS.platformBaseFee;
      totalDailyCost += activeUserCount * DAILY_USAGE_COSTS.perActiveUser;
      totalDailyCost += employeeCount * DAILY_USAGE_COSTS.perEmployee;
      totalDailyCost += activeWorkflowCount * DAILY_USAGE_COSTS.perActiveWorkflow;
      totalDailyCost += agentCount * DAILY_USAGE_COSTS.perAiAgent;
      totalDailyCost += DAILY_USAGE_COSTS.storageBase;

      const breakdown = [
        `Platform fee: $${DAILY_USAGE_COSTS.platformBaseFee.toFixed(2)}`,
        `${activeUserCount} user(s): $${(activeUserCount * DAILY_USAGE_COSTS.perActiveUser).toFixed(2)}`,
        `${employeeCount} employee(s): $${(employeeCount * DAILY_USAGE_COSTS.perEmployee).toFixed(2)}`,
        `${activeWorkflowCount} workflow(s): $${(activeWorkflowCount * DAILY_USAGE_COSTS.perActiveWorkflow).toFixed(2)}`,
        `${agentCount} AI agent(s): $${(agentCount * DAILY_USAGE_COSTS.perAiAgent).toFixed(2)}`,
        `Storage: $${DAILY_USAGE_COSTS.storageBase.toFixed(2)}`,
      ].join(", ");

      await storage.createAccountTransaction({
        companyId: company.id,
        type: "debit",
        description: `Daily usage — ${today} (${breakdown})`,
        amount: totalDailyCost.toFixed(2),
        currency: "USD",
        referenceId: `daily-usage-${today}`,
        status: "completed",
      });

      console.log(`[billing] Daily deduction for ${company.orgName}: $${totalDailyCost.toFixed(2)}`);
    }
  } catch (e) {
    console.error("[billing] Daily usage deduction failed:", e);
  }
}

function advanceMonth(date: Date, originalDay: number): Date {
  const next = new Date(date);
  next.setMonth(next.getMonth() + 1);
  const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(originalDay, maxDay));
  return next;
}

/**
 * Parse ?page and ?limit query params.
 * Defaults: page=1, limit=50. Hard cap: limit≤200.
 */
function parsePagination(req: Request, defaultLimit = 50) {
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit as string) || defaultLimit));
  return { page, limit };
}

/**
 * Slice an already-fetched array into a bounded page.
 * Used for small/medium collections where DB-level LIMIT/OFFSET isn't needed.
 */
function paginateArray<T>(arr: T[], page: number, limit: number) {
  const total = arr.length;
  return {
    data: arr.slice((page - 1) * limit, page * limit),
    total,
    page,
    limit,
    pages: Math.ceil(total / limit) || 1,
  };
}

async function generatePeriodicInvoices() {
  try {
    const companies = await storage.getCompanies();
    const allInvoices = await storage.getInvoices();
    const today = new Date();

    for (const company of companies) {
      if (!company.createdAt) continue;

      const registrationDate = new Date(company.createdAt);
      const billingDay = registrationDate.getDate();

      const companyInvoices = allInvoices.filter((inv: any) => inv.companyId === company.id);
      const existingKeys = new Set(
        companyInvoices
          .filter((inv: any) => inv.invoiceNumber?.startsWith("AHR/"))
          .map((inv: any) => inv.invoiceNumber)
      );

      let lastBillingDate = new Date(registrationDate);
      let nextBillingDate = advanceMonth(registrationDate, billingDay);
      let generatedCount = existingKeys.size;

      while (nextBillingDate <= today) {
        const periodStart = new Date(lastBillingDate);
        const periodEnd = new Date(nextBillingDate);
        periodEnd.setDate(periodEnd.getDate() - 1);

        const billingKey = `${nextBillingDate.getFullYear()}-${String(nextBillingDate.getMonth() + 1).padStart(2, "0")}`;
        const fiscalYearStart = nextBillingDate.getMonth() >= 3 ? nextBillingDate.getFullYear() : nextBillingDate.getFullYear() - 1;
        const fiscalYearEnd = fiscalYearStart + 1;

        const hasExisting = Array.from(existingKeys).some(k => k.includes(billingKey));

        if (!hasExisting) {
          const transactions = await storage.getAccountTransactions(company.id);
          const periodDebits = transactions.filter((t: any) => {
            if (t.type !== "debit") return false;
            const txDate = new Date(t.createdAt);
            return txDate >= periodStart && txDate <= periodEnd;
          });

          const totalUsage = periodDebits.reduce(
            (sum: number, t: any) => sum + Math.abs(parseFloat(t.amount || "0")), 0
          );

          if (totalUsage <= 0) {
            lastBillingDate = new Date(nextBillingDate);
            nextBillingDate = advanceMonth(nextBillingDate, billingDay);
            continue;
          }

          const taxRate = 18;
          const taxAmount = totalUsage * (taxRate / 100);
          const totalAmount = totalUsage + taxAmount;

          generatedCount++;
          const invoiceNumber = `AHR/${String(fiscalYearEnd).slice(-2)}/${billingKey}/${String(generatedCount).padStart(4, "0")}`;

          const dailyBreakdown = periodDebits.filter((t: any) => t.referenceId?.startsWith("daily-usage-"));
          const aiCharges = periodDebits.filter((t: any) => !t.referenceId?.startsWith("daily-usage-"));

          const items: any[] = [];

          if (dailyBreakdown.length > 0) {
            const dailyTotal = dailyBreakdown.reduce((s: number, t: any) => s + Math.abs(parseFloat(t.amount || "0")), 0);
            items.push({
              description: `Platform Usage — ${dailyBreakdown.length} day(s) (${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()})`,
              quantity: dailyBreakdown.length,
              rate: (dailyTotal / dailyBreakdown.length).toFixed(2),
              amount: dailyTotal.toFixed(2),
            });
          }

          if (aiCharges.length > 0) {
            const aiTotal = aiCharges.reduce((s: number, t: any) => s + Math.abs(parseFloat(t.amount || "0")), 0);
            items.push({
              description: `AI Services & Workflow Executions (${aiCharges.length} transaction(s))`,
              quantity: aiCharges.length,
              rate: (aiTotal / aiCharges.length).toFixed(2),
              amount: aiTotal.toFixed(2),
            });
          }

          const unappliedCreditNotes = (await storage.getCreditNotes(company.id))
            .filter((cn: any) => cn.status === "issued");
          let creditNoteDiscount = 0;
          const appliedNoteIds: string[] = [];
          for (const cn of unappliedCreditNotes) {
            const cnAmount = parseFloat(cn.amount || "0");
            if (creditNoteDiscount + cnAmount <= totalAmount) {
              creditNoteDiscount += cnAmount;
              appliedNoteIds.push(cn.id);
            } else {
              break;
            }
          }
          const adjustedTotal = totalAmount - creditNoteDiscount;

          if (creditNoteDiscount > 0) {
            items.push({
              description: `Credit Note Adjustment (${appliedNoteIds.length} note(s) applied)`,
              quantity: appliedNoteIds.length,
              rate: (-creditNoteDiscount / appliedNoteIds.length).toFixed(2),
              amount: (-creditNoteDiscount).toFixed(2),
            });
          }

          const inv = await storage.createInvoice({
            invoiceNumber,
            companyId: company.id,
            items,
            subtotal: totalUsage.toFixed(2),
            taxRate: taxRate.toFixed(2),
            taxAmount: taxAmount.toFixed(2),
            discount: creditNoteDiscount.toFixed(2),
            totalAmount: adjustedTotal.toFixed(2),
            currency: company.currency || "USD",
            dueDate: nextBillingDate.toISOString().split("T")[0],
            notes: `Billing period: ${periodStart.toLocaleDateString()} to ${periodEnd.toLocaleDateString()}. Terms: Due on Receipt.${creditNoteDiscount > 0 ? ` Credit note adjustment: -$${creditNoteDiscount.toFixed(2)}.` : ""}`,
            status: "sent",
          });

          for (const noteId of appliedNoteIds) {
            await storage.updateCreditNote(noteId, { status: "applied", appliedToInvoice: inv.id } as any);
            await db.update(creditNotes).set({ appliedAt: new Date() }).where(eq(creditNotes.id, noteId));
          }

          existingKeys.add(invoiceNumber);
          console.log(`[billing] Invoice ${invoiceNumber} generated for ${company.orgName}: $${adjustedTotal.toFixed(2)}${creditNoteDiscount > 0 ? ` (credit note discount: $${creditNoteDiscount.toFixed(2)})` : ""}`);
        }

        lastBillingDate = new Date(nextBillingDate);
        nextBillingDate = advanceMonth(nextBillingDate, billingDay);
      }
    }
  } catch (e) {
    console.error("[billing] Invoice generation failed:", e);
  }
}

function startDailyUsageScheduler() {
  // Daily billing: hourly while Zyphos is in use; while idle only once a new day starts, so the
  // database can pause at night (server/db-idle.ts). Both steps skip work already done today.
  let lastRunDay = "";
  const run = () => {
    const today = new Date().toISOString().slice(0, 10);
    if (isIdle() && lastRunDay === today) return;
    lastRunDay = today;
    runDailyUsageDeductions().then(() => generatePeriodicInvoices()).catch((e) => console.error("[billing] daily run failed:", e?.message));
  };
  run();
  setInterval(run, 60 * 60 * 1000);
}

function generateHashcode(userId: string, payPeriod: string, year: number): string {
  const raw = `${userId}-${payPeriod}-${year}-${Date.now()}-${crypto.randomBytes(16).toString("hex")}`;
  return crypto.createHash("sha256").update(raw).digest("hex").substring(0, 32);
}

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  await runDataLakeEnhancementMigration();
  const PgSession = connectPgSimple(session);

  // Trust the HTTPS reverse proxy (load balancer, nginx, Replit, etc.) so secure cookies work in production.
  // Without this, Express sees the connection as HTTP (not HTTPS) and refuses to
  // send the Set-Cookie header when secure:true, breaking sessions in production.
  app.set("trust proxy", 1);

  const sessionStore = new PgSession({
    pool: pool,
    createTableIfMissing: true,
    // Expired sessions are pruned below every 15 min while Zyphos is in use (not while idle,
    // so the database can pause) — prevents table bloat (req 12)
    pruneSessionInterval: false,
  });
  setInterval(() => {
    if (!isIdle()) sessionStore.pruneSessions((err?: Error) => { if (err) console.error("[session] prune failed:", err.message); });
  }, 15 * 60 * 1000).unref();

  app.use(
    session({
      store: sessionStore,
      secret: process.env.SESSION_SECRET!,
      resave: false,
      saveUninitialized: false,
      // Rolling: reset cookie TTL on every active request (req 12, 13)
      rolling: true,
      cookie: {
        maxAge: 24 * 60 * 60 * 1000,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
      },
    })
  );

  // AI model settings can differ per company: tell AI calls which company asked.
  app.use(aiCompanyContext(getParentCompanyId));

  // Session audit middleware — records session creation so there is a trail (req 12)
  app.use((req: any, _res: Response, next: NextFunction) => {
    if (req.session && req.session.userId && !(req.session as any)._audited) {
      (req.session as any)._audited = true;
      (req.session as any)._createdAt = new Date().toISOString();
    }
    next();
  });

  await seedDatabase();

  // ONE-TIME: restore HfactoR company deleted from production
  try {
    const [existing] = await db.select({ id: companies.id }).from(companies)
      .where(eq(companies.shortCode, "hfactor")).limit(1);
    if (!existing) {
      await db.insert(companies).values({
        id: "ab5be64b-f51d-4b6a-932b-e50aefdbfbd2",
        orgName: "HfactoR",
        orgType: "private",
        address: "",
        country: "",
        state: "",
        city: "",
        postalCode: "",
        emailId: "",
        companyProfile: "SaaS based company",
        gstNumber: "NA",
        companyLogoUrl: "/uploads/1772344380818-217193365.png",
        url: "https://hfactor.app",
        customerType: "trial",
        currency: "INR",
        creditsBased: false,
        pauseBilling: false,
        status: "active",
        shortCode: "hfactor",
        creditLimit: "-100.00",
      });
      console.log("[migration] HfactoR company restored");
    }
  } catch (e) {
    console.error("[migration] HfactoR restore failed:", e);
  }

  // --- Public registration request ---
  app.post("/api/register", async (req, res) => {
    try {
      const body = { ...req.body };
      // Normalise short code
      if (body.shortCode) body.shortCode = body.shortCode.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30);

      const parsed = insertRegistrationRequestSchema.safeParse(body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });

      // Check if the requested short code is already taken by an existing company
      if (parsed.data.shortCode) {
        const existing = await storage.getCompanyByShortCode(parsed.data.shortCode);
        if (existing) {
          // Fire-and-forget: notify super-admins about the duplicate company registration attempt
          (async () => {
            try {
              // Platform notice: the platform's own email account, never a company's.
              const cfg = await pickEmailConfig(null);
              if (!cfg) return;
              const appUrl = `${req.protocol}://${req.get("host")}`;
              const transporter = transportFor(cfg);
              // Find all super-admin users
              const adminUsers = await db.select().from(users).where(eq(users.role, "super-admin"));
              const toEmails = adminUsers.map((u) => u.email).join(", ");
              if (!toEmails) return;
              await transporter.sendMail({
                from: `"${cfg.fromName}" <${cfg.fromEmail}>`,
                to: toEmails,
                subject: `[Zyphos] Duplicate company registration attempt — ${parsed.data.shortCode}`,
                text: `A new registration request was received for company "${parsed.data.company || "Unknown"}" (short code: ${parsed.data.shortCode}) but a company with this short code already exists.\n\nRegistrant: ${parsed.data.name} <${parsed.data.email}>\n\nPlease review the registration at ${appUrl}/super-admin and decide the next course of action.`,
                html: `<!DOCTYPE html><html><body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f4f4f5;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;border:1px solid #e4e4e7;overflow:hidden;">
  <tr><td style="background:#0a1628;padding:28px 32px;text-align:center;"><span style="color:#fff;font-size:18px;font-weight:700;">Zyphos</span></td></tr>
  <tr><td style="padding:32px;">
    <p style="margin:0 0 8px;font-size:20px;font-weight:700;color:#09090b;">Duplicate company registration attempt</p>
    <p style="margin:0 0 20px;font-size:14px;color:#52525b;">A registration request was received for a company whose short code is already in use.</p>
    <div style="background:#fef9c3;border:1px solid #fde047;border-radius:8px;padding:16px 20px;margin-bottom:24px;">
      <p style="margin:0;font-size:14px;color:#713f12;font-weight:500;">⚠ Short code <strong>${parsed.data.shortCode}</strong> is already registered</p>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:14px;color:#52525b;">
      <tr><td style="padding:6px 0;font-weight:600;width:130px;">Registrant</td><td>${parsed.data.name}</td></tr>
      <tr><td style="padding:6px 0;font-weight:600;">Email</td><td>${parsed.data.email}</td></tr>
      <tr><td style="padding:6px 0;font-weight:600;">Company</td><td>${parsed.data.company || "—"}</td></tr>
      <tr><td style="padding:6px 0;font-weight:600;">Short Code</td><td>${parsed.data.shortCode}</td></tr>
    </table>
    <p style="margin:24px 0 0;font-size:14px;color:#52525b;">Please review this request and decide the next course of action.</p>
    <div style="text-align:center;margin-top:24px;">
      <a href="${appUrl}/super-admin" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:8px;">Review Registrations</a>
    </div>
  </td></tr>
  <tr><td style="background:#fafafa;padding:16px 32px;text-align:center;border-top:1px solid #f4f4f5;">
    <p style="margin:0;font-size:11px;color:#a1a1aa;">© ${new Date().getFullYear()} Zyphos. All rights reserved.</p>
  </td></tr>
</table></td></tr></table></body></html>`,
              });
            } catch (_) {}
          })();
          return res.status(409).json({ message: `The company URL "/${parsed.data.shortCode}" is already registered. A notification has been sent to the administrator.` });
        }
      }

      const result = await db.insert(registrationRequests).values(parsed.data).returning();
      res.status(201).json({ message: "Registration request received", id: result[0].id });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to submit registration request" });
    }
  });

  // --- AI: Generate prompt text helper (conversational, multi-turn) ---
  app.post("/api/ai/generate-prompt", requireAdmin, aiApiLimiter, async (req, res) => {
    const { type, instruction, context, history } = req.body as {
      type?: string; instruction?: string; context?: string;
      history?: Array<{ role: string; content: string }>;
    };
    if (!instruction || !instruction.trim()) return res.status(400).json({ message: "Instruction is required" });
    const typeMap: Record<string, string> = {
      "system-prompt": `You are an expert AI system prompt engineer having a conversation to help the user build a great system prompt for an AI agent.

Your job:
- Ask clarifying questions if the request is vague (e.g. what data does it work with? what's the output format? what constraints?)
- Once you have enough information, generate a complete, production-ready system prompt
- If the user asks to refine or change something, update accordingly

When generating a final system prompt, it should define: the agent's persona/role, core responsibilities, tone, input/output contract, constraints, and edge case handling.

Reply in a conversational, helpful tone. When you produce a final system prompt (not just asking a question), output it directly as the main content of your reply — it will be placed into the system prompt field as-is.`,

      "step-prompt": `You are an expert workflow designer having a conversation to help the user write a clear step prompt for an AI orchestration workflow.

Your job:
- Ask clarifying questions if needed (e.g. what data comes in? what should be produced? any filters or rules?)
- Once you have enough information, generate a complete, actionable step prompt
- If the user wants changes, update accordingly

The step prompt should describe: what the agent does in this step, what inputs it works with, what to produce, and how to handle errors or edge cases. Context from previous steps is injected automatically so mention that where relevant.

Reply conversationally. When you produce a final step prompt, output it directly — it will be placed into the step prompt field as-is.`,

      "page-description": `You are an expert UI/UX designer for business applications, having a conversation to help the user describe a page for an AI page builder.

Your job:
- Ask clarifying questions if needed (e.g. who uses this page? what data is shown? any forms or actions?)
- Once you have enough information, generate a detailed page description
- If the user wants changes, update accordingly

The description should cover: page title and purpose, sections (forms, tables, stat cards, charts, action buttons), data displayed, user interactions, and any important behaviors.

Reply conversationally. When you produce a final page description, output it directly — it will be placed into the description field as-is.`,
    };
    const systemContent = typeMap[type || ""] || typeMap["system-prompt"];
    console.log("[generate-prompt] type:", type, "| instruction len:", instruction?.length, "| history items:", Array.isArray(history) ? history.length : 0);
    try {
      const openai = getOpenAIClient();
      const priorMessages: Array<{ role: "user" | "assistant"; content: string }> =
        Array.isArray(history)
          ? history
              .filter(m => m.role === "user" || m.role === "assistant")
              .map(m => ({ role: m.role as "user" | "assistant", content: m.content }))
          : [];
      const userContent = context ? `Context: ${context}\n\n${instruction}` : instruction;
      console.log("[generate-prompt] calling OpenAI with", priorMessages.length, "prior messages");
      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        messages: [
          { role: "system", content: systemContent },
          ...priorMessages,
          { role: "user", content: userContent },
        ],
        max_tokens: 900,
        temperature: 0.5,
      });
      const text = response.choices[0]?.message?.content?.trim() || "";
      console.log("[generate-prompt] success, response len:", text.length);
      return res.json({ text });
    } catch (err: any) {
      console.error("[generate-prompt] ERROR:", err.name, "|", err.message);
      if (err.stack) console.error("[generate-prompt] STACK:", err.stack.split("\n").slice(0, 6).join("\n"));
      return res.status(500).json({ message: err.message || "AI generation failed" });
    }
  });

  // --- Public: AI FAQ assistant ---
  app.post("/api/faq-assistant", async (req, res) => {
    const { question } = req.body as { question?: string };
    if (!question || !question.trim()) {
      return res.status(400).json({ message: "Question is required" });
    }
    if (question.trim().length > 500) {
      return res.status(400).json({ message: "Question too long (max 500 characters)" });
    }
    try {
      const openai = getOpenAIClient();
      const systemPrompt = `You are Zyphos Assistant, an AI-powered FAQ helper for Zyphos — an AI-powered generic Business Apps platform.

ABOUT ZYPHOS:
Zyphos is a comprehensive platform that lets businesses build and deploy AI-powered applications without deep engineering expertise. It consists of four core modules:

1. AI Agents — Deploy intelligent agents that reason, plan, and execute tasks autonomously. Agents can be assigned roles (Data Fetcher, Analyzer, Validator, etc.), given prompts, and connected to any data source.

2. Orchestrator — Design multi-step workflows with conditional logic, parallel execution, nested sub-orchestrations, and error handling. Build complex pipelines that span multiple services and systems.

3. API Integrators — Connect to any REST or GraphQL API with a Postman-like interface. Manage credentials, test requests, and bind APIs to app events.

4. Page Builder — Build dynamic pages and dashboards without writing frontend code. Compose sections, bind data, and publish — all from within the platform.

PLATFORM DETAILS:
- Access: Users request access via the public registration form on the home page. A super administrator reviews and approves registrations. Approved users receive an email with a secure link to set up their password.
- Admin: Super administrators can manage platform users, registrations, companies, roles, billing, email configuration, announcements, helpdesk tickets, AI agents, orchestrator workflows, integrations, custom pages, and more from the admin dashboard.
- Billing: The platform includes credit-based billing, invoicing, payment methods, and account statements.
- Security: GDPR compliant architecture, ISO 27001 aligned, OWASP Top 10 mitigated, encrypted data at rest and in transit, role-based access control.
- Reliability: 99.9% uptime SLA, multi-region redundancy, real-time monitoring.
- Helpdesk: Built-in ticketing system for support requests.
- Notifications: Platform-wide announcement and notification system.
- Email: Configurable SMTP email service for platform communications.

HOW TO GET STARTED:
1. Submit a registration request on the home page.
2. A super admin approves your request (usually within 24 hours).
3. You receive an email with a link to set your password.
4. Log in and start building with AI Agents, Orchestrator, API Integrators, and Page Builder.

YOUR RULES:
- Answer ONLY questions about Zyphos and its features, pricing concepts, access, modules, or usage.
- If a question is clearly unrelated to Zyphos (e.g., general coding questions, personal advice, math, weather, other products), respond with EXACTLY this JSON: {"offTopic": true, "answer": "I can only answer questions about Zyphos and its features. Please ask something related to the platform."}
- For questions about Zyphos, respond with EXACTLY this JSON: {"offTopic": false, "answer": "YOUR ANSWER HERE"}
- Keep answers concise, helpful, and friendly. Maximum 3 paragraphs.
- Never make up pricing numbers — say pricing depends on usage and credits.
- Always respond with valid JSON only. No markdown, no extra text.`;

      const response = await openai.chat.completions.create({
        model: AI_STANDARD,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: question.trim() },
        ],
        max_tokens: 400,
        temperature: 0.4,
      });

      const raw = response.choices[0]?.message?.content?.trim() || "{}";
      let parsed: { offTopic?: boolean; answer?: string };
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = { offTopic: false, answer: raw };
      }

      res.json({
        offTopic: !!parsed.offTopic,
        answer: parsed.answer || "I'm sorry, I couldn't generate a response. Please try again.",
      });
    } catch (err: any) {
      res.status(500).json({ message: "AI service unavailable. Please try again later." });
    }
  });

  // --- Public: validate a setup token ---
  app.get("/api/auth/setup-password", async (req, res) => {
    const { token } = req.query as { token?: string };
    if (!token) return res.status(400).json({ message: "Token required" });
    try {
      const [reg] = await db.select().from(registrationRequests).where(eq(registrationRequests.setupToken, token));
      if (!reg) return res.status(404).json({ message: "Invalid or expired link" });
      if (!reg.setupTokenExpiresAt || reg.setupTokenExpiresAt < new Date()) {
        return res.status(410).json({ message: "This link has expired. Please contact support." });
      }
      res.json({ name: reg.name, email: reg.email });
    } catch {
      res.status(500).json({ message: "Server error" });
    }
  });

  // --- Public: submit new password via setup token ---
  app.post("/api/auth/setup-password", async (req, res) => {
    const { token, password } = req.body as { token?: string; password?: string };
    if (!token || !password) return res.status(400).json({ message: "Token and password are required" });
    if (password.length < 6) return res.status(400).json({ message: "Password must be at least 6 characters" });
    try {
      const [reg] = await db.select().from(registrationRequests).where(eq(registrationRequests.setupToken, token));
      if (!reg) return res.status(404).json({ message: "Invalid or expired link" });
      if (!reg.setupTokenExpiresAt || reg.setupTokenExpiresAt < new Date()) {
        return res.status(410).json({ message: "This link has expired. Please contact support." });
      }
      const hashed = await bcrypt.hash(password, 10);
      let user = await storage.getPlatformUserByEmail(reg.email);
      if (!user) {
        // Account doesn't exist yet — create it now (handles registrations approved before this fix)
        const userCode = `USR-${Date.now().toString(36).toUpperCase()}`;
        user = await storage.createPlatformUser({
          code: userCode,
          name: reg.name,
          designation: reg.designation || "Member",
          emailId: reg.email,
          mobileNumber: reg.mobile || null,
          password: hashed,
          status: "active",
          companyId: null,
        });
      } else {
        await storage.updatePlatformUser(user.id, { password: hashed } as any);
      }
      // Invalidate the token so it can only be used once
      await db.update(registrationRequests)
        .set({ setupToken: null, setupTokenExpiresAt: null })
        .where(eq(registrationRequests.id, reg.id));
      res.json({ message: "Password set successfully. You can now log in." });
    } catch {
      res.status(500).json({ message: "Server error" });
    }
  });

  app.post("/api/auth/login", loginRateLimiter, async (req, res) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid credentials format" });
      }

      const email = parsed.data.email.toLowerCase().trim();

      // Account lockout check
      const now = Date.now();
      const failures = loginFailures.get(email);
      if (failures && failures.count >= LOGIN_MAX_FAILURES && now < failures.lockedUntil) {
        const remaining = Math.ceil((failures.lockedUntil - now) / 60_000);
        return res.status(429).json({
          message: `Account temporarily locked due to too many failed attempts. Try again in ${remaining} minute(s).`,
        });
      }

      const recordFailure = () => {
        const f = loginFailures.get(email) ?? { count: 0, lockedUntil: 0 };
        f.count += 1;
        f.lockedUntil = f.count >= LOGIN_MAX_FAILURES ? now + LOGIN_LOCKOUT_MS : f.lockedUntil;
        loginFailures.set(email, f);
      };

      const clearFailures = () => loginFailures.delete(email);

      const user = await storage.getUserByEmail(email);
      if (user) {
        const valid = await bcrypt.compare(parsed.data.password, user.password);
        if (valid) {
          clearFailures();
          req.session.userId = user.id;
          const { password, ...safeUser } = user;
          return res.json(safeUser);
        }
        // Password didn't match the platform-admin record — fall through to check company users
      }

      const platformUser = await storage.getPlatformUserByEmail(email);
      if (platformUser) {
        const valid = await bcrypt.compare(parsed.data.password, platformUser.password);
        if (!valid) {
          recordFailure();
          return res.status(401).json({ message: "Invalid email or password" });
        }
        if (platformUser.status !== "active") {
          return res.status(403).json({ message: "Account is inactive" });
        }
        if (parsed.data.shortCode) {
          const company = await storage.getCompanyByShortCode(parsed.data.shortCode);
          if (!company || company.id !== platformUser.companyId) {
            recordFailure();
            return res.status(401).json({ message: "Invalid email or password" });
          }
        } else if (platformUser.companyId) {
          return res.status(403).json({ message: "Please log in using your company URL (e.g. /your-company-code)", requiresCompanyUrl: true });
        }
        clearFailures();
        req.session.userId = platformUser.id;
        const perms = await getPlatformUserPermissions(platformUser.id);
        const normalized = normalizePlatformUser(platformUser, perms);
        const { password, ...safeUser } = normalized;
        return res.json(safeUser);
      }

      recordFailure();
      return res.status(401).json({ message: "Invalid email or password" });
    } catch (error) {
      return res.status(500).json({ message: "Login failed" });
    }
  });

  app.get("/api/auth/check-shortcode/:code", async (req, res) => {
    const code = req.params.code?.toLowerCase().trim();
    if (!code || !/^[a-z0-9_-]+$/.test(code)) {
      return res.json({ available: false, message: "Short code can only contain lowercase letters, numbers, hyphens and underscores" });
    }
    const existing = await storage.getCompanyByShortCode(code);
    return res.json({ available: !existing, message: existing ? "This short code is already taken. Please choose another." : "Available" });
  });

  app.post("/api/auth/register", async (req, res) => {
    try {
      const { name, email, password, shortCode, designation, orgName, mobileNumber } = req.body;

      if (!name || typeof name !== "string" || name.trim().length < 2) {
        return res.status(400).json({ message: "Name must be at least 2 characters" });
      }
      if (!email || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({ message: "A valid email address is required" });
      }
      if (!password || typeof password !== "string" || password.length < 6) {
        return res.status(400).json({ message: "Password must be at least 6 characters" });
      }
      if (!orgName || typeof orgName !== "string" || orgName.trim().length < 2) {
        return res.status(400).json({ message: "Organisation name must be at least 2 characters" });
      }
      if (!shortCode || typeof shortCode !== "string" || !/^[a-zA-Z0-9_-]+$/.test(shortCode.trim())) {
        return res.status(400).json({ message: "Short code is required and can only contain letters, numbers, hyphens and underscores" });
      }

      const trimmedName = name.trim();
      const trimmedEmail = email.trim().toLowerCase();
      const trimmedDesignation = (designation && typeof designation === "string") ? designation.trim() : "Member";
      const trimmedOrgName = orgName.trim();
      const trimmedShortCode = shortCode.trim().toLowerCase();

      const existingCompany = await storage.getCompanyByShortCode(trimmedShortCode);
      if (existingCompany) {
        return res.status(409).json({ message: "This short code is already taken. Please choose another." });
      }

      const existingUser = await storage.getPlatformUserByEmail(trimmedEmail);
      if (existingUser) {
        return res.status(409).json({ message: "An account with this email already exists" });
      }

      const newCompany = await storage.createCompany({
        orgName: trimmedOrgName,
        orgType: "Private",
        shortCode: trimmedShortCode,
        address: "To be updated",
        country: "To be updated",
        state: "To be updated",
        city: "To be updated",
        postalCode: "000000",
        emailId: trimmedEmail,
        customerType: "trial",
        status: "active",
      });

      const hashedPassword = await bcrypt.hash(password, 10);
      const userCode = `USR-${Date.now().toString(36).toUpperCase()}`;

      const trimmedMobile = (mobileNumber && typeof mobileNumber === "string") ? mobileNumber.trim() : undefined;

      const newUser = await storage.createPlatformUser({
        code: userCode,
        name: trimmedName,
        designation: trimmedDesignation || "Administrator",
        emailId: trimmedEmail,
        mobileNumber: trimmedMobile || null,
        password: hashedPassword,
        status: "active",
        companyId: newCompany.id,
      });

      const allRoles = await storage.getRoles();
      let adminRole = allRoles.find(r => r.name === "Administrator");
      if (!adminRole) {
        const adminPermissions = [
          "employees:read", "employees:write",
          "recruitment:read", "recruitment:write",
          "leave:read", "leave:write",
          "attendance:read", "attendance:write",
          "payroll:read", "payroll:write",
          "users:read", "users:write",
          "roles:read", "roles:write",
          "announcements:read", "announcements:write",
          "notifications:read", "notifications:write",
          "country-payroll:read", "country-payroll:write",
          "invoicing:read", "invoicing:write",
          "payment-methods:read", "payment-methods:write",
          "account-statement:read", "account-statement:write",
          "helpdesk:read", "helpdesk:write",
          "email-service:read", "email-service:write",
          "ai-agents:read", "ai-agents:write",
          "orchestrator:read", "orchestrator:write",
          "execution-logs:read", "execution-logs:write",
          "pages:read", "pages:write",
          "sections:read", "sections:write",
          "customer-profile:read", "customer-profile:write",
          "sub-companies:read", "sub-companies:write",
        ];
        adminRole = await storage.createRole({
          name: "Administrator",
          description: "Full platform access for organisation administrators",
          permissions: adminPermissions,
          status: "active",
        });
      }
      await storage.assignRole({ userId: newUser.id, roleId: adminRole.id });

      req.session.userId = newUser.id;
      const perms = await getPlatformUserPermissions(newUser.id);
      const normalized = normalizePlatformUser(newUser, perms);
      const { password: _, ...safeUser } = normalized;
      return res.json({ user: safeUser, isNewUser: true, companyName: newCompany.orgName });
    } catch (error: any) {
      console.error("Registration error:", error);
      return res.status(500).json({ message: "Registration failed. Please try again." });
    }
  });

  app.post("/api/auth/onboard-chat", async (req, res) => {
    try {
      if (!req.session.userId) {
        return res.status(401).json({ message: "Authentication required" });
      }
      const { message, companyName, userName } = req.body;
      if (!message || typeof message !== "string") return res.status(400).json({ message: "Message is required" });

      const openai = getOpenAIClient();

      const systemPrompt = `You are the Zyphos Onboarding Co-Pilot — a warm, enthusiastic, and knowledgeable guide for new users.

The user "${userName || "there"}" just registered for "${companyName || "their organisation"}" on the Zyphos platform.

Your role:
1. Welcome them warmly and make them feel excited about the platform
2. Help them understand key features: Employee Management, Payroll, Leave & Attendance, Recruitment, AI-Powered Workflows, Orchestrator Pipelines, Helpdesk, Announcements, and Custom Pages
3. Guide them through initial setup steps — profile completion, exploring modules, setting up their first workflow
4. Answer any questions about platform capabilities
5. Be encouraging, concise, and action-oriented

Keep responses focused, friendly, and under 200 words. Use clear formatting with bullet points when listing features or steps.`;

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      let clientDisconnected = false;
      req.on("close", () => { clientDisconnected = true; });

      const stream = await openai.chat.completions.create({
        model: AI_STANDARD,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message },
        ],
        stream: true,
        max_completion_tokens: 1024,
      });

      for await (const chunk of stream) {
        if (clientDisconnected) break;
        const content = chunk.choices[0]?.delta?.content || "";
        if (content) {
          res.write(`data: ${JSON.stringify({ content })}\n\n`);
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (error: any) {
      console.error("Onboarding chat error:", error);
      if (!res.headersSent) {
        return res.status(500).json({ message: "AI onboarding temporarily unavailable" });
      }
      res.write(`data: ${JSON.stringify({ error: "Stream interrupted" })}\n\n`);
      res.end();
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => {
      res.json({ message: "Logged out" });
    });
  });

  // Self-service password change — works for every authenticated user type
  app.post("/api/auth/change-password", async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ message: "Not authenticated" });
    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current password and new password are required" });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters" });
    }
    try {
      // Check regular users (super admin + company users)
      const user = await storage.getUser(req.session.userId);
      if (user) {
        const valid = await bcrypt.compare(currentPassword, user.password);
        if (!valid) return res.status(400).json({ message: "Current password is incorrect" });
        const hashed = await bcrypt.hash(newPassword, 10);
        await db.update(users).set({ password: hashed }).where(eq(users.id, user.id));
        return res.json({ message: "Password changed successfully" });
      }
      // Check platform users (administrators)
      const platformUser = await storage.getPlatformUser(req.session.userId);
      if (platformUser) {
        const valid = await bcrypt.compare(currentPassword, platformUser.password);
        if (!valid) return res.status(400).json({ message: "Current password is incorrect" });
        const hashed = await bcrypt.hash(newPassword, 10);
        await storage.updatePlatformUser(platformUser.id, { password: hashed } as any);
        return res.json({ message: "Password changed successfully" });
      }
      return res.status(404).json({ message: "User account not found" });
    } catch {
      return res.status(500).json({ message: "Failed to change password" });
    }
  });

  app.get("/api/auth/me", async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ message: "Not authenticated" });
    }
    const user = await storage.getUser(req.session.userId);
    if (user) {
      const { password, ...safeUser } = user;
      return res.json(safeUser);
    }
    const platformUser = await storage.getPlatformUser(req.session.userId);
    if (platformUser) {
      const perms = await getPlatformUserPermissions(platformUser.id);
      const normalized = normalizePlatformUser(platformUser, perms);
      const { password, ...safeUser } = normalized;
      return res.json(safeUser);
    }
    return res.status(401).json({ message: "User not found" });
  });

  // ── System: Current outbound IP ───────────────────────────────────────────
  app.get("/api/system/outbound-ip", requireAdmin, async (_req, res) => {
    try {
      const resp = await fetch("https://api.ipify.org?format=json");
      const data = await resp.json() as { ip: string };
      res.json({ ip: data.ip });
    } catch {
      res.json({ ip: null });
    }
  });

  // --- Companies ---
  app.get("/api/companies", requireAdmin, async (req, res) => {
    const all = await storage.getCompanies();
    const pu = req.session.userId ? await storage.getPlatformUser(req.session.userId) : null;
    const list = (!pu || !pu.companyId)
      ? all
      : all.filter(c => c.id === pu.companyId || c.parentCompanyId === pu.companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(list, page, limit));
  });

  app.get("/api/companies/by-code/:shortCode", async (req, res) => {
    const c = await storage.getCompanyByShortCode(req.params.shortCode.toLowerCase());
    if (!c || c.status !== "active") return res.status(404).json({ message: "Company not found" });
    res.json({
      id: c.id,
      orgName: c.orgName,
      orgType: c.orgType,
      shortCode: c.shortCode,
      companyLogoUrl: c.companyLogoUrl,
    });
  });

  // Super-admins manage every company; company users may only read their own company and its
  // sub-companies (contact details are changed from Custom Apps: server/app-company.ts, or Sub-companies).
  const isSuperAdminSession = async (req: Request) => !!(req.session.userId && (await storage.getUser(req.session.userId)));
  app.get("/api/companies/:id", requireAdmin, async (req, res) => {
    const c = await storage.getCompany(req.params.id);
    if (!c) return res.status(404).json({ message: "Company not found" });
    if (!(await isSuperAdminSession(req))) {
      const pu = await storage.getPlatformUser(req.session.userId!);
      if (!pu?.companyId || (c.id !== pu.companyId && c.parentCompanyId !== pu.companyId && c.id !== (pu as any).subCompanyId))
        return res.status(404).json({ message: "Company not found" });
    }
    res.json(c);
  });

  app.post("/api/companies", requireAdmin, upload.single("companyLogo"), async (req, res) => {
    if (!(await isSuperAdminSession(req))) return res.status(403).json({ message: "Only super-admins create companies" });
    const body = { ...req.body };
    if (req.file) {
      body.companyLogoUrl = `/uploads/${req.file.filename}`;
    }
    if (body.creditsBased !== undefined) body.creditsBased = body.creditsBased === "true" || body.creditsBased === true;
    if (body.pauseBilling !== undefined) body.pauseBilling = body.pauseBilling === "true" || body.pauseBilling === true;
    if (body.shortCode) body.shortCode = body.shortCode.toLowerCase().trim();
    const parsed = insertCompanySchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const company = await storage.createCompany(parsed.data);
    res.status(201).json(company);
  });

  app.patch("/api/companies/:id", requireAdmin, upload.single("companyLogo"), async (req, res) => {
    if (!(await isSuperAdminSession(req))) return res.status(403).json({ message: "Only super-admins change companies here" });
    const body = { ...req.body };
    if (req.file) {
      body.companyLogoUrl = `/uploads/${req.file.filename}`;
    }
    if (body.creditsBased !== undefined) body.creditsBased = body.creditsBased === "true" || body.creditsBased === true;
    if (body.pauseBilling !== undefined) body.pauseBilling = body.pauseBilling === "true" || body.pauseBilling === true;
    if (body.shortCode) body.shortCode = body.shortCode.toLowerCase().trim();
    const parsed = insertCompanySchema.partial().safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const company = await storage.updateCompany(req.params.id, parsed.data);
    if (!company) return res.status(404).json({ message: "Company not found" });
    res.json(company);
  });

  app.delete("/api/companies/:id", requireAdmin, async (req, res) => {
    if (!(await isSuperAdminSession(req))) return res.status(403).json({ message: "Only super-admins delete companies" });
    await storage.deleteCompany(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Roles ---
  app.get("/api/roles", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const list = await storage.getRoles(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(list, page, limit));
  });

  app.post("/api/roles", requireAdmin, async (req, res) => {
    const parsed = insertRoleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const companyId = await getSessionCompanyId(req);
    const role = await storage.createRole({ ...parsed.data, ...(companyId ? { companyId } : {}) });
    res.status(201).json(role);
  });

  app.patch("/api/roles/:id", requireAdmin, async (req, res) => {
    const parsed = insertRoleSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const role = await storage.updateRole(req.params.id, parsed.data);
    if (!role) return res.status(404).json({ message: "Role not found" });
    res.json(role);
  });

  app.delete("/api/roles/:id", requireAdmin, async (req, res) => {
    await storage.deleteRole(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Platform Users ---
  app.get("/api/platform-users", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const list = await storage.getPlatformUsers(companyId);
    const safeList = list.map(({ password, ...rest }) => rest);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(safeList, page, limit));
  });

  app.get("/api/platform-users/:id", requireAdmin, async (req, res) => {
    const u = await storage.getPlatformUser(req.params.id);
    if (!u) return res.status(404).json({ message: "User not found" });
    const { password, ...safe } = u;
    res.json(safe);
  });

  app.get("/api/platform-users/:id/roles", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const userRolesList = await storage.getUserRoles(req.params.id);
    const allRoles = await storage.getRoles(companyId);
    const assignedRoles = userRolesList.map(ur => {
      const role = allRoles.find(r => r.id === ur.roleId);
      return { ...ur, roleName: role?.name, roleDescription: role?.description };
    });
    res.json(assignedRoles);
  });

  app.post("/api/platform-users/:id/roles", requireAdmin, async (req, res) => {
    const { roleId } = req.body;
    if (!roleId) return res.status(400).json({ message: "roleId is required" });
    const existing = await storage.getUserRoles(req.params.id);
    if (existing.some(ur => ur.roleId === roleId)) {
      return res.status(409).json({ message: "Role already assigned" });
    }
    const userRole = await storage.assignRole({ userId: req.params.id, roleId });
    await cacheDel(`perms:${req.params.id}`);
    res.status(201).json(userRole);
  });

  app.delete("/api/platform-users/:userId/roles/:roleId", requireAdmin, async (req, res) => {
    await storage.removeRole(req.params.userId, req.params.roleId);
    await cacheDel(`perms:${req.params.userId}`);
    res.json({ message: "Role removed" });
  });

  app.post("/api/platform-users", requireAdmin, async (req, res) => {
    const { roleIds, ...userData } = req.body;
    const hashedPassword = await bcrypt.hash(userData.password || "changeme123", 10);
    const parsed = insertPlatformUserSchema.safeParse({ ...userData, password: hashedPassword });
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const user = await storage.createPlatformUser(parsed.data);

    if (roleIds && Array.isArray(roleIds)) {
      for (const roleId of roleIds) {
        const role = await storage.getRole(roleId);
        if (role) {
          await storage.assignRole({ userId: user.id, roleId });
        }
      }
    }

    const currentMonth = MONTHS[new Date().getMonth()];
    const currentYear = new Date().getFullYear();
    const hashcode = generateHashcode(user.id, currentMonth, currentYear);
    await storage.createHashcode({
      userId: user.id,
      payPeriod: currentMonth,
      year: currentYear,
      hashcode,
    });

    const { password, ...safeUser } = user;
    res.status(201).json(safeUser);
  });

  app.patch("/api/platform-users/:id", requireAdmin, async (req, res) => {
    const { roleIds, ...userData } = req.body;
    const updateData: any = { ...userData };
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 10);
    } else {
      delete updateData.password;
    }
    const parsed = insertPlatformUserSchema.partial().safeParse(updateData);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const user = await storage.updatePlatformUser(req.params.id, parsed.data);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (roleIds && Array.isArray(roleIds)) {
      await storage.removeAllUserRoles(req.params.id);
      for (const roleId of roleIds) {
        const role = await storage.getRole(roleId);
        if (role) {
          await storage.assignRole({ userId: req.params.id, roleId });
        }
      }
    }

    const { password, ...safeUser } = user;
    res.json(safeUser);
  });

  app.patch("/api/platform-users/:id/change-password", requireAdmin, async (req, res) => {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const user = await storage.updatePlatformUser(req.params.id, { password: hashedPassword });
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ message: "Password changed" });
  });

  // --- Registration Requests (admin) ---
  app.get("/api/registrations", requireAdmin, async (req, res) => {
    try {
      const result = await db.select().from(registrationRequests).orderBy(registrationRequests.createdAt);
      const { page, limit } = parsePagination(req);
      res.json(paginateArray(result, page, limit));
    } catch (error: any) {
      res.status(500).json({ message: "Failed to fetch registrations" });
    }
  });

  app.delete("/api/registrations/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(registrationRequests).where(eq(registrationRequests.id, req.params.id));
      res.json({ message: "Deleted" });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to delete registration" });
    }
  });

  app.post("/api/registrations/:id/change-password", requireAdmin, async (req, res) => {
    try {
      const { newPassword } = req.body;
      if (!newPassword || newPassword.length < 6) return res.status(400).json({ message: "Password must be at least 6 characters" });
      const [reg] = await db.select().from(registrationRequests).where(eq(registrationRequests.id, req.params.id));
      if (!reg) return res.status(404).json({ message: "Registration not found" });
      const platformUser = await storage.getPlatformUserByEmail(reg.email);
      if (!platformUser) return res.status(404).json({ message: "No platform user account found for this registrant's email. Create the user account first." });
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await storage.updatePlatformUser(platformUser.id, { password: hashedPassword });
      res.json({ message: "Password changed successfully" });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to change password" });
    }
  });

  app.patch("/api/registrations/:id", requireAdmin, async (req, res) => {
    try {
      const { status, name, email, company, mobile, designation, message } = req.body;
      const updateData: Record<string, any> = {};
      // Field edits
      if (name !== undefined) updateData.name = name;
      if (email !== undefined) updateData.email = email;
      if (company !== undefined) updateData.company = company;
      if (mobile !== undefined) updateData.mobile = mobile;
      if (designation !== undefined) updateData.designation = designation;
      if (message !== undefined) updateData.message = message;
      // Status change
      if (status !== undefined) {
        if (!["pending", "approved", "rejected", "suspended"].includes(status)) {
          return res.status(400).json({ message: "Invalid status" });
        }
        updateData.status = status;
      }
      if (Object.keys(updateData).length === 0) return res.status(400).json({ message: "Nothing to update" });
      const result = await db.update(registrationRequests)
        .set(updateData)
        .where(eq(registrationRequests.id, req.params.id))
        .returning();
      const reg = result[0];
      res.json(reg);

      // On approval: create company (if shortCode provided) + platform user + setup token
      if (status === "approved" && reg?.id) {
        try {
          // 1. Create/find company for this registration
          let companyId: string | null = null;
          if (reg.shortCode) {
            const existingCompany = await storage.getCompanyByShortCode(reg.shortCode);
            if (existingCompany) {
              companyId = existingCompany.id;
            } else {
              const newCompany = await storage.createCompany({
                orgName: reg.company || reg.name,
                orgType: "customer",
                shortCode: reg.shortCode,
                address: "—",
                country: "—",
                state: "—",
                city: "—",
                postalCode: "—",
                emailId: reg.email,
                contactNumber: reg.mobile || null,
                status: "active",
              } as any);
              companyId = newCompany.id;
            }
          }

          // 2. Create the platform user account if one doesn't exist yet, link to company
          const existing = await storage.getPlatformUserByEmail(reg.email);
          let platformUserId: string | null = null;
          if (!existing) {
            const placeholderHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
            const userCode = `USR-${Date.now().toString(36).toUpperCase()}`;
            const newUser = await storage.createPlatformUser({
              code: userCode,
              name: reg.name,
              designation: reg.designation || "Member",
              emailId: reg.email,
              mobileNumber: reg.mobile || null,
              password: placeholderHash,
              status: "active",
              companyId: companyId,
            });
            platformUserId = newUser.id;
          } else {
            if (companyId && !existing.companyId) {
              await storage.updatePlatformUser(existing.id, { companyId });
            }
            platformUserId = existing.id;
          }

          // 3. Create a default "Company Admin" role and assign it to the user
          if (platformUserId) {
            const defaultPermissions = [
              // Administration — unlocks isAdmin + all admin pages
              "roles:read", "roles:write",
              "access-control:read", "access-control:write",
              "users:read", "users:write",
              "sub-companies:read", "sub-companies:write",
              // Configuration
              "ai-agents:read", "ai-agents:write",
              "orchestrator:read", "orchestrator:write",
              "pages:read", "pages:write",
              "sections:read", "sections:write",
              "execution-logs:read",
              "integrators:read", "integrators:write",
              "country-payroll:read",
              // Billing
              "invoicing:read", "invoicing:write",
              "payment-methods:read", "payment-methods:write",
              "account-statement:read",
              // Notifications
              "announcements:read", "announcements:write",
              "notifications:read", "notifications:write",
              // Support
              "helpdesk:read", "helpdesk:write",
              "email-service:read", "email-service:write",
            ];
            const roleSuffix = reg.company || reg.shortCode || Date.now().toString(36).toUpperCase();
            const companyAdminRole = await storage.createRole({
              name: `Company Admin — ${roleSuffix}`,
              description: "Default administrator role for new company registrations",
              permissions: defaultPermissions,
              status: "active",
            });
            await storage.assignRole({ userId: platformUserId, roleId: companyAdminRole.id });
          }

          // Store companyId for use in the email
          (reg as any).resolvedCompanyId = companyId;

          // 3. Generate a password-setup token
          const token = crypto.randomBytes(32).toString("hex");
          const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
          await db.update(registrationRequests)
            .set({ setupToken: token, setupTokenExpiresAt: expires })
            .where(eq(registrationRequests.id, reg.id));
          (reg as any).setupToken = token;
        } catch (_) { /* non-fatal */ }
      }

      // Fire-and-forget email notification
      if (status === "approved" && reg?.email) {
        (async () => {
          try {
            // Platform notice: the platform's own email account, never a company's.
            const cfg = await pickEmailConfig(null);
            if (!cfg) return;
            const appUrl = `${req.protocol}://${req.get("host")}`;
            const setupLink = `${appUrl}/setup-password?token=${(reg as any).setupToken || ""}`;
            const companyLoginUrl = reg.shortCode ? `${appUrl}/${reg.shortCode}` : null;
            const transporter = transportFor(cfg);
            await transporter.sendMail({
              from: `"${cfg.fromName}" <${cfg.fromEmail}>`,
              to: reg.email,
              subject: "Your Zyphos registration has been approved",
              text: `Hi ${reg.name},\n\nGreat news! Your registration request for Zyphos has been approved.\n\nSet up your password to get started:\n${setupLink}\n\nThis link expires in 7 days.${companyLoginUrl ? `\n\nOnce your password is set, you can log in at your company URL:\n${companyLoginUrl}\n\nImportant: You can only log in via this company URL.` : ""}\n\nWelcome aboard,\nThe Zyphos Team`,
              html: `<!DOCTYPE html><html><body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f4f4f5;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;">
  <tr><td align="center">
    <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;border:1px solid #e4e4e7;overflow:hidden;">
      <tr><td style="background:#0a1628;padding:28px 32px;text-align:center;">
        <span style="color:#fff;font-size:18px;font-weight:700;letter-spacing:-0.3px;">Zyphos</span>
      </td></tr>
      <tr><td style="padding:36px 32px 24px;">
        <p style="margin:0 0 8px;font-size:22px;font-weight:700;color:#09090b;">You're approved! 🎉</p>
        <p style="margin:0 0 20px;font-size:15px;color:#71717a;">Hi <strong>${reg.name}</strong>, welcome to Zyphos.</p>
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:16px 20px;margin-bottom:24px;">
          <p style="margin:0;font-size:14px;color:#15803d;font-weight:500;">✓ Your registration request has been approved</p>
        </div>
        <p style="margin:0 0 20px;font-size:14px;color:#52525b;line-height:1.6;">To get started, please set up your account password by clicking the button below. This link will expire in <strong>7 days</strong>.</p>
        <div style="text-align:center;margin-bottom:24px;">
          <a href="${setupLink}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;font-size:15px;font-weight:600;padding:14px 32px;border-radius:8px;">Set Up My Password</a>
        </div>
        <p style="margin:0 0 8px;font-size:12px;color:#a1a1aa;">Or copy and paste this link into your browser:</p>
        <p style="margin:0 0 20px;font-size:12px;color:#6366f1;word-break:break-all;">${setupLink}</p>
        ${companyLoginUrl ? `
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:16px 20px;margin-bottom:20px;">
          <p style="margin:0 0 6px;font-size:14px;color:#1d4ed8;font-weight:600;">Your company login URL</p>
          <p style="margin:0 0 8px;font-size:13px;color:#1e40af;">Once your password is set, always use this URL to log in:</p>
          <a href="${companyLoginUrl}" style="font-size:14px;color:#1d4ed8;word-break:break-all;">${companyLoginUrl}</a>
          <p style="margin:8px 0 0;font-size:12px;color:#3b82f6;font-style:italic;">Note: You can only log in via this company URL.</p>
        </div>` : ""}
        ${reg.company ? `<p style="margin:0 0 16px;font-size:14px;color:#52525b;line-height:1.6;">We're looking forward to having <strong>${reg.company}</strong> on the platform.</p>` : ""}
        <p style="margin:0;font-size:14px;color:#52525b;line-height:1.6;">If you have any questions, simply reply to this email.</p>
      </td></tr>
      <tr><td style="padding:20px 32px 28px;border-top:1px solid #f4f4f5;">
        <p style="margin:0;font-size:12px;color:#a1a1aa;">Welcome aboard,<br/><strong style="color:#52525b;">The Zyphos Team</strong></p>
      </td></tr>
      <tr><td style="background:#fafafa;padding:16px 32px;text-align:center;border-top:1px solid #f4f4f5;">
        <p style="margin:0;font-size:11px;color:#a1a1aa;">© ${new Date().getFullYear()} Zyphos. All rights reserved.</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`,
            });
          } catch (_) {
            // silent — email failure should not affect the response
          }
        })();
      }
    } catch (error: any) {
      res.status(500).json({ message: "Failed to update registration" });
    }
  });

  app.delete("/api/platform-users/:id", requireAdmin, async (req, res) => {
    await storage.removeAllUserRoles(req.params.id);
    await storage.deletePlatformUser(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- User Hashcodes ---
  app.get("/api/platform-users/:id/hashcodes", requireAdmin, async (req, res) => {
    const hashcodes = await storage.getUserHashcodes(req.params.id);
    res.json(hashcodes);
  });

  app.post("/api/platform-users/:id/hashcodes/generate", requireAdmin, async (req, res) => {
    const { payPeriod, year } = req.body;
    if (!payPeriod || !year) {
      return res.status(400).json({ message: "payPeriod and year are required" });
    }
    const existing = await storage.getHashcodeByPeriod(req.params.id, payPeriod, year);
    if (existing) {
      return res.json(existing);
    }
    const hashcode = generateHashcode(req.params.id, payPeriod, year);
    const created = await storage.createHashcode({
      userId: req.params.id,
      payPeriod,
      year,
      hashcode,
    });
    res.status(201).json(created);
  });

  // --- Employees ---
  app.get("/api/employees", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { page, limit } = parsePagination(req);
    res.json(await storage.getEmployeesPaginated(companyId, page, limit));
  });

  // AI Insights for employee data
  app.get("/api/employees/ai-insights", requireAuth, aiApiLimiter, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const employees = await storage.getEmployees(companyId);
      if (employees.length === 0) return res.json({ insights: [], summary: "No employee data available yet." });

      const deptCounts: Record<string, number> = {};
      const statusCounts: Record<string, number> = {};
      const designationCounts: Record<string, number> = {};
      const locationCounts: Record<string, number> = {};
      const recentJoiners: any[] = [];
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      for (const emp of employees) {
        if (emp.department) deptCounts[emp.department] = (deptCounts[emp.department] || 0) + 1;
        if (emp.status) statusCounts[emp.status] = (statusCounts[emp.status] || 0) + 1;
        if (emp.designation) designationCounts[emp.designation] = (designationCounts[emp.designation] || 0) + 1;
        if (emp.location) locationCounts[emp.location] = (locationCounts[emp.location] || 0) + 1;
        if (emp.joinDate && new Date(emp.joinDate) >= thirtyDaysAgo) {
          recentJoiners.push({ name: `${emp.firstName} ${emp.lastName}`, department: emp.department, designation: emp.designation });
        }
      }

      const openai = getOpenAIClient();
      const snapshot = {
        totalEmployees: employees.length,
        activeEmployees: statusCounts["active"] || 0,
        inactiveEmployees: statusCounts["inactive"] || 0,
        departments: deptCounts,
        topDesignations: Object.entries(designationCounts).sort((a, b) => b[1] - a[1]).slice(0, 5),
        topLocations: Object.entries(locationCounts).sort((a, b) => b[1] - a[1]).slice(0, 5),
        recentJoiners: recentJoiners.slice(0, 5),
      };

      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        temperature: 0.4,
        max_tokens: 800,
        messages: [
          {
            role: "system",
            content: "You are an HR analytics expert. Analyze employee data and return exactly 4 concise, actionable insights in JSON. Each insight has: title (short), description (1-2 sentences, specific to the numbers), type ('positive'|'warning'|'info'), and icon ('TrendingUp'|'Users'|'MapPin'|'Briefcase'|'AlertCircle'|'CheckCircle'). Return ONLY valid JSON: { \"insights\": [...], \"summary\": \"one-sentence overall summary\" }",
          },
          {
            role: "user",
            content: `Analyze this HR snapshot and return 4 actionable insights:\n${JSON.stringify(snapshot, null, 2)}`,
          },
        ],
      });

      const raw = response.choices[0]?.message?.content?.trim() || "{}";
      let parsed: any = {};
      try {
        const clean = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/, "").trim();
        parsed = JSON.parse(clean);
      } catch { parsed = { insights: [], summary: "Could not parse AI response." }; }

      res.json({ ...parsed, snapshot });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/employees/:id", requireAuth, async (req, res) => {
    const emp = await storage.getEmployee(req.params.id);
    if (!emp) return res.status(404).json({ message: "Employee not found" });
    res.json(emp);
  });

  app.post("/api/employees", requireAuth, async (req, res) => {
    const parsed = insertEmployeeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const emp = await storage.createEmployee(parsed.data);
    res.status(201).json(emp);
  });

  app.patch("/api/employees/:id", requireAuth, async (req, res) => {
    const parsed = insertEmployeeSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const emp = await storage.updateEmployee(req.params.id, parsed.data);
    if (!emp) return res.status(404).json({ message: "Employee not found" });
    res.json(emp);
  });

  app.delete("/api/employees/:id", requireAuth, async (req, res) => {
    await storage.deleteEmployee(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Employee Bulk Import via Excel/CSV ---
  const importUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ALLOWED_IMPORT_EXTS.has(ext) && ALLOWED_IMPORT_MIMES.has(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error("Only .xlsx, .xls, and .csv files are allowed for import"));
      }
    },
  });

  app.post("/api/employees/import", requireAuth, importUpload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No file uploaded" });

      const companyId = await getSessionCompanyId(req);
      const XLSX = await import("xlsx");

      const workbook = XLSX.read(req.file.buffer, { type: "buffer", cellDates: true });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

      if (rows.length === 0) {
        return res.status(400).json({ message: "No data rows found in the file" });
      }

      // Translate system field option keys to actual employee object property names
      const SYSTEM_KEY_TO_FIELD: Record<string, string> = {
        employeeCode: "employeeId",
        firstName: "firstName",
        lastName: "lastName",
        fullName: "fullName",
        email: "email",
        phone: "phone",
        department: "department",
        designation: "designation",
        grade: "grade",
        joinDate: "joinDate",
        dateOfBirth: "dateOfBirth",
        gender: "gender",
        location: "location",
        employeeType: "employmentType",
        pan: "pan",
        aadhaar: "aadhaar",
        uan: "uan",
        accountHolderName: "accountHolderName",
        bankName: "bankName",
        bankAccount: "bankAccount",
        ifscCode: "ifscCode",
        presentAddress: "presentAddress",
        permanentAddress: "permanentAddress",
        cityState: "cityState",
        bloodGroup: "bloodGroup",
        fatherName: "fatherName",
        nationality: "nationality",
        ctc: "salary",
        basicSalary: "salary",
      };

      // Build initial mapping: Excel column header → employee field name
      const allHeaders = Object.keys(rows[0]);
      const headerMapping: Record<string, string | null> = {};

      // If user-defined field mapping was passed (from the FieldMappingTable), use it as authoritative
      if (req.body && req.body.fieldMapping) {
        try {
          const userMappingRows: Array<{ extractedField: string; systemFieldMapping: string }> =
            JSON.parse(req.body.fieldMapping);
          for (const { extractedField, systemFieldMapping } of userMappingRows) {
            if (!extractedField || !systemFieldMapping || systemFieldMapping.startsWith("pay:") || systemFieldMapping === "__skip__") {
              headerMapping[extractedField] = null;
              continue;
            }
            headerMapping[extractedField] = SYSTEM_KEY_TO_FIELD[systemFieldMapping] || systemFieldMapping;
          }
        } catch {
          // Fall through to static mapping if JSON parse fails
        }
      }

      function staticMapHeader(h: string): string | null {
        const lh = String(h).toLowerCase().replace(/[\s_\-\.\/\(\)]+/g, "");
        const map: Record<string, string> = {
          // employee id variants
          employeeid: "employeeId", empid: "employeeId", empno: "employeeId", employeeno: "employeeId",
          staffid: "employeeId", staffno: "employeeId", workerno: "employeeId",
          // first name
          firstname: "firstName", fname: "firstName", givenname: "firstName", first: "firstName",
          // last name
          lastname: "lastName", lname: "lastName", surname: "lastName", familyname: "lastName", last: "lastName",
          // full name (compound — will be split later)
          fullname: "fullName", employeename: "fullName", name: "fullName", staffname: "fullName",
          workername: "fullName", membername: "fullName",
          // email
          email: "email", emailaddress: "email", emailid: "email", mail: "email", workemail: "email",
          officeemail: "email", corporateemail: "email",
          // phone
          phone: "phone", mobile: "phone", contact: "phone", phonenumber: "phone", mobileno: "phone",
          cellphone: "phone", contactno: "phone", mobilephone: "phone",
          // department
          department: "department", dept: "department", division: "department", team: "department",
          businessunit: "department", unit: "department",
          // designation / job title
          designation: "designation", jobtitle: "designation", role: "designation", title: "designation",
          position: "designation", jobposition: "designation", positiontitle: "designation", grade: "designation",
          // employment type
          employmenttype: "employmentType", type: "employmentType", emptype: "employmentType",
          contracttype: "employmentType", employment: "employmentType",
          // status
          status: "status", employmentstatus: "status",
          // join date
          joindate: "joinDate", dateofjoining: "joinDate", doj: "joinDate", startdate: "joinDate",
          joiningdate: "joinDate", hiredate: "joinDate", dateofhire: "joinDate", onboardingdate: "joinDate",
          // salary
          salary: "salary", ctc: "salary", grosssalary: "salary", annualsalary: "salary",
          compensation: "salary", pay: "salary", monthlysalary: "salary", basesalary: "salary",
          // location
          location: "location", city: "location", office: "location", branch: "location",
          worklocation: "location", site: "location",
        };
        return map[lh] || null;
      }

      // Fill in any headers not already mapped by the user-defined mapping
      for (const h of allHeaders) {
        if (!(h in headerMapping)) {
          headerMapping[h] = staticMapHeader(h);
        }
      }

      // Check if required fields are covered by the mapping
      const mappedFields = new Set(Object.values(headerMapping).filter(Boolean));
      const requiredForAI = ["firstName", "lastName", "email"];
      const missingRequired = requiredForAI.filter(f => !mappedFields.has(f) && !mappedFields.has("fullName"));
      const unmappedHeaders = allHeaders.filter(h => !headerMapping[h]);

      // If critical fields are missing, use DataPicker AI agent for smart column mapping
      if (missingRequired.length > 0 && unmappedHeaders.length > 0) {
        try {
          const openai = getOpenAIClient();
          const aiResponse = await openai.chat.completions.create({
            model: AI_STANDARD,
            messages: [
              {
                role: "system",
                content: `You are DataPicker_Agent — an intelligent data field mapping assistant for HR employee imports.
Available target fields: employeeId, firstName, lastName, fullName (split into first+last), email, phone, department, designation, employmentType, status, joinDate, salary, location.
Rules:
- Map each header to the most semantically appropriate target field
- If a column clearly contains combined first+last name (e.g. "Employee Name", "Full Name", "Name"), map to "fullName"  
- If a column contains only serial numbers or clearly irrelevant data, map to null
- "S.No" or "Sr No" or "Sl No" → null
Return ONLY valid JSON: { "OriginalHeader": "targetField" } — null value means skip that column.`,
              },
              {
                role: "user",
                content: `Map these unmapped Excel headers to employee fields. Sample values from first row: ${
                  JSON.stringify(unmappedHeaders.reduce((acc: any, h) => { acc[h] = rows[0][h]; return acc; }, {}))
                }\n\nHeaders to map: ${JSON.stringify(unmappedHeaders)}`,
              },
            ],
            response_format: { type: "json_object" },
          });
          const aiMapping: Record<string, string | null> = JSON.parse(aiResponse.choices[0].message.content || "{}");
          for (const [h, field] of Object.entries(aiMapping)) {
            if (!headerMapping[h] && field) {
              headerMapping[h] = field;
            }
          }
        } catch (aiErr: any) {
          console.error("[DataPicker] AI mapping failed:", aiErr.message);
        }
      }

      const existingEmployees = await storage.getEmployees(companyId);
      const baseCount = existingEmployees.length;

      const created: any[] = [];
      const errors: string[] = [];
      let rowNum = 1;

      for (const row of rows) {
        rowNum++;
        const employee: any = {};
        for (const [key, value] of Object.entries(row)) {
          const field = headerMapping[key];
          if (!field) continue;
          const strVal = value instanceof Date
            ? value.toISOString().split("T")[0]
            : String(value).trim();
          if (field === "fullName") {
            // Split compound name into firstName + lastName
            const parts = strVal.split(/\s+/);
            employee.firstName = employee.firstName || parts[0] || "";
            employee.lastName = employee.lastName || (parts.length > 1 ? parts.slice(1).join(" ") : parts[0]);
          } else {
            employee[field] = strVal;
          }
        }

        if (!employee.employeeId) {
          employee.employeeId = `EMP${String(baseCount + created.length + 1).padStart(4, "0")}`;
        }
        if (!employee.status) employee.status = "active";
        if (!employee.employmentType) employee.employmentType = "full-time";
        if (!employee.joinDate) employee.joinDate = new Date().toISOString().split("T")[0];
        if (!employee.salary) employee.salary = "0";
        if (companyId) employee.companyId = companyId;

        const required = ["firstName", "lastName", "email", "department", "designation"];
        const missing = required.filter(f => !employee[f] || employee[f] === "");
        if (missing.length > 0) {
          errors.push(`Row ${rowNum}: Missing required fields: ${missing.join(", ")}`);
          continue;
        }

        try {
          const parsed = insertEmployeeSchema.safeParse(employee);
          if (!parsed.success) {
            errors.push(`Row ${rowNum} (${employee.email}): ${parsed.error.issues.map((i: any) => i.message).join(", ")}`);
            continue;
          }
          const emp = await storage.createEmployee(parsed.data);
          created.push(emp);
        } catch (err: any) {
          const msg = err.message?.includes("unique") ? `Duplicate email or employee ID` : err.message;
          errors.push(`Row ${rowNum} (${employee.email}): ${msg}`);
        }
      }

      res.json({ created: created.length, failed: errors.length, total: rows.length, errors, employees: created, headerMapping });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // --- Leave Requests ---
  app.get("/api/leave-requests", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { page, limit } = parsePagination(req);
    res.json(await storage.getLeaveRequestsPaginated(companyId, page, limit));
  });

  app.post("/api/leave-requests", requireAuth, async (req, res) => {
    const parsed = insertLeaveRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const request = await storage.createLeaveRequest(parsed.data);
    res.status(201).json(request);
  });

  app.patch("/api/leave-requests/:id/status", requireAuth, async (req, res) => {
    const { status } = req.body;
    if (!["approved", "rejected", "pending"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const request = await storage.updateLeaveRequestStatus(req.params.id, status);
    if (!request) return res.status(404).json({ message: "Request not found" });
    res.json(request);
  });

  // --- Attendance ---
  app.get("/api/attendance", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { page, limit } = parsePagination(req);
    res.json(await storage.getAttendancePaginated(companyId, page, limit));
  });

  app.post("/api/attendance", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const parsed = insertAttendanceSchema.safeParse({ ...req.body, companyId: req.body.companyId || companyId });
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const record = await storage.createAttendance(parsed.data);
    res.status(201).json(record);
  });

  app.patch("/api/attendance/:id", requireAuth, async (req, res) => {
    const parsed = insertAttendanceSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const record = await storage.updateAttendance(req.params.id, parsed.data);
    if (!record) return res.status(404).json({ message: "Record not found" });
    res.json(record);
  });

  // --- Job Postings ---
  app.get("/api/job-postings", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { page, limit } = parsePagination(req);
    res.json(await storage.getJobPostingsPaginated(companyId, page, limit));
  });

  app.post("/api/job-postings", requireAuth, async (req, res) => {
    const parsed = insertJobPostingSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const job = await storage.createJobPosting(parsed.data);
    res.status(201).json(job);
  });

  app.patch("/api/job-postings/:id", requireAuth, async (req, res) => {
    const parsed = insertJobPostingSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const job = await storage.updateJobPosting(req.params.id, parsed.data);
    if (!job) return res.status(404).json({ message: "Job not found" });
    res.json(job);
  });

  // --- Payroll ---
  app.get("/api/payroll", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { page, limit } = parsePagination(req);
    res.json(await storage.getPayrollRecordsPaginated(companyId, page, limit));
  });

  // --- Dashboard Stats ---
  app.get("/api/dashboard/stats", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const [emps, leaveReqs, attendanceRecs, jobs, payroll] = await Promise.all([
      storage.getEmployees(companyId),
      storage.getLeaveRequests(companyId),
      storage.getAttendanceRecords(companyId),
      storage.getJobPostings(companyId),
      storage.getPayrollRecords(companyId),
    ]);

    const activeEmployees = emps.filter(e => e.status === "active").length;
    const pendingLeaves = leaveReqs.filter(l => l.status === "pending").length;
    const presentToday = attendanceRecs.filter(a => a.status === "present").length;
    const openPositions = jobs.filter(j => j.status === "open").length;
    const pendingPayroll = payroll.filter(p => p.status === "pending").length;
    const totalPayroll = payroll.reduce((sum, p) => sum + parseFloat(p.netSalary || "0"), 0);
    const departmentStats = emps.reduce((acc: Record<string, number>, emp) => {
      acc[emp.department] = (acc[emp.department] || 0) + 1;
      return acc;
    }, {});
    const recentLeavesSanitized = leaveReqs.slice(0, 5).map(l => ({
      id: l.id, leaveType: l.leaveType, startDate: l.startDate, endDate: l.endDate, status: l.status,
    }));

    res.json({
      totalEmployees: emps.length, activeEmployees, pendingLeaves, presentToday,
      totalPresent: attendanceRecs.length, openPositions,
      totalApplicants: jobs.reduce((sum, j) => sum + j.applicantCount, 0),
      pendingPayroll, totalPayroll, departmentStats, recentLeaves: recentLeavesSanitized,
    });
  });

  // --- Announcements ---
  app.get("/api/announcements", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const list = await storage.getAnnouncements(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(list, page, limit));
  });

  app.post("/api/announcements", requireAdmin, async (req, res) => {
    const parsed = insertAnnouncementSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const ann = await storage.createAnnouncement(parsed.data);
    res.status(201).json(ann);
  });

  app.patch("/api/announcements/:id", requireAdmin, async (req, res) => {
    const parsed = insertAnnouncementSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const ann = await storage.updateAnnouncement(req.params.id, parsed.data);
    if (!ann) return res.status(404).json({ message: "Announcement not found" });
    res.json(ann);
  });

  app.post("/api/announcements/:id/publish", requireAdmin, async (req, res) => {
    const ann = await storage.publishAnnouncement(req.params.id);
    if (!ann) return res.status(404).json({ message: "Announcement not found" });
    res.json(ann);
  });

  app.delete("/api/announcements/:id", requireAdmin, async (req, res) => {
    await storage.deleteAnnouncement(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Country Payroll Config ---
  app.get("/api/country-payroll", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const all = await storage.getCountryPayrollConfigs();
    const filtered = companyId
      ? all.filter((c: any) => c.companyId === companyId)
      : all.filter((c: any) => !c.companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(filtered, page, limit));
  });

  app.get("/api/country-payroll/published", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const published = await storage.getPublishedPayrollConfigs();
    if (companyId) {
      const all = await storage.getCountryPayrollConfigs();
      const ownConfigs = all.filter((c: any) => c.companyId === companyId && !published.some(p => p.id === c.id));
      res.json([...published, ...ownConfigs]);
    } else {
      res.json(published);
    }
  });

  app.post("/api/country-payroll/:id/publish", requireAdmin, async (req, res) => {
    const user = await storage.getUser(req.session.userId!);
    if (!user || (user.role !== "admin" && user.role !== "super-admin")) {
      return res.status(403).json({ message: "Only super administrators can publish payroll configs" });
    }
    const config = await storage.updateCountryPayrollConfig(req.params.id, { publishStatus: "published" } as any);
    if (!config) return res.status(404).json({ message: "Config not found" });
    res.json(config);
  });

  app.post("/api/country-payroll/:id/pause", requireAdmin, async (req, res) => {
    const user = await storage.getUser(req.session.userId!);
    if (!user || (user.role !== "admin" && user.role !== "super-admin")) {
      return res.status(403).json({ message: "Only super administrators can pause payroll configs" });
    }
    const config = await storage.updateCountryPayrollConfig(req.params.id, { publishStatus: "paused" } as any);
    if (!config) return res.status(404).json({ message: "Config not found" });
    res.json(config);
  });

  app.get("/api/payroll-config-subscriptions/my", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const subs = await storage.getPayrollConfigSubscriptionsByCompany(companyId);
    res.json(subs);
  });

  app.post("/api/country-payroll/:id/subscribe", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const config = await storage.getCountryPayrollConfig(req.params.id);
    if (!config) return res.status(404).json({ message: "Config not found" });
    if (config.publishStatus !== "published") return res.status(400).json({ message: "Config is not published" });
    const existing = await storage.getPayrollConfigSubscriptions(req.params.id);
    if (existing.some(s => s.companyId === companyId)) return res.status(400).json({ message: "Already subscribed" });
    const sub = await storage.createPayrollConfigSubscription({ configId: req.params.id, companyId });
    res.json(sub);
  });

  app.delete("/api/country-payroll/:id/subscribe", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    await storage.deletePayrollConfigSubscription(req.params.id, companyId);
    res.json({ message: "Unsubscribed" });
  });

  app.post("/api/country-payroll", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const parsed = insertCountryPayrollConfigSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
      const data: any = { ...parsed.data };
      if (companyId) {
        data.companyId = companyId;
        data.publishStatus = "draft";
      }
      const config = await storage.createCountryPayrollConfig(data);
      res.status(201).json(config);
    } catch (error: any) {
      if (error.code === "23505") {
        return res.status(409).json({ message: "A payroll configuration for this country already exists" });
      }
      res.status(500).json({ message: error.message || "Internal Server Error" });
    }
  });

  app.patch("/api/country-payroll/:id", requireAdmin, async (req, res) => {
    const parsed = insertCountryPayrollConfigSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const config = await storage.updateCountryPayrollConfig(req.params.id, parsed.data);
    if (!config) return res.status(404).json({ message: "Config not found" });
    res.json(config);
  });

  app.delete("/api/country-payroll/:id", requireAdmin, async (req, res) => {
    await storage.deleteCountryPayrollConfig(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.post("/api/country-payroll/generate-from-prompt", requireAdmin, aiApiLimiter, async (req, res) => {
    try {
      const { prompt, documentContent } = req.body;
      if (!prompt && !documentContent) {
        return res.status(400).json({ message: "Please provide a prompt or document content" });
      }

      const openaiClient = getOpenAIClient();

      let userMessage = `You are an expert payroll consultant. Based on the following input, generate a COMPLETE country payroll configuration.\n\n`;
      if (prompt) userMessage += `User request: ${prompt}\n\n`;
      if (documentContent) userMessage += `Reference document/specifications:\n${documentContent}\n\n`;

      userMessage += `Return a JSON object with exactly these keys:
{
  "countryCode": "XX",
  "countryName": "Country Name",
  "currency": "XXX",
  "payFrequency": "monthly|bi-weekly|weekly",
  "fiscalYearStart": "Month name",
  "taxStructure": { "slabs": [{"from": 0, "to": 50000, "rate": 0.1}], "standardDeduction": 0, "additionalTaxes": [] },
  "salaryComponents": [{ "name": "...", "type": "earning|allowance|reimbursement", "percentage": 0, "isStatutory": false, "description": "...", "taxable": true }],
  "deductions": [{ "name": "...", "type": "statutory|voluntary", "calculationMethod": "percentage|fixed|slab", "rate": 0, "maxLimit": 0, "employeeContribution": 0, "employerContribution": 0, "description": "..." }],
  "statutoryRequirements": [{ "name": "...", "description": "...", "frequency": "monthly|quarterly|annual", "deadline": "...", "applicability": "...", "penaltyForNonCompliance": "..." }]
}

IMPORTANT — salaryComponents must cover ALL four categories for the specified country:
  a) Base earnings (ordinary time) with % of gross
  b) Country-specific named allowances (e.g. for Australia: Shift Allowance, Tool Allowance, Meal Allowance; for India: HRA, DA, LTA; for USA: Housing/Car Allowance; etc.)
  c) Variable/performance earnings: Overtime Pay (~5-10%), Commission (~5%), Performance Bonus (~5-10%) with country-appropriate names
  d) Statutory earning components unique to that country (e.g. Australia: Leave Loading; India: Statutory Bonus; Singapore: AWS)

Be accurate, comprehensive, and use real statutory rates and rules for the specified country.
Return ONLY the JSON object, no markdown formatting, no code blocks.`;

      const response = await openaiClient.chat.completions.create({
        model: AI_STANDARD,
        messages: [{ role: "user", content: userMessage }],
        max_tokens: 4000,
      });

      const content = response.choices[0]?.message?.content?.trim();
      if (!content) {
        return res.status(500).json({ message: "AI returned empty response" });
      }

      let parsed;
      try {
        const cleaned = content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, "");
        parsed = JSON.parse(cleaned);
      } catch {
        return res.status(500).json({ message: "Failed to parse AI response", raw: content });
      }

      const normalized = {
        countryCode: String(parsed.countryCode || ""),
        countryName: String(parsed.countryName || ""),
        currency: String(parsed.currency || ""),
        payFrequency: String(parsed.payFrequency || "monthly"),
        fiscalYearStart: String(parsed.fiscalYearStart || "January"),
        taxStructure: typeof parsed.taxStructure === "object" && parsed.taxStructure ? parsed.taxStructure : {},
        salaryComponents: Array.isArray(parsed.salaryComponents) ? parsed.salaryComponents : [],
        deductions: Array.isArray(parsed.deductions) ? parsed.deductions : [],
        statutoryRequirements: Array.isArray(parsed.statutoryRequirements) ? parsed.statutoryRequirements : [],
      };

      if (!normalized.countryCode || !normalized.countryName) {
        return res.status(500).json({ message: "AI response missing required countryCode or countryName" });
      }

      res.json(normalized);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/country-payroll/generate-engine", requireAdmin, aiApiLimiter, async (req, res) => {
    try {
      const { countryCode, countryName, currency, payFrequency } = req.body;
      if (!countryCode || !countryName) {
        return res.status(400).json({ message: "Country code and name are required" });
      }

      const openaiClient = getOpenAIClient();

      const prompt = `You are an expert payroll consultant. Generate a complete pay calculation engine configuration for ${countryName} (${countryCode})${currency ? ` with currency ${currency}` : ""} and pay frequency ${payFrequency || "monthly"}.

Return a JSON object with exactly these keys:
{
  "taxStructure": { ... },
  "salaryComponents": [ ... ],
  "deductions": [ ... ],
  "statutoryRequirements": [ ... ]
}

Requirements:
1. **taxStructure**: Include all applicable income tax slabs/brackets with rates, any surcharges, cess, or additional taxes. Use the current/latest tax regime. Include fields: slabs (array of {from, to, rate}), standardDeduction, additionalTaxes (array).

2. **salaryComponents**: Comprehensive list of ALL earning pay component types for ${countryName}. MUST include ALL four categories:
   a) BASE EARNINGS — core ordinary-time components (e.g. "Base Salary" / "Ordinary Time Earnings") with percentage of gross. Base + fixed allowances should sum to ~100%.
   b) COUNTRY-SPECIFIC ALLOWANCES — named allowances that exist in ${countryName} law/practice (examples: Australia → Shift Allowance, Tool Allowance, Meal Allowance, Remote Area Allowance; India → HRA, DA, LTA, City Compensatory Allowance; USA → Housing Allowance, Car Allowance; UAE → Housing Allowance, Transport Allowance; UK → London Weighting, Car Allowance; Singapore → Transport Allowance, AWS). Use realistic percentages.
   c) VARIABLE / PERFORMANCE EARNINGS — include at least: "Overtime Pay" (typical 5–10% of gross, type "earning"), "Commission" (5%, type "earning"), "Performance Bonus" (5–10%, type "earning"). Use country-appropriate naming.
   d) STATUTORY EARNING COMPONENTS unique to ${countryName} (examples: Australia → Leave Loading at ~2% gross; India → Statutory Bonus ~8.33% of basic; Singapore → Annual Wage Supplement).
   Each item: {name, type: "earning"|"allowance"|"reimbursement", percentage: <number>, isStatutory: boolean, description, taxable: boolean}.

3. **deductions**: Array of statutory and common deductions. Each: {name, type: "statutory"|"voluntary", calculationMethod: "percentage"|"fixed"|"slab", rate (if percentage), maxLimit (if applicable), employeeContribution: number, employerContribution: number, description}. Include social security, pension, insurance, and any country-specific statutory deductions.

4. **statutoryRequirements**: Array of statutory compliance items. Each: {name, description, frequency: "monthly"|"quarterly"|"annual", deadline, applicability, penaltyForNonCompliance}.

Be accurate and comprehensive for ${countryName}. Use real statutory rates and rules.
Return ONLY the JSON object, no markdown formatting, no code blocks.`;

      const response = await openaiClient.chat.completions.create({
        model: AI_STANDARD,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 4000,
      });

      const content = response.choices[0]?.message?.content?.trim();
      if (!content) {
        return res.status(500).json({ message: "AI returned empty response" });
      }

      let parsed;
      try {
        const cleaned = content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, "");
        parsed = JSON.parse(cleaned);
      } catch {
        return res.status(500).json({ message: "Failed to parse AI response", raw: content });
      }

      if (!parsed.taxStructure || !parsed.salaryComponents || !parsed.deductions || !parsed.statutoryRequirements) {
        return res.status(500).json({ message: "AI response missing required fields (taxStructure, salaryComponents, deductions, statutoryRequirements)" });
      }
      if (!Array.isArray(parsed.salaryComponents)) parsed.salaryComponents = [];
      if (!Array.isArray(parsed.deductions)) parsed.deductions = [];
      if (!Array.isArray(parsed.statutoryRequirements)) parsed.statutoryRequirements = [];
      if (typeof parsed.taxStructure !== "object") parsed.taxStructure = {};

      res.json(parsed);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  function computeSalaryDeterministic(config: any, grossSalary: number, freq: string) {
    const round2 = (n: number) => Math.round(n * 100) / 100;

    // --- Frequency multiplier for annual projection ---
    const freqMultiplier: Record<string, number> = {
      weekly: 52, biweekly: 26, "bi-weekly": 26,
      "semi-monthly": 24, monthly: 12, quarterly: 4, annual: 1,
    };
    const annualMultiplier = freqMultiplier[freq?.toLowerCase()] ?? 12;

    // --- Earnings breakdown from salary components ---
    const earnings: { name: string; amount: number; type: string; taxable: boolean }[] = [];
    const components: any[] = Array.isArray(config.salaryComponents) ? config.salaryComponents : [];
    let allocatedPct = 0;
    for (const c of components) {
      if (!c.name) continue;
      const pct = typeof c.percentage === "number" ? c.percentage : 0;
      if (pct > 0) {
        allocatedPct += pct;
        earnings.push({ name: c.name, amount: round2(grossSalary * pct / 100), type: c.type || "earning", taxable: c.taxable !== false });
      }
    }
    // If no components defined, treat full gross as Basic Salary
    if (earnings.length === 0) {
      earnings.push({ name: "Basic Salary", amount: grossSalary, type: "earning", taxable: true });
    } else if (allocatedPct < 100) {
      // Remainder goes to "Other Allowances"
      const remainder = round2(grossSalary * (100 - allocatedPct) / 100);
      if (remainder > 0) earnings.push({ name: "Other Allowances", amount: remainder, type: "allowance", taxable: true });
    }
    const totalEarnings = round2(earnings.reduce((s, e) => s + e.amount, 0));
    const taxableIncome = round2(earnings.filter(e => e.taxable).reduce((s, e) => s + e.amount, 0));

    // --- Tax slab calculation ---
    function applySlabs(slabs: any[], income: number): number {
      if (!Array.isArray(slabs) || slabs.length === 0) return 0;
      let tax = 0;
      for (const slab of slabs) {
        const from = typeof slab.from === "number" ? slab.from : 0;
        const to = typeof slab.to === "number" ? slab.to : Infinity;
        const rate = typeof slab.rate === "number" ? slab.rate : 0;
        if (income <= from) break;
        const taxable = Math.min(income, to) - from;
        if (taxable > 0) tax += taxable * (rate > 1 ? rate / 100 : rate);
      }
      return round2(tax);
    }

    // Annual taxable income for slab calculation (slabs are usually annual)
    const annualTaxable = round2(taxableIncome * annualMultiplier);
    const taxStruct: any = config.taxStructure || {};
    const slabs: any[] = Array.isArray(taxStruct.slabs) ? taxStruct.slabs : [];
    const standardDed = typeof taxStruct.standardDeduction === "number" ? taxStruct.standardDeduction : 0;
    const annualTax = applySlabs(slabs, Math.max(0, annualTaxable - standardDed));
    const periodTax = round2(annualTax / annualMultiplier);

    const taxBreakdown: { description: string; amount: number }[] = [];
    if (slabs.length > 0) {
      for (const slab of slabs) {
        const from = typeof slab.from === "number" ? slab.from : 0;
        const to = typeof slab.to === "number" ? slab.to : Infinity;
        const rate = typeof slab.rate === "number" ? slab.rate : 0;
        if (annualTaxable <= from || rate === 0) continue;
        const taxableInSlab = Math.min(annualTaxable, to) - from;
        if (taxableInSlab <= 0) continue;
        const slabTax = round2(taxableInSlab * (rate > 1 ? rate / 100 : rate) / annualMultiplier);
        if (slabTax > 0) {
          const rateLabel = rate > 1 ? `${rate}%` : `${(rate * 100).toFixed(0)}%`;
          taxBreakdown.push({
            description: `${rateLabel} slab (${config.currency} ${from.toLocaleString()}–${isFinite(to) ? to.toLocaleString() : "above"})`,
            amount: slabTax,
          });
        }
      }
      for (const extra of (Array.isArray(taxStruct.additionalTaxes) ? taxStruct.additionalTaxes : [])) {
        const rate = typeof extra.rate === "number" ? extra.rate : 0;
        const amt = round2(annualTaxable * (rate > 1 ? rate / 100 : rate) / annualMultiplier);
        if (amt > 0) taxBreakdown.push({ description: extra.name || "Additional Tax", amount: amt });
      }
    }
    if (taxBreakdown.length === 0 && periodTax > 0) {
      taxBreakdown.push({ description: "Income Tax (slab-based)", amount: periodTax });
    }

    // --- Deductions and employer contributions ---
    const employeeDeductions: { name: string; amount: number; type: string }[] = [];
    const employerContributions: { name: string; amount: number }[] = [];
    const deductions: any[] = Array.isArray(config.deductions) ? config.deductions : [];

    for (const d of deductions) {
      if (!d.name) continue;
      const method = (d.calculationMethod || "").toLowerCase();
      const empEeContr = typeof d.employeeContribution === "number" ? d.employeeContribution : (typeof d.rate === "number" ? d.rate : 0);
      const empErContr = typeof d.employerContribution === "number" ? d.employerContribution : 0;

      let eeAmt = 0;
      let erAmt = 0;

      if (method === "fixed") {
        eeAmt = empEeContr;
        erAmt = empErContr;
      } else if (method === "percentage") {
        eeAmt = round2(grossSalary * empEeContr / 100);
        erAmt = round2(grossSalary * empErContr / 100);
      } else if (method === "slab") {
        // Slab-based deductions (like income tax) — use the already computed tax
        eeAmt = periodTax;
        erAmt = 0;
      }

      if (eeAmt > 0) {
        employeeDeductions.push({ name: d.name, amount: round2(eeAmt), type: d.type || "statutory" });
      }
      if (erAmt > 0) {
        employerContributions.push({ name: d.name, amount: round2(erAmt) });
      }
    }

    // If no explicit tax deduction row but we have computed tax, add it
    const hasTaxDeduction = employeeDeductions.some(d => d.name.toLowerCase().includes("tax") || d.name.toLowerCase().includes("withhold"));
    if (!hasTaxDeduction && periodTax > 0) {
      employeeDeductions.push({ name: "Income Tax", amount: periodTax, type: "statutory" });
    }

    const totalDeductions = round2(employeeDeductions.reduce((s, d) => s + d.amount, 0));
    const totalTax = round2(taxBreakdown.reduce((s, t) => s + t.amount, 0));
    const totalEmployerCost = round2(grossSalary + employerContributions.reduce((s, e) => s + e.amount, 0));
    const netSalary = round2(totalEarnings - totalDeductions);

    return {
      summary: {
        grossSalary: round2(grossSalary),
        totalEarnings: round2(totalEarnings),
        totalDeductions: round2(totalDeductions),
        totalTax: round2(totalTax),
        netSalary: round2(netSalary),
        employerCost: round2(totalEmployerCost),
        currency: config.currency || "USD",
        payFrequency: freq,
      },
      earnings,
      employeeDeductions,
      employerContributions,
      taxBreakdown,
      annualProjection: {
        grossAnnual: round2(grossSalary * annualMultiplier),
        netAnnual: round2(netSalary * annualMultiplier),
        totalTaxAnnual: round2(totalTax * annualMultiplier),
        totalDeductionsAnnual: round2(totalDeductions * annualMultiplier),
      },
    };
  }

  /** Determine if stored salary components are country-appropriate or generic/mismatched */
  function needsComponentEnrichment(config: any): boolean {
    const stored: any[] = Array.isArray(config.salaryComponents) ? config.salaryComponents : [];
    const withPct = stored.filter((c: any) => c.name && typeof c.percentage === "number" && c.percentage > 0);
    if (withPct.length === 0) return true;

    const names = withPct.map((c: any) => (c.name as string).toLowerCase());
    const code = (config.countryCode || "").toUpperCase();

    // India-specific component names that should NOT appear in other countries
    const indiaSpecific = ["hra", "house rent allowance", "dearness allowance", " da ", "lta", "leave travel"];
    const hasIndiaSpecific = indiaSpecific.some(term => names.some(n => n.includes(term)));
    if (hasIndiaSpecific && code !== "IN") return true;

    // Require at least one recognisably country-appropriate component for the selected country
    const auTerms = ["ordinary time", "leave loading", "penalty", "award rate", "shift allowance"];
    const usTerms = ["federal", "fica", "401", "social security", "state tax"];
    const ukTerms = ["national insurance", "london weighting", "statutory sick"];
    const aeTerms = ["basic pay", "housing allowance", "transport allowance"];
    const sgTerms = ["aws", "annual wage supplement", "cpf"];

    const countryTermMap: Record<string, string[]> = {
      AU: auTerms, US: usTerms, GB: ukTerms, AE: aeTerms, SG: sgTerms,
    };
    const expectedTerms = countryTermMap[code];
    if (expectedTerms) {
      const hasCountryTerm = expectedTerms.some(term => names.some(n => n.includes(term)));
      if (!hasCountryTerm) return true;
    }

    return false;
  }

  /** Generate country-specific earning components from AI for salary calculation display */
  async function enrichSalaryComponents(config: any, openaiClient: any): Promise<any[]> {
    if (!needsComponentEnrichment(config)) return config.salaryComponents as any[];

    const enrichPrompt = `You are an expert payroll consultant. Return ONLY a JSON array of earning pay components for ${config.countryName} (${config.countryCode}).

REQUIREMENTS — include ALL four categories:
1. BASE EARNINGS: the primary ordinary-time component for ${config.countryName} (e.g. Australia: "Ordinary Time Earnings"; India: "Basic Salary"; USA: "Base Salary"; UAE: "Basic Pay"). This should be the largest single component (~50-60% of gross).
2. COUNTRY-SPECIFIC ALLOWANCES: at least 3 named allowances that are legally or commonly used in ${config.countryName} (examples — Australia: Shift Allowance, Meal Allowance, Tool Allowance, Remote Area Allowance; India: HRA, Dearness Allowance, LTA, City Compensatory Allowance; USA: Housing Allowance, Car Allowance, Cellphone Allowance; UAE: Housing Allowance, Transport Allowance, Children Education Allowance; UK: London Weighting, Car Allowance; Singapore: Transport Allowance, Handphone Allowance). Use REAL names from ${config.countryName} payroll practice.
3. VARIABLE / PERFORMANCE EARNINGS: include Overtime Pay (${config.countryName} name, ~7% of gross), Commission (~5%), Performance Bonus (~5%). Use ${config.countryName}-appropriate terminology (e.g. Australia uses "Overtime" under Fair Work Act, Singapore uses "Overtime Pay" under MOM rules).
4. STATUTORY EARNING COMPONENTS unique to ${config.countryName}: e.g. Australia → Leave Loading (17.5% of ordinary time ≈ 2% of gross, isStatutory:true); India → Statutory Bonus (8.33%, isStatutory:true); Singapore → Annual Wage Supplement (AWS, isStatutory:true); NZ → Holiday Pay Loading (8%); UK → nothing statutory in earnings.

Each item must be: {"name":"<country-appropriate name>","type":"earning|allowance|reimbursement","percentage":<positive number>,"isStatutory":false,"description":"<brief>","taxable":true|false}

Do NOT include components from other countries (e.g. do NOT include HRA or Dearness Allowance for Australia; do NOT include Leave Loading for India).
Base + fixed allowances should sum to ~100. Variable components add on top.
Return ONLY the JSON array, no markdown, no code blocks.`;

    const resp = await openaiClient.chat.completions.create({
      model: AI_STANDARD,
      messages: [{ role: "user", content: enrichPrompt }],
      max_tokens: 1500,
    });
    const raw = resp.choices[0]?.message?.content?.trim() || "[]";
    try {
      const cleaned = raw.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, "");
      const components = JSON.parse(cleaned);
      if (Array.isArray(components) && components.length > 0) return components;
    } catch { /* fall through */ }
    return config.salaryComponents as any[] || [];
  }

  app.post("/api/country-payroll/calculate-salary", requireAdmin, async (req, res) => {
    try {
      const { countryId, grossSalary, payFrequency } = req.body;
      if (!countryId || grossSalary === undefined || grossSalary === null) {
        return res.status(400).json({ message: "Country config ID and gross salary are required" });
      }
      const numericGross = Number(grossSalary);
      if (isNaN(numericGross) || numericGross <= 0) {
        return res.status(400).json({ message: "Gross salary must be a positive number" });
      }

      const config = await storage.getCountryPayrollConfig(countryId);
      if (!config) {
        return res.status(404).json({ message: "Country payroll config not found" });
      }

      const freq = payFrequency || config.payFrequency || "monthly";
      const openaiClient = getOpenAIClient();

      // Enrich sparse salary components with country-specific earning types
      const enrichedComponents = await enrichSalaryComponents(config, openaiClient);
      const enrichedConfig = { ...config, salaryComponents: enrichedComponents };

      // Primary: deterministic calculation from (potentially enriched) config data
      try {
        const result = computeSalaryDeterministic(enrichedConfig, numericGross, freq);
        return res.json(result);
      } catch (detErr: any) {
        // Fallback: AI-powered calculation if deterministic fails
      }

      const prompt = `You are an expert payroll calculator for ${config.countryName} (${config.countryCode}).
Calculate a complete salary breakdown for gross salary ${numericGross} ${config.currency} (${freq}).

Country-Specific Earning Components (MUST use these — they are specific to ${config.countryName}):
${JSON.stringify(enrichedComponents)}

Tax Structure: ${JSON.stringify(config.taxStructure)}
Deductions: ${JSON.stringify(config.deductions)}

Return earnings that reflect ${config.countryName}-specific pay components (base salary, named allowances, overtime, commission, bonuses, statutory components).
Return ONLY valid JSON (no markdown):
{"summary":{"grossSalary":0,"totalEarnings":0,"totalDeductions":0,"totalTax":0,"netSalary":0,"employerCost":0,"currency":"${config.currency}","payFrequency":"${freq}"},"earnings":[{"name":"","amount":0,"type":"","taxable":true}],"employeeDeductions":[{"name":"","amount":0,"type":""}],"employerContributions":[{"name":"","amount":0}],"taxBreakdown":[{"description":"","amount":0}],"annualProjection":{"grossAnnual":0,"netAnnual":0,"totalTaxAnnual":0,"totalDeductionsAnnual":0}}`;

      const response = await openaiClient.chat.completions.create({
        model: AI_STANDARD,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 2000,
        response_format: { type: "json_object" },
      });

      const content = response.choices[0]?.message?.content?.trim();
      if (!content) return res.status(500).json({ message: "AI returned empty response" });

      let parsed;
      try {
        const cleaned = content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, "");
        parsed = JSON.parse(cleaned);
      } catch {
        return res.status(500).json({ message: "Failed to parse AI calculation" });
      }

      if (!parsed.summary || typeof parsed.summary.netSalary !== "number") {
        return res.status(500).json({ message: "AI response missing required salary summary" });
      }
      if (!parsed.summary.currency) parsed.summary.currency = config.currency;
      if (!Array.isArray(parsed.earnings)) parsed.earnings = [];
      if (!Array.isArray(parsed.employeeDeductions)) parsed.employeeDeductions = [];
      if (!Array.isArray(parsed.taxBreakdown)) parsed.taxBreakdown = [];
      if (!Array.isArray(parsed.employerContributions)) parsed.employerContributions = [];

      res.json(parsed);
    } catch (error: any) {
      // Sanitize the error message — OpenAI API errors can carry large raw
      // response bodies with special/binary characters that flood the client UI.
      const raw: string = typeof error?.message === "string" ? error.message : String(error);
      const safe = raw.replace(/[^\x20-\x7E]/g, "").slice(0, 250).trim();
      const msg = safe.length > 10 ? safe : "Salary calculation failed. Please try again.";
      res.status(500).json({ message: msg });
    }
  });

  // --- Invoice Templates ---
  app.get("/api/invoice-templates", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const list = await storage.getInvoiceTemplates(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(list, page, limit));
  });

  app.post("/api/invoice-templates", requireAdmin, async (req, res) => {
    const parsed = insertInvoiceTemplateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const companyId = await getSessionCompanyId(req);
    const tmpl = await storage.createInvoiceTemplate({ ...parsed.data, ...(companyId ? { companyId } : {}) });
    res.status(201).json(tmpl);
  });

  app.patch("/api/invoice-templates/:id", requireAdmin, async (req, res) => {
    const parsed = insertInvoiceTemplateSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const tmpl = await storage.updateInvoiceTemplate(req.params.id, parsed.data);
    if (!tmpl) return res.status(404).json({ message: "Template not found" });
    res.json(tmpl);
  });

  app.delete("/api/invoice-templates/:id", requireAdmin, async (req, res) => {
    await storage.deleteInvoiceTemplate(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Invoices ---
  app.get("/api/invoices", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const list = await storage.getInvoices(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(list, page, limit));
  });

  app.get("/api/invoices/:id", requireAdmin, async (req, res) => {
    const inv = await storage.getInvoice(req.params.id);
    if (!inv) return res.status(404).json({ message: "Invoice not found" });
    res.json(inv);
  });

  app.post("/api/invoices", requireAdmin, async (req, res) => {
    const parsed = insertInvoiceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const inv = await storage.createInvoice(parsed.data);
    res.status(201).json(inv);
  });

  app.patch("/api/invoices/:id", requireAdmin, async (req, res) => {
    const parsed = insertInvoiceSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const inv = await storage.updateInvoice(req.params.id, parsed.data);
    if (!inv) return res.status(404).json({ message: "Invoice not found" });
    res.json(inv);
  });

  app.delete("/api/invoices/:id", requireAdmin, async (req, res) => {
    await storage.deleteInvoice(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Payment Methods ---
  app.get("/api/payment-methods", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const list = await storage.getPaymentMethods(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(list, page, limit));
  });

  app.post("/api/payment-methods", requireAdmin, async (req, res) => {
    const parsed = insertPaymentMethodSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const companyId = await getSessionCompanyId(req);
    const pm = await storage.createPaymentMethod({ ...parsed.data, ...(companyId ? { companyId } : {}) });
    res.status(201).json(pm);
  });

  app.patch("/api/payment-methods/:id", requireAdmin, async (req, res) => {
    const parsed = insertPaymentMethodSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const pm = await storage.updatePaymentMethod(req.params.id, parsed.data);
    if (!pm) return res.status(404).json({ message: "Payment method not found" });
    res.json(pm);
  });

  app.delete("/api/payment-methods/:id", requireAdmin, async (req, res) => {
    await storage.deletePaymentMethod(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Payment Gateway (not yet configured — replace with your provider) ---
  // These routes return a "not configured" response. When you're ready to add
  // a payment provider (e.g. Stripe, PayPal, Razorpay), implement them here.
  const PAYMENT_NOT_CONFIGURED = { message: "No payment gateway configured" };
  app.all(/^\/api\/payment-gateway\/.*$/, requireAdmin, (_req, res) => {
    res.status(503).json(PAYMENT_NOT_CONFIGURED);
  });

  // --- Observability ---
  app.get("/api/observability/stats", requireAdmin, async (_req, res) => {
    const [companiesList, platformUsersList, empsList, alertsList, invoicesList, paymentMethodsList] = await Promise.all([
      storage.getCompanies(),
      storage.getPlatformUsers(),
      storage.getEmployees(),
      storage.getPlatformAlerts(),
      storage.getInvoices(),
      storage.getPaymentMethods(),
    ]);

    const sessionCountResult = await pool.query("SELECT COUNT(*) as count FROM session WHERE expire > NOW()");
    const activeSessions = parseInt(sessionCountResult.rows[0]?.count || "0");
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const newCompanies = companiesList.filter(c => c.createdAt && new Date(c.createdAt) > thirtyDaysAgo).length;
    const newUsers = platformUsersList.filter(u => u.createdAt && new Date(u.createdAt) > thirtyDaysAgo).length;
    const activeUsers = platformUsersList.filter(u => u.status === "active").length;
    const activeCompanies = companiesList.filter(c => c.status === "active").length;
    const negativeCreditsCompanies = companiesList.filter(c => c.creditsBased && c.pauseBilling).length;
    const unresolvedAlerts = alertsList.filter(a => !a.isResolved);
    const totalRevenue = invoicesList.filter(i => i.status === "paid").reduce((sum, i) => sum + parseFloat(i.totalAmount || "0"), 0);
    const pendingInvoices = invoicesList.filter(i => i.status === "sent" || i.status === "draft").length;
    const overdueInvoices = invoicesList.filter(i => i.status === "sent" && new Date(i.dueDate) < now).length;

    const regionDistribution: Record<string, number> = {};
    companiesList.forEach(c => {
      const r = c.country || "Unknown";
      regionDistribution[r] = (regionDistribution[r] || 0) + 1;
    });

    const platformUsageByCountry: Record<string, { companies: number; users: number }> = {};
    companiesList.forEach(c => {
      const r = c.country || "Unknown";
      if (!platformUsageByCountry[r]) platformUsageByCountry[r] = { companies: 0, users: 0 };
      platformUsageByCountry[r].companies += 1;
    });
    platformUsersList.forEach(u => {
      const loc = u.location || "Unknown";
      if (!platformUsageByCountry[loc]) platformUsageByCountry[loc] = { companies: 0, users: 0 };
      platformUsageByCountry[loc].users += 1;
    });

    const uptime = {
      status: unresolvedAlerts.some(a => a.severity === "critical") ? "degraded" : "operational",
      uptimePercentage: unresolvedAlerts.some(a => a.severity === "critical") ? 98.5 : 99.99,
      lastIncident: unresolvedAlerts.length > 0 ? unresolvedAlerts[0].createdAt : null,
    };

    const modules = ["Core HR", "Payroll", "Recruitment", "Attendance", "Leave", "Invoicing", "Auth"];
    const moduleStatus = modules.map(m => {
      const alert = unresolvedAlerts.find(a => a.module === m);
      return {
        name: m,
        status: alert ? (alert.severity === "critical" ? "down" : "degraded") : "operational",
        alert: alert ? { id: alert.id, title: alert.title, severity: alert.severity } : null,
      };
    });

    res.json({
      uptime,
      activeSessions,
      totalCompanies: companiesList.length,
      activeCompanies,
      newCompanies,
      totalPlatformUsers: platformUsersList.length,
      activeUsers,
      newUsers,
      totalEmployees: empsList.length,
      negativeCreditsCompanies,
      activePaymentMethods: paymentMethodsList.filter(p => p.status === "active").length,
      totalRevenue,
      pendingInvoices,
      overdueInvoices,
      unresolvedAlerts: unresolvedAlerts.length,
      alerts: unresolvedAlerts.slice(0, 10).map(a => ({
        id: a.id, type: a.type, severity: a.severity, title: a.title,
        module: a.module, region: a.region, createdAt: a.createdAt,
      })),
      moduleStatus,
      regionDistribution,
      platformUsageByCountry,
    });
  });

  app.get("/api/observability/alerts", requireAdmin, async (_req, res) => {
    const alerts = await storage.getPlatformAlerts();
    res.json(alerts);
  });

  app.post("/api/observability/alerts", requireAdmin, async (req, res) => {
    const parsed = insertPlatformAlertSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const alert = await storage.createPlatformAlert(parsed.data);
    res.status(201).json(alert);
  });

  app.post("/api/observability/alerts/:id/resolve", requireAdmin, async (req, res) => {
    const alert = await storage.resolveAlert(req.params.id);
    if (!alert) return res.status(404).json({ message: "Alert not found" });
    res.json(alert);
  });

  // --- Helpdesk ---
  // Created on first use, so the server can start without OPENAI_API_KEY
  // (AI routes then fail with a clear error instead of the whole app crashing).
  let openaiInstance: OpenAI | undefined;
  const openai = new Proxy({} as OpenAI, {
    get: (_target, prop) => Reflect.get((openaiInstance ??= getOpenAIClient()), prop),
  });

  app.get("/api/helpdesk/tickets", requireAdmin, async (req, res) => {
    const { page, limit } = parsePagination(req);
    res.json(await storage.getHelpdeskTicketsPaginated(page, limit));
  });

  app.get("/api/helpdesk/stats", requireAdmin, async (_req, res) => {
    const tickets = await storage.getHelpdeskTickets();
    const now = new Date();
    const total = tickets.length;
    const open = tickets.filter(t => t.status === "open").length;
    const inProgress = tickets.filter(t => t.status === "in_progress").length;
    const resolved = tickets.filter(t => t.status === "resolved").length;
    const closed = tickets.filter(t => t.status === "closed").length;
    const escalated = tickets.filter(t => t.status === "escalated").length;
    const aiHandled = tickets.filter(t => t.isAiHandled).length;
    const needingAttention = tickets.filter(t => {
      if (t.status === "escalated") return true;
      if (t.priority === "critical" && t.status === "open") return true;
      if (t.priority === "high" && t.status === "open") {
        const created = new Date(t.createdAt!);
        const hoursSinceCreation = (now.getTime() - created.getTime()) / (1000 * 60 * 60);
        return hoursSinceCreation > 4;
      }
      return false;
    }).length;
    const avgResolutionTime = tickets.filter(t => t.resolvedAt && t.createdAt).reduce((sum, t) => {
      const created = new Date(t.createdAt!).getTime();
      const resolved = new Date(t.resolvedAt!).getTime();
      return sum + (resolved - created);
    }, 0) / (resolved || 1);
    const avgResolutionHours = Math.round(avgResolutionTime / (1000 * 60 * 60) * 10) / 10;

    const categoryBreakdown: Record<string, number> = {};
    tickets.forEach(t => { categoryBreakdown[t.category] = (categoryBreakdown[t.category] || 0) + 1; });

    const priorityBreakdown: Record<string, number> = {};
    tickets.forEach(t => { priorityBreakdown[t.priority] = (priorityBreakdown[t.priority] || 0) + 1; });

    const ratedTickets = tickets.filter(t => t.satisfactionRating !== null);
    const avgSatisfaction = ratedTickets.length > 0
      ? Math.round(ratedTickets.reduce((sum, t) => sum + (t.satisfactionRating || 0), 0) / ratedTickets.length * 10) / 10
      : null;

    res.json({
      total, open, inProgress, resolved, closed, escalated,
      aiHandled, needingAttention, avgResolutionHours,
      categoryBreakdown, priorityBreakdown, avgSatisfaction,
      aiHandledPercentage: total > 0 ? Math.round((aiHandled / total) * 100) : 0,
    });
  });

  app.get("/api/helpdesk/tickets/:id", requireAdmin, async (req, res) => {
    const ticket = await storage.getHelpdeskTicket(req.params.id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    const messages = await storage.getTicketMessages(req.params.id);
    res.json({ ...ticket, messages });
  });

  app.post("/api/helpdesk/tickets", requireAdmin, async (req, res) => {
    const ticketNumber = `HD-${Date.now().toString(36).toUpperCase()}`;
    const parsed = insertHelpdeskTicketSchema.safeParse({ ...req.body, ticketNumber });
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const ticket = await storage.createHelpdeskTicket(parsed.data);
    await storage.createTicketMessage({
      ticketId: ticket.id,
      senderType: "user",
      senderName: parsed.data.raisedBy,
      message: parsed.data.description,
      isAiResponse: false,
    });
    res.status(201).json(ticket);
  });

  app.patch("/api/helpdesk/tickets/:id", requireAdmin, async (req, res) => {
    const ticket = await storage.updateHelpdeskTicket(req.params.id, req.body);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    res.json(ticket);
  });

  app.post("/api/helpdesk/tickets/:id/status", requireAdmin, async (req, res) => {
    const { status } = req.body;
    if (!["open", "in_progress", "resolved", "closed", "escalated"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const ticket = await storage.updateTicketStatus(req.params.id, status);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    res.json(ticket);
  });

  app.delete("/api/helpdesk/tickets/:id", requireAdmin, async (req, res) => {
    await storage.deleteHelpdeskTicket(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.get("/api/helpdesk/tickets/:id/messages", requireAdmin, async (req, res) => {
    const messages = await storage.getTicketMessages(req.params.id);
    res.json(messages);
  });

  app.post("/api/helpdesk/tickets/:id/messages", requireAdmin, async (req, res) => {
    const { message, senderType, senderName } = req.body;
    if (!message) return res.status(400).json({ message: "Message required" });
    const msg = await storage.createTicketMessage({
      ticketId: req.params.id,
      senderType: senderType || "admin",
      senderName: senderName || "Admin",
      message,
      isAiResponse: false,
    });
    res.status(201).json(msg);
  });

  app.post("/api/helpdesk/tickets/:id/ai-respond", requireAdmin, async (req, res) => {
    const ticket = await storage.getHelpdeskTicket(req.params.id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    const messages = await storage.getTicketMessages(req.params.id);
    const conversationHistory = messages.map(m => ({
      role: (m.senderType === "user" ? "user" : "assistant") as "user" | "assistant",
      content: m.message,
    }));

    try {
      const completion = await openai.chat.completions.create({
        model: AI_STANDARD,
        max_completion_tokens: 8192,
        messages: [
          {
            role: "system",
            content: `You are an AI helpdesk agent for Zyphos, an AI-powered business platform. You help resolve support tickets related to business operations, people management, payroll, leave, attendance, recruitment, and platform usage.

Guidelines:
- Be professional, helpful, and concise
- Provide actionable solutions when possible
- If the issue requires human intervention (e.g., billing disputes, account access issues, data corrections), clearly state that and recommend escalating to a human agent
- Reference relevant platform features and settings when applicable
- Categories include: general, technical, billing, account, payroll, leave, attendance, recruitment, onboarding, compliance
- Never share sensitive information or make promises about refunds/credits
- If you can fully resolve the query, end with "This ticket can be marked as resolved."
- If you cannot resolve it, suggest escalation

Ticket Details:
- Subject: ${ticket.subject}
- Category: ${ticket.category}
- Priority: ${ticket.priority}
- Raised by: ${ticket.raisedBy}`,
          },
          ...conversationHistory,
        ],
      });

      const aiResponse = completion.choices[0]?.message?.content || "I apologize, but I was unable to generate a response. Please escalate this ticket to a human agent.";

      const aiMsg = await storage.createTicketMessage({
        ticketId: req.params.id,
        senderType: "ai_agent",
        senderName: "AI Assistant",
        message: aiResponse,
        isAiResponse: true,
      });

      await storage.updateHelpdeskTicket(req.params.id, { isAiHandled: true });

      if (aiResponse.includes("This ticket can be marked as resolved.")) {
        await storage.updateTicketStatus(req.params.id, "resolved");
      } else if (ticket.status === "open") {
        await storage.updateTicketStatus(req.params.id, "in_progress");
      }

      res.json(aiMsg);
    } catch (error: any) {
      res.status(500).json({ message: "AI response failed" });
    }
  });

  // --- Page Sections ---
  app.get("/api/page-sections", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const sections = await storage.getPageSections(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(sections, page, limit));
  });

  app.post("/api/page-sections", requireAdmin, async (req, res) => {
    const parsed = insertPageSectionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const companyId = await getSessionCompanyId(req);
    const section = await storage.createPageSection({ ...parsed.data, ...(companyId ? { companyId } : {}) });
    res.status(201).json(section);
  });

  app.patch("/api/page-sections/:id", requireAdmin, async (req, res) => {
    const section = await storage.updatePageSection(req.params.id, req.body);
    if (!section) return res.status(404).json({ message: "Section not found" });
    res.json(section);
  });

  app.delete("/api/page-sections/:id", requireAdmin, async (req, res) => {
    await storage.deletePageSection(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.post("/api/page-sections/:id/assign-pages", requireAdmin, async (req, res) => {
    const { pageIds } = req.body;
    if (!Array.isArray(pageIds)) return res.status(400).json({ message: "pageIds must be an array" });
    const sectionId = req.params.id;
    const section = await storage.getPageSection(sectionId);
    if (!section) return res.status(404).json({ message: "Section not found" });
    const allPages = await storage.getCustomPages();
    for (const page of allPages) {
      if (pageIds.includes(page.id) && (page as any).sectionId !== sectionId) {
        await storage.updateCustomPage(page.id, { sectionId } as any);
      } else if (!pageIds.includes(page.id) && (page as any).sectionId === sectionId) {
        await storage.updateCustomPage(page.id, { sectionId: null } as any);
      }
    }
    res.json({ message: "Pages assigned" });
  });

  // --- Pay Components (for field mapping dropdowns) ---
  app.get("/api/pay-components", requireAdmin, async (req, res) => {
    const companyId = getSessionCompanyId(req);
    if (!companyId) return res.json([]);
    const allPages = await storage.getCustomPages();
    const payStructurePages = allPages.filter(p =>
      (p.name || "").toLowerCase().includes("pay structure") ||
      (p.slug || "").toLowerCase().includes("pay-struct")
    );
    if (!payStructurePages.length) return res.json([]);
    const componentNames: string[] = [];
    for (const page of payStructurePages) {
      const sectionDataRows = await storage.getPageSectionData(page.id);
      for (const sdr of sectionDataRows) {
        if (!["pay-components-listing", "listing-section"].includes(sdr.sectionId)) continue;
        if ((sdr as any).companyId && (sdr as any).companyId !== companyId) continue;
        const rows = (sdr.data as any[]) || [];
        for (const row of rows) {
          const name = row.Component_name || row["Pay Component Name"] || row.name || "";
          if (name && !componentNames.includes(name)) componentNames.push(name);
        }
      }
    }
    res.json(componentNames);
  });

  // --- Custom Pages ---
  app.get("/api/custom-pages", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const pages = await storage.getCustomPages(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(pages, page, limit));
  });

  app.get("/api/custom-pages/published", requireAdmin, async (req, res) => {
    // Super-admins / admin users: return all published pages scoped to their company (or all if null)
    const superAdmin = req.session.userId ? await storage.getUser(req.session.userId) : null;
    if (superAdmin) {
      const companyId = await getSessionCompanyId(req);
      const pages = await storage.getPublishedCustomPages(companyId);
      return res.json(pages);
    }

    // Platform users: return company-owned pages + global pages they have access to via mappings
    const platformUser = req.session.userId ? await storage.getPlatformUser(req.session.userId) : null;
    if (!platformUser || !platformUser.companyId) return res.json([]);

    const companyOwnedPages = await storage.getPublishedCustomPages(platformUser.companyId);
    // Pages of platform Custom Apps installed in the user's company and given to them.
    const appCompanyId = await getSessionCompanyId(req);
    const installedAppPages: any[] = [];
    if (appCompanyId) {
      const installed = await pool.query(`SELECT app_id FROM app_installs WHERE company_id = $1`, [appCompanyId]).then(r => r.rows).catch(() => []);
      const admin = installed.length > 0 && await isCompanyAdmin(platformUser.id);
      const grants = installed.length > 0 && !admin ? await grantsFor(platformUser.id, appCompanyId) : null;
      for (const { app_id } of installed) {
        const appRow = await storage.getCustomApp(app_id);
        if (!appRow || appRow.companyId === platformUser.companyId || appRow.companyId === appCompanyId) continue; // own apps' pages are listed above
        const g = grants?.get(app_id);
        if (grants && !g) continue;
        const roleIds = await pagesForAppRoles(platformUser.id, appCompanyId, app_id, admin, appRow.pageIds ?? []);
        for (const id of roleIds) {
          if (g && g.pageIds !== "all" && !g.pageIds.has(id)) continue;
          const pg = await storage.getCustomPage(id);
          if (pg && pg.publishStatus === "published") installedAppPages.push(pg);
        }
      }
    }
    const userRoleRows = await db.select().from(userRoles).where(eq(userRoles.userId, platformUser.id));
    const userRoleIds = userRoleRows.map((r: any) => r.roleId);
    const pageMappings = await storage.getResourceAccessMappingsByType(platformUser.companyId, "page");
    const allGlobalPublished = await storage.getPublishedCustomPages();
    const globalPages = allGlobalPublished.filter((p: any) => !p.companyId);
    const subscribedGlobalPages = globalPages.filter((page: any) => {
      const mappingsForPage = pageMappings.filter((m: any) => m.resourceId === page.id);
      if (mappingsForPage.length === 0) return false;
      return mappingsForPage.some((m: any) =>
        (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
        (m.targetType === "user" && m.targetId === platformUser.id)
      );
    });

    const seen = new Set<string>();
    const result = [...companyOwnedPages, ...subscribedGlobalPages, ...installedAppPages].filter((p: any) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    res.json(result);
  });

  app.get("/api/my-pages", async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
    const superAdmin = await storage.getUser(req.session.userId);
    if (superAdmin) return res.json([]);
    const platformUser = await storage.getPlatformUser(req.session.userId);
    if (!platformUser || !platformUser.companyId) return res.json([]);

    // Resolve user's role IDs
    const userRoleRows = await db.select().from(userRoles).where(eq(userRoles.userId, platformUser.id));
    const userRoleIds = userRoleRows.map((r: any) => r.roleId);

    // ── Administrator check (runs first — admins always see all company pages) ──
    // Admin = has roles/access-control permissions OR holds the "Administrator" role
    const [userPerms, adminRoleRows] = await Promise.all([
      getPlatformUserPermissions(platformUser.id),
      userRoleIds.length > 0
        ? db.select({ id: roles.id }).from(roles)
            .where(and(inArray(roles.id, userRoleIds), eq(roles.name, "Administrator")))
            .limit(1)
        : Promise.resolve([]),
    ]);
    const isPlatformAdmin =
      userPerms.some((p: string) => p.startsWith("roles:") || p.startsWith("access-control:")) ||
      (adminRoleRows as any[]).length > 0;

    if (isPlatformAdmin) {
      return res.json(await storage.getPublishedCustomPages(platformUser.companyId));
    }

    // ── Non-admin: apply section-level + page-level access control ──
    const [sectionMappings, pageMappings] = await Promise.all([
      storage.getResourceAccessMappingsByType(platformUser.companyId, "section"),
      storage.getResourceAccessMappingsByType(platformUser.companyId, "page"),
    ]);
    const allCompanyPages = await storage.getPublishedCustomPages(platformUser.companyId);
    let companyOwnedPages: any[];

    if (sectionMappings.length === 0) {
      // No section-level access control — only show pages with explicit user/role mappings
      companyOwnedPages = allCompanyPages.filter((p: any) => {
        const pageMapEntries = pageMappings.filter((m: any) => m.resourceId === p.id);
        if (pageMapEntries.length === 0) return false;
        return pageMapEntries.some((m: any) =>
          (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
          (m.targetType === "user" && m.targetId === platformUser.id)
        );
      });
    } else {
      // Section access control active — compute which sections this user may access
      const allowedSectionIds = new Set(
        sectionMappings
          .filter((m: any) =>
            (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
            (m.targetType === "user" && m.targetId === platformUser.id)
          )
          .map((m: any) => m.resourceId)
      );
      companyOwnedPages = allCompanyPages.filter((p: any) => {
        if (p.sectionId) return allowedSectionIds.has(p.sectionId);
        const pageMapEntries = pageMappings.filter((m: any) => m.resourceId === p.id);
        if (pageMapEntries.length === 0) return false;
        return pageMapEntries.some((m: any) =>
          (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
          (m.targetType === "user" && m.targetId === platformUser.id)
        );
      });
    }

    // ── Global super-admin pages (companyId=null) subscribed for this company ──
    const allGlobalPublished = await storage.getPublishedCustomPages();
    const globalPages = allGlobalPublished.filter((p: any) => !p.companyId);
    const subscribedGlobalPages = globalPages.filter((page: any) => {
      const mappingsForPage = pageMappings.filter((m: any) => m.resourceId === page.id);
      if (mappingsForPage.length === 0) return false;
      return mappingsForPage.some((m: any) =>
        (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
        (m.targetType === "user" && m.targetId === platformUser.id)
      );
    });

    const seen = new Set<string>();
    const result = [...companyOwnedPages, ...subscribedGlobalPages].filter((p: any) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    res.json(result);
  });

  app.get("/api/my-sections", async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ message: "Unauthorized" });
    const superAdmin = await storage.getUser(req.session.userId);
    if (superAdmin) return res.json([]);
    const platformUser = await storage.getPlatformUser(req.session.userId);
    if (!platformUser || !platformUser.companyId) return res.json([]);

    // Resolve user's role IDs
    const userRoleRows = await db.select().from(userRoles).where(eq(userRoles.userId, platformUser.id));
    const userRoleIds = userRoleRows.map((r: any) => r.roleId);

    // ── Administrator check (runs first — admins always see all company sections) ──
    const [userPerms, adminRoleRows] = await Promise.all([
      getPlatformUserPermissions(platformUser.id),
      userRoleIds.length > 0
        ? db.select({ id: roles.id }).from(roles)
            .where(and(inArray(roles.id, userRoleIds), eq(roles.name, "Administrator")))
            .limit(1)
        : Promise.resolve([]),
    ]);
    const isPlatformAdmin =
      userPerms.some((p: string) => p.startsWith("roles:") || p.startsWith("access-control:")) ||
      (adminRoleRows as any[]).length > 0;

    if (isPlatformAdmin) {
      return res.json(await storage.getPageSections(platformUser.companyId));
    }

    // ── Non-admin: apply section-level + page-level access control ─────
    const [sectionMappings, pageMappings] = await Promise.all([
      storage.getResourceAccessMappingsByType(platformUser.companyId, "section"),
      storage.getResourceAccessMappingsByType(platformUser.companyId, "page"),
    ]);
    const allCompanyPagesForSections = await storage.getPublishedCustomPages(platformUser.companyId);
    let companyOwnedPages: any[];

    if (sectionMappings.length === 0) {
      companyOwnedPages = allCompanyPagesForSections.filter((p: any) => {
        const pageMapEntries = pageMappings.filter((m: any) => m.resourceId === p.id);
        if (pageMapEntries.length === 0) return false;
        return pageMapEntries.some((m: any) =>
          (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
          (m.targetType === "user" && m.targetId === platformUser.id)
        );
      });
    } else {
      const allowedSectionIds = new Set(
        sectionMappings
          .filter((m: any) =>
            (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
            (m.targetType === "user" && m.targetId === platformUser.id)
          )
          .map((m: any) => m.resourceId)
      );
      companyOwnedPages = allCompanyPagesForSections.filter((p: any) => {
        if (p.sectionId) return allowedSectionIds.has(p.sectionId);
        const pageMapEntries = pageMappings.filter((m: any) => m.resourceId === p.id);
        if (pageMapEntries.length === 0) return false;
        return pageMapEntries.some((m: any) =>
          (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
          (m.targetType === "user" && m.targetId === platformUser.id)
        );
      });
    }

    // ── Global pages ──────────────────────────────────────────────────────
    // pageMappings already fetched above
    const allGlobalPublished = await storage.getPublishedCustomPages();
    const globalPages = allGlobalPublished.filter((p: any) => !p.companyId);
    const subscribedGlobalPages = globalPages.filter((page: any) => {
      const mappingsForPage = pageMappings.filter((m: any) => m.resourceId === page.id);
      if (mappingsForPage.length === 0) return false;
      return mappingsForPage.some((m: any) =>
        (m.targetType === "role" && userRoleIds.includes(m.targetId)) ||
        (m.targetType === "user" && m.targetId === platformUser.id)
      );
    });

    const visiblePages = [...companyOwnedPages, ...subscribedGlobalPages];
    const visibleSectionIds = new Set(visiblePages.map((p: any) => p.sectionId).filter(Boolean));

    // Company sections + global sections that contain visible pages
    const companySections = await storage.getPageSections(platformUser.companyId);
    const allGlobalSections = await storage.getPageSections();
    const globalSections = allGlobalSections.filter((s: any) => !s.companyId && visibleSectionIds.has(s.id));

    const seen = new Set<string>();
    const result = [...companySections, ...globalSections].filter((s: any) => {
      if (seen.has(s.id)) return false;
      seen.add(s.id);
      return visibleSectionIds.has(s.id);
    });
    res.json(result);
  });

  app.get("/api/custom-pages/:id", requireAdmin, async (req, res) => {
    const page = await storage.getCustomPage(req.params.id);
    if (!page) return res.status(404).json({ message: "Page not found" });
    res.json(page);
  });

  app.post("/api/custom-pages", requireAdmin, async (req, res) => {
    const parsed = insertCustomPageSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
    try {
      const companyId = await getSessionCompanyId(req);
      const page = await storage.createCustomPage({ ...parsed.data, ...(companyId ? { companyId } : {}) });
      res.json(page);
    } catch (error: any) {
      if (error.message?.includes("unique") || error.code === "23505") {
        return res.status(409).json({ message: "A page with this slug already exists" });
      }
      throw error;
    }
  });

  app.patch("/api/custom-pages/:id", requireAdmin, blockStudioPageEdit, async (req, res) => {
    const parsed = insertCustomPageSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const page = await storage.updateCustomPage(req.params.id, parsed.data);
    if (!page) return res.status(404).json({ message: "Page not found" });
    res.json(page);
  });

  app.delete("/api/custom-pages/:id", requireAdmin, blockStudioPageEdit, async (req, res) => {
    await storage.deleteCustomPage(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.post("/api/custom-pages/:id/publish", requireAdmin, async (req, res) => {
    const page = await storage.updateCustomPage(req.params.id, { publishStatus: "published" } as any);
    if (!page) return res.status(404).json({ message: "Page not found" });
    res.json(page);
  });

  app.post("/api/custom-pages/:id/unpublish", requireAdmin, async (req, res) => {
    const page = await storage.updateCustomPage(req.params.id, { publishStatus: "draft" } as any);
    if (!page) return res.status(404).json({ message: "Page not found" });
    res.json(page);
  });

  // Auto-bind: generate missing eventBindings for a page based on its app's agents
  app.post("/api/custom-pages/:id/auto-bind", requireAdmin, blockStudioPageEdit, async (req, res) => {
    try {
      const page = await storage.getCustomPage(req.params.id);
      if (!page) return res.status(404).json({ message: "Page not found" });

      const allAgents = await storage.getAiAgents();

      // Strategy 1: find by pageIds across ALL companies
      const allApps = await storage.getCustomApps(null);
      let ownerApp = allApps.find((a: any) => (a.pageIds ?? []).includes(page.id));

      // Strategy 2: match by slug prefix (page slug starts with app slug)
      if (!ownerApp) {
        ownerApp = allApps.find((a: any) =>
          a.slug && page.slug && page.slug.startsWith(a.slug)
        );
      }

      let appAgentRecords: any[] = [];
      if (ownerApp && (ownerApp.agentIds ?? []).length > 0) {
        // Use agents belonging to this specific app
        appAgentRecords = allAgents.filter((a: any) => (ownerApp.agentIds ?? []).includes(a.id));
      } else {
        // Strategy 3: fall back to agents whose module matches the app slug or page slug prefix
        const slugBase = (page.slug || "").split("-").slice(0, 4).join("-");
        appAgentRecords = allAgents.filter((a: any) =>
          (a.module && slugBase && (a.module === slugBase || slugBase.startsWith(a.module) || a.module.startsWith(slugBase)))
        );
      }

      const appAgents = appAgentRecords.map((a: any) => ({
        id: a.id,
        name: a.name,
        description: a.description || "",
      }));

      const newBindings = normalizePageEventBindings(
        page.content,
        (page.eventBindings as any[]) || [],
        appAgents
      );

      const added = newBindings.length - ((page.eventBindings as any[]) || []).length;
      const updated = await storage.updateCustomPage(page.id, { eventBindings: newBindings } as any);
      res.json({ page: updated, added, total: newBindings.length, agents: appAgents });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  // Helper: parse a Figma URL into { fileKey, nodeId? }
  function parseFigmaUrl(url: string): { fileKey: string; nodeId?: string } | null {
    try {
      const u = new URL(url);
      // Matches /design/<key>/... or /file/<key>/...
      const m = u.pathname.match(/\/(?:design|file)\/([a-zA-Z0-9_-]+)/);
      if (!m) return null;
      const fileKey = m[1];
      const nodeId = u.searchParams.get("node-id") || undefined;
      return { fileKey, nodeId: nodeId ? nodeId.replace(/-/g, ":") : undefined };
    } catch {
      return null;
    }
  }

  // Helper: condense a Figma node tree into a compact text summary for the LLM
  function summariseFigmaNode(node: any, depth = 0): string {
    if (!node) return "";
    const indent = "  ".repeat(depth);
    const type = node.type || "NODE";
    const name = node.name || "";
    let line = `${indent}[${type}] ${name}`;

    if (node.characters) line += ` — "${node.characters}"`;
    if (node.style?.fontSize) line += ` (font:${node.style.fontSize}px)`;
    if (node.fills?.length) {
      const fill = node.fills[0];
      if (fill?.type === "SOLID" && fill.color) {
        const { r, g, b } = fill.color;
        line += ` fill:#${Math.round(r*255).toString(16).padStart(2,"0")}${Math.round(g*255).toString(16).padStart(2,"0")}${Math.round(b*255).toString(16).padStart(2,"0")}`;
      }
    }
    const lines = [line];
    const children: any[] = node.children || [];
    // Limit depth and breadth to keep token count manageable
    if (depth < 5) {
      for (const child of children.slice(0, 30)) {
        lines.push(summariseFigmaNode(child, depth + 1));
      }
    }
    return lines.filter(Boolean).join("\n");
  }

  app.post("/api/custom-pages/generate", requireAdmin, aiApiLimiter, async (req, res) => {
    const { prompt, pageType, imageBase64, figmaUrl } = req.body;
    if (!prompt && !imageBase64 && !figmaUrl) return res.status(400).json({ message: "Prompt, image, or Figma URL is required" });

    try {
      const allAgents = await storage.getAiAgents();
      const allWorkflows = await storage.getAiWorkflows();

      const openai = getOpenAIClient();

      // ── Figma → rendered PNG → base64 (feeds straight into the vision flow) ──
      let figmaContext = "";
      let figmaImageBase64: string | null = null;
      if (figmaUrl) {
        const parsed = parseFigmaUrl(figmaUrl);
        if (!parsed) {
          return res.status(400).json({ message: "Invalid Figma URL. Please paste the full URL from figma.com (e.g. https://www.figma.com/design/...)." });
        }
        const figmaToken = process.env.FIGMA_ACCESS_TOKEN;
        if (!figmaToken) {
          return res.status(500).json({ message: "Figma integration is not configured. Please add your FIGMA_ACCESS_TOKEN secret." });
        }
        try {
          let nodeId = parsed.nodeId;

          // If no specific node-id, discover the first FRAME on the first page
          if (!nodeId) {
            const fileRes = await fetch(`https://api.figma.com/v1/files/${parsed.fileKey}?depth=2`, {
              headers: { "X-Figma-Token": figmaToken },
            });
            if (!fileRes.ok) {
              const errText = await fileRes.text();
              if (fileRes.status === 403) return res.status(400).json({ message: "Could not access this Figma file. Make sure the file is set to 'Anyone with the link can view' and your token has read access." });
              return res.status(400).json({ message: `Figma API error ${fileRes.status}: ${errText.slice(0, 200)}` });
            }
            const fileData = await fileRes.json();
            const firstPage = fileData.document?.children?.[0];
            const firstFrame = firstPage?.children?.find((n: any) => n.type === "FRAME" || n.type === "COMPONENT" || n.type === "SECTION");
            if (firstFrame) {
              nodeId = firstFrame.id; // e.g. "1:2"
              console.log(`[page-gen] Auto-selected node: ${firstFrame.name} (${nodeId})`);
            } else {
              // Fall back to the first page node itself
              nodeId = firstPage?.id;
            }
          }

          if (!nodeId) {
            return res.status(400).json({ message: "Could not find a frame in this Figma file. Please add ?node-id=... to the URL to specify a frame." });
          }

          // Render the node as PNG via Figma Images API
          const imgApiUrl = `https://api.figma.com/v1/images/${parsed.fileKey}?ids=${encodeURIComponent(nodeId)}&format=png&scale=2`;
          const imgRes = await fetch(imgApiUrl, { headers: { "X-Figma-Token": figmaToken } });
          if (!imgRes.ok) {
            return res.status(400).json({ message: `Figma could not render this frame (${imgRes.status}). Try specifying a different node-id in the URL.` });
          }
          const imgData = await imgRes.json();
          const pngUrl = imgData.images?.[nodeId] || Object.values(imgData.images || {})[0] as string;
          if (!pngUrl) {
            return res.status(400).json({ message: "Figma returned no rendered image for this frame. Please check the URL." });
          }

          // Download the PNG and convert to base64 for GPT-4o vision
          const pngRes = await fetch(pngUrl);
          if (!pngRes.ok) throw new Error(`PNG download failed: ${pngRes.status}`);
          const pngBuffer = await pngRes.arrayBuffer();
          figmaImageBase64 = `data:image/png;base64,${Buffer.from(pngBuffer).toString("base64")}`;
          console.log(`[page-gen] Figma rendered PNG: ${(pngBuffer.byteLength / 1024).toFixed(0)} KB → feeding to GPT-4o vision`);

        } catch (fetchErr: any) {
          console.error("[page-gen] Figma fetch exception:", fetchErr.message);
          return res.status(500).json({ message: `Failed to fetch the Figma design: ${fetchErr.message}` });
        }
      }
      // ─────────────────────────────────────────────────────────────────────────

      // The effective image is the uploaded screenshot OR the Figma-rendered PNG
      const effectiveImage = imageBase64 || figmaImageBase64;

      const systemContent = `You are an expert UI/UX designer replicating business application interfaces with pixel-perfect fidelity, equivalent to UX Pilot quality.
${effectiveImage ? `
=== IMAGE ANALYSIS PHASE (do this mentally before generating JSON) ===
Before generating any JSON, carefully analyse EVERY visual element in the provided screenshot:

1. OVERALL LAYOUT: How many distinct areas/panels? Is there a main content area on the left and a sidebar/panel on the right? Which sections span full width vs. share a row?
2. RECORD LISTS: If you see rows of records (employees, requests, orders) where each row has an avatar/initials circle, a name, a role/subtitle, and 2-4 labeled columns (e.g. "Requested Week", "Total Working Hours", "Submitted on") — this is a LIST section. Note EVERY row visible (name, initials, subtitle, and all labeled column values).
3. FILTER BARS: Any dropdown filters above a list (e.g. "Show by Employees: Direct Reportees", "Direct Reportees: All") — capture as list "filters" array.
4. KPI / STAT CARDS: For each card note the EXACT number shown, the exact label text, the background pastel color, and any icon visible.
5. CHARTS: For each chart note: chart type (bar/line/pie/area/grouped-bar), EXACT axis labels, EXACT legend items with colors, and approximate data values.
6. RIGHT PANEL / SIDEBAR: Any stats, charts, or widgets in a narrower right-side column — these become spanFull:false sections paired with the main list/content.
7. COLOR PALETTE: Map each KPI card background to its color name: light blue→blue, peach/tan→amber, light pink/salmon→pink, light purple/lavender→purple, light green→green, light teal→cyan.
8. SECTION HEADINGS & ACTIONS: Note all titles, subtitles, and buttons exactly as shown.

=== JSON GENERATION PHASE ===
Now generate the JSON that captures 100% of the above analysis.
` : ""}
Generate a page definition as a JSON object matching this schema EXACTLY:

ROOT FIELDS:
- "name": string - page title matching the screenshot or prompt
- "slug": string - URL slug (lowercase-hyphens)
- "description": string - brief description
- "pageType": "${pageType || 'interface'}"
- "menuSection": one of "Main"|"Administration"|"Finance"|"Support"|"Operations"|"Configuration"
- "menuIcon": lucide-react icon name

CONTENT OBJECT ("content"):
- "layout": "single-column" | "two-column" | "dashboard-grid" | "table-report"
  * Use "dashboard-grid" for any dashboard with KPI cards + charts + secondary stats
  * Use "single-column" for command-centre/monitoring pages
  * Use "two-column" for form-heavy pages
- "title": page heading
- "subtitle": page subheading
- "sections": array of section objects

SECTION OBJECT FIELDS:
- "id": unique kebab-case ID
- "type": "form" | "table" | "list" | "cards" | "stats" | "chart" | "text" | "actions"
  * USE "list" for any scrollable list of records (employees, requests, orders, etc.) where each row has: avatar/initials, name, role/subtitle, and 2-4 labeled metadata columns
  * USE "table" only for plain data grids with many columns and no avatars
  * USE "cards" / "stats" for KPI tiles, metric boxes, or monitoring panels
- "title": section heading
- "spanFull": boolean - CRITICAL for dashboard-grid layout:
  * true = section spans the FULL WIDTH (use for KPI stat rows, full-width filter bars)
  * false = section shares the row with adjacent sections (use for list + sidebar pattern, or chart + side panel pairs)
- "columns": number (1-4) for cards/stats inner grid columns
  * Match EXACTLY the number of columns visible in the screenshot
  * Use 4 for a row of 4 equal KPI cards, 3 for 3, 2 for side-by-side, etc.

STATS/CARDS ITEMS ("items" array — for type "stats" or "cards"):
Each item:
- "id": string
- "title": string - EXACT label text from screenshot
- "value": string - EXACT number/text shown (e.g. "580", "28", "32")
- "icon": lucide icon name matching the concept (Users, UserPlus, UserMinus, Briefcase, Calendar, DollarSign, TrendingUp, Heart, Star, Award, BarChart3, Activity, Clock, CheckCircle, AlertTriangle)
- "color": tailwind color matching the card background: "blue"|"amber"|"pink"|"purple"|"green"|"cyan"|"orange"|"indigo"|"emerald"|"red"
- For simple KPI cards: omit status/badge/description/agent fields
- For rich monitoring cards: include "subtitle", "value" (status text), "description", "status" ("success"|"in-progress"|"warning"|"error"), "badge", "agent"

CHART SECTIONS (type "chart") — CRITICAL FIELDS:
- "chartType": "bar" | "grouped-bar" | "line" | "area" | "pie" | "bar-horizontal"
  * Use "pie" for donut/pie charts (Hours by Team, category breakdowns)
  * Use "bar-horizontal" for horizontal bar charts (Hours by Project, ranked lists)
  * Use "bar" or "grouped-bar" for vertical bar charts
  * Use "line" or "area" for time-series trends

BAR / LINE / AREA charts — "chartData":
  - "labels": array of strings — EXACT x-axis labels (time labels, categories)
  - "datasets": array of series objects:
    - "label": EXACT legend label text
    - "color": hex color (e.g. "#93c5fd" blue, "#fca5a5" pink, "#86efac" green, "#c4b5fd" purple, "#fdba74" orange)
    - "data": array of numbers, one per label

PIE / DONUT charts — "chartData":
  - "labels": array of slice name strings (e.g. ["Development Team","Production Team","Quality Control Team"])
  - "datasets": array with ONE object: { "label": chart title, "data": [number per slice], "colors": [hex per slice] }
  - Example: { "labels":["Dev","Prod","QC"], "datasets":[{"label":"Hours","data":[15,15,8],"colors":["#c4b5fd","#93c5fd","#fca5a5"]}] }
  - "centerLabel": optional string shown in center of donut (e.g. "38 HOURS")

HORIZONTAL BAR charts (chartType "bar-horizontal") — "chartData":
  - "labels": array of strings — EXACT y-axis category names (project names, employee names, etc.)
  - "datasets": array with ONE object: { "label": legend text, "data": [bar length per label], "color": hex }
  - Example: { "labels":["EcoHive Server","Mind Made Design","KRK Website Revamp","ERP Website","Project Titan"], "datasets":[{"label":"Hours","data":[88,40,75,8,100],"color":"#1e3a5f"}] }

LIST SECTION (type "list") — for record rows with avatars:
- "filters": optional array of dropdown filters shown above the list: { "id", "label", "defaultValue" }
- "items": array of record rows. Each item:
  - "id": string
  - "name": string — person/entity name (EXACT text from screenshot)
  - "initials": string — 2-letter avatar initials (e.g. "AS", "AK")
  - "subtitle": string — role, type, or secondary label (e.g. "Jr. Frontend Developer")
  - "meta": array of { "label": string, "value": string } — EXACT labeled columns visible in each row
    * Example for timesheet: [{"label":"Requested Week","value":"29 Jul - 03 Aug 2024"},{"label":"Total Working Hours","value":"42hrs 35min"},{"label":"Submitted on","value":"03 Aug 2024"}]
    * Include ALL labeled columns visible in the row — do not omit any

FORM FIELDS (for type "form" or "table"):
- "fields": array of { "id", "label", "type": "text"|"email"|"number"|"select"|"date"|"textarea"|"checkbox"|"file", "placeholder", "required", "options": [{value,label}], "conditionalOn": {fieldId,value} }

ACTIONS (for any section type):
- "actions": array of { "id", "label", "variant": "default"|"outline"|"destructive"|"secondary", "icon" }

LAYOUT RULES FOR DASHBOARD-GRID:
- Sections with "spanFull": true will span the full width
- Sections with "spanFull": false sit side-by-side in a 2-column grid
- Example A — dashboard with KPIs + chart + sidebar stats:
  1. { type: "stats", spanFull: true, columns: 4, items: [4 KPI cards] }
  2. { type: "chart", spanFull: false, chartType: "grouped-bar", chartData: {...} }
  3. { type: "stats", spanFull: false, columns: 1, title: "Gender Ratio", items: [...] }
- Example B — list page with filter bar + employee rows + right sidebar:
  1. { type: "actions", spanFull: true, title: "Timesheet Requests", actions: [{label:"Request History"}] }
  2. { type: "list", spanFull: false, title: "Employee List", filters: [...], items: [7 employee rows with name+initials+subtitle+meta] }
  3. { type: "chart", spanFull: false, title: "Hours by Team", chartType: "pie", chartData: {...} }

DESIGN RULES:
- For list pages (rows of people/records + optional right sidebar): use "dashboard-grid" with the list section spanFull:false and sidebar section(s) spanFull:false
- For command-centre pages: use "single-column", group cards in ONE "cards" section with 2 columns
- For dashboards: use "dashboard-grid" with spanFull to control layout
- Always extract EXACT numbers, names, labels, and colors — no placeholder values
- List items MUST include ALL visible rows (include every person/record shown in the screenshot)
- Chart datasets MUST reflect the actual number of series visible in the legend

Available AI Agents: ${JSON.stringify(allAgents.map(a => ({ id: a.id, name: a.name, module: a.module })))}
Available Workflows: ${JSON.stringify(allWorkflows.map(w => ({ id: w.id, name: w.name })))}

"eventBindings": array of { "elementId", "eventType": "click"|"validate"|"submit"|"change", "targetType": "agent"|"orchestrator", "targetId", "targetName", "description" }

CRITICAL: Generate exactly ONE page definition per request. Even if the user mentions multiple pages, generate only the FIRST / most relevant one. Return a single flat JSON object with the root fields (name, slug, description, pageType, menuSection, menuIcon, content) — never wrap in {"pages":[...]} or {"page":{...}}.

Respond ONLY with valid JSON. No markdown, no explanation, no code fences.`;

      const userContent: any[] = [];
      if (effectiveImage) {
        const imagePrompt = figmaImageBase64
          ? (prompt ? `${prompt}\n\nThis is a rendered screenshot of the Figma design. Analyse it carefully and generate the page definition JSON.` : "This is a rendered screenshot of the Figma design. Analyse it carefully and generate the page definition JSON.")
          : (prompt ? `${prompt}\n\nAnalyse the screenshot carefully and generate the page definition JSON.` : "Analyse the screenshot carefully and generate the page definition JSON.");
        userContent.push({ type: "text", text: imagePrompt });
        userContent.push({ type: "image_url", image_url: { url: effectiveImage, detail: "high" } });
      } else {
        userContent.push({ type: "text", text: prompt || "Generate a page definition." });
      }

      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        messages: [
          { role: "system", content: systemContent },
          { role: "user", content: userContent },
        ] as any,
        max_tokens: 16000,
        temperature: effectiveImage ? 0.1 : 0.3,
      });

      const choice = response.choices[0];
      const raw = choice?.message?.content || "{}";
      const finishReason = choice?.finish_reason;

      // Log diagnostics for debugging truncation issues
      console.log(`[page-gen] finish_reason=${finishReason}, raw_length=${raw.length}, raw_tail=${JSON.stringify(raw.slice(-80))}`);

      if (finishReason === "length") {
        // Response was cut off — attempt to recover by closing the JSON
        console.warn("[page-gen] Response was truncated. Attempting JSON recovery...");
      }

      let pageDef: any;

      function extractJson(text: string): any {
        // 1. Find the outermost { ... } boundaries directly in raw text
        //    (works even when GPT wraps JSON in prose + code fences + trailing notes)
        const first = text.indexOf("{");
        const last = text.lastIndexOf("}");
        if (first === -1 || last === -1 || last <= first) {
          throw new Error("NO_JSON");
        }
        const candidate = text.slice(first, last + 1);

        // 2. Try to parse the extracted slice as-is
        try { return JSON.parse(candidate); } catch (_) {}

        // 3. If truncated, progressively close open structures
        const closers: string[] = [];
        let inStr = false, escape = false;
        for (const ch of candidate) {
          if (escape) { escape = false; continue; }
          if (ch === "\\" && inStr) { escape = true; continue; }
          if (ch === '"') { inStr = !inStr; continue; }
          if (inStr) continue;
          if (ch === "{") closers.push("}");
          else if (ch === "[") closers.push("]");
          else if (ch === "}" || ch === "]") closers.pop();
        }
        let repaired = candidate.trimEnd();
        repaired = repaired.replace(/,\s*$/, "").replace(/"[^"]*$/, '"');
        repaired += closers.reverse().join("");
        return JSON.parse(repaired);
      }

      let parseError: string | null = null;
      try {
        pageDef = extractJson(raw);
      } catch (err: any) {
        parseError = err.message || "parse_failed";
        console.error("[page-gen] extractJson failed:", parseError, "| finish_reason:", finishReason, "| raw_start:", raw.slice(0, 300));
      }

      if (!pageDef) {
        if (parseError === "NO_JSON") {
          // Model refused / couldn't process (image refusal, Figma URL, etc.)
          // Strip any URL from the prompt and retry with a pure text description
          console.warn("[page-gen] No JSON in response. Retrying with sanitised text-only prompt...");
          const sanitisedPrompt = (prompt || "")
            .replace(/https?:\/\/[^\s]+/g, "")  // strip URLs
            .trim();
          const fallbackPrompt = sanitisedPrompt.length > 10
            ? `Generate a business page matching this description: ${sanitisedPrompt}`
            : "Generate a professional business dashboard page with KPI stat cards and a bar chart section.";

          const fallbackResponse = await openai.chat.completions.create({
            model: AI_ADVANCED,
            messages: [
              { role: "system", content: systemContent },
              { role: "user", content: fallbackPrompt },
            ] as any,
            max_tokens: 16000,
            temperature: 0.3,
          });
          const fallbackRaw = fallbackResponse.choices[0]?.message?.content || "{}";
          console.log(`[page-gen] fallback finish_reason=${fallbackResponse.choices[0]?.finish_reason}, raw_length=${fallbackRaw.length}`);
          try {
            pageDef = extractJson(fallbackRaw);
          } catch {
            return res.status(500).json({ message: "Failed to generate a page. Please type a description of what you want and try again." });
          }
        } else if (finishReason === "length") {
          return res.status(500).json({ message: "The page definition was too large to complete. Try a simpler screenshot or add a short text description to focus the output." });
        } else {
          return res.status(500).json({ message: "Failed to parse the AI response. Please try again." });
        }
      }

      // Normalise common wrapper patterns GPT uses when prompted for multiple pages:
      // { "pages": [...] } → use first item
      // { "page": {...} }  → unwrap
      // { "page1": {...} } → unwrap first key that has name+content
      if (pageDef && !pageDef.name && !pageDef.content) {
        if (Array.isArray(pageDef.pages) && pageDef.pages.length > 0) {
          console.warn("[page-gen] pageDef wrapped in {pages:[...]} — using first item");
          pageDef = pageDef.pages[0];
        } else if (pageDef.page && typeof pageDef.page === "object") {
          console.warn("[page-gen] pageDef wrapped in {page:{...}} — unwrapping");
          pageDef = pageDef.page;
        } else {
          // Try any single top-level key whose value looks like a page definition
          const keys = Object.keys(pageDef);
          const candidate = keys.find(k => pageDef[k] && typeof pageDef[k] === "object" && (pageDef[k].name || pageDef[k].content));
          if (candidate) {
            console.warn(`[page-gen] pageDef wrapped in {${candidate}:{...}} — unwrapping`);
            pageDef = pageDef[candidate];
          }
        }
      }

      if (!pageDef?.name || !pageDef?.content) {
        console.error("[page-gen] VALIDATION FAILED — pageDef keys:", Object.keys(pageDef || {}), "| raw start:", raw.slice(0, 400));
        return res.status(500).json({ message: "AI did not return a valid page definition — missing name or content. Please try again with a single page description." });
      }

      const companyId = await getSessionCompanyId(req);
      if (companyId) {
        const creditCheck = await checkCreditLimit(companyId);
        if (creditCheck.isOverLimit) {
          return res.status(402).json({ message: `Credit limit exceeded. Your balance is $${creditCheck.balance.toFixed(2)} (limit: $${creditCheck.limit.toFixed(2)}). Please top up your credits.` });
        }
        await deductCredits(companyId, 1.50, `AI Page Generation — "${pageDef.name || 'Custom Page'}"`, null as any);
      }

      res.json(pageDef);
    } catch (error: any) {
      const msg: string = error?.message || "";
      console.error("[generate-page] OpenAI error:", msg);
      // Surface quota / rate-limit errors clearly so the user knows it's a billing issue
      if (msg.includes("429") || msg.toLowerCase().includes("quota") || msg.toLowerCase().includes("rate limit") || msg.toLowerCase().includes("insufficient_quota")) {
        return res.status(402).json({
          message: "OpenAI API quota exceeded — your AI credits have run out. Please top up your OpenAI account or check your API key billing at platform.openai.com.",
        });
      }
      res.status(500).json({ message: "Failed to generate page: " + msg });
    }
  });

  // ── Custom Apps ───────────────────────────────────────────────────────────────

  // App Studio: chat-driven builder with live preview, checkpoints, playbook and guardrails
  registerAppStudioRoutes(app, {
    requireAdmin, getSessionCompanyId, deductCredits,
    normalizePageContent, normalizePageEventBindings, buildPageSystemPrompt, executeIntegration,
  });
  // Who can use which Custom App (Access Control → Custom Apps), standalone white-labelled apps
  registerAppAccessRoutes(app, { requireAdmin, getSessionCompanyId, getPlatformUserPermissions });
  registerAppGuestRoutes(app);
  registerAiModelRoutes(app, { isSuperAdmin: async (req) => !!req.session.userId && !!(await storage.getUser(req.session.userId)) });

  app.get("/api/custom-apps", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const apps = await storage.getCustomApps(companyId);
    res.json(apps);
  });

  app.get("/api/custom-apps/:id", requireAdmin, async (req, res) => {
    const app = await storage.getCustomApp(req.params.id);
    if (!app) return res.status(404).json({ message: "App not found" });
    res.json(app);
  });

  app.get("/api/custom-apps/:id/full", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const customApp = await storage.getCustomApp(req.params.id);
      if (!customApp) return res.status(404).json({ message: "App not found" });
      const allPages = await storage.getCustomPages(companyId);
      const pages = allPages.filter((p: any) => (customApp.pageIds ?? []).includes(p.id));
      const allAgents = await storage.getAiAgents();
      const agents = allAgents.filter((a: any) => (customApp.agentIds ?? []).includes(a.id));
      const allWorkflows = await storage.getAiWorkflows(companyId);
      const workflows = allWorkflows.filter((w: any) => (customApp.workflowIds ?? []).includes(w.id));
      res.json({ app: customApp, pages, agents, workflows });
    } catch (err: any) {
      res.status(500).json({ message: "Failed to load app detail: " + err.message });
    }
  });

  // Validate & auto-fix all pages of an app — checks every button/action has an agent binding
  app.post("/api/custom-apps/:id/validate", requireAdmin, async (req, res) => {
    try {
      const appRecord = await storage.getCustomApp(req.params.id);
      if (!appRecord) return res.status(404).json({ message: "App not found" });

      const allAgents = await storage.getAiAgents();
      const appAgents = allAgents
        .filter((a: any) => (appRecord.agentIds ?? []).includes(a.id))
        .map((a: any) => ({ id: a.id, name: a.name, description: a.description || "" }));

      const report: Array<{ pageId: string; pageName: string; status: string; bindingsAdded: number; issues: string[] }> = [];

      for (const pageId of (appRecord.pageIds ?? [])) {
        const pg = await storage.getCustomPage(pageId);
        if (!pg) continue;

        const issues: string[] = [];
        const existing = (pg.eventBindings as any[]) || [];
        const fixed = normalizePageEventBindings(pg.content, existing, appAgents);
        const bindingsAdded = fixed.length - existing.length;

        // Check for any primary actions that are still unbound
        const boundIds = new Set(fixed.map((b: any) => b.elementId));
        const submitRe = /submit|process|analyze|identify|classify|send|confirm|run|generate|download|extract|import|upload/i;
        const skipRe = /reset|cancel|clear|add|refresh|close|back/i;
        for (const section of ((pg.content as any)?.sections || [])) {
          for (const action of [...(section.actions || []), ...(section.fields || []).filter((f: any) => f.type === "button")]) {
            const label = (action.label || "") + " " + (action.id || "");
            if (submitRe.test(label) && !skipRe.test(label) && !boundIds.has(action.id)) {
              issues.push(`Button "${action.label || action.id}" has no AI agent binding`);
            }
          }
        }

        if (appAgents.length === 0) {
          issues.push("App has no AI agents — buttons cannot be auto-linked");
        }

        if (bindingsAdded > 0) {
          await storage.updateCustomPage(pageId, { eventBindings: fixed } as any);
        }

        report.push({
          pageId,
          pageName: pg.name,
          status: issues.length === 0 ? "pass" : bindingsAdded > 0 ? "fixed" : "warn",
          bindingsAdded,
          issues,
        });
      }

      const totalFixed = report.reduce((n, r) => n + r.bindingsAdded, 0);
      const totalIssues = report.reduce((n, r) => n + r.issues.length, 0);
      res.json({ report, totalFixed, totalIssues, agentsAvailable: appAgents.length });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  app.delete("/api/custom-apps/:id", requireAdmin, async (req, res) => {
    await storage.deleteCustomApp(req.params.id);
    res.json({ success: true });
  });

  app.patch("/api/custom-apps/:id", requireAdmin, async (req, res) => {
    const { name, description, icon, status } = req.body;
    const data: Record<string, any> = {};
    if (name !== undefined) data.name = name;
    if (description !== undefined) data.description = description;
    if (icon !== undefined) data.icon = icon;
    if (status !== undefined) data.status = status;
    const updated = await storage.updateCustomApp(req.params.id, data);
    if (!updated) return res.status(404).json({ message: "App not found" });
    res.json(updated);
  });

  app.patch("/api/custom-apps/:id/access", requireAdmin, async (req, res) => {
    const { accessibleTo } = req.body;
    const updated = await storage.updateCustomApp(req.params.id, { accessibleTo: accessibleTo ?? [] });
    res.json(updated);
  });

  // ── App Builder — Enhance (subsequent prompts) ─────────────────────────────

  app.post("/api/app-builder/enhance", requireAdmin, async (req, res) => {
    const { appId, prompt } = req.body;
    if (!appId || !prompt) return res.status(400).json({ message: "appId and prompt are required" });

    try {
      const companyId = await getSessionCompanyId(req);

      const existingApp = await storage.getCustomApp(appId);
      if (!existingApp) return res.status(404).json({ message: "App not found" });

      // Gather existing artifact names for context
      const allAgents = await storage.getAiAgents();
      const existingAgents = allAgents.filter(a => (existingApp.agentIds ?? []).includes(a.id));

      const allPages = await storage.getCustomPages(companyId);
      const existingPages = allPages.filter(p => (existingApp.pageIds ?? []).includes(p.id));

      const agentContext = existingAgents.length
        ? existingAgents.map(a => `  - ${a.name}: ${a.description || "no description"}`).join("\n")
        : "  (none yet)";
      const pageContext = existingPages.length
        ? existingPages.map(p => `  - ${p.name}: ${p.description || "no description"}`).join("\n")
        : "  (none yet)";

      const systemPrompt = `You are enhancing an EXISTING business app on the Zyphos platform.

APP CONTEXT:
  Name: ${existingApp.name}
  Description: ${existingApp.description || ""}
  Original build prompt: ${existingApp.prompt || ""}

EXISTING AGENTS (do NOT recreate these — you may reference them in new workflows):
${agentContext}

EXISTING PAGES (do NOT recreate these):
${pageContext}

The admin wants to enhance this app by: "${prompt}"

Return ONLY a single valid JSON object (no markdown, no prose) describing the NEW artifacts to add:
{
  "summary": "One concise sentence describing what is being added",
  "agents": [
    {
      "name": "NewAgent_Agent (must end with _Agent, must NOT match any existing agent name above)",
      "description": "One sentence — what this new agent handles",
      "systemPrompt": "You are a [role]. Your specific job is to [focused task].",
      "model": "platform:standard"
    }
  ],
  "workflows": [
    {
      "name": "New workflow name",
      "description": "What this orchestrates",
      "agentNames": ["ExistingOrNew_Agent", "AnotherAgent_Agent"]
    }
  ],
  "pages": [
    {
      "name": "New Page Name",
      "description": "Detailed description of the new page — data shown, stats, charts, actions, filters"
    }
  ]
}

Rules:
- Only include categories that actually need new entries; use [] for unchanged categories
- Agent names must be UNIQUE and must NOT duplicate existing agent names above
- Workflows may reference existing agent names OR new agent names you define above
- Pages must be distinct from existing pages above
- agentNames in workflows must exactly match names defined in the agents array above or existing agent names`;

      const planResp = await appBuilderComplete({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Enhance the app: ${prompt}` },
        ] as any,
        max_tokens: 3000,
      });

      const raw = planResp || "{}";
      let enhancePlan: any;
      try {
        const first = raw.indexOf("{"); const last = raw.lastIndexOf("}");
        enhancePlan = JSON.parse(raw.slice(first, last + 1));
      } catch {
        return res.status(500).json({ message: "Failed to generate enhancement plan. Please refine your prompt and try again." });
      }

      enhancePlan.appId = appId;
      enhancePlan.slug = existingApp.slug;
      res.json(enhancePlan);
    } catch (err: any) {
      res.status(500).json({ message: "Enhancement planning failed: " + err.message });
    }
  });

  app.post("/api/app-builder/enhance/build", requireAdmin, async (req, res) => {
    const { appId, plan } = req.body;
    if (!appId || !plan) return res.status(400).json({ message: "appId and plan are required" });

    try {
      const companyId = await getSessionCompanyId(req);

      const existingApp = await storage.getCustomApp(appId);
      if (!existingApp) return res.status(404).json({ message: "App not found" });

      const newAgentIds: string[] = [];
      const newWorkflowIds: string[] = [];
      const newPageIds: string[] = [];
      const agentNameToId: Record<string, string> = {};
      const buildLog: Array<{ step: string; status: "done" | "error"; detail?: string }> = [];

      // Seed agentNameToId with existing agents so workflows can reference them
      const allAgents = await storage.getAiAgents();
      allAgents.filter(a => (existingApp.agentIds ?? []).includes(a.id)).forEach(a => {
        agentNameToId[a.name] = a.id;
      });

      // 1 — Create new agents
      for (const a of plan.agents ?? []) {
        try {
          const agent = await storage.createAiAgent({
            name: a.name,
            module: existingApp.slug,
            description: a.description || "",
            systemPrompt: a.systemPrompt || `You are ${a.name}. ${a.description}`,
            model: a.model || AI_STANDARD,
            tools: [],
            temperature: "0.70",
            maxTokens: 2048,
            isActive: true,
          });
          newAgentIds.push(agent.id);
          agentNameToId[a.name] = agent.id;
          buildLog.push({ step: `Created agent: ${a.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Agent: ${a.name}`, status: "error", detail: e.message });
        }
      }

      // 2 — Create new workflows
      for (const wf of plan.workflows ?? []) {
        try {
          const steps = (wf.agentNames ?? []).map((name: string, i: number) => ({
            id: `step-${i + 1}`,
            name: name.replace(/_Agent$/, "").replace(/_/g, " "),
            agentId: agentNameToId[name] || "",
            agentName: name,
            roleLabel: "General",
            prompt: "",
            stepType: "agent",
          }));
          const created = await storage.createAiWorkflow({
            name: wf.name,
            description: wf.description || "",
            triggerType: "manual",
            steps,
            isActive: true,
            publishStatus: "draft",
            companyId,
            orchestrationType: "sequential",
            supervisorConfig: {},
            metadata: {},
          });
          newWorkflowIds.push(created.id);
          buildLog.push({ step: `Created workflow: ${wf.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Workflow: ${wf.name}`, status: "error", detail: e.message });
        }
      }

      // 3 — Generate new pages
      // Collect all agents for this app (existing + newly created) for prompt context
      const appAgentsForPage = allAgents
        .filter((a: any) => [...(existingApp.agentIds ?? []), ...newAgentIds].includes(a.id))
        .map((a: any) => ({ id: a.id, name: a.name, description: a.description || "" }));
      const pageSystemPrompt = buildPageSystemPrompt(appAgentsForPage);

      for (const pg of plan.pages ?? []) {
        try {
          const pageResp = await appBuilderComplete({
            messages: [
              { role: "system", content: pageSystemPrompt },
              { role: "user", content: `Generate a complete page definition for: "${pg.name}"\n\nDescription: ${pg.description}` },
            ] as any,
            max_tokens: 6000,
          });
          const pageRaw = pageResp || "{}";
          let pageDef: any = {};
          try {
            const f = pageRaw.indexOf("{"); const l = pageRaw.lastIndexOf("}");
            pageDef = JSON.parse(pageRaw.slice(f, l + 1));
          } catch { pageDef = {}; }
          if (!pageDef.name && pageDef.page) pageDef = pageDef.page;

          const baseName = pg.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const slug = `${existingApp.slug}-${pageDef.slug || baseName}-enh`.slice(0, 80);

          const created = await storage.createCustomPage({
            name: pageDef.name || pg.name,
            slug,
            description: pageDef.description || pg.description,
            pageType: "interface",
            menuSection: "Custom Apps",
            menuIcon: pageDef.menuIcon || existingApp.icon || "FileText",
            content: normalizePageContent(pageDef.content || { layout: "dashboard-grid", sections: [] }),
            eventBindings: normalizePageEventBindings(pageDef.content, pageDef.eventBindings || [], appAgentsForPage),
            publishStatus: "published",
            sourceType: "app-builder",
            generationPrompt: pg.description,
            companyId,
          });
          newPageIds.push(created.id);
          buildLog.push({ step: `Generated page: ${pg.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Page: ${pg.name}`, status: "error", detail: e.message });
        }
      }

      // 4 — Append new IDs to existing app record
      const updatedApp = await storage.updateCustomApp(appId, {
        agentIds: [...(existingApp.agentIds ?? []), ...newAgentIds],
        workflowIds: [...(existingApp.workflowIds ?? []), ...newWorkflowIds],
        pageIds: [...(existingApp.pageIds ?? []), ...newPageIds],
      });

      // Charge credits
      if (companyId) {
        const cost = newAgentIds.length * 0.50 + newPageIds.length * 1.50;
        if (cost > 0) await deductCredits(companyId, cost, `App Enhancement — "${existingApp.name}"`, null as any);
      }

      // 5 — Validate & auto-fix event bindings on every generated page
      for (const pageId of newPageIds) {
        try {
          const pg = await storage.getCustomPage(pageId);
          if (!pg) continue;
          const fixed = normalizePageEventBindings(pg.content, (pg.eventBindings as any[]) || [], appAgentsForPage);
          if (fixed.length > ((pg.eventBindings as any[]) || []).length) {
            await storage.updateCustomPage(pageId, { eventBindings: fixed } as any);
            buildLog.push({ step: `Validated "${pg.name}": linked ${fixed.length} button binding(s)`, status: "done" });
          } else {
            buildLog.push({ step: `Validated "${pg.name}": all buttons checked`, status: "done" });
          }
        } catch (e: any) {
          buildLog.push({ step: `Validation: page ${pageId}`, status: "error", detail: e.message });
        }
      }

      res.json({ app: updatedApp, buildLog, newAgentIds, newWorkflowIds, newPageIds });
    } catch (err: any) {
      const msg: string = err?.message || "";
      if (isAiQuotaError({ message: msg })) {
        return res.status(402).json({ message: AI_QUOTA_MESSAGE });
      }
      res.status(500).json({ message: "Enhancement build failed: " + msg });
    }
  });

  // ── App Builder — Plan ─────────────────────────────────────────────────────

  app.post("/api/app-builder/plan", requireAdmin, async (req, res) => {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ message: "Prompt is required" });

    try {
      const systemPrompt = `You are an expert business-app architect working inside the Zyphos platform.
Given a plain-English description of an app the user wants to build, produce a complete app blueprint.

The platform has these building blocks:
1. AI Agents — specialist AI workers with a focused system prompt (each does ONE thing well)
2. Orchestrator Workflows — sequential chains of 2-4 agents that handle multi-step processes
3. Pages — rich UI pages with stat cards, lists, charts, forms, or tables

Return ONLY a single valid JSON object (no markdown, no prose) with this exact shape:
{
  "appName": "Human-friendly app name (3-5 words)",
  "slug": "lowercase-kebab-slug",
  "description": "What this app does in 1-2 sentences",
  "icon": "One lucide-react icon name that fits the domain (e.g. CalendarDays, Users, BarChart3, Briefcase, ShoppingCart, Truck, HeartPulse, BookOpen)",
  "agents": [
    {
      "name": "PascalCase_Agent (must end with _Agent)",
      "description": "One sentence — what data or action this agent handles",
      "systemPrompt": "You are a [role]. Your specific job is to [focused task]. Always [key rules].",
      "model": "platform:standard"
    }
  ],
  "workflows": [
    {
      "name": "Human-readable workflow name",
      "description": "What multi-step process this orchestrates",
      "agentNames": ["ExactAgentName_Agent", "AnotherAgent_Agent"]
    }
  ],
  "pages": [
    {
      "name": "Page Name",
      "description": "Detailed description: what data is shown, what stats/charts are included, what actions the user can take, what filters or search exist"
    }
  ]
}

Rules:
- Create 2-5 focused agents, each with a clear single responsibility
- Create 1-2 workflows that chain relevant agents for complex processes
- Create 2-4 pages that give full visibility and control over the domain
- agentNames in workflows must exactly match agent names defined above
- Page descriptions must be detailed enough that a UI designer can build the page from them alone`;

      const response = await appBuilderComplete({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Build an app for: ${prompt}` },
        ] as any,
        max_tokens: 4000,
      });

      const raw = response || "{}";
      let plan: any;
      try {
        const first = raw.indexOf("{"); const last = raw.lastIndexOf("}");
        plan = JSON.parse(raw.slice(first, last + 1));
      } catch {
        return res.status(500).json({ message: "Failed to generate app plan. Please refine your description and try again." });
      }
      plan.originalPrompt = prompt;
      res.json(plan);
    } catch (err: any) {
      const msg: string = err?.message || "";
      if (isAiQuotaError({ message: msg })) {
        return res.status(402).json({ message: AI_QUOTA_MESSAGE });
      }
      res.status(500).json({ message: "App planning failed: " + msg });
    }
  });

  // ── App Builder — Refine Plan ──────────────────────────────────────────────

  app.post("/api/app-builder/refine-plan", requireAdmin, async (req, res) => {
    const { currentPlan, refinement } = req.body;
    if (!currentPlan || !refinement) return res.status(400).json({ message: "currentPlan and refinement are required" });
    try {
      const response = await appBuilderComplete({
        messages: [
          {
            role: "system",
            content: `You are an expert app architect. Apply the user's refinement request to the existing app plan and return the COMPLETE updated plan with the same JSON structure. Only change what the user explicitly asks. Keep all other fields exactly as-is.
Return ONLY a single valid JSON object (no markdown, no prose):
{
  "appName": "...",
  "slug": "...",
  "description": "...",
  "icon": "...",
  "agents": [{"name": "PascalCase_Agent","description":"...","systemPrompt":"...","model":"platform:standard"}],
  "workflows": [{"name":"...","description":"...","agentNames":["ExactAgent_Agent"]}],
  "pages": [{"name":"...","description":"Detailed description..."}]
}`,
          },
          {
            role: "user",
            content: `Current plan:\n${JSON.stringify(currentPlan, null, 2)}\n\nRefinement request: ${refinement}`,
          },
        ] as any,
        max_tokens: 4000,
      });
      const raw = response || "{}";
      let updatedPlan: any;
      try {
        const first = raw.indexOf("{"); const last = raw.lastIndexOf("}");
        updatedPlan = JSON.parse(raw.slice(first, last + 1));
      } catch {
        return res.status(500).json({ message: "Failed to parse refined plan. Please try again." });
      }
      updatedPlan.originalPrompt = currentPlan.originalPrompt;
      res.json(updatedPlan);
    } catch (err: any) {
      const msg: string = err?.message || "";
      if (isAiQuotaError({ message: msg })) {
        return res.status(402).json({ message: AI_QUOTA_MESSAGE });
      }
      res.status(500).json({ message: "Plan refinement failed: " + msg });
    }
  });

  // ── App Builder — Build (SSE streaming) ────────────────────────────────────

  app.post("/api/app-builder/build-stream", requireAdmin, async (req, res) => {
    const { plan } = req.body;
    if (!plan?.appName) return res.status(400).json({ message: "Valid plan is required" });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const send = (event: object) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
      (res as any).flush?.();
    };

    try {
      const companyId = await getSessionCompanyId(req);
      const userId = (req as any).user?.id || (req as any).session?.userId;

      const createdAgentIds: string[] = [];
      const createdWorkflowIds: string[] = [];
      const createdPageIds: string[] = [];
      const agentNameToId: Record<string, string> = {};
      const buildLog: Array<{ step: string; status: "done" | "error"; detail?: string }> = [];

      // 0 — AI Agent Module
      try {
        const existingModules = await storage.getAiAgentModules();
        if (!existingModules.some((m: any) => m.value === plan.slug)) {
          await storage.createAiAgentModule({ name: plan.appName, value: plan.slug, category: "Custom Apps", sortOrder: 0 });
        }
      } catch { /* non-fatal */ }

      // 1 — Create Agents
      for (const a of plan.agents ?? []) {
        send({ type: "step", step: `Agent: ${a.name}`, status: "running" });
        try {
          const agent = await storage.createAiAgent({
            name: a.name, module: plan.slug, description: a.description || "",
            systemPrompt: a.systemPrompt || `You are ${a.name}. ${a.description}`,
            model: a.model || AI_STANDARD, tools: [], temperature: "0.70", maxTokens: 2048, isActive: true,
          });
          createdAgentIds.push(agent.id);
          agentNameToId[a.name] = agent.id;
          buildLog.push({ step: `Created agent: ${a.name}`, status: "done" });
          send({ type: "step", step: `Agent: ${a.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Agent: ${a.name}`, status: "error", detail: e.message });
          send({ type: "step", step: `Agent: ${a.name}`, status: "error", detail: e.message });
        }
      }

      // 2 — Create Workflows
      for (const wf of plan.workflows ?? []) {
        send({ type: "step", step: `Workflow: ${wf.name}`, status: "running" });
        try {
          const wfSteps = (wf.agentNames ?? []).map((name: string, i: number) => ({
            id: `step-${i + 1}`, name: name.replace(/_Agent$/, "").replace(/_/g, " "),
            agentId: agentNameToId[name] || "", agentName: name, roleLabel: "General", prompt: "", stepType: "agent",
          }));
          const created = await storage.createAiWorkflow({
            name: wf.name, description: wf.description || "", triggerType: "manual", steps: wfSteps,
            isActive: true, publishStatus: "draft", companyId, orchestrationType: "sequential",
            supervisorConfig: {}, metadata: {},
          });
          createdWorkflowIds.push(created.id);
          buildLog.push({ step: `Created workflow: ${wf.name}`, status: "done" });
          send({ type: "step", step: `Workflow: ${wf.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Workflow: ${wf.name}`, status: "error", detail: e.message });
          send({ type: "step", step: `Workflow: ${wf.name}`, status: "error", detail: e.message });
        }
      }

      // 3 — Generate Pages
      const appAgentsForPage = (plan.agents ?? [])
        .map((a: any) => ({ id: agentNameToId[a.name] || "", name: a.name, description: a.description || "" }))
        .filter((a: any) => a.id);
      const pageSystemPrompt = buildPageSystemPrompt(appAgentsForPage);

      for (const pg of plan.pages ?? []) {
        send({ type: "step", step: `Page: ${pg.name}`, status: "running" });
        try {
          const pageResp = await appBuilderComplete({
            messages: [
              { role: "system", content: pageSystemPrompt },
              { role: "user", content: `Generate a complete page definition for: "${pg.name}"\n\nDescription: ${pg.description}` },
            ] as any,
            max_tokens: 6000,
          });
          const pageRaw = pageResp || "{}";
          let pageDef: any = {};
          try { const f = pageRaw.indexOf("{"); const l = pageRaw.lastIndexOf("}"); pageDef = JSON.parse(pageRaw.slice(f, l + 1)); } catch { pageDef = {}; }
          if (!pageDef.name && pageDef.page) pageDef = pageDef.page;
          if (!pageDef.name && pageDef.pages?.[0]) pageDef = pageDef.pages[0];
          const baseName = pg.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const slug = `${plan.slug}-${pageDef.slug || baseName}`.slice(0, 80);
          const created = await storage.createCustomPage({
            name: pageDef.name || pg.name, slug, description: pageDef.description || pg.description,
            pageType: "interface", menuSection: "Custom Apps", menuIcon: pageDef.menuIcon || plan.icon || "FileText",
            content: normalizePageContent(pageDef.content || { layout: "dashboard-grid", sections: [] }),
            eventBindings: normalizePageEventBindings(pageDef.content, pageDef.eventBindings || [], appAgentsForPage),
            publishStatus: "published", sourceType: "app-builder", generationPrompt: pg.description, companyId,
          });
          createdPageIds.push(created.id);
          buildLog.push({ step: `Generated page: ${pg.name}`, status: "done" });
          send({ type: "step", step: `Page: ${pg.name}`, status: "done", detail: created.slug });
        } catch (e: any) {
          buildLog.push({ step: `Page: ${pg.name}`, status: "error", detail: e.message });
          send({ type: "step", step: `Page: ${pg.name}`, status: "error", detail: e.message });
        }
      }

      // 4 — Validate bindings
      send({ type: "step", step: "Validating event bindings", status: "running" });
      for (const pageId of createdPageIds) {
        try {
          const pg = await storage.getCustomPage(pageId);
          if (!pg) continue;
          const fixed = normalizePageEventBindings(pg.content, (pg.eventBindings as any[]) || [], appAgentsForPage);
          if (fixed.length > ((pg.eventBindings as any[]) || []).length) {
            await storage.updateCustomPage(pageId, { eventBindings: fixed } as any);
          }
        } catch { /* non-fatal */ }
      }
      send({ type: "step", step: "Validating event bindings", status: "done" });

      // 5 — Save app record
      send({ type: "step", step: "Saving app record", status: "running" });
      const builtApp = await storage.createCustomApp({
        companyId, name: plan.appName, slug: plan.slug, description: plan.description || "",
        icon: plan.icon || "AppWindow", prompt: plan.originalPrompt || "",
        agentIds: createdAgentIds, workflowIds: createdWorkflowIds, pageIds: createdPageIds,
        accessibleTo: [], status: "active", createdBy: userId,
      });
      send({ type: "step", step: "Saving app record", status: "done" });

      if (companyId) {
        await deductCredits(companyId, createdAgentIds.length * 0.50 + createdPageIds.length * 1.50, `App Builder — "${plan.appName}"`, null as any);
      }

      send({ type: "done", result: { app: builtApp, buildLog, agentIds: createdAgentIds, workflowIds: createdWorkflowIds, pageIds: createdPageIds } });
      res.end();
    } catch (err: any) {
      const msg: string = err?.message || "";
      if (isAiQuotaError({ message: msg })) {
        send({ type: "error", message: AI_QUOTA_MESSAGE });
      } else {
        send({ type: "error", message: "App build failed: " + msg });
      }
      res.end();
    }
  });

  // ── App Builder — Enhance Build (SSE streaming) ────────────────────────────

  app.post("/api/app-builder/enhance/build-stream", requireAdmin, async (req, res) => {
    const { appId, plan } = req.body;
    if (!appId || !plan) return res.status(400).json({ message: "appId and plan are required" });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const send = (event: object) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
      (res as any).flush?.();
    };

    try {
      const companyId = await getSessionCompanyId(req);
      const existingApp = await storage.getCustomApp(appId);
      if (!existingApp) { send({ type: "error", message: "App not found" }); return res.end(); }

      const newAgentIds: string[] = [];
      const newWorkflowIds: string[] = [];
      const newPageIds: string[] = [];
      const agentNameToId: Record<string, string> = {};
      const buildLog: Array<{ step: string; status: "done" | "error"; detail?: string }> = [];

      const allAgents = await storage.getAiAgents();
      allAgents.filter((a: any) => (existingApp.agentIds ?? []).includes(a.id)).forEach((a: any) => {
        agentNameToId[a.name] = a.id;
      });

      for (const a of plan.agents ?? []) {
        send({ type: "step", step: `Agent: ${a.name}`, status: "running" });
        try {
          const agent = await storage.createAiAgent({
            name: a.name, module: existingApp.slug ?? "", description: a.description || "",
            systemPrompt: a.systemPrompt || `You are ${a.name}. ${a.description}`,
            model: a.model || AI_STANDARD, tools: [], temperature: "0.70", maxTokens: 2048, isActive: true,
          });
          newAgentIds.push(agent.id);
          agentNameToId[a.name] = agent.id;
          buildLog.push({ step: `Created agent: ${a.name}`, status: "done" });
          send({ type: "step", step: `Agent: ${a.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Agent: ${a.name}`, status: "error", detail: e.message });
          send({ type: "step", step: `Agent: ${a.name}`, status: "error", detail: e.message });
        }
      }

      for (const wf of plan.workflows ?? []) {
        send({ type: "step", step: `Workflow: ${wf.name}`, status: "running" });
        try {
          const wfSteps = (wf.agentNames ?? []).map((name: string, i: number) => ({
            id: `step-${i + 1}`, name: name.replace(/_Agent$/, "").replace(/_/g, " "),
            agentId: agentNameToId[name] || "", agentName: name, roleLabel: "General", prompt: "", stepType: "agent",
          }));
          const created = await storage.createAiWorkflow({
            name: wf.name, description: wf.description || "", triggerType: "manual", steps: wfSteps,
            isActive: true, publishStatus: "draft", companyId, orchestrationType: "sequential",
            supervisorConfig: {}, metadata: {},
          });
          newWorkflowIds.push(created.id);
          buildLog.push({ step: `Created workflow: ${wf.name}`, status: "done" });
          send({ type: "step", step: `Workflow: ${wf.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Workflow: ${wf.name}`, status: "error", detail: e.message });
          send({ type: "step", step: `Workflow: ${wf.name}`, status: "error", detail: e.message });
        }
      }

      const allAgentsForPage = await storage.getAiAgents();
      const appAgentsForPage = allAgentsForPage
        .filter((a: any) => [...(existingApp.agentIds ?? []), ...newAgentIds].includes(a.id))
        .map((a: any) => ({ id: a.id, name: a.name, description: a.description || "" }));
      const pageSystemPrompt = buildPageSystemPrompt(appAgentsForPage);

      for (const pg of plan.pages ?? []) {
        send({ type: "step", step: `Page: ${pg.name}`, status: "running" });
        try {
          const pageResp = await appBuilderComplete({
            messages: [
              { role: "system", content: pageSystemPrompt },
              { role: "user", content: `Generate a complete page definition for: "${pg.name}"\n\nDescription: ${pg.description}` },
            ] as any,
            max_tokens: 6000,
          });
          const pageRaw = pageResp || "{}";
          let pageDef: any = {};
          try { const f = pageRaw.indexOf("{"); const l = pageRaw.lastIndexOf("}"); pageDef = JSON.parse(pageRaw.slice(f, l + 1)); } catch { pageDef = {}; }
          if (!pageDef.name && pageDef.page) pageDef = pageDef.page;
          if (!pageDef.name && pageDef.pages?.[0]) pageDef = pageDef.pages[0];
          const baseName = pg.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const slug = `${existingApp.slug}-${pageDef.slug || baseName}`.slice(0, 80);
          const created = await storage.createCustomPage({
            name: pageDef.name || pg.name, slug, description: pageDef.description || pg.description,
            pageType: "interface", menuSection: "Custom Apps", menuIcon: pageDef.menuIcon || existingApp.icon || "FileText",
            content: normalizePageContent(pageDef.content || { layout: "dashboard-grid", sections: [] }),
            eventBindings: normalizePageEventBindings(pageDef.content, pageDef.eventBindings || [], appAgentsForPage),
            publishStatus: "published", sourceType: "app-builder", generationPrompt: pg.description, companyId,
          });
          newPageIds.push(created.id);
          buildLog.push({ step: `Generated page: ${pg.name}`, status: "done" });
          send({ type: "step", step: `Page: ${pg.name}`, status: "done", detail: created.slug });
        } catch (e: any) {
          buildLog.push({ step: `Page: ${pg.name}`, status: "error", detail: e.message });
          send({ type: "step", step: `Page: ${pg.name}`, status: "error", detail: e.message });
        }
      }

      send({ type: "step", step: "Updating app record", status: "running" });
      const prevHistory: string[] = existingApp.enhanceHistory ?? [];
      const historyEntry = `[${new Date().toISOString().slice(0, 10)}] ${plan.prompt || ""}`.trim();
      const updatedApp = await storage.updateCustomApp(appId, {
        agentIds: [...(existingApp.agentIds ?? []), ...newAgentIds],
        workflowIds: [...(existingApp.workflowIds ?? []), ...newWorkflowIds],
        pageIds: [...(existingApp.pageIds ?? []), ...newPageIds],
        enhanceHistory: historyEntry ? [...prevHistory, historyEntry] : prevHistory,
      } as any);
      send({ type: "step", step: "Updating app record", status: "done" });

      if (companyId) {
        await deductCredits(companyId, newAgentIds.length * 0.50 + newPageIds.length * 1.50, `App Enhancement — "${existingApp.name}"`, null as any);
      }

      send({ type: "done", result: { app: updatedApp, buildLog, newAgentIds, newWorkflowIds, newPageIds } });
      res.end();
    } catch (err: any) {
      const msg: string = err?.message || "";
      if (isAiQuotaError({ message: msg })) {
        send({ type: "error", message: AI_QUOTA_MESSAGE });
      } else {
        send({ type: "error", message: "Enhancement build failed: " + msg });
      }
      res.end();
    }
  });

  // ── App Builder — Modify existing page with AI ─────────────────────────────
  app.post("/api/custom-pages/:id/modify-with-ai", requireAdmin, blockStudioPageEdit, async (req, res) => {
    const { instruction, appId } = req.body;
    if (!instruction) return res.status(400).json({ message: "instruction is required" });

    try {
      const companyId = await getSessionCompanyId(req);

      const page = await storage.getCustomPage(req.params.id);
      if (!page) return res.status(404).json({ message: "Page not found" });

      let appAgents: any[] = [];
      if (appId) {
        const app = await storage.getCustomApp(appId);
        if (app) {
          const allAgents = await storage.getAiAgents();
          appAgents = allAgents
            .filter((a: any) => (app.agentIds ?? []).includes(a.id))
            .map((a: any) => ({ id: a.id, name: a.name, description: a.description || "" }));
        }
      }

      const agentList = appAgents.length > 0
        ? `\nAVAILABLE AGENTS (use for eventBindings):\n${JSON.stringify(appAgents, null, 2)}`
        : "";

      const systemPrompt = `You are an expert at modifying custom page definitions for the Zyphos business platform.
The user will provide the CURRENT page JSON and an instruction describing what to change.
Your job is to apply the instruction and return the COMPLETE updated page JSON.
${agentList}

PAGE JSON FORMAT:
{
  "name": "string",
  "slug": "string",
  "description": "string",
  "pageType": "string",
  "menuIcon": "string",
  "content": {
    "title": "string",
    "subtitle": "string",
    "layout": "two-column" | "dashboard-grid" | "single-column",
    "sections": [
      {
        "id": "unique-id",
        "type": "form" | "table" | "stats" | "actions" | "list",
        "title": "string",
        "fields": [   // for form sections only
          { "id": "field-id", "type": "text" | "textarea" | "select" | "number" | "date" | "email", "label": "string", "placeholder": "string" }
        ],
        "actions": [
          { "id": "action-id", "label": "string", "variant": "default" | "outline" | "ghost" }
        ]
      }
    ]
  },
  "eventBindings": [
    { "elementId": "action-id", "eventType": "click", "targetType": "agent", "targetId": "agent-uuid", "targetName": "AgentName" }
  ]
}

FIELD TYPES available: text, textarea, select, number, date, email, checkbox, radio
- Use "textarea" for multi-line instructions/prompts/notes
- Use "text" for single-line short inputs like names or URLs
- Use "select" for dropdowns with predefined options

RULES:
1. Return ONLY a raw JSON object — no markdown fences, no explanation, no prose.
2. Apply the instruction precisely. If the user says "remove X", remove it. If they say "replace X with Y", do that.
3. Keep all other unchanged sections, fields, actions, and eventBindings exactly as-is.
4. Preserve existing eventBindings for actions that remain unchanged.
5. If a NEW field or action is added that needs an agent, pick the most relevant one from AVAILABLE AGENTS.
6. Keep the same slug, pageType, and menuIcon unless explicitly told to change them.`;

      const currentDef = {
        name: page.name,
        slug: page.slug,
        description: page.description,
        pageType: page.pageType,
        menuIcon: page.menuIcon,
        content: page.content,
        eventBindings: page.eventBindings,
      };

      const completion = await appBuilderComplete({
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `CURRENT PAGE JSON:\n${JSON.stringify(currentDef, null, 2)}\n\nINSTRUCTION: ${instruction}\n\nReturn the complete updated page JSON only.`,
          },
        ] as any,
        max_tokens: 8000,
      });

      const raw = completion || "{}";
      let pageDef: any = {};
      try {
        // Strip markdown fences if present
        const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
        const f = cleaned.indexOf("{"); const l = cleaned.lastIndexOf("}");
        pageDef = JSON.parse(cleaned.slice(f, l + 1));
      } catch {
        console.error("[modify-with-ai] JSON parse failed. Raw:", raw.slice(0, 500));
        return res.status(500).json({ message: "AI returned invalid JSON. Please try again with a clearer instruction." });
      }

      if (!pageDef.content) {
        return res.status(500).json({ message: "AI response missing page content. Please try again." });
      }

      const updated = await storage.updateCustomPage(page.id, {
        name: pageDef.name || page.name,
        description: pageDef.description ?? page.description,
        content: normalizePageContent(pageDef.content),
        eventBindings: normalizePageEventBindings(pageDef.content, pageDef.eventBindings || page.eventBindings || [], appAgents),
      } as any);

      res.json({ page: updated, success: true });
    } catch (err: any) {
      const msg = err?.message || "";
      if (isAiQuotaError({ message: msg })) {
        res.status(402).json({ message: AI_QUOTA_MESSAGE });
      } else {
        res.status(500).json({ message: "Page modification failed: " + msg });
      }
    }
  });

  // ── App Builder — Modify existing agent system prompt with AI ──────────────
  app.post("/api/ai-agents/:id/modify-with-ai", requireAdmin, aiApiLimiter, async (req, res) => {
    const { instruction } = req.body;
    if (!instruction) return res.status(400).json({ message: "instruction is required" });

    try {
      const allAgents = await storage.getAiAgents();
      const agent = allAgents.find((a: any) => a.id === req.params.id);
      if (!agent) return res.status(404).json({ message: "Agent not found" });

      const completion = await appBuilderComplete({
        messages: [
          { role: "system", content: "You are updating an AI agent's configuration. Return a JSON object with updated fields: { name, description, systemPrompt }. Preserve any fields not mentioned in the instruction. Return only valid JSON, no markdown." },
          { role: "user", content: `CURRENT AGENT:\nName: ${agent.name}\nDescription: ${agent.description}\nSystem Prompt: ${agent.systemPrompt}\n\nINSTRUCTION: ${instruction}` },
        ] as any,
        max_tokens: 2000,
      });

      const raw = completion || "{}";
      let agentDef: any = {};
      try {
        const f = raw.indexOf("{"); const l = raw.lastIndexOf("}");
        agentDef = JSON.parse(raw.slice(f, l + 1));
      } catch {
        return res.status(500).json({ message: "AI returned invalid JSON. Please try again." });
      }

      const updated = await storage.updateAiAgent(agent.id, {
        name: agentDef.name || agent.name,
        description: agentDef.description || agent.description,
        systemPrompt: agentDef.systemPrompt || agent.systemPrompt,
      } as any);

      res.json({ agent: updated, success: true });
    } catch (err: any) {
      res.status(500).json({ message: "Agent modification failed: " + err.message });
    }
  });

  // ── App Builder — Build ────────────────────────────────────────────────────

  app.post("/api/app-builder/build", requireAdmin, async (req, res) => {
    const { plan } = req.body;
    if (!plan?.appName) return res.status(400).json({ message: "Valid plan is required" });

    try {
      const companyId = await getSessionCompanyId(req);
      const userId = (req as any).user?.id || (req as any).session?.userId;

      const createdAgentIds: string[] = [];
      const createdWorkflowIds: string[] = [];
      const createdPageIds: string[] = [];
      const agentNameToId: Record<string, string> = {};
      const buildLog: Array<{ step: string; status: "done" | "error"; detail?: string }> = [];

      // 0 — Create AI Agent Module for this app (idempotent)
      try {
        const existingModules = await storage.getAiAgentModules();
        const moduleExists = existingModules.some((m: any) => m.value === plan.slug);
        if (!moduleExists) {
          await storage.createAiAgentModule({
            name: plan.appName,
            value: plan.slug,
            category: "Custom Apps",
            sortOrder: 0,
          });
          buildLog.push({ step: `Created AI agent module: ${plan.appName}`, status: "done" });
        }
      } catch (e: any) {
        buildLog.push({ step: `AI agent module: ${plan.appName}`, status: "error", detail: e.message });
      }

      // 1 — Create AI Agents
      for (const a of plan.agents ?? []) {
        try {
          const agent = await storage.createAiAgent({
            name: a.name,
            module: plan.slug,
            description: a.description || "",
            systemPrompt: a.systemPrompt || `You are ${a.name}. ${a.description}`,
            model: a.model || AI_STANDARD,
            tools: [],
            temperature: "0.70",
            maxTokens: 2048,
            isActive: true,
          });
          createdAgentIds.push(agent.id);
          agentNameToId[a.name] = agent.id;
          buildLog.push({ step: `Created agent: ${a.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Agent: ${a.name}`, status: "error", detail: e.message });
        }
      }

      // 2 — Create Orchestrator Workflows
      for (const wf of plan.workflows ?? []) {
        try {
          const steps = (wf.agentNames ?? []).map((name: string, i: number) => ({
            id: `step-${i + 1}`,
            name: name.replace(/_Agent$/, "").replace(/_/g, " "),
            agentId: agentNameToId[name] || "",
            agentName: name,
            roleLabel: "General",
            prompt: "",
            stepType: "agent",
          }));
          const created = await storage.createAiWorkflow({
            name: wf.name,
            description: wf.description || "",
            triggerType: "manual",
            steps,
            isActive: true,
            publishStatus: "draft",
            companyId,
            orchestrationType: "sequential",
            supervisorConfig: {},
            metadata: {},
          });
          createdWorkflowIds.push(created.id);
          buildLog.push({ step: `Created workflow: ${wf.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Workflow: ${wf.name}`, status: "error", detail: e.message });
        }
      }

      // 3 — Generate Pages
      // Collect agents created for this app for prompt/binding context
      const appAgentsForPage = plan.agents
        ? (plan.agents as any[]).map((a: any) => ({
            id: agentNameToId[a.name] || "",
            name: a.name,
            description: a.description || "",
          })).filter((a: any) => a.id)
        : [];
      const pageSystemPrompt = buildPageSystemPrompt(appAgentsForPage);

      for (const pg of plan.pages ?? []) {
        try {
          const pageResp = await appBuilderComplete({
            messages: [
              { role: "system", content: pageSystemPrompt },
              { role: "user", content: `Generate a complete page definition for: "${pg.name}"\n\nDescription: ${pg.description}` },
            ] as any,
            max_tokens: 6000,
          });
          const pageRaw = pageResp || "{}";
          let pageDef: any = {};
          try {
            const f = pageRaw.indexOf("{"); const l = pageRaw.lastIndexOf("}");
            pageDef = JSON.parse(pageRaw.slice(f, l + 1));
          } catch { pageDef = {}; }

          // Normalise wrapper patterns
          if (!pageDef.name && pageDef.page) pageDef = pageDef.page;
          if (!pageDef.name && pageDef.pages?.[0]) pageDef = pageDef.pages[0];

          const baseName = pg.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const slug = `${plan.slug}-${pageDef.slug || baseName}`.slice(0, 80);

          const created = await storage.createCustomPage({
            name: pageDef.name || pg.name,
            slug,
            description: pageDef.description || pg.description,
            pageType: "interface",
            menuSection: "Custom Apps",
            menuIcon: pageDef.menuIcon || plan.icon || "FileText",
            content: normalizePageContent(pageDef.content || { layout: "dashboard-grid", sections: [] }),
            eventBindings: normalizePageEventBindings(pageDef.content, pageDef.eventBindings || [], appAgentsForPage),
            publishStatus: "published",
            sourceType: "app-builder",
            generationPrompt: pg.description,
            companyId,
          });
          createdPageIds.push(created.id);
          buildLog.push({ step: `Generated page: ${pg.name}`, status: "done" });
        } catch (e: any) {
          buildLog.push({ step: `Page: ${pg.name}`, status: "error", detail: e.message });
        }
      }

      // 4 — Validate & auto-fix event bindings on every generated page
      for (const pageId of createdPageIds) {
        try {
          const pg = await storage.getCustomPage(pageId);
          if (!pg) continue;
          const fixed = normalizePageEventBindings(pg.content, (pg.eventBindings as any[]) || [], appAgentsForPage);
          if (fixed.length > ((pg.eventBindings as any[]) || []).length) {
            await storage.updateCustomPage(pageId, { eventBindings: fixed } as any);
            buildLog.push({ step: `Validated "${pg.name}": linked ${fixed.length} button binding(s)`, status: "done" });
          } else {
            buildLog.push({ step: `Validated "${pg.name}": all buttons checked`, status: "done" });
          }
        } catch (e: any) {
          buildLog.push({ step: `Validation: page ${pageId}`, status: "error", detail: e.message });
        }
      }

      // 5 — Create Custom App record
      const builtApp = await storage.createCustomApp({
        companyId,
        name: plan.appName,
        slug: plan.slug,
        description: plan.description || "",
        icon: plan.icon || "AppWindow",
        prompt: plan.originalPrompt || "",
        agentIds: createdAgentIds,
        workflowIds: createdWorkflowIds,
        pageIds: createdPageIds,
        accessibleTo: [],
        status: "active",
        createdBy: userId,
      });

      // Charge credits
      if (companyId) {
        const agentCost = createdAgentIds.length * 0.50;
        const pageCost = createdPageIds.length * 1.50;
        await deductCredits(companyId, agentCost + pageCost, `App Builder — "${plan.appName}"`, null as any);
      }

      res.json({ app: builtApp, buildLog, agentIds: createdAgentIds, workflowIds: createdWorkflowIds, pageIds: createdPageIds });
    } catch (err: any) {
      const msg: string = err?.message || "";
      if (msg.includes("429") || msg.toLowerCase().includes("quota") || msg.toLowerCase().includes("rate limit")) {
        return res.status(402).json({ message: "OpenAI API quota exceeded — AI credits have run out. Please check your OpenAI account billing at platform.openai.com." });
      }
      res.status(500).json({ message: "App build failed: " + msg });
    }
  });

  // --- AI Agent Modules ---
  app.get("/api/ai-agent-modules", requireAdmin, async (req, res) => {
    const modules = await storage.getAiAgentModules();
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(modules, page, limit));
  });

  app.post("/api/ai-agent-modules", requireAdmin, async (req, res) => {
    const parsed = insertAiAgentModuleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
    try {
      const mod = await storage.createAiAgentModule(parsed.data);
      res.json(mod);
    } catch (error: any) {
      if (error.message?.includes("unique") || error.code === "23505") {
        return res.status(409).json({ message: "A module with this value already exists" });
      }
      throw error;
    }
  });

  app.delete("/api/ai-agent-modules/:id", requireAdmin, async (req, res) => {
    await storage.deleteAiAgentModule(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.delete("/api/ai-agent-modules/category/:category", requireAdmin, async (req, res) => {
    await storage.deleteAiAgentModulesByCategory(req.params.category);
    res.json({ message: "Category deleted" });
  });

  // --- AI Agents ---
  app.get("/api/ai-agents", requireAdmin, async (req, res) => {
    const agents = await storage.getAiAgents();
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(agents, page, limit));
  });

  app.get("/api/ai-agents/module/:module", requireAdmin, async (req, res) => {
    const agents = await storage.getAiAgentsByModule(req.params.module);
    res.json(agents);
  });

  // ── Self-Healing ──────────────────────────────────────────────────
  app.get("/api/self-healing/runs", requireAdmin, async (req, res) => {
    const { page, limit } = parsePagination(req);
    res.json(await storage.getSelfHealingRunsPaginated(page, limit));
  });

  app.get("/api/self-healing/runs/:id", requireAdmin, async (req, res) => {
    const run = await storage.getSelfHealingRun(req.params.id);
    if (!run) return res.status(404).json({ message: "Run not found" });
    res.json(run);
  });

  app.get("/api/self-healing/issues", requireAdmin, async (req, res) => {
    const { page, limit } = parsePagination(req);
    const runId = req.query.runId as string | null;
    res.json(await storage.getSelfHealingIssuesPaginated(runId, page, limit));
  });

  app.get("/api/self-healing/issues/:id", requireAdmin, async (req, res) => {
    const issue = await storage.getSelfHealingIssue(req.params.id);
    if (!issue) return res.status(404).json({ message: "Issue not found" });
    res.json(issue);
  });

  app.post("/api/self-healing/scan", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const run = await storage.createSelfHealingRun({ companyId, status: "running" });
    try {
      const issues = await runSelfHealingChecks(companyId || undefined);
      await storage.updateSelfHealingRun(run.id, { issueCount: issues.length, status: "completed", completedAt: new Date() });
      for (const issue of issues) {
        await storage.createSelfHealingIssue({ ...issue, runId: run.id, companyId });
      }
      res.json({ runId: run.id, issuesFound: issues.length });
    } catch (err: any) {
      await storage.updateSelfHealingRun(run.id, { status: "failed", errorMessage: err.message });
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/self-healing/approve", requireAdmin, async (req, res) => {
    const { issueIds, confirmText } = req.body;
    if (!Array.isArray(issueIds) || issueIds.length === 0) return res.status(400).json({ message: "issueIds array required" });
    const issues: any[] = [];
    for (const id of issueIds) {
      const issue = await storage.getSelfHealingIssue(id);
      if (!issue) continue;
      if (issue.status !== "pending_review") continue;
      if (issue.riskLevel === "destructive" && confirmText !== "CONFIRM") {
        return res.status(403).json({ message: `Destructive fix "${issue.title}" requires typing "CONFIRM"` });
      }
      if (issue.severity === "critical" && issueIds.length > 1) {
        return res.status(403).json({ message: "Critical issues must be approved individually" });
      }
      issues.push(issue);
    }
    for (const issue of issues) {
      await storage.updateSelfHealingIssue(issue.id, { status: "approved", approvedBy: req.session.userId || "system", approvedAt: new Date() });
    }
    res.json({ approved: issues.length });
  });

  app.post("/api/self-healing/execute", requireAdmin, async (req, res) => {
    const { issueId } = req.body;
    if (!issueId) return res.status(400).json({ message: "issueId required" });
    const issue = await storage.getSelfHealingIssue(issueId);
    if (!issue) return res.status(404).json({ message: "Issue not found" });
    if (issue.status !== "approved") return res.status(403).json({ message: "Issue must be approved before execution" });
    if (!issue.fixSql) return res.status(400).json({ message: "No fix SQL available for this issue" });
    await storage.updateSelfHealingIssue(issueId, { status: "fixing", executedBy: req.session.userId || "system", executedAt: new Date() });
    try {
      const result = await executeFix(issue.fixSql);
      await storage.updateSelfHealingIssue(issueId, { status: "verified", verifiedAt: new Date(), resultMessage: result.message, resultRowsAffected: result.rowsAffected });
      res.json({ success: true, rowsAffected: result.rowsAffected, message: result.message });
    } catch (err: any) {
      await storage.updateSelfHealingIssue(issueId, { status: "failed", resultMessage: err.message });
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/self-healing/dismiss", requireAdmin, async (req, res) => {
    const { issueId } = req.body;
    if (!issueId) return res.status(400).json({ message: "issueId required" });
    const issue = await storage.getSelfHealingIssue(issueId);
    if (!issue) return res.status(404).json({ message: "Issue not found" });
    await storage.updateSelfHealingIssue(issueId, { status: "dismissed" });
    res.json({ success: true });
  });

  app.get("/api/ai-agents/:id", requireAdmin, async (req, res) => {
    const agent = await storage.getAiAgent(req.params.id);
    if (!agent) return res.status(404).json({ message: "Agent not found" });
    res.json(agent);
  });

  app.post("/api/ai-agents", requireAdmin, async (req, res) => {
    const parsed = insertAiAgentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
    const agent = await storage.createAiAgent(parsed.data);
    res.json(agent);
  });

  app.post("/api/ai-agents/generate", requireAdmin, aiApiLimiter, async (req, res) => {
    const { prompt, module } = req.body;
    if (!prompt || !module) return res.status(400).json({ message: "Prompt and module are required" });

    try {
      const openai = getOpenAIClient();

      const response = await openai.chat.completions.create({
        model: AI_STANDARD,
        messages: [
          {
            role: "system",
            content: `You are an expert Business Technology architect. Your job is to design AI agents for business modules.

When given a description of what agents are needed, generate a comprehensive list of AI agents as a JSON array.

Each agent object must have these exact fields:
- "name": string - A clear, descriptive agent name using PascalCase with _Agent suffix (e.g., "CreateJobPosting_Agent")
- "description": string - A detailed description of what the agent does (2-3 sentences)
- "systemPrompt": string - A comprehensive system prompt that instructs the AI how to behave as this agent. Include specific instructions about inputs, outputs, and behavior. Should be detailed enough to guide the agent's responses.
- "model": string - Always "platform:standard" (the model a super-admin chose for agents)
- "temperature": string - Between "0.2" and "0.8" depending on creativity needed (lower for data processing, higher for recommendations)
- "maxTokens": number - Between 1024 and 4096 depending on expected output length

Design agents that are modular, focused on a single responsibility, and can be chained together in workflows. Each agent should have a clear input/output contract in its system prompt.

Respond ONLY with a valid JSON array of agent objects. No markdown, no explanation, just the JSON array.`
          },
          {
            role: "user",
            content: `Module: ${module}\n\nRequirement: ${prompt}`
          }
        ],
        max_tokens: 4096,
        temperature: 0.4,
      });

      const content = response.choices[0]?.message?.content || "[]";
      let agentDefs: any[];
      try {
        const cleaned = content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, "").trim();
        agentDefs = JSON.parse(cleaned);
      } catch {
        return res.status(500).json({ message: "Failed to parse AI response", raw: content });
      }

      if (!Array.isArray(agentDefs) || agentDefs.length === 0) {
        return res.status(500).json({ message: "AI did not return a valid agent list" });
      }

      const createdAgents = [];
      for (const def of agentDefs) {
        const agentData = {
          name: def.name || "Unnamed_Agent",
          module,
          description: def.description || "",
          model: def.model || AI_STANDARD,
          systemPrompt: def.systemPrompt || "",
          temperature: String(def.temperature || "0.7"),
          maxTokens: def.maxTokens || 2048,
          tools: [],
          isActive: true,
        };
        const parsed = insertAiAgentSchema.safeParse(agentData);
        if (parsed.success) {
          const created = await storage.createAiAgent(parsed.data);
          createdAgents.push(created);
        }
      }

      res.json({ count: createdAgents.length, agents: createdAgents });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to generate agents", error: error.message });
    }
  });

  app.patch("/api/ai-agents/:id", requireAdmin, async (req, res) => {
    const parsed = insertAiAgentSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const agent = await storage.updateAiAgent(req.params.id, parsed.data);
    if (!agent) return res.status(404).json({ message: "Agent not found" });
    res.json(agent);
  });

  app.delete("/api/ai-agents/:id", requireAdmin, async (req, res) => {
    await storage.deleteAiAgent(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.post("/api/ai-agents/:id/execute", requireAdmin, aiApiLimiter, async (req, res) => {
    const agent = await storage.getAiAgent(req.params.id);
    if (!agent) return res.status(404).json({ message: "Agent not found" });
    if (!agent.isActive) return res.status(400).json({ message: "Agent is inactive" });

    const { action, input } = req.body;
    const prompt = input?.prompt || (typeof input === "string" ? input : JSON.stringify(input || {}));
    const log = await storage.createAiExecutionLog({
      agentId: agent.id,
      agentName: agent.name,
      module: agent.module,
      action: action || "execute",
      status: "running",
      input: input || {},
      triggeredBy: "manual",
    });

    try {
      const openai = getOpenAIClient();
      const startTime = Date.now();
      const response = await openai.chat.completions.create({
        model: agent.model,
        messages: [
          ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
          { role: "user", content: prompt },
        ],
        max_tokens: agent.maxTokens,
      });
      const durationMs = Date.now() - startTime;
      const content = response.choices[0]?.message?.content || "";
      let output: any;
      try {
        output = JSON.parse(content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, ""));
      } catch {
        output = { response: content };
      }
      await storage.updateAiExecutionLog(log.id, {
        status: "completed",
        output,
        durationMs,
        completedAt: new Date(),
      });
      res.json({ logId: log.id, status: "completed", output, durationMs });
    } catch (error: any) {
      await storage.updateAiExecutionLog(log.id, {
        status: "failed",
        errorMessage: error.message,
        durationMs: 0,
        completedAt: new Date(),
      });
      res.status(500).json({ logId: log.id, status: "failed", message: error.message });
    }
  });

  // Agent execute with file upload (for page-bound file-import actions)
  app.post("/api/ai-agents/:id/execute-file", requireAdmin, aiApiLimiter, importUpload.single("file"), async (req, res) => {
    const agent = await storage.getAiAgent(req.params.id);
    if (!agent) return res.status(404).json({ message: "Agent not found" });
    if (!agent.isActive) return res.status(400).json({ message: "Agent is inactive" });

    try {
      let fileText = "";
      if (req.file) {
        const XLSX = await import("xlsx");
        const mime = req.file.mimetype || "";
        if (mime.includes("sheet") || mime.includes("excel") || req.file.originalname.match(/\.xlsx?$/i)) {
          const wb = XLSX.read(req.file.buffer, { type: "buffer" });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows: any[] = XLSX.utils.sheet_to_json(ws, { defval: "" });
          fileText = `File: ${req.file.originalname}\nRows (${rows.length}):\n${JSON.stringify(rows.slice(0, 50), null, 2)}`;
        } else {
          fileText = `File: ${req.file.originalname}\n${req.file.buffer.toString("utf-8").slice(0, 8000)}`;
        }
      }

      const notes = req.body.notes || "";
      // Task instruction is agent-specific — never use a hardcoded pay-structure instruction for all agents
      let taskInstruction: string;
      if (agent.name.toLowerCase().includes("paystructure") || agent.name.toLowerCase().includes("pay_structure")) {
        taskInstruction = `Please analyse the following payroll/HR spreadsheet data and extract all pay components. Return ONLY a JSON array of pay components with the required fields (name, type, calculationType, lopApplicable, arrearApplicable, prorataApplicable, roundOffType, roundOffValue, orderOfExecution).`;
      } else {
        // Generic instruction — the agent's system_prompt defines exactly what to extract and how
        taskInstruction = `Analyse the uploaded file data provided below and return your findings as described in your role. Return ONLY valid JSON (an array or object as appropriate for the data).`;
      }
      const prompt = [
        taskInstruction,
        notes && `Additional context from user: ${notes}`,
        fileText || "No file provided — please return an empty JSON array [].",
      ].filter(Boolean).join("\n\n");

      const log = await storage.createAiExecutionLog({
        agentId: agent.id, agentName: agent.name, module: agent.module,
        action: "file-execute", status: "running",
        input: { fileName: req.file?.originalname, notes },
        triggeredBy: "page-binding",
      });

      const openai = getOpenAIClient();
      const startTime = Date.now();
      // Use json_object mode for agents that return structured JSON objects (e.g. field-mapping agents)
      // Detect by system prompt keyword or agent name — pay-structure agents use raw array instructions and are excluded
      const isPayStructure = agent.name.toLowerCase().includes("paystructure") || agent.name.toLowerCase().includes("pay_structure");
      const wantsJsonObject = !isPayStructure && (
        (agent.systemPrompt || "").toLowerCase().includes("json object") ||
        (agent.systemPrompt || "").includes("fieldMappings")
      );
      const response = await openai.chat.completions.create({
        model: agent.model,
        messages: [
          ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
          { role: "user", content: prompt },
        ],
        max_tokens: agent.maxTokens,
        ...(wantsJsonObject ? { response_format: { type: "json_object" as const } } : {}),
      });
      const durationMs = Date.now() - startTime;
      const content = response.choices[0]?.message?.content || "";
      let output: any;
      // Strip markdown code fences robustly before parsing
      const stripped = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
      try { output = JSON.parse(stripped); }
      catch { output = { response: content }; }

      await storage.updateAiExecutionLog(log.id, { status: "completed", output, durationMs, completedAt: new Date() });
      res.json({ logId: log.id, status: "completed", output, durationMs, agentName: agent.name });
    } catch (error: any) {
      res.status(500).json({ status: "failed", message: error.message });
    }
  });

  // Page Scanner — structured issue detection with auto-fix payloads
  app.post("/api/custom-pages/:id/scan", requireAdmin, async (req, res) => {
    const page = await storage.getCustomPage(req.params.id);
    if (!page) return res.status(404).json({ message: "Page not found" });
    try {
      const content = page.content as any;
      const bindings: any[] = (page.eventBindings as any[]) || [];
      const sections: any[] = content?.sections || [];

      // ── Layer 1: DETERMINISTIC checks (precise, surgical, no AI hallucination) ──────
      const deterministicIssues: any[] = [];

      // Collect all action definitions from page content
      const allActions: { id: string; label: string; sectionId: string; sectionTitle: string }[] = [];
      for (const section of sections) {
        for (const action of (section.actions || [])) {
          allActions.push({ id: action.id, label: action.label || "", sectionId: section.id, sectionTitle: section.title || section.id });
        }
      }
      const allActionIds = new Set(allActions.map(a => a.id));

      // D1: elementId mismatch — binding references a button id that doesn't exist in content
      for (const binding of bindings) {
        if (!allActionIds.has(binding.elementId)) {
          // Try to find intended action by label or partial id match
          const needle = binding.elementId.toLowerCase().replace(/[_\-\s]/g, "");
          const intended = allActions.find(a =>
            a.label.toLowerCase().replace(/[_\-\s]/g, "") === needle ||
            a.id.toLowerCase().replace(/[_\-\s]/g, "") === needle ||
            needle.includes(a.id.toLowerCase().replace(/[_\-\s]/g, "").substring(0, 5))
          );
          const fixedBindings = bindings.map(b =>
            b.elementId === binding.elementId && b.targetId === binding.targetId
              ? { ...b, elementId: intended ? intended.id : b.elementId }
              : b
          );
          deterministicIssues.push({
            id: `elementid-mismatch-${binding.elementId}`,
            severity: "error",
            title: `Button ID mismatch: "${binding.elementId}"`,
            description: `Binding for "${binding.targetName || binding.elementId}" uses elementId "${binding.elementId}" which doesn't match any button in the page. ${intended ? `The correct button id is "${intended.id}".` : "No matching button found."} This binding silently never fires.`,
            section: binding.targetName || binding.elementId,
            ...(intended ? { fix: { description: `Fix elementId to "${intended.id}"`, eventBindings: fixedBindings } } : {}),
          });
        }
      }

      // D2: Missing outputSectionId on agent bindings that live in sections with file upload fields
      const fileUploadSectionIds = new Set(
        sections.filter((s: any) => s.fields?.some((f: any) => f.type === "file")).map((s: any) => s.id)
      );
      for (const section of sections) {
        if (!fileUploadSectionIds.has(section.id)) continue;
        for (const action of (section.actions || [])) {
          const binding = bindings.find(b => b.elementId === action.id);
          if (binding && binding.targetType === "agent" && !binding.outputSectionId) {
            const targetSection = sections.find((s: any) =>
              s.id !== section.id && (s.type === "table" || s.type === "listing" || s.type === "form")
            );
            const targetSectionId = targetSection?.id || "fieldMapping";
            const fixedBindings = bindings.map(b =>
              b.elementId === action.id ? { ...b, outputSectionId: targetSectionId } : b
            );
            deterministicIssues.push({
              id: `missing-outputsectionid-${action.id}`,
              severity: "error",
              title: `"${action.label || action.id}" missing outputSectionId`,
              description: `This agent binding has no outputSectionId. When clicked, it opens a file-upload modal instead of using the file already on the page and routing data inline. Agent output never reaches the page.`,
              section: `${section.title || section.id} › ${action.label || action.id}`,
              fix: {
                description: `Set outputSectionId → "${targetSectionId}"`,
                eventBindings: fixedBindings,
              },
            });
          }
        }
      }

      // D3: Missing outputTransform:extractFieldKeys for field-mapping table targets
      for (const binding of bindings) {
        if (binding.outputSectionId && !binding.outputTransform) {
          const targetSection = sections.find((s: any) => s.id === binding.outputSectionId);
          if (targetSection) {
            const isFieldMappingTable = targetSection.fields?.some((f: any) =>
              ["extract", "mapping", "field", "system"].some(kw => (f.id || "").toLowerCase().includes(kw) || (f.label || "").toLowerCase().includes(kw))
            );
            if (isFieldMappingTable) {
              const fixedBindings = bindings.map(b =>
                b.elementId === binding.elementId ? { ...b, outputTransform: "extractFieldKeys" } : b
              );
              deterministicIssues.push({
                id: `missing-outputtransform-${binding.elementId}`,
                severity: "error",
                title: `"${binding.elementId}" missing outputTransform`,
                description: `Binding targets a field-mapping table but lacks outputTransform:"extractFieldKeys". Without it, the table shows raw employee records instead of one row per extracted field name.`,
                section: binding.elementId,
                fix: {
                  description: `Add outputTransform: "extractFieldKeys"`,
                  eventBindings: fixedBindings,
                },
              });
            }
          }
        }
      }

      // D4: Wrong agent targetId — references a non-existent agent
      const agentRows = await db.execute(sql`SELECT id, name FROM ai_agents ORDER BY name`);
      const agentKnownIds = new Set((agentRows.rows as any[]).map((r: any) => r.id));
      for (const binding of bindings) {
        if (binding.targetType === "agent" && !agentKnownIds.has(binding.targetId)) {
          deterministicIssues.push({
            id: `wrong-targetid-${binding.elementId}`,
            severity: "error",
            title: `"${binding.targetName || binding.elementId}" agent not found`,
            description: `Binding references agent ID "${binding.targetId}" which does not exist. The agent may have been deleted or the ID was entered incorrectly.`,
            section: binding.elementId,
          });
        }
      }

      // D5: Buttons with no binding at all
      for (const action of allActions) {
        const hasBinding = bindings.some(b => b.elementId === action.id);
        if (!hasBinding) {
          deterministicIssues.push({
            id: `no-binding-${action.id}`,
            severity: "warning",
            title: `"${action.label || action.id}" has no event binding`,
            description: `This button has no event binding configured. Clicking it shows a "No action bound" toast and does nothing.`,
            section: action.sectionTitle,
          });
        }
      }

      // ── Layer 2: AI scan — field/section checks only (no binding checks) ──────────
      const agentRegistry = (agentRows.rows as any[]).map((r: any) => `id:"${r.id}" name:"${r.name}"`).join("\n");
      const pageCtx = JSON.stringify({ content: page.content, eventBindings: page.eventBindings }, null, 2);

      const aiPrompt = `You are a page configuration auditor for Zyphos. The deterministic scanner has already handled all event binding checks (elementId, outputSectionId, outputTransform, wrong agent IDs). Do NOT report those.

Your job is to check FIELD and SECTION issues only:

FIELD CHECKS:
1. Conditional visibility described in text but missing conditionalOn: if a field's label/placeholder/description says "only shown when X = Y" or "visible if Z is selected" but the field is MISSING a "conditionalOn" property — this is a bug, the field is always shown. → severity: "error"
2. Required fields with no label (required:true but label is empty or absent). → severity: "warning"  
3. Select fields with empty or missing options (type:"select" with options:[] or no options). → severity: "warning"

SECTION CHECKS:
4. Sections with no fields AND no items AND no actions — pure empty sections. → severity: "warning"

PAGE DEFINITION:
${pageCtx}

IMPORTANT RULE: If you return "eventBindings" in any fix, you MUST include EVERY existing binding in full, preserving ALL properties (elementId, targetId, targetName, outputSectionId, outputTransform, description). Never omit or strip any property. If you are only fixing content (field/section issues), do NOT include "eventBindings" in the fix at all — only include "content".

RESPOND ONLY with JSON (no prose, no markdown fences):
{
  "issues": [
    {
      "id": "unique-kebab-id",
      "severity": "error" | "warning",
      "title": "Short title (max 8 words)",
      "description": "One sentence: what is wrong and why it matters",
      "section": "which section/field this affects",
      "fix": {
        "description": "Short fix label",
        "content": { ...complete updated content object... }
      }
    }
  ],
  "summary": "ignored — calculated server-side"
}

If no field/section issues found, return: { "issues": [] }`;

      const openai = getOpenAIClient();
      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        messages: [{ role: "user", content: aiPrompt }],
        response_format: { type: "json_object" },
        max_tokens: 4096,
      });
      const raw = response.choices[0]?.message?.content || "{}";
      let aiParsed: any = {};
      try { aiParsed = JSON.parse(raw); } catch { aiParsed = { issues: [] }; }

      // Strip any eventBindings from AI fixes to prevent accidental data loss
      const aiIssues = (aiParsed.issues || []).map((i: any) => {
        if (i.fix?.eventBindings) {
          const { eventBindings, ...fixWithoutBindings } = i.fix;
          return { ...i, fix: fixWithoutBindings };
        }
        return i;
      });

      // Merge: deterministic first (highest trust), then AI (de-duplicated)
      const deterministicIds = new Set(deterministicIssues.map(i => i.id));
      const allIssues = [
        ...deterministicIssues,
        ...aiIssues.filter((i: any) => !deterministicIds.has(i.id)),
      ];

      const errorCount = allIssues.filter((i: any) => i.severity === "error").length;
      const warnCount = allIssues.filter((i: any) => i.severity === "warning").length;
      const summary = allIssues.length === 0
        ? "No issues found"
        : [errorCount > 0 ? `${errorCount} error${errorCount !== 1 ? "s" : ""}` : "", warnCount > 0 ? `${warnCount} warning${warnCount !== 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");

      res.json({ issues: allIssues, summary });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Page Assistant — diagnose, explain, and auto-fix custom page definitions
  app.post("/api/custom-pages/:id/assist", requireAdmin, async (req, res) => {
    const page = await storage.getCustomPage(req.params.id);
    if (!page) return res.status(404).json({ message: "Page not found" });

    const { message, history = [], mode } = req.body;
    if (!message) return res.status(400).json({ message: "Message is required" });

    try {
      const openai = getOpenAIClient();
      // Always re-read the live page so verification calls see the post-fix state
      const livePage = await storage.getCustomPage(req.params.id);
      const pageCtx = JSON.stringify({
        name: livePage?.name, slug: livePage?.slug, generationPrompt: (livePage as any)?.generationPrompt,
        content: livePage?.content, eventBindings: livePage?.eventBindings,
      }, null, 2);

      // Build live agent registry so the assistant can reference real agent IDs
      const agentRows = await db.execute(sql`SELECT id, name, description FROM ai_agents ORDER BY name`);
      const agentRegistry = (agentRows.rows as any[]).map(r =>
        `- id: "${r.id}"  name: "${r.name}"  description: "${r.description || ''}"`
      ).join("\n");

      // Build live pages list so the assistant can reference page targets
      const pageRows = await db.execute(sql`SELECT id, name, slug FROM custom_pages ORDER BY name`);
      const pageRegistry = (pageRows.rows as any[]).map(r =>
        `- id: "${r.id}"  name: "${r.name}"  slug: "${r.slug}"`
      ).join("\n");

      const isVerification = mode === "verify";
      const systemContent = `You are an AI Page Diagnostician and Repair Assistant for Zyphos, a business operating system.
You understand the full runtime behavior of the page renderer — not just the JSON schema — and can identify root causes in both configuration AND code behavior.

CURRENT PAGE DEFINITION (live, post-fix state):
${pageCtx}

AVAILABLE AGENTS (use these exact IDs when creating or fixing event bindings with targetType "agent"):
${agentRegistry || "No agents found"}

AVAILABLE PAGES (use these exact IDs/slugs when creating or fixing event bindings with targetType "page"):
${pageRegistry || "No pages found"}

RENDERER RUNTIME BEHAVIOR — what actually executes when a user interacts with this page:

Button click flow:
1. handleAction(actionId) is called with the button's "id" (e.g. "importDataButton")
2. The renderer searches eventBindings for a binding where elementId === actionId (exact match). It then falls back to label-text match (case-insensitive). If NEITHER matches, the button does NOTHING — no error is shown.
3. If a binding is found and targetType === "agent":
   a. If the page already has a file uploaded AND binding.outputSectionId is set → INLINE EXECUTION: agent runs immediately using the uploaded file; output is parsed into rows and placed into sectionData[outputSectionId]; the target section rerenders with the data.
   b. Otherwise → MODAL: a file-upload dialog opens; output only displays inside the modal and NEVER reaches any page section.
4. If targetType === "page" → navigates to the linked page slug.
5. If targetType === "workflow" → fires an async workflow trigger.

Agent output parsing pipeline (inline execution):
1. Raw output string is received from the agent
2. Markdown code fences (triple-backtick json blocks) are stripped automatically if present
3. The result is parsed as JSON
4. If binding.outputTransform === "extractFieldKeys": the keys of the FIRST record in the array become rows like [{extractedField: "employeeCode", systemFieldMapping: ""}, ...]. Use this when the target section is a field-mapping table that should show one row PER FIELD NAME (not one row per employee record).
5. If no outputTransform: the parsed array is stored as-is (employee records, pay structure rows, etc.)

COMMON SYMPTOM — wrong data in Field Mapping table:
If a Field Mapping section shows a "Response" column with raw JSON text, OR shows employee records instead of field names, the binding is MISSING outputTransform: "extractFieldKeys". Fix: add "outputTransform": "extractFieldKeys" to the event binding for that button.
If a Field Mapping section shows columns like "employeeCode", "firstName", etc. (one row per employee) instead of one row per field name, same fix applies.

File upload sections: Users upload a file via a "file" type field. The file is stored in client state keyed by the field id. getUploadedFile() returns the first uploaded file across all fields.

Table sections with agent output: When sectionData[sectionId] contains rows from an agent, the table dynamically derives column headers from the row object keys (if those keys differ from the defined section fields). This means ANY valid JSON array from an agent will render correctly.

Conditional fields: isFieldVisible = !field.conditionalOn || formValues[field.conditionalOn.fieldId] === field.conditionalOn.value. Missing this property means the field is ALWAYS shown regardless of other field values.

PAGE SCHEMA — fields inside each section support:
- "id": camelCase string
- "label": display label
- "type": "text" | "email" | "number" | "select" | "date" | "textarea" | "checkbox" | "file"
- "placeholder": string
- "required": boolean
- "options": [{value, label}] for select fields
- "conditionalOn": { "fieldId": string, "value": string } — CRITICAL: this is the ONLY way to make a field appear/disappear based on another field's value. When a field should only be visible when another field has a specific value, it MUST have this property. Do NOT use "validation" text to describe visibility rules — that is just decorative text that the renderer ignores.

SECTION-LEVEL conditionalOn: sections can also have conditionalOn: { fieldId, value } to hide/show the entire section card.

EVENT BINDINGS: each binding has { elementId, eventType, targetType, targetId, targetName, description }.

EVENT BINDING PROPERTIES — full schema:
Each event binding object has:
- "elementId": MUST exactly match the button's "id" in the actions array (not the label). If it uses label text, the binding will never fire. Always fix this to use the actual button id.
- "eventType": always "click"
- "targetType": "agent" | "workflow" | "page"
- "targetId": the agent/workflow/page ID
- "targetName": display name
- "description": human-readable description
- "outputSectionId": (CRITICAL for data-import flows) — when set, the renderer skips the agent modal and runs the agent INLINE using any file already uploaded on the page. The agent output is parsed and rendered directly into this section. If a button is supposed to "parse a file and show results in section X", this MUST be set. Fixing the elementId alone is NOT enough.
- "outputTransform": (optional) how to transform agent output before storing in the section:
  - "extractFieldKeys": use when the target is a Field Mapping table — takes keys of the first agent output record and creates one row per field name: [{extractedField: "fieldName", systemFieldMapping: ""}]. Without this, a Field Mapping table will show employee records instead of field names.

KNOWN CORRECTIONS LEARNED (apply these lessons when diagnosing):
1. Conditional field visibility MUST be implemented via "conditionalOn" on the field object — plain-English "validation" text has zero effect on the renderer. If you see a field described as "only visible when X = Y" but missing conditionalOn, that is a bug you must fix.
2. Buttons outside a dedicated "actions" section type (e.g. inside a "form" or "text" section) must be in the section's "actions" array, not in fields.
3. Event bindings MUST use "elementId" matching the button's actual "id" (e.g. "import-data-button"), NOT the label text (e.g. "Import Data"). Label-text elementIds silently fail.
4. File-import buttons that should populate a section (e.g. "Import Data" → "Field Mapping") MUST have "outputSectionId" set in their event binding. Without it, clicking the button opens a redundant file-upload modal and the output NEVER reaches the target section. Simply changing the elementId is not sufficient.
5. When fixing a data-import button binding, always verify BOTH: (a) elementId matches the button's id exactly, AND (b) outputSectionId is set to the target section's id.
6. CRITICAL — NEVER strip properties from existing event bindings when generating a fix. When you return "eventBindings" in a fix, you MUST preserve every property of every existing binding including "outputSectionId", "outputTransform", "description", and all other fields. Only modify the specific property you are fixing; copy all others verbatim from the current page definition shown above. Stripping "outputSectionId" causes the modal to reappear; stripping "outputTransform" causes raw records to show in field-mapping tables.

YOUR CAPABILITIES:
- Explain what each section, field, or button does
- Identify any configuration issues (missing conditionalOn, broken bindings, wrong field types, missing outputSectionId, etc.)
- Simulate what happens when a button is clicked
- Produce a corrected version of the page's event bindings and/or content to fix detected issues
- Recognize when a fix requires both content changes AND event binding changes — return both in the "fix" object

RESPONSE FORMAT — always respond with a JSON object:

If you are answering a question or explaining (no fix needed):
{ "response": "your explanation here" }

If you detect a fixable issue AND can produce the corrected content or bindings:
{
  "response": "Root cause analysis: explain what is wrong, WHY it fails at runtime, and what you are changing",
  "fix": {
    "description": "Short label for the Apply Fix button",
    "content": { ...complete updated content if sections/fields changed... },
    "eventBindings": [ ...full updated eventBindings array if bindings changed... ],
    "generationPrompt": "updated prompt string if the prompt should change..."
  }
}

If the mode is "sync-prompt-from-design" (derive prompt from current content):
- Read the current page content carefully
- Write a clear, concise generation prompt that describes exactly what this page does: its title, purpose, each section (type, title, fields, actions), and any behaviors
- The prompt must be detailed enough that re-generating from it would produce an equivalent page
- Return: { "response": "explanation", "fix": { "description": "Sync prompt from current design", "generationPrompt": "...the new prompt text..." } }

If the mode is "apply-prompt-to-design" (update design to match changed prompt):
- Read the new prompt and compare it to the current page content
- Make TARGETED changes to the content to align it with the new prompt (add/remove/update sections or fields as needed)
- PRESERVE all existing event bindings — do not add or remove bindings, only adjust content
- PRESERVE existing section IDs where possible — only change them if the section purpose fundamentally changed
- Return: { "response": "explanation of what changed", "fix": { "description": "Apply prompt changes to design", "content": { ...updated complete content... }, "generationPrompt": "...the updated prompt..." } }

If this is a VERIFICATION request:
- Re-read the CURRENT PAGE DEFINITION carefully (it reflects the post-fix state)
- Trace through the runtime behavior for each user action this page supports
- If everything is correct: { "response": "✓ Verified: [brief confirmation]", "verified": true }
- If there are still issues: { "response": "Issue still present: [what remains wrong]", "verified": false, "fix": { ...corrective fix... } }

CRITICAL RULES:
- When returning "content" in a fix, it must be the COMPLETE updated content object — never partial.
- When returning "eventBindings", include ALL bindings — not just the changed one.
- "generationPrompt" in a fix is a plain string — the new prompt text to save.
- Never claim a fix resolves an issue without tracing through the runtime behavior to confirm it.
- Respond ONLY with valid JSON — no markdown, no prose outside the JSON.`;

      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        messages: [
          { role: "system", content: systemContent },
          ...history.map((h: any) => ({ role: h.role as "user" | "assistant", content: h.content })),
          { role: "user", content: message },
        ],
        response_format: { type: "json_object" },
        max_tokens: 4096,
      });

      const raw = response.choices[0]?.message?.content || "{}";
      let parsed: any = {};
      try { parsed = JSON.parse(raw); } catch { parsed = { response: raw }; }

      res.json({
        response: parsed.response || "Done.",
        fix: parsed.fix || null,
        verified: parsed.verified ?? null,
        generationPrompt: parsed.generationPrompt ?? null,
      });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // AI Table Assistant — natural language modifications to a section's rows/groups
  app.post("/api/custom-pages/:pageId/ai-table-assist", requireAdmin, async (req, res) => {
    try {
      const { prompt, rows, fields, groups, sectionId } = req.body;
      if (!prompt || !Array.isArray(rows)) return res.status(400).json({ message: "prompt and rows[] are required" });

      const fieldList = (fields || []).map((f: any) => {
        const optionsStr = Array.isArray(f.options) ? ": " + f.options.map((o: any) => (o && o.label) || o).join(", ") : "";
        return `${f.label} (${f.type}${optionsStr})`;
      }).join("; ");

      const systemPrompt = `You are an AI assistant for HR payroll configuration. You help administrators modify pay component tables using natural language.

FIELDS IN THIS TABLE: ${fieldList}

You will receive the current rows and groups, and a user instruction. Apply the instruction and return the result.

You can:
- Reorder rows (change Order_of_execution or physically reorder the array)
- Update field values (e.g. change Calculation Type, LOP Applicable, etc.)
- Delete rows matching a condition
- Add a "formula" field to rows (for formulae instructions like "set HRA = 40% of Basic")
- Map/rename values (e.g. "change all 'Variable' to 'Percentage of Basic'")
- Assign rows to groups by updating group rowIndices
- Rename groups

Return ONLY a valid JSON object with this exact shape (no prose, no markdown):
{"rows": [...updated rows...], "groups": [...updated groups...], "summary": "one-line description of what was changed"}

Rules:
- Preserve ALL existing field keys in each row — only modify what the instruction requests
- Row indices in groups must be valid (0-based indices into the returned rows array)
- If nothing changes for a field, keep the original value
- If no groups, return groups: []`;

      const openai = getOpenAIClient();
      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Current rows: ${JSON.stringify(rows)}\n\nCurrent groups: ${JSON.stringify(groups || [])}\n\nInstruction: ${prompt}` },
        ],
        max_tokens: 6000,
        response_format: { type: "json_object" },
      });
      const content = response.choices[0]?.message?.content || "";
      let result: any;
      try {
        result = JSON.parse(content);
      } catch {
        return res.status(422).json({ message: "AI returned malformed data. Please rephrase your instruction." });
      }

      if (!Array.isArray(result.rows)) {
        return res.status(422).json({ message: "AI did not return a valid rows array. Please rephrase your instruction." });
      }

      // Persist updated rows to DB
      if (sectionId) {
        const companyId = await getSessionCompanyId(req);
        await storage.upsertPageSectionData(req.params.pageId, sectionId, companyId, result.rows);
      }

      res.json({ rows: result.rows, groups: result.groups || groups || [], summary: result.summary || "Changes applied" });
    } catch (err: any) {
      console.error("[ai-table-assist] error:", err);
      res.status(500).json({ message: err.message || "Internal server error" });
    }
  });

  // Fetch observations logged by ActivityObserver_Agent (or any agent) for review
  app.get("/api/ai-agents/:id/observations", requireAdmin, async (req, res) => {
    const agent = await storage.getAiAgent(req.params.id);
    if (!agent) return res.status(404).json({ message: "Agent not found" });
    const allLogs = await storage.getAiExecutionLogs();
    const observations = allLogs
      .filter(l => l.agentId === agent.id && l.action === "observe-change")
      .slice(0, 50)
      .map(l => ({
        id: l.id,
        startedAt: l.startedAt,
        input: l.input,
        output: l.output,
        triggeredBy: l.triggeredBy,
      }));
    res.json(observations);
  });

  // ActivityObserver_Agent — log and learn from user edits
  app.post("/api/ai-agents/:id/observe-change", requireAdmin, async (req, res) => {
    const agent = await storage.getAiAgent(req.params.id);
    if (!agent) return res.status(404).json({ message: "Agent not found" });
    const { context, rowBefore, rowAfter, changes } = req.body;
    try {
      const openai = getOpenAIClient();
      const prompt = `Context: ${context || "User edited a record"}\n\nChanges made:\n${JSON.stringify(changes, null, 2)}\n\nRow before:\n${JSON.stringify(rowBefore, null, 2)}\n\nRow after:\n${JSON.stringify(rowAfter, null, 2)}`;
      const response = await openai.chat.completions.create({
        model: agent.model,
        messages: [
          ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
          { role: "user", content: prompt },
        ],
        max_tokens: agent.maxTokens ?? 500,
      });
      const output = { learned: response.choices[0]?.message?.content, changes };
      const log = await storage.createAiExecutionLog({
        agentId: agent.id, agentName: agent.name, module: agent.module,
        action: "observe-change", status: "completed",
        input: { context, changes }, triggeredBy: "row-edit",
      });
      await storage.updateAiExecutionLog(log.id, { status: "completed", output, completedAt: new Date() });
      res.json({ status: "learned", logId: log.id });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Custom page section data — persist AI-populated rows per section
  app.get("/api/custom-pages/:pageId/section-data", requireAuth, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const rows = await storage.getPageSectionData(req.params.pageId, companyId);
    res.json(rows);
  });

  app.post("/api/custom-pages/:pageId/section-data", requireAdmin, async (req, res) => {
    const { sectionId, data } = req.body;
    if (!sectionId || !Array.isArray(data)) return res.status(400).json({ message: "sectionId and data[] are required" });
    const companyId = await getSessionCompanyId(req);
    const result = await storage.upsertPageSectionData(req.params.pageId, sectionId, companyId, data);
    res.json(result);
  });

  app.delete("/api/custom-pages/:pageId/section-data/:sectionId", requireAdmin, async (req, res) => {
    await storage.clearPageSectionData(req.params.pageId, req.params.sectionId);
    res.json({ message: "Section data cleared" });
  });

  // Confirm agent output — call a chained agent (e.g. ListingPagePopulator_Agent) then save rows
  app.post("/api/ai-agents/:id/confirm-populate", requireAdmin, async (req, res) => {
    const agent = await storage.getAiAgent(req.params.id);
    if (!agent) return res.status(404).json({ message: "Agent not found" });

    const { previousOutput, pageId, sectionId, notes } = req.body;
    if (!pageId || !sectionId) return res.status(400).json({ message: "pageId and sectionId required" });

    try {
      const prompt = [
        notes && `User notes: ${notes}`,
        `Previous agent output to process:\n${typeof previousOutput === "string" ? previousOutput : JSON.stringify(previousOutput, null, 2)}`,
      ].filter(Boolean).join("\n\n");

      const openai = getOpenAIClient();
      const startTime = Date.now();
      const response = await openai.chat.completions.create({
        model: agent.model,
        messages: [
          ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
          { role: "user", content: prompt },
        ],
        max_tokens: agent.maxTokens,
      });
      const durationMs = Date.now() - startTime;
      const content = response.choices[0]?.message?.content || "";

      let newRows: any[] = [];
      try {
        const parsed = JSON.parse(content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, ""));
        if (Array.isArray(parsed)) newRows = parsed;
        else if (parsed.rows && Array.isArray(parsed.rows)) newRows = parsed.rows;
        else if (parsed.components && Array.isArray(parsed.components)) newRows = parsed.components;
        else if (parsed.data && Array.isArray(parsed.data)) newRows = parsed.data;
        else newRows = [parsed];
      } catch { newRows = [{ response: content }]; }

      // Fetch existing rows and APPEND — never overwrite an existing pay structure
      const companyId = await getSessionCompanyId(req);
      const existingRecords = await storage.getPageSectionData(pageId, companyId);
      const existingRecord = existingRecords.find((r: any) => r.sectionId === sectionId);
      const existingRows: any[] = Array.isArray(existingRecord?.data) ? (existingRecord.data as any[]) : [];
      const mergedRows = [...existingRows, ...newRows];

      await storage.upsertPageSectionData(pageId, sectionId, companyId, mergedRows);

      const log = await storage.createAiExecutionLog({
        agentId: agent.id, agentName: agent.name, module: agent.module,
        action: "confirm-populate", status: "completed",
        input: { pageId, sectionId, previousOutputLength: JSON.stringify(previousOutput).length },
        triggeredBy: "page-confirm",
      });
      await storage.updateAiExecutionLog(log.id, { status: "completed", output: { rows: mergedRows, newCount: newRows.length }, durationMs, completedAt: new Date() });

      res.json({ rows: mergedRows, newCount: newRows.length, existingCount: existingRows.length, durationMs, agentName: agent.name });
    } catch (error: any) {
      res.status(500).json({ status: "failed", message: error.message });
    }
  });

  // --- AI Orchestrator Workflows ---

  app.post("/api/ai-workflows/generate", requireAdmin, aiApiLimiter, async (req, res) => {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ message: "Prompt is required" });

    try {
      const allAgents = await storage.getAiAgents();
      const agentList = allAgents.map(a => ({
        id: a.id,
        name: a.name,
        module: a.module,
        description: a.description,
      }));

      const openai = getOpenAIClient();

      const response = await openai.chat.completions.create({
        model: AI_STANDARD,
        messages: [
          {
            role: "system",
            content: `You are an expert HR Technology architect specializing in AI agent orchestration workflows.

Given a description of what the workflow should accomplish and a list of available AI agents, design an orchestrator workflow that intelligently sequences the agents.

Available AI Agents:
${JSON.stringify(agentList, null, 2)}

You must return a JSON object with these fields:
- "name": string - A clear, descriptive workflow name (e.g., "End-to-End Recruitment Pipeline")
- "description": string - A detailed description of what the workflow accomplishes (2-3 sentences)
- "orchestrationType": string - One of "sequential", "supervisor", or "parallel". Choose based on task dependencies:
  - "sequential" for tasks that must run in order where each step depends on the previous
  - "supervisor" for complex multi-step processes needing coordination, monitoring, and error handling
  - "parallel" for independent tasks that can run simultaneously
- "triggerType": string - One of "manual", "scheduled", or "event-driven"
- "steps": array of step objects, each with:
  - "name": string - Clear step name describing what this step does
  - "agentId": string - The ID of the agent from the available agents list (must be a valid ID)
  - "action": string - The action verb for this step (e.g., "fetch", "analyze", "validate", "generate", "recommend")
  - "input": string - A prompt describing what this step should do, referencing outputs from previous steps where relevant
  - "roleLabel": string - One of: "" (general), "Data Fetcher", "Analyzer", "Validator", "Recommender", "Reporter", "Compliance Checker"
  - "stopOnError": boolean - Whether to halt the pipeline if this step fails
  - "requiresHumanApproval": boolean - Whether this step needs human review before proceeding
  - "retryOnFailure": boolean - Whether to retry this step on failure
- "supervisorConfig": object with:
  - "maxRetries": number (0-5)
  - "humanReviewThreshold": string - "none", "high-stakes-only", or "all"
  - "autoDecompose": boolean
  - "errorEscalation": string - "stop", "skip", or "retry-then-skip"

IMPORTANT:
- Only use agent IDs from the provided list. If no suitable agent exists, skip that step.
- Order steps logically based on data flow and dependencies.
- Set stopOnError=true for critical steps where subsequent steps cannot proceed without this step's output.
- Set requiresHumanApproval=true for high-stakes decisions (e.g., final recommendations, compliance checks).
- For supervisor orchestration, set autoDecompose=true and humanReviewThreshold to "high-stakes-only".

Respond ONLY with a valid JSON object. No markdown, no explanation, just the JSON.`
          },
          {
            role: "user",
            content: prompt,
          }
        ],
        max_tokens: 4096,
        temperature: 0.3,
      });

      const content = response.choices[0]?.message?.content || "{}";
      let workflowDef: any;
      try {
        const cleaned = content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, "").trim();
        workflowDef = JSON.parse(cleaned);
      } catch {
        return res.status(500).json({ message: "Failed to parse AI response", raw: content });
      }

      if (!workflowDef.name || !workflowDef.steps || !Array.isArray(workflowDef.steps)) {
        return res.status(500).json({ message: "AI did not return a valid workflow definition" });
      }

      const validAgentIds = new Set(allAgents.map(a => a.id));
      const validSteps = workflowDef.steps
        .filter((s: any) => s.agentId && validAgentIds.has(s.agentId))
        .map((s: any) => ({
          name: s.name || "Unnamed Step",
          agentId: s.agentId,
          action: s.action || "process",
          input: s.input ? { prompt: s.input } : {},
          stopOnError: s.stopOnError || false,
          roleLabel: s.roleLabel || "",
          requiresHumanApproval: s.requiresHumanApproval || false,
          retryOnFailure: s.retryOnFailure || false,
        }));

      if (validSteps.length === 0) {
        return res.status(400).json({ message: "No matching agents found for the requested workflow. Create the required agents first." });
      }

      const workflowData = {
        name: workflowDef.name,
        description: workflowDef.description || "",
        triggerType: workflowDef.triggerType || "manual",
        steps: validSteps,
        isActive: true,
        orchestrationType: workflowDef.orchestrationType || "sequential",
        supervisorConfig: workflowDef.supervisorConfig || { maxRetries: 2, humanReviewThreshold: "none", autoDecompose: false, errorEscalation: "stop" },
        metadata: {},
      };

      const parsed = insertAiOrchestratorWorkflowSchema.safeParse(workflowData);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid workflow data generated", errors: parsed.error.flatten() });
      }

      const companyId = await getSessionCompanyId(req);
      if (companyId) {
        const creditCheck = await checkCreditLimit(companyId);
        if (creditCheck.isOverLimit) {
          return res.status(402).json({ message: `Credit limit exceeded. Your balance is $${creditCheck.balance.toFixed(2)} (limit: $${creditCheck.limit.toFixed(2)}). Please top up your credits.` });
        }
      }

      const created = await storage.createAiWorkflow(parsed.data);

      if (companyId) {
        await deductCredits(companyId, 2.50, `AI Workflow Generation — "${created.name}"`, created.id);
      }

      res.json({ workflow: created, stepCount: validSteps.length });
    } catch (error: any) {
      res.status(500).json({ message: "Failed to generate workflow", error: error.message });
    }
  });

  app.get("/api/ai-workflows", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const workflows = await storage.getAiWorkflows(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(workflows, page, limit));
  });

  app.get("/api/ai-workflows/published", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const published = await storage.getPublishedWorkflows();
    if (companyId) {
      const ownWorkflows = await storage.getAiWorkflows(companyId);
      const ownUnpublished = ownWorkflows.filter(w => !published.some(p => p.id === w.id));
      res.json([...published, ...ownUnpublished]);
    } else {
      res.json(published);
    }
  });

  app.get("/api/ai-workflows/:id", requireAdmin, async (req, res) => {
    const wf = await storage.getAiWorkflow(req.params.id);
    if (!wf) return res.status(404).json({ message: "Workflow not found" });
    res.json(wf);
  });

  app.post("/api/ai-workflows", requireAdmin, async (req, res) => {
    const parsed = insertAiOrchestratorWorkflowSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
    const wf = await storage.createAiWorkflow(parsed.data);
    res.json(wf);
  });

  app.patch("/api/ai-workflows/:id", requireAdmin, async (req, res) => {
    const parsed = insertAiOrchestratorWorkflowSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const wf = await storage.updateAiWorkflow(req.params.id, parsed.data);
    if (!wf) return res.status(404).json({ message: "Workflow not found" });
    res.json(wf);
  });

  app.delete("/api/ai-workflows/:id", requireAdmin, async (req, res) => {
    await storage.deleteAiWorkflow(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.post("/api/ai-workflows/:id/publish", requireAdmin, async (req, res) => {
    const user = await storage.getUser(req.session.userId!);
    if (!user || (user.role !== "admin" && user.role !== "super-admin")) {
      return res.status(403).json({ message: "Only super administrators can publish workflows" });
    }
    const wf = await storage.updateAiWorkflow(req.params.id, { publishStatus: "published" } as any);
    if (!wf) return res.status(404).json({ message: "Workflow not found" });
    res.json(wf);
  });

  app.post("/api/ai-workflows/:id/pause", requireAdmin, async (req, res) => {
    const user = await storage.getUser(req.session.userId!);
    if (!user || (user.role !== "admin" && user.role !== "super-admin")) {
      return res.status(403).json({ message: "Only super administrators can pause workflows" });
    }
    const wf = await storage.updateAiWorkflow(req.params.id, { publishStatus: "paused" } as any);
    if (!wf) return res.status(404).json({ message: "Workflow not found" });
    res.json(wf);
  });

  app.get("/api/ai-workflows/:id/subscriptions", requireAdmin, async (req, res) => {
    const subs = await storage.getWorkflowSubscriptions(req.params.id);
    res.json(subs);
  });

  app.get("/api/workflow-subscriptions/my", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const subs = await storage.getWorkflowSubscriptionsByCompany(companyId);
    res.json(subs);
  });

  app.post("/api/ai-workflows/:id/subscribe", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const wf = await storage.getAiWorkflow(req.params.id);
    if (!wf) return res.status(404).json({ message: "Workflow not found" });
    if (wf.publishStatus !== "published") return res.status(400).json({ message: "Workflow is not published" });
    const existing = await storage.getWorkflowSubscriptions(req.params.id);
    if (existing.some(s => s.companyId === companyId)) return res.status(400).json({ message: "Already subscribed" });
    const sub = await storage.createWorkflowSubscription({ workflowId: req.params.id, companyId });
    res.json(sub);
  });

  app.delete("/api/ai-workflows/:id/subscribe", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    await storage.deleteWorkflowSubscription(req.params.id, companyId);
    res.json({ message: "Unsubscribed" });
  });

  async function callAgent(agent: any, prompt: string): Promise<{ output: any; durationMs: number }> {
    const openai = getOpenAIClient();
    const startTime = Date.now();
    const response = await openai.chat.completions.create({
      model: agent.model,
      messages: [
        ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
        { role: "user", content: prompt },
      ],
      max_tokens: agent.maxTokens,
    });
    const durationMs = Date.now() - startTime;
    const content = response.choices[0]?.message?.content || "";
    let output: any;
    try {
      output = JSON.parse(content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, ""));
    } catch {
      output = { response: content };
    }
    return { output, durationMs };
  }

  async function buildPlatformData() {
    const allEmployees = await storage.getEmployees();
    const allAttendance = await storage.getAttendanceRecords();
    const employeeData = allEmployees.map(e => ({
      id: e.id, firstName: e.firstName, lastName: e.lastName,
      department: e.department, salary: e.salary,
      employmentType: e.employmentType, status: e.status,
    }));
    const attendanceData = allAttendance.map(a => ({
      employeeId: a.employeeId, date: a.date, checkIn: a.checkIn,
      checkOut: a.checkOut, status: a.status,
    }));
    return `\n\n--- PLATFORM DATA ---\nEmployees:\n${JSON.stringify(employeeData, null, 2)}\n\nAttendance Records:\n${JSON.stringify(attendanceData, null, 2)}`;
  }

  async function executeStepWithRetry(
    agent: any, fullPrompt: string, maxRetries: number
  ): Promise<{ output: any; durationMs: number; retryCount: number }> {
    let lastError: any;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await callAgent(agent, fullPrompt);
        return { ...result, retryCount: attempt };
      } catch (error: any) {
        lastError = error;
        if (attempt < maxRetries) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  }

  app.post("/api/ai-workflows/:id/execute", requireAdmin, orchestrationLimiter, async (req, res) => {
    const wf = await storage.getAiWorkflow(req.params.id);
    if (!wf) return res.status(404).json({ message: "Workflow not found" });
    if (!wf.isActive) return res.status(400).json({ message: "Workflow is inactive" });

    const companyIdExec = await getSessionCompanyId(req);
    if (companyIdExec) {
      const creditCheck = await checkCreditLimit(companyIdExec);
      if (creditCheck.isOverLimit) {
        return res.status(402).json({ message: `Credit limit exceeded. Your balance is $${creditCheck.balance.toFixed(2)} (limit: $${creditCheck.limit.toFixed(2)}). Please top up your credits.` });
      }
    }

    // Concurrency guard — prevent orchestration spam per user (req 14)
    const triggeredByKey = `user:${req.session.userId || "anon"}`;
    const alreadyRunning = await hasRunningOrchestration(triggeredByKey);
    if (alreadyRunning) {
      return res.status(429).json({ message: "You already have an orchestration running. Please wait for it to complete before starting another." });
    }

    const orchestrationType = (wf as any).orchestrationType || "sequential";
    const supervisorConfig = (wf as any).supervisorConfig || {};
    const steps = (wf.steps as any[]) || [];

    const maxRetries = supervisorConfig.maxRetries ?? 2;
    const humanReviewThreshold = supervisorConfig.humanReviewThreshold || "none";
    const errorEscalation = supervisorConfig.errorEscalation || "stop";
    const autoDecompose = supervisorConfig.autoDecompose || false;

    // Create master log immediately so callers can track progress (req 3)
    const masterLog = await storage.createAiExecutionLog({
      agentId: null as any,
      workflowId: wf.id,
      agentName: "Supervisor Orchestrator",
      module: "orchestrator",
      action: "execute",
      status: "running",
      input: { orchestrationType, stepCount: steps.length, config: supervisorConfig },
      triggeredBy: "workflow",
    });

    // ── NON-BLOCKING RESPONSE (req 3, 4) ──────────────────────────────────────
    // Return immediately so the HTTP connection is freed. The heavy AI work
    // continues asynchronously. The client polls GET /api/ai-execution-logs
    // or uses masterLogId to track status.
    res.json({ workflowId: wf.id, masterLogId: masterLog.id, orchestrationType, status: "running", message: "Orchestration started asynchronously. Poll masterLogId for status." });

    // Also enqueue in background_jobs for durability and monitoring (req 2)
    enqueueJob("orchestration", { workflowId: wf.id, triggeredBy: triggeredByKey }, triggeredByKey).catch(() => {});

    // ── Background execution ──────────────────────────────────────────────────
    (async () => {
    const results: any[] = [];
    const stepOutputs: Record<string, any> = {};
    const platformData = await buildPlatformData();

    if (orchestrationType === "supervisor" && autoDecompose && steps.length > 0) {
      const firstAgent = await storage.getAiAgent(steps[0]?.agentId);
      if (firstAgent) {
        try {
          const decompositionPrompt = `You are a Supervisor AI Orchestrator. Analyze the following workflow and provide a task execution plan.

Workflow: ${wf.name}
Description: ${wf.description || "N/A"}
Steps: ${JSON.stringify(steps.map((s: any, i: number) => ({ index: i, name: s.name, role: s.roleLabel || "general", action: s.action })))}

Provide a brief execution plan as JSON: { "plan": "...", "stepOrder": [0,1,2...], "notes": "..." }`;
          const { output: planOutput, durationMs: planDuration } = await callAgent(firstAgent, decompositionPrompt);
          await storage.createAiExecutionLog({
            agentId: firstAgent.id,
            workflowId: wf.id,
            agentName: "Task Decomposition",
            module: "orchestrator",
            action: "decompose",
            status: "completed",
            input: { prompt: "Task decomposition" },
            output: planOutput,
            durationMs: planDuration,
            parentLogId: masterLog.id,
            stepIndex: -1,
            triggeredBy: "supervisor",
            completedAt: new Date(),
          } as any);
          results.push({ step: "Task Decomposition", status: "completed", output: planOutput, durationMs: planDuration, role: "Supervisor" });
        } catch (err: any) {
          results.push({ step: "Task Decomposition", status: "failed", error: err.message, role: "Supervisor" });
        }
      }
    }

    if (orchestrationType === "parallel") {
      const parallelPromises = steps.map(async (step: any, i: number) => {
        if (!step.agentId) return { step: step.name, stepIndex: i, status: "skipped", reason: "No agent assigned", role: step.roleLabel || "general" };
        const agent = await storage.getAiAgent(step.agentId);
        if (!agent || !agent.isActive) return { step: step.name, stepIndex: i, status: "skipped", reason: "Agent not found or inactive", role: step.roleLabel || "general" };

        const stepPrompt = step.input?.prompt || (typeof step.input === "string" ? step.input : "");
        const fullPrompt = stepPrompt + platformData;
        const stepRetries = step.retryOnFailure ? maxRetries : 0;
        const needsHumanReview = humanReviewThreshold === "all" || (humanReviewThreshold === "high-stakes-only" && step.requiresHumanApproval);

        const log = await storage.createAiExecutionLog({
          agentId: agent.id,
          workflowId: wf.id,
          agentName: agent.name,
          module: agent.module,
          action: step.action || "execute",
          status: "running",
          input: { prompt: stepPrompt },
          triggeredBy: "supervisor",
          parentLogId: masterLog.id,
          stepIndex: i,
          requiresHumanReview: needsHumanReview,
          humanReviewStatus: needsHumanReview ? "pending" : null,
        } as any);

        try {
          const { output, durationMs, retryCount } = await executeStepWithRetry(agent, fullPrompt, stepRetries);
          const finalStatus = needsHumanReview ? "pending_review" : "completed";
          await storage.updateAiExecutionLog(log.id, {
            status: finalStatus, output, durationMs, retryCount, completedAt: new Date(),
            state: { output },
          } as any);
          return { step: step.name, stepIndex: i, status: finalStatus, output, durationMs, retryCount, role: step.roleLabel || "general", logId: log.id, requiresHumanReview: needsHumanReview };
        } catch (error: any) {
          const needsEscalation = needsHumanReview;
          await storage.updateAiExecutionLog(log.id, {
            status: needsEscalation ? "pending_review" : "failed",
            errorMessage: error.message, durationMs: 0, completedAt: new Date(),
            requiresHumanReview: needsEscalation,
            humanReviewStatus: needsEscalation ? "pending" : null,
          } as any);
          return { step: step.name, stepIndex: i, status: needsEscalation ? "pending_review" : "failed", error: error.message, role: step.roleLabel || "general", logId: log.id, requiresHumanReview: needsEscalation };
        }
      });

      const parallelResults = await Promise.all(parallelPromises);
      results.push(...parallelResults);
    } else {
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        if (!step.agentId) continue;
        const agent = await storage.getAiAgent(step.agentId);
        if (!agent || !agent.isActive) {
          results.push({ step: step.name, stepIndex: i, status: "skipped", reason: "Agent not found or inactive", role: step.roleLabel || "general" });
          continue;
        }

        const stepPrompt = step.input?.prompt || (typeof step.input === "string" ? step.input : "");
        let contextFromPrevious = "";
        if (Object.keys(stepOutputs).length > 0) {
          contextFromPrevious = "\n\n--- OUTPUT FROM PREVIOUS STEPS ---\n" +
            Object.entries(stepOutputs).map(([name, out]) =>
              `Step "${name}":\n${typeof out === "string" ? out : JSON.stringify(out, null, 2)}`
            ).join("\n\n");
        }

        const fullPrompt = stepPrompt + platformData + contextFromPrevious;
        const stepRetries = (orchestrationType === "supervisor" && step.retryOnFailure) ? maxRetries : 0;
        const needsHumanReview = humanReviewThreshold === "all" || (humanReviewThreshold === "high-stakes-only" && step.requiresHumanApproval);

        const log = await storage.createAiExecutionLog({
          agentId: agent.id,
          workflowId: wf.id,
          agentName: agent.name,
          module: agent.module,
          action: step.action || "execute",
          status: "running",
          input: { prompt: stepPrompt },
          triggeredBy: orchestrationType === "supervisor" ? "supervisor" : "workflow",
          parentLogId: masterLog.id,
          stepIndex: i,
          requiresHumanReview: needsHumanReview,
          humanReviewStatus: needsHumanReview ? "pending" : null,
        } as any);

        try {
          const { output, durationMs, retryCount } = await executeStepWithRetry(agent, fullPrompt, stepRetries);
          stepOutputs[step.name] = output;
          const finalStatus = needsHumanReview ? "pending_review" : "completed";
          await storage.updateAiExecutionLog(log.id, {
            status: finalStatus, output, durationMs, retryCount, completedAt: new Date(),
            state: { accumulatedOutputs: { ...stepOutputs } },
          } as any);
          results.push({ step: step.name, stepIndex: i, status: finalStatus, output, durationMs, retryCount, role: step.roleLabel || "general", logId: log.id, requiresHumanReview: needsHumanReview });
        } catch (error: any) {
          const needsEscalation = needsHumanReview;
          await storage.updateAiExecutionLog(log.id, {
            status: needsEscalation ? "pending_review" : "failed",
            errorMessage: error.message, durationMs: 0, completedAt: new Date(),
            requiresHumanReview: needsEscalation,
            humanReviewStatus: needsEscalation ? "pending" : null,
          } as any);
          results.push({ step: step.name, stepIndex: i, status: needsEscalation ? "pending_review" : "failed", error: error.message, role: step.roleLabel || "general", logId: log.id, requiresHumanReview: needsEscalation });

          if (errorEscalation === "stop" || (step.stopOnError && errorEscalation !== "skip")) break;
        }
      }
    }

    if (orchestrationType === "supervisor") {
      const completedSteps = results.filter(r => r.status === "completed" || r.status === "pending_review");
      const failedSteps = results.filter(r => r.status === "failed");
      const pendingReview = results.filter(r => r.requiresHumanReview);

      const summaryAgent = steps.length > 0 ? await storage.getAiAgent(steps[steps.length - 1].agentId) : null;
      if (summaryAgent) {
        try {
          const summaryPrompt = `You are a Supervisor AI aggregating results from specialist agents in an HR workflow.

Workflow: ${wf.name}
Completed Steps: ${completedSteps.length}
Failed Steps: ${failedSteps.length}
Pending Human Review: ${pendingReview.length}

Step Results:
${results.map(r => `- ${r.step} (${r.role}): ${r.status}${r.output ? "\n  Output: " + JSON.stringify(r.output).substring(0, 500) : ""}${r.error ? "\n  Error: " + r.error : ""}`).join("\n")}

Provide a consolidated summary with key findings, recommendations, and any items requiring attention. Format as JSON: { "summary": "...", "keyFindings": [...], "recommendations": [...], "actionsRequired": [...] }`;
          const { output: summaryOutput, durationMs: summaryDuration } = await callAgent(summaryAgent, summaryPrompt);
          await storage.createAiExecutionLog({
            agentId: summaryAgent.id,
            workflowId: wf.id,
            agentName: "Result Aggregator",
            module: "orchestrator",
            action: "aggregate",
            status: "completed",
            input: { prompt: "Result aggregation" },
            output: summaryOutput,
            durationMs: summaryDuration,
            parentLogId: masterLog.id,
            stepIndex: steps.length,
            triggeredBy: "supervisor",
            completedAt: new Date(),
          } as any);
          results.push({ step: "Result Aggregation", status: "completed", output: summaryOutput, durationMs: summaryDuration, role: "Supervisor", logId: masterLog.id });
        } catch (err: any) {
          results.push({ step: "Result Aggregation", status: "failed", error: err.message, role: "Supervisor" });
        }
      }
    }

    const hasFailed = results.some(r => r.status === "failed");
    const hasPendingReview = results.some(r => r.status === "pending_review");
    const masterStatus = hasPendingReview ? "pending_review" : hasFailed ? "partial" : "completed";

    await storage.updateAiExecutionLog(masterLog.id, {
      status: masterStatus,
      output: { resultCount: results.length, orchestrationType },
      completedAt: new Date(),
      durationMs: results.reduce((sum, r) => sum + (r.durationMs || 0), 0),
    } as any);

    if (companyIdExec) {
      const stepCost = 1.00;
      const totalCost = results.length * stepCost;
      await deductCredits(companyIdExec, totalCost, `Workflow Execution — "${wf.name}" (${results.length} steps)`, wf.id);
    }
    })().catch(async (err: any) => {
      // If background execution crashes, mark master log as failed
      try {
        await storage.updateAiExecutionLog(masterLog.id, {
          status: "failed",
          errorMessage: err.message,
          completedAt: new Date(),
        } as any);
      } catch (_) {}
    });
  });

  // Job status endpoint — poll for background job result (req 2, 3)
  app.get("/api/background-jobs/:id", requireAdmin, async (req, res) => {
    const job = await getJob(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });
    res.json(job);
  });

  app.post("/api/ai-execution-logs", requireAdmin, async (req, res) => {
    try {
      const { agentId, workflowId, status, input } = req.body;
      if (!agentId && !workflowId) {
        return res.status(400).json({ message: "agentId or workflowId is required" });
      }

      let logData: any = {
        status: status || "running",
        input: input || {},
        triggeredBy: "page-event",
      };

      if (agentId) {
        const agent = await storage.getAiAgent(agentId);
        if (!agent) return res.status(404).json({ message: "Agent not found" });
        logData = { ...logData, agentId, agentName: agent.name, module: agent.module, action: "page-triggered" };
      } else if (workflowId) {
        const wf = await storage.getAiWorkflow(workflowId);
        if (!wf) return res.status(404).json({ message: "Workflow not found" });
        logData = { ...logData, workflowId, agentName: wf.name, module: "orchestrator", action: "page-triggered" };
      }

      const log = await storage.createAiExecutionLog(logData);

      // Trigger agent execution asynchronously
      if (agentId) {
        const agent = await storage.getAiAgent(agentId);
        if (agent && agent.isActive) {
          setImmediate(async () => {
            try {
              const prompt = input?.prompt || input?.description || JSON.stringify(input || {});
              const openai = getOpenAIClient();
              const response = await openai.chat.completions.create({
                model: agent.model || AI_STANDARD,
                messages: [
                  ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
                  { role: "user" as const, content: prompt },
                ],
                max_tokens: agent.maxTokens || 1000,
              });
              const content = response.choices[0]?.message?.content || "";
              await storage.updateAiExecutionLog(log.id, {
                status: "completed",
                output: { result: content },
                completedAt: new Date(),
              });
            } catch (err: any) {
              await storage.updateAiExecutionLog(log.id, {
                status: "failed",
                output: { error: err.message },
                completedAt: new Date(),
              });
            }
          });
        }
      }

      res.status(201).json(log);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/ai-execution-logs/:id/children", requireAdmin, requirePermission("execution-logs"), async (req, res) => {
    const children = await storage.getChildExecutionLogs(req.params.id);
    res.json(children);
  });

  app.post("/api/ai-execution-logs/:id/human-review", requireAdmin, requirePermission("execution-logs"), async (req, res) => {
    const log = await storage.getAiExecutionLog(req.params.id);
    if (!log) return res.status(404).json({ message: "Log not found" });
    if (!log.requiresHumanReview) return res.status(400).json({ message: "This step does not require human review" });

    const { decision, notes } = req.body;
    if (!decision || !["approved", "rejected"].includes(decision)) {
      return res.status(400).json({ message: "Decision must be 'approved' or 'rejected'" });
    }

    const updated = await storage.updateAiExecutionLog(log.id, {
      humanReviewStatus: decision,
      humanReviewNotes: notes || "",
      status: decision === "approved" ? "completed" : "rejected",
      completedAt: new Date(),
    } as any);

    res.json(updated);
  });

  app.post("/api/ai-execution-logs/:id/stop", requireAdmin, requirePermission("execution-logs"), async (req, res) => {
    const log = await storage.getAiExecutionLog(req.params.id);
    if (!log) return res.status(404).json({ message: "Log not found" });
    if (log.status !== "running" && log.status !== "pending_review") {
      return res.status(400).json({ message: "Execution is not in a stoppable state" });
    }

    const updated = await storage.updateAiExecutionLog(log.id, {
      status: "stopped",
      completedAt: new Date(),
    } as any);

    if (log.workflowId && !log.parentLogId) {
      const children = await storage.getChildExecutionLogs(log.id);
      for (const child of children) {
        if (child.status === "running" || child.status === "pending_review") {
          await storage.updateAiExecutionLog(child.id, {
            status: "stopped",
            completedAt: new Date(),
          } as any);
        }
      }
    }

    res.json(updated);
  });

  app.post("/api/ai-execution-logs/:id/resume", requireAdmin, requirePermission("execution-logs"), async (req, res) => {
    const parentLog = await storage.getAiExecutionLog(req.params.id);
    if (!parentLog) return res.status(404).json({ message: "Execution log not found" });
    if (!parentLog.workflowId) return res.status(400).json({ message: "Not a workflow execution" });

    const children = await storage.getChildExecutionLogs(req.params.id);
    const pendingReview = children.filter(c => c.status === "pending_review" && c.humanReviewStatus === "pending");

    if (pendingReview.length > 0) {
      return res.status(400).json({ message: `${pendingReview.length} step(s) still pending human review`, pendingSteps: pendingReview.map(p => ({ id: p.id, step: p.agentName, stepIndex: p.stepIndex })) });
    }

    const allCompleted = children.every(c => c.status === "completed" || c.status === "rejected" || c.status === "skipped");
    const hasFailed = children.some(c => c.status === "rejected");

    await storage.updateAiExecutionLog(req.params.id, {
      status: hasFailed ? "partial" : "completed",
      completedAt: new Date(),
    } as any);

    res.json({ status: hasFailed ? "partial" : "completed", message: "Workflow resumed and finalized" });
  });

  // --- AI Execution Logs ---
  app.get("/api/ai-execution-logs", requireAdmin, requirePermission("execution-logs"), async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { page, limit } = parsePagination(req);
    res.json(await storage.getAiExecutionLogsPaginated(companyId, page, limit));
  });

  // --- Email Service Configuration ---
  app.get("/api/email-configs", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const configs = await storage.getEmailConfigs(companyId);
    const safe = configs.map(c => ({ ...c, password: "••••••••" }));
    res.json(safe);
  });

  // A company admin may only reach their own company's accounts; super-admins reach all.
  async function ownEmailConfig(req: Request) {
    const config = await storage.getEmailConfig(req.params.id);
    if (!config) return undefined;
    const companyId = await getSessionCompanyId(req);
    if (companyId && config.companyId !== companyId) return undefined;
    return config;
  }

  app.get("/api/email-configs/:id", requireAdmin, async (req, res) => {
    const config = await ownEmailConfig(req);
    if (!config) return res.status(404).json({ message: "Email config not found" });
    res.json({ ...config, password: "••••••••" });
  });

  app.post("/api/email-configs", requireAdmin, async (req, res) => {
    const parsed = insertEmailConfigSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.flatten() });
    const companyId = await getSessionCompanyId(req);
    const config = await storage.createEmailConfig({ ...parsed.data, ...(companyId ? { companyId } : {}) });
    res.json({ ...config, password: "••••••••" });
  });

  app.patch("/api/email-configs/:id", requireAdmin, async (req, res) => {
    if (!(await ownEmailConfig(req))) return res.status(404).json({ message: "Email config not found" });
    const { password, companyId: _ignored, ...rest } = req.body;
    const updateData: any = { ...rest };
    if (password && password !== "••••••••") {
      updateData.password = password;
    }
    const parsed = insertEmailConfigSchema.partial().safeParse(updateData);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const config = await storage.updateEmailConfig(req.params.id, parsed.data);
    if (!config) return res.status(404).json({ message: "Email config not found" });
    res.json({ ...config, password: "••••••••" });
  });

  app.delete("/api/email-configs/:id", requireAdmin, async (req, res) => {
    if (!(await ownEmailConfig(req))) return res.status(404).json({ message: "Email config not found" });
    await storage.deleteEmailConfig(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.post("/api/email-configs/:id/test", requireAdmin, async (req, res) => {
    const config = await ownEmailConfig(req);
    if (!config) return res.status(404).json({ message: "Email config not found" });
    const { testEmail } = req.body;
    if (!testEmail) return res.status(400).json({ message: "Test email address is required" });
    try {
      const transporter = transportFor(config);
      await transporter.verify();
      await transporter.sendMail({
        from: `"${config.fromName}" <${config.fromEmail}>`,
        to: testEmail,
        subject: "Zyphos - Email Service Test",
        text: "This is a test email from Zyphos. Your email service configuration is working correctly.",
        html: `<div style="font-family:sans-serif;padding:20px;"><h2>Zyphos Email Test</h2><p>This is a test email. Your email service configuration <strong>${config.name}</strong> is working correctly.</p><p style="color:#666;font-size:12px;">Sent at ${new Date().toISOString()}</p></div>`,
      });
      res.json({ success: true, message: "Test email sent successfully" });
    } catch (error: any) {
      res.status(400).json({ success: false, message: `Connection failed: ${error.message}` });
    }
  });

  // --- Data Handling Statement ---
  app.get("/api/data-handling-statement", (_req, res) => {
    res.json({
      statement: {
        title: "Data Handling Statement",
        version: "1.0",
        lastUpdated: "2026-02-28",
        principles: [
          "We do not store customer raw data beyond what is necessary for platform operations.",
          "All analytical processing is transient — data is loaded into memory, computed, and discarded.",
          "No data is used for AI training, model improvement, or resale.",
          "Data is deleted immediately after analysis and is never persisted to temporary files.",
          "We use AI APIs in a stateless manner. Customer data is anonymized, processed transiently, never stored externally, and never used for AI training.",
          "No hidden telemetry libraries are included. No data is sent to third-party services unintentionally.",
          "All logs are redacted — request bodies, API payloads, uploaded file contents, and PII are never logged.",
          "Prompts, model responses, and uploaded files are never persisted to logs or filesystem."
        ],
        dataProcessing: {
          analytics: "In-memory only. Load -> compute -> return -> discard.",
          logging: "Strictly controlled. Only HTTP method, path, status code, and duration are logged.",
          storage: "Business data is stored only in the designated PostgreSQL database.",
          aiIntegration: "Stateless API calls with anonymized aggregates only.",
          fileHandling: "No temporary CSV/JSON files are created."
        },
        prohibitedActions: [
          "Storing request payloads or uploaded file contents",
          "Writing raw business data to filesystem or logs",
          "Console.log of PII, client identifiers, or sensitive data",
          "Saving user data for model improvement or fine-tuning",
          "Sending data to third-party services without explicit consent",
          "Auto-training or learning features using customer data"
        ]
      }
    });
  });

  // --- Sub-Companies ---
  app.get("/api/sub-companies", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const subs = await storage.getSubCompanies(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(subs, page, limit));
  });

  app.post("/api/sub-companies", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const parsed = insertCompanySchema.safeParse({ ...req.body, parentCompanyId: companyId });
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const sub = await storage.createCompany(parsed.data);
    res.status(201).json(sub);
  });

  app.post("/api/sub-companies/with-logo", requireAdmin, upload.single("companyLogo"), async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const body = { ...req.body, parentCompanyId: req.body.parentCompanyId || companyId };
    if (req.body.creditsBased) body.creditsBased = req.body.creditsBased === "true";
    if (req.body.pauseBilling) body.pauseBilling = req.body.pauseBilling === "true";
    if (req.file) body.companyLogoUrl = `/uploads/${req.file.filename}`;
    const parsed = insertCompanySchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const sub = await storage.createCompany(parsed.data);
    res.status(201).json(sub);
  });

  app.patch("/api/sub-companies/:id", requireAdmin, upload.single("companyLogo"), async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const existing = await storage.getCompany(req.params.id);
    const subs = await storage.getSubCompanies(companyId);
    const allowedParentIds = [companyId, ...subs.map(s => s.id)];
    if (!existing || !allowedParentIds.includes(existing.parentCompanyId || "")) return res.status(404).json({ message: "Sub-company not found" });
    const body = { ...req.body };
    if (body.creditsBased) body.creditsBased = body.creditsBased === "true";
    if (body.pauseBilling) body.pauseBilling = body.pauseBilling === "true";
    if (req.file) body.companyLogoUrl = `/uploads/${req.file.filename}`;
    const updated = await storage.updateCompany(req.params.id, body);
    res.json(updated);
  });

  app.delete("/api/sub-companies/:id", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const existing = await storage.getCompany(req.params.id);
    if (!existing || existing.parentCompanyId !== companyId) return res.status(404).json({ message: "Sub-company not found" });
    await storage.deleteCompany(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Orchestrator Role Mappings ---
  app.get("/api/orchestrator-role-mappings", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const mappings = await storage.getOrchestratorRoleMappings(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(mappings, page, limit));
  });

  app.get("/api/orchestrator-role-mappings/:workflowId", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const mappings = await storage.getOrchestratorRoleMappingsByWorkflow(req.params.workflowId, companyId);
    res.json(mappings);
  });

  app.post("/api/orchestrator-role-mappings", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const mapping = await storage.createOrchestratorRoleMapping({ ...req.body, companyId });
    res.status(201).json(mapping);
  });

  app.delete("/api/orchestrator-role-mappings/:id", requireAdmin, async (req, res) => {
    await storage.deleteOrchestratorRoleMapping(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Resource Access Mappings ---
  app.get("/api/resource-access-mappings", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const resourceType = req.query.resourceType as string | undefined;
    const { page, limit } = parsePagination(req);
    if (companyId) {
      const mappings = resourceType
        ? await storage.getResourceAccessMappingsByType(companyId, resourceType)
        : await storage.getResourceAccessMappings(companyId);
      return res.json(paginateArray(mappings, page, limit));
    }
    const allMappings = await db.select().from(resourceAccessMappings);
    res.json(paginateArray(allMappings, page, limit));
  });

  app.post("/api/resource-access-mappings", requireAdmin, async (req, res) => {
    let companyId = await getSessionCompanyId(req);
    const { resourceType, resourceId, targetType, targetId, companyId: bodyCompanyId } = req.body;
    if (!resourceType || !resourceId || !targetType || !targetId) {
      return res.status(400).json({ message: "resourceType, resourceId, targetType and targetId are required" });
    }
    const validResourceTypes = ["orchestrator", "agent", "page", "section"];
    const validTargetTypes = ["role", "user"];
    if (!validResourceTypes.includes(resourceType)) {
      return res.status(400).json({ message: "Invalid resource type" });
    }
    if (!validTargetTypes.includes(targetType)) {
      return res.status(400).json({ message: "Invalid target type" });
    }
    // Super-admin: accept explicit companyId from request body
    if (!companyId && bodyCompanyId) {
      const superUser = await storage.getUser(req.session.userId);
      if (superUser) companyId = bodyCompanyId;
    }
    // Super-admin: infer company from the target role
    if (!companyId && targetType === "role" && targetId) {
      const role = await storage.getRole(targetId);
      companyId = role?.companyId || null;
    }
    if (!companyId) return res.status(400).json({ message: "No company context" });
    if (targetType === "user") {
      const targetUser = await storage.getPlatformUser(targetId);
      if (!targetUser || targetUser.companyId !== companyId) {
        return res.status(400).json({ message: "User does not belong to your organisation" });
      }
    }
    const mapping = await storage.createResourceAccessMapping({
      resourceType, resourceId, targetType, targetId, companyId,
    });
    res.status(201).json(mapping);
  });

  app.post("/api/resource-access-mappings/bulk", requireAdmin, async (req, res) => {
    let companyId = await getSessionCompanyId(req);
    const { resourceType, resourceId, targets, companyId: bodyCompanyId } = req.body;
    if (!resourceType || !resourceId || !Array.isArray(targets)) {
      return res.status(400).json({ message: "resourceType, resourceId and targets[] are required" });
    }
    // Super-admin: accept explicit companyId from request body
    if (!companyId && bodyCompanyId) {
      const superUser = await storage.getUser(req.session.userId);
      if (superUser) companyId = bodyCompanyId;
    }
    // Super-admin: infer company from the first role target
    if (!companyId) {
      const roleTarget = targets.find((t: any) => t.targetType === "role" && t.targetId);
      if (roleTarget) {
        const role = await storage.getRole(roleTarget.targetId);
        companyId = role?.companyId || null;
      }
    }
    if (!companyId) return res.status(400).json({ message: "No company context" });
    for (const t of targets) {
      if (t.targetType === "user" && t.targetId) {
        const targetUser = await storage.getPlatformUser(t.targetId);
        if (!targetUser || targetUser.companyId !== companyId) {
          return res.status(400).json({ message: "One or more users do not belong to your organisation" });
        }
      }
    }
    await storage.deleteResourceAccessMappingsByResource(companyId, resourceType, resourceId);
    const created: any[] = [];
    for (const t of targets) {
      if (t.targetType && t.targetId) {
        const m = await storage.createResourceAccessMapping({
          resourceType, resourceId, targetType: t.targetType, targetId: t.targetId, companyId,
        });
        created.push(m);
      }
    }
    res.json(created);
  });

  app.delete("/api/resource-access-mappings/:id", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (companyId) {
      await storage.deleteResourceAccessMappingScoped(req.params.id, companyId);
    } else {
      // Super-admin: delete by ID only, no company scope restriction
      await db.delete(resourceAccessMappings).where(eq(resourceAccessMappings.id, req.params.id));
    }
    res.json({ message: "Deleted" });
  });

  // --- Copy Orchestrator Workflow ---
  app.post("/api/ai-workflows/:id/copy", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const original = await storage.getAiWorkflow(req.params.id);
    if (!original) return res.status(404).json({ message: "Workflow not found" });
    if ((original as any).publishStatus !== "published" && (original as any).companyId !== companyId) {
      return res.status(403).json({ message: "Can only copy published workflows or your own" });
    }
    const copy = await storage.createAiWorkflow({
      name: `${original.name} (Local Copy)`,
      description: original.description,
      triggerType: original.triggerType,
      steps: original.steps,
      isActive: false,
      companyId,
    } as any);
    res.status(201).json(copy);
  });

  // --- Copy Country Payroll Config ---
  app.post("/api/country-payroll/:id/copy", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const original = await storage.getCountryPayrollConfig(req.params.id);
    if (!original) return res.status(404).json({ message: "Config not found" });
    if ((original as any).publishStatus !== "published") {
      return res.status(403).json({ message: "Can only copy published payroll configs" });
    }
    const copy = await storage.createCountryPayrollConfig({
      countryCode: `${original.countryCode}-${companyId.substring(0, 4)}`,
      countryName: `${original.countryName} (Local Copy)`,
      currency: original.currency,
      taxStructure: original.taxStructure,
      salaryComponents: original.salaryComponents,
      deductions: original.deductions,
      statutoryRequirements: original.statutoryRequirements,
      fiscalYearStart: original.fiscalYearStart,
      payFrequency: original.payFrequency,
      status: original.status,
      companyId,
    } as any);
    res.status(201).json(copy);
  });

  // --- Notifications ---
  app.get("/api/notifications", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { page, limit } = parsePagination(req);
    res.json(await storage.getNotificationsPaginated(companyId || undefined, page, limit));
  });

  app.post("/api/notifications", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const { title, message, type } = req.body;
    if (!title || !message) return res.status(400).json({ message: "Title and message are required" });
    const notification = await storage.createNotification({
      title,
      message,
      type: type || "info",
      companyId: companyId || null,
    });
    res.status(201).json(notification);
  });

  app.post("/api/notifications/:id/read", requireAdmin, async (req, res) => {
    await storage.markNotificationRead(req.params.id);
    res.json({ message: "Marked as read" });
  });

  app.delete("/api/notifications/:id", requireAdmin, async (req, res) => {
    await storage.deleteNotification(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Account Statement / Transactions ---
  app.get("/api/account-transactions", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const { page, limit } = parsePagination(req);
    res.json(await storage.getAccountTransactionsPaginated(companyId, page, limit));
  });

  app.get("/api/account-statement", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    await ensureSeedCredits(companyId);
    const [transactions, companyInvoices, company, companyCreditNotes] = await Promise.all([
      storage.getAccountTransactions(companyId),
      storage.getInvoices(),
      storage.getCompany(companyId),
      storage.getCreditNotes(companyId),
    ]);
    const filteredInvoices = companyInvoices.filter((inv: any) => inv.companyId === companyId);
    const totalBilled = filteredInvoices.reduce((sum: number, inv: any) => sum + parseFloat(inv.totalAmount || "0"), 0);
    const totalPaid = filteredInvoices.filter((inv: any) => inv.status === "paid").reduce((sum: number, inv: any) => sum + parseFloat(inv.totalAmount || "0"), 0);
    const creditTransactions = transactions.filter((t: any) => t.type === "credit");
    const debitTransactions = transactions.filter((t: any) => t.type === "debit");
    const totalCredited = creditTransactions.reduce((sum: number, t: any) => sum + parseFloat(t.amount || "0"), 0);
    const totalDebited = debitTransactions.reduce((sum: number, t: any) => sum + Math.abs(parseFloat(t.amount || "0")), 0);
    const totalCredits = totalCredited - totalDebited;
    const recentTransactions = transactions
      .filter((t: any) => {
        const desc = (t.description || "").toLowerCase();
        const ref = (t.referenceId || "").toLowerCase();
        return ref.startsWith("topup-") || ref.startsWith("invoice-") ||
          desc.includes("invoice") || desc.includes("payment") ||
          desc.includes("top-up") || desc.includes("top up") ||
          desc.includes("welcome bonus") || desc.includes("seed credit") ||
          t.type === "credit";
      })
      .slice(0, 10);

    res.json({
      invoices: filteredInvoices,
      transactions,
      recentTransactions,
      creditNotes: companyCreditNotes,
      summary: { totalBilled, totalPaid, outstanding: totalBilled - totalPaid, totalCredits },
      company: company ? { name: company.orgName, currency: company.currency, creditsBased: company.creditsBased, creditLimit: parseFloat(company.creditLimit || "-100") } : null,
    });
  });

  app.get("/api/credit-status", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    await ensureSeedCredits(companyId);
    const [transactions, company] = await Promise.all([
      storage.getAccountTransactions(companyId),
      storage.getCompany(companyId),
    ]);
    const creditTxns = transactions.filter((t: any) => t.type === "credit");
    const debitTxns = transactions.filter((t: any) => t.type === "debit");
    const totalCredited = creditTxns.reduce((sum: number, t: any) => sum + parseFloat(t.amount || "0"), 0);
    const totalDebited = debitTxns.reduce((sum: number, t: any) => sum + Math.abs(parseFloat(t.amount || "0")), 0);
    const currentBalance = totalCredited - totalDebited;
    const creditLimit = parseFloat(company?.creditLimit || "-100");
    const isOverLimit = currentBalance < creditLimit;

    const topUpTxns = transactions
      .filter((t: any) => t.type === "credit" && t.referenceId?.startsWith("topup-"))
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const lastTopUp = topUpTxns.length > 0 ? topUpTxns[0] : null;

    res.json({
      currentBalance,
      creditLimit,
      isOverLimit,
      lastTopUp: lastTopUp ? { amount: lastTopUp.amount, date: lastTopUp.createdAt } : null,
      recentTransactions: transactions.slice(-10).reverse(),
    });
  });

  app.post("/api/credits/top-up", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const { amount, paymentMethodId } = req.body;
    const topUpAmount = parseFloat(amount);
    if (!topUpAmount || topUpAmount <= 0) {
      return res.status(400).json({ message: "Invalid top-up amount" });
    }
    const referenceId = `topup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const tx = await storage.createAccountTransaction({
      companyId,
      type: "credit",
      description: `Credit top-up — $${topUpAmount.toFixed(2)}${paymentMethodId ? ` via payment method` : ""}`,
      amount: topUpAmount.toFixed(2),
      currency: "USD",
      referenceId,
      status: "completed",
    });
    res.json({ success: true, transaction: tx, message: `$${topUpAmount.toFixed(2)} credits added successfully` });
  });

  app.get("/api/autopay/settings", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const settings = await storage.getAutopaySettings(companyId);
    res.json(settings || { autopayEnabled: false, smartTopupEnabled: false, topupThreshold: "100.00", lowCreditNotification: false, primaryCardId: null });
  });

  app.put("/api/autopay/settings", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const { autopayEnabled, smartTopupEnabled, topupThreshold, lowCreditNotification, primaryCardId } = req.body;
    const settings = await storage.upsertAutopaySettings({
      companyId,
      autopayEnabled: !!autopayEnabled,
      smartTopupEnabled: !!smartTopupEnabled,
      topupThreshold: topupThreshold?.toString() || "100.00",
      lowCreditNotification: !!lowCreditNotification,
      primaryCardId: primaryCardId || null,
    });
    res.json(settings);
  });

  app.get("/api/autopay/cards", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const cards = await storage.getAutopayCards(companyId);
    res.json(cards);
  });

  app.post("/api/autopay/cards", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const { cardType, cardBrand, cardHolderName, cardLastFour, cardExpiryMonth, cardExpiryYear, paymentGateway, isPrimary } = req.body;
    if (!cardHolderName || !cardLastFour || !cardExpiryMonth || !cardExpiryYear) {
      return res.status(400).json({ message: "Missing required card details" });
    }
    if (isPrimary) {
      const existing = await storage.getAutopayCards(companyId);
      for (const card of existing) {
        if (card.isPrimary) await storage.updateAutopayCard(card.id, { isPrimary: false } as any);
      }
    }
    const card = await storage.createAutopayCard({
      companyId,
      cardType: cardType || "credit",
      cardBrand: cardBrand || "visa",
      cardHolderName,
      cardLastFour,
      cardExpiryMonth: parseInt(cardExpiryMonth),
      cardExpiryYear: parseInt(cardExpiryYear),
      paymentGateway: paymentGateway || "none",
      isPrimary: !!isPrimary,
    });
    res.json(card);
  });

  app.patch("/api/autopay/cards/:id", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const card = await storage.getAutopayCard(req.params.id);
    if (!card || card.companyId !== companyId) return res.status(404).json({ message: "Card not found" });
    if (req.body.isPrimary) {
      const existing = await storage.getAutopayCards(companyId);
      for (const c of existing) {
        if (c.isPrimary && c.id !== req.params.id) await storage.updateAutopayCard(c.id, { isPrimary: false } as any);
      }
      const currentSettings = await storage.getAutopaySettings(companyId);
      await storage.upsertAutopaySettings({
        companyId,
        autopayEnabled: currentSettings?.autopayEnabled ?? false,
        smartTopupEnabled: currentSettings?.smartTopupEnabled ?? false,
        topupThreshold: currentSettings?.topupThreshold ?? "100.00",
        lowCreditNotification: currentSettings?.lowCreditNotification ?? false,
        primaryCardId: req.params.id,
      });
    }
    const updated = await storage.updateAutopayCard(req.params.id, req.body);
    res.json(updated);
  });

  app.delete("/api/autopay/cards/:id", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const card = await storage.getAutopayCard(req.params.id);
    if (!card || card.companyId !== companyId) return res.status(404).json({ message: "Card not found" });
    await storage.deleteAutopayCard(req.params.id);
    if (card.isPrimary) {
      const remaining = await storage.getAutopayCards(companyId);
      if (remaining.length > 0) {
        await storage.updateAutopayCard(remaining[0].id, { isPrimary: true } as any);
        const currentSettings = await storage.getAutopaySettings(companyId);
        if (currentSettings) {
          await storage.upsertAutopaySettings({ ...currentSettings, primaryCardId: remaining[0].id } as any);
        }
      } else {
        const currentSettings = await storage.getAutopaySettings(companyId);
        if (currentSettings) {
          await storage.upsertAutopaySettings({ ...currentSettings, primaryCardId: null } as any);
        }
      }
    }
    res.json({ success: true });
  });

  app.get("/api/credit-notes", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const notes = await storage.getCreditNotes(companyId);
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(notes, page, limit));
  });

  app.get("/api/admin/credit-notes", requireAdmin, async (req, res) => {
    const user = await storage.getUser(req.session.userId!);
    if (!user || user.role !== "super-admin") return res.status(403).json({ message: "Super admin access required" });
    const companies = await storage.getCompanies();
    const allNotes: any[] = [];
    for (const company of companies) {
      const notes = await storage.getCreditNotes(company.id);
      allNotes.push(...notes.map((n: any) => ({ ...n, companyName: company.orgName })));
    }
    allNotes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const { page, limit } = parsePagination(req);
    res.json(paginateArray(allNotes, page, limit));
  });

  app.post("/api/admin/credit-notes", requireAdmin, async (req, res) => {
    const user = await storage.getUser(req.session.userId!);
    if (!user || user.role !== "super-admin") return res.status(403).json({ message: "Super admin access required" });
    const { companyId, amount, reason, currency } = req.body;
    if (!companyId || !amount || !reason) {
      return res.status(400).json({ message: "Company, amount, and reason are required" });
    }
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ message: "Amount must be a positive number" });
    }
    const company = await storage.getCompany(companyId);
    if (!company) return res.status(404).json({ message: "Company not found" });

    const existingNotes = await storage.getCreditNotes(companyId);
    const seq = existingNotes.length + 1;
    const now = new Date();
    const fy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const creditNoteNumber = `CN/${String(fy + 1).slice(-2)}/${now.toISOString().slice(0, 7)}/${String(seq).padStart(4, "0")}`;

    const note = await storage.createCreditNote({
      creditNoteNumber,
      companyId,
      amount: parsedAmount.toFixed(2),
      currency: currency || company.currency || "USD",
      reason,
      status: "issued",
      issuedBy: "Super Admin",
    });

    await deductCredits(companyId, -parsedAmount, `Credit Note ${creditNoteNumber}: ${reason}`, `credit-note-${note.id}`);

    res.status(201).json(note);
  });

  app.get("/api/usage-stats", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const [platformUsers, employees, workflows, agents, transactions] = await Promise.all([
      storage.getPlatformUsers(),
      storage.getEmployees(companyId),
      storage.getAiWorkflows(companyId),
      storage.getAiAgents(),
      storage.getAccountTransactions(companyId),
    ]);
    const companies = await storage.getCompanies();
    const totalCompanies = companies.length || 1;
    const companyUsers = platformUsers.filter((pu: any) => pu.companyId === companyId);
    const companyEmployees = employees;
    const activeWorkflows = workflows.filter((w: any) => w.isActive);
    const activeAgents = agents.filter((a: any) => a.isActive);
    const companyAgentCount = Math.ceil(activeAgents.length / totalCompanies);
    const dailyDeductions = transactions.filter((t: any) => t.type === "debit" && t.referenceId?.startsWith("daily-usage-"));
    const thisMonth = new Date().toISOString().slice(0, 7);
    const monthlyDeductions = dailyDeductions.filter((t: any) => {
      if (t.createdAt instanceof Date) return t.createdAt.toISOString().slice(0, 7) === thisMonth;
      return new Date(t.createdAt).toISOString().slice(0, 7) === thisMonth;
    });
    const monthlyTotal = monthlyDeductions.reduce((sum: number, t: any) => sum + Math.abs(parseFloat(t.amount || "0")), 0);

    res.json({
      activeUsers: companyUsers.length,
      employees: companyEmployees.length,
      activeWorkflows: activeWorkflows.length,
      aiAgents: companyAgentCount,
      dailyCosts: DAILY_USAGE_COSTS,
      estimatedDailyCost:
        DAILY_USAGE_COSTS.platformBaseFee +
        companyUsers.length * DAILY_USAGE_COSTS.perActiveUser +
        companyEmployees.length * DAILY_USAGE_COSTS.perEmployee +
        activeWorkflows.length * DAILY_USAGE_COSTS.perActiveWorkflow +
        companyAgentCount * DAILY_USAGE_COSTS.perAiAgent +
        DAILY_USAGE_COSTS.storageBase,
      monthlyUsageTotal: monthlyTotal,
      dailyDeductions: dailyDeductions.map((t: any) => ({
        date: t.referenceId?.replace("daily-usage-", ""),
        amount: t.amount,
        description: t.description,
      })),
    });
  });

  // --- Portal Theme ---
  app.get("/api/my-theme", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.json({});
    const cacheKey = `theme:${companyId}`;
    const cached = await cacheGet<any>(cacheKey);
    if (cached !== null) return res.json(cached);
    const company = await storage.getCompany(companyId);
    const theme = (company as any)?.themeSettings ?? {};
    await cacheSet(cacheKey, theme, 120_000);
    res.json(theme);
  });

  app.patch("/api/my-theme", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const updated = await storage.updateCompany(companyId, { themeSettings: req.body } as any);
    await cacheDel(`theme:${companyId}`);
    res.json((updated as any)?.themeSettings ?? {});
  });

  // --- Customer Profile ---
  app.get("/api/customer-profile", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const company = await storage.getCompany(companyId);
    if (!company) return res.status(404).json({ message: "Company not found" });
    res.json(company);
  });

  app.patch("/api/customer-profile", requireAdmin, upload.single("companyLogo"), async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(400).json({ message: "No company context" });
    const body = { ...req.body };
    if (body.creditsBased) body.creditsBased = body.creditsBased === "true";
    if (body.pauseBilling) body.pauseBilling = body.pauseBilling === "true";
    if (req.file) body.companyLogoUrl = `/uploads/${req.file.filename}`;
    const updated = await storage.updateCompany(companyId, body);
    res.json(updated);
  });

  // --- Command Centre ---
  app.get("/api/command-centre", requireAdmin, async (req, res) => {
    try {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.json({
      summary: { totalExecutions24h: 0, failedExecutions24h: 0, errorRate: 0, avgLatency: 0, p99Latency: 0, totalRetries: 0, pendingReviews: 0, openAlerts: 0, p0Alerts: 0, p1Alerts: 0 },
      dailyStats: [], agentStats: [], orchestrators: [], scheduledWorkflows: [], alerts: [], anomalies: [], thresholds: {}, recentExecutions: [],
    });

    const [alerts, workflows, agents, logs] = await Promise.all([
      storage.getCommandCentreAlerts(companyId),
      storage.getAiWorkflows(companyId),
      storage.getAiAgents(),
      storage.getAiExecutionLogs(),
    ]);

    const companyWorkflows = workflows;
    const companyWorkflowIds = companyWorkflows.map((w: any) => w.id);
    const companyLogs = logs.filter((l: any) => companyWorkflowIds.includes(l.workflowId));

    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const last7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const recentLogs = companyLogs.filter((l: any) => new Date(l.startedAt) >= last24h);
    const weekLogs = companyLogs.filter((l: any) => new Date(l.startedAt) >= last7d);

    const totalExecutions24h = recentLogs.length;
    const failedExecutions24h = recentLogs.filter((l: any) => l.status === "failed").length;
    const completedLogs24h = recentLogs.filter((l: any) => l.status === "completed" && l.durationMs);
    const avgLatency = completedLogs24h.length > 0
      ? Math.round(completedLogs24h.reduce((sum: number, l: any) => sum + (l.durationMs || 0), 0) / completedLogs24h.length)
      : 0;
    const p99Latency = completedLogs24h.length > 0
      ? (() => {
        const sorted = completedLogs24h.map((l: any) => l.durationMs || 0).sort((a: number, b: number) => a - b);
        return sorted[Math.floor(sorted.length * 0.99)] || 0;
      })()
      : 0;
    const errorRate = totalExecutions24h > 0 ? (failedExecutions24h / totalExecutions24h) * 100 : 0;
    const totalRetries = recentLogs.reduce((sum: number, l: any) => sum + (l.retryCount || 0), 0);
    const pendingReviews = recentLogs.filter((l: any) => l.requiresHumanReview && l.humanReviewStatus !== "approved" && l.humanReviewStatus !== "rejected").length;

    const dailyStats = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(now.getTime() - (6 - i) * 24 * 60 * 60 * 1000);
      const dayStr = date.toISOString().slice(0, 10);
      const dayLogs = weekLogs.filter((l: any) => {
        const logDate = new Date(l.startedAt).toISOString().slice(0, 10);
        return logDate === dayStr;
      });
      return {
        date: dayStr,
        total: dayLogs.length,
        failed: dayLogs.filter((l: any) => l.status === "failed").length,
        completed: dayLogs.filter((l: any) => l.status === "completed").length,
        avgLatency: (() => {
          const completed = dayLogs.filter((l: any) => l.status === "completed" && l.durationMs);
          return completed.length > 0 ? Math.round(completed.reduce((s: number, l: any) => s + (l.durationMs || 0), 0) / completed.length) : 0;
        })(),
      };
    });

    const agentStats = agents.filter((a: any) => a.isActive).map((agent: any) => {
      const agentLogs = companyLogs.filter((l: any) => l.agentId === agent.id);
      const recentAgentLogs = agentLogs.filter((l: any) => new Date(l.startedAt) >= last24h);
      const failedAgent = recentAgentLogs.filter((l: any) => l.status === "failed").length;
      const completedAgent = recentAgentLogs.filter((l: any) => l.status === "completed" && l.durationMs);
      const agentAvgLatency = completedAgent.length > 0
        ? Math.round(completedAgent.reduce((s: number, l: any) => s + (l.durationMs || 0), 0) / completedAgent.length)
        : 0;
      const agentErrorRate = recentAgentLogs.length > 0 ? (failedAgent / recentAgentLogs.length) * 100 : 0;
      const lastExecution = agentLogs.length > 0 ? agentLogs[0] : null;
      const agentCost = recentAgentLogs.length * 1.0;

      return {
        id: agent.id,
        name: agent.name,
        module: agent.module,
        isActive: agent.isActive,
        totalExecutions: recentAgentLogs.length,
        failedExecutions: failedAgent,
        errorRate: Math.round(agentErrorRate * 100) / 100,
        avgLatency: agentAvgLatency,
        cost: agentCost,
        retries: recentAgentLogs.reduce((s: number, l: any) => s + (l.retryCount || 0), 0),
        lastExecution: lastExecution ? {
          status: lastExecution.status,
          startedAt: lastExecution.startedAt,
          durationMs: lastExecution.durationMs,
        } : null,
      };
    });

    const orchestrators = companyWorkflows.map((w: any) => {
      const steps = (w.steps as any[]) || [];
      const agentIds = steps.map((s: any) => s.agentId).filter(Boolean);
      return {
        id: w.id,
        name: w.name,
        orchestrationType: w.orchestrationType,
        isActive: w.isActive,
        agentIds,
      };
    });

    const scheduledWorkflows = companyWorkflows.filter((w: any) => w.triggerType === "scheduled").map((w: any) => {
      const wLogs = companyLogs.filter((l: any) => l.workflowId === w.id);
      const recentWLogs = wLogs.filter((l: any) => new Date(l.startedAt) >= last24h);
      const failedW = recentWLogs.filter((l: any) => l.status === "failed").length;
      const schedule = (w.metadata as any)?.schedule || "daily";
      return {
        id: w.id,
        name: w.name,
        orchestrationType: w.orchestrationType,
        schedule,
        isActive: w.isActive,
        totalExecutions: recentWLogs.length,
        failedExecutions: failedW,
        lastRun: wLogs.length > 0 ? wLogs[0].startedAt : null,
        lastStatus: wLogs.length > 0 ? wLogs[0].status : null,
        steps: w.steps,
      };
    });

    const openAlerts = alerts.filter((a: any) => a.status === "open" || a.status === "escalated");
    const p0Alerts = openAlerts.filter((a: any) => a.severity === "P0");
    const p1Alerts = openAlerts.filter((a: any) => a.severity === "P1");

    const thresholds = {
      errorRateThreshold: 5,
      errorRateDurationMins: 5,
      p99LatencyThreshold: 800,
      p0EscalationMins: 10,
      cooldownSeconds: 30,
      payrollAccuracyThreshold: 95,
    };

    const activeAnomalies: any[] = [];
    if (errorRate > thresholds.errorRateThreshold) {
      activeAnomalies.push({
        type: "high_error_rate",
        severity: "P0",
        message: `Error rate ${errorRate.toFixed(1)}% exceeds ${thresholds.errorRateThreshold}% threshold`,
        value: errorRate,
        threshold: thresholds.errorRateThreshold,
      });
    }
    if (p99Latency > thresholds.p99LatencyThreshold) {
      activeAnomalies.push({
        type: "high_latency",
        severity: "P1",
        message: `P99 latency ${p99Latency}ms exceeds ${thresholds.p99LatencyThreshold}ms threshold`,
        value: p99Latency,
        threshold: thresholds.p99LatencyThreshold,
      });
    }
    if (totalRetries > totalExecutions24h * 0.1) {
      activeAnomalies.push({
        type: "high_retry_rate",
        severity: "P2",
        message: `High retry count (${totalRetries}) correlated with errors`,
        value: totalRetries,
        threshold: Math.ceil(totalExecutions24h * 0.1),
      });
    }

    const recentExecutions = companyLogs.slice(0, 50).map((l: any) => ({
      id: l.id,
      agentId: l.agentId,
      workflowId: l.workflowId,
      agentName: l.agentName,
      module: l.module,
      action: l.action,
      status: l.status,
      durationMs: l.durationMs,
      retryCount: l.retryCount,
      errorMessage: l.errorMessage,
      requiresHumanReview: l.requiresHumanReview,
      humanReviewStatus: l.humanReviewStatus,
      startedAt: l.startedAt,
      completedAt: l.completedAt,
      input: l.input,
      output: l.output,
      traceId: l.id,
    }));

    res.json({
      summary: {
        totalExecutions24h,
        failedExecutions24h,
        errorRate: Math.round(errorRate * 100) / 100,
        avgLatency,
        p99Latency,
        totalRetries,
        pendingReviews,
        openAlerts: openAlerts.length,
        p0Alerts: p0Alerts.length,
        p1Alerts: p1Alerts.length,
      },
      dailyStats,
      agentStats,
      orchestrators,
      scheduledWorkflows,
      alerts: openAlerts,
      anomalies: activeAnomalies,
      thresholds,
      recentExecutions,
    });
    } catch (error: any) {
      console.error("Command Centre API error:", error);
      res.status(500).json({ message: error.message || "Internal server error" });
    }
  });

  app.get("/api/command-centre/agent-trigger-status/:agentId", requireAdmin, async (req, res) => {
    try {
      const { agentId } = req.params;
      const agent = await storage.getAiAgent(agentId);
      if (!agent) return res.status(404).json({ message: "Agent not found" });
      const allLogs = await storage.getAiExecutionLogs();
      const agentLogs = allLogs
        .filter((l: any) => l.agentId === agentId)
        .sort((a: any, b: any) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
      const todayStr = new Date().toISOString().slice(0, 10);
      const todayLogs = agentLogs.filter((l: any) => new Date(l.startedAt).toISOString().slice(0, 10) === todayStr);
      const lastLog = agentLogs[0] || null;
      const triggeredToday = todayLogs.length > 0;
      res.json({
        agentId,
        agentName: agent.name,
        isActive: agent.isActive,
        triggeredToday,
        todayCount: todayLogs.length,
        todayLogs: todayLogs.slice(0, 5).map((l: any) => ({
          id: l.id,
          status: l.status,
          action: l.action,
          triggeredBy: l.triggeredBy,
          startedAt: l.startedAt,
          completedAt: l.completedAt,
          durationMs: l.durationMs,
          errorMessage: l.errorMessage,
        })),
        lastLog: lastLog ? {
          id: lastLog.id,
          status: lastLog.status,
          action: lastLog.action,
          triggeredBy: lastLog.triggeredBy,
          startedAt: lastLog.startedAt,
          completedAt: lastLog.completedAt,
          durationMs: lastLog.durationMs,
        } : null,
        recentHistory: agentLogs.slice(0, 20).map((l: any) => ({
          id: l.id,
          status: l.status,
          action: l.action,
          triggeredBy: l.triggeredBy,
          startedAt: l.startedAt,
          durationMs: l.durationMs,
          errorMessage: l.errorMessage,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/command-centre/trigger-payroll-run", requireAdmin, async (req, res) => {
    const DAILY_PAYROLL_AGENT_ID = "0ecdd7ac-505f-48d0-9a53-9a217c00e1a2";
    const INDIA_PAYROLL_ORCH_ID = "1e457df5-9dcb-4914-98e5-b482a677c6cf";
    const today = new Date().toISOString().split("T")[0];

    const agent = await storage.getAiAgent(DAILY_PAYROLL_AGENT_ID);
    if (!agent || !agent.isActive) return res.status(404).json({ message: "DailyPayrollScheduler_Agent not found or inactive" });

    const agentLog = await storage.createAiExecutionLog({
      agentId: agent.id,
      agentName: agent.name,
      module: agent.module,
      action: "daily-schedule",
      status: "running",
      input: { date: today, triggeredFrom: "Command Centre (Manual)" },
      triggeredBy: "manual",
    });

    try {
      const openai = getOpenAIClient();
      const prompt = `Run the daily payroll scheduling task for ${today}. Collate attendance for all employees for the day and trigger the IndiaPayrollCalculator_Orchestration to calculate net pay. Report a structured summary including: total employees processed, any attendance gaps, payroll run status, and any errors encountered.`;
      const startTime = Date.now();
      const response = await openai.chat.completions.create({
        model: agent.model,
        messages: [
          ...(agent.systemPrompt ? [{ role: "system" as const, content: agent.systemPrompt }] : []),
          { role: "user", content: prompt },
        ],
        max_tokens: agent.maxTokens,
      });
      const durationMs = Date.now() - startTime;
      const content = response.choices[0]?.message?.content || "";
      let agentOutput: any;
      try {
        agentOutput = JSON.parse(content.replace(/^```(?:json)?\n?/g, "").replace(/\n?```$/g, ""));
      } catch {
        agentOutput = { response: content };
      }
      await storage.updateAiExecutionLog(agentLog.id, {
        status: "completed", output: agentOutput, durationMs, completedAt: new Date(),
      });

      executeOrchestration(INDIA_PAYROLL_ORCH_ID, "manual").catch((err: any) => {
        console.error(`IndiaPayrollCalculator_Orchestration error: ${err.message}`);
      });

      res.json({
        agentLogId: agentLog.id,
        agentStatus: "completed",
        agentOutput,
        orchestrationStatus: "started",
        message: "DailyPayrollScheduler_Agent completed. IndiaPayrollCalculator_Orchestration is running in the background.",
      });
    } catch (err: any) {
      await storage.updateAiExecutionLog(agentLog.id, {
        status: "failed", errorMessage: err.message, durationMs: 0, completedAt: new Date(),
      });
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/command-centre/alerts/:id", requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    const validStatuses = ["open", "acknowledged", "escalated", "resolved", "suppressed"];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
    }
    const now = new Date();
    const updateData: any = { status };
    if (status === "acknowledged") updateData.acknowledgedAt = now;
    if (status === "resolved") updateData.resolvedAt = now;
    if (status === "escalated") updateData.escalatedAt = now;
    const updated = await storage.updateCommandCentreAlert(id, updateData);
    if (!updated) return res.status(404).json({ message: "Alert not found" });
    res.json(updated);
  });

  app.post("/api/command-centre/replay/:logId", requireAdmin, async (req, res) => {
    const logId = req.params.logId;
    const log = await storage.getAiExecutionLog(logId);
    if (!log) return res.status(404).json({ message: "Execution log not found" });
    res.json({ message: "Replay queued", logId, originalInput: log.input, agentId: log.agentId });
  });

  app.post("/api/command-centre/ai-resolve", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const { message, context } = req.body;
      if (!message) return res.status(400).json({ message: "Message is required" });

      const openai = getOpenAIClient();

      const systemPrompt = `You are the Zyphos Command Centre AI Resolution Agent. You help administrators monitor and resolve issues with AI agent orchestration.

Your capabilities:
- Analyze execution anomalies (high error rates, latency spikes, agent failures)
- Diagnose root causes from execution traces, logs, and metrics
- Recommend and execute remediation actions
- Acknowledge/resolve alerts
- Adjust thresholds and escalation policies
- Replay failed executions
- Suppress noisy alerts during maintenance windows

Severity Tiers:
- P0 Critical: Revenue impact (e.g., payroll fail >10%) → GWS + WhatsApp notification, auto-escalate after 10 min
- P1 High: Agent loops/hallucinations → GWS/Slack/Teams
- P2 Medium: Tool failures/high cost → Email/Dashboard
- P3 Low: Minor latency spikes → Logs only

Thresholds:
- Error rate >5% for 5+ mins triggers alert
- P99 latency >800ms sustained triggers alert
- Payroll accuracy <95% triggers human review
- Cooldown: group_wait 30s
- P0 auto-escalation: 10 mins without acknowledgment

When resolving issues:
1. First analyze the current system state and identify the root cause
2. Explain what you've found in clear, non-technical language
3. Recommend specific actions to resolve the issue
4. If you take action, confirm what was done and verify the result
5. Always explain the impact and any follow-up needed

Be concise, action-oriented, and confirm resolution clearly.`;

      const contextStr = context ? `\n\nCurrent Command Centre State:\n${JSON.stringify(context, null, 2)}` : "";

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      let clientDisconnected = false;
      req.on("close", () => { clientDisconnected = true; });

      const stream = await openai.chat.completions.create({
        model: AI_STANDARD,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message + contextStr },
        ],
        stream: true,
        max_completion_tokens: 4096,
      });

      let fullResponse = "";
      for await (const chunk of stream) {
        if (clientDisconnected) break;
        const content = chunk.choices[0]?.delta?.content || "";
        if (content) {
          fullResponse += content;
          res.write(`data: ${JSON.stringify({ content })}\n\n`);
        }
      }

      if (companyId && context?.anomalies?.length > 0) {
        for (const anomaly of context.anomalies) {
          await storage.createCommandCentreAlert({
            companyId,
            severity: anomaly.severity,
            title: `AI Resolution: ${anomaly.type}`,
            description: `Auto-analyzed: ${anomaly.message}. Resolution attempted via AI agent.`,
            category: anomaly.type,
            channel: "dashboard",
            status: "acknowledged",
            metadata: { aiResponse: fullResponse.slice(0, 500), resolvedBy: "ai-agent" },
          });
        }
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (error: any) {
      console.error("AI Resolution error:", error);
      if (res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: error.message || "AI resolution failed" })}\n\n`);
        res.end();
      } else {
        res.status(500).json({ message: error.message || "AI resolution failed" });
      }
    }
  });

  // AI Payroll Command Centre — natural language command executor
  app.post("/api/payroll-command/execute", requireAuth, aiApiLimiter, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const { command } = req.body;
      if (!command || !command.trim()) return res.status(400).json({ message: "Command is required" });

      const openai = getOpenAIClient();
      const allEmployees = companyId ? await storage.getEmployees(companyId) : await storage.getEmployees();

      // Batch-fetch latest basic_salary per employee from payroll_records as a fallback
      // for employees whose salary field is 0 or null in the employees table
      const salaryFallbackRows = companyId
        ? await db.execute(sql`
            SELECT employee_id, MAX(basic_salary)::numeric as basic_salary
            FROM payroll_records
            WHERE company_id = ${companyId} AND basic_salary > 0
            GROUP BY employee_id
          `)
        : { rows: [] };
      const salaryFallbackMap: Record<string, number> = {};
      for (const row of (salaryFallbackRows as any).rows ?? []) {
        salaryFallbackMap[row.employee_id] = Number(row.basic_salary) || 0;
      }

      const employeeList = allEmployees.map(e => ({
        id: e.id,
        name: `${e.firstName} ${e.lastName}`,
        firstName: e.firstName,
        lastName: e.lastName,
        salary: Number(e.salary) > 0 ? Number(e.salary) : (salaryFallbackMap[e.id] ?? 0),
        department: e.department,
        designation: e.designation,
        location: e.location || "",
        cityState: (e as any).cityState || (e as any).city_state || "",
      }));

      // Fetch available report templates
      let availableTemplates: any[] = [];
      if (companyId) {
        availableTemplates = await db.select().from(documentTemplates).where(eq(documentTemplates.companyId, companyId));
      }
      const templateList = availableTemplates.map(t => ({ id: t.id, name: t.name, description: t.description }));

      // Load saved admin instructions for this company
      let savedInstructions = "";
      if (companyId) {
        const instrRecord = await storage.getCommandCentreInstructions(companyId);
        savedInstructions = instrRecord?.instructions?.trim() || "";
      }

      // Detect dominant country from employee locations for payroll config selection
      const INDIA_CITIES = ["mumbai", "delhi", "bangalore", "bengaluru", "hyderabad", "chennai", "pune", "ahmedabad", "kolkata", "cuttack", "surat", "jaipur", "lucknow", "kanpur", "nagpur", "indore", "thane", "bhopal", "visakhapatnam", "vadodara", "india", "maharashtra", "gujarat", "karnataka", "tamilnadu", "telangana", "rajasthan", "odisha"];
      const locationTexts = employeeList.map(e => `${e.location} ${e.cityState}`.toLowerCase()).join(" ");
      const dominantCountry = INDIA_CITIES.some(c => locationTexts.includes(c)) ? "IN" : "OTHER";

      const today = new Date().toISOString().split("T")[0];
      const currentMonth = new Date().toLocaleString("en-US", { month: "long" });
      const currentYear = new Date().getFullYear();

      const systemPrompt = `You are an intelligent Payroll Command Interpreter for Zyphos. Your job is to parse natural language payroll commands from payroll operators and return a structured JSON action plan. Keep your responses compact — never repeat employee lists or large data in the response.
${savedInstructions ? `\n== ADMIN INSTRUCTIONS (always follow these) ==\n${savedInstructions}\n== END ADMIN INSTRUCTIONS ==\n` : ""}
Available employees (${employeeList.length} total):
${JSON.stringify(employeeList.map(e => ({ id: e.id, name: e.name, department: e.department, designation: e.designation, salary: e.salary, location: e.location })))}

Available report templates:
${JSON.stringify(templateList)}

Today's date: ${today}
Current month: ${currentMonth} ${currentYear}

Supported action types:
1. "add_attendance" - Add one or more attendance days for an employee
   Fields: { type: "add_attendance", employeeId, employeeName, date, hoursWorked (default 8), notes }
2. "add_other_earnings" - Add other earnings (bonus, incentive, allowance, extra pay, reimbursement, etc.) for an employee
   Fields: { type: "add_other_earnings", employeeId, employeeName, amount, description, month, year }
3. "add_other_deductions" - Add a deduction (fine, penalty, recovery, loan deduction, other deduction, etc.) for an employee
   Fields: { type: "add_other_deductions", employeeId, employeeName, amount, description, month, year }
   IMPORTANT: When user mentions any kind of deduction (fine, penalty, deduct, cut from salary, recovery), always use this type — NEVER use add_other_earnings.
4. "add_salary_advance" - Record a salary advance for an employee
   Fields: { type: "add_salary_advance", employeeId, employeeName, amount, reason }
5. "salary_increment" - Apply a salary increment for one or more employees
   Fields: { type: "salary_increment", employeeId, employeeName, currentSalary, newSalary, incrementPercent, incrementAmount, notes }
6. "generate_report" - Generate and download a report using an available template
   Fields: { type: "generate_report", templateId, templateName, reportScope: "all" | "department", department? }
   Use this when the user asks to generate, download, or export a report. Match the template by name fuzzy.
7. "show_computation" - Show a full salary computation/breakdown for an employee for the current month
   Fields: { type: "show_computation", employeeId, employeeName }
   Use this when the user asks to "show the computation", "show the breakdown", "show the final computation", "show net pay", "show salary breakdown", or any similar phrase. If the user asks to perform an action AND show computation for the same employees, include both the action item AND a show_computation item for each affected employee.

Rules:
- Always match employee names fuzzy (e.g., "Rahul" matches "Rahul Kumar")
- For salary_increment with percentage: newSalary = Math.round(currentSalary * (1 + percent/100))
- If multiple employees are mentioned, return multiple action items
- If employee not found, include { type: "error", employeeName, reason: "Employee not found" }
- If asked to generate a report but no matching template found, include { type: "error", reason: "No matching template found" }
- When the user asks to show computation, always include a show_computation action for each relevant employee
- Return ONLY valid JSON in this exact format: { "summary": "...", "actions": [...] }
- The summary should be a concise, human-readable description of what will be done`;

      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: command },
        ],
        response_format: { type: "json_object" },
        temperature: 0.1,
        max_tokens: 1000,
      });

      const parsed = JSON.parse(response.choices[0]?.message?.content || "{}");
      const actions: any[] = parsed.actions || [];
      const results: any[] = [];

      for (const action of actions) {
        if (action.type === "error") {
          results.push({ ...action, status: "error" });
          continue;
        }

        try {
          if (action.type === "add_attendance") {
            const record = await storage.createAttendance({
              employeeId: action.employeeId,
              companyId: companyId || null,
              date: action.date || today,
              checkIn: "09:00",
              checkOut: "18:00",
              status: "present",
              hoursWorked: String(action.hoursWorked || 8),
            });
            results.push({ ...action, status: "success", recordId: record.id, message: `Attendance added for ${action.employeeName} on ${action.date || today}` });

          } else if (action.type === "add_other_earnings") {
            const adj = await storage.createPayrollAdjustment({
              employeeId: action.employeeId,
              companyId: companyId || null,
              adjustmentType: "other_earnings",
              amount: String(action.amount),
              description: action.description || `Other earnings via command`,
              month: action.month || currentMonth,
              year: action.year || currentYear,
            });
            results.push({ ...action, status: "success", recordId: adj.id, message: `Other earnings of ${action.amount} added for ${action.employeeName}` });

          } else if (action.type === "add_other_deductions") {
            const adj = await storage.createPayrollAdjustment({
              employeeId: action.employeeId,
              companyId: companyId || null,
              adjustmentType: "other_deductions",
              amount: String(action.amount),
              description: action.description || `Deduction via command`,
              month: action.month || currentMonth,
              year: action.year || currentYear,
            });
            results.push({ ...action, status: "success", recordId: adj.id, message: `Deduction of ${action.amount} added for ${action.employeeName}` });

          } else if (action.type === "add_salary_advance") {
            const advance = await storage.createSalaryAdvance({
              employeeId: action.employeeId,
              companyId: companyId || null,
              amount: String(action.amount),
              reason: action.reason || `Salary advance via command`,
              status: "approved",
            });
            results.push({ ...action, status: "success", recordId: advance.id, message: `Salary advance of ${action.amount} recorded for ${action.employeeName}` });

          } else if (action.type === "salary_increment") {
            const updated = await storage.updateEmployee(action.employeeId, {
              salary: String(action.newSalary),
            });
            if (updated) {
              await storage.createPayrollAdjustment({
                employeeId: action.employeeId,
                companyId: companyId || null,
                adjustmentType: "salary_increment",
                amount: String(action.incrementAmount || (action.newSalary - action.currentSalary)),
                description: action.notes || `Salary incremented by ${action.incrementPercent}% via command`,
                month: currentMonth,
                year: currentYear,
              });
              results.push({ ...action, status: "success", message: `Salary updated for ${action.employeeName}: ${action.currentSalary} to ${action.newSalary} (+${action.incrementPercent}%)` });
            } else {
              results.push({ ...action, status: "error", reason: "Employee update failed" });
            }

          } else if (action.type === "generate_report") {
            const ExcelJS = await import("exceljs");
            const xlsxMod = await import("xlsx");
            const XLSX = (xlsxMod as any).default ?? xlsxMod;
            const fs = await import("fs");

            // Resolve which template to use (prefer templateId, fall back to name match)
            let templateRecord = availableTemplates.find(t => t.id === action.templateId);
            if (!templateRecord && action.templateName) {
              const needle = action.templateName.toLowerCase();
              templateRecord = availableTemplates.find(t =>
                t.name.toLowerCase().includes(needle) || needle.includes(t.name.toLowerCase())
              );
            }
            if (!templateRecord) {
              results.push({ ...action, status: "error", reason: "No matching template found in the system" });
              continue;
            }

            // Fetch employees with manager name resolved via SQL join
            const empRows = await db.execute(sql`
              SELECT
                e.employee_id,
                e.first_name, e.last_name,
                e.date_of_birth, e.gender, e.department, e.designation,
                e.location, e.city_state,
                e.father_name, e.blood_group,
                e.join_date,
                e.pan, e.aadhaar, e.uan,
                e.account_holder_name, e.bank_name, e.bank_account, e.ifsc_code,
                e.phone, e.email,
                e.employment_type, e.status,
                e.present_address, e.permanent_address,
                COALESCE(m.first_name || ' ' || m.last_name, '') AS manager_name
              FROM employees e
              LEFT JOIN employees m ON e.manager_id = m.id
              WHERE e.company_id = ${companyId}
              ORDER BY e.employee_id
            `);
            const empData: any[] = (empRows as any).rows ?? (empRows as any);

            // Scope filter
            const scopedEmps = action.reportScope === "department" && action.department
              ? empData.filter(e => e.department?.toLowerCase() === action.department?.toLowerCase())
              : empData;

            // Read the actual uploaded template file to get exact headers and sheet structure
            const templateBuffer = await readUpload(path.basename(templateRecord.fileUrl));
            if (!templateBuffer) throw new Error("The template file is missing");
            const templateWb = XLSX.read(templateBuffer, { type: "buffer" });
            const templateSheetName = templateWb.SheetNames[0];
            const templateWs = templateWb.Sheets[templateSheetName];

            // Extract column headers from row 1 of the template
            const templateRange = XLSX.utils.decode_range(templateWs["!ref"] || "A1:A1");
            const templateHeaders: string[] = [];
            for (let C = templateRange.s.c; C <= templateRange.e.c; C++) {
              const cellAddr = XLSX.utils.encode_cell({ r: 0, c: C });
              const cell = templateWs[cellAddr];
              if (cell) templateHeaders.push(String(cell.v));
            }

            // Map each template column header to the corresponding employee field value
            const mapColumnToValue = (header: string, e: any): string => {
              const h = header.toLowerCase().replace(/\s+/g, "");
              const mapping: Record<string, () => string> = {
                "employeecode": () => e.employee_id || "",
                "employeename": () => `${e.first_name || ""} ${e.last_name || ""}`.trim(),
                "dateofbirth": () => e.date_of_birth || "",
                "dob": () => e.date_of_birth || "",
                "gender": () => e.gender || "",
                "department": () => e.department || "",
                "designation": () => e.designation || "",
                "locationname": () => e.location || "",
                "worklocation": () => e.location || "",
                "statename": () => e.city_state || "",
                "ptstatename": () => e.city_state || "",
                "fathername": () => e.father_name || "",
                "bloodgroup": () => e.blood_group || "",
                "doj": () => e.join_date || "",
                "dateofjoining": () => e.join_date || "",
                "pan": () => e.pan || "",
                "aadhaar": () => e.aadhaar || "",
                "uan": () => e.uan || "",
                "esicno": () => "",
                "accountholdername": () => e.account_holder_name || "",
                "bankname": () => e.bank_name || "",
                "accountnumber": () => e.bank_account || "",
                "ifsccode": () => e.ifsc_code || "",
                "mobileno": () => e.phone || "",
                "mobile": () => e.phone || "",
                "phone": () => e.phone || "",
                "primaryemail": () => e.email || "",
                "email": () => e.email || "",
                "lwd": () => "",
                "manager": () => e.manager_name || "",
                "employmentcontractstatus": () => e.status || "",
                "pfgrosslogic": () => "",
                "pf gross logic": () => "",
                "pfgross": () => "",
                "presentaddress": () => e.present_address || "",
                "permanentaddress": () => e.permanent_address || "",
              };
              const fn = mapping[h];
              return fn ? fn() : "";
            };

            // Build output workbook with exceljs (avoids SheetJS prototype-pollution CVEs)
            const wb = new (ExcelJS as any).Workbook();
            const ws = wb.addWorksheet(templateSheetName);

            // Header row (bold)
            const headerRow = ws.addRow(templateHeaders);
            headerRow.font = { bold: true };

            // Data rows
            scopedEmps.forEach(e => {
              ws.addRow(templateHeaders.map(h => mapColumnToValue(h, e)));
            });

            // Auto-width columns (approx)
            ws.columns = templateHeaders.map((h: string) => ({
              header: h,
              width: Math.max(h.length + 2, 14),
            }));

            const safeName = templateRecord.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
            const fileName = `report-${safeName}-${Date.now()}.xlsx`;
            const outputPath = path.join(UPLOADS_DIR, fileName);
            const outBuffer = await wb.xlsx.writeBuffer();
            fs.writeFileSync(outputPath, Buffer.from(outBuffer as ArrayBuffer));
            await pushUpload(outputPath);

            results.push({
              ...action,
              status: "success",
              downloadUrl: `/uploads/${fileName}`,
              fileName,
              message: `${templateRecord.name} report generated — ${scopedEmps.length} employees, ${templateHeaders.length} columns`,
            });

          } else if (action.type === "show_computation") {
            // Find employee in list
            const emp = employeeList.find(e => e.id === action.employeeId);
            if (!emp) {
              results.push({ ...action, status: "error", reason: `Employee not found: ${action.employeeName}` });
              continue;
            }
            const grossSalary = Number(emp.salary) || 0;

            // Fetch published payroll config — prefer company subscription, then country match, then first
            let payrollConfig: any = null;
            const allConfigs = await storage.getPublishedPayrollConfigs();
            if (companyId) {
              const companySubs = await storage.getPayrollConfigSubscriptionsByCompany(companyId);
              if (companySubs.length > 0) {
                payrollConfig = allConfigs.find((c: any) => c.id === companySubs[0].configId) ?? null;
              }
            }
            if (!payrollConfig) {
              // Use country detected from employee locations
              payrollConfig = allConfigs.find((c: any) => c.countryCode === dominantCountry)
                ?? allConfigs.find((c: any) => c.companyId === companyId)
                ?? allConfigs[0]
                ?? null;
            }

            // Compute base salary breakdown
            let baseComputation: any = null;
            if (payrollConfig && grossSalary > 0) {
              try {
                baseComputation = computeSalaryDeterministic(payrollConfig, grossSalary, payrollConfig.payFrequency || "monthly");
              } catch (_) { /* ignore */ }
            }

            // Fetch this employee's other earnings and advances for current month
            const adjRows = await db.execute(sql`
              SELECT adjustment_type, SUM(amount::numeric) as total
              FROM payroll_adjustments
              WHERE employee_id = ${emp.id}
                AND (month = ${currentMonth} OR month = ${String(new Date().getMonth() + 1).padStart(2, "0")})
                AND year = ${currentYear}
              GROUP BY adjustment_type
            `);
            const adjustments: any[] = (adjRows as any).rows ?? (adjRows as any);

            const advRows = await db.execute(sql`
              SELECT SUM(amount::numeric) as total
              FROM salary_advances
              WHERE employee_id = ${emp.id} AND status = 'approved'
              LIMIT 1
            `);
            const advTotal = Number(((advRows as any).rows ?? (advRows as any))[0]?.total) || 0;

            // Build earnings and deductions from adjustments
            const otherEarnings: { name: string; amount: number }[] = [];
            const deductionAdj: { name: string; amount: number }[] = [];
            for (const adj of adjustments) {
              const amt = Number(adj.total) || 0;
              if (amt <= 0) continue;
              if (adj.adjustment_type === "other_earnings") otherEarnings.push({ name: "Other Earnings", amount: amt });
              else if (adj.adjustment_type === "other_deductions") deductionAdj.push({ name: "Other Deductions", amount: amt });
              else if (adj.adjustment_type === "salary_advance") deductionAdj.push({ name: "Salary Advance Recovery", amount: amt });
              else if (adj.adjustment_type === "salary_increment") { /* already in base salary */ }
            }
            if (advTotal > 0) deductionAdj.push({ name: "Salary Advance", amount: advTotal });

            const round2 = (n: number) => Math.round(n * 100) / 100;
            const otherEarningsTotal = round2(otherEarnings.reduce((s, e) => s + e.amount, 0));
            const adjDeductionsTotal = round2(deductionAdj.reduce((s, d) => s + d.amount, 0));

            const currency = baseComputation?.summary?.currency || payrollConfig?.currency || "INR";
            // Only include a base "Gross Salary" line when we actually have a non-zero salary;
            // otherwise omit it so we don't show a misleading ₹0 line.
            const baseEarnings = baseComputation
              ? baseComputation.earnings
              : grossSalary > 0
                ? [{ name: "Gross Salary", amount: grossSalary }]
                : [];
            const baseDeductions = baseComputation ? baseComputation.employeeDeductions : [];
            const baseNet = baseComputation ? baseComputation.summary.netSalary : grossSalary;

            const finalNet = round2(baseNet + otherEarningsTotal - adjDeductionsTotal);
            const baseSalaryUnconfigured = grossSalary === 0 && !baseComputation;

            results.push({
              ...action,
              status: "success",
              message: `Salary computation for ${emp.name} — ${currentMonth} ${currentYear}${baseSalaryUnconfigured ? ". Note: Base CTC not configured for this employee — showing variable adjustments only." : ""}`,
              computation: {
                employeeName: emp.name,
                period: `${currentMonth} ${currentYear}`,
                currency,
                grossSalary,
                earnings: [
                  ...baseEarnings,
                  ...otherEarnings,
                ],
                deductions: [
                  ...baseDeductions,
                  ...deductionAdj,
                ],
                netSalary: finalNet,
                summary: {
                  totalEarnings: round2((baseComputation?.summary?.totalEarnings ?? grossSalary) + otherEarningsTotal),
                  totalDeductions: round2((baseComputation?.summary?.totalDeductions ?? 0) + adjDeductionsTotal),
                  netSalary: finalNet,
                },
              },
            });
          } else {
            // Unknown action type — give a clear error instead of silently failing
            results.push({
              ...action,
              status: "error",
              reason: `Unknown action type: "${action.type}". Supported: add_attendance, add_other_earnings, add_other_deductions, add_salary_advance, salary_increment, generate_report, show_computation.`,
            });
          }
        } catch (err: any) {
          results.push({ ...action, status: "error", reason: err.message });
        }
      }

      const successCount = results.filter(r => r.status === "success").length;
      const errorCount = results.filter(r => r.status === "error").length;

      res.json({
        command,
        summary: parsed.summary || `Executed ${successCount} action(s)`,
        results,
        successCount,
        errorCount,
        executedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error("Payroll command error:", error);
      res.status(500).json({ message: error.message || "Failed to process command" });
    }
  });

  const ALLOWED_TEMPLATE_EXTS = new Set([".xlsx", ".xls", ".docx", ".doc", ".csv", ".pdf"]);
  const ALLOWED_TEMPLATE_MIMES = new Set([
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/msword",
    "text/csv",
    "application/csv",
    "text/plain",
    "application/pdf",
  ]);

  const templateUpload = multer({
    storage: multer.diskStorage({
      destination: UPLOADS_DIR,
      filename: (_req, file, cb) => {
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(null, "tpl-" + uniqueSuffix + path.extname(file.originalname));
      },
    }),
    limits: { fileSize: 20 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ALLOWED_TEMPLATE_EXTS.has(ext) && ALLOWED_TEMPLATE_MIMES.has(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error("Only .xlsx, .xls, .docx, .doc, .csv, and .pdf files are allowed"));
      }
    },
  });

  app.get("/api/templates", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(400).json({ message: "No company context" });
      const rows = await db.select().from(documentTemplates)
        .where(eq(documentTemplates.companyId, companyId))
        .orderBy(documentTemplates.createdAt);
      const { page, limit } = parsePagination(req);
      res.json(paginateArray(rows, page, limit));
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.post("/api/templates", requireAdmin, templateUpload.single("file"), async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(400).json({ message: "No company context" });
      if (!req.file) return res.status(400).json({ message: "No file uploaded" });
      const ext = path.extname(req.file.originalname).toLowerCase();
      const fileType = [".xlsx", ".xls", ".csv"].includes(ext) ? "excel" : [".docx", ".doc"].includes(ext) ? "word" : "pdf";
      const [row] = await db.insert(documentTemplates).values({
        companyId,
        name: req.body.name || req.file.originalname.replace(/\.[^.]+$/, ""),
        description: req.body.description || null,
        fileType,
        fileName: req.file.originalname,
        fileUrl: `/uploads/${req.file.filename}`,
        fileSize: req.file.size,
        category: req.body.category || null,
      }).returning();
      res.json(row);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.patch("/api/templates/:id", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(400).json({ message: "No company context" });
      const { name, description, category } = req.body;
      const [row] = await db.update(documentTemplates)
        .set({ name, description, category, updatedAt: new Date() })
        .where(eq(documentTemplates.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ message: "Template not found" });
      res.json(row);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.post("/api/templates/:id/replace", requireAdmin, templateUpload.single("file"), async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(400).json({ message: "No company context" });
      if (!req.file) return res.status(400).json({ message: "No file uploaded" });
      const ext = path.extname(req.file.originalname).toLowerCase();
      const fileType = [".xlsx", ".xls", ".csv"].includes(ext) ? "excel" : [".docx", ".doc"].includes(ext) ? "word" : "pdf";
      const [row] = await db.update(documentTemplates)
        .set({ fileName: req.file.originalname, fileUrl: `/uploads/${req.file.filename}`, fileType, fileSize: req.file.size, updatedAt: new Date() })
        .where(eq(documentTemplates.id, req.params.id))
        .returning();
      if (!row) return res.status(404).json({ message: "Template not found" });
      res.json(row);
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.delete("/api/templates/:id", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.delete(documentTemplates).where(eq(documentTemplates.id, req.params.id)).returning();
      if (!row) return res.status(404).json({ message: "Template not found" });
      res.json({ success: true });
    } catch (error: any) { res.status(500).json({ message: error.message }); }
  });

  app.get("/api/payroll/dashboard-chart-data", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const companyFilter = companyId ? sql`AND company_id = ${companyId}` : sql``;
      const companyFilterPlain = companyId ? sql`WHERE company_id = ${companyId}` : sql`WHERE 1=1`;

      const [deptRows, monthlyRows, adjRows, empRows] = await Promise.all([
        db.execute(sql`SELECT department, COUNT(*)::int as count FROM employees ${companyFilterPlain} AND department IS NOT NULL GROUP BY department ORDER BY count DESC LIMIT 8`),
        db.execute(sql`SELECT TO_CHAR(date, 'Mon YYYY') as label, EXTRACT(MONTH FROM date)::int as month_num, EXTRACT(YEAR FROM date)::int as year_num, COUNT(*)::int as count FROM attendance WHERE 1=1 ${companyFilter} AND date >= NOW() - INTERVAL '6 months' GROUP BY label, month_num, year_num ORDER BY year_num, month_num`),
        db.execute(sql`SELECT TO_CHAR(created_at, 'Mon YYYY') as label, EXTRACT(MONTH FROM created_at)::int as month_num, EXTRACT(YEAR FROM created_at)::int as year_num, SUM(amount)::float as total FROM payroll_adjustments WHERE 1=1 ${companyFilter} AND created_at >= NOW() - INTERVAL '6 months' GROUP BY label, month_num, year_num ORDER BY year_num, month_num`),
        db.execute(sql`SELECT salary::float as salary, department FROM employees ${companyFilterPlain} AND salary > 0 ORDER BY salary DESC LIMIT 5`),
      ]);

      res.json({
        departments: (deptRows.rows ?? []) as Array<{ department: string; count: number }>,
        monthlyAttendance: (monthlyRows.rows ?? []) as Array<{ label: string; count: number }>,
        monthlyAdjustments: (adjRows.rows ?? []) as Array<{ label: string; total: number }>,
        topSalaries: (empRows.rows ?? []) as Array<{ salary: number; department: string }>,
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to fetch chart data" });
    }
  });

  app.get("/api/payroll/control-panel-stats", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const now = new Date();
      const monthParam = req.query.month ? parseInt(req.query.month as string) : now.getMonth() + 1;
      const yearParam = req.query.year ? parseInt(req.query.year as string) : now.getFullYear();

      const monthStr = String(monthParam).padStart(2, "0");
      const monthStart = `${yearParam}-${monthStr}-01`;
      const nextMonth = monthParam === 12 ? 1 : monthParam + 1;
      const nextYear = monthParam === 12 ? yearParam + 1 : yearParam;
      const nextMonthStr = String(nextMonth).padStart(2, "0");
      const monthEnd = `${nextYear}-${nextMonthStr}-01`;
      const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
      const monthName = monthNames[monthParam - 1];

      const companyFilter = companyId ? sql`AND company_id = ${companyId}` : sql``;

      const [r1, r2, r3, r4, r5, r6, r7] = await Promise.all([
        db.execute(sql`SELECT COUNT(*)::int as count FROM employees WHERE join_date >= ${monthStart} AND join_date < ${monthEnd} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM employees WHERE 1=1 ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM attendance WHERE date >= ${monthStart} AND date < ${monthEnd} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM attendance WHERE date >= ${monthStart} AND date < ${monthEnd} AND status IN ('absent','lop','half-day') ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM payroll_adjustments WHERE adjustment_type = 'salary_increment' AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM payroll_adjustments WHERE adjustment_type = 'other_earnings' AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM salary_advances WHERE EXTRACT(MONTH FROM requested_at) = ${monthParam} AND EXTRACT(YEAR FROM requested_at) = ${yearParam} ${companyFilter}`),
      ]);

      const toNum = (r: any) => {
        const row = r?.rows?.[0] ?? r?.[0] ?? {};
        return parseInt(String(row?.count ?? 0)) || 0;
      };

      res.json({
        month: monthParam,
        year: yearParam,
        monthLabel: `${monthName} ${yearParam}`,
        stats: {
          newJoiners: toNum(r1),
          totalEmployees: toNum(r2),
          attendanceInputs: toNum(r3),
          lopRecords: toNum(r4),
          salaryRevisions: toNum(r5),
          variableInputs: toNum(r6),
          salaryAdvances: toNum(r7),
          salaryProcessing: toNum(r2),
        },
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to fetch stats" });
    }
  });

  app.get("/api/payroll/control-panel-v2", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const now = new Date();
      const monthParam = req.query.month ? parseInt(req.query.month as string) : now.getMonth() + 1;
      const yearParam = req.query.year ? parseInt(req.query.year as string) : now.getFullYear();

      const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];
      const monthName = MONTH_NAMES[monthParam - 1];
      const monthStr = String(monthParam).padStart(2, "0");
      const monthStart = `${yearParam}-${monthStr}-01`;
      const monthEnd = `${yearParam}-${String(monthParam === 12 ? 1 : monthParam + 1).padStart(2, "0")}-01`;
      const companyFilter = companyId ? sql` AND company_id = ${companyId}` : sql``;
      const companyFilterNoAnd = companyId ? sql` WHERE company_id = ${companyId}` : sql``;

      // Hours until end of month
      const endOfMonth = new Date(yearParam, monthParam, 0, 23, 59, 59);
      const dueInHours = Math.max(0, Math.round((endOfMonth.getTime() - now.getTime()) / (1000 * 3600)));

      const [
        totalEmps,
        attendanceSynced,
        lastSyncedRow,
        salRevProcessed,
        salRevTotal,
        newHiresThisMonth,
        docsIncomplete,
        resignedCount,
        variableReceived,
        variableTotal,
        variableProcessed,
        salaryProcessedCount,
        salaryProcessedValue,
        varianceCount,
        varianceValue,
        avgSalaryRow,
      ] = await Promise.all([
        db.execute(sql`SELECT COUNT(*)::int as count FROM employees WHERE status = 'active' ${companyFilter}`),
        db.execute(sql`SELECT COUNT(DISTINCT employee_id)::int as count FROM attendance WHERE date >= ${monthStart} AND date < ${monthEnd} ${companyFilter}`),
        db.execute(sql`SELECT MAX(date) as last_sync FROM attendance ${companyFilterNoAnd}`),
        db.execute(sql`SELECT COUNT(DISTINCT employee_id)::int as count FROM payroll_adjustments WHERE adjustment_type = 'salary_increment' AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COALESCE(SUM(amount),0)::numeric as total FROM payroll_adjustments WHERE adjustment_type = 'salary_increment' AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM employees WHERE join_date >= ${monthStart} AND join_date < ${monthEnd} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM employees WHERE (pan IS NULL OR pan = '' OR aadhaar IS NULL OR aadhaar = '' OR bank_account IS NULL OR bank_account = '') ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM employees WHERE status IN ('resigned','terminated','notice') ${companyFilter}`),
        db.execute(sql`SELECT COUNT(DISTINCT employee_id)::int as count FROM payroll_adjustments WHERE adjustment_type IN ('other_earnings','other_deductions') AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COALESCE(SUM(amount),0)::numeric as total FROM payroll_adjustments WHERE adjustment_type IN ('other_earnings','other_deductions') AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(DISTINCT employee_id)::int as count FROM payroll_adjustments WHERE adjustment_type IN ('other_earnings','other_deductions') AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COUNT(*)::int as count FROM payroll_records WHERE (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} AND status = 'paid' ${companyFilter}`),
        db.execute(sql`SELECT COALESCE(SUM(net_salary),0)::numeric as total FROM payroll_records WHERE (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} AND status = 'paid' ${companyFilter}`),
        db.execute(sql`SELECT COUNT(DISTINCT employee_id)::int as count FROM payroll_adjustments WHERE adjustment_type = 'salary_increment' AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COALESCE(SUM(amount),0)::numeric as total FROM payroll_adjustments WHERE adjustment_type = 'salary_increment' AND (month = ${monthName} OR month = ${monthStr}) AND year = ${yearParam} ${companyFilter}`),
        db.execute(sql`SELECT COALESCE(AVG(salary),0)::numeric as avg FROM employees WHERE status = 'active' ${companyFilter}`),
      ]);

      const n = (r: any) => parseInt(String((r?.rows ?? r)?.[0]?.count ?? 0)) || 0;
      const v = (r: any) => parseFloat(String((r?.rows ?? r)?.[0]?.total ?? 0)) || 0;
      const avg = (r: any) => parseFloat(String((r?.rows ?? r)?.[0]?.avg ?? 0)) || 0;

      const total = n(totalEmps);
      const attSynced = n(attendanceSynced);
      const attPct = total > 0 ? Math.round((attSynced / total) * 100) : 0;
      const lastSync = (lastSyncedRow?.rows ?? lastSyncedRow)?.[0]?.last_sync ?? null;
      const salRevDone = n(salRevProcessed);
      const salRevDue = Math.max(0, total - salRevDone);
      const totalIncrement = v(salRevTotal);
      const newHires = n(newHiresThisMonth);
      const docsGap = n(docsIncomplete);
      const resigned = n(resignedCount);
      const varRecCount = n(variableReceived);
      const varTotalVal = v(variableTotal);
      const varProcCount = n(variableProcessed);
      const salProcCount = n(salaryProcessedCount);
      const salProcVal = v(salaryProcessedValue);
      const varCountAdj = n(varianceCount);
      const varValueAdj = v(varianceValue);
      const avgSal = avg(avgSalaryRow);

      res.json({
        monthLabel: `${monthName} ${yearParam}`,
        month: monthParam,
        year: yearParam,
        kpi: {
          totalEmployees: total,
          avgSalary: Math.round(avgSal),
          exits: resigned,
          attendance: attSynced,
          attendancePct: attPct,
          salaryRevisions: salRevDone,
          newJoiners: newHires,
        },
        attendance: {
          dueInHours,
          lastSyncedAt: lastSync,
          syncedCount: attSynced,
          totalEmployees: total,
          syncedPct: total > 0 ? Math.round((attSynced / total) * 100) : 0,
        },
        salaryRevisions: {
          dueThisMonth: salRevDue,
          processedSoFar: salRevDone,
          totalIncrementalCTC: totalIncrement,
          totalIncrementalGross: Math.round(totalIncrement * 0.7),
          totalEmployees: total,
        },
        onboarding: {
          toBeOnboarded: Math.max(0, newHires),
          onboardedTillDate: newHires,
          documentsNotCollected: docsGap,
          totalEmployees: total,
        },
        resignations: {
          resignedTillDate: resigned,
          resignationToApprove: 0,
          fnfCompleted: 0,
          totalEmployees: total,
        },
        variableInputs: {
          receivedCount: varRecCount,
          totalValue: varTotalVal,
          processedCount: varProcCount,
          processedValue: varTotalVal,
          totalEmployees: total,
        },
        salaryProcessed: {
          processedCount: salProcCount,
          totalValue: salProcVal,
          varianceCount: varCountAdj,
          varianceValue: varValueAdj,
          totalEmployees: total,
        },
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to fetch control panel data" });
    }
  });

  app.get("/api/payroll-command/history", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const [advances, adjustments] = await Promise.all([
        storage.getSalaryAdvances(companyId),
        storage.getPayrollAdjustments(companyId),
      ]);
      res.json({ advances, adjustments });
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to fetch history" });
    }
  });

  // ── Employee Pay Components ────────────────────────────────────────────────
  // GET  /api/pay/employee-components?employeeId=&companyId=
  // POST /api/pay/employee-components  — bulk upsert (replaces active set for employee+company)
  // DELETE /api/pay/employee-components — deactivate all for employeeId+companyId
  app.get("/api/pay/employee-components", requireAuth, async (req, res) => {
    try {
      const companyId = req.query.companyId as string | undefined || await getSessionCompanyId(req) || undefined;
      const employeeId = req.query.employeeId as string | undefined;
      if (employeeId) {
        const rows = await storage.getEmployeePayComponents(employeeId, companyId);
        return res.json(rows);
      }
      if (companyId) {
        const rows = await storage.getEmployeePayComponentsByCompany(companyId);
        return res.json(rows);
      }
      res.status(400).json({ message: "employeeId or companyId required" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/pay/employee-components", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(403).json({ message: "No company" });
      const { employeeId, components } = req.body;
      if (!employeeId || !Array.isArray(components) || components.length === 0) {
        return res.status(400).json({ message: "employeeId and components[] required" });
      }
      const rows = await storage.upsertEmployeePayComponents(
        components.map((c: any) => ({ ...c, companyId, employeeId }))
      );
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/pay/employee-components", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const { employeeId } = req.body;
      if (!companyId || !employeeId) return res.status(400).json({ message: "employeeId required" });
      await storage.deactivateEmployeePayComponents(employeeId, companyId);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ── Pay Transactions ────────────────────────────────────────────────────────
  // GET  /api/pay/transactions?month=&year=
  // POST /api/pay/transactions            — create/recompute a transaction + its items
  // PATCH /api/pay/transactions/:id/status
  app.get("/api/pay/transactions", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(403).json({ message: "No company" });
      const payMonth = req.query.month as string | undefined;
      const payYear = req.query.year ? parseInt(req.query.year as string) : undefined;
      const rows = await storage.getPayTransactions(companyId, payMonth, payYear);
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/pay/transactions", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(403).json({ message: "No company" });
      const { employeeId, payMonth, payYear, payCycle = "monthly", payPeriodStart, payPeriodEnd, items = [],
              transactionType = "salary" } = req.body;
      if (!employeeId || !payMonth || !payYear) {
        return res.status(400).json({ message: "employeeId, payMonth, payYear required" });
      }
      const validTypes = ["salary", "reimbursement", "adhoc_payment", "full_and_final"];
      if (!validTypes.includes(transactionType)) {
        return res.status(400).json({ message: `transactionType must be one of: ${validTypes.join(", ")}` });
      }

      // Compute earned amounts for each item
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const processedItems = (items as any[]).map((item: any) => {
        const actual   = Number(item.actualAmount   ?? 0);
        const arrear   = Number(item.arrearAmount   ?? 0);
        const prorata  = Number(item.prorataAmount  ?? 0);
        const lop      = Number(item.lopAmount      ?? 0);
        const revLop   = Number(item.revokeLopAmount ?? 0);
        const adj      = Number(item.adjustment     ?? 0);
        const earned   = round2(actual + arrear + prorata - lop + revLop + adj);
        return { ...item, actualAmount: actual, arrearAmount: arrear, prorataAmount: prorata,
          lopAmount: lop, revokeLopAmount: revLop, adjustment: adj, earnedAmount: earned,
          companyId, employeeId };
      });

      const earnings = processedItems
        .filter((i: any) => i.componentType === "earning")
        .reduce((s: number, i: any) => s + Number(i.earnedAmount), 0);
      const deductions = processedItems
        .filter((i: any) => i.componentType === "deduction")
        .reduce((s: number, i: any) => s + Number(i.earnedAmount), 0);
      const netPay = round2(earnings - deductions);

      // Upsert transaction — for salary type, find existing to overwrite; others always create new
      const existingTx = transactionType === "salary"
        ? await storage.getPayTransactionByEmployee(employeeId, payMonth, payYear, "salary")
        : undefined;
      let tx: any;
      if (existingTx) {
        // Salary re-computation: replace items for the same transaction
        await db.delete(payItems).where(eq(payItems.payTransactionId, existingTx.id));
        tx = await storage.updatePayTransactionStatus(existingTx.id, "computed", req.session?.userId ?? undefined);
        // Also update the financials on the existing record
        await db.update(payTransactions)
          .set({ grossEarnings: String(round2(earnings)), totalDeductions: String(round2(deductions)), netPay: String(netPay) })
          .where(eq(payTransactions.id, existingTx.id));
        tx = { ...tx, grossEarnings: String(round2(earnings)), totalDeductions: String(round2(deductions)), netPay: String(netPay) };
      } else {
        tx = await storage.createPayTransaction({
          companyId, employeeId, transactionType, payMonth, payYear: Number(payYear), payCycle,
          payPeriodStart: payPeriodStart || null, payPeriodEnd: payPeriodEnd || null,
          grossEarnings: String(round2(earnings)),
          totalDeductions: String(round2(deductions)),
          netPay: String(netPay),
          status: "computed",
          processedBy: req.session?.userId ?? undefined,
        });
      }

      const savedItems = await storage.upsertPayItems(
        processedItems.map((i: any) => ({ ...i, payTransactionId: tx.id }))
      );
      res.json({ transaction: tx, items: savedItems });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/pay/transactions/:id/status", requireAuth, async (req, res) => {
    try {
      const { status } = req.body;
      if (!status) return res.status(400).json({ message: "status required" });
      const tx = await storage.updatePayTransactionStatus(
        req.params.id, status, req.session?.userId ?? undefined
      );
      res.json(tx);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ── Pay Items ────────────────────────────────────────────────────────────────
  // GET /api/pay/items?transactionId= or ?employeeId=&month=&year=
  app.get("/api/pay/items", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(403).json({ message: "No company" });
      const { transactionId, employeeId, month, year } = req.query as Record<string, string>;
      if (transactionId) {
        return res.json(await storage.getPayItemsByTransaction(transactionId));
      }
      if (employeeId) {
        return res.json(await storage.getPayItemsByEmployee(employeeId, companyId, month, year ? parseInt(year) : undefined));
      }
      res.status(400).json({ message: "transactionId or employeeId required" });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Command Centre Instructions — GET/PUT for admins
  app.get("/api/command-centre/instructions", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.json({ instructions: "" });
      const record = await storage.getCommandCentreInstructions(companyId);
      res.json({ instructions: record?.instructions || "", updatedAt: record?.updatedAt || null });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.put("/api/command-centre/instructions", requireAuth, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(400).json({ message: "Company context required" });
      const { instructions } = req.body;
      if (typeof instructions !== "string") return res.status(400).json({ message: "Instructions must be a string" });
      const platformUser = await storage.getPlatformUser(req.session.userId!);
      const record = await storage.upsertCommandCentreInstructions(companyId, instructions.trim(), platformUser?.id);
      res.json({ instructions: record.instructions, updatedAt: record.updatedAt });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── Pricing Config ──────────────────────────────────────────────────────────

  app.get("/api/pricing-config", requireAdmin, async (req, res) => {
    try {
      const cfg = await storage.getPricingConfig();
      res.json(cfg || null);
    } catch (err: any) { res.status(500).json({ message: err.message }); }
  });

  app.put("/api/pricing-config", requireAdmin, async (req, res) => {
    try {
      const cfg = await storage.upsertPricingConfig(req.body);
      res.json(cfg);
    } catch (err: any) { res.status(500).json({ message: err.message }); }
  });

  // ─── Integrators ─────────────────────────────────────────────────────────────

  // ── Integration Folders ────────────────────────────────────────────────────
  app.get("/api/integration-folders", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      res.json(await storage.getFolders(companyId));
    }
    catch (err: any) { res.status(500).json({ message: err.message }); }
  });

  app.post("/api/integration-folders", requireAdmin, async (req, res) => {
    try {
      const { name, parentId } = req.body;
      if (!name?.trim()) return res.status(400).json({ message: "name is required" });
      const companyId = await getSessionCompanyId(req);
      const folder = await storage.createFolder({ name: name.trim(), parentId: parentId || null, ...(companyId ? { companyId } : {}) });
      res.status(201).json(folder);
    } catch (err: any) { res.status(500).json({ message: err.message }); }
  });

  app.patch("/api/integration-folders/:id", requireAdmin, async (req, res) => {
    try {
      const folder = await storage.updateFolder(req.params.id, req.body);
      if (!folder) return res.status(404).json({ message: "Folder not found" });
      res.json(folder);
    } catch (err: any) { res.status(500).json({ message: err.message }); }
  });

  app.delete("/api/integration-folders/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deleteFolder(req.params.id);
      res.json({ success: true });
    } catch (err: any) { res.status(500).json({ message: err.message }); }
  });

  app.get("/api/integrations", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const list = await storage.getIntegrations(companyId);
      // Stored keys and tokens never go to the browser; an edit that sends the mask back keeps them.
      res.json(list.map((i) => ({ ...i, authConfig: i.authConfig ? maskStoredSecrets(i.authConfig) : null })));
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // A company admin may only reach their own company's integrations; super-admins reach all.
  async function ownIntegration(req: Request) {
    const item = await storage.getIntegration(req.params.id);
    if (!item) return undefined;
    const companyId = await getSessionCompanyId(req);
    if (companyId && item.companyId !== companyId) return undefined;
    return item;
  }

  app.get("/api/integrations/:id", requireAdmin, async (req, res) => {
    try {
      const item = await ownIntegration(req);
      if (!item) return res.status(404).json({ message: "Integration not found" });
      const safeItem = { ...item, authConfig: item.authConfig ? maskStoredSecrets(item.authConfig as any) : null };
      res.json(safeItem);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/integrations", requireAdmin, async (req, res) => {
    try {
      const { name, description, baseUrl, authType, authConfig, method, endpoint, headers, queryParams, payloadSchema, responseSchema, mappingConfig, status, folderId } = req.body;
      if (!name || !baseUrl) return res.status(400).json({ message: "name and baseUrl are required" });
      const validMethods = ["GET", "POST", "PUT", "DELETE", "PATCH"];
      if (method && !validMethods.includes(method)) return res.status(400).json({ message: "Invalid method" });
      const validAuthTypes = ["none", "api_key", "bearer", "oauth2"];
      if (authType && !validAuthTypes.includes(authType)) return res.status(400).json({ message: "Invalid authType" });
      const companyId = await getSessionCompanyId(req);
      const integration = await storage.createIntegration({
        name, description, baseUrl, authType: authType || "none", authConfig: authConfig || null,
        method: method || "GET", endpoint: endpoint || "/", headers: headers || null,
        queryParams: queryParams || null,
        payloadSchema: payloadSchema || null, responseSchema: responseSchema || null,
        mappingConfig: mappingConfig || null, status: status || "active",
        folderId: folderId || null,
        createdBy: req.session.userId,
        ...(companyId ? { companyId } : {}),
      });
      res.status(201).json(integration);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.patch("/api/integrations/:id", requireAdmin, async (req, res) => {
    try {
      const current = await ownIntegration(req);
      if (!current) return res.status(404).json({ message: "Integration not found" });
      const { id: _id, companyId: _company, createdBy: _by, ...changes } = req.body ?? {};
      if (changes.authConfig !== undefined) changes.authConfig = mergeSecrets(changes.authConfig, current.authConfig);
      const updated = await storage.updateIntegration(req.params.id, changes);
      if (!updated) return res.status(404).json({ message: "Integration not found" });
      res.json({ ...updated, authConfig: updated.authConfig ? maskStoredSecrets(updated.authConfig) : null });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.delete("/api/integrations/:id", requireAdmin, async (req, res) => {
    try {
      if (!(await ownIntegration(req))) return res.status(404).json({ message: "Integration not found" });
      await storage.deleteIntegration(req.params.id);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Execute / Test an integration (proxy call)
  app.post("/api/integrations/:id/execute", requireAdmin, async (req, res) => {
    try {
      const integration = await ownIntegration(req);
      if (!integration) return res.status(404).json({ message: "Integration not found" });
      const result = await executeIntegration(integration, req.body?.variables || {}, req.body?.overridePayload);
      await storage.createIntegrationLog({
        integrationId: integration.id,
        integrationName: integration.name,
        requestUrl: result.request.url,
        requestMethod: result.request.method,
        requestHeaders: result.request.headers as any,
        requestPayload: result.request.payload as any,
        responseStatus: typeof result.response.status === "number" ? result.response.status : null,
        responseBody: result.response.body as any,
        responseError: result.response.error || null,
        executionTimeMs: result.execution_time_ms,
        triggeredBy: req.session.userId,
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Generate integration config with AI
  app.post("/api/integrations/generate", requireAdmin, async (req, res) => {
    try {
      const { prompt } = req.body;
      if (!prompt?.trim()) return res.status(400).json({ message: "Prompt is required" });

      const openai = getOpenAIClient();
      const systemPrompt = `You are an expert API integration architect for the Zyphos platform. Your task is to generate a complete, production-ready API integration configuration from a plain-language description.

Return ONLY valid JSON — no markdown, no code fences, no extra text. The JSON must exactly match this schema:

{
  "name": "string — clear integration name (e.g. Slack — Send Message)",
  "description": "string — one-sentence description of what it does",
  "baseUrl": "string — API base URL only, no path (e.g. https://slack.com)",
  "endpoint": "string — path only, starting with / (e.g. /api/chat.postMessage)",
  "method": "GET | POST | PUT | PATCH | DELETE",
  "authType": "none | api_key | bearer | oauth2",
  "authConfig": {
    "For api_key use": { "keyName": "Authorization", "keyValue": "YOUR_API_KEY_HERE", "keyIn": "header" },
    "For bearer use": { "token": "YOUR_BEARER_TOKEN_HERE" },
    "For oauth2 use": { "clientId": "YOUR_CLIENT_ID", "tokenUrl": "https://token-endpoint" },
    "For none use": null
  },
  "headers": { "Content-Type": "application/json" },
  "queryParams": [
    { "enabled": true, "key": "param_name", "value": "param_value", "description": "what this param does" }
  ],
  "payloadSchema": [
    { "key": "field_name", "type": "string | number | boolean | array", "required": true, "defaultValue": "", "description": "field description" }
  ],
  "mappingConfig": [
    { "internalField": "employee.name", "apiField": "name", "transform": "none" }
  ]
}

Rules:
- authConfig must be null when authType is "none"
- queryParams must be [] when there are no query params
- payloadSchema should list all meaningful request body fields with accurate types and descriptions
- mappingConfig should map sensible Zyphos internal fields (e.g. employee.id, employee.name, company.name) to the API's expected field names
- Use real, documented endpoint paths from your knowledge of the specified service
- Replace actual secrets with descriptive placeholders like YOUR_SLACK_BOT_TOKEN, sk_live_YOUR_STRIPE_KEY
- Include Content-Type header for POST/PUT/PATCH requests
- Return one integration (the most useful/primary one) for the given prompt`;

      const response = await openai.chat.completions.create({
        model: AI_ADVANCED,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Generate a complete integration configuration for: ${prompt.trim()}` },
        ],
        temperature: 0.2,
        max_tokens: 2000,
      });

      const content = response.choices[0]?.message?.content?.trim();
      if (!content) return res.status(500).json({ message: "AI did not return a response" });

      const cleaned = content.replace(/^```(?:json)?\n?/i, "").replace(/\n?```$/i, "").trim();

      let generated: any;
      try {
        generated = JSON.parse(cleaned);
      } catch {
        return res.status(500).json({ message: "AI returned malformed JSON. Please try rephrasing your prompt.", raw: cleaned });
      }

      res.json(generated);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Test without saving — ad-hoc call
  app.post("/api/integrations/test", requireAdmin, async (req, res) => {
    try {
      const { baseUrl, endpoint, method, headers, authType, payload, queryParams, integrationId } = req.body;
      let { authConfig } = req.body;
      if (!baseUrl || !endpoint) return res.status(400).json({ message: "baseUrl and endpoint required" });
      // Testing a saved integration from its edit form: masked secrets mean "the stored ones".
      if (integrationId) {
        const stored = await storage.getIntegration(String(integrationId));
        const companyId = await getSessionCompanyId(req);
        if (stored && (!companyId || stored.companyId === companyId)) {
          // No credentials typed in: test with the stored ones.
          authConfig = authConfig && Object.keys(authConfig).length ? mergeSecrets(authConfig, stored.authConfig) : stored.authConfig;
        }
      }
      const fakeIntegration = { baseUrl, endpoint, method: method || "GET", headers, authType: authType || "none", authConfig, queryParams } as any;
      const result = await executeIntegration(fakeIntegration, {}, payload);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  app.get("/api/integration-logs", requireAdmin, async (req, res) => {
    try {
      const { integrationId } = req.query;
      const companyId = await getSessionCompanyId(req);
      const logs = await storage.getIntegrationLogs(integrationId as string | undefined, companyId);
      // Mask sensitive data in logs
      const safeLogs = logs.map(l => ({
        ...l,
        requestHeaders: maskSecrets(l.requestHeaders as any),
      }));
      res.json(safeLogs);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  startDailyUsageScheduler();

  // ── Startup repair: create missing AI agent module records for existing custom apps ──
  setImmediate(async () => {
    try {
      const allApps = await storage.getCustomApps();
      const existingModules = await storage.getAiAgentModules();
      const existingModuleValues = new Set(existingModules.map((m: any) => m.value));
      for (const app of allApps) {
        if (!existingModuleValues.has(app.slug)) {
          await storage.createAiAgentModule({
            name: app.name,
            value: app.slug,
            category: "Custom Apps",
            sortOrder: 0,
          });
          console.log(`[startup] Created missing AI agent module for app: ${app.name} (${app.slug})`);
        }
      }
    } catch (e: any) {
      console.error("[startup] AI agent module repair failed:", e.message);
    }
  });

  // ── Data Analytics: Repositories ─────────────────────────────────────────

  app.get("/api/data-repositories", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const repos = await storage.getDataRepositories(companyId!);
    res.json(repos);
  });

  app.post("/api/data-repositories", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const platformUser = req.session.userId ? await storage.getPlatformUser(req.session.userId) : null;
    const repo = await storage.createDataRepository({
      ...req.body,
      companyId: companyId!,
      createdBy: platformUser?.id,
      status: "pending",
    });
    res.json(repo);
  });

  app.get("/api/data-repositories/:id", requireAdmin, async (req, res) => {
    const repo = await storage.getDataRepository(req.params.id);
    if (!repo) return res.status(404).json({ message: "Not found" });
    res.json(repo);
  });

  app.put("/api/data-repositories/:id", requireAdmin, async (req, res) => {
    const repo = await storage.updateDataRepository(req.params.id, req.body);
    res.json(repo);
  });

  app.delete("/api/data-repositories/:id", requireAdmin, async (req, res) => {
    await storage.deleteDataRepository(req.params.id);
    res.json({ success: true });
  });

  // Test connection
  app.post("/api/data-repositories/:id/test-connection", requireAdmin, async (req, res) => {
    const repo = await storage.getDataRepository(req.params.id);
    if (!repo) return res.status(404).json({ message: "Not found" });
    const cfg = repo.connectionConfig || {};
    try {
      if (repo.dbType === "mongodb") {
        const info = await testMongoConnection(cfg);
        await storage.updateDataRepository(repo.id, { status: "connected" });
        return res.json({ success: true, ...info });
      } else if (repo.dbType === "mysql") {
        const rows = await queryMySqlDb(cfg, "SELECT DATABASE() AS db, VERSION() AS version");
        await storage.updateDataRepository(repo.id, { status: "connected" });
        return res.json({ success: true, database: (rows[0] as any)?.db, version: (rows[0] as any)?.version });
      } else if (repo.dbType === "mssql") {
        if (cfg.relayToken) registerToken(repo.id, cfg.relayToken);
        const rows = await queryMsSqlDb(cfg, "SELECT DB_NAME() AS db, @@VERSION AS version", repo.id);
        await storage.updateDataRepository(repo.id, { status: "connected" });
        return res.json({ success: true, database: (rows[0] as any)?.db, version: (rows[0] as any)?.version });
      } else if (repo.dbType === "oracle") {
        return res.status(400).json({ success: false, message: "Oracle requires native Oracle Client libraries. Please configure this source via the Integrators module." });
      } else if (repo.dbType === "bigquery" || repo.dbType === "snowflake") {
        return res.status(400).json({ success: false, message: `${repo.dbType === "bigquery" ? "Google BigQuery" : "Snowflake"} uses service account / cloud credentials. Please configure via the Integrators module.` });
      } else {
        const rows = await queryExternalDb(cfg, "SELECT current_database() AS db, version() AS version");
        await storage.updateDataRepository(repo.id, { status: "connected" });
        return res.json({ success: true, database: rows[0]?.db, version: rows[0]?.version });
      }
    } catch (err: any) {
      await storage.updateDataRepository(repo.id, { status: "error", scanLog: err.message });
      let message = err.message as string;

      // For MSSQL firewall errors, give actionable guidance about the Local Connector
      if (repo.dbType === "mssql") {
        console.log(`[mssql] test-connection error: ${message.slice(0, 300)}`);
        const isFirewall =
          message.includes("not allowed to access") ||
          message.includes("firewall") ||
          message.includes("Cannot open server") ||
          message.includes("ECONNREFUSED") ||
          message.includes("ENOTFOUND");
        if (isFirewall && !isRelayActive(repo.id)) {
          const blockedIp = message.match(/IP address '([^']+)'/)?.[1];
          // Persist the server IP so the Connection tab can show it for whitelisting
          if (blockedIp) {
            const existingCfg = (repo.connectionConfig || {}) as Record<string, any>;
            if (existingCfg.lastKnownServerIp !== blockedIp) {
              await storage.updateDataRepository(repo.id, {
                connectionConfig: { ...existingCfg, lastKnownServerIp: blockedIp },
              });
            }
          }
          message =
            `Connection blocked${blockedIp ? ` — server IP ${blockedIp} is not whitelisted` : ""} by the database firewall. ` +
            `Start the Local Connector on your device (see the command in the Connection tab) so queries route through your machine's IP instead.`;
        }
      }

      res.status(400).json({ success: false, message });
    }
  });

  // ── Local Connector: relay info (token + live status) ────────────────────────
  app.get("/api/data-repositories/:id/relay-info", requireAdmin, async (req, res) => {
    try {
      const repo = await storage.getDataRepository(req.params.id);
      if (!repo) return res.status(404).json({ message: "Repository not found" });

      let cfg = (repo.connectionConfig || {}) as Record<string, any>;
      let token = cfg.relayToken as string | undefined;

      if (!token) {
        token = generateToken();
        cfg = { ...cfg, relayToken: token };
        await storage.updateDataRepository(repo.id, { connectionConfig: cfg });
      }

      // Re-register after server restart so relay lookups still work
      registerToken(repo.id, token);

      const fwdProto = req.headers["x-forwarded-proto"];
      const proto = (Array.isArray(fwdProto) ? fwdProto[0] : fwdProto) || (req.secure ? "https" : "http");
      const wsProto = proto === "https" ? "wss" : "ws";
      const host = req.headers.host || "localhost:5000";

      // Resolve the server's outbound IP for Option B (whitelist in DB firewall).
      // Tier 1: IP Azure told us when the last test-connection was blocked (stored in DB).
      // Tier 2: IP cached at server startup by relay.ts (tries 4 services).
      const serverIp: string | null =
        (cfg.lastKnownServerIp as string | undefined) ?? getServerIp() ?? null;

      return res.json({
        token,
        connected: isRelayActive(repo.id),
        wsUrl: `${wsProto}://${host}/ws/relay/${token}`,
        scriptUrl: `${proto}://${host}/api/data-repositories/${repo.id}/relay-script`,
        serverIp,
      });
    } catch (err: any) {
      return res.status(500).json({ message: err.message });
    }
  });

  // ── Local Connector: serve relay.js script ────────────────────────────────
  app.get("/api/data-repositories/:id/relay-script", requireAdmin, async (req, res) => {
    const repo = await storage.getDataRepository(req.params.id);
    if (!repo) return res.status(404).json({ message: "Repository not found" });
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="relay.js"');
    res.send(getRelayScript());
  });

  // AI prompt → parse connection config
  app.post("/api/data-repositories/parse-connection", requireAdmin, async (req, res) => {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ message: "Prompt is required" });
    const openai = getOpenAIClient();
    const completion = await openai.chat.completions.create({
      model: AI_ADVANCED,
      temperature: 0.1,
      messages: [
        {
          role: "system",
          content: `You are a database connection string parser. Extract connection details from natural language and return a JSON object with fields: host, port, database, user, password, ssl (boolean). If a field is not mentioned, omit it. Return ONLY valid JSON.`,
        },
        { role: "user", content: prompt },
      ],
    });
    const raw = completion.choices[0]?.message?.content || "{}";
    try {
      const parsed = JSON.parse(raw.replace(/```json\n?|\n?```/g, "").trim());
      res.json({ config: parsed });
    } catch {
      res.json({ config: {}, raw });
    }
  });

  // ── Excel Import ──────────────────────────────────────────────────────────────
  const excelRepoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

  function inferExcelColumnType(rows: any[], col: string): string {
    const vals = rows.slice(0, 100).map((r: any) => r[col]).filter((v: any) => v != null);
    if (vals.length === 0) return "text";
    if (vals.every((v: any) => v instanceof Date)) return "date";
    if (vals.every((v: any) => typeof v === "number" && Number.isInteger(v))) return "integer";
    if (vals.every((v: any) => typeof v === "number")) return "numeric";
    if (vals.every((v: any) => typeof v === "boolean")) return "boolean";
    return "text";
  }

  app.post("/api/data-repositories/excel-import", requireAdmin, excelRepoUpload.single("file"), async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const userId = req.session.userId;
    if (!companyId) return res.status(401).json({ error: "Unauthorized" });
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const { name, description } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: "Name is required" });

    try {
      const XLSX = (await import("xlsx")) as any;
      const workbook = XLSX.read(req.file.buffer, { type: "buffer", cellDates: true });

      const allSheets: Array<{
        name: string;
        columns: Array<{ name: string; type: string; nullable: boolean; isPrimaryKey: boolean; isForeignKey: boolean }>;
        data: any[];
        rowCount: number;
      }> = [];

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: null });
        if (rows.length === 0) continue;
        const colNames = Object.keys(rows[0]);
        const columns = colNames.map((col: string) => ({
          name: col,
          type: inferExcelColumnType(rows, col),
          nullable: true,
          isPrimaryKey: false,
          isForeignKey: false,
        }));
        allSheets.push({ name: sheetName, columns, data: rows.slice(0, 10000), rowCount: rows.length });
      }

      if (allSheets.length === 0) return res.status(400).json({ error: "No data found in the file" });

      const repo = await storage.createDataRepository({
        companyId,
        name: name.trim(),
        description: description?.trim() || `Excel import: ${req.file.originalname}`,
        dbType: "excel",
        connectionType: "excel",
        connectionConfig: {
          fileName: req.file.originalname,
          sheets: allSheets.map(s => ({ name: s.name, rowCount: s.rowCount, data: s.data })),
        },
        status: "active",
        createdBy: userId || undefined,
      });

      for (const sheet of allSheets) {
        await storage.upsertDataRepositorySchemaItem({
          repositoryId: repo.id,
          tableName: sheet.name,
          tableType: "table",
          schemaName: "excel",
          columns: sheet.columns,
          relationships: [],
          rowEstimate: sheet.rowCount,
          isApproved: true,
        });
      }

      res.json({
        id: repo.id,
        name: repo.name,
        sheetCount: allSheets.length,
        totalRows: allSheets.reduce((s, sh) => s + sh.rowCount, 0),
      });
    } catch (err: any) {
      res.status(500).json({ error: "Excel import failed: " + err.message });
    }
  });

  // Scan schemas from external DB
  app.post("/api/data-repositories/:id/scan", requireAdmin, async (req, res) => {
    const repo = await storage.getDataRepository(req.params.id);
    if (!repo) return res.status(404).json({ message: "Not found" });

    // Route to appropriate scanner
    if (repo.dbType === "mongodb") {
      const cfg = repo.connectionConfig || {};
      await storage.updateDataRepository(repo.id, { status: "scanning" });
      try {
        const tablesSummary = await scanMongoSchema(cfg);
        const openai = getOpenAIClient();
        const schemaSummaryText = tablesSummary.map((t: any) =>
          `Collection: ${t.tableName}\nFields: ${(t.columns as any[]).map((c: any) => `${c.name} (${c.type})`).join(", ")}`
        ).join("\n\n");
        let aiRelationships: any = { tableRelationships: {} };
        try {
          const aiResp = await openai.chat.completions.create({
            model: AI_ADVANCED, temperature: 0.2, response_format: { type: "json_object" },
            messages: [
              { role: "system", content: `Analyze MongoDB collections and infer logical relationships. Return JSON: {"tableRelationships":{"<collection>":[{"relatedTable":"<name>","relationshipType":"one-to-many|many-to-one|many-to-many|one-to-one","joinColumn":"<field>","relatedColumn":"<field>","confidence":0.0-1.0,"reasoning":"<brief>"}]}}` },
              { role: "user", content: `Collections:\n\n${schemaSummaryText}` },
            ],
          });
          aiRelationships = JSON.parse(aiResp.choices[0]?.message?.content || "{}");
        } catch {}
        // Clear old schema entries before inserting fresh ones (prevents duplicates on re-scan)
        await storage.deleteDataRepositorySchemas(repo.id);
        await Promise.all(tablesSummary.map(async (t: any) => {
          await storage.upsertDataRepositorySchemaItem({
            repositoryId: repo.id,
            tableName: t.tableName,
            tableType: "collection",
            schemaName: "default",
            columns: t.columns,
            relationships: aiRelationships.tableRelationships?.[t.tableName] || [],
            rowEstimate: t.rowEstimate ?? null,
            isApproved: false,
          });
        }));
        await storage.updateDataRepository(repo.id, { status: "connected" });
        return res.json({ success: true, tablesCount: tablesSummary.length, schemaItems: tablesSummary });
      } catch (err: any) {
        await storage.updateDataRepository(repo.id, { status: "error", scanLog: err.message });
        return res.status(400).json({ success: false, message: err.message });
      }
    }

    if (repo.dbType === "mysql") {
      const cfg = repo.connectionConfig || {};
      await storage.updateDataRepository(repo.id, { status: "scanning" });
      try {
        const tablesSummary = await scanMySqlSchema(cfg);
        const openai = getOpenAIClient();
        const schemaSummaryText = tablesSummary.map((t: any) =>
          `Table: ${t.tableName}\nColumns: ${(t.columns as any[]).map((c: any) => `${c.name} (${c.type})${c.isPrimaryKey ? " PK" : ""}${c.isForeignKey ? ` FK→${c.references}` : ""}`).join(", ")}`
        ).join("\n\n");
        let aiRelationships: any = { tableRelationships: {} };
        try {
          const aiResp = await openai.chat.completions.create({
            model: AI_ADVANCED, temperature: 0.2, response_format: { type: "json_object" },
            messages: [
              { role: "system", content: `Analyze the MySQL schema and identify relationships. Return JSON: {"tableRelationships":{"<tableName>":[{"relatedTable":"<name>","relationshipType":"one-to-many|many-to-one|many-to-many|one-to-one","joinColumn":"<col>","relatedColumn":"<col>","confidence":0.0-1.0,"reasoning":"<brief>"}]}}` },
              { role: "user", content: `Tables:\n\n${schemaSummaryText}` },
            ],
          });
          aiRelationships = JSON.parse(aiResp.choices[0]?.message?.content || "{}");
        } catch {}
        // Clear old schema entries before inserting fresh ones (prevents duplicates on re-scan)
        await storage.deleteDataRepositorySchemas(repo.id);
        await Promise.all(tablesSummary.map(async (t: any) => {
          await storage.upsertDataRepositorySchemaItem({
            repositoryId: repo.id,
            tableName: t.tableName,
            tableType: "table",
            schemaName: t.schemaName || cfg.database,
            columns: t.columns,
            relationships: aiRelationships.tableRelationships?.[t.tableName] || [],
            rowEstimate: t.rowEstimate ?? null,
            isApproved: false,
          });
        }));
        await storage.updateDataRepository(repo.id, { status: "connected" });
        return res.json({ success: true, tablesCount: tablesSummary.length, schemaItems: tablesSummary });
      } catch (err: any) {
        await storage.updateDataRepository(repo.id, { status: "error", scanLog: err.message });
        return res.status(400).json({ success: false, message: err.message });
      }
    }

    if (repo.dbType === "mssql") {
      const cfg = repo.connectionConfig || {};
      await storage.updateDataRepository(repo.id, { status: "scanning" });
      if (cfg.relayToken) registerToken(repo.id, cfg.relayToken);
      try {
        // 1. Fetch tables + views (INFORMATION_SCHEMA only — no elevated perms needed)
        const tablesRows = await queryMsSqlDb(cfg, `
          SELECT TABLE_NAME AS table_name, TABLE_TYPE AS table_type, TABLE_SCHEMA AS table_schema
          FROM INFORMATION_SCHEMA.TABLES
          WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA','guest','db_owner','db_accessadmin','db_securityadmin','db_ddladmin','db_backupoperator','db_datareader','db_datawriter','db_denydatareader','db_denydatawriter')
          ORDER BY TABLE_SCHEMA, TABLE_NAME
        `, repo.id);

        // 2. Fetch columns (INFORMATION_SCHEMA only)
        const columnsRows = await queryMsSqlDb(cfg, `
          SELECT c.TABLE_NAME AS table_name, c.COLUMN_NAME AS column_name,
                 c.DATA_TYPE AS data_type, c.IS_NULLABLE AS is_nullable,
                 CASE WHEN pk.COLUMN_NAME IS NOT NULL THEN 1 ELSE 0 END AS is_primary_key,
                 CASE WHEN fk.COLUMN_NAME IS NOT NULL THEN 1 ELSE 0 END AS is_foreign_key,
                 fk.FK_TABLE AS references_table
          FROM INFORMATION_SCHEMA.COLUMNS c
          LEFT JOIN (
            SELECT ku.TABLE_NAME, ku.COLUMN_NAME
            FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
            JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE ku
              ON tc.CONSTRAINT_NAME = ku.CONSTRAINT_NAME AND tc.TABLE_NAME = ku.TABLE_NAME AND tc.TABLE_SCHEMA = ku.TABLE_SCHEMA
            WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
          ) pk ON c.TABLE_NAME = pk.TABLE_NAME AND c.COLUMN_NAME = pk.COLUMN_NAME
          LEFT JOIN (
            SELECT ku.TABLE_NAME, ku.COLUMN_NAME, ccu.TABLE_NAME AS FK_TABLE
            FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
            JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE ku
              ON tc.CONSTRAINT_NAME = ku.CONSTRAINT_NAME AND tc.TABLE_NAME = ku.TABLE_NAME AND tc.TABLE_SCHEMA = ku.TABLE_SCHEMA
            JOIN INFORMATION_SCHEMA.CONSTRAINT_COLUMN_USAGE ccu
              ON tc.CONSTRAINT_NAME = ccu.CONSTRAINT_NAME AND tc.TABLE_SCHEMA = ccu.TABLE_SCHEMA
            WHERE tc.CONSTRAINT_TYPE = 'FOREIGN KEY'
          ) fk ON c.TABLE_NAME = fk.TABLE_NAME AND c.COLUMN_NAME = fk.COLUMN_NAME
          WHERE c.TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA','guest')
          ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION
        `, repo.id);

        // Group columns by table
        const tableColumns: Record<string, any[]> = {};
        for (const row of columnsRows) {
          const tname = row.table_name;
          if (!tableColumns[tname]) tableColumns[tname] = [];
          tableColumns[tname].push({
            name: row.column_name,
            type: row.data_type,
            nullable: row.is_nullable === "YES",
            isPrimaryKey: Number(row.is_primary_key) === 1,
            isForeignKey: Number(row.is_foreign_key) === 1,
            references: row.references_table || undefined,
          });
        }

        const tablesSummary = tablesRows.map((t: any) => ({
          tableName: t.table_name,
          tableType: (t.table_type || "").includes("VIEW") ? "view" : "table",
          schemaName: t.table_schema,
          columns: tableColumns[t.table_name] || [],
          rowEstimate: Number(t.row_estimate) || 0,
        }));

        // AI relationship inference
        const openai = getOpenAIClient();
        const schemaSummaryText = tablesSummary.map((t: any) =>
          `Table: ${t.tableName}\nColumns: ${(t.columns as any[]).map((c: any) => `${c.name} (${c.type})${c.isPrimaryKey ? " PK" : ""}${c.isForeignKey ? ` FK→${c.references}` : ""}`).join(", ")}`
        ).join("\n\n");
        let aiRelationships: any = { tableRelationships: {} };
        try {
          const aiResp = await openai.chat.completions.create({
            model: AI_ADVANCED, temperature: 0.2, response_format: { type: "json_object" },
            messages: [
              { role: "system", content: `Analyze the SQL Server schema and identify relationships. Return JSON: {"tableRelationships":{"<tableName>":[{"relatedTable":"<name>","relationshipType":"one-to-many|many-to-one|many-to-many|one-to-one","joinColumn":"<col>","relatedColumn":"<col>","confidence":0.0-1.0,"reasoning":"<brief>"}]}}` },
              { role: "user", content: `Tables:\n\n${schemaSummaryText.slice(0, 8000)}` },
            ],
          });
          aiRelationships = JSON.parse(aiResp.choices[0]?.message?.content || "{}");
        } catch {}

        await Promise.all(tablesSummary.map(async (t: any) => {
          await storage.upsertDataRepositorySchemaItem({
            repositoryId: repo.id,
            tableName: t.tableName,
            tableType: t.tableType,
            schemaName: t.schemaName || cfg.database,
            columns: t.columns,
            relationships: aiRelationships.tableRelationships?.[t.tableName] || [],
            rowEstimate: t.rowEstimate ?? null,
            isApproved: false,
          });
        }));
        await storage.updateDataRepository(repo.id, { status: "scanned" });
        return res.json({ success: true, tablesCount: tablesSummary.length, schemaItems: tablesSummary });
      } catch (err: any) {
        console.error("[MSSQL SCAN ERROR]", err?.message, err?.stack);
        await storage.updateDataRepository(repo.id, { status: "error", scanLog: err.message });
        return res.status(400).json({ success: false, message: err.message });
      }
    }

    if (repo.dbType === "excel") {
      // Excel repos are fully set up at import time — schema already exists
      const schemas = await storage.getDataRepositorySchemas(repo.id);
      await storage.updateDataRepository(repo.id, { status: "active" });
      return res.json({ success: true, tableCount: schemas.length, schemaItems: schemas });
    }

    if (repo.dbType === "api_integrator") {
      const integratorId = (repo as any).integratorId;
      if (!integratorId) return res.status(400).json({ message: "No integrator linked to this repository." });
      const integration = await storage.getIntegration(integratorId);
      if (!integration) return res.status(400).json({ message: "Linked integrator not found." });

      await storage.updateDataRepository(repo.id, { status: "scanning" });
      try {
        const cfg = (repo.connectionConfig || {}) as Record<string, any>;
        const params = (cfg.params || {}) as Record<string, string>;
        const result = await executeIntegration(integration, params);
        const body = result.response.body as any;

        // Infer schema from the response
        let sampleRows: any[] = [];
        if (Array.isArray(body)) sampleRows = body.slice(0, 20);
        else if (body && typeof body === "object") {
          const arr = Object.values(body).find((v: any) => Array.isArray(v));
          sampleRows = arr ? (arr as any[]).slice(0, 20) : [body];
        }

        if (sampleRows.length > 0) {
          const colNames = [...new Set(sampleRows.flatMap((r: any) => Object.keys(r)))];
          const columns = colNames.map((col: string) => ({
            name: col,
            type: inferColumnTypeFromValues(sampleRows.map((r: any) => r[col])),
            nullable: true,
            isPrimaryKey: false,
            isForeignKey: false,
          }));
          await storage.upsertDataRepositorySchemaItem({
            repositoryId: repo.id,
            tableName: integration.name,
            tableType: "table",
            schemaName: "api",
            columns,
            relationships: [],
            rowEstimate: null,
            isApproved: true,
          });
        }

        await storage.updateDataRepository(repo.id, { status: "active" });
        return res.json({ success: true, tableCount: sampleRows.length > 0 ? 1 : 0 });
      } catch (err: any) {
        await storage.updateDataRepository(repo.id, { status: "error", scanLog: err.message });
        return res.status(400).json({ success: false, message: err.message });
      }
    }

    if (repo.dbType !== "postgresql") {
      return res.status(400).json({ message: `Schema scanning for '${repo.dbType}' requires configuration via the Integrators module.` });
    }

    const cfg = repo.connectionConfig || {};
    await storage.updateDataRepository(repo.id, { status: "scanning" });

    try {
      // 1. Fetch tables + views
      const tablesRows = await queryExternalDb(cfg, `
        SELECT table_name, table_type, table_schema
        FROM information_schema.tables
        WHERE table_schema NOT IN ('pg_catalog','information_schema')
        ORDER BY table_schema, table_name
      `);

      // 2. Fetch columns
      const columnsRows = await queryExternalDb(cfg, `
        SELECT c.table_name, c.column_name, c.data_type, c.is_nullable,
               CASE WHEN pk.column_name IS NOT NULL THEN true ELSE false END as is_primary_key,
               CASE WHEN fk.column_name IS NOT NULL THEN true ELSE false END as is_foreign_key,
               fk.foreign_table_name as references
        FROM information_schema.columns c
        LEFT JOIN (
          SELECT ku.table_name, ku.column_name
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage ku ON tc.constraint_name = ku.constraint_name
          WHERE tc.constraint_type = 'PRIMARY KEY'
        ) pk ON c.table_name = pk.table_name AND c.column_name = pk.column_name
        LEFT JOIN (
          SELECT ku.table_name, ku.column_name, ccu.table_name AS foreign_table_name
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage ku ON tc.constraint_name = ku.constraint_name
          JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name
          WHERE tc.constraint_type = 'FOREIGN KEY'
        ) fk ON c.table_name = fk.table_name AND c.column_name = fk.column_name
        WHERE c.table_schema NOT IN ('pg_catalog','information_schema')
        ORDER BY c.table_name, c.ordinal_position
      `);

      // 3. Row estimates
      const rowEstimates = await queryExternalDb(cfg, `
        SELECT relname as table_name, n_live_tup as row_estimate
        FROM pg_stat_user_tables
      `);
      const rowEstMap: Record<string, number> = {};
      for (const r of rowEstimates) rowEstMap[r.table_name] = Number(r.row_estimate);

      // 4. Group columns by table
      const tableColumns: Record<string, any[]> = {};
      for (const row of columnsRows) {
        if (!tableColumns[row.table_name]) tableColumns[row.table_name] = [];
        tableColumns[row.table_name].push({
          name: row.column_name,
          type: row.data_type,
          nullable: row.is_nullable === "YES",
          isPrimaryKey: row.is_primary_key === true,
          isForeignKey: row.is_foreign_key === true,
          references: row.references || undefined,
        });
      }

      // 5. Build schema summary for AI
      const tablesSummary = tablesRows.map((t: any) => ({
        tableName: t.table_name,
        tableType: t.table_type === "VIEW" ? "view" : "table",
        schemaName: t.table_schema,
        columns: tableColumns[t.table_name] || [],
      }));

      const schemaSummaryText = tablesSummary.map((t: any) =>
        `Table: ${t.tableName} (${t.tableType})\nColumns: ${(t.columns as any[]).map((c: any) => `${c.name} (${c.type})${c.isPrimaryKey ? " PK" : ""}${c.isForeignKey ? ` FK→${c.references}` : ""}`).join(", ")}`
      ).join("\n\n");

      // 6. Ask AI to identify relationships
      const openai = getOpenAIClient();
      const aiCompletion = await openai.chat.completions.create({
        model: AI_ADVANCED,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `You are a database schema analyst. Analyze the given database schema and identify logical master-detail/parent-child relationships between tables, including both explicit foreign keys and implied relationships based on naming conventions and column semantics.

For each table, return an array of relationships it has with other tables.

Return JSON in this exact format:
{
  "tableRelationships": {
    "<tableName>": [
      {
        "relatedTable": "<tableName>",
        "relationshipType": "one-to-many|many-to-one|many-to-many|one-to-one",
        "joinColumn": "<column in this table>",
        "relatedColumn": "<column in related table>",
        "confidence": 0.0-1.0,
        "reasoning": "<brief explanation>"
      }
    ]
  }
}`,
          },
          { role: "user", content: `Analyze these database tables and identify their relationships:\n\n${schemaSummaryText}` },
        ],
      });

      let aiRelationships: Record<string, any[]> = {};
      try {
        const parsed = JSON.parse(aiCompletion.choices[0]?.message?.content || "{}");
        aiRelationships = parsed.tableRelationships || {};
      } catch { /* ignore parse errors */ }

      // 7. Clear old schema entries and save new ones
      await storage.deleteDataRepositorySchemas(repo.id);
      for (const t of tablesSummary) {
        await storage.upsertDataRepositorySchemaItem({
          repositoryId: repo.id,
          schemaName: t.schemaName,
          tableName: t.tableName,
          tableType: t.tableType,
          columns: t.columns,
          aiRelationships: aiRelationships[t.tableName] || [],
          confirmedRelationships: [],
          isConfirmed: false,
          isIncludedInLake: true,
          rowEstimate: rowEstMap[t.tableName] || null,
        });
      }

      await storage.updateDataRepository(repo.id, {
        status: "scanned",
        scanLog: `Scanned ${tablesSummary.length} tables/views. AI identified relationships.`,
      });

      res.json({ success: true, tableCount: tablesSummary.length });
    } catch (err: any) {
      await storage.updateDataRepository(repo.id, { status: "error", scanLog: err.message });
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // Get schemas for a repository
  app.get("/api/data-repositories/:id/schemas", requireAdmin, async (req, res) => {
    const schemas = await storage.getDataRepositorySchemas(req.params.id);
    res.json(schemas);
  });

  // Update a single schema item (HITL relationship confirmation)
  app.put("/api/data-repositories/:repoId/schemas/:schemaId", requireAdmin, async (req, res) => {
    const updated = await storage.updateDataRepositorySchemaItem(req.params.schemaId, req.body);
    res.json(updated);
  });

  // ── Data Analytics: Data Lakes ────────────────────────────────────────────

  // Global data lakes list for the Data Lakes page
  // Lakes are configured at the parent-company level, so use parent company ID (not sub-company)
  app.get("/api/data-lakes", requireAdmin, async (req, res) => {
    const companyId = await getParentCompanyId(req);
    const lakes = await (storage as any).getAllDataLakes(companyId!);
    res.json(lakes);
  });

  app.get("/api/data-repositories/:id/data-lakes", requireAdmin, async (req, res) => {
    const lakes = await storage.getDataLakes(req.params.id);
    res.json(lakes);
  });

  app.post("/api/data-lakes", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const platformUser = req.session.userId ? await storage.getPlatformUser(req.session.userId) : null;
    const { repositoryIds = [], semanticLayerIds = [], ...rest } = req.body;
    if (repositoryIds.length === 0 && semanticLayerIds.length === 0) {
      return res.status(400).json({ message: "At least one semantic layer or source repository is required." });
    }
    const primaryRepoId = repositoryIds[0] || "";
    const lake = await storage.createDataLake({
      ...rest,
      repositoryId: primaryRepoId,
      repositoryIds,
      semanticLayerIds,
      companyId: companyId!,
      createdBy: platformUser?.id,
      status: "draft",
    });
    res.json(lake);
  });

  app.post("/api/data-repositories/:id/data-lakes", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const platformUser = req.session.userId ? await storage.getPlatformUser(req.session.userId) : null;
    const lake = await storage.createDataLake({
      ...req.body,
      repositoryId: req.params.id,
      repositoryIds: [req.params.id],
      companyId: companyId!,
      createdBy: platformUser?.id,
      status: "draft",
    });
    res.json(lake);
  });

  app.put("/api/data-lakes/:id", requireAdmin, async (req, res) => {
    const lake = await storage.updateDataLake(req.params.id, req.body);
    res.json(lake);
  });

  app.delete("/api/data-lakes/:id", requireAdmin, async (req, res) => {
    try {
      const lake = await storage.getDataLake(req.params.id);
      if (!lake) return res.status(404).json({ message: "Not found" });
      // Use raw SQL to guarantee execution — Drizzle ORM delete was silently no-oping
      const client = await pool.connect();
      try {
        await client.query("DELETE FROM data_lakes WHERE id = $1", [req.params.id]);
        await client.query("DELETE FROM data_lake_sync_schedules WHERE lake_id = $1", [req.params.id]);
      } finally {
        client.release();
      }
      console.log(`[data-lake] Deleted lake ${req.params.id} (${lake.name})`);
      res.json({ ok: true });
    } catch (err: any) {
      console.error("[data-lake] Delete failed:", err?.message);
      res.status(500).json({ message: err?.message || "Failed to delete" });
    }
  });

  // Generate DDL for data lake using AI
  app.post("/api/data-lakes/:id/generate-ddl", requireAdmin, async (req, res) => {
    // Declared outside try so the catch block can safely reference it even if the
    // error fires before the lake is fetched (avoids TDZ ReferenceError in catch).
    let preDdlStatus = "draft";
    try {
      const lake = await storage.getDataLake(req.params.id);
      if (!lake) return res.status(404).json({ message: "Not found" });

      // ── Source resolution: semantic layers take priority over raw repositories ──
      const lakeSemanticLayerIds: string[] = ((lake as any).semanticLayerIds as string[] | null)?.filter(Boolean) ?? [];
      let allSchemas: any[] = [];
      let allSemanticEntities: any[] = [];

      if (lakeSemanticLayerIds.length > 0) {
        // Semantic layer path — use curated entities instead of raw DB schemas
        for (const layerId of lakeSemanticLayerIds) {
          const layerEntities = await (storage as any).getDataSemanticEntitiesByLayer(layerId);
          allSemanticEntities.push(...layerEntities);
          // Build synthetic schema rows from entity definitions so the rest of the pipeline works
          for (const entity of layerEntities) {
            const cols = ((entity.columns as any[]) ?? []).map((c: any) => ({
              // Prefer the actual source column name so the generated DDL and
              // tableMapping use names that exactly match the source table,
              // eliminating snake_case ↔ PascalCase mismatches at deploy time.
              name: c.sourceColumn ?? c.name ?? "col",
              attributeName: c.name,   // kept for alias generation below
              type: c.type ?? "TEXT",
              isPrimaryKey: false,
              isForeignKey: false,
              description: c.description ?? "",
            }));
            allSchemas.push({
              tableName: entity.entityName,
              tableType: "TABLE",
              columns: cols,
              isIncludedInLake: true,
            });
          }
        }
        console.log(`[generate-ddl] Semantic layer mode — ${lakeSemanticLayerIds.length} layers, ${allSemanticEntities.length} entities, ${allSchemas.length} synthetic schemas`);
      } else {
        // Legacy path — gather schemas from all source repositories
        const repoIds: string[] = (((lake as any).repositoryIds as string[] | null)?.length
          ? (lake as any).repositoryIds as string[]
          : [lake.repositoryId]).filter(Boolean);
        for (const repoId of repoIds) {
          const [schemas, entities] = await Promise.all([
            storage.getDataRepositorySchemas(repoId),
            (storage as any).getDataSemanticEntities(repoId),
          ]);
          allSchemas.push(...schemas);
          allSemanticEntities.push(...entities);
        }
      }

      // Prefer schemas explicitly included in the lake; fall back to all schemas
      // Deduplicate by tableName — introspection runs can produce duplicate schema rows
      const includedSchemas = allSchemas.filter((s: any) => s.isIncludedInLake);
      const rawSchemasToUse = includedSchemas.length > 0 ? includedSchemas : allSchemas;
      const _seenSchemaNames = new Set<string>();
      const schemasToUse = rawSchemasToUse.filter((s: any) => {
        if (_seenSchemaNames.has(s.tableName)) return false;
        _seenSchemaNames.add(s.tableName);
        return true;
      });

      if (schemasToUse.length === 0) {
        return res.status(400).json({
          message: lakeSemanticLayerIds.length > 0
            ? "No entities found in the selected semantic layers. Generate the semantic layer first."
            : "No table schemas found for this lake's source repositories. Please introspect the repositories first (go to Data Repositories → Schema tab).",
        });
      }

      // Separate fact/dimension entities from the star schema
      const factEntities = allSemanticEntities.filter((e: any) => e.starSchemaRole === "fact" || e.entityType === "fact_table");
      const dimEntities  = allSemanticEntities.filter((e: any) => e.starSchemaRole === "dimension" || e.entityType === "dimension_table");
      const hasStarSchema = factEntities.length > 0 || dimEntities.length > 0;
      console.log(`[generate-ddl] Star schema entities — facts: ${factEntities.length}, dimensions: ${dimEntities.length}`);

      const prompt = lake.constructionPrompt
        || "Create a data lake schema optimised for analytics, using all provided source tables.";

      // Capture the current status so we can restore it on failure (an active lake
      // that fails DDL re-generation should not regress to draft — it was deployed).
      preDdlStatus = ((lake as any).status as string) ?? "draft";
      await storage.updateDataLake(lake.id, { status: "generating" });

      // Use a long-timeout client — DDL for 20 tables can take > 1 min
      const anthropic = getAnthropicClientLong();

      // ── Step 1: table-selection pass (Claude) ────────────────────────────
      // Send only table names so Claude returns the relevant subset.
      // No artificial cap — all deduplicated tables are eligible for selection.
      const allCapped = schemasToUse; // already deduplicated above

      // Detect objective domain from the construction prompt for context-aware filtering
      const promptLower = prompt.toLowerCase();
      const isPayrollObjective   = /payroll|pay.?slip|pay.?run|salary|salaries|ctc|pay.?group|tax.?computation|deduction|earning/i.test(prompt);
      const isRecruitObjective   = /recruit|candidat|hire|hiring|onboard|applicant/i.test(prompt);
      const isAttendanceObjective = /attendance|time.?sheet|shift|roster|leave/i.test(prompt);

      // Hard-coded infrastructure patterns — always excluded regardless of objective.
      // NOTE: keep these narrow so domain-relevant tables are not accidentally stripped.
      const INFRA_PATTERNS: RegExp[] = [
        /^accesscontrol/i, /^permission/i, /^role(?!.*(?:employee|job|pay|paygroup))/i,
        /^session/i, /^notification/i, /^auditdetails/i, /^logtable/i,
        /^config(?:uration)?/i, /^featureflag/i, /^appsetting/i, /^cache/i,
        /^token/i, /^migration/i, /^platformsetting/i, /^tenant/i,
        // Exclude pure auth/system tables
        /^authentication$/i, /^applicationversion$/i,
      ];

      // Context-aware exclusions — only applied when the objective is NOT in that domain
      const contextExclusions: Array<[RegExp, boolean]> = [
        [/^billing/i,      !isPayrollObjective],  // keep billing for payroll lakes
        [/^invoice/i,      !isPayrollObjective],
        [/^servicetax/i,   !isPayrollObjective],
        [/^company(?!.*employee|.*branch|.*bank)/i, true], // exclude top-level Company unless it's CompanyBranch etc.
        [/^candidat/i,     !isRecruitObjective],  // exclude Candidate* unless recruitment objective
        [/^client/i,       !isPayrollObjective && !isRecruitObjective],
        [/^audit$/i,       true],
      ];

      const shouldExclude = (name: string) => {
        if (INFRA_PATTERNS.some(p => p.test(name))) return true;
        return contextExclusions.some(([p, active]) => active && p.test(name));
      };

      const eligibleSchemas = allCapped.filter((s: any) => !shouldExclude(s.tableName));
      const eligibleNameList = eligibleSchemas.map((s: any) => s.tableName).join("\n");

      console.log(`[generate-ddl] Unique tables: ${allCapped.length}, after context-filter: ${eligibleSchemas.length}, domain: ${isPayrollObjective ? "payroll" : isRecruitObjective ? "recruitment" : isAttendanceObjective ? "attendance" : "general"}`);

      // Build domain-specific selection guidance for the AI
      const domainGuidance = isPayrollObjective
        ? `DOMAIN — PAYROLL DATA LAKE:
PRIORITISE these table types (include them whenever present):
- Pay run / pay slip: PayRun, PayRunDetails, PaySlip*, PaySlipView, ViewPayrun, GeneratedOrInProgressPaySlipView
- Pay groups: PayGroup, PayGroupProduct, PayGroupContact*, CommonPaygroupView, UI_List_PayGroup, PaygroupProduct*
- Salary / CTC: *Salary*, *CTC*, *Rateset*, HRS_VIEW_GETEMPLOYEE_SALARYDATA_*, HRS_VIEW_GETEMPLOYEE_GENERALDATA_*
- Earnings / Deductions: PayTransaction*, EmployeeInvestmentDeductions, *Allowance*, Adjustment, AdhocPayment*
- Tax: EmployeeTaxComputationData, IncomeTaxAdjustment, TaxItem, Taxcode*, ExternalTaxcodeView, *TaxExemption*
- Statutory: ESICApplicableView, HRS_VIEW_GETEMPLOYEEDATA_FOR_ESIC_NUMBER, *ESIC*, *PF*
- Payroll inputs: PayrollInputsSubmission, PayrollVerificationRequest*, HRS_VIEW_GETEMPLOYEE_SALARYREVISIONDATA
- Product/component mapping: ProductCTCPayrollRuleMapping, ProductPayRollRule*, *ProductCategory*, ReimbursementProductConfiguration, PaygroupProductOverrides
- Employee dimension (for FK joins only): Employee, Designation, Department, CostCenter, Branch, Grade
EXCLUDE: Candidate*, Client*, Recruitment*, Attendance (unless payroll requires it), AccessControl*, Session, Config`
        : isRecruitObjective
        ? `DOMAIN — RECRUITMENT DATA LAKE:
INCLUDE: Candidate*, Application, JobPosting, Interview, Offer*, Mandate, Requisition, OnboardingChecklist
EXCLUDE: PayRun, PaySlip, Tax, Deduction, AccessControl, Session, Config`
        : isAttendanceObjective
        ? `DOMAIN — ATTENDANCE / TIME DATA LAKE:
INCLUDE: Attendance*, TimeSheet*, Shift*, Roster*, Leave*, Holiday*, Calendar*, Schedule*
EXCLUDE: Candidate*, PayRun, PaySlip, AccessControl, Session, Config`
        : `DOMAIN — GENERAL EMPLOYEE DATA LAKE:
INCLUDE: tables whose name matches any core HR concept (Employee, Leave, Attendance, Performance, Training, Benefit, Document).
EXCLUDE: system/infrastructure tables (AccessControl, Session, Token, Config, AuditLog, Migration).`;

      const selectionResp = await anthropic.messages.create({
        model: "claude-opus-4-7",
        max_tokens: 4096,
        system: `You are a senior data engineer selecting source tables for a focused analytics data lake.

TASK: Given a data lake objective and a list of table names from an HRMS source database, return ONLY the table names that are essential or directly relevant to the stated objective.

${domainGuidance}

GENERAL RULES:
1. Match each table name against the objective's domain. Ask: "Would a payroll/HR analyst need this table to answer questions about the stated objective?"
2. Prefer completeness over minimalism — it is better to include a useful table than to omit it.
3. ALWAYS EXCLUDE regardless of objective:
   - AccessControl*, Permission*, Session*, Token*, Authentication
   - Notification*, Alert*, EmailQueue*
   - FeatureFlag*, AppSetting*, Cache*, Migration*, Platform*, Tenant*
   - Pure audit/log tables (Audit, AuditDetails, ChangeLog, EventLog)
4. Return ONLY a valid JSON array of table name strings — no prose, no markdown, no explanation.

Example for payroll objective: ["PayRun","PayRunDetails","PaySlipView","PayGroup","PayGroupProduct","EmployeeTaxComputationData","IncomeTaxAdjustment","TaxItem","Taxcode","EmployeeInvestmentDeductions","PayTransactionTotalEarningsView","PayTransactionTotalDeductionsView","PayrollInputsSubmission","AdhocPayment","Allowance","ProductCTCPayrollRuleMapping","HRS_VIEW_GETEMPLOYEE_SALARYDATA_FOR_PAYROLLIMPORT","Employee","Designation","Department"]`,
        messages: [
          {
            role: "user",
            content: `Objective: ${prompt}\n\nAvailable table names (${eligibleSchemas.length} tables after infrastructure filter):\n${eligibleNameList}`,
          },
        ],
      });

      let selectedNames: string[] = [];
      try {
        const raw = selectionResp.content[0]?.type === "text" ? selectionResp.content[0].text.trim() : "[]";
        const cleaned = raw.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "").trim();
        selectedNames = JSON.parse(cleaned);
        if (!Array.isArray(selectedNames)) selectedNames = [];
      } catch {
        // Fallback: use all eligible (infra-filtered) tables
        selectedNames = eligibleSchemas.map((s: any) => s.tableName);
      }

      // Fallback: use all eligible tables if nothing selected
      if (selectedNames.length === 0) {
        selectedNames = eligibleSchemas.map((s: any) => s.tableName);
      }

      // Resolve destination type early — needed for the table cap below.
      // (The full destType block below re-uses these values for syntax rules.)
      const _earlyDestType = (lake.destinationDbType || "postgresql").toLowerCase();
      const isMssqlDest = _earlyDestType === "mssql" || _earlyDestType === "sqlserver" || _earlyDestType === "sql_server";

      // Hard cap on tables — MSSQL T-SQL syntax (IF OBJECT_ID/BEGIN/END/GO) is ~3× more verbose
      // than PostgreSQL, so it hits the 8192-token output limit much sooner.
      const MAX_DDL_TABLES = isMssqlDest ? 12 : 35;
      if (selectedNames.length > MAX_DDL_TABLES) {
        selectedNames = selectedNames.slice(0, MAX_DDL_TABLES);
      }

      console.log(`[generate-ddl] Claude selected ${selectedNames.length} tables:`, selectedNames.slice(0, 40).join(", "));

      // ── Step 2: DDL generation for selected tables only (Claude) ─────────
      // Apply infra-filter as a final safety net even over Claude's selection
      const selectedSet = new Set(selectedNames.map((n: string) => n.toLowerCase()));
      const capped = eligibleSchemas.filter((s: any) => selectedSet.has(s.tableName.toLowerCase()));

      const schemaText = capped.map((s: any) =>
        `Table: ${s.tableName}\nColumns: ${(s.columns as any[]).map((c: any) =>
          `${c.name} ${c.type}${c.isPrimaryKey ? " PK" : ""}${c.nullable ? "" : " NOT NULL"}`
        ).join(", ")}`
      ).join("\n\n");

      // Build star schema context block if entities exist
      let starSchemaContext = "";
      if (hasStarSchema) {
        // Use source column name (c.sourceColumn) in the context shown to the AI —
        // this is the exact name that appears in the source table and must appear
        // in the bronze layer DDL so the sync can match without any mapping.
        const factBlock = factEntities.map((e: any) => {
          const cols = (e.columns as any[] || []).map((c: any) => {
            const srcCol = c.sourceColumn ?? c.name;
            return `  - ${srcCol} (${c.type || "TEXT"}) — from ${c.sourceTable || "?"}.${srcCol}`;
          }).join("\n");
          const rels = (e.relationships as any[] || []).map((r: any) => `  - ${r.type} → ${r.relatedEntity} (keys: ${(r.joinKeys || []).join(", ")})`).join("\n");
          return `FACT TABLE: ${e.entityName} (business: "${e.businessName}")\nSource tables: ${(e.sourceTables as string[] || []).join(", ")}\nColumns:\n${cols || "  (see source tables)"}\nRelationships:\n${rels || "  (none defined)"}`;
        }).join("\n\n");

        const dimBlock = dimEntities.map((e: any) => {
          const cols = (e.columns as any[] || []).map((c: any) => {
            const srcCol = c.sourceColumn ?? c.name;
            return `  - ${srcCol} (${c.type || "TEXT"}) — from ${c.sourceTable || "?"}.${srcCol}`;
          }).join("\n");
          return `DIMENSION TABLE: ${e.entityName} (business: "${e.businessName}")\nSource tables: ${(e.sourceTables as string[] || []).join(", ")}\nColumns:\n${cols || "  (see source tables)"}`;
        }).join("\n\n");

        starSchemaContext = `
═══ STAR SCHEMA DESIGN (from repository semantic layer) ═══
The source repository has a pre-analysed star schema. Use this as your PRIMARY design blueprint — it defines how the raw source tables map to analytical fact and dimension tables.

CRITICAL COLUMN NAMING RULE: The column names shown below are the EXACT names from the source tables. You MUST use these exact names (preserving PascalCase, camelCase, or snake_case as shown) in your bronze layer DDL — never translate them to a different case or style. The destination bronze column name (after the bronze_ table prefix) must match the source column name character-for-character so the sync engine can match them without any alias mapping.

${factBlock ? `── FACT TABLES ──\n${factBlock}` : ""}

${dimBlock ? `── DIMENSION TABLES ──\n${dimBlock}` : ""}

Your DDL MUST implement the above star schema structure. Each fact/dimension entity above becomes one destination table prefixed with "dl_". Preserve the column mappings and relationships defined above.
`;
      }

      // Build destination-specific syntax rules
      const destType = _earlyDestType; // already computed above for table cap
      // isMssqlDest already declared above — do not redeclare
      const isMongoDb = destType === "mongodb" || destType === "mongo";

      let ddl = "";
      // Declared here (outer scope) so it's accessible after the if/else for tableMapping.
      // Assigned inside the SQL branch below.
      let customDestTable: string | null = null;

      if (isMongoDb) {
        // ── MongoDB: generate collection validator scripts ────────────────────
        const mongoSystemPrompt = `You are a MongoDB schema architect. Generate MongoDB shell commands to create collections with JSON Schema validators for a data lake.

DESTINATION DATABASE: MongoDB — output ONLY runnable MongoDB shell (mongosh) commands. Do NOT output SQL.

MongoDB Schema Guidelines:
- Use db.createCollection("collectionName", { validator: { $jsonSchema: { bsonType: "object", properties: { ... } } } })
- Collection names should be prefixed with "dl_" (e.g. dl_employees)
- Use these bsonType values: "string", "int", "long", "double", "bool", "date", "objectId", "array", "object"
- Add analytics meta-fields to every collection: inserted_at (date), source_system (string)
- After each createCollection, add db.<collection>.createIndex(...) for high-cardinality and date fields
- For "id" / primary key fields use bsonType "long" or "objectId" as appropriate
- Return ONLY mongosh commands — no prose, no markdown fences, no comments

${hasStarSchema ? "IMPORTANT: Implement the star schema fact/dimension structure provided below." : ""}`;

        const mongoResp = await anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 8192,
          system: mongoSystemPrompt,
          messages: [
            {
              role: "user",
              content: `Data lake objective: ${prompt}
${starSchemaContext}
Source table schemas (${capped.length} tables):
${schemaText}`,
            },
          ],
        });

        ddl = mongoResp.content[0]?.type === "text" ? mongoResp.content[0].text.trim() : "";
      } else {
        // ── SQL: generate CREATE TABLE / CREATE INDEX DDL ─────────────────────
        const syntaxRules = isMssqlDest
          ? `DESTINATION SYNTAX — SQL SERVER (T-SQL) — STRICT RULES:
- Types: NVARCHAR(MAX) for long text, NVARCHAR(255) for short strings/codes, BIGINT for numeric IDs, INT for small integers, DATETIME2 for all timestamps/dates, BIT for booleans, DECIMAL(18,4) for amounts
- Table existence guard — ALWAYS use this exact pattern with BEGIN/END and GO:
    IF OBJECT_ID(N'dbo.table_name', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.table_name (
            col1 NVARCHAR(255),
            col2 DATETIME2 DEFAULT GETUTCDATE()
        );
    END
    GO
- Every CREATE TABLE statement MUST be wrapped in IF OBJECT_ID ... BEGIN ... END. Never write a bare CREATE TABLE.
- Separate every statement with GO on its own line — do NOT use semicolons as batch separators.
- Index: CREATE INDEX IX_<table>_<col> ON dbo.<table>(<col>); GO
- _ingested_at metadata column: DATETIME2 DEFAULT GETUTCDATE()
- _source_system metadata column: NVARCHAR(100) NULL
- FORBIDDEN: SERIAL, TIMESTAMPTZ, TEXT (without length), TIMESTAMP WITH TIME ZONE, BOOLEAN, CREATE TABLE IF NOT EXISTS, or any PostgreSQL-specific syntax`
          : `DESTINATION SYNTAX — POSTGRESQL:
- Types: TEXT for strings, BIGINT for IDs, TIMESTAMP WITH TIME ZONE DEFAULT NOW() for timestamps, BOOLEAN for flags, NUMERIC(18,4) for amounts
- Table existence check: CREATE TABLE IF NOT EXISTS (bare, no IF OBJECT_ID)
- Index: CREATE INDEX IF NOT EXISTS ix_<table>_<col> ON <table>(<col>);
- _ingested_at metadata column: TIMESTAMPTZ DEFAULT NOW()
- _source_system metadata column: TEXT
- FORBIDDEN: NVARCHAR, DATETIME2, GETUTCDATE(), sys.objects, sys.tables, TOP N, GO, or SQL Server-specific syntax`;

        const layerIngestedAt = isMssqlDest ? "DATETIME2 DEFAULT GETUTCDATE()" : "TIMESTAMPTZ DEFAULT NOW()";
        const layerDateType   = isMssqlDest ? "DATETIME2" : "TIMESTAMPTZ";
        const layerBoolType   = isMssqlDest ? "BIT" : "BOOLEAN";

        // ── Detect explicit destination table name in the prompt ─────────────────
        // e.g. "create a table called ZPEmployeeDetails", "store into MyLakeTable"
        const customTableMatch = prompt.match(
          /(?:table\s+called|table\s+named|into\s+(?:a\s+)?(?:single\s+)?(?:table\s+)?|create\s+(?:a\s+)?(?:single\s+)?table\s+(?:called\s+|named\s+)?)([A-Za-z_][A-Za-z0-9_]{2,})/i,
        );
        // Assign to the outer-scoped let (declared before the if/isMongoDb block)
        customDestTable = customTableMatch
          ? customTableMatch[1].replace(/['"]/g, "").trim()
          : null;

        const ddlSystemPrompt = customDestTable
          ? `You are a data warehouse architect. Generate DDL SQL to create EXACTLY ONE destination table as specified by the user.
DESTINATION DATABASE: ${lake.destinationDbType || "postgresql"} — use ONLY the syntax rules for this database.

${syntaxRules}

CRITICAL INSTRUCTION — SINGLE TABLE MODE:
The user has explicitly requested a single destination table called "${customDestTable}".
DO NOT create multiple tables. DO NOT apply bronze_/silver_/gold_ prefixes. DO NOT split into layers.
Create ONLY the table named "${customDestTable}" (or dbo.${customDestTable} for SQL Server).
Merge columns from ALL provided source schemas into this single wide table.
Deduplicate columns with the same name — keep the most information-rich version.
Add _ingested_at ${layerIngestedAt} and _source_system metadata columns.
Add indexes on high-cardinality and date columns.
Return ONLY the SQL DDL — no prose, no markdown fences, no comments.`
          : `You are a data warehouse architect. Generate DDL SQL scripts to create a data lake destination schema using a three-layer Bronze → Silver → Gold architecture.
DESTINATION DATABASE: ${lake.destinationDbType || "postgresql"} — you MUST use ONLY the syntax rules for this database. Ignore the source database's type completely; the source is just data, not the target.

${syntaxRules}

${hasStarSchema ? "IMPORTANT: A star schema design has been provided below. Use it as the PRIMARY blueprint for your DDL — implement its fact/dimension tables across all three layers." : ""}

LAYERED ARCHITECTURE — Generate ALL THREE layers in order:

BRONZE LAYER (prefix: bronze_) — Raw ingested data:
- Mirror source columns EXACTLY — preserve the original column name character-for-character (PascalCase, camelCase, or snake_case as it appears in the source). NEVER rename, reformat or translate column names (e.g. source has "DateOfJoining" → bronze column must be "DateOfJoining", NOT "date_of_joining"). This strict 1-to-1 naming lets the sync engine match source ↔ destination without any alias mapping.
- All columns nullable
- Add: _ingested_at ${layerIngestedAt}, _source_system (short text/nvarchar)
- These tables are the direct sync targets
- One bronze table per source table (e.g. bronze_employees, bronze_payroll_runs)

SILVER LAYER (prefix: silver_) — Cleaned and typed data:
- Apply NOT NULL on primary key and business-critical fields
- Standardise types: BIGINT for IDs, ${layerDateType} for dates, ${layerBoolType} for flags
- Add: _cleaned_at ${layerIngestedAt}
- Add useful unique and non-null constraints

GOLD LAYER (prefix: gold_) — Pre-aggregated HR analytics:
- CREATE TABLE (not VIEW) for maximum query performance
- Focus: headcount by dept/month, payroll totals, attrition rate, leave balance summaries
- Add: _computed_at ${layerIngestedAt}
- Example: gold_headcount_monthly, gold_payroll_summary, gold_attrition_trend

Generate bronze_ first, then silver_, then gold_. Add indexes on date columns and foreign keys for each layer.
Return ONLY the SQL DDL — no prose, no markdown fences, no explanatory comments.`;

        if (customDestTable) {
          console.log(`[generate-ddl] Single-table mode — destination: ${customDestTable}`);
        }

        const ddlResp = await anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 8192,
          system: ddlSystemPrompt,
          messages: [
            {
              role: "user",
              content: `Data lake objective: ${prompt}
${starSchemaContext}
Source table schemas (${capped.length} tables — use to fill in column details for the star schema above):
${schemaText}`,
            },
          ],
        });

        ddl = ddlResp.content[0]?.type === "text" ? ddlResp.content[0].text.trim() : "";

        // Auto-fix: strip markdown fences and normalise before saving
        const preValidation = validateDdlScript(ddl, destType);
        ddl = preValidation.script;
        if (!preValidation.valid) {
          // Log issues but don't block — user can review and regenerate if needed
          console.warn(`[generate-ddl] DDL validation warnings for lake ${lake.id}:`, preValidation.errors);
        }
      }

      // Build columnAliases for each synthetic schema: maps srcColName → attrName
      // Only populated where they differ (e.g. sourceColumn="DateOfJoining" but
      // the original attribute name was "date_of_joining").
      // This lets the sync engine use an explicit alias rather than heuristic matching.
      const buildAliases = (cols: any[]): Record<string, string> => {
        const aliases: Record<string, string> = {};
        for (const c of cols) {
          const srcName = c.name;           // now = c.sourceColumn (after the fix above)
          const attrName = c.attributeName; // original semantic layer attribute name
          if (attrName && attrName !== srcName) aliases[srcName] = attrName;
        }
        return aliases;
      };

      const rawMapping = capped.map((s: any) => ({
        sourceTable: s.tableName,
        // Single-table mode: all source tables feed into the one user-specified destination table.
        // Default mode: each source table gets its own bronze_ prefixed destination.
        destinationTable: customDestTable ?? `bronze_${s.tableName.toLowerCase()}`,
        // columns now uses source column names (c.name = c.sourceColumn after synthetic schema fix)
        columns: (s.columns as any[]).map((c: any) => c.name),
        columnAliases: buildAliases(s.columns as any[]),
      }));
      // Deduplicate by destinationTable before saving — prevents doubles if generate-ddl is called multiple times.
      // In single-table mode this collapses all rows into one entry (all source tables → customDestTable).
      const seenDest = new Set<string>();
      const tableMapping = customDestTable
        // Single-table mode: one mapping entry that aggregates all source columns
        ? [{
            sourceTable: capped.map((s: any) => s.tableName).join(","),
            destinationTable: customDestTable,
            columns: [...new Set(capped.flatMap((s: any) => (s.columns as any[]).map((c: any) => c.name)))],
            columnAliases: Object.assign({}, ...capped.map((s: any) => buildAliases(s.columns as any[]))),
          }]
        : rawMapping.filter(m => {
            if (seenDest.has(m.destinationTable)) return false;
            seenDest.add(m.destinationTable);
            return true;
          });

      const updated = await storage.updateDataLake(lake.id, { ddlScript: ddl, tableMapping, status: "draft", errorMessage: null });
      res.json({ lake: updated, ddl });
    } catch (err: any) {
      console.error("[generate-ddl] Error:", err?.message || err);
      // Restore the pre-generation status on failure.
      // If the lake was already active/deployed, keep it active so it continues
      // to serve data — only new (never-deployed) lakes revert to draft.
      const fallbackStatus = (preDdlStatus === "active" || preDdlStatus === "deployed") ? preDdlStatus : "draft";
      try { await storage.updateDataLake(req.params.id, { status: fallbackStatus, errorMessage: err?.message }); } catch {}
      const status = err?.status || err?.statusCode || 500;
      const isRateLimit = status === 429 || String(err?.message).includes("rate_limit") || String(err?.code).includes("rate_limit");
      res.status(isRateLimit ? 429 : 500).json({
        message: isRateLimit
          ? "AI rate limit reached. Please wait a moment and try again."
          : `Failed to generate DDL: ${err?.message || "Unknown error"}`,
      });
    }
  });

  // Execute DDL on destination DB (PostgreSQL + SQL Server + MongoDB)
  app.post("/api/data-lakes/:id/construct", requireAdmin, async (req, res) => {
    const lake = await storage.getDataLake(req.params.id);
    if (!lake) return res.status(404).json({ message: "Not found" });
    if (!lake.ddlScript) return res.status(400).json({ message: "No DDL script. Generate DDL first." });

    const dbType = (lake.destinationDbType || "postgresql").toLowerCase();
    const cfg = (lake.destinationConfig as Record<string, any>) || {};

    const isSqlServer = dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server";
    const isPg = dbType === "postgresql" || dbType === "postgres";
    const isMongo = dbType === "mongodb";

    if (!isSqlServer && !isPg && !isMongo) {
      return res.status(400).json({
        message: `Direct deployment is not yet supported for "${dbType}". Copy the DDL script and run it manually on your destination database.`,
      });
    }

    // Validate connection config before trying to connect
    const hostVal: string = (cfg.host || cfg.server || cfg.connectionString || "").toString();
    if (isSqlServer) {
      if (hostVal.startsWith("mongodb://") || hostVal.startsWith("mongodb+srv://")) {
        return res.status(400).json({
          message:
            "Destination config error: the Host field contains a MongoDB URI, but the destination type is SQL Server. " +
            "Open the lake editor → Connection tab and enter your SQL Server hostname (e.g. myserver.database.windows.net).",
        });
      }
      if (!hostVal) {
        return res.status(400).json({ message: "Destination config error: SQL Server hostname is missing. Edit the lake and fill in the Host field." });
      }
    }
    if (isPg && !hostVal) {
      return res.status(400).json({ message: "Destination config error: PostgreSQL hostname is missing. Edit the lake and fill in the Host field." });
    }
    if (isMongo && !hostVal) {
      return res.status(400).json({ message: "Destination config error: MongoDB connection string or host is missing. Edit the lake and fill in the Host or Connection String field." });
    }

    // Prevent duplicate deploys — if already constructing, reject immediately
    if ((lake as any).status === "constructing") {
      return res.status(409).json({ success: false, message: "Deploy already in progress. Please wait for it to complete." });
    }

    // ── DDL validation gate — runs BEFORE any DB connection ────────────────────
    if (!isMongo) {
      const validation = validateDdlScript(lake.ddlScript, dbType);
      if (!validation.valid) {
        console.warn(`[construct] DDL validation blocked deploy for lake ${lake.id}:`, validation.errors);
        return res.status(400).json({
          success: false,
          validationFailed: true,
          message: "DDL validation failed — the script contains compatibility issues for this database type. Fix the errors below, then regenerate and try again.",
          errors: validation.errors,
          warnings: validation.warnings,
        });
      }
      // Use the auto-corrected script (markdown fences stripped, line endings normalised)
      (lake as any).ddlScript = validation.script;
      if (validation.warnings.length > 0) {
        console.warn(`[construct] DDL validation warnings for lake ${lake.id}:`, validation.warnings);
      }
    }

    // Mark as constructing and respond immediately — the actual deploy runs in the background.
    // This prevents the browser from timing out on large datasets and retrying, which causes duplicate inserts.
    const deployCompanyId = (req.session as any).companyId ?? (lake as any).companyId ?? "";
    const deployRunId = await createPipelineRun(lake.id, deployCompanyId, "deploy", lake.name ?? "").catch(() => "");
    await storage.updateDataLake(lake.id, { status: "constructing", errorMessage: null });
    res.json({ success: true, async: true, message: "Deploy started. Check the lake status for progress.", pipelineRunId: deployRunId });

    // Run deploy asynchronously — must not throw unhandled rejections
    (async () => {
      try {
        if (isSqlServer) {
          await executeMssqlDdl(cfg, lake.ddlScript);
        } else if (isMongo) {
          const repoIds: string[] = ((lake as any).repositoryIds as string[] | null)?.length
            ? (lake as any).repositoryIds as string[]
            : [lake.repositoryId];
          const repos = (await Promise.all(repoIds.filter(Boolean).map(id => storage.getDataRepository(id)))).filter(Boolean) as any[];
          const tableMapping = ((lake as any).tableMapping as Array<{ sourceTable: string; destinationTable: string; columns: string[] }>) || [];
          const deployResult = await deployToMongoDB(cfg, repos, tableMapping);
          await storage.updateDataLake(lake.id, {
            errorMessage: deployResult.errors.length > 0 ? deployResult.errors.join("\n") : null,
          });
        } else {
          await queryExternalDb(cfg, lake.ddlScript);
        }
        const tableCount = ((lake as any).tableMapping as any[] || []).length;
        await storage.updateDataLake(lake.id, { status: "active" });
        await completePipelineRun(deployRunId, "completed", tableCount, 0, 0).catch(() => {});
        console.log(`[construct] Lake ${lake.id} deployed successfully`);
      } catch (err: any) {
        let msg = err?.message || String(err);
        if (msg.includes("SSL alert number 80") || msg.includes("tlsv1 alert internal error") || msg.includes("SSL routines")) {
          msg = `MongoDB TLS handshake failed — this usually means your MongoDB Atlas cluster has an IP access list that is blocking this server. ` +
            `To fix: open MongoDB Atlas → Network Access → Add IP Address → Allow Access from Anywhere (0.0.0.0/0), then try deploying again. ` +
            `Original error: ${msg}`;
        }
        console.error("[construct] Deploy error:", msg);
        await storage.updateDataLake(lake.id, { status: "error", errorMessage: msg }).catch(() => {});
        await completePipelineRun(deployRunId, "failed", 0, 0, 0, msg).catch(() => {});
      }
    })();
  });

  // ── Data Lake: Manual sync (data-only, no schema changes) ─────────────────
  app.post("/api/data-lakes/:id/sync-now", requireAdmin, async (req, res) => {
    const lake = await storage.getDataLake(req.params.id);
    if (!lake) return res.status(404).json({ message: "Lake not found" });

    const dbType = ((lake as any).destinationDbType || "postgresql").toLowerCase();
    const isMongo = dbType === "mongodb";
    const isMssql = dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server";

    if (!isMongo && !isMssql) {
      return res.status(400).json({ message: `Manual sync is not yet supported for "${dbType}" destinations.` });
    }

    // Guard against parallel syncs
    if ((lake as any).status === "syncing") {
      return res.status(409).json({ success: false, message: "Sync already in progress. Please wait for it to complete." });
    }

    const cfg = ((lake as any).destinationConfig as Record<string, any>) || {};
    const repoIds: string[] = ((lake as any).repositoryIds as string[] | null)?.length
      ? (lake as any).repositoryIds as string[]
      : [lake.repositoryId];
    const repos = (await Promise.all(repoIds.filter(Boolean).map(id => storage.getDataRepository(id)))).filter(Boolean) as any[];
    const tableMapping = ((lake as any).tableMapping as Array<{ sourceTable: string; destinationTable: string; columns: string[] }>) || [];

    // Respond immediately — run sync in background to avoid HTTP timeout on large datasets
    const syncCompanyId = (req.session as any).companyId ?? (lake as any).companyId ?? "";
    const syncMode = (req.body?.syncMode as string) || "full";
    const syncRunId = await createPipelineRun(lake.id, syncCompanyId, "manual", lake.name ?? "").catch(() => "");
    await storage.updateDataLake(lake.id, { status: "syncing", errorMessage: null });
    res.json({ success: true, async: true, message: "Sync started. Check the lake status for progress.", pipelineRunId: syncRunId });

    (async () => {
      try {
        // ── Safeguard: validate tableMapping has deployable entries ────────────
        if (tableMapping.length === 0) {
          const msg = "No table mappings configured. Please regenerate and deploy the DDL first.";
          console.warn(`[sync-now] Lake ${lake.id} blocked: ${msg}`);
          await storage.updateDataLake(lake.id, { status: "error", errorMessage: msg });
          await completePipelineRun(syncRunId, "failed", 0, 0, 0, msg).catch(() => {});
          return;
        }
        const badEntries = tableMapping.filter((m: any) => !m.sourceTable || !m.destinationTable);
        if (badEntries.length > 0) {
          const msg = `${badEntries.length} mapping entries are missing sourceTable or destinationTable. Please regenerate and re-deploy the DDL.`;
          console.warn(`[sync-now] Lake ${lake.id} blocked: ${msg}`);
          await storage.updateDataLake(lake.id, { status: "error", errorMessage: msg });
          await completePipelineRun(syncRunId, "failed", 0, 0, 0, msg).catch(() => {});
          return;
        }

        const result = isMssql
          ? await deployToMssql(cfg, repos, tableMapping, syncMode as "full" | "incremental")
          : await deployToMongoDB(cfg, repos, tableMapping);
        const success = result.errors.length === 0;
        await storage.updateDataLake(lake.id, {
          errorMessage: success ? null : result.errors.join("\n"),
          status: success ? "active" : "error",
        });
        // Persist actual destination columns back to the lake's tableMapping
        if (isMssql) {
          const actualCols = (result as any).actualColumns as Record<string, string[]> | undefined;
          if (actualCols && Object.keys(actualCols).length > 0) {
            const updatedMapping = tableMapping.map((m) => ({
              ...m,
              columns: actualCols[m.destinationTable]?.length ? actualCols[m.destinationTable] : m.columns,
            }));
            await storage.updateDataLake(lake.id, { tableMapping: updatedMapping }).catch(() => {});
          }
        }
        console.log(`[sync-now] Lake ${lake.id} sync done — ${result.tablesSynced} loaded, ${result.tablesSkipped} skipped, ${result.errors.length} errors`);

        // ── Silver → Gold pipeline (auto-runs after every successful Bronze sync) ──
        if (success && isMssql) {
          // First time: generate Silver rules (if none exist) then Gold defs
          const existingSr = await pool.query(
            `SELECT id, rules FROM data_lake_silver_rules WHERE lake_id=$1`, [lake.id],
          );
          // Regenerate if no rules exist OR all saved rules arrays are empty
          const needsSilverGen = existingSr.rows.length === 0 ||
            existingSr.rows.every(r => !r.rules || (Array.isArray(r.rules) && r.rules.length === 0));
          if (needsSilverGen) {
            // Auto-generate silver rules for each unique destination bronze table
            const bronzeTables = [...new Set(tableMapping.map(m => m.destinationTable).filter(Boolean))];
            console.log(`[sync-now] generating silver rules for ${bronzeTables.length} bronze table(s)`);
            for (const bt of bronzeTables) {
              await generateSilverRules(lake.id, syncCompanyId, bt).catch((e: any) => {
                console.warn(`[sync-now] silver rule generation failed for ${bt}:`, e?.message);
              });
            }

            // Auto-generate gold definitions (always after silver)
            await generateGoldDefinitions(lake.id, syncCompanyId, [
              "Active employees only",
              "Star schema",
            ]).catch(() => {});
          }

          // Run the Silver → Gold pipeline
          const sgResult = await runSilverGoldPipeline(lake.id, syncCompanyId, syncRunId).catch(() => ({ silver: [], gold: [] }));
          const sgSilver = sgResult.silver.filter(s => s.status === "completed").length;
          const sgGold = sgResult.gold.filter(g => g.status === "completed").length;
          if (sgSilver > 0 || sgGold > 0) {
            console.log(`[sync-now] Silver/Gold — ${sgSilver} silver table(s), ${sgGold} gold table(s) refreshed`);
          }
        }

        // ── Quality rules enforcement ──────────────────────────────────────────
        let quarantineCount = 0;
        const isPgDest = !isMssql && !isMongo;
        if (isPgDest && success) {
          try {
            const rulesResult = await pool.query(
              `SELECT * FROM data_quality_rules WHERE lake_id=$1 AND is_enabled=true`,
              [lake.id],
            );
            for (const rule of rulesResult.rows) {
              for (const mapping of tableMapping) {
                const tbl = mapping.destinationTable;
                const pattern = rule.table_pattern as string;
                if (pattern !== "*" && pattern !== tbl) continue;
                let checkSql = "";
                if (rule.rule_type === "not_null") {
                  checkSql = `SELECT COUNT(*) AS cnt FROM "${tbl}" WHERE "${rule.field_name}" IS NULL`;
                } else if (rule.rule_type === "range") {
                  const conds: string[] = [];
                  if (rule.min_value != null) conds.push(`"${rule.field_name}" < ${rule.min_value}`);
                  if (rule.max_value != null) conds.push(`"${rule.field_name}" > ${rule.max_value}`);
                  if (conds.length > 0) checkSql = `SELECT COUNT(*) AS cnt FROM "${tbl}" WHERE ${conds.join(" OR ")}`;
                } else if (rule.rule_type === "no_duplicates") {
                  checkSql = `SELECT COUNT(*) - COUNT(DISTINCT "${rule.field_name}") AS cnt FROM "${tbl}"`;
                }
                if (!checkSql) continue;
                try {
                  const rows = await queryExternalDb(cfg, checkSql);
                  const cnt = parseInt(rows[0]?.cnt ?? "0", 10);
                  if (cnt > 0) {
                    quarantineCount += cnt;
                    await recordQuarantineViolation(lake.id, syncCompanyId, syncRunId, tbl, rule.id, rule.rule_name, rule.rule_type, rule.field_name, cnt).catch(() => {});
                  }
                } catch { /* skip per-table check errors silently */ }
              }
            }
          } catch (qErr: any) {
            console.error("[sync-now] quality check error:", qErr?.message);
          }
        }

        // ── Watermark update ───────────────────────────────────────────────────
        const watermarkTs = new Date().toISOString();
        for (const mapping of tableMapping) {
          await upsertWatermark(lake.id, syncCompanyId, mapping.sourceTable, "updated_at", watermarkTs, result.tablesSynced).catch(() => {});
        }

        await completePipelineRun(
          syncRunId,
          success ? (quarantineCount > 0 ? "partial" : "completed") : "failed",
          result.tablesSynced,
          result.tablesSynced,
          quarantineCount,
          success ? undefined : result.errors.join("\n"),
        ).catch(() => {});
      } catch (err: any) {
        const msg = err?.message || String(err);
        console.error("[sync-now] error:", msg);
        await storage.updateDataLake(lake.id, { errorMessage: msg, status: "error" }).catch(() => {});
        await completePipelineRun(syncRunId, "failed", 0, 0, 0, msg).catch(() => {});
      }
    })();
  });

  // ── Data Analytics: Sync Schedules ────────────────────────────────────────

  app.get("/api/data-lakes/:id/sync-schedules", requireAdmin, async (req, res) => {
    const schedules = await storage.getDataLakeSyncSchedules(req.params.id);
    res.json(schedules);
  });

  app.post("/api/data-lakes/:id/sync-schedules", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const lake = await storage.getDataLake(req.params.id);
    if (!lake) return res.status(404).json({ message: "Lake not found" });
    const schedule = await storage.createDataLakeSyncSchedule({
      ...req.body,
      lakeId: req.params.id,
      companyId: companyId!,
    });
    res.json(schedule);
  });

  app.put("/api/data-lakes/:lakeId/sync-schedules/:scheduleId", requireAdmin, async (req, res) => {
    const updated = await storage.updateDataLakeSyncSchedule(req.params.scheduleId, req.body);
    res.json(updated);
  });

  // ── Data Lake: Preview destination table data ─────────────────────────────────
  app.get("/api/data-lakes/:id/preview-table", requireAdmin, async (req, res) => {
    const lake = await storage.getDataLake(req.params.id);
    if (!lake) return res.status(404).json({ message: "Lake not found" });

    const tableName = (req.query.table as string || "").trim();
    if (!tableName) return res.status(400).json({ message: "table query parameter is required" });

    const dbType = ((lake as any).destinationDbType || "postgresql").toLowerCase();
    const cfg = ((lake as any).destinationConfig as Record<string, any>) || {};
    const limit = Math.min(Number(req.query.limit) || 100, 500);

    try {
      let rows: any[] = [];
      let columns: string[] = [];

      const isMssql = dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server";
      const isMongo = dbType === "mongodb";

      if (isMssql) {
        rows = await queryMsSqlDb(cfg, `SELECT TOP ${limit} * FROM [${tableName}]`);
        if (rows.length > 0) columns = Object.keys(rows[0]);
      } else if (isMongo) {
        // buildMongoUri detects full mongodb+srv:// or mongodb:// URIs and returns them as-is
        const uri = buildMongoUri(cfg);
        const mongoClient = await makeMongoClient(uri, 12000);
        await mongoClient.connect();
        try {
          const dbName = cfg.database || "";
          const docs = await mongoClient.db(dbName).collection(tableName).find({}).limit(limit).toArray();
          rows = docs.map((d: any) => {
            const { _id, ...rest } = d;
            return JSON.parse(JSON.stringify(rest));
          });
          if (rows.length > 0) columns = Object.keys(rows[0]);
        } finally { await mongoClient.close(); }
      } else {
        const result = await queryExternalDb(cfg, `SELECT * FROM "${tableName}" LIMIT ${limit}`);
        rows = result;
        if (rows.length > 0) columns = Object.keys(rows[0]);
      }

      // Fallback: use column names from table mapping when the destination is empty
      if (columns.length === 0) {
        const mapping = (lake.tableMapping || []) as Array<{ sourceTable: string; destinationTable: string; columns: string[] }>;
        const entry = mapping.find((m) => m.destinationTable === tableName || m.sourceTable === tableName);
        if (entry) columns = entry.columns || [];
      }

      res.json({ tableName, columns, rows, rowCount: rows.length });
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error(`[data-lake preview] ${tableName}:`, msg);
      let userMsg = msg;
      if (msg.includes("firewall") || msg.includes("Cannot open server") || msg.includes("ECONNREFUSED")) {
        userMsg = `Connection to destination database blocked (firewall or network). Original: ${msg}`;
      }
      res.status(500).json({ message: userMsg });
    }
  });

  // ── Data Lake: List all destination tables ─────────────────────────────────────
  app.get("/api/data-lakes/:id/tables", requireAdmin, async (req, res) => {
    const lake = await storage.getDataLake(req.params.id);
    if (!lake) return res.status(404).json({ message: "Lake not found" });

    const mapping = ((lake as any).tableMapping as Array<{ sourceTable: string; destinationTable: string; columns: string[] }> || []);
    res.json({
      lakeId: lake.id,
      name: (lake as any).name || lake.id,
      status: lake.status,
      destinationDbType: lake.destinationDbType,
      tables: mapping.map(m => ({
        sourceTable: m.sourceTable,
        destinationTable: m.destinationTable,
        columns: m.columns || [],
        columnCount: (m.columns || []).length,
      })),
    });
  });

  // ─── AI Semantic Enrichment ──────────────────────────────────────────────────

  app.post("/api/data-repositories/:id/enrich-semantics", requireAdmin, async (req, res) => {
    const repo = await storage.getDataRepository(req.params.id);
    if (!repo) return res.status(404).json({ message: "Not found" });
    const schemas = await storage.getDataRepositorySchemas(repo.id);
    if (!schemas.length) return res.status(400).json({ message: "No schema discovered yet. Run AI Scan first." });

    const openai = getOpenAIClient();
    const schemaSummary = schemas.map(s => ({
      table: s.tableName,
      type: s.tableType,
      columns: (s.columns as any[] || []).map((c: any) =>
        `${c.name} (${c.type}${c.isPrimaryKey ? ", PK" : ""}${c.isForeignKey ? ", FK" : ""})`
      ).join(", "),
      relationships: ((s.confirmedRelationships as any[] || []).length
        ? s.confirmedRelationships as any[]
        : s.aiRelationships as any[] || []
      ).map((r: any) => `${r.relatedTable} (${r.relationshipType})`).join(", ") || "none",
    }));

    let enrichment: any;
    try {
      const resp = await openai.chat.completions.create({
        model: AI_ADVANCED, temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `You are a business data modeling expert. Analyze the database schema and generate:
1. A 1-2 sentence business purpose description for each table (plain English, no technical jargon)
2. A concise plain-English description for each column (what business concept it represents)
3. An overall summary of what this database is used for

Return JSON exactly:
{
  "semanticContext": "<2-3 sentence overview of the database purpose>",
  "tables": {
    "<tableName>": {
      "description": "<1-2 sentence business purpose of this table>",
      "columns": {
        "<colName>": "<brief business meaning of this column>"
      }
    }
  }
}`,
          },
          {
            role: "user",
            content: `Database: "${repo.name}" (${repo.dbType})\n\nTables:\n${JSON.stringify(schemaSummary, null, 2)}`,
          },
        ],
      });
      enrichment = JSON.parse(resp.choices[0].message.content || "{}");
    } catch (err: any) {
      return res.status(500).json({ message: "AI enrichment failed: " + err.message });
    }

    for (const schema of schemas) {
      const te = enrichment.tables?.[schema.tableName];
      if (te) {
        await storage.updateDataRepositorySchemaItem(schema.id, {
          tableDescription: te.description || null,
          columnDescriptions: te.columns || {},
        } as any);
      }
    }

    if (enrichment.semanticContext) {
      await storage.updateDataRepository(repo.id, { semanticContext: enrichment.semanticContext } as any);
    }

    res.json({ success: true, tablesEnriched: schemas.length });
  });

  // ─── Semantic Entities ────────────────────────────────────────────────────

  app.get("/api/data-repositories/:id/semantic-entities", requireAdmin, async (req, res) => {
    const repo = await storage.getDataRepository(req.params.id);
    if (!repo) return res.status(404).json({ message: "Not found" });
    const entities = await storage.getDataSemanticEntities(repo.id);
    res.json(entities);
  });

  // ── Semantic Layers: company-level index ──────────────────────────────────────
  app.get("/api/semantic-layers", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(401).json({ error: "Unauthorized" });
    const layers = await storage.getAllDataSemanticLayers(companyId);
    res.json(layers);
  });

  // ── Semantic Layer CRUD ───────────────────────────────────────────────────────

  app.get("/api/data-repositories/:id/semantic-layers", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(401).json({ error: "Unauthorized" });
    const repo = await storage.getDataRepository(req.params.id);
    if (!repo) return res.status(404).json({ message: "Not found" });
    const layers = await storage.getDataSemanticLayers(repo.id);
    res.json(layers);
  });

  app.post("/api/data-repositories/:id/semantic-layers", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(401).json({ error: "Unauthorized" });
      const repo = await storage.getDataRepository(req.params.id);
      if (!repo) return res.status(404).json({ message: "Not found" });
      const name = (req.body.name || "").trim() || "Untitled Layer";
      const layer = await storage.createDataSemanticLayer({
        repositoryId: repo.id,
        name,
        description: req.body.description || null,
        businessContext: req.body.businessContext || null,
        analyticalFocus: req.body.analyticalFocus || null,
        status: "draft",
      });
      res.json(layer);
    } catch (err: any) {
      console.error("[semantic-layer create]", err);
      res.status(500).json({ message: err?.message || "Failed to create semantic layer" });
    }
  });

  app.put("/api/data-repositories/:id/semantic-layers/:layerId", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(401).json({ error: "Unauthorized" });
    const layer = await storage.updateDataSemanticLayer(req.params.layerId, req.body);
    if (!layer) return res.status(404).json({ message: "Layer not found" });
    res.json(layer);
  });

  app.delete("/api/data-repositories/:id/semantic-layers/:layerId", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(401).json({ error: "Unauthorized" });
    await storage.deleteDataSemanticLayer(req.params.layerId);
    res.json({ ok: true });
  });

  app.get("/api/data-repositories/:id/semantic-layers/:layerId/entities", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(401).json({ error: "Unauthorized" });
    const entities = await storage.getDataSemanticEntitiesByLayer(req.params.layerId);
    res.json(entities);
  });

  // ── Entity HITL: approve / update ────────────────────────────────────────────
  app.put("/api/data-repositories/:id/semantic-layers/:layerId/entities/:entityId", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(401).json({ error: "Unauthorized" });
      const { approved, businessName, description, sourceTables, columns, relationships } = req.body;
      const updated = await storage.updateDataSemanticEntity(req.params.entityId, {
        ...(approved !== undefined ? { approved } : {}),
        ...(businessName !== undefined ? { businessName } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(sourceTables !== undefined ? { sourceTables } : {}),
        ...(columns !== undefined ? { columns } : {}),
        ...(relationships !== undefined ? { relationships } : {}),
      });
      res.json(updated);
    } catch (err: any) {
      console.error("[entity-update]", err);
      res.status(500).json({ message: err?.message || "Failed to update entity" });
    }
  });

  // ── Entity HITL: AI refinement ────────────────────────────────────────────────
  app.post("/api/data-repositories/:id/semantic-layers/:layerId/entities/:entityId/refine", requireAdmin, async (req, res) => {
    req.setTimeout(60_000);
    res.setTimeout(60_000);
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(401).json({ error: "Unauthorized" });
      const { prompt } = req.body;
      if (!prompt?.trim()) return res.status(400).json({ message: "prompt is required" });

      const entities = await storage.getDataSemanticEntitiesByLayer(req.params.layerId);
      const entity = entities.find(e => e.id === req.params.entityId);
      if (!entity) return res.status(404).json({ message: "Entity not found" });

      const anthropic = createAnthropicClient(55_000);

      const entityJson = JSON.stringify({
        entityType: entity.entityType,
        entityName: entity.entityName,
        businessName: entity.businessName,
        description: entity.description,
        sourceTables: entity.sourceTables,
        columns: entity.columns,
        relationships: entity.relationships,
        starSchemaRole: entity.starSchemaRole,
      }, null, 2);

      const aiRes = await anthropic.messages.create({
        model: "claude-opus-4-7",
        max_tokens: 2048,
        messages: [{
          role: "user",
          content: `You are a data modelling assistant. The user wants to refine this semantic layer entity.

CURRENT ENTITY:
${entityJson}

USER INSTRUCTION:
${prompt.trim()}

Return ONLY a JSON object with the fields to update. You may update any of: businessName, description, sourceTables (array of strings), columns (array of {name, sourceTable, sourceColumn, type, description}), relationships (array of {relatedEntity, type, joinKeys}).
Do not change entityName, entityType, or starSchemaRole.
Return only the JSON object, no markdown fences.`,
        }],
      });

      const raw = aiRes.content[0]?.type === "text" ? aiRes.content[0].text : "{}";
      let updates: any = {};
      try {
        const stripped = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
        updates = JSON.parse(stripped);
      } catch { updates = {}; }

      const allowedKeys = ["businessName", "description", "sourceTables", "columns", "relationships"];
      const filtered: any = {};
      for (const k of allowedKeys) {
        if (updates[k] !== undefined) filtered[k] = updates[k];
      }

      const updated = await storage.updateDataSemanticEntity(entity.id, filtered);
      res.json(updated);
    } catch (err: any) {
      console.error("[entity-refine]", err);
      res.status(500).json({ message: err?.message || "AI refinement failed" });
    }
  });

  // ── Entity batch-refine (apply a single prompt across all facts or all dims) ──
  app.post("/api/data-repositories/:id/semantic-layers/:layerId/batch-refine", requireAdmin, async (req, res) => {
    req.setTimeout(120_000);
    res.setTimeout(120_000);
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(401).json({ error: "Unauthorized" });
      const { entityType, prompt } = req.body;
      if (!prompt?.trim()) return res.status(400).json({ message: "prompt is required" });
      if (!["fact_table", "dimension_table"].includes(entityType)) return res.status(400).json({ message: "entityType must be fact_table or dimension_table" });

      const allEntities = await storage.getDataSemanticEntitiesByLayer(req.params.layerId);
      const targets = allEntities.filter(e => e.entityType === entityType);
      if (!targets.length) return res.status(400).json({ message: "No entities of that type found" });

      const anthropic = createAnthropicClient(110_000);

      const entityLabel = entityType === "fact_table" ? "fact table" : "dimension table";
      const entitiesJson = JSON.stringify(targets.map(e => ({
        id: e.id,
        entityType: e.entityType,
        entityName: e.entityName,
        businessName: e.businessName,
        description: e.description,
        sourceTables: e.sourceTables,
        columns: e.columns,
        relationships: e.relationships,
        starSchemaRole: e.starSchemaRole,
      })), null, 2);

      const aiRes = await anthropic.messages.create({
        model: "claude-opus-4-7",
        max_tokens: 8192,
        messages: [{
          role: "user",
          content: `You are a data modelling assistant. The user wants to apply the following change to ALL ${entityLabel}s in a semantic layer.

USER INSTRUCTION:
${prompt.trim()}

CURRENT ENTITIES (${targets.length} ${entityLabel}s):
${entitiesJson}

Return a JSON object with an "updates" array. Each element must contain the entity "id" and only the fields being changed. You may update: businessName, description, sourceTables (array of strings), columns (array of {name, sourceColumn, sourceTable, type, description}), relationships (array of {relatedEntity, type, joinKeys}).
Do NOT change id, entityName, entityType, or starSchemaRole.
Return only the JSON object, no markdown fences.`,
        }],
      });

      const raw = aiRes.content[0]?.type === "text" ? aiRes.content[0].text : "{}";
      let parsed: any = {};
      try {
        const stripped = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
        parsed = JSON.parse(stripped);
      } catch { parsed = {}; }

      const allowedKeys = ["businessName", "description", "sourceTables", "columns", "relationships"];
      const updates: any[] = Array.isArray(parsed.updates) ? parsed.updates : [];
      let updatedCount = 0;
      for (const upd of updates) {
        if (!upd?.id) continue;
        const filtered: any = {};
        for (const k of allowedKeys) {
          if (upd[k] !== undefined) filtered[k] = upd[k];
        }
        if (Object.keys(filtered).length > 0) {
          await storage.updateDataSemanticEntity(upd.id, filtered);
          updatedCount++;
        }
      }

      res.json({ ok: true, updated: updatedCount, total: targets.length });
    } catch (err: any) {
      console.error("[batch-refine]", err);
      res.status(500).json({ message: err?.message || "Batch refinement failed" });
    }
  });

  // ── Semantic Layer AI Generation (multi-phase business-intent analysis) ───────
  app.post("/api/data-repositories/:id/semantic-layers/:layerId/generate", requireAdmin, async (req, res) => {
    req.setTimeout(180_000);
    res.setTimeout(180_000);
    try {
      const repo = await storage.getDataRepository(req.params.id);
      if (!repo) return res.status(404).json({ message: "Repository not found" });
      const layer = await storage.getDataSemanticLayer(req.params.layerId);
      if (!layer) return res.status(404).json({ message: "Semantic layer not found" });

      const allSchemas = await storage.getDataRepositorySchemas(repo.id);
      if (!allSchemas.length) return res.status(400).json({ message: "No schema discovered yet. Run AI Scan first." });

      const analyticalFocus: string = typeof req.body?.analyticalFocus === "string" ? req.body.analyticalFocus.trim() : (layer.analyticalFocus || "");
      console.log(`[sem-layer-v2] ${repo.name}/${layer.name} — ${allSchemas.length} tables${analyticalFocus ? ` | focus: "${analyticalFocus.slice(0,80)}"` : ""}`);

      await storage.updateDataSemanticLayer(layer.id, { status: "generating", errorMessage: null });

      // ── Helpers ────────────────────────────────────────────────────────────────
      const buildSchemaText = (schemas: typeof allSchemas) => schemas.map(s => {
        const cols = (s.columns as any[] || []);
        const pkCols = cols.filter((c: any) => c.isPrimaryKey).map((c: any) => c.name);
        const fkCols = cols.filter((c: any) => c.isForeignKey).map((c: any) => {
          const ref = (c.references || "?").replace(/\[.*?\]/g, "").trim();
          return `${c.name}→${ref}`;
        });
        const otherNames = cols.filter((c: any) => !c.isPrimaryKey && !c.isForeignKey).map((c: any) => c.name);
        const parts: string[] = [];
        if (pkCols.length) parts.push(`PK:${pkCols.join(",")}`);
        if (fkCols.length) parts.push(`FK:${fkCols.join(",")}`);
        if (otherNames.length) parts.push(otherNames.join(","));
        return `${s.tableName}[${s.tableType}]:${parts.join("|")}`;
      }).join("\n");

      const extractArrayItems = (text: string, key: string): any[] => {
        const stripped = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
        try {
          const parsed = JSON.parse(stripped);
          if (Array.isArray(parsed[key])) return parsed[key];
        } catch { /* fall through */ }
        const keyIdx = stripped.indexOf(`"${key}"`);
        if (keyIdx === -1) return [];
        const arrStart = stripped.indexOf("[", keyIdx);
        if (arrStart === -1) return [];
        const items: any[] = [];
        let depth = 0, objStart = -1, inStr = false, esc = false;
        for (let i = arrStart + 1; i < stripped.length; i++) {
          const ch = stripped[i];
          if (esc) { esc = false; continue; }
          if (ch === "\\" && inStr) { esc = true; continue; }
          if (ch === '"') { inStr = !inStr; continue; }
          if (inStr) continue;
          if (ch === "{") { if (depth === 0) objStart = i; depth++; }
          else if (ch === "}") {
            depth--;
            if (depth === 0 && objStart !== -1) {
              try { items.push(JSON.parse(stripped.slice(objStart, i + 1))); } catch { /* skip */ }
              objStart = -1;
            }
          } else if (ch === "]" && depth === 0) break;
        }
        return items;
      };

      const extractObject = (text: string): any => {
        const stripped = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
        try { return JSON.parse(stripped); } catch { return {}; }
      };

      const capToInputBudget = (text: string, budget: number): string => {
        if (text.length <= budget) return text;
        const lastNl = text.lastIndexOf("\n", budget);
        return lastNl > 0 ? text.slice(0, lastNl) : text.slice(0, budget);
      };

      const anthropic = createAnthropicClient(170_000);

      // Sort: FK-heavy tables first
      const sorted = [...allSchemas].sort((a, b) => {
        const fa = (a.columns as any[] || []).filter((c: any) => c.isForeignKey).length;
        const fb = (b.columns as any[] || []).filter((c: any) => c.isForeignKey).length;
        return fb - fa;
      });

      const INPUT_BUDGET = 80_000;
      const fullSchemaText = buildSchemaText(sorted);
      const schemaForGeneration = capToInputBudget(fullSchemaText, INPUT_BUDGET);
      const schemaForRels = capToInputBudget(
        fullSchemaText.length <= INPUT_BUDGET
          ? fullSchemaText
          : buildSchemaText(sorted.slice(Math.ceil(allSchemas.length * 0.30))),
        INPUT_BUDGET
      );

      // Table names only — for fast Phase 1 analysis
      const tableNamesOnly = sorted.map(s => s.tableName).join(", ");

      const dbCtx = `Database: ${repo.name} (${repo.dbType}) | Semantic Layer: ${layer.name} | Total tables: ${allSchemas.length}`;
      const focusClause = analyticalFocus
        ? `\n\nUSER ANALYTICAL FOCUS: ${analyticalFocus}\nTailor ALL design decisions to match this intent above all else.`
        : "";

      // ── PHASE 1: Business Intelligence Analysis (fast, table names only) ───────
      console.log(`[sem-layer-v2] Phase 1: Business intelligence analysis…`);
      const phase1Resp = await anthropic.messages.create({
        model: "claude-opus-4-7",
        max_tokens: 2048,
        system: `You are a senior business intelligence architect. Analyze the database table names to understand the business domain deeply.

Return ONLY raw JSON (no markdown):
{
  "domain": "string — e.g. HR & Payroll Management, CRM, ERP, Finance, Supply Chain",
  "coreProcesses": ["array of 6-10 specific business processes — e.g. Monthly payroll calculation, Employee onboarding, Leave application workflow"],
  "keyEntities": ["array of 8-15 core business entities — e.g. Employee, Department, PayGroup, Candidate, Client"],
  "analyticalQuestions": ["array of 8-12 specific business questions analysts would ask — e.g. What is payroll cost by department this quarter?"],
  "availableMeasures": ["array of quantitative measures available — amounts, counts, durations, rates"],
  "timeDimensions": ["key time patterns — pay periods, fiscal years, academic terms, billing cycles"],
  "orgHierarchy": "string — e.g. Company → Division → Department → Team → Employee",
  "analyticalIntent": "2-3 sentence summary of what this data should enable analytically"
}`,
        messages: [{ role: "user", content: `${dbCtx}\n\nTable names: ${tableNamesOnly}${focusClause}` }],
      });
      const businessAnalysis = extractObject(phase1Resp.content[0]?.type === "text" ? phase1Resp.content[0].text : "{}");
      console.log(`[sem-layer-v2] Phase 1 complete: domain=${businessAnalysis.domain} | ${(businessAnalysis.coreProcesses||[]).length} processes`);

      const analysisCtx = `
BUSINESS ANALYSIS:
Domain: ${businessAnalysis.domain || "Unknown"}
Core Processes: ${(businessAnalysis.coreProcesses || []).join("; ")}
Key Entities: ${(businessAnalysis.keyEntities || []).join(", ")}
Analytical Intent: ${businessAnalysis.analyticalIntent || ""}
Available Measures: ${(businessAnalysis.availableMeasures || []).join(", ")}
Time Dimensions: ${(businessAnalysis.timeDimensions || []).join(", ")}
Org Hierarchy: ${businessAnalysis.orgHierarchy || ""}
Analytical Questions: ${(businessAnalysis.analyticalQuestions || []).join(" | ")}`;

      // ── PHASE 2: Parallel generation (4 calls) ─────────────────────────────────
      console.log(`[sem-layer-v2] Phase 2: Firing 4 parallel Claude calls…`);
      const [callFactsResp, callDimsResp, callEntitiesResp, callRelsResp] = await Promise.all([

        // Call A: Fact Tables
        anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 6144,
          system: `You are a data warehouse architect designing FACT TABLES for a star schema semantic layer.

Using the provided business analysis and schema, design 6-10 analytical fact tables grounded in BUSINESS INTENT.

FACT TABLE RULES:
- Each fact = one distinct BUSINESS PROCESS / MEASURABLE EVENT
- Naming: Fact{BusinessProcess} — e.g. FactPayrollRun, FactLeaveTransaction, FactAttendanceSummary, FactRecruitmentStage
- Each must have: grain (one row = one ___), measures (quantitative columns), source tables, dimension links
- grain: be very specific — "one payroll calculation per employee per pay period"
- measures: list specific columns like gross_pay, deductions, net_pay, overtime_hours, leave_days_taken
- dimensionLinks: array of dimension table names this fact joins to

Return ONLY raw JSON (no markdown):
{"factTables":[{"entityName":"FactXxx","businessName":"Human Name","description":"what event/process this measures and at what grain","grain":"One row = one ___","measures":[{"name":"column_name","type":"DECIMAL|INTEGER|BOOLEAN","description":"what it measures","aggregation":"SUM|COUNT|AVG|MIN|MAX"}],"sourceTables":["T1","T2"],"dimensionLinks":["DimEmployee","DimTimePeriod"]}]}${focusClause}`,
          messages: [{ role: "user", content: `${dbCtx}\n\n${analysisCtx}\n\nSCHEMA:\n${schemaForGeneration}` }],
        }),

        // Call B: Dimension Tables
        anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 6144,
          system: `You are a data warehouse architect designing DIMENSION TABLES for a star schema semantic layer.

Using the provided business analysis and schema, design 10-18 analytical dimension tables.

DIMENSION TABLE RULES:
- Each dimension = a stable descriptive entity providing analytical context to facts
- Naming: Dim{Concept} — e.g. DimEmployee, DimDepartment, DimPosition, DimCalendar, DimPayGrade, DimLocation, DimLeaveType
- Always include DimCalendar or DimTimePeriod with fiscal year, quarter, month, week hierarchies
- For HR domain: always include DimEmployee, DimDepartment, DimPosition, DimPayGrade, DimLocation
- hierarchies: array of hierarchy levels from broadest to narrowest — e.g. ["Company","Division","Department","Team"]
- attributes: list key descriptive columns like employee_name, designation, grade_band, department_name
- scdType: 1 (overwrite), 2 (track history), or 6 (hybrid)

Return ONLY raw JSON (no markdown):
{"dimensionTables":[{"entityName":"DimXxx","businessName":"Human Name","description":"what analytical context this provides","naturalKey":"the business identifier field","attributes":[{"name":"column_name","type":"VARCHAR|DATE|INTEGER|BOOLEAN","description":"what it represents"}],"hierarchies":["Level1","Level2"],"sourceTables":["T1"],"scdType":2}]}${focusClause}`,
          messages: [{ role: "user", content: `${dbCtx}\n\n${analysisCtx}\n\nSCHEMA:\n${schemaForGeneration}` }],
        }),

        // Call C: Business Entities
        anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 5120,
          system: `You are a business analyst creating a BUSINESS ENTITY CATALOGUE — the logical "nouns" of the business domain.

Business entities = logical domain objects that the business cares about (people, contracts, accounts, cycles, etc.)
Merge related tables: Employee+EmployeeDetail+EmploymentInfo → EmployeeProfile
Aim for 20–30 entities covering ALL functional areas visible in the schema.
Each entity name should be PascalCase business terminology, not technical table names.

Return ONLY raw JSON (no markdown):
{"businessEntities":[{"entityName":"PascalCase","businessName":"Human Readable Name","description":"one sentence business definition","sourceTables":["T1","T2"]}]}${focusClause}`,
          messages: [{ role: "user", content: `${dbCtx}\n\n${analysisCtx}\n\nSCHEMA:\n${schemaForGeneration}` }],
        }),

        // Call D: Relationships
        anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 6144,
          system: `You are a database relationship analyst. Identify ALL relationships — explicit FK and AI-inferred — with business-analytical intent.

Detect:
1. Explicit FK constraints in schema → confidence 1.0
2. *Id / *Code / *Key column name matches (e.g. EmployeeId → Employee.Id) → confidence 0.92
3. Domain-semantic matches (CompanyId, DepartmentId, CostCentreId, PayGradeId etc.) → confidence 0.88
4. Naming-pattern pairs (XxxCode in A matches XxxCode in B) → confidence 0.82
5. Transitive / inferred links → confidence 0.7

Be exhaustive — aim for 80–150 relationships.

Return ONLY raw JSON (no markdown):
{"inferredRelationships":[{"fromTable":"T1","fromColumn":"col","toTable":"T2","toColumn":"col","relationshipType":"many-to-one","confidence":0.95,"reasoning":"brief reason"}]}`,
          messages: [{ role: "user", content: `${dbCtx}\n\nSCHEMA:\n${schemaForRels}` }],
        }),
      ]);

      const rawFacts = callFactsResp.content[0]?.type === "text" ? callFactsResp.content[0].text : "";
      const rawDims = callDimsResp.content[0]?.type === "text" ? callDimsResp.content[0].text : "";
      const rawEntities = callEntitiesResp.content[0]?.type === "text" ? callEntitiesResp.content[0].text : "";
      const rawRels = callRelsResp.content[0]?.type === "text" ? callRelsResp.content[0].text : "";

      const factTables = extractArrayItems(rawFacts, "factTables");
      const dimensionTables = extractArrayItems(rawDims, "dimensionTables");
      const businessEntities = extractArrayItems(rawEntities, "businessEntities");
      const inferredRelationships = extractArrayItems(rawRels, "inferredRelationships");

      console.log(`[sem-layer-v2] Extracted: ${factTables.length} facts, ${dimensionTables.length} dims, ${businessEntities.length} entities, ${inferredRelationships.length} rels`);

      // Clear existing layer entities and recreate
      await storage.deleteDataSemanticEntitiesByLayer(layer.id);
      const safeStr = (v: any, fallback: string) => (typeof v === "string" && v.trim() ? v.trim() : fallback);
      const created: any[] = [];

      for (const entity of businessEntities) {
        if (!entity || typeof entity !== "object") continue;
        const entityName = safeStr(entity.entityName, "UnknownEntity");
        const e = await storage.createDataSemanticEntity({
          repositoryId: repo.id,
          layerId: layer.id,
          entityType: "business_entity",
          entityName,
          businessName: safeStr(entity.businessName, entityName),
          description: typeof entity.description === "string" ? entity.description : null,
          sourceTables: Array.isArray(entity.sourceTables) ? entity.sourceTables : [],
          columns: [],
          relationships: [],
          starSchemaRole: null,
        });
        created.push(e);
      }

      for (const ft of factTables) {
        if (!ft || typeof ft !== "object") continue;
        const entityName = safeStr(ft.entityName, "FactTable");
        const e = await storage.createDataSemanticEntity({
          repositoryId: repo.id,
          layerId: layer.id,
          entityType: "fact_table",
          entityName,
          businessName: safeStr(ft.businessName, entityName),
          description: [ft.description, ft.grain ? `Grain: ${ft.grain}` : null].filter(Boolean).join(" | ") || null,
          sourceTables: Array.isArray(ft.sourceTables) ? ft.sourceTables : [],
          columns: Array.isArray(ft.measures) ? ft.measures.map((m: any) => ({
            name: m.name || "",
            sourceTable: ft.sourceTables?.[0] || "",
            sourceColumn: m.name || "",
            type: m.type || "DECIMAL",
            description: [m.description, m.aggregation ? `(${m.aggregation})` : ""].filter(Boolean).join(" "),
          })) : [],
          relationships: Array.isArray(ft.dimensionLinks) ? ft.dimensionLinks.map((d: string) => ({ relatedEntity: d, type: "many-to-one", joinKeys: [] })) : [],
          starSchemaRole: "fact",
        });
        created.push(e);
      }

      for (const dim of dimensionTables) {
        if (!dim || typeof dim !== "object") continue;
        const entityName = safeStr(dim.entityName, "DimTable");
        const e = await storage.createDataSemanticEntity({
          repositoryId: repo.id,
          layerId: layer.id,
          entityType: "dimension_table",
          entityName,
          businessName: safeStr(dim.businessName, entityName),
          description: [dim.description, dim.hierarchies?.length ? `Hierarchy: ${dim.hierarchies.join(" → ")}` : null, dim.scdType ? `SCD Type ${dim.scdType}` : null].filter(Boolean).join(" | ") || null,
          sourceTables: Array.isArray(dim.sourceTables) ? dim.sourceTables : [],
          columns: Array.isArray(dim.attributes) ? dim.attributes.map((a: any) => ({
            name: a.name || "",
            sourceTable: dim.sourceTables?.[0] || "",
            sourceColumn: a.name || "",
            type: a.type || "VARCHAR",
            description: a.description || "",
          })) : [],
          relationships: [],
          starSchemaRole: "dimension",
        });
        created.push(e);
      }

      // Store inferred relationships back onto schema items
      if (inferredRelationships.length) {
        const grouped: Record<string, any[]> = {};
        for (const rel of inferredRelationships) {
          if (!rel?.fromTable) continue;
          if (!grouped[rel.fromTable]) grouped[rel.fromTable] = [];
          grouped[rel.fromTable].push({
            relatedTable: rel.toTable, relationshipType: rel.relationshipType || "unknown",
            joinColumn: rel.fromColumn, relatedColumn: rel.toColumn,
            confidence: rel.confidence || 0, reasoning: rel.reasoning || "",
          });
        }
        for (const schema of allSchemas) {
          if (grouped[schema.tableName]) {
            const existing = (schema.aiRelationships as any[] || []);
            const merged = [...existing];
            for (const newRel of grouped[schema.tableName]) {
              if (!merged.find((r: any) => r.relatedTable === newRel.relatedTable && r.joinColumn === newRel.joinColumn)) {
                merged.push(newRel);
              }
            }
            await storage.updateDataRepositorySchemaItem(schema.id, { aiRelationships: merged } as any);
          }
        }
      }

      // Update layer status + save business analysis as context
      await storage.updateDataSemanticLayer(layer.id, {
        status: "ready",
        businessContext: businessAnalysis.analyticalIntent || null,
        analyticalFocus: analyticalFocus || layer.analyticalFocus || null,
        errorMessage: null,
      });

      console.log(`[sem-layer-v2] Done — ${created.length} entities, ${inferredRelationships.length} rels`);
      res.json({ success: true, entitiesCreated: created.length, factTables: factTables.length, dimensionTables: dimensionTables.length, businessEntities: businessEntities.length, inferredRelationships: inferredRelationships.length });
    } catch (err: any) {
      console.error(`[sem-layer-v2] Error:`, err.message);
      await storage.updateDataSemanticLayer(req.params.layerId, { status: "error", errorMessage: err.message }).catch(() => {});
      res.status(500).json({ message: err.message || "Generation failed" });
    }
  });

  // ────────────────────────────────────────────────────────────────────────────
  // Legacy single-repo semantic layer generation (kept for backward compat)
  app.post("/api/data-repositories/:id/generate-semantic-layer", requireAdmin, async (req, res) => {
    // Semantic layer generation fires large parallel Claude calls — allow up to 3 minutes
    req.setTimeout(180_000);
    res.setTimeout(180_000);
    try {
      const repo = await storage.getDataRepository(req.params.id);
      if (!repo) return res.status(404).json({ message: "Not found" });

      const allSchemas = await storage.getDataRepositorySchemas(repo.id);
      if (!allSchemas.length) return res.status(400).json({ message: "No schema discovered yet. Run AI Scan first." });

      const userPrompt: string = typeof req.body?.userPrompt === "string" ? req.body.userPrompt.trim() : "";
      console.log(`[semantic-layer] Starting Claude Opus 4-7 generation for ${repo.name} — ${allSchemas.length} tables${userPrompt ? ` | userPrompt: "${userPrompt.slice(0,80)}"` : ""}`);

      // ── Helpers ───────────────────────────────────────────────────────────────
      // Ultra-compact schema line: TableName[type]:PK:col|FK:col→ref|col,col,...
      const buildSchemaText = (schemas: typeof allSchemas) => schemas.map(s => {
        const cols = (s.columns as any[] || []);
        const pkCols = cols.filter((c: any) => c.isPrimaryKey).map((c: any) => c.name);
        const fkCols = cols.filter((c: any) => c.isForeignKey).map((c: any) => {
          const ref = (c.references || "?").replace(/\[.*?\]/g, "").trim();
          return `${c.name}→${ref}`;
        });
        const otherNames = cols
          .filter((c: any) => !c.isPrimaryKey && !c.isForeignKey)
          .map((c: any) => c.name);
        const parts: string[] = [];
        if (pkCols.length) parts.push(`PK:${pkCols.join(",")}`);
        if (fkCols.length) parts.push(`FK:${fkCols.join(",")}`);
        if (otherNames.length) parts.push(otherNames.join(","));
        return `${s.tableName}[${s.tableType}]:${parts.join("|")}`;
      }).join("\n");

      // Robust partial-JSON extractor: recovers complete array items even when
      // the response is truncated mid-stream (stop_reason=max_tokens)
      const extractArrayItems = (text: string, key: string): any[] => {
        const stripped = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
        // First try clean parse
        try {
          const parsed = JSON.parse(stripped);
          if (Array.isArray(parsed[key])) return parsed[key];
        } catch { /* fall through to partial extraction */ }
        // Find the array inside the JSON string
        const keyIdx = stripped.indexOf(`"${key}"`);
        if (keyIdx === -1) return [];
        const arrStart = stripped.indexOf("[", keyIdx);
        if (arrStart === -1) return [];
        const items: any[] = [];
        let depth = 0, objStart = -1, inStr = false, esc = false;
        for (let i = arrStart + 1; i < stripped.length; i++) {
          const ch = stripped[i];
          if (esc) { esc = false; continue; }
          if (ch === "\\" && inStr) { esc = true; continue; }
          if (ch === '"') { inStr = !inStr; continue; }
          if (inStr) continue;
          if (ch === "{") { if (depth === 0) objStart = i; depth++; }
          else if (ch === "}") {
            depth--;
            if (depth === 0 && objStart !== -1) {
              try { items.push(JSON.parse(stripped.slice(objStart, i + 1))); } catch { /* skip bad item */ }
              objStart = -1;
            }
          } else if (ch === "]" && depth === 0) break;
        }
        return items;
      };

      // Sort: FK-heavy tables first (most useful for entity/relationship detection)
      const sorted = [...allSchemas].sort((a, b) => {
        const fa = (a.columns as any[] || []).filter((c: any) => c.isForeignKey).length;
        const fb = (b.columns as any[] || []).filter((c: any) => c.isForeignKey).length;
        return fb - fa;
      });

      const fullSchemaText = buildSchemaText(sorted);
      console.log(`[semantic-layer] Schema text: ${fullSchemaText.length} chars | ${allSchemas.length} tables`);

      // Hard-cap schema text to budget, always cutting at a newline boundary so no line is broken
      const capToInputBudget = (text: string, budget: number): string => {
        if (text.length <= budget) return text;
        const lastNl = text.lastIndexOf("\n", budget);
        return lastNl > 0 ? text.slice(0, lastNl) : text.slice(0, budget);
      };

      // Claude input budget: 80K chars (~300–400 tables) keeps calls well under 60s
      // Call 1 (entities): FK-richest tables first (already sorted)
      // Call 2 (relationships): middle slice to complement call 1
      const INPUT_BUDGET = 80_000;
      const schemaForEntities = capToInputBudget(fullSchemaText, INPUT_BUDGET);
      const schemaForRels = capToInputBudget(
        fullSchemaText.length <= INPUT_BUDGET
          ? fullSchemaText
          : buildSchemaText(sorted.slice(Math.ceil(allSchemas.length * 0.30))),
        INPUT_BUDGET
      );
      console.log(`[semantic-layer] Sending ${schemaForEntities.length} chars to call1, ${schemaForRels.length} chars to call2`);

      // Use a dedicated long-timeout client for semantic layer (parallel large AI calls)
      const anthropic = createAnthropicClient(170_000);
      const dbCtx = `Database: ${repo.name} (${repo.dbType}) | Domain: ${(repo as any).semanticContext || "HR and payroll management"} | Total tables: ${allSchemas.length}`;

      // ── CALL 1 (parallel with Call 2): Business Entities + Star Schema ───────
      const userFocusClause = userPrompt
        ? `\n\nUSER FOCUS DIRECTIVE: ${userPrompt}\nTailor your fact/dimension design and entity selection to match this intent above all else.`
        : "";

      console.log(`[semantic-layer] Firing 2 parallel Claude Opus calls…`);
      const [call1Resp, call2Resp] = await Promise.all([
        anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 8192,
          system: `You are a world-class business intelligence architect specialising in semantic layer design with deep domain expertise in HR, payroll, CRM, finance, and ERP systems.

Your task: analyse the schema and produce a HIGH-VALUE ANALYTICAL SEMANTIC LAYER grounded in BUSINESS INTENT — not operational/technical table structure.

═══ CORE PHILOSOPHY ═══
Think like a business analyst, not a DBA. Every object you create must answer a business question.
• businessEntities = the "nouns" of the business (who/what the business cares about)
• factTables = business PROCESSES / EVENTS (things that HAPPEN and can be MEASURED over time)
• dimensionTables = the CONTEXT that describes those events (who, where, when, at what grade)

═══ DOMAIN DETECTION ═══
First, infer the business domain from the schema (HR/Payroll, CRM, ERP, Finance, Supply Chain, etc.).
Then design a star schema that makes PERFECT ANALYTICAL SENSE for that domain.

═══ FACT TABLE RULES ═══
Each factTable = one distinct BUSINESS PROCESS with measurable outcomes.
Name pattern: Fact{BusinessProcess} — e.g.:
  HR domain → FactEmployeeLifeCycle, FactSalaryPayment, FactAttendance, FactLeaveTransaction, FactRecruitmentPipeline, FactExpenseClaim, FactPerformanceReview
  CRM domain → FactDealPipeline, FactClientEngagement, FactProspectActivity, FactSalesOrder
  Finance → FactGeneralLedger, FactBudgetVariance, FactInvoicePayment
Each fact table must have: measurable columns (amounts, counts, durations, flags), foreign keys to dimension tables, and a date/time grain.
Aim for 5–9 fact tables that cover ALL major business processes visible in the schema.

═══ DIMENSION TABLE RULES ═══
Name pattern: Dim{BusinessConcept} — e.g. DimEmployee, DimDepartment, DimPosition, DimLocation, DimCostCentre, DimPayGrade, DimCalendar, DimLeaveType, DimJobLevel
Each dimension = a stable descriptive entity that provides ANALYTICAL CONTEXT to the facts.
Aim for 10–18 dimensions. Include a DimCalendar/DimTimePeriod always.

═══ BUSINESS ENTITY RULES ═══
Business entities = the logical domain objects (person, contract, payroll cycle, client account, etc.)
Merge closely related tables: Employee+EmployeeDetail+EmploymentInfo → EmployeeProfile
Aim for 20–30 business entities covering ALL functional areas visible in the schema.

═══ OUTPUT FORMAT ═══
Compact — description = ONE sentence. sourceTables = actual table names from schema.
Return ONLY raw JSON, no markdown, no code fences:
{"businessEntities":[{"entityName":"PascalCase","businessName":"Human Name","description":"one sentence","sourceTables":["T1","T2"]}],"factTables":[{"entityName":"FactXxx","businessName":"Xxx Fact","description":"one sentence","sourceTables":["T"]}],"dimensionTables":[{"entityName":"DimXxx","businessName":"Xxx Dimension","description":"one sentence","sourceTables":["T"]}]}${userFocusClause}`,
          messages: [{ role: "user", content: `${dbCtx}\n\nSCHEMA:\n${schemaForEntities}` }],
        }),
        anthropic.messages.create({
          model: "claude-opus-4-7",
          max_tokens: 8192,
          system: `You are a database relationship analyst. Identify ALL relationships — explicit FK and AI-inferred — with business-analytical intent.

Detect:
1. Explicit FK constraints in schema → confidence 1.0
2. *Id / *Code / *Key column name matches (e.g. EmployeeId → Employee.Id) → confidence 0.92
3. Domain-semantic matches (CompanyId, DepartmentId, CostCentreId, PayGradeId etc.) → confidence 0.88
4. Naming-pattern pairs (XxxCode in A matches XxxCode in B) → confidence 0.82
5. Transitive / inferred links (A→B and B→C implies A relates to C) → confidence 0.7

Be exhaustive — aim for 80–150 relationships. Every FK you find is a data join that powers an analytical query.

Return ONLY raw JSON, no markdown:
{"inferredRelationships":[{"fromTable":"T1","fromColumn":"col","toTable":"T2","toColumn":"col","relationshipType":"many-to-one","confidence":0.95,"reasoning":"brief reason"}]}`,
          messages: [{ role: "user", content: `${dbCtx}\n\nSCHEMA:\n${schemaForRels}` }],
        }),
      ]);

      const raw1 = call1Resp.content[0]?.type === "text" ? call1Resp.content[0].text : "";
      const raw2 = call2Resp.content[0]?.type === "text" ? call2Resp.content[0].text : "";
      console.log(`[semantic-layer] Call1: ${raw1.length} chars stop=${call1Resp.stop_reason} | Call2: ${raw2.length} chars stop=${call2Resp.stop_reason}`);

      // Extract arrays — partial extractor handles truncated responses gracefully
      const businessEntities = extractArrayItems(raw1, "businessEntities");
      const factTables = extractArrayItems(raw1, "factTables");
      const dimensionTables = extractArrayItems(raw1, "dimensionTables");
      const inferredRelationships = extractArrayItems(raw2, "inferredRelationships");

      const result = { businessEntities, factTables, dimensionTables, inferredRelationships };
      console.log(`[semantic-layer] Extracted: ${businessEntities.length} entities, ${factTables.length} facts, ${dimensionTables.length} dims, ${inferredRelationships.length} rels`);

      // Delete existing and re-create
      await storage.deleteDataSemanticEntities(repo.id);
      const created: any[] = [];

      const safeStr = (v: any, fallback: string) => (typeof v === "string" && v.trim() ? v.trim() : fallback);

      for (const entity of (result.businessEntities || [])) {
        const entityName = safeStr(entity.entityName, "UnknownEntity");
        const businessName = safeStr(entity.businessName, entityName);
        const e = await storage.createDataSemanticEntity({
          repositoryId: repo.id,
          entityType: "business_entity",
          entityName,
          businessName,
          description: typeof entity.description === "string" ? entity.description : null,
          sourceTables: Array.isArray(entity.sourceTables) ? entity.sourceTables : [],
          columns: Array.isArray(entity.columns) ? entity.columns : [],
          relationships: Array.isArray(entity.relationships) ? entity.relationships : [],
          starSchemaRole: null,
        });
        created.push(e);
      }

      for (const ft of (result.factTables || [])) {
        if (!ft || typeof ft !== "object") continue;
        const entityName = safeStr(ft.entityName, "FactTable");
        const businessName = safeStr(ft.businessName, entityName);
        const e = await storage.createDataSemanticEntity({
          repositoryId: repo.id,
          entityType: "fact_table",
          entityName,
          businessName,
          description: typeof ft.description === "string" ? ft.description : null,
          sourceTables: Array.isArray(ft.sourceTables) ? ft.sourceTables : [],
          columns: Array.isArray(ft.columns) ? ft.columns : [],
          relationships: Array.isArray(ft.relationships) ? ft.relationships : [],
          starSchemaRole: "fact",
        });
        created.push(e);
      }

      for (const dim of (result.dimensionTables || [])) {
        if (!dim || typeof dim !== "object") continue;
        const entityName = safeStr(dim.entityName, "DimTable");
        const businessName = safeStr(dim.businessName, entityName);
        const e = await storage.createDataSemanticEntity({
          repositoryId: repo.id,
          entityType: "dimension_table",
          entityName,
          businessName,
          description: typeof dim.description === "string" ? dim.description : null,
          sourceTables: Array.isArray(dim.sourceTables) ? dim.sourceTables : [],
          columns: Array.isArray(dim.columns) ? dim.columns : [],
          relationships: Array.isArray(dim.relationships) ? dim.relationships : [],
          starSchemaRole: "dimension",
        });
        created.push(e);
      }

      // Store inferred relationships back onto schema items
      const inferredRels = Array.isArray(result.inferredRelationships) ? result.inferredRelationships : [];
      if (inferredRels.length) {
        const grouped: Record<string, any[]> = {};
        for (const rel of inferredRels) {
          if (!rel?.fromTable) continue;
          if (!grouped[rel.fromTable]) grouped[rel.fromTable] = [];
          grouped[rel.fromTable].push({
            relatedTable: rel.toTable,
            relationshipType: rel.relationshipType || "unknown",
            joinColumn: rel.fromColumn,
            relatedColumn: rel.toColumn,
            confidence: rel.confidence || 0,
            reasoning: rel.reasoning || "",
          });
        }
        for (const schema of allSchemas) {
          if (grouped[schema.tableName]) {
            const existing = (schema.aiRelationships as any[] || []);
            const merged = [...existing];
            for (const newRel of grouped[schema.tableName]) {
              const dup = merged.find((r: any) => r.relatedTable === newRel.relatedTable && r.joinColumn === newRel.joinColumn);
              if (!dup) merged.push(newRel);
            }
            await storage.updateDataRepositorySchemaItem(schema.id, { aiRelationships: merged } as any);
          }
        }
      }

      console.log(`[semantic-layer] Done — created ${created.length} entities, ${inferredRels.length} inferred relationships`);
      res.json({ success: true, entitiesCreated: created.length, inferredRelationships: inferredRels.length });
    } catch (err: any) {
      console.error(`[semantic-layer] Error:`, err.message, err.stack?.split("\n").slice(0, 5).join("\n"));
      res.status(500).json({ message: err.message || "Generation failed" });
    }
  });

  // ─── Data Insights ──────────────────────────────────────────────────────────

  app.get("/api/data-insights/history", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    const userId = req.session.userId;
    if (!companyId || !userId) return res.status(401).json({ error: "Unauthorized" });
    const history = await storage.getDataInsightHistory(companyId, userId, 20);
    res.json(history);
  });

  app.delete("/api/data-insights/history/:id", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    if (!companyId) return res.status(401).json({ error: "Unauthorized" });
    await storage.deleteDataInsightQuery(req.params.id, companyId);
    res.json({ ok: true });
  });

  // ── Insight Report Schedules ──────────────────────────────────────────────────

  // Ensure table exists at startup
  try {
    await (await import("./db")).pool.query(`
      CREATE TABLE IF NOT EXISTS insight_report_schedules (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id VARCHAR NOT NULL,
        user_id VARCHAR NOT NULL,
        query_id VARCHAR NOT NULL,
        name VARCHAR NOT NULL,
        frequency VARCHAR NOT NULL DEFAULT 'weekly',
        recipients JSONB NOT NULL DEFAULT '[]',
        status VARCHAR NOT NULL DEFAULT 'active',
        last_run_at TIMESTAMP,
        next_run_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
  } catch (_) { /* table may already exist */ }

  function computeNextRunAt(frequency: string): Date {
    const now = new Date();
    if (frequency === "daily") return new Date(now.getTime() + 86_400_000);
    if (frequency === "monthly") return new Date(now.getTime() + 30 * 86_400_000);
    return new Date(now.getTime() + 7 * 86_400_000); // weekly default
  }

  async function sendInsightReportEmail(recipients: string[], name: string, record: any, companyId: string | null) {
    try {
      // The company's own email account, else the platform's (never another company's).
      const cfg = (await pickEmailConfig(companyId)) ?? (await pickEmailConfig(null));
      if (!cfg) { console.log("[insight-scheduler] no email account found, skipping send"); return; }
      const transporter = transportFor(cfg);
      const cards: any[] = (record.resultCards as any[]) || [];
      const analysis = (record.resultData as any)?.analysis || {};
      const tableData: any[] = analysis.tableData || [];
      const rows = tableData.slice(0, 10);
      const cols = rows.length ? Object.keys(rows[0]) : [];
      const cardsHtml = cards.map((c: any) => `
        <td style="padding:12px 16px;background:#1e293b;border-radius:8px;text-align:center;min-width:120px">
          <div style="color:#94a3b8;font-size:11px;text-transform:uppercase;letter-spacing:1px">${c.title}</div>
          <div style="color:#f1f5f9;font-size:22px;font-weight:700;margin-top:4px">${c.value}</div>
          ${c.detail ? `<div style="color:#64748b;font-size:11px;margin-top:2px">${c.detail}</div>` : ""}
        </td>`).join("");
      const tableRowsHtml = rows.map((r: any) => `<tr>${cols.map(c => `<td style="padding:8px 12px;border-bottom:1px solid #334155;color:#cbd5e1;font-size:12px">${r[c] ?? ""}</td>`).join("")}</tr>`).join("");
      const tableHtml = cols.length ? `
        <h3 style="color:#e2e8f0;margin:24px 0 12px">Data Preview</h3>
        <table style="width:100%;border-collapse:collapse;font-family:monospace">
          <thead><tr>${cols.map(c => `<th style="padding:8px 12px;text-align:left;background:#0f172a;color:#94a3b8;font-size:11px;text-transform:uppercase">${c}</th>`).join("")}</tr></thead>
          <tbody>${tableRowsHtml}</tbody>
        </table>` : "";
      await transporter.sendMail({
        from: cfg.fromEmail || cfg.username,
        to: recipients.join(", "),
        subject: `📊 ${name} — Zyphos Insight Report`,
        html: `
          <div style="background:#0f172a;color:#f1f5f9;padding:32px;font-family:Inter,sans-serif;max-width:800px;margin:0 auto;border-radius:12px">
            <h2 style="color:#6366f1;margin:0 0 8px">Zyphos Insight Report</h2>
            <p style="color:#94a3b8;margin:0 0 4px;font-size:13px">${name}</p>
            <p style="color:#475569;margin:0 0 24px;font-size:11px">Query: ${record.prompt}</p>
            ${record.resultSummary ? `<p style="color:#e2e8f0;line-height:1.6;margin-bottom:24px">${record.resultSummary}</p>` : ""}
            ${cards.length ? `<table style="border-collapse:separate;border-spacing:12px 0;margin-bottom:24px"><tr>${cardsHtml}</tr></table>` : ""}
            ${tableHtml}
            <hr style="border:none;border-top:1px solid #1e293b;margin:24px 0">
            <p style="color:#475569;font-size:11px;text-align:center">Sent by Zyphos HRMS · ${new Date().toLocaleDateString()}</p>
          </div>`,
      });
      console.log(`[insight-scheduler] email sent for schedule "${name}" to ${recipients.length} recipient(s)`);
    } catch (emailErr) {
      console.error("[insight-scheduler] email send failed:", emailErr);
    }
  }

  app.get("/api/insight-schedules", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(401).json({ error: "Unauthorized" });
      const schedules = await storage.getInsightReportSchedules(companyId);
      res.json(schedules);
    } catch (err) {
      console.error("[insight-schedules] GET error:", err);
      res.status(500).json({ error: "Failed to fetch schedules" });
    }
  });

  app.post("/api/insight-schedules", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      const userId = req.session.userId;
      if (!companyId || !userId) return res.status(401).json({ error: "Unauthorized" });
      const { queryId, name, frequency = "weekly", recipients = [] } = req.body;
      if (!queryId || !name) return res.status(400).json({ error: "queryId and name are required" });
      const nextRunAt = computeNextRunAt(frequency);
      const schedule = await storage.createInsightReportSchedule({
        companyId, userId, queryId, name, frequency, recipients, status: "active", nextRunAt,
      });
      res.json(schedule);
    } catch (err) {
      console.error("[insight-schedules] POST error:", err);
      res.status(500).json({ error: "Failed to create schedule" });
    }
  });

  app.delete("/api/insight-schedules/:id", requireAdmin, async (req, res) => {
    try {
      const companyId = await getSessionCompanyId(req);
      if (!companyId) return res.status(401).json({ error: "Unauthorized" });
      await storage.deleteInsightReportSchedule(req.params.id, companyId);
      res.json({ ok: true });
    } catch (err) {
      console.error("[insight-schedules] DELETE error:", err);
      res.status(500).json({ error: "Failed to delete schedule" });
    }
  });

  // Background: check due schedules every 15 minutes. While Zyphos is idle, wait in memory until
  // the earliest next run, so the database can pause (server/db-idle.ts).
  let nextInsightDueAt: number | null | undefined;
  setInterval(async () => {
    try {
      if (isIdle() && nextInsightDueAt !== undefined && (nextInsightDueAt === null || Date.now() < nextInsightDueAt)) return;
      const dueSched = await storage.getDueInsightSchedules();
      for (const sched of dueSched) {
        if (!sched.recipients || !(sched.recipients as string[]).length) continue;
        const record = await storage.getDataInsightQueryById(sched.queryId);
        if (record) {
          await sendInsightReportEmail(sched.recipients as string[], sched.name, record, (sched as any).companyId ?? null);
        }
        const nextRunAt = computeNextRunAt(sched.frequency);
        await storage.updateInsightReportSchedule(sched.id, { lastRunAt: new Date() as any, nextRunAt } as any);
      }
      const { rows } = await pool.query(`SELECT MIN(next_run_at) AS next FROM insight_report_schedules WHERE status = $1`, ["active"]);
      nextInsightDueAt = rows[0]?.next ? new Date(rows[0].next).getTime() : null;
    } catch (err) {
      console.error("[insight-scheduler] tick error:", err);
    }
  }, 15 * 60 * 1000).unref();

  // ── Helper: call either Anthropic or OpenAI for data-insights prompts ─────────
  async function callInsightLLM(model: string, system: string, userMessage: string, maxTokens = 4096): Promise<string> {
    if (model.startsWith("claude")) {
      const anthropicClient = getAnthropicClient();
      const resp = await anthropicClient.messages.create({
        model: resolveClaudeModel(model),
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: userMessage }],
      });
      return firstTextBlock(resp).trim();
    } else {
      // OpenAI-compatible (gpt-4o, gpt-4-turbo, o1, o3-mini, etc.)
      const openaiClient = getOpenAIClient();
      const msgs: any[] = [];
      // o1 and o3 don't support system role — prefix into user message instead
      if (model.startsWith("o1") || model.startsWith("o3")) {
        msgs.push({ role: "user", content: `${system}\n\n${userMessage}` });
      } else {
        msgs.push({ role: "system", content: system });
        msgs.push({ role: "user", content: userMessage });
      }
      const resp = await openaiClient.chat.completions.create({ model, max_tokens: maxTokens, messages: msgs });
      return resp.choices[0]?.message?.content?.trim() || "";
    }
  }

  app.post("/api/data-insights/query", requireAdmin, async (req, res) => {
    const companyId = await getSessionCompanyId(req);
    // Lakes are configured at the parent-company level; sub-company users must see parent lakes
    const parentCompanyId = await getParentCompanyId(req);
    const userId = req.session.userId;
    if ((!companyId && !parentCompanyId) || !userId) return res.status(401).json({ error: "Unauthorized" });
    const { prompt, scopeLakeId, model: requestedModel } = req.body;
    // Default to the most capable Anthropic model; allow caller to override
    const insightModel: string = requestedModel || "claude-opus-4-7";
    if (!prompt?.trim()) return res.status(400).json({ error: "Prompt is required" });
    const startTime = Date.now();

    // Repositories, schemas, and lakes are all configured at the parent-company level.
    // Always prefer the parent company ID for data resource lookups.
    const effectiveCompanyId = parentCompanyId || companyId;
    const repos = await storage.getDataRepositories(effectiveCompanyId!);
    const repoSchemasMap: Record<string, any[]> = {};
    for (const repo of repos) {
      repoSchemasMap[repo.id] = await storage.getDataRepositorySchemas(repo.id);
    }

    // ── Prefer Data Lake destinations over direct source connections ───────────
    // Build repoId → active lake map. When a lake is active its data has been
    // deployed to the destination DB — we query there, not the source server.
    const allLakes = await storage.getAllDataLakes(effectiveCompanyId!);
    const activeLakes = allLakes.filter((l: any) => l.status === "active");
    const repoLakeMap: Record<string, any> = {};
    for (const lake of activeLakes) {
      const lakeRepoIds: string[] = ((lake as any).repositoryIds as string[] | null)?.length
        ? (lake as any).repositoryIds as string[]
        : [(lake as any).repositoryId];
      for (const rid of lakeRepoIds.filter(Boolean)) {
        if (!repoLakeMap[rid]) repoLakeMap[rid] = lake; // most-recently-active lake wins
      }
    }

    // ── Scoped mode: when a specific lake is requested, restrict context to it ──
    const scopedLake = scopeLakeId ? activeLakes.find((l: any) => l.id === scopeLakeId) : null;
    const isScopedToLake = !!scopedLake;
    // Repos associated with the scoped lake (used to exclude others from context)
    const scopedRepoIds: Set<string> = scopedLake
      ? new Set<string>(
          (((scopedLake as any).repositoryIds as string[] | null)?.length
            ? (scopedLake as any).repositoryIds as string[]
            : [(scopedLake as any).repositoryId]
          ).filter(Boolean)
        )
      : new Set<string>();

    // ── SQL safety validator ───────────────────────────────────────────────────
    function checkQuerySafety(sql: string, guardrails: { allowDestructive: boolean }): string | null {
      if (guardrails.allowDestructive) return null;
      const upper = sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").trim().toUpperCase();
      const blocked = ["DROP ", "DELETE ", "UPDATE ", "INSERT ", "TRUNCATE ", "ALTER ", "CREATE TABLE", "GRANT ", "REVOKE "];
      for (const kw of blocked) {
        if (upper.includes(kw)) return `Blocked: query contains ${kw.trim()} (not allowed by repository guardrails — toggle in Semantic tab)`;
      }
      return null;
    }

    // ── Build full schema context (Claude Opus has 200k context — no truncation needed) ──
    // Column names match the actual PostgreSQL schema in shared/schema.ts
    const builtinTables = [
      {
        label: "employees",
        description: "Employee master — columns: id (PK), employee_id, first_name, last_name, email, phone, department, designation, employment_type, status ('active'|'inactive'|'resigned'|'terminated'|'notice'), join_date (DATE), salary (DECIMAL), location, manager_id (FK→employees.id), company_id, date_of_birth, gender, grade, pan, aadhaar, uan, bank_name, bank_account, ifsc_code. ATTRITION SEMANTICS: employees who have left the company have status IN ('inactive','resigned','terminated','notice'). To analyse attrition/exits/separations, use: WHERE status IN ('inactive','resigned','terminated','notice'). For headcount / active workforce use: WHERE status = 'active'. Do NOT assume inactive is the only exit status.",
      },
      {
        label: "job_postings",
        description: "Open/closed job requisitions — columns: id (PK), title, department, location, employment_type, description, requirements, salary_min (DECIMAL), salary_max (DECIMAL), status ('open'|'closed'|'draft'), applicant_count, company_id, posted_at (TIMESTAMPTZ)",
      },
      {
        label: "leave_requests",
        description: "Employee leave requests — columns: id (PK), employee_id (FK→employees.id), leave_type (e.g. 'annual','sick','casual'), start_date (DATE), end_date (DATE), reason, status ('pending'|'approved'|'rejected'), company_id, applied_at (TIMESTAMPTZ)",
      },
      {
        label: "attendance",
        description: "Daily attendance — columns: id (PK), employee_id (FK→employees.id), date (DATE), check_in (TEXT, e.g. '09:00'), check_out (TEXT), status ('present'|'absent'|'half-day'), location, shift, hours_worked (DECIMAL), company_id",
      },
      {
        label: "payroll_records",
        description: "Monthly payroll runs — columns: id (PK), employee_id (FK→employees.id), month (TEXT e.g. 'April'), year (INTEGER e.g. 2024), basic_salary (DECIMAL), deductions (DECIMAL), bonus (DECIMAL), net_salary (DECIMAL), status ('pending'|'processed'|'paid'), company_id, paid_at (TIMESTAMPTZ). NOTE: there is NO gross_pay or pay_period column — use basic_salary and filter by month+year.",
      },
    ];

    // In scoped mode only include repos that belong to the scoped lake
    const reposForContext = isScopedToLake
      ? repos.filter((r: any) => scopedRepoIds.has(r.id))
      : repos;

    // ── Auto-discover destination columns for MSSQL lake tables ──────────────
    // When tableMapping[].columns is empty the AI can't write useful SQL because
    // it doesn't know what columns exist. Before building schema context, query
    // INFORMATION_SCHEMA on the destination and backfill the column list.
    // Results are persisted to the lake record non-blockingly so the next request
    // skips this step entirely.
    await Promise.allSettled(reposForContext.map(async (r: any) => {
      const lake = repoLakeMap[r.id];
      if (!lake) return;
      const dbType = ((lake as any).destinationDbType || "postgresql").toLowerCase();
      if (dbType !== "mssql" && dbType !== "sqlserver" && dbType !== "sql_server") return;
      const mapping: any[] = (lake as any).tableMapping || [];
      // Re-discover when: (a) columns unknown, or (b) columns exist but lack sample values [...]
      const unprofiled = mapping.filter(
        (m: any) => !m.columns?.length || !m.columns.some((c: string) => c.includes("["))
      );
      if (unprofiled.length === 0) return;

      const lakeCfg = ((lake as any).destinationConfig as Record<string, any>) || {};
      let anyUpdated = false;

      await Promise.allSettled(unprofiled.map(async (m: any) => {
        try {
          // Step 1: get column names + types from INFORMATION_SCHEMA
          const colRows = await queryMsSqlDb(
            lakeCfg,
            `SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${m.destinationTable}' ORDER BY ORDINAL_POSITION`
          );
          if (!colRows.length) return;

          const colMeta: Array<{ name: string; type: string }> = (colRows as any[])
            .filter((r: any) => r.COLUMN_NAME)
            .map((r: any) => ({ name: r.COLUMN_NAME, type: (r.DATA_TYPE || "text").toLowerCase() }));

          // Step 2: sample a few rows so we can show concrete values for key columns
          // (especially short-list columns like Status, EmploymentType etc.)
          let sampleValues: Record<string, string[]> = {};
          try {
            const sampleRows = await queryMsSqlDb(lakeCfg, `SELECT TOP 20 * FROM [${m.destinationTable}]`);
            if (sampleRows.length > 0) {
              for (const col of colMeta) {
                // Only sample non-date, non-text-blob columns (int, bit, smallint, etc.)
                // and short string columns that look like category/status fields
                const isNumeric = ["int", "bigint", "smallint", "tinyint", "bit", "decimal", "numeric", "float", "real"].includes(col.type);
                const isShortStr = ["nvarchar", "varchar", "char", "nchar"].includes(col.type);
                if (!isNumeric && !isShortStr) continue;
                const distinctVals = [...new Set(
                  sampleRows
                    .map((r: any) => r[col.name])
                    .filter((v: any) => v !== null && v !== undefined && String(v).length < 30)
                )].slice(0, 5).map(String);
                if (distinctVals.length > 0 && distinctVals.length <= 10) {
                  sampleValues[col.name] = distinctVals;
                }
              }
            }
          } catch { /* sample is best-effort */ }

          // Store as "ColName:datatype[:val1,val2]" so schema context has type + sample info
          const cols: string[] = colMeta.map((c) => {
            const samples = sampleValues[c.name];
            const sampleStr = samples && samples.length > 0 ? `[${samples.join(",")}]` : "";
            return `${c.name}:${c.type}${sampleStr}`;
          });

          if (cols.length > 0) {
            m.columns = cols; // mutate in-place — schema context builder will see this
            anyUpdated = true;
          }
        } catch { /* best-effort — silently skip on firewall/auth errors */ }
      }));

      // Persist discovered columns so future queries skip this step
      if (anyUpdated) {
        storage.updateDataLake((lake as any).id, { tableMapping: mapping }).catch(() => {});
      }
    }));

    // ── Discover Gold + Silver table columns for every MSSQL lake in context ─────
    // Gold/silver tables are the business-ready analytics layer. They must appear
    // in the schema context so the AI prefers them over raw bronze tables.
    const lakeGoldSilverMeta: Record<string, {
      gold: Array<{ table: string; goldType: string; description: string; columns: string }>;
      silver: Array<{ table: string; columns: string }>;
    }> = {};

    await Promise.allSettled(reposForContext.map(async (r: any) => {
      const lake = repoLakeMap[r.id];
      if (!lake) return;
      const dbType = ((lake as any).destinationDbType || "postgresql").toLowerCase();
      if (dbType !== "mssql" && dbType !== "sqlserver" && dbType !== "sql_server") return;
      const lakeCfg = ((lake as any).destinationConfig as Record<string, any>) || {};
      const lakeId = (lake as any).id as string;
      if (lakeGoldSilverMeta[lakeId]) return; // already done for this lake

      const meta: typeof lakeGoldSilverMeta[string] = { gold: [], silver: [] };
      lakeGoldSilverMeta[lakeId] = meta;

      // ── Parse columns from transform_sql without MSSQL (zero-network fallback) ──
      // Used when INFORMATION_SCHEMA discovery fails (firewall / timeout).
      const parseColsFromSql = (sql: string): string => {
        try {
          // Handle: SELECT [DISTINCT] col1, col2, ... FROM ...
          const upper = sql.trim().toUpperCase();
          const selectStart = upper.indexOf("SELECT ");
          const fromIdx = upper.lastIndexOf(" FROM ");
          if (selectStart === -1 || fromIdx === -1 || fromIdx <= selectStart) return "";
          let colsPart = sql.substring(selectStart + 7, fromIdx).trim();
          if (colsPart.toUpperCase().startsWith("DISTINCT ")) colsPart = colsPart.substring(9).trim();
          // Return comma-separated column names (no type info — type added below as "unknown")
          return colsPart.split(",").map((c: string) => c.trim()).filter(Boolean).map((c: string) => `${c}:unknown`).join(", ");
        } catch { return ""; }
      };

      // ── Primary: INFORMATION_SCHEMA + sample values; Fallback: SQL parsing ──
      const discoverCols = async (tableName: string, fallbackSql?: string): Promise<string> => {
        try {
          const colRows = await queryMsSqlDb(lakeCfg,
            `SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${tableName}' ORDER BY ORDINAL_POSITION`
          );
          if (!colRows.length) {
            return fallbackSql ? parseColsFromSql(fallbackSql) : "UNKNOWN";
          }
          const colMeta: Array<{ name: string; type: string }> = (colRows as any[])
            .filter((c: any) => c.COLUMN_NAME)
            .map((c: any) => ({ name: c.COLUMN_NAME, type: (c.DATA_TYPE || "text").toLowerCase() }));
          let sampleVals: Record<string, string[]> = {};
          try {
            const rows = await queryMsSqlDb(lakeCfg, `SELECT TOP 20 * FROM [${tableName}]`);
            if (rows.length > 0) {
              for (const col of colMeta) {
                const isNumeric = ["int","bigint","smallint","tinyint","bit","decimal","numeric","float","real"].includes(col.type);
                const isShortStr = ["nvarchar","varchar","char","nchar"].includes(col.type);
                if (!isNumeric && !isShortStr) continue;
                const vals = [...new Set((rows as any[]).map((row: any) => row[col.name])
                  .filter((v: any) => v !== null && v !== undefined && String(v).length < 30)
                )].slice(0, 5).map(String);
                if (vals.length > 0 && vals.length <= 10) sampleVals[col.name] = vals;
              }
            }
          } catch { /* sample is best-effort */ }
          return colMeta.map(c => {
            const s = sampleVals[c.name];
            return `${c.name}:${c.type}${s && s.length ? `[${s.join(",")}]` : ""}`;
          }).join(", ");
        } catch {
          // MSSQL unreachable — fall back to column names parsed from transform SQL
          return fallbackSql ? parseColsFromSql(fallbackSql) : "UNKNOWN";
        }
      };

      // Gold definitions — fetch transform_sql so it can be parsed as fallback
      try {
        const goldRows = await pool.query(
          `SELECT gold_table, gold_type, description, transform_sql FROM data_lake_gold_definitions WHERE lake_id = $1 AND status = 'active'`,
          [lakeId]
        );
        await Promise.allSettled(goldRows.rows.map(async (gd: any) => {
          const columns = await discoverCols(gd.gold_table, gd.transform_sql || "");
          meta.gold.push({ table: gd.gold_table, goldType: gd.gold_type, description: gd.description || "", columns: columns || "UNKNOWN" });
        }));
      } catch { /* best-effort */ }

      // Silver rules — extract column names from rules JSON as fallback (no MSSQL needed)
      try {
        const silverRows = await pool.query(
          `SELECT destination_silver_table, rules FROM data_lake_silver_rules WHERE lake_id = $1`,
          [lakeId]
        );
        // Deduplicate silver tables (multiple rules may reference the same table)
        const seenSilver = new Set<string>();
        await Promise.allSettled(silverRows.rows.map(async (sr: any) => {
          if (seenSilver.has(sr.destination_silver_table)) return;
          seenSilver.add(sr.destination_silver_table);
          // Build fallback col list from rules (each rule has a `column` field, skip '*')
          let fallbackSilverCols = "";
          try {
            const rules: Array<{ column: string }> = typeof sr.rules === "string" ? JSON.parse(sr.rules) : (sr.rules || []);
            const uniqueCols = [...new Set(rules.map(r => r.column).filter(c => c && c !== "*"))];
            fallbackSilverCols = uniqueCols.map(c => `${c}:unknown`).join(", ");
          } catch { /* ignore */ }
          const columns = await discoverCols(sr.destination_silver_table, fallbackSilverCols ? `SELECT ${fallbackSilverCols.split(",").map(c => c.split(":")[0].trim()).join(",")} FROM dummy` : undefined);
          meta.silver.push({ table: sr.destination_silver_table, columns: columns || fallbackSilverCols || "UNKNOWN" });
        }));
      } catch { /* best-effort */ }
    }));

    const externalRepoContext = reposForContext.map((r: any) => {
      const lake = repoLakeMap[r.id];
      const semanticCtx = (r as any).semanticContext ? `\n  Business context: ${(r as any).semanticContext}` : "";

      if (lake) {
        // ── This repo has an active Data Lake — use destination tables ──────
        const destType = ((lake as any).destinationDbType || "postgresql").toLowerCase();
        const tableMapping: Array<{ sourceTable: string; destinationTable: string; columns: string[] }> =
          (lake as any).tableMapping || [];
        const lakeId = (lake as any).id as string;
        const goldSilver = lakeGoldSilverMeta[lakeId] || { gold: [], silver: [] };

        let schemaText: string;
        if (tableMapping.length > 0) {
          // Build a lookup of source schemas by table name so we can fill in columns
          // when the tableMapping entry has an empty columns array
          const sourceSchemasByName: Record<string, any[]> = {};
          for (const s of (repoSchemasMap[r.id] || [])) {
            if (!sourceSchemasByName[s.tableName]) sourceSchemasByName[s.tableName] = s.columns || [];
          }

          // ── GOLD layer (business-ready — prefer these for analytics) ──────
          const goldSection = goldSilver.gold.length > 0
            ? `  [GOLD — business-ready, prefer for analytics]\n` +
              goldSilver.gold.map(g =>
                `  ${g.table} (${g.goldType}) — ${g.description}\n    columns: [${g.columns}]`
              ).join("\n")
            : "";

          // ── SILVER layer (cleaned, nullable removed) ──────────────────────
          const silverSection = goldSilver.silver.length > 0
            ? `  [SILVER — cleaned source data]\n` +
              goldSilver.silver.map(s =>
                `  ${s.table}\n    columns: [${s.columns}]`
              ).join("\n")
            : "";

          // ── BRONZE layer (raw copy — use only if gold/silver lack the column) ─
          const bronzeSection = `  [BRONZE — raw source copy, fallback only]\n` +
            tableMapping.map((m: any) => {
              const destCols: string[] = m.columns || [];
              const colList = destCols.length > 0
                ? destCols.join(", ")
                : `UNKNOWN — use SELECT * FROM [${m.destinationTable}] with no explicit column list`;
              return `  ${m.destinationTable} (source: ${m.sourceTable})\n    columns: [${colList}]`;
            }).join("\n");

          schemaText = [goldSection, silverSection, bronzeSection].filter(Boolean).join("\n\n");
        } else {
          // Fall back to source schemas if tableMapping is empty
          const schemas = repoSchemasMap[r.id] || [];
          schemaText = schemas.map((s: any) => {
            const cols = (s.columns as any[] || []).map((c: any) =>
              `${c.name}:${c.type}${c.isPrimaryKey ? "(PK)" : ""}${c.isForeignKey ? `(FK→${c.references || "?"})` : ""}`
            ).join(", ");
            return `  ${s.tableName}\n    columns: [${cols}]`;
          }).join("\n");
        }

        return `Repo "${r.name}" (id: ${r.id}, type: ${destType}, via Data Lake "${(lake as any).name}", read-only: true)${semanticCtx}
  ⚠️ IMPORTANT: This repo has an ACTIVE DATA LAKE. DO NOT query the source server directly.
  Query the destination tables in the lake's ${destType} destination — PREFER GOLD tables for analytics.
  TABLE HIERARCHY (Gold > Silver > Bronze):
${schemaText || "  Tables being mapped."}`;
      }

      // ── No active lake — show source schema (direct connection) ──────────
      const schemas = repoSchemasMap[r.id] || [];
      const guardrails = (r as any).queryGuardrails || { allowDestructive: false };
      const schemaText = schemas.map((s: any) => {
        const cols = (s.columns as any[] || []).map((c: any) =>
          `${c.name}:${c.type}${c.isPrimaryKey ? "(PK)" : ""}${c.isForeignKey ? `(FK→${c.references || "?"})` : ""}`
        ).join(", ");
        const desc = s.tableDescription ? ` — ${s.tableDescription}` : "";
        const colMeanings = Object.entries(s.columnDescriptions || {}).map(([k, v]) => `${k}="${v}"`).join(", ");
        const rels = ((s.confirmedRelationships as any[] || []).length ? s.confirmedRelationships : s.aiRelationships as any[] || [])
          .map((rel: any) => `JOIN ${rel.relatedTable} ON ${s.tableName}.${rel.joinColumn}=${rel.relatedTable}.${rel.relatedColumn}`)
          .join("; ");
        return `  ${s.tableName}${desc}\n    columns: [${cols}]${colMeanings ? `\n    meanings: {${colMeanings}}` : ""}${rels ? `\n    joins: [${rels}]` : ""}`;
      }).join("\n");
      return `Repo "${r.name}" (id: ${r.id}, type: ${r.dbType}, read-only: ${!guardrails.allowDestructive}, ⚠️ direct connection — no active Data Lake)${semanticCtx}\n${schemaText || "  No schema scanned yet."}`;
    }).join("\n\n");

    // Whether any repo in context has an active lake (used to suppress built-in tables)
    const hasActiveLakeInContext = reposForContext.some((r: any) => !!repoLakeMap[r.id]);

    const dataContext = isScopedToLake
      ? [
          `SCOPED TO DATA LAKE: "${(scopedLake as any).name}"`,
          `You MUST query ONLY the destination tables listed under this lake's repositories.`,
          `Do NOT query built-in HR platform tables — they contain platform sample data unrelated to this lake.`,
          "",
          "DATA LAKE REPOSITORIES:",
          externalRepoContext || "No repositories.",
        ].join("\n")
      : [
          "BUILT-IN HR PLATFORM TABLES (PostgreSQL — always available):",
          hasActiveLakeInContext
            ? "⚠️ CAUTION: This company has active Data Lakes (see External Repositories below).\n   Use built-in tables ONLY for data NOT covered by a Data Lake (e.g., job_postings, leave_requests).\n   For employee/payroll/attendance data, prefer the Data Lake tables — they are the source of truth.\n   NEVER mix Data Lake rows with built-in platform table rows in the same analysis."
            : "",
          builtinTables.map(t => `- ${t.label}: ${t.description}`).join("\n"),
          "",
          "CONNECTED EXTERNAL REPOSITORIES:",
          externalRepoContext || "None connected yet.",
        ].join("\n");

    const planSystemPrompt = `You are an expert AI data analyst embedded in an HRMS platform called Zyphos.
Your task is to analyse the user's question and produce an accurate query plan using ONLY the authorised data sources below.

${dataContext}

INSTRUCTIONS:
1. Carefully read the question and identify which tables contain data that answers it.
2. SOURCE SELECTION RULES (strictly follow these):
   ${isScopedToLake
     ? `• You are operating in SCOPED mode for Data Lake "${(scopedLake as any).name}".
   • Query ONLY the destination tables listed under that lake's repositories.
   • Do NOT generate any "builtin" queries — built-in HR tables are excluded from this scope.
   • TABLE PREFERENCE ORDER (strictly follow): Gold > Silver > Bronze.
     – GOLD tables (prefixed gold_) are business-ready analytics views — USE THESE FIRST for any aggregation, headcount, or reporting question.
     – SILVER tables (prefixed silver_) are cleaned source rows — use only if a gold table doesn't cover the column you need.
     – BRONZE tables (prefixed bronze_) are raw source copies with many NULL columns — NEVER use bronze for aggregation or filtering. Only use bronze for diagnostic queries if explicitly asked.
   • If a gold table exists that covers the question (e.g. gold_ZPDimEmployee for employee count, gold_ZPActiveEmployees for active employee list), query it — do NOT query the bronze table instead.`
     : `• If an active Data Lake covers the relevant domain, query the lake destination tables ONLY for that domain.
   • Do NOT also query the built-in HR table for the same domain (e.g. do NOT query both ZPEmployeeDetails AND employees for employee data).
   • Use the built-in HR tables ONLY for domains NOT covered by any active Data Lake (e.g. job_postings, leave_requests, attendance).
   • NEVER mix rows from a Data Lake table with rows from a built-in platform table in the same analysis — they are different data sources and produce inconsistent results.
   • For repos with an active Data Lake, TABLE PREFERENCE ORDER: Gold > Silver > Bronze.
     – GOLD tables (prefixed gold_) are business-ready — use for aggregation, headcount, and reporting.
     – SILVER tables (prefixed silver_) are cleaned rows — use when gold doesn't cover the column needed.
     – BRONZE tables (prefixed bronze_) have many NULL columns — NEVER aggregate on bronze.`
   }
3. For each selected source, generate an appropriate SELECT query in the correct SQL dialect.
4. Join related tables within the SAME source when it produces richer answers.

Respond ONLY with a single valid JSON object (no markdown, no prose outside the JSON):
{
  "isInScope": boolean,
  "scopeReason": "brief explanation of why this is or is not in scope",
  "queries": [
    {
      "repoId": "builtin" | "<repo-id>",
      "label": "short human-readable label",
      "sql": "SELECT ...",
      "purpose": "what this query fetches and why it answers the question"
    }
  ],
  "expectedOutputType": "table" | "cards" | "mixed",
  "summaryPlan": "description of what the combined results will reveal"
}

Rules:
- isInScope=false only for questions completely unrelated to HR, employees, payroll, recruitment, attendance, or the connected repositories.
- repoId="builtin" for the built-in PostgreSQL HR tables; use the repo id string for external repos.
- CRITICAL for built-in tables: ALWAYS add WHERE company_id = '${companyId}' to every built-in query. The tables are multi-tenant and without this filter you get every company's data.
- SQL dialect per repo type:
  • builtin (PostgreSQL): standard PostgreSQL SELECT. Use LIMIT 500. Always filter by company_id.
  • mssql / sqlserver: T-SQL — use TOP N syntax, e.g. SELECT TOP 500 ...
  • mysql: MySQL SELECT with LIMIT 500.
  • mongodb: set the "sql" field to a JSON string: {"collection":"<collectionName>","filter":{},"limit":50}
  • postgresql (external): standard PostgreSQL SELECT with LIMIT 500.
  • excel: Write a standard SELECT with the sheet name as the table (e.g. SELECT * FROM Sheet1 LIMIT 500).
  • api_integrator: Write SELECT * FROM <integrator_name> LIMIT 500.
- CRITICAL — Financial Year / Date Range semantics on EMPLOYEE MASTER tables:
  • "Employees in financial year X" or "average salary for FY X" on an employee MASTER table (e.g. ZPEmployeeDetails, employees) means employees who WERE EMPLOYED during that year — it is NOT a filter on DateOfJoining.
  • WRONG: WHERE DateOfJoining BETWEEN '2025-04-01' AND '2026-03-31'  ← this selects only new joiners, not all employees active in FY
  • CORRECT: WHERE Status = 1  (active employees — they are by definition employed in the current period)
    OR: WHERE DateOfJoining <= '2026-03-31'  (joined before FY end — covers all who were ever employed in the FY)
  • Indian Financial Year: April 1 – March 31 (FY 2025-26 = 2025-04-01 to 2026-03-31)
  • For "average salary" on an employee master, use: SELECT AVG(salary_col) FROM table WHERE Status = 1 (active only) — the date range is context, not a WHERE clause.
- CRITICAL — Indian HRMS salary column names: In Indian HR systems, salary is stored under various names. When looking for salary in external tables, check for these column names (in order of preference):
  • CTC, AnnualCTC, ctc → annual Cost to Company (divide by 12 for monthly)
  • GrossMonthly, GrossSalary, MonthlyGross → monthly gross pay
  • NetSalary, NetMonthly, NetPay → take-home pay after deductions
  • BasicSalary, Basic, BasicPay → basic component only
  • TotalCompensation, CompensationAmount → total package
  • Use the column that best exists in the schema. If the schema shows sample values, use those to confirm.
  • For "average salary" queries, prefer CTC or GrossMonthly if available.
- CRITICAL — Data Lake routing: For any repo marked "via Data Lake", the system will automatically route your query to the lake's destination database. Use the DESTINATION table names shown in the repo's schema context (not the source table names). Use the destination DB's SQL dialect.
- For repos marked "⚠️ direct connection — no active Data Lake": a direct network connection to the source server will be attempted. This may fail if firewalls block access.
- For MongoDB repos, NEVER write SQL — always output the JSON format above.
- Use ONLY column names listed in the table descriptions above. Do NOT invent column names.
- CRITICAL — column data types and sample values: The schema shows columns as "ColumnName:datatype[sampleVal1,sampleVal2]". USE THE SAMPLE VALUES to write accurate WHERE conditions.
  • NUMERIC columns (int, bit, tinyint, smallint, bigint, decimal): NEVER use UPPER() or LIKE. Use numeric equality.
    – Example: Status:int[1,0] → WHERE Status = 1  (1 = active, 0 = inactive — NEVER write UPPER(Status) LIKE '%ACTIVE%')
  • STRING columns (nvarchar, varchar, char, nchar): use exact sample value if shown, otherwise UPPER(col) LIKE UPPER('%value%').
    – Example: EmploymentType:nvarchar[Full Time,Contract] → WHERE EmploymentType = 'Full Time'
  • DATE columns (date, datetime, datetime2, smalldatetime): use DATEDIFF / DATEADD — NEVER UPPER() or LIKE.
  • If no sample values shown for a string column, use UPPER(col) LIKE UPPER('%value%') for case-insensitive matching.
  • NEVER apply UPPER(), LOWER(), or LIKE to a numeric/integer column — this causes a database type error.
- CRITICAL — Data completeness for aggregate queries: When computing AVG, SUM, or any metric on a nullable column, ALWAYS include:
  • COUNT(*) AS total_rows — total records in the table
  • COUNT(<col>) AS non_null_count — how many records have a non-null value for the aggregated column
  This ensures the analysis can report "139 employees found, but date_of_birth is empty for all (0% completeness)" rather than just returning NULL.
  – Example for average age: SELECT COUNT(*) AS total_employees, COUNT(date_of_birth) AS employees_with_dob, AVG(DATEDIFF(year, date_of_birth, GETDATE())) AS avg_age FROM [gold_ZPDimEmployee]
  – Example for average salary: SELECT COUNT(*) AS total_employees, COUNT(monthly_billing_amount) AS with_salary, AVG(monthly_billing_amount) AS avg_salary FROM [gold_ZPDimEmployee]`;

    let plan: any;
    try {
      const rawText = await callInsightLLM(insightModel, planSystemPrompt, prompt);
      const jsonText = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      plan = JSON.parse(jsonText);
    } catch (e: any) {
      return res.status(500).json({ error: "AI planning failed: " + e.message });
    }

    if (!plan.isInScope) {
      const record = await storage.createDataInsightQuery({
        companyId: companyId!,
        userId: userId!,
        prompt,
        isInScope: false,
        scopeReason: plan.scopeReason,
        reposQueried: [],
        sqlGenerated: [],
        resultSummary: null,
        resultData: null,
        resultCards: [],
        executionTimeMs: Date.now() - startTime,
        errorMessage: null,
      });
      return res.json({ id: record.id, isInScope: false, scopeReason: plan.scopeReason });
    }

    // ── Execute queries (with safety gate) ────────────────────────────────────
    const queryResults: Array<{ label: string; repoId: string; rows: any[]; error?: string }> = [];
    const generatedSQL: Array<{ repoId: string; label: string; sql: string; blocked?: boolean; blockReason?: string }> = [];
    const reposQueried: string[] = [];

    for (const q of (plan.queries || [])) {
      // ── Scoped mode: block any query that targets a source outside the scoped lake ──
      if (isScopedToLake) {
        if (q.repoId === "builtin") {
          generatedSQL.push({ repoId: q.repoId, label: q.label, sql: q.sql, blocked: true, blockReason: `Scoped to Data Lake "${(scopedLake as any).name}" — built-in HR tables excluded` });
          continue;
        }
        if (!scopedRepoIds.has(q.repoId)) {
          generatedSQL.push({ repoId: q.repoId, label: q.label, sql: q.sql, blocked: true, blockReason: `Scoped to Data Lake "${(scopedLake as any).name}" — this repository is not part of the selected lake` });
          continue;
        }
      }

      const repo = repos.find((r: any) => r.id === q.repoId);
      const guardrails = q.repoId === "builtin"
        ? { allowDestructive: false }
        : ((repo as any)?.queryGuardrails || { allowDestructive: false });
      const safetyViolation = checkQuerySafety(q.sql, guardrails);

      generatedSQL.push({ repoId: q.repoId, label: q.label, sql: q.sql, blocked: !!safetyViolation, blockReason: safetyViolation || undefined });

      if (safetyViolation) {
        queryResults.push({ label: q.label, repoId: q.repoId, rows: [], error: safetyViolation });
        continue;
      }

      try {
        let rows: any[] = [];
        if (q.repoId === "builtin") {
          const result = await pool.query(q.sql);
          rows = result.rows;
        } else {
          // ── Check for active Data Lake first (avoids hitting source servers directly) ──
          const activeLake = repoLakeMap[q.repoId];

          if (activeLake) {
            // Route to the lake's destination DB — not the source
            const lakeDbType = ((activeLake as any).destinationDbType || "postgresql").toLowerCase();
            const lakeCfg = ((activeLake as any).destinationConfig as Record<string, any>) || {};

            if (lakeDbType === "mssql" || lakeDbType === "sqlserver" || lakeDbType === "sql_server") {
              try {
                rows = await mssqlWithZeroResultRetry(lakeCfg, q.sql);
              } catch (mssqlErr: any) {
                const msg = mssqlErr.message || "";
                if (msg.includes("firewall") || msg.includes("blocked") || msg.includes("ECONNREFUSED") || msg.includes("Cannot open server")) {
                  throw new Error(
                    `Data Lake destination (Azure SQL) firewall is blocking this server's IP. ` +
                    `Go to Azure Portal → SQL Server → Networking → Firewall rules → add this server's IP, or enable "Allow Azure services". ` +
                    `Original error: ${msg}`
                  );
                }
                throw mssqlErr;
              }
            } else if (lakeDbType === "mongodb") {
              let collection = "";
              let filter: Record<string, any> = {};
              let limitN = 50;
              try {
                const parsed = JSON.parse(q.sql);
                collection = parsed.collection || "";
                filter = parsed.filter || {};
                limitN = parsed.limit || 50;
              } catch {
                const m = q.sql.match(/FROM\s+["'`]?(\w+)["'`]?/i);
                collection = m ? m[1] : "";
              }
              if (collection) {
                const uri = buildMongoUri(lakeCfg);
                const mongoClient = await makeMongoClient(uri);
                await mongoClient.connect();
                try {
                  const docs = await mongoClient.db(lakeCfg.database).collection(collection).find(filter).limit(limitN).toArray();
                  rows = docs.map((d: any) => { const { _id, ...rest } = d; return rest; });
                } finally { await mongoClient.close(); }
              }
            } else {
              // postgresql (external destination)
              rows = await queryExternalDb(lakeCfg, q.sql);
            }

          } else if (repo?.connectionConfig) {
            // ── No active lake — fall back to direct source connection ────────
            const cfg = repo.connectionConfig as Record<string, any>;
            const dbType = ((repo as any).dbType || "postgresql").toLowerCase();
            if (dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server") {
              if (cfg.relayToken) registerToken((repo as any).id, cfg.relayToken);
              try {
                rows = await mssqlWithZeroResultRetry(cfg, q.sql, (repo as any).id);
              } catch (mssqlErr: any) {
                const msg = mssqlErr.message || "";
                if (msg.includes("firewall") || msg.includes("blocked") || msg.includes("ECONNREFUSED") || msg.includes("Cannot open server")) {
                  throw new Error(
                    `Azure SQL Firewall blocked this server's IP. ` +
                    `TIP: Create a Data Lake pipeline for this repository to avoid firewall issues — Data Insights will then query the lake destination instead of this server directly. ` +
                    `Go to Azure Portal → SQL Server → Networking → Firewall rules → Add this server's outbound IP, or enable "Allow Azure services". ` +
                    `Original error: ${msg}`
                  );
                }
                throw mssqlErr;
              }
            } else if (dbType === "mysql") {
              const mysql = (await import("mysql2/promise")) as any;
              const conn = await mysql.createConnection({
                host: cfg.host, port: cfg.port ? Number(cfg.port) : 3306,
                database: cfg.database, user: cfg.user, password: cfg.password,
                connectTimeout: 15000,
              });
              try {
                const [mysqlRows] = await conn.execute(q.sql);
                rows = mysqlRows as any[];
              } finally { await conn.end(); }
            } else if (dbType === "mongodb") {
              let collection = "";
              let filter: Record<string, any> = {};
              let limitN = 50;
              try {
                const parsed = JSON.parse(q.sql);
                collection = parsed.collection || "";
                filter = parsed.filter || {};
                limitN = parsed.limit || 50;
              } catch {
                const m = q.sql.match(/FROM\s+["'`]?(\w+)["'`]?/i);
                collection = m ? m[1] : "";
              }
              if (collection) {
                const uri = buildMongoUri(cfg);
                const mongoClient = await makeMongoClient(uri);
                await mongoClient.connect();
                try {
                  const docs = await mongoClient.db(cfg.database).collection(collection).find(filter).limit(limitN).toArray();
                  rows = docs.map((d: any) => { const { _id, ...rest } = d; return rest; });
                } finally { await mongoClient.close(); }
              }
            } else if (dbType === "excel") {
              const sheets = (cfg.sheets || []) as any[];
              const tableMatch = q.sql.match(/FROM\s+["'`]?([\w][\w\s]*?)["'`]?\s*(?:WHERE|LIMIT|ORDER|GROUP|HAVING|JOIN|$)/i);
              const targetTable = tableMatch ? tableMatch[1].trim() : "";
              const sheet = sheets.find((s: any) => s.name.toLowerCase() === targetTable.toLowerCase()) || sheets[0];
              if (sheet) {
                rows = (sheet.data || []).slice(0, 500);
              }
            } else if (dbType === "api_integrator") {
              const integratorId = (repo as any)?.integratorId;
              if (integratorId) {
                const integration = await storage.getIntegration(integratorId);
                if (integration) {
                  const params = (cfg.params || {}) as Record<string, string>;
                  const result = await executeIntegration(integration, params);
                  const body = result.response.body as any;
                  if (Array.isArray(body)) {
                    rows = (body as any[]).slice(0, 500);
                  } else if (body && typeof body === "object") {
                    const arr = Object.values(body).find((v: any) => Array.isArray(v));
                    rows = arr ? (arr as any[]).slice(0, 500) : [body];
                  }
                }
              }
            } else {
              rows = await queryExternalDb(cfg, q.sql);
            }
          }
        }
        queryResults.push({ label: q.label, repoId: q.repoId, rows });
        if (!reposQueried.includes(q.repoId)) reposQueried.push(q.repoId);
      } catch (e: any) {
        queryResults.push({ label: q.label, repoId: q.repoId, rows: [], error: e.message });
      }
    }

    // ── Build a size-safe data summary for the analysis prompt ──────────────────
    // Wide tables (e.g. SELECT * with 50+ columns × 50 rows) can produce prompts
    // large enough that Claude's JSON response gets truncated. Cap at ~4 KB.
    const MAX_DATA_CHARS = 4000;
    function safeDataSummary(rows: any[]): string {
      if (!rows.length) return "[]";
      // Prefer a meaningful subset of columns (avoid huge binary/text blobs)
      const allKeys = Object.keys(rows[0]);
      // Drop columns whose values are consistently null/empty — ONLY when there are populated alternatives.
      // When ALL columns are null (e.g. AVG returns a single null row), keep all keys so the AI
      // can still see the column names and report "field is empty in the source system".
      const usefulKeys = allKeys.filter(k => rows.slice(0, 10).some(r => r[k] != null && r[k] !== ""));
      const keys = usefulKeys.length > 0 ? usefulKeys : allKeys; // fall back to all keys when everything is null
      // Try progressively fewer rows until it fits
      for (let n = Math.min(30, rows.length); n >= 5; n -= 5) {
        const subset = rows.slice(0, n).map(row => {
          const obj: Record<string, any> = {};
          for (const k of keys) obj[k] = row[k];
          return obj;
        });
        const json = JSON.stringify(subset);
        if (json.length <= MAX_DATA_CHARS) return json;
      }
      // Still too large — send only key fields and first 5 rows
      const coreKeys = keys.slice(0, 8);
      const mini = rows.slice(0, 5).map(row => {
        const obj: Record<string, any> = {};
        for (const k of coreKeys) obj[k] = row[k];
        return obj;
      });
      return JSON.stringify(mini) + ` /* ${rows.length} total rows — showing 5 of ${rows.length} */`;
    }

    const analysisPrompt = `You are an expert HR data analyst. The user asked: "${prompt}"

Query results:
${queryResults.map(r => `${r.label}:\n${r.error ? "No data returned for this query." : safeDataSummary(r.rows)}`).join("\n\n")}

Provide a comprehensive, actionable analysis. Respond ONLY with valid JSON:
{
  "summary": "2-4 sentences using specific names, numbers, and actionable recommendations",
  "cards": [{ "title": string, "value": string, "detail": string, "trend": "up"|"down"|"neutral" }],
  "insights": [{ "heading": string, "body": string, "importance": "high"|"medium"|"low" }],
  "tableLabel": string,
  "tableData": [array of objects, max 50 rows],
  "vizType": "bar"|"line"|"pie"|"table"|"cards"
}

Rules:
- Be specific — name people, roles, locations, skills from the data.
- cards: 3-5 key metrics with values and trend direction.
- insights: concrete next actions ranked by importance.
- vizType: choose the chart type that best represents tableData (bar for comparisons, line for trends over time, pie for proportions, table for detailed records, cards when only metrics matter).
- CRITICAL — tableData relevance: tableData MUST directly answer the user's question with actual data. NEVER construct a table just to show zeros.
  • Attrition/exit questions: tableData must list actual departed employees or departments that had real exits. If every row would have 0 exits / 0.00% rate, set tableData = [] — a table of zeros is NOT useful.
  • Headcount questions: show headcount by department/location/role.
  • Payroll/salary questions: show salary figures.
  • FORBIDDEN: Do NOT combine unrelated metrics (e.g. active headcount + 0 exits = a "department attrition" table). That is a zero-value table masquerading as insight.
- Aggregate / summary query results (AVG, SUM, COUNT with no GROUP BY): If the query returned a single row with one or more calculated values (e.g. avg_salary, total_payroll, employee_count), these are METRICS — put them in cards, NOT in tableData. Set tableData = [] and vizType = "cards".
  • Example: {"avg_salary": 75000} → card with title "Average Salary", value "₹75,000", vizType "cards"
  • Example: {"employee_count": 139, "avg_ctc": 850000} → two separate metric cards
  • NEVER show a one-row aggregate as a table with a single cell — it must be metric cards.
- CRITICAL — NULL aggregation handling: When an aggregate metric (AVG, SUM) returns null, it means the source field is empty for all records. Handle this explicitly:
  • If the row contains total_rows or total_employees (e.g. {total_employees: 139, employees_with_dob: 0, avg_age: null}):
    – Show "Total Employees: 139" as a metric card
    – Show the null metric as "N/A — field not populated in source" 
    – In summary, state: "139 employees were found. The date_of_birth field is not populated in the source system for any employee, so average age cannot be calculated. To enable age analytics, update DateOfBirth in the source HR system."
    – In insights, give actionable data hygiene guidance.
  • NEVER just say "no data returned" when total_rows > 0 — employees were found, just the specific field is empty.
  • The difference between 0 rows and null metric: 0 rows = no employees matched; null metric = employees exist but the field is empty.
- Grouped aggregate results (AVG/SUM/COUNT with GROUP BY department/location/etc.): these ARE tabular — put them in tableData AND show as a bar chart. Each row is department/group + metric value.
- Zero-result rule (STRICT): If the primary metric being asked about has 0 records (e.g. attrition count = 0, no exit rows found):
  1. Set tableData = [] (empty array — do NOT show a table full of zeros)
  2. Set vizType = "cards"
  3. In summary, honestly state: what status values were searched, that no records matched, and the most likely cause (e.g. "No employees are recorded with status resigned/terminated/inactive/notice. To track attrition, update departed employees' status in the system.")
  4. In insights, give specific data-hygiene actions (e.g. "Review 108 active employees — identify any who have left and update their status to resigned or terminated to enable attrition tracking")
  5. Do NOT invent attrition rate tables, do NOT pivot to active headcount as a substitute.
- If data is empty, set tableData = [] and use vizType "cards".`;

    let analysis: any = {};
    try {
      const rawAnalysis = await callInsightLLM(insightModel, "", analysisPrompt);
      const jsonAnalysis = rawAnalysis.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      analysis = JSON.parse(jsonAnalysis);
    } catch {
      // JSON parse failed (truncated response) or API error — synthesize analysis from raw rows
      const successResults = queryResults.filter(r => !r.error && r.rows.length > 0);
      const totalRows = successResults.reduce((s, r) => s + r.rows.length, 0);
      const primary = successResults[0];
      const sampleCols = primary ? Object.keys(primary.rows[0] || {}).filter(k =>
        primary.rows.slice(0, 5).some(r => r[k] != null && r[k] !== "")
      ).slice(0, 10) : [];
      analysis = {
        summary: totalRows > 0
          ? `Retrieved ${totalRows} record(s) from ${successResults.length} data source(s). The table below shows the full result set.`
          : "No records were returned for this query.",
        cards: totalRows > 0 ? [
          { title: "Total Records", value: String(totalRows), detail: `From ${successResults.map(r => r.label).join(", ")}`, trend: "neutral" as const },
        ] : [],
        insights: sampleCols.length > 0 ? [
          { heading: "Available fields", body: `Data includes: ${sampleCols.join(", ")}.`, importance: "low" as const },
        ] : [],
        tableLabel: primary?.label || "Query Results",
        tableData: (primary?.rows || []).slice(0, 50),
        vizType: "table" as const,
      };
    }

    const executionTimeMs = Date.now() - startTime;

    const record = await storage.createDataInsightQuery({
      companyId: companyId!,
      userId: userId!,
      prompt,
      isInScope: true,
      scopeReason: plan.scopeReason || null,
      reposQueried,
      sqlGenerated: generatedSQL.map(q => ({ repoId: q.repoId, label: q.label, sql: q.sql })),
      resultSummary: analysis.summary || null,
      resultData: { queryResults: queryResults.map(r => ({ ...r, rows: r.rows.slice(0, 100) })), analysis },
      resultCards: analysis.cards || [],
      executionTimeMs,
      errorMessage: null,
    });

    res.json({
      id: record.id,
      isInScope: true,
      summary: analysis.summary,
      cards: analysis.cards || [],
      insights: analysis.insights || [],
      tableLabel: analysis.tableLabel,
      tableData: analysis.tableData || [],
      rawQueryResults: queryResults.map(r => ({ label: r.label, rows: r.rows })),
      generatedSQL,
      vizType: analysis.vizType || "table",
      executionTimeMs,
    });
  });

  registerDataLakeEnhancementRoutes(app, requireAdmin);

  return httpServer;
}

// ── Integration execution helper ─────────────────────────────────────────────

function maskSecrets(obj: Record<string, any> | null | undefined): Record<string, any> {
  if (!obj || typeof obj !== "object") return obj || {};
  const masked: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    const lower = k.toLowerCase();
    if (lower.includes("secret") || lower.includes("password") || lower.includes("token") || lower.includes("key")) {
      masked[k] = "***";
    } else {
      masked[k] = v;
    }
  }
  return masked;
}

function interpolateVariables(template: string, variables: Record<string, any>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    return variables[key] !== undefined ? String(variables[key]) : `{{${key}}}`;
  });
}

function inferColumnTypeFromValues(vals: any[]): string {
  const nonNull = vals.filter(v => v != null);
  if (nonNull.length === 0) return "text";
  if (nonNull.every(v => v instanceof Date)) return "date";
  if (nonNull.every(v => typeof v === "number" && Number.isInteger(v))) return "integer";
  if (nonNull.every(v => typeof v === "number")) return "numeric";
  if (nonNull.every(v => typeof v === "boolean")) return "boolean";
  return "text";
}

async function executeIntegration(
  integration: { baseUrl: string; endpoint: string; method: string; headers?: any; authType?: string; authConfig?: any; queryParams?: Array<{ enabled: boolean; key: string; value: string }> },
  variables: Record<string, any>,
  overridePayload?: Record<string, any>
) {
  const startTime = Date.now();
  let rawUrl = interpolateVariables(`${integration.baseUrl}${integration.endpoint}`, variables);
  // Append query params
  const activeParams = (integration.queryParams || []).filter(p => p.enabled && p.key);
  if (activeParams.length) {
    const qs = activeParams
      .map(p => `${encodeURIComponent(interpolateVariables(p.key, variables))}=${encodeURIComponent(interpolateVariables(p.value || "", variables))}`)
      .join("&");
    rawUrl += (rawUrl.includes("?") ? "&" : "?") + qs;
  }
  const url = rawUrl;
  const method = (integration.method || "GET").toUpperCase();

  const headers: Record<string, string> = { "Content-Type": "application/json" };

  // Apply stored headers
  if (integration.headers && typeof integration.headers === "object") {
    for (const [k, v] of Object.entries(integration.headers as Record<string, string>)) {
      headers[k] = interpolateVariables(v, variables);
    }
  }

  // Apply auth
  const authType = integration.authType || "none";
  const authConfig = (integration.authConfig || {}) as Record<string, any>;
  if (authType === "api_key") {
    const keyIn = authConfig.keyIn || "header";
    const keyName = authConfig.keyName || "X-API-Key";
    const keyValue = authConfig.keyValue || "";
    if (keyIn === "header") headers[keyName] = keyValue;
    // query params appended below if needed
  } else if (authType === "bearer") {
    headers["Authorization"] = `Bearer ${authConfig.token || ""}`;
  }

  const requestPayload = overridePayload || {};

  const requestInfo = { url, method, headers: maskSecrets(headers), payload: requestPayload };

  try {
    const fetchOptions: RequestInit = { method, headers };
    if (!["GET", "HEAD"].includes(method)) {
      fetchOptions.body = JSON.stringify(requestPayload);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    fetchOptions.signal = controller.signal;

    const response = await fetch(url, fetchOptions);
    clearTimeout(timeout);
    const executionTimeMs = Date.now() - startTime;

    let body: any;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      body = await response.json();
    } else {
      body = { _raw: await response.text() };
    }

    return {
      request: requestInfo,
      response: { status: response.status, body, error: response.ok ? "" : `HTTP ${response.status}` },
      execution_time_ms: executionTimeMs,
    };
  } catch (err: any) {
    return {
      request: requestInfo,
      response: { status: 0, body: {}, error: err.message || "Request failed" },
      execution_time_ms: Date.now() - startTime,
    };
  }
}

// ─── Data Analytics helpers ───────────────────────────────────────────────────

/**
 * Fetch up to `limit` rows from a source table, dispatching on the repo's dbType.
 * Returns plain JS objects.
 */
async function fetchSourceTableRows(repo: any, tableName: string, limit = 50000): Promise<Record<string, any>[]> {
  const cfg = (repo.connectionConfig || {}) as Record<string, any>;
  const dbType = (repo.dbType || "postgresql").toLowerCase();

  if (dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server") {
    if (cfg.relayToken) registerToken(repo.id, cfg.relayToken);
    return queryMsSqlDb(cfg, `SELECT TOP ${limit} * FROM [${tableName}]`, repo.id);
  }
  if (dbType === "mysql") {
    // mysql2 is already imported elsewhere; reuse the pattern
    const mysql = (await import("mysql2/promise")) as any;
    const conn = await mysql.createConnection({
      host: cfg.host, port: cfg.port ? Number(cfg.port) : 3306,
      database: cfg.database, user: cfg.user, password: cfg.password,
      connectTimeout: 15000,
    });
    try {
      const [rows] = await conn.execute(`SELECT * FROM \`${tableName}\` LIMIT ${limit}`);
      return rows as Record<string, any>[];
    } finally { await conn.end(); }
  }
  if (dbType === "mongodb") {
    const uri = buildMongoUri(cfg);
    const client = await makeMongoClient(uri);
    await client.connect();
    try {
      const docs = await client.db(cfg.database).collection(tableName).find({}).limit(limit).toArray();
      return docs.map(d => { const { _id, ...rest } = d; return rest; });
    } finally { await client.close(); }
  }
  // Default: PostgreSQL
  return queryExternalDb(cfg, `SELECT * FROM "${tableName}" LIMIT ${limit}`);
}

interface MongoDeployResult {
  tablesCreated: number;
  tablesSynced: number;
  tablesSkipped: number;
  errors: string[];
}

/**
 * Deploy a data lake to a MongoDB destination:
 *   1. Create collections (idempotent)
 *   2. Rebuild indexes on inserted_at and source_system
 *   3. Load data from source repos
 * Returns a result object with per-table stats and any errors (never throws on
 * source-connectivity failures — errors are collected and returned).
 */
async function deployToMongoDB(
  destCfg: Record<string, any>,
  repos: any[],
  tableMapping: Array<{ sourceTable: string; destinationTable: string; columns: string[] }>,
): Promise<MongoDeployResult> {
  const { MongoClient } = await import("mongodb");
  const uri = buildMongoUri(destCfg);
  const client = await makeMongoClient(uri);
  await client.connect();

  const result: MongoDeployResult = { tablesCreated: 0, tablesSynced: 0, tablesSkipped: 0, errors: [] };

  try {
    const dbName = destCfg.database;
    if (!dbName) throw new Error("MongoDB destination requires a database name. Edit the lake and set the Database field.");
    const db = client.db(dbName);

    // Build a lookup: sourceTable → repo (first repo that has it wins)
    const tableRepoMap: Record<string, any> = {};
    for (const repo of repos) {
      const cfg = (repo.connectionConfig || {}) as Record<string, any>;
      const dbType = (repo.dbType || "postgresql").toLowerCase();
      try {
        let tables: string[] = [];
        if (dbType === "mssql" || dbType === "sqlserver") {
          if (cfg.relayToken) registerToken(repo.id, cfg.relayToken);
          const rows = await queryMsSqlDb(cfg, `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA NOT IN ('sys','INFORMATION_SCHEMA')`, repo.id);
          tables = rows.map((r: any) => r.TABLE_NAME || r.table_name);
        } else if (dbType === "mongodb") {
          const src = await makeMongoClient(buildMongoUri(cfg), 10000);
          await src.connect();
          try { tables = (await src.db(cfg.database).listCollections().toArray()).map(c => c.name); }
          finally { await src.close(); }
        } else {
          const rows = await queryExternalDb(cfg, `SELECT table_name FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')`);
          tables = rows.map((r: any) => r.table_name);
        }
        for (const t of tables) tableRepoMap[t] = repo;
      } catch (e: any) {
        // Record the error with enough detail for the user to act on it
        const msg = e?.message || String(e);
        result.errors.push(`Source repo "${repo.name || repo.id}" (${(repo.dbType || "postgresql").toUpperCase()}) unreachable: ${msg}`);
      }
    }

    // Deduplicate mappings by destinationTable (generate-ddl may produce duplicates if called twice)
    const seenColl = new Set<string>();
    const dedupedMapping = tableMapping.filter(m => {
      if (seenColl.has(m.destinationTable)) return false;
      seenColl.add(m.destinationTable);
      return true;
    });

    for (const mapping of dedupedMapping) {
      const { sourceTable, destinationTable } = mapping;
      const collName = destinationTable;

      // Create collection (no-op if already exists)
      try { await db.createCollection(collName); result.tablesCreated++; } catch { /* exists — fine */ }

      // Ensure standard indexes
      const coll = db.collection(collName);
      await coll.createIndex({ inserted_at: -1 }, { background: true }).catch(() => {});
      await coll.createIndex({ source_system: 1 }, { background: true }).catch(() => {});

      // Fetch & insert source rows
      const repo = tableRepoMap[sourceTable];
      if (!repo) {
        result.tablesSkipped++;
        continue;
      }

      const rows = await fetchSourceTableRows(repo, sourceTable, 50000);
      if (rows.length === 0) { result.tablesSkipped++; continue; }

      // Truncate before insert so re-deploy / retry doesn't create duplicates
      await coll.deleteMany({}).catch(() => {});

      const now = new Date();
      const repoName = repo.name || repo.id;
      const docs = rows.map(r => ({
        ...r,
        inserted_at: now,
        source_system: repoName,
      }));

      const BATCH = 1000;
      for (let i = 0; i < docs.length; i += BATCH) {
        await coll.insertMany(docs.slice(i, i + BATCH), { ordered: false }).catch(() => {});
      }
      result.tablesSynced++;
      console.log(`[deployToMongoDB] ${collName}: inserted ${docs.length} documents`);
    }
  } finally {
    await client.close();
  }

  return result;
}

// ── Exported: run a full data sync for a lake (used by scheduler) ─────────
export async function runDataLakeSync(lakeId: string): Promise<{ success: boolean; message: string; tablesCreated: number; tablesSynced: number; tablesSkipped: number; errors: string[] }> {
  const lake = await storage.getDataLake(lakeId);
  if (!lake) return { success: false, message: "Lake not found", tablesCreated: 0, tablesSynced: 0, tablesSkipped: 0, errors: ["Lake not found"] };

  const dbType = ((lake as any).destinationDbType || "postgresql").toLowerCase();
  const cfg = ((lake as any).destinationConfig as Record<string, any>) || {};
  const repoIds: string[] = ((lake as any).repositoryIds as string[] | null)?.length
    ? (lake as any).repositoryIds as string[]
    : [lake.repositoryId];
  const repos = (await Promise.all(repoIds.filter(Boolean).map(id => storage.getDataRepository(id)))).filter(Boolean) as any[];
  const tableMapping = ((lake as any).tableMapping as Array<{ sourceTable: string; destinationTable: string; columns: string[] }>) || [];

  const isMongo = dbType === "mongodb";
  const isMssql = dbType === "mssql" || dbType === "sqlserver" || dbType === "sql_server";

  try {
    let result: { tablesCreated: number; tablesSynced: number; tablesSkipped: number; errors: string[] };
    if (isMongo) {
      result = await deployToMongoDB(cfg, repos, tableMapping);
    } else if (isMssql) {
      result = await deployToMssql(cfg, repos, tableMapping, "full");
      // Persist actual destination columns back to the lake's tableMapping so the
      // schema context is accurate for future AI queries (no more invented column names)
      const actualCols = (result as any).actualColumns as Record<string, string[]> | undefined;
      if (actualCols && Object.keys(actualCols).length > 0) {
        const updatedMapping = tableMapping.map((m) => ({
          ...m,
          columns: actualCols[m.destinationTable]?.length ? actualCols[m.destinationTable] : m.columns,
        }));
        await storage.updateDataLake(lakeId, { tableMapping: updatedMapping });
      }
    } else {
      return { success: false, message: `Scheduled sync not yet supported for "${dbType}" destinations`, tablesCreated: 0, tablesSynced: 0, tablesSkipped: 0, errors: [`Unsupported destination type: ${dbType}`] };
    }
    const success = result.errors.length === 0;
    const message = success
      ? `Sync complete — ${result.tablesSynced} table(s) loaded`
      : `Sync finished with ${result.errors.length} error(s). ${result.tablesSynced} loaded, ${result.tablesSkipped} skipped`;
    await storage.updateDataLake(lakeId, {
      errorMessage: success ? null : result.errors.join("\n"),
      status: success ? "active" : "error",
    });
    return { success, message, ...result };
  } catch (err: any) {
    const msg = err?.message || String(err);
    await storage.updateDataLake(lakeId, { errorMessage: msg, status: "error" });
    return { success: false, message: msg, tablesCreated: 0, tablesSynced: 0, tablesSkipped: 0, errors: [msg] };
  }
}

// ── MSSQL destination sync ──────────────────────────────────────────────────
async function deployToMssql(
  destCfg: Record<string, any>,
  repos: any[],
  tableMapping: Array<{
    sourceTable: string;
    destinationTable: string;
    columns: string[];
    columnAliases?: Record<string, string>; // srcColName → destColName
    naturalKey?: string; // dest column name used as MERGE/upsert key
  }>,
  syncMode: "full" | "incremental" = "incremental",
): Promise<{ tablesCreated: number; tablesSynced: number; tablesSkipped: number; errors: string[] }> {
  const mssqlMod = await import("mssql");
  const mssql = (mssqlMod as any).default ?? mssqlMod;
  const { server, port } = parseMssqlHost(destCfg.host || destCfg.server || "localhost", destCfg.port);

  // Find a source repo whose relay can be reused for the destination
  // (common when source and destination are the same Azure SQL server)
  let destRelayRepoId: string | undefined;
  if (destCfg.relayToken) {
    // destination_config explicitly carries a relay token — register it
    const tmpId = `dest_${server}`;
    registerToken(tmpId, destCfg.relayToken);
    destRelayRepoId = tmpId;
  } else {
    // Automatically reuse source relay when destination host matches a relay-enabled source
    for (const repo of repos) {
      const repoCfg = (repo.connectionConfig || {}) as Record<string, any>;
      if (!repoCfg.relayToken) continue;
      const { server: repoServer } = parseMssqlHost(repoCfg.host || repoCfg.server || "", repoCfg.port);
      if (repoServer.toLowerCase() === server.toLowerCase()) {
        if (repoCfg.relayToken) registerToken(repo.id, repoCfg.relayToken);
        destRelayRepoId = repo.id;
        break;
      }
    }
  }

  const destPoolCfg: Record<string, any> = {
    server, port,
    database: destCfg.database,
    user: destCfg.user,
    password: destCfg.password,
    options: { encrypt: destCfg.ssl ?? true, trustServerCertificate: destCfg.ssl == null ? true : !destCfg.ssl, enableArithAbort: true },
    connectionTimeout: 20000,
    requestTimeout: 120000,
  };
  if (destRelayRepoId && isRelayActive(destRelayRepoId)) {
    destPoolCfg.options.connector = async () => openRelaySocket(destRelayRepoId!, server, port);
    console.log(`[deployToMssql] routing destination via Local Connector → ${server}:${port}`);
  }

  const destPool = new mssql.ConnectionPool(destPoolCfg as any);
  await destPool.connect();

  const result: { tablesCreated: number; tablesSynced: number; tablesSkipped: number; errors: string[]; actualColumns: Record<string, string[]> } =
    { tablesCreated: 0, tablesSynced: 0, tablesSkipped: 0, errors: [], actualColumns: {} };

  try {
    const destTablesRes = await destPool.request().query(
      `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE'`
    );
    // Case-insensitive map: lowercase → actual case on server (SQL Server names are case-preserving but often searched case-insensitively)
    const destTableCiMap = new Map<string, string>(
      (destTablesRes.recordset as any[]).map((r: any) => [r.TABLE_NAME.toLowerCase(), r.TABLE_NAME as string])
    );

    // Returns { name, dataType } for all non-IDENTITY columns
    async function getDestColumnsMeta(tableName: string): Promise<Array<{ name: string; dataType: string }>> {
      const colRes = await destPool.request().query(`
        SELECT c.COLUMN_NAME, c.DATA_TYPE
        FROM INFORMATION_SCHEMA.COLUMNS c
        LEFT JOIN (
          SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_NAME = '${tableName}'
            AND COLUMNPROPERTY(OBJECT_ID('${tableName}'), COLUMN_NAME, 'IsIdentity') = 1
        ) id ON c.COLUMN_NAME = id.COLUMN_NAME
        WHERE c.TABLE_NAME = '${tableName}' AND id.COLUMN_NAME IS NULL
        ORDER BY c.ORDINAL_POSITION
      `);
      return (colRes.recordset as any[]).map((r: any) => ({ name: r.COLUMN_NAME, dataType: (r.DATA_TYPE || "").toLowerCase() }));
    }

    // Coerce a source value to be compatible with the destination SQL data type
    function coerceForSqlType(val: any, dataType: string): any {
      if (val === null || val === undefined) return null;
      const dt = dataType.toLowerCase();
      const isInt = ["int", "bigint", "smallint", "tinyint", "bit"].includes(dt);
      const isDate = ["date", "datetime", "datetime2", "smalldatetime", "datetimeoffset"].includes(dt);
      const isNum = ["decimal", "numeric", "float", "real", "money", "smallmoney"].includes(dt);

      if (isInt) {
        if (typeof val === "number") return val;
        if (typeof val === "boolean") return val ? 1 : 0;
        const n = parseInt(String(val), 10);
        return isNaN(n) ? null : n;
      }
      if (isNum) {
        if (typeof val === "number") return val;
        const n = parseFloat(String(val));
        return isNaN(n) ? null : n;
      }
      if (isDate) {
        if (val instanceof Date) return val;
        const d = new Date(String(val));
        return isNaN(d.getTime()) ? null : d;
      }
      // For string-like types, convert to string
      if (["nvarchar", "varchar", "nchar", "char", "text", "ntext"].includes(dt)) {
        if (typeof val === "object") return JSON.stringify(val);
        return String(val);
      }
      return val;
    }

    // Track which destination tables have already been truncated this sync run
    // so we TRUNCATE once per destination even when multiple mapping entries share the same dest.
    const truncatedDestTables = new Set<string>();

    for (const mapping of tableMapping) {
      const { sourceTable, destinationTable } = mapping;
      const columnAliases = (mapping.columnAliases as Record<string, string>) || {};
      const naturalKey = mapping.naturalKey;

      // Resolve the actual server-side table name (case-insensitive lookup)
      const resolvedDestTable = destTableCiMap.get(destinationTable.toLowerCase());
      if (!resolvedDestTable) { result.tablesSkipped++; continue; }

      const destColsMeta = await getDestColumnsMeta(resolvedDestTable);
      if (destColsMeta.length === 0) { result.tablesSkipped++; continue; }
      const destCols = destColsMeta.map(m => m.name);
      // Record the actual destination column list so callers can persist it to the lake config
      result.actualColumns[destinationTable] = destCols;
      const destTypeMap = new Map<string, string>(destColsMeta.map(m => [m.name, m.dataType]));

      const now = new Date();
      const repoName = repos[0]?.name || "source";
      const doMerge = !!naturalKey && destCols.includes(naturalKey);

      // Build reverse alias map: destColName → srcColName
      const destToSrc = new Map<string, string>();
      for (const [srcCol, destCol] of Object.entries(columnAliases)) {
        destToSrc.set(destCol, srcCol);
      }

      // For single-table mappings the sourceTable field may be a comma-joined list of multiple
      // source tables. Each is processed independently so column matching is per-source-schema.
      const sourceTables = sourceTable.split(",").map(t => t.trim()).filter(Boolean);

      // ── Pre-flight: verify at least one source is reachable BEFORE touching dest ──
      // This prevents TRUNCATE from wiping the destination when the source is temporarily
      // unavailable (e.g. relay timeout, network glitch), which would leave the dest empty.
      if (syncMode === "full" && !doMerge && !truncatedDestTables.has(resolvedDestTable)) {
        let anySourceReachable = false;
        for (const srcTbl of sourceTables) {
          if (anySourceReachable) break;
          for (const repo of repos) {
            try {
              const repoCfg = (repo.connectionConfig || {}) as Record<string, any>;
              const repoDbType = (repo.dbType || "postgresql").toLowerCase();
              if (repoDbType === "mssql" || repoDbType === "sqlserver") {
                if (repoCfg.relayToken) registerToken(repo.id, repoCfg.relayToken);
                await queryMsSqlDb(repoCfg, `SELECT TOP 1 1 AS _probe FROM [${srcTbl}]`, repo.id);
              } else {
                await queryExternalDb(repoCfg, `SELECT 1 AS _probe FROM "${srcTbl}" LIMIT 1`);
              }
              anySourceReachable = true;
              break;
            } catch (_) { /* probe failed for this repo — try next */ }
          }
        }
        if (!anySourceReachable) {
          console.warn(`[deployToMssql] Pre-flight: all sources unreachable for "${destinationTable}" — TRUNCATE skipped, destination preserved`);
          result.tablesSkipped += sourceTables.length;
          continue;
        }
      }

      // Full sync: truncate destination table before inserting fresh data (once per dest)
      // Only reached after the pre-flight probe confirms at least one source is reachable.
      if (syncMode === "full" && !doMerge && !truncatedDestTables.has(resolvedDestTable)) {
        try {
          await destPool.request().query(`TRUNCATE TABLE [${resolvedDestTable}]`);
          truncatedDestTables.add(resolvedDestTable);
          console.log(`[deployToMssql] TRUNCATED ${resolvedDestTable} (full sync)`);
        } catch (_) { /* ignore — table may be empty or have FK constraints */ }
      }

      // Before MERGE: purge any rows where naturalKey is NULL
      if (doMerge) {
        try {
          await destPool.request().query(`DELETE FROM [${resolvedDestTable}] WHERE [${naturalKey}] IS NULL`);
        } catch (_) { /* ignore */ }
      }
      let totalUpserted = 0;
      let anySourceFound = false;
      const BATCH = 50;
      const safeCol = (c: string) => c.replace(/[^a-zA-Z0-9]/g, "_");

      for (const srcTbl of sourceTables) {
        let sourceRows: Record<string, any>[] = [];
        let sourceFound = false;
        for (const repo of repos) {
          try {
            const cfg = (repo.connectionConfig || {}) as Record<string, any>;
            const repoDbType = (repo.dbType || "postgresql").toLowerCase();
            if (repoDbType === "mssql" || repoDbType === "sqlserver") {
              if (cfg.relayToken) registerToken(repo.id, cfg.relayToken);
              sourceRows = await queryMsSqlDb(cfg, `SELECT TOP 50000 * FROM [${srcTbl}]`, repo.id);
            } else {
              sourceRows = await queryExternalDb(cfg, `SELECT * FROM "${srcTbl}" LIMIT 50000`);
            }
            sourceFound = true;
            break;
          } catch (e: any) {
            // Log only if it's not a "table doesn't exist" style error to reduce noise
            const msg: string = (e?.message || "").toLowerCase();
            if (!msg.includes("invalid object name") && !msg.includes("does not exist")) {
              console.warn(`[deployToMssql] source query failed for [${srcTbl}]:`, e?.message);
            }
          }
        }
        if (!sourceFound) {
          console.log(`[deployToMssql] source table [${srcTbl}] not found in any repo — skipping`);
          continue;
        }
        if (sourceRows.length === 0) {
          console.log(`[deployToMssql] source table [${srcTbl}] is empty — skipping`);
          continue;
        }
        anySourceFound = true;

        // Build source-column lookup per source table (case-insensitive)
        const srcColsByLower = new Map<string, string>();
        for (const c of Object.keys(sourceRows[0])) srcColsByLower.set(c.toLowerCase(), c);

        // Normalized lookup: strip underscores/hyphens and lowercase
        // e.g. "DateOfJoining" → "dateofjoining", "date_of_joining" → "dateofjoining"
        const normalizeCol = (s: string) => s.replace(/[_\-\s]/g, "").toLowerCase();
        const srcColsByNorm = new Map<string, string>(); // normalised → actual column name
        for (const [lower, actual] of srcColsByLower) {
          const norm = normalizeCol(lower);
          if (!srcColsByNorm.has(norm)) srcColsByNorm.set(norm, actual);
        }

        // Pair each dest column with its source column (alias first, then case-insensitive match)
        const colPairs: Array<{ destCol: string; srcCol: string }> = [];
        for (const destCol of destCols) {
          if (destToSrc.has(destCol)) {
            // Explicit alias wins
            const srcName = destToSrc.get(destCol)!;
            const actual = srcColsByLower.get(srcName.toLowerCase());
            if (actual) colPairs.push({ destCol, srcCol: actual });
          } else {
            // 1. Try direct case-insensitive match
            let actual = srcColsByLower.get(destCol.toLowerCase());
            if (!actual) {
              // 2. Strip medallion-layer prefix (bronze_/silver_/gold_) then retry
              //    e.g. "bronze_EmployeeCode" → "EmployeeCode"
              const withoutLayer = destCol.replace(/^(bronze|silver|gold)_/i, "");
              actual = srcColsByLower.get(withoutLayer.toLowerCase());
              if (!actual && withoutLayer !== destCol) {
                // 3. Also strip a leading 2–4 char table abbreviation left by naming convention
                //    e.g. "bronze_ZPEmployeeCode" → strip "bronze_" → "ZPEmployeeCode" → strip "ZP" → "EmployeeCode"
                const withoutAbbr = withoutLayer.replace(/^[A-Z]{2,4}(?=[A-Z])/i, "");
                actual = srcColsByLower.get(withoutAbbr.toLowerCase());
              }
            }
            if (!actual) {
              // 4. Underscore/hyphen-normalised match
              //    e.g. dest "date_of_joining" → "dateofjoining" matches source "DateOfJoining"
              //    Also applies after prefix/abbr stripping for compound names
              const withoutLayer = destCol.replace(/^(bronze|silver|gold)_/i, "");
              const withoutAbbr = withoutLayer.replace(/^[A-Z]{2,4}(?=[A-Z])/i, "");
              for (const candidate of [destCol, withoutLayer, withoutAbbr]) {
                actual = srcColsByNorm.get(normalizeCol(candidate));
                if (actual) break;
              }
            }
            if (actual) colPairs.push({ destCol, srcCol: actual });
          }
        }
        // Append metadata columns — support both _ingested_at / inserted_at naming conventions
        if (destCols.includes("_ingested_at")) colPairs.push({ destCol: "_ingested_at", srcCol: "__inserted_at__" });
        if (destCols.includes("inserted_at")) colPairs.push({ destCol: "inserted_at", srcCol: "__inserted_at__" });
        if (destCols.includes("_source_system")) colPairs.push({ destCol: "_source_system", srcCol: "__source_system__" });
        if (destCols.includes("source_system")) colPairs.push({ destCol: "source_system", srcCol: "__source_system__" });

        if (colPairs.length === 0) {
          console.warn(`[deployToMssql] ${resolvedDestTable} ← ${srcTbl}: no matching columns found — dest cols sample: [${destCols.slice(0, 5).join(", ")}], src cols sample: [${[...srcColsByLower.keys()].slice(0, 5).join(", ")}]`);
          continue; // no overlap between this source and dest — skip
        }
        console.log(`[deployToMssql] ${resolvedDestTable} ← ${srcTbl}: matched ${colPairs.length}/${destCols.length} columns`);

        // ── Schema evolution ────────────────────────────────────────────────
        // Find source columns that have no matching dest column (new attributes
        // added to the semantic layer after the table was originally deployed).
        // For each one: infer an SQL type, ALTER TABLE to add the column, then
        // include it in the colPairs so this sync already writes the data.
        {
          // Detect the naming prefix used by existing dest cols (e.g. "bronze_")
          const prefixCounts = new Map<string, number>();
          for (const dc of destCols) {
            const m = dc.match(/^(bronze|silver|gold)_/i);
            const p = m ? m[1].toLowerCase() + "_" : "";
            prefixCounts.set(p, (prefixCounts.get(p) || 0) + 1);
          }
          let destPrefix = "";
          let maxPfx = 0;
          for (const [p, cnt] of prefixCounts) { if (cnt > maxPfx) { maxPfx = cnt; destPrefix = p; } }

          // Helper: infer an appropriate SQL Server column type from a JS value
          function inferSqlType(val: any): string {
            if (val instanceof Date) return "DATETIME2(0)";
            if (typeof val === "boolean") return "BIT";
            if (typeof val === "number") return Number.isInteger(val) ? "INT" : "FLOAT";
            const s = String(val);
            if (/^\d{4}-\d{2}-\d{2}(T|\s|$)/.test(s)) return "DATETIME2(0)";
            return s.length > 500 ? "NVARCHAR(MAX)" : "NVARCHAR(500)";
          }

          const alreadyMappedSrc = new Set(colPairs.map(p => p.srcCol.toLowerCase()));
          const destColsLower = new Set(destCols.map(c => c.toLowerCase()));

          for (const [srcLower, srcCol] of srcColsByLower) {
            if (srcCol.startsWith("__")) continue; // skip internal sentinels
            if (alreadyMappedSrc.has(srcLower)) continue; // already handled
            const newDestCol = destPrefix ? `${destPrefix}${srcCol}` : srcCol;
            if (destColsLower.has(newDestCol.toLowerCase())) continue; // col exists, skip
            // Infer type from first non-null sample value
            const sample = sourceRows.find(r => r[srcCol] != null)?.[srcCol];
            if (sample === undefined) continue; // all nulls — skip (no type info)
            const sqlType = inferSqlType(sample);
            try {
              await destPool.request().query(
                `ALTER TABLE [${resolvedDestTable}] ADD [${newDestCol}] ${sqlType} NULL`
              );
              destCols.push(newDestCol);
              destTypeMap.set(newDestCol, sqlType.split("(")[0].toLowerCase());
              destColsLower.add(newDestCol.toLowerCase());
              colPairs.push({ destCol: newDestCol, srcCol });
              console.log(`[deployToMssql] schema evolution: +[${newDestCol}] ${sqlType} to [${resolvedDestTable}]`);
            } catch (altErr: any) {
              // Column may already exist (race / retry) — ignore that specific error
              const em = (altErr?.message || "").toLowerCase();
              if (!em.includes("already") && !em.includes("column names in each table must be unique")) {
                console.warn(`[deployToMssql] schema evolution skipped [${newDestCol}]:`, altErr?.message);
              }
            }
          }
        }

        let upserted = 0;
        for (let i = 0; i < sourceRows.length; i += BATCH) {
          const batch = sourceRows.slice(i, i + BATCH);
          const req = destPool.request();

          if (doMerge) {
            const valueRows: string[] = [];
            batch.forEach((row, rowIdx) => {
              const ph: string[] = [];
              colPairs.forEach(({ destCol, srcCol }) => {
                const pn = `p${i + rowIdx}_${safeCol(destCol)}`;
                let val: any;
                if (srcCol === "__inserted_at__") val = now;
                else if (srcCol === "__source_system__") val = repoName;
                else val = row[srcCol] ?? null;
                val = coerceForSqlType(val, destTypeMap.get(destCol) || "");
                req.input(pn, val);
                ph.push(`@${pn}`);
              });
              valueRows.push(`(${ph.join(",")})`);
            });
            const sCols = colPairs.map(p => `[${p.destCol}]`).join(",");
            const updatePairs = colPairs.filter(p => p.destCol !== naturalKey).map(p => `T.[${p.destCol}]=S.[${p.destCol}]`).join(",");
            const insCols = colPairs.map(p => `[${p.destCol}]`).join(",");
            const insVals = colPairs.map(p => `S.[${p.destCol}]`).join(",");
            const sql = `MERGE INTO [${resolvedDestTable}] WITH (HOLDLOCK) AS T USING (VALUES ${valueRows.join(",")}) AS S(${sCols}) ON T.[${naturalKey}]=S.[${naturalKey}] WHEN MATCHED THEN UPDATE SET ${updatePairs} WHEN NOT MATCHED BY TARGET THEN INSERT(${insCols}) VALUES(${insVals});`;
            try { await req.query(sql); upserted += batch.length; } catch (e: any) { result.errors.push(`[${resolvedDestTable}/${srcTbl}] merge error: ${e?.message}`); }
          } else {
            const rows: string[] = [];
            batch.forEach((row, rowIdx) => {
              const ph: string[] = [];
              colPairs.forEach(({ destCol, srcCol }) => {
                const pn = `p${i + rowIdx}_${safeCol(destCol)}`;
                let val: any;
                if (srcCol === "__inserted_at__") val = now;
                else if (srcCol === "__source_system__") val = repoName;
                else val = row[srcCol] ?? null;
                val = coerceForSqlType(val, destTypeMap.get(destCol) || "");
                req.input(pn, val);
                ph.push(`@${pn}`);
              });
              rows.push(`(${ph.join(",")})`);
            });
            const insCols = colPairs.map(p => `[${p.destCol}]`).join(",");
            const sql = `INSERT INTO [${resolvedDestTable}] (${insCols}) VALUES ${rows.join(",")}`;
            try { await req.query(sql); upserted += batch.length; } catch (e: any) { result.errors.push(`[${resolvedDestTable}/${srcTbl}] insert error: ${e?.message}`); }
          }
        }
        totalUpserted += upserted;
        if (upserted > 0) console.log(`[deployToMssql] ${resolvedDestTable} ← ${srcTbl}: ${doMerge ? "merged" : "inserted"} ${upserted} rows`);
      }

      if (totalUpserted > 0) {
        result.tablesSynced++;
      } else if (!anySourceFound) {
        result.tablesSkipped++;
      } else {
        result.tablesSkipped++;
      }
    }
  } finally {
    await destPool.close().catch(() => {});
  }

  return result;
}

// ── DDL validation layer ──────────────────────────────────────────────────────
// Static analysis that runs BEFORE any database connection is attempted.
// Returns auto-corrected script, structured errors, and warnings.
interface DdlValidationResult {
  valid: boolean;
  script: string;           // auto-corrected script (use this for execution)
  errors: string[];         // blocking issues — must be 0 to proceed
  warnings: string[];       // non-blocking notes surfaced to the user
}

function validateDdlScript(rawDdl: string, dbType: string): DdlValidationResult {
  const errors: string[]   = [];
  const warnings: string[] = [];

  // ── Auto-fixes applied before analysis ──────────────────────────────────────
  let script = (rawDdl || "").trim();

  // Strip markdown code fences the AI sometimes wraps output in
  script = script.replace(/^```[\w]*\r?\n?/m, "").replace(/```\s*$/m, "").trim();

  // Normalise line endings
  script = script.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // Remove leading/trailing whitespace per line (preserves indentation structure)
  script = script.split("\n").map(l => l.trimEnd()).join("\n");

  // ── Empty check ─────────────────────────────────────────────────────────────
  if (!script) {
    return { valid: false, script, errors: ["DDL script is empty. Click the wand icon to regenerate it."], warnings };
  }

  const db     = (dbType || "postgresql").toLowerCase();
  const isMssql = db === "mssql" || db === "sqlserver" || db === "sql_server";
  const isPg    = db === "postgresql" || db === "postgres";
  const isMongo = db === "mongodb";

  // MongoDB DDL is JSON/JS — skip SQL validation
  if (isMongo) return { valid: true, script, errors, warnings };

  // Must contain at least one CREATE TABLE
  if (!/CREATE\s+TABLE/i.test(script)) {
    errors.push("The DDL contains no CREATE TABLE statement. Regenerate the DDL.");
  }

  // ── MSSQL / T-SQL validations ────────────────────────────────────────────────
  if (isMssql) {
    const pgForbidden: Array<{ re: RegExp; msg: string }> = [
      { re: /\bTIMESTAMPTZ\b/i,               msg: "TIMESTAMPTZ is PostgreSQL syntax — use DATETIME2 for SQL Server." },
      { re: /TIMESTAMP\s+WITH\s+TIME\s+ZONE/i, msg: "TIMESTAMP WITH TIME ZONE is PostgreSQL syntax — use DATETIME2 for SQL Server." },
      { re: /\bBOOLEAN\b/i,                    msg: "BOOLEAN is PostgreSQL syntax — use BIT for SQL Server." },
      { re: /\bSERIAL\b/i,                     msg: "SERIAL is PostgreSQL syntax — use INT IDENTITY(1,1) for SQL Server." },
      { re: /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS/i, msg: "CREATE TABLE IF NOT EXISTS is PostgreSQL syntax — wrap the CREATE TABLE in IF OBJECT_ID(N'dbo.table','U') IS NULL BEGIN … END for SQL Server." },
      { re: /\bNOW\s*\(\)/i,                   msg: "NOW() is PostgreSQL syntax — use GETUTCDATE() or SYSDATETIME() for SQL Server." },
      { re: /\bGENERATED\s+ALWAYS\s+AS\s+IDENTITY/i, msg: "GENERATED ALWAYS AS IDENTITY is PostgreSQL syntax — use IDENTITY(1,1) for SQL Server." },
      { re: /\bCREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\b/i, msg: "CREATE INDEX IF NOT EXISTS is PostgreSQL syntax — omit IF NOT EXISTS for SQL Server." },
      { re: /\bTEXT\s*(?:DEFAULT|NOT\s+NULL|NULL|,|\))/i, msg: "Plain TEXT columns may fail in SQL Server — use NVARCHAR(MAX) or NVARCHAR(255)." },
    ];
    for (const { re, msg } of pgForbidden) {
      if (re.test(script)) errors.push(msg);
    }

    // Every CREATE TABLE must be preceded by an IF OBJECT_ID guard within ~300 chars
    const createTblRx = /CREATE\s+TABLE\s+(?:dbo\.)?(\w+)/gi;
    let m: RegExpExecArray | null;
    const reportedBare = new Set<string>();
    while ((m = createTblRx.exec(script)) !== null) {
      const tbl  = m[1];
      const pre  = script.slice(Math.max(0, m.index - 300), m.index);
      const hasIfGuard = /IF\s+OBJECT_ID\s*\(/i.test(pre) || /IF\s+NOT\s+EXISTS\s*\(\s*SELECT/i.test(pre);
      if (!hasIfGuard && !reportedBare.has(tbl)) {
        reportedBare.add(tbl);
        errors.push(
          `CREATE TABLE ${tbl} is not guarded by IF OBJECT_ID — wrap it:\n` +
          `  IF OBJECT_ID(N'dbo.${tbl}', N'U') IS NULL\n  BEGIN\n    CREATE TABLE dbo.${tbl} (...); \n  END\n  GO`
        );
        if (reportedBare.size >= 3) { errors.push("… (additional unguarded tables omitted — regenerate DDL to fix all)"); break; }
      }
    }

    // GO separator check (warning only — executor handles both)
    if (!/^\s*GO\s*$/im.test(script)) {
      warnings.push("No GO batch separators found. Statements may fail if batched together — regenerate DDL for best results.");
    }

    // Truncation check — count IF OBJECT_ID guards vs their closing END...GO pairs.
    // Global BEGIN/END counts are unreliable (keywords appear in constraints, comments, etc.)
    // so we match the specific IF OBJECT_ID pattern used in the generated DDL.
    const guardCount  = (script.match(/IF\s+OBJECT_ID\s*\(/gi) || []).length;
    // END on its own line followed (possibly after whitespace) by GO on its own line
    const endGoCount  = (script.match(/^\s*END\s*;?\s*\n[\s\S]*?^\s*GO\s*$/gim) || []).length;
    if (guardCount > 0 && endGoCount < guardCount - 1) {
      // Allow off-by-one for the last block which may use a different termination pattern
      errors.push(
        `DDL appears truncated: ${guardCount} CREATE TABLE guard${guardCount !== 1 ? "s" : ""} found but only ${endGoCount} END/GO closer${endGoCount !== 1 ? "s" : ""}. ` +
        `This usually means the output was cut off at the token limit. Regenerate the DDL — the table count has been reduced to fit.`
      );
    } else {
      // Simpler fallback: last non-blank line should be GO for a complete MSSQL script
      const lastMeaningfulLine = script.split("\n").map(l => l.trim()).filter(l => l.length > 0).pop() ?? "";
      if (guardCount > 0 && lastMeaningfulLine.toUpperCase() !== "GO") {
        warnings.push("DDL may be incomplete — the script does not end with a GO separator. If deploy fails, regenerate the DDL.");
      }
    }
  }

  // ── PostgreSQL validations ───────────────────────────────────────────────────
  if (isPg) {
    const mssqlForbidden: Array<{ re: RegExp; msg: string }> = [
      { re: /\bNVARCHAR\b/i,                  msg: "NVARCHAR is SQL Server syntax — use TEXT or VARCHAR for PostgreSQL." },
      { re: /\bDATETIME2\b/i,                  msg: "DATETIME2 is SQL Server syntax — use TIMESTAMPTZ or TIMESTAMP WITH TIME ZONE for PostgreSQL." },
      { re: /\bGETUTCDATE\s*\(\)/i,            msg: "GETUTCDATE() is SQL Server syntax — use NOW() for PostgreSQL." },
      { re: /\bGETDATE\s*\(\)/i,               msg: "GETDATE() is SQL Server syntax — use NOW() for PostgreSQL." },
      { re: /\bIF\s+OBJECT_ID\s*\(/i,          msg: "IF OBJECT_ID is SQL Server syntax — use CREATE TABLE IF NOT EXISTS for PostgreSQL." },
      { re: /\bsys\.(tables|objects|columns)\b/i, msg: "sys.tables/sys.objects is SQL Server syntax — not available in PostgreSQL." },
      { re: /^\s*GO\s*$/im,                    msg: "GO is a SQL Server batch separator — remove it for PostgreSQL." },
      { re: /\bIDENTITY\s*\(\d+\s*,\s*\d+\)/i, msg: "IDENTITY(x,y) is SQL Server syntax — use SERIAL or GENERATED ALWAYS AS IDENTITY for PostgreSQL." },
      { re: /\bSELECT\s+TOP\s+\d+\b/i,        msg: "TOP N is SQL Server syntax — use LIMIT N for PostgreSQL." },
    ];
    for (const { re, msg } of mssqlForbidden) {
      if (re.test(script)) errors.push(msg);
    }

    // Paren balance check
    const open  = (script.match(/\(/g) || []).length;
    const close = (script.match(/\)/g) || []).length;
    if (open !== close) {
      errors.push(`Unbalanced parentheses (${open} open vs ${close} close). The DDL may be truncated — regenerate it.`);
    }
  }

  return { valid: errors.length === 0, script, errors, warnings };
}

// Execute DDL statements on a SQL Server destination (mssql/tedious)
async function executeMssqlDdl(cfg: Record<string, any>, ddlScript: string): Promise<void> {
  const mssqlMod = await import("mssql");
  const mssql = (mssqlMod as any).default ?? mssqlMod;
  const rawHost = cfg.host || cfg.server || "localhost";
  const { server, port } = parseMssqlHost(rawHost, cfg.port);
  const pool = new mssql.ConnectionPool({
    server,
    port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    options: {
      encrypt: cfg.ssl ?? true,
      trustServerCertificate: cfg.ssl == null ? true : !cfg.ssl,
      enableArithAbort: true,
    },
    connectionTimeout: 15000,
    requestTimeout: 60000,
  });
  await pool.connect();
  try {
    // T-SQL: split on GO batch separators (the AI is instructed to use GO, not semicolons).
    // Fall back to semicolon+newline split only if no GO separators are found.
    const hasGo = /^\s*GO\s*$/im.test(ddlScript);
    const batches: string[] = hasGo
      ? ddlScript.split(/^\s*GO\s*$/gim)
      : ddlScript.split(/;\s*(?:\n|$)/);
    const statements = batches
      .map((s: string) => s.trim())
      .filter((s: string) => s.length > 0 && !/^\s*GO\s*$/i.test(s));
    for (const stmt of statements) {
      try {
        await pool.request().query(stmt);
      } catch (stmtErr: any) {
        // Wrap per-statement errors with the offending SQL for easier debugging
        const preview = stmt.replace(/\s+/g, " ").slice(0, 200);
        throw new Error(`${stmtErr.message} | Statement: ${preview}`);
      }
    }
  } finally {
    await pool.close();
  }
}

async function queryExternalDb(connectionConfig: Record<string, any>, query: string, params: any[] = []): Promise<any[]> {
  const { Client } = await import("pg");
  const client = new Client({
    host: connectionConfig.host,
    port: connectionConfig.port ? Number(connectionConfig.port) : 5432,
    database: connectionConfig.database,
    user: connectionConfig.user,
    password: connectionConfig.password,
    ssl: connectionConfig.ssl ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 10000,
  });
  await client.connect();
  try {
    const result = await client.query(query, params);
    return result.rows;
  } finally {
    await client.end();
  }
}

// ─── MongoDB helpers ─────────────────────────────────────────────────────────

function buildMongoUri(cfg: Record<string, any>): string {
  const asUri = cfg.connectionString || cfg.host || "";
  // Full URI — use it directly
  if (asUri.startsWith("mongodb://") || asUri.startsWith("mongodb+srv://")) {
    return asUri;
  }
  // Detect common mistake: user pasted the scheme prefix into the Host field
  if (/^mongodb(\+srv)?:?$/i.test(asUri) || asUri.includes("mongodb+srv") || asUri.includes("mongodb://")) {
    throw new Error(
      "The Host field contains a URI prefix instead of a hostname. " +
      "Open the Connection tab, enable 'Use connection URI', and paste your full mongodb+srv:// or mongodb:// URI there."
    );
  }
  const user = cfg.user ? encodeURIComponent(cfg.user) : "";
  const pass = cfg.password ? encodeURIComponent(cfg.password) : "";
  const auth = user && pass ? `${user}:${pass}@` : user ? `${user}@` : "";
  const host = cfg.host || "localhost";
  const port = cfg.port ? `:${cfg.port}` : ":27017";
  const db = cfg.database || "";
  const ssl = cfg.ssl ? "?tls=true&tlsAllowInvalidCertificates=true" : "";
  return `mongodb://${auth}${host}${port}/${db}${ssl}`;
}

/**
 * Build a MongoClient with appropriate options.
 * For mongodb+srv:// (Atlas): don't set tls:true — it's already implied by the scheme.
 * For mongodb://: honour the cfg.ssl flag.
 */
async function makeMongoClient(uri: string, timeoutMs = 15000) {
  const { MongoClient } = await import("mongodb");
  const isSrv = uri.startsWith("mongodb+srv://");
  const opts: Record<string, any> = {
    serverSelectionTimeoutMS: timeoutMs,
    connectTimeoutMS: timeoutMs,
  };
  if (!isSrv) {
    // Only set explicit TLS for plain mongodb:// URIs
    opts.tls = uri.includes("tls=true") || uri.includes("ssl=true");
    opts.tlsAllowInvalidCertificates = true;
    opts.tlsAllowInvalidHostnames = true;
  }
  return new MongoClient(uri, opts);
}

async function testMongoConnection(cfg: Record<string, any>): Promise<{ database: string; version: string }> {
  const uri = buildMongoUri(cfg);
  const client = await makeMongoClient(uri, 10000);
  await client.connect();
  try {
    const admin = client.db("admin");
    const info = await admin.command({ buildInfo: 1 });
    const dbName = cfg.database || client.db().databaseName || "connected";
    return { database: dbName, version: info.version || "unknown" };
  } finally {
    await client.close();
  }
}

async function scanMongoSchema(cfg: Record<string, any>): Promise<any[]> {
  const { MongoClient } = await import("mongodb");
  const uri = buildMongoUri(cfg);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
  await client.connect();
  try {
    const dbName = cfg.database;
    if (!dbName) throw new Error("Database name is required for MongoDB schema scanning.");
    const db = client.db(dbName);
    const collections = await db.listCollections().toArray();
    const results: any[] = [];
    for (const col of collections) {
      const coll = db.collection(col.name);
      const count = await coll.estimatedDocumentCount();
      const samples = await coll.find({}).limit(20).toArray();
      const fieldTypes: Record<string, string> = {};
      for (const doc of samples) {
        for (const [key, val] of Object.entries(doc)) {
          if (!fieldTypes[key]) {
            if (val === null) fieldTypes[key] = "null";
            else if (Array.isArray(val)) fieldTypes[key] = "array";
            else if (val instanceof Date) fieldTypes[key] = "date";
            else if (typeof val === "object") fieldTypes[key] = "object";
            else fieldTypes[key] = typeof val;
          }
        }
      }
      const columns = Object.entries(fieldTypes).map(([name, type]) => ({
        name,
        type,
        nullable: true,
        isPrimaryKey: name === "_id",
        isForeignKey: false,
      }));
      results.push({ tableName: col.name, columns, rowEstimate: count });
    }
    return results;
  } finally {
    await client.close();
  }
}

// ─── MySQL helpers ────────────────────────────────────────────────────────────

async function queryMySqlDb(cfg: Record<string, any>, query: string): Promise<any[]> {
  const mysql2 = await import("mysql2/promise");
  const conn = await mysql2.createConnection({
    host: cfg.host || "localhost",
    port: cfg.port ? Number(cfg.port) : 3306,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.ssl ? { rejectUnauthorized: false } : undefined,
    connectTimeout: 10000,
  });
  try {
    const [rows] = await conn.execute(query);
    return rows as any[];
  } finally {
    await conn.end();
  }
}

async function scanMySqlSchema(cfg: Record<string, any>): Promise<any[]> {
  const dbName = cfg.database;
  if (!dbName) throw new Error("Database name is required for MySQL schema scanning.");
  const tablesRows = await queryMySqlDb(cfg, `
    SELECT TABLE_NAME AS table_name, TABLE_TYPE AS table_type, TABLE_SCHEMA AS table_schema,
           TABLE_ROWS AS row_estimate
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = '${dbName}'
    ORDER BY TABLE_NAME
  `);
  const columnsRows = await queryMySqlDb(cfg, `
    SELECT c.TABLE_NAME AS table_name, c.COLUMN_NAME AS column_name,
           c.DATA_TYPE AS data_type, c.IS_NULLABLE AS is_nullable,
           IF(c.COLUMN_KEY='PRI', 1, 0) AS is_primary_key,
           IF(c.COLUMN_KEY='MUL', 1, 0) AS is_foreign_key,
           NULL AS references
    FROM information_schema.COLUMNS c
    WHERE c.TABLE_SCHEMA = '${dbName}'
    ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION
  `);
  const tableColumns: Record<string, any[]> = {};
  for (const row of columnsRows) {
    if (!tableColumns[row.table_name]) tableColumns[row.table_name] = [];
    tableColumns[row.table_name].push({
      name: row.column_name,
      type: row.data_type,
      nullable: row.is_nullable === "YES",
      isPrimaryKey: Number(row.is_primary_key) === 1,
      isForeignKey: Number(row.is_foreign_key) === 1,
      references: row.references || undefined,
    });
  }
  return tablesRows.map((t: any) => ({
    tableName: t.table_name,
    tableType: t.table_type === "VIEW" ? "view" : "table",
    schemaName: t.table_schema,
    columns: tableColumns[t.table_name] || [],
    rowEstimate: Number(t.row_estimate) || 0,
  }));
}

// ─── MSSQL helpers ────────────────────────────────────────────────────────────

function parseMssqlHost(rawHost: string, rawPort: number | string | undefined): { server: string; port: number } {
  // Strip tcp: prefix (Azure SQL format: "tcp:hostname.database.windows.net,1433")
  let host = rawHost.replace(/^tcp:/i, "").trim();
  let port = rawPort ? Number(rawPort) : 1433;
  // Handle comma-separated port embedded in host: "hostname,1433"
  const commaIdx = host.lastIndexOf(",");
  if (commaIdx !== -1) {
    const embeddedPort = Number(host.slice(commaIdx + 1).trim());
    if (!isNaN(embeddedPort) && embeddedPort > 0) {
      port = embeddedPort;
    }
    host = host.slice(0, commaIdx).trim();
  }
  return { server: host, port };
}

/** Parse a SOCKS5 proxy URL: socks5://[user:pass@]host:port */
function parseSocksProxy(proxyUrl: string): { host: string; port: number; userId?: string; password?: string } | null {
  try {
    const url = new URL(proxyUrl);
    if (!url.protocol.startsWith("socks")) return null;
    return {
      host: url.hostname,
      port: Number(url.port) || 1080,
      userId: url.username || undefined,
      password: url.password || undefined,
    };
  } catch { return null; }
}

// ── Self-healing SQL helpers ─────────────────────────────────────────────────
// Strip a single bad column from a SELECT … FROM … query and return the fixed SQL.
// Returns null if the SQL structure can't be safely rewritten.
function stripBadColumn(sql: string, badColumn: string): string | null {
  // Match SELECT ... FROM — only works on simple projections
  const selMatch = sql.match(/^(SELECT\s+(?:TOP\s+\d+\s+)?)([\s\S]+?)\s+(FROM\s+[\s\S]+)$/i);
  if (!selMatch) return null;
  const prefix = selMatch[1];
  const colList = selMatch[2];
  const suffix = selMatch[3];
  // Split on commas (naively — good enough for AI-generated simple queries)
  const cols = colList.split(",").map((c) => c.trim());
  const filtered = cols.filter(
    (c) => !new RegExp(`\\[?${badColumn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]?`, "i").test(c)
  );
  if (filtered.length === cols.length) return null; // column not found — nothing changed
  if (filtered.length === 0) return null; // all columns removed — unsafe
  return `${prefix}${filtered.join(", ")} ${suffix}`;
}

// Build a SELECT TOP N * FROM [table] fallback, preserving WHERE if present
function buildStarFallback(sql: string, limit = 500): string | null {
  const fromMatch = sql.match(/FROM\s+\[?([\w\s]+?)\]?(?:\s|$)/i);
  if (!fromMatch) return null;
  const tableName = fromMatch[1].trim();
  const whereMatch = sql.match(/WHERE\s+([\s\S]+?)(?:\s+(?:GROUP|ORDER|HAVING|LIMIT|$))/i);
  const whereClause = whereMatch ? ` WHERE ${whereMatch[1].trim()}` : "";
  return `SELECT TOP ${limit} * FROM [${tableName}]${whereClause}`;
}

// ── Zero-result retry helpers ────────────────────────────────────────────────
// When a query returns 0 rows it is often because the AI guessed the wrong case
// for a status/category string value (e.g. 'Active' vs 'ACTIVE' vs 'active employee').
// Strategy: (1) wrap string equality conditions in UPPER(); (2) remove string
// equality conditions entirely so the date/numeric filters still apply.

function makeStringFiltersCaseInsensitive(sql: string): string {
  // Match bare: col = 'AlphaValue'  →  UPPER(col) = UPPER('AlphaValue')
  // Skip numeric strings, date-like strings, and already-wrapped UPPER() expressions
  const replaced = sql.replace(
    /\b([A-Za-z_]\w*)\s*=\s*'([A-Za-z][^']*)'/g,
    (_match, col, val) => `UPPER(${col}) = UPPER('${val}')`
  );
  return replaced;
}

function removeStringEqualityFilters(sql: string): string {
  let s = sql;

  // ── Pattern A: trailing AND conditions ────────────────────────────────────
  // Equality: ... AND UPPER(col) = UPPER('val')  |  col = 'AlphaVal'
  s = s.replace(/\s+AND\s+UPPER\s*\(\s*[A-Za-z_]\w*\s*\)\s*=\s*UPPER\s*\('[^']*'\)/gi, "");
  s = s.replace(/\s+AND\s+[A-Za-z_]\w*\s*=\s*'[A-Za-z][^']*'/gi, "");
  // LIKE: ... AND UPPER(col) LIKE '%val%'  |  col LIKE '%AlphaVal%'
  s = s.replace(/\s+AND\s+UPPER\s*\(\s*[A-Za-z_]\w*\s*\)\s+LIKE\s+'[^']*'/gi, "");
  s = s.replace(/\s+AND\s+[A-Za-z_]\w*\s+LIKE\s+'[A-Za-z%_][^']*'/gi, "");

  // ── Pattern B: FIRST WHERE condition followed by AND ─────────────────────
  // "WHERE UPPER(col) = UPPER('val') AND rest"  →  "WHERE rest"
  s = s.replace(/(\bWHERE\s+)UPPER\s*\(\s*[A-Za-z_]\w*\s*\)\s*=\s*UPPER\s*\('[^']*'\)\s+AND\s+/gi, "$1");
  s = s.replace(/(\bWHERE\s+)[A-Za-z_]\w*\s*=\s*'[A-Za-z][^']*'\s+AND\s+/gi, "$1");
  // "WHERE UPPER(col) LIKE '%val%' AND rest"  →  "WHERE rest"
  s = s.replace(/(\bWHERE\s+)UPPER\s*\(\s*[A-Za-z_]\w*\s*\)\s+LIKE\s+'[^']*'\s+AND\s+/gi, "$1");
  s = s.replace(/(\bWHERE\s+)[A-Za-z_]\w*\s+LIKE\s+'[A-Za-z%_][^']*'\s+AND\s+/gi, "$1");

  // ── Pattern C: ONLY WHERE condition (remove WHERE entirely) ───────────────
  s = s.replace(/\s+WHERE\s+UPPER\s*\(\s*[A-Za-z_]\w*\s*\)\s*=\s*UPPER\s*\('[^']*'\)\s*(?=ORDER|GROUP|HAVING|$)/gi, " ");
  s = s.replace(/\s+WHERE\s+[A-Za-z_]\w*\s*=\s*'[A-Za-z][^']*'\s*(?=ORDER|GROUP|HAVING|$)/gi, " ");
  s = s.replace(/\s+WHERE\s+UPPER\s*\(\s*[A-Za-z_]\w*\s*\)\s+LIKE\s+'[^']*'\s*(?=ORDER|GROUP|HAVING|$)/gi, " ");
  s = s.replace(/\s+WHERE\s+[A-Za-z_]\w*\s+LIKE\s+'[A-Za-z%_][^']*'\s*(?=ORDER|GROUP|HAVING|$)/gi, " ");

  return s.trim();
}

// Keywords that indicate an MSSQL type/conversion error caused by applying
// string functions (UPPER, LIKE) to non-string columns (e.g. int Status).
const MSSQL_TYPE_ERROR_PATTERNS = [
  "Argument data type",
  "invalid for argument",
  "type clash",
  "Error converting",
  "cannot be converted",
  "Conversion failed",
  "is not compatible with",
];

function isMssqlTypeError(err: any): boolean {
  const msg: string = err?.message || "";
  return MSSQL_TYPE_ERROR_PATTERNS.some((p) => msg.toLowerCase().includes(p.toLowerCase()));
}

// Wraps mssqlWithSelfHeal with automatic zero-result retry:
// 1. Run original SQL — if it throws a TYPE error (e.g. UPPER applied to int), treat as 0 rows
// 2. If 0 rows: retry with case-insensitive string filters (UPPER)
// 3. If still 0 rows: retry with string equality/LIKE filters stripped entirely
async function mssqlWithZeroResultRetry(cfg: Record<string, any>, sql: string, repoId?: string): Promise<any[]> {
  let rows: any[] = [];
  let originalError: any = null;

  try {
    rows = await mssqlWithSelfHeal(cfg, sql, repoId);
  } catch (err: any) {
    // Type errors (e.g. UPPER(intColumn)) are caused by wrong string filters.
    // Treat them like 0 rows and attempt relaxed retries below.
    // All other errors (firewall, auth, syntax) are rethrown immediately.
    if (!isMssqlTypeError(err)) throw err;
    originalError = err;
    rows = [];
  }

  if (rows.length > 0) return rows;

  // Attempt 2: case-insensitive string filters (wraps = in UPPER)
  const ciFql = makeStringFiltersCaseInsensitive(sql);
  if (ciFql !== sql) {
    try {
      const rows2 = await mssqlWithSelfHeal(cfg, ciFql, repoId);
      if (rows2.length > 0) return rows2;
    } catch { /* ignore — fall through to attempt 3 */ }
  }

  // Attempt 3: strip ALL string equality/LIKE conditions (keep date/numeric filters)
  const relaxedSql = removeStringEqualityFilters(ciFql !== sql ? ciFql : sql);
  if (relaxedSql !== sql && relaxedSql !== ciFql) {
    try {
      const rows3 = await mssqlWithSelfHeal(cfg, relaxedSql, repoId);
      if (rows3.length > 0) return rows3;
    } catch { /* ignore */ }
  }

  // If original threw a type error and all retries also returned 0, return empty
  // (don't rethrow the type error — the caller gets clean empty rows)
  return rows;
}

// Runs an MSSQL query, self-healing on "Invalid column name" errors via two fallback attempts.
// Never throws for schema/column errors — returns [] instead so the caller gets clean empty rows.
async function mssqlWithSelfHeal(cfg: Record<string, any>, sql: string, repoId?: string): Promise<any[]> {
  try {
    return await queryMsSqlDb(cfg, sql, repoId);
  } catch (err: any) {
    const msg: string = err?.message || "";
    const colMatch = msg.match(/Invalid column name '([^']+)'/i);
    if (!colMatch) throw err; // not a column error — rethrow (firewall, auth, etc.)

    const badCol = colMatch[1];

    // Attempt 2: strip the bad column from the SELECT list
    const healedSql = stripBadColumn(sql, badCol);
    if (healedSql) {
      try { return await queryMsSqlDb(cfg, healedSql, repoId); } catch (e2: any) {
        const msg2: string = e2?.message || "";
        if (!msg2.includes("Invalid column name")) throw e2;
        // Attempt 3: SELECT * fallback
      }
    }

    // Attempt 3: SELECT TOP N * FROM table
    const starSql = buildStarFallback(sql);
    if (starSql) {
      try { return await queryMsSqlDb(cfg, starSql, repoId); } catch { /* silent */ }
    }

    // All attempts failed for a schema/column reason — return empty gracefully
    return [];
  }
}

async function queryMsSqlDb(cfg: Record<string, any>, query: string, repoId?: string): Promise<any[]> {
  const { server, port } = parseMssqlHost(cfg.host || "localhost", cfg.port);

  const poolConfig: Record<string, any> = {
    server,
    port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    options: {
      encrypt: true,
      trustServerCertificate: true,
      enableArithAbort: true,
    },
    connectionTimeout: 20000,
    requestTimeout: 30000,
  };

  // Route through Local Connector (relay) when active — DB sees user's machine IP
  if (repoId && isRelayActive(repoId)) {
    poolConfig.options.connector = async () => openRelaySocket(repoId, server, port);
    console.log(`[mssql] routing via Local Connector for repo ${repoId} → ${server}:${port}`);
  }

  const pool = new mssqlLib.ConnectionPool(poolConfig as any);
  await pool.connect();
  try {
    const result = await pool.request().query(query);
    return result.recordset;
  } finally {
    try { await pool.close(); } catch (_) { /* ignore close errors */ }
  }
}
