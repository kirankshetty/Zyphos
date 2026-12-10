import { useState, useRef, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sparkles, Bot, GitBranch, FileText, CheckCircle2, Loader2,
  ChevronRight, Layers, Trash2, AlertTriangle, AppWindow, Users, BarChart3, Briefcase,
  Package, Hammer, Eye, Share2, XCircle, Plus, CalendarDays, ShoppingCart, Truck,
  HeartPulse, BookOpen, Clock, Settings, Globe, Zap, Pencil, Wand2, Headphones,
  ShieldCheck, MessageSquarePlus, RotateCcw, ExternalLink, ArrowRight,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { CustomApp, CustomPage } from "@shared/schema";
import { Link, useLocation } from "wouter";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { ModelSelector, getModelLabel } from "@/components/model-selector";
import { useAuth } from "@/lib/auth";

const ICON_MAP: Record<string, any> = {
  AppWindow, Users, BarChart3, Briefcase, Package, CalendarDays,
  ShoppingCart, Truck, HeartPulse, BookOpen, Clock, Settings,
  Globe, Zap, Bot, FileText, Layers, GitBranch, Sparkles,
};
const ICON_OPTIONS = [
  { value: "AppWindow", label: "App Window" }, { value: "Bot", label: "Bot / AI" },
  { value: "BarChart3", label: "Bar Chart" }, { value: "Briefcase", label: "Briefcase" },
  { value: "BookOpen", label: "Book" }, { value: "CalendarDays", label: "Calendar" },
  { value: "Clock", label: "Clock" }, { value: "FileText", label: "Document" },
  { value: "Globe", label: "Globe" }, { value: "GitBranch", label: "Workflow" },
  { value: "HeartPulse", label: "Health" }, { value: "Layers", label: "Layers" },
  { value: "Package", label: "Package" }, { value: "Settings", label: "Settings" },
  { value: "ShoppingCart", label: "Shopping" }, { value: "Sparkles", label: "Sparkles" },
  { value: "Truck", label: "Truck" }, { value: "Users", label: "Users" }, { value: "Zap", label: "Zap" },
];

function AppIcon({ icon, className = "h-5 w-5" }: { icon?: string | null; className?: string }) {
  const Comp = (icon && ICON_MAP[icon]) ? ICON_MAP[icon] : AppWindow;
  return <Comp className={className} />;
}

type Phase = "prompt" | "planning" | "plan" | "refining" | "building" | "done";
type StepStatus = "pending" | "running" | "done" | "error";
type BuildLogEntry = { step: string; status: StepStatus; detail?: string };

type AppPlan = {
  appName: string; slug: string; description: string; icon: string; originalPrompt?: string;
  agents: Array<{ name: string; description: string; systemPrompt: string; model: string }>;
  workflows: Array<{ name: string; description: string; agentNames: string[] }>;
  pages: Array<{ name: string; description: string }>;
};

const EXAMPLE_PROMPTS = [
  { label: "Leave management app with approval workflows, leave balance tracking, and team calendar", icon: CalendarDays, color: "text-blue-600 dark:text-blue-400" },
  { label: "Inventory management system with stock tracking, supplier orders, and low-stock alerts", icon: Package, color: "text-amber-600 dark:text-amber-400" },
  { label: "Customer support portal with ticket management, SLA tracking, and agent performance dashboard", icon: Headphones, color: "text-violet-600 dark:text-violet-400" },
  { label: "Project management tool with task tracking, team workload view, and milestone reporting", icon: BarChart3, color: "text-emerald-600 dark:text-emerald-400" },
];

async function consumeSSE(
  url: string, body: any,
  onStep: (event: BuildLogEntry) => void,
  onDone: (result: any) => void,
  onError: (message: string) => void,
) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "include",
    });
  } catch (e: any) {
    onError(e.message || "Network error");
    return;
  }
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: "Request failed" }));
    onError(err.message || "Build failed");
    return;
  }
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      if (!part.startsWith("data: ")) continue;
      try {
        const event = JSON.parse(part.slice(6));
        if (event.type === "step") onStep({ step: event.step, status: event.status, detail: event.detail });
        else if (event.type === "done") onDone(event.result);
        else if (event.type === "error") onError(event.message || "Build failed");
      } catch { /* ignore parse errors */ }
    }
  }
}

export default function AppBuilderPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();

  // Main build flow
  const [prompt, setPrompt] = useState("");
  const [phase, setPhase] = useState<Phase>("prompt");
  const [plan, setPlan] = useState<AppPlan | null>(null);
  const [buildLog, setBuildLog] = useState<BuildLogEntry[]>([]);
  const [buildResult, setBuildResult] = useState<any>(null);
  const [refinementText, setRefinementText] = useState("");
  const [refinementHistory, setRefinementHistory] = useState<string[]>([]);
  const buildLogRef = useRef<HTMLDivElement>(null);

  // Enhance dialog
  const [enhanceApp, setEnhanceApp] = useState<CustomApp | null>(null);
  const [enhancePrompt, setEnhancePrompt] = useState("");
  const [enhancePhase, setEnhancePhase] = useState<"prompt" | "planning" | "plan" | "building" | "done">("prompt");
  const [enhancePlan, setEnhancePlan] = useState<any>(null);
  const [enhanceLog, setEnhanceLog] = useState<BuildLogEntry[]>([]);
  const [enhanceResult, setEnhanceResult] = useState<any>(null);

  // Edit / Share / Delete
  const [deleteTarget, setDeleteTarget] = useState<CustomApp | null>(null);
  const [editTarget, setEditTarget] = useState<CustomApp | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "", icon: "AppWindow", status: "active" });
  const [shareDialogApp, setShareDialogApp] = useState<CustomApp | null>(null);
  const [shareUsers, setShareUsers] = useState("");

  const { data: builtApps = [], refetch: refetchApps } = useQuery<CustomApp[]>({ queryKey: ["/api/custom-apps"] });

  // App Studio: chat-driven builder
  const { user } = useAuth();
  const isSuperAdmin = !!user && !(user as any)._isPlatformUser;
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioForm, setStudioForm] = useState({ name: "", description: "", companyId: "" });
  const { data: companies = [] } = useQuery<any[]>({
    queryKey: ["/api/companies"],
    enabled: isSuperAdmin && studioOpen,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });
  const createStudioApp = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/app-studio/apps", {
      name: studioForm.name, description: studioForm.description, companyId: studioForm.companyId || undefined,
    })).json(),
    onSuccess: (created: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      setStudioOpen(false);
      navigate(`/app-builder/studio/${created.id}`);
    },
    onError: (e: any) => toast({ title: "Could not create the app", description: e.message, variant: "destructive" }),
  });
  const { data: allPages = [] } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  // Auto-scroll build log
  useEffect(() => {
    if (buildLogRef.current) buildLogRef.current.scrollTop = buildLogRef.current.scrollHeight;
  }, [buildLog]);

  // ── SSE step updater (upsert by step label) ─────────────────────────────
  function upsertStep(prev: BuildLogEntry[], entry: BuildLogEntry): BuildLogEntry[] {
    const idx = prev.findIndex(e => e.step === entry.step);
    if (idx >= 0) return prev.map((e, i) => i === idx ? entry : e);
    return [...prev, entry];
  }

  // ── Plan phase ──────────────────────────────────────────────────────────
  const planMutation = useMutation({
    mutationFn: async (p: string) => {
      setPhase("planning");
      const res = await apiRequest("POST", "/api/app-builder/plan", { prompt: p });
      return res.json();
    },
    onSuccess: (data) => { setPlan(data); setPhase("plan"); setRefinementHistory([]); },
    onError: (err: any) => { setPhase("prompt"); toast({ title: "Planning failed", description: err.message, variant: "destructive" }); },
  });

  const refineMutation = useMutation({
    mutationFn: async ({ currentPlan, refinement }: { currentPlan: AppPlan; refinement: string }) => {
      const res = await apiRequest("POST", "/api/app-builder/refine-plan", { currentPlan, refinement });
      return res.json();
    },
    onSuccess: (data, { refinement }) => {
      setPlan(data);
      setRefinementHistory(prev => [...prev, refinement]);
      setRefinementText("");
      toast({ title: "Plan refined", description: "Review the updated plan below." });
    },
    onError: (err: any) => toast({ title: "Refinement failed", description: err.message, variant: "destructive" }),
  });

  // ── Build via SSE ────────────────────────────────────────────────────────
  async function startBuild(planToUse: AppPlan) {
    setPhase("building");
    setBuildLog([]);
    await consumeSSE(
      "/api/app-builder/build-stream",
      { plan: planToUse },
      (entry) => setBuildLog(prev => upsertStep(prev, entry)),
      (result) => {
        setBuildResult(result);
        setPhase("done");
        queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
        queryClient.invalidateQueries({ queryKey: ["/api/my-pages"] });
      },
      (msg) => { toast({ title: msg, variant: "destructive" }); setPhase("plan"); },
    );
  }

  // ── Plan editing helpers ─────────────────────────────────────────────────
  function updatePlanField(field: keyof AppPlan, value: any) {
    setPlan(prev => prev ? { ...prev, [field]: value } : prev);
  }
  function updateAgent(idx: number, field: string, value: string) {
    setPlan(prev => { if (!prev) return prev; const agents = [...prev.agents]; agents[idx] = { ...agents[idx], [field]: value }; return { ...prev, agents }; });
  }
  function removeAgent(idx: number) {
    setPlan(prev => { if (!prev) return prev; return { ...prev, agents: prev.agents.filter((_, i) => i !== idx) }; });
  }
  function addAgent() {
    setPlan(prev => { if (!prev) return prev; return { ...prev, agents: [...prev.agents, { name: "New_Agent", description: "", systemPrompt: "You are a helpful assistant.", model: "gpt-4o-mini" }] }; });
  }
  function updateWorkflow(idx: number, field: string, value: any) {
    setPlan(prev => { if (!prev) return prev; const workflows = [...prev.workflows]; workflows[idx] = { ...workflows[idx], [field]: value }; return { ...prev, workflows }; });
  }
  function removeWorkflow(idx: number) {
    setPlan(prev => { if (!prev) return prev; return { ...prev, workflows: prev.workflows.filter((_, i) => i !== idx) }; });
  }
  function addWorkflow() {
    setPlan(prev => { if (!prev) return prev; return { ...prev, workflows: [...prev.workflows, { name: "New Workflow", description: "", agentNames: [] }] }; });
  }
  function updatePage(idx: number, field: string, value: string) {
    setPlan(prev => { if (!prev) return prev; const pages = [...prev.pages]; pages[idx] = { ...pages[idx], [field]: value }; return { ...prev, pages }; });
  }
  function removePage(idx: number) {
    setPlan(prev => { if (!prev) return prev; return { ...prev, pages: prev.pages.filter((_, i) => i !== idx) }; });
  }
  function addPage() {
    setPlan(prev => { if (!prev) return prev; return { ...prev, pages: [...prev.pages, { name: "New Page", description: "" }] }; });
  }

  function reset() { setPrompt(""); setPlan(null); setBuildResult(null); setBuildLog([]); setRefinementText(""); setRefinementHistory([]); setPhase("prompt"); }

  // ── Enhance SSE ──────────────────────────────────────────────────────────
  const enhancePlanMutation = useMutation({
    mutationFn: async ({ appId, prompt: p }: { appId: string; prompt: string }) => {
      const res = await apiRequest("POST", "/api/app-builder/enhance", { appId, prompt: p });
      return res.json();
    },
    onMutate: () => setEnhancePhase("planning"),
    onSuccess: (data) => { setEnhancePlan(data); setEnhancePhase("plan"); },
    onError: (err: any) => { setEnhancePhase("prompt"); toast({ title: "Planning failed", description: err.message, variant: "destructive" }); },
  });

  async function startEnhanceBuild(appId: string, planToUse: any) {
    setEnhancePhase("building");
    setEnhanceLog([]);
    await consumeSSE(
      "/api/app-builder/enhance/build-stream",
      { appId, plan: { ...planToUse, prompt: enhancePrompt } },
      (entry) => setEnhanceLog(prev => upsertStep(prev, entry)),
      (result) => {
        setEnhanceResult(result);
        setEnhancePhase("done");
        queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
        queryClient.invalidateQueries({ queryKey: ["/api/my-pages"] });
        refetchApps();
      },
      (msg) => { toast({ title: msg, variant: "destructive" }); setEnhancePhase("plan"); },
    );
  }

  function closeEnhanceDialog() {
    setEnhanceApp(null); setEnhancePrompt(""); setEnhancePhase("prompt");
    setEnhancePlan(null); setEnhanceLog([]); setEnhanceResult(null);
  }

  // ── Edit / Share / Delete mutations ─────────────────────────────────────
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/custom-apps/${id}`); },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] }); toast({ title: "App deleted" }); setDeleteTarget(null); },
  });
  const editMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: typeof editForm }) => { const res = await apiRequest("PATCH", `/api/custom-apps/${id}`, data); return res.json(); },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] }); toast({ title: "App updated" }); setEditTarget(null); },
    onError: (err: any) => toast({ title: "Update failed", description: err.message, variant: "destructive" }),
  });
  const shareMutation = useMutation({
    mutationFn: async ({ id, users }: { id: string; users: string[] }) => { const res = await apiRequest("PATCH", `/api/custom-apps/${id}/access`, { accessibleTo: users }); return res.json(); },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] }); toast({ title: "Access updated" }); setShareDialogApp(null); },
  });

  const appPages = (app: CustomApp) => allPages.filter(p => (app.pageIds ?? []).includes(p.id));

  // ── Step icon ────────────────────────────────────────────────────────────
  function StepIcon({ status }: { status: StepStatus }) {
    if (status === "done") return <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />;
    if (status === "running") return <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />;
    if (status === "error") return <XCircle className="h-4 w-4 text-destructive shrink-0" />;
    return <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30 shrink-0" />;
  }

  return (
    <div className="min-h-screen bg-background flex flex-col" data-testid="page-app-builder">

      {/* ── PHASE: PROMPT ─────────────────────────────────────────────── */}
      {phase === "prompt" && (
        <div className="flex-1 flex flex-col items-center justify-start px-4 pt-12 pb-8">
          <div className="w-full max-w-2xl space-y-8 animate-in fade-in duration-500">
            <div className="text-center space-y-1">
              <div className="flex items-center justify-center mb-3">
                <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center shadow-lg">
                  <Hammer className="h-6 w-6 text-primary-foreground" />
                </div>
              </div>
              <h1 className="text-3xl font-bold tracking-tight" data-testid="text-app-builder-title">
                What app do you want to build?
              </h1>
              <p className="text-muted-foreground text-sm">
                Describe your app in plain language — Zyphos creates the AI Agents, Workflows, and Pages automatically.
              </p>
              <div className="pt-3">
                <Button variant="outline" size="sm" className="rounded-xl border-primary/40 text-primary" data-testid="button-new-studio-app"
                  onClick={() => { setStudioForm({ name: "", description: "", companyId: "" }); setStudioOpen(true); }}>
                  <MessageSquarePlus className="h-4 w-4 mr-1.5" />Build with chat in App Studio
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border-2 border-primary/30 focus-within:border-primary bg-card shadow-sm transition-colors">
              <Textarea
                data-testid="input-app-prompt"
                placeholder="e.g. A leave management app where employees apply for leave, managers approve, and HR tracks balances and team calendars..."
                className="border-0 shadow-none rounded-2xl resize-none text-base min-h-[110px] focus-visible:ring-0 bg-transparent pt-4 px-4"
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && prompt.trim() && !planMutation.isPending) planMutation.mutate(prompt); }}
              />
              <div className="flex items-center justify-between px-4 py-3 border-t border-border/50">
                <span className="text-xs text-muted-foreground">Press Ctrl+Enter to plan</span>
                <Button
                  data-testid="button-plan-app"
                  size="sm" className="rounded-xl"
                  disabled={!prompt.trim() || planMutation.isPending}
                  onClick={() => planMutation.mutate(prompt)}
                >
                  {planMutation.isPending ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Planning…</> : <><Sparkles className="h-3.5 w-3.5 mr-1.5" />Plan My App</>}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Try an example</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {EXAMPLE_PROMPTS.map((ex, i) => (
                  <button key={i} data-testid={`button-example-prompt-${i}`} onClick={() => setPrompt(ex.label)}
                    className="flex items-center gap-2.5 text-left p-3 rounded-xl border border-border hover:border-primary/40 hover:bg-muted/50 transition-all group">
                    <ex.icon className={`h-4 w-4 shrink-0 ${ex.color}`} />
                    <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors line-clamp-2">{ex.label}</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground ml-auto shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {builtApps.length > 0 && (
            <div className="w-full max-w-2xl mt-12 space-y-4">
              <h2 className="font-semibold text-sm flex items-center gap-2 text-muted-foreground uppercase tracking-wide">
                <Layers className="h-4 w-4" />Custom Apps ({builtApps.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {builtApps.map(app => {
                  const pages = appPages(app);
                  return (
                    <div key={app.id} className="group rounded-xl border border-border hover:border-primary/40 bg-card p-4 transition-all hover:shadow-sm" data-testid={`card-app-${app.id}`}>
                      <div className="flex items-start gap-3 mb-3">
                        <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                          <AppIcon icon={app.icon} className="h-4 w-4 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm truncate">{app.name}</p>
                          <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{app.description}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1 mb-3">
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border border-blue-100 dark:border-blue-900">
                          <Bot className="h-2.5 w-2.5" />{(app.agentIds ?? []).length} agents
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-300 border border-violet-100 dark:border-violet-900">
                          <GitBranch className="h-2.5 w-2.5" />{(app.workflowIds ?? []).length} workflows
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-900">
                          <FileText className="h-2.5 w-2.5" />{(app.pageIds ?? []).length} pages
                        </span>
                      </div>

                      {pages.length > 0 && (
                        <div className="space-y-0.5 mb-3">
                          {pages.slice(0, 2).map(pg => (
                            <Link key={pg.id} href={`/pages/${pg.slug}`}>
                              <div className="flex items-center gap-1.5 text-xs text-primary hover:underline py-0.5 cursor-pointer">
                                <ChevronRight className="h-3 w-3" />{pg.name}
                              </div>
                            </Link>
                          ))}
                          {pages.length > 2 && <p className="text-xs text-muted-foreground pl-4">+{pages.length - 2} more</p>}
                        </div>
                      )}

                      <Button size="sm" className="w-full h-7 text-xs mb-1.5" data-testid={`button-studio-app-${app.id}`}
                        onClick={() => navigate(`/app-builder/studio/${app.id}`)}>
                        <MessageSquarePlus className="h-3 w-3 mr-1.5" />Open in App Studio
                      </Button>
                      <Button size="sm" variant="outline" className="w-full h-7 text-xs mb-1.5" data-testid={`button-open-app-${app.id}`}
                        onClick={() => navigate(`/apps/${app.id}`)}>
                        <ExternalLink className="h-3 w-3 mr-1.5" />Open App
                      </Button>
                      <Button size="sm" variant="outline" className="w-full h-7 text-xs border-primary/30 text-primary hover:bg-primary/5 mb-1.5"
                        data-testid={`button-enhance-app-${app.id}`}
                        onClick={() => { setEnhanceApp(app); setEnhancePhase("prompt"); setEnhancePrompt(""); setEnhancePlan(null); setEnhanceLog([]); setEnhanceResult(null); }}>
                        <Wand2 className="h-3 w-3 mr-1.5" />Enhance with AI
                      </Button>
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="outline" className="flex-1 h-7 text-xs" data-testid={`button-edit-app-${app.id}`}
                          onClick={() => { setEditTarget(app); setEditForm({ name: app.name, description: app.description ?? "", icon: app.icon ?? "AppWindow", status: app.status ?? "active" }); }}>
                          <Pencil className="h-3 w-3 mr-1" />Edit
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs" data-testid={`button-share-app-${app.id}`}
                          onClick={() => { setShareDialogApp(app); setShareUsers((app.accessibleTo ?? []).join(", ")); }}>
                          <Share2 className="h-3 w-3 mr-1" />Share
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs text-destructive hover:text-destructive" data-testid={`button-delete-app-${app.id}`}
                          onClick={() => setDeleteTarget(app)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── PHASE: PLANNING ──────────────────────────────────────────── */}
      {phase === "planning" && (
        <div className="flex-1 flex items-center justify-center px-4">
          <div className="text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
              <Loader2 className="h-7 w-7 text-primary animate-spin" />
            </div>
            <p className="font-bold text-xl">Planning your app…</p>
            <p className="text-sm text-muted-foreground">Designing agents, workflows, and pages</p>
          </div>
        </div>
      )}

      {/* ── PHASE: PLAN (editable) ────────────────────────────────────── */}
      {(phase === "plan" || phase === "refining") && plan && (
        <div className="flex-1 flex flex-col items-center px-4 pt-8 pb-8 overflow-y-auto">
          <div className="w-full max-w-3xl space-y-5 animate-in fade-in duration-300">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-xl">Review &amp; Edit Your Plan</h2>
              <Button variant="outline" size="sm" onClick={reset} data-testid="button-plan-reset">
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />Start Over
              </Button>
            </div>

            {/* App identity — editable */}
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center gap-3 mb-1">
                  <div className="h-10 w-10 rounded-xl bg-primary flex items-center justify-center shrink-0">
                    <AppIcon icon={plan.icon} className="h-5 w-5 text-primary-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <Input value={plan.appName} onChange={e => updatePlanField("appName", e.target.value)}
                      className="font-bold text-base border-0 px-0 h-auto focus-visible:ring-0 bg-transparent"
                      data-testid="input-plan-name" placeholder="App Name" />
                  </div>
                  <Select value={plan.icon} onValueChange={v => updatePlanField("icon", v)}>
                    <SelectTrigger className="w-36 h-7 text-xs" data-testid="select-plan-icon">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ICON_OPTIONS.map(opt => (
                        <SelectItem key={opt.value} value={opt.value}>
                          <span className="flex items-center gap-1.5"><AppIcon icon={opt.value} className="h-3.5 w-3.5" />{opt.label}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Textarea value={plan.description} onChange={e => updatePlanField("description", e.target.value)}
                  className="resize-none text-sm min-h-[48px]" data-testid="input-plan-description" placeholder="App description…" />
                <Badge variant="secondary" className="text-xs font-mono">{plan.slug}</Badge>
              </CardContent>
            </Card>

            {/* Agents — editable */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wide flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5" />AI Agents ({plan.agents.length})
                </p>
                <Button size="sm" variant="outline" className="h-6 text-xs px-2" onClick={addAgent} data-testid="button-add-agent">
                  <Plus className="h-3 w-3 mr-1" />Add Agent
                </Button>
              </div>
              <div className="space-y-2">
                {plan.agents.map((agent, i) => (
                  <Card key={i} className="border-blue-100 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20">
                    <CardContent className="p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <Input value={agent.name} onChange={e => updateAgent(i, "name", e.target.value)}
                          className="font-medium text-sm border-0 bg-transparent px-0 h-auto focus-visible:ring-0 flex-1"
                          data-testid={`input-agent-name-${i}`} placeholder="Agent_Name" />
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                          onClick={() => removeAgent(i)} data-testid={`button-delete-agent-${i}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <Textarea value={agent.description} onChange={e => updateAgent(i, "description", e.target.value)}
                        className="text-xs resize-none min-h-[36px] bg-transparent" placeholder="What does this agent do?" />
                      <div className="pt-0.5">
                        <p className="text-[10px] text-muted-foreground mb-1 font-medium">Model</p>
                        <ModelSelector
                          value={agent.model || "gpt-4o-mini"}
                          onValueChange={v => updateAgent(i, "model", v)}
                          data-testid={`select-agent-model-${i}`}
                        />
                      </div>
                    </CardContent>
                  </Card>
                ))}
                {plan.agents.length === 0 && (
                  <p className="text-xs text-muted-foreground italic text-center py-3">No agents — click Add Agent above</p>
                )}
              </div>
            </div>

            {/* Workflows — editable */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-violet-700 dark:text-violet-300 uppercase tracking-wide flex items-center gap-1.5">
                  <GitBranch className="h-3.5 w-3.5" />Workflows ({plan.workflows.length})
                </p>
                <Button size="sm" variant="outline" className="h-6 text-xs px-2" onClick={addWorkflow} data-testid="button-add-workflow">
                  <Plus className="h-3 w-3 mr-1" />Add Workflow
                </Button>
              </div>
              <div className="space-y-2">
                {plan.workflows.map((wf, i) => (
                  <Card key={i} className="border-violet-100 dark:border-violet-900 bg-violet-50/40 dark:bg-violet-950/20">
                    <CardContent className="p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <Input value={wf.name} onChange={e => updateWorkflow(i, "name", e.target.value)}
                          className="font-medium text-sm border-0 bg-transparent px-0 h-auto focus-visible:ring-0 flex-1"
                          data-testid={`input-workflow-name-${i}`} placeholder="Workflow Name" />
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                          onClick={() => removeWorkflow(i)} data-testid={`button-delete-workflow-${i}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">{wf.description}</p>
                      <div className="flex flex-wrap gap-1">
                        {wf.agentNames.map((name, j) => (
                          <span key={j} className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-900/50 text-violet-800 dark:text-violet-300">
                            <ArrowRight className="h-2.5 w-2.5" />{name}
                          </span>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                ))}
                {plan.workflows.length === 0 && (
                  <p className="text-xs text-muted-foreground italic text-center py-3">No workflows — click Add Workflow above</p>
                )}
              </div>
            </div>

            {/* Pages — editable */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" />Pages ({plan.pages.length})
                </p>
                <Button size="sm" variant="outline" className="h-6 text-xs px-2" onClick={addPage} data-testid="button-add-page">
                  <Plus className="h-3 w-3 mr-1" />Add Page
                </Button>
              </div>
              <div className="space-y-2">
                {plan.pages.map((pg, i) => (
                  <Card key={i} className="border-emerald-100 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20">
                    <CardContent className="p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <Input value={pg.name} onChange={e => updatePage(i, "name", e.target.value)}
                          className="font-medium text-sm border-0 bg-transparent px-0 h-auto focus-visible:ring-0 flex-1"
                          data-testid={`input-page-name-${i}`} placeholder="Page Name" />
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                          onClick={() => removePage(i)} data-testid={`button-delete-page-${i}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <Textarea value={pg.description} onChange={e => updatePage(i, "description", e.target.value)}
                        className="text-xs resize-none min-h-[48px] bg-transparent" placeholder="What does this page show and do?" />
                    </CardContent>
                  </Card>
                ))}
                {plan.pages.length === 0 && (
                  <p className="text-xs text-muted-foreground italic text-center py-3">No pages — click Add Page above</p>
                )}
              </div>
            </div>

            {/* Refinement history */}
            {refinementHistory.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground font-medium flex items-center gap-1.5">
                  <MessageSquarePlus className="h-3.5 w-3.5" />Refinements applied ({refinementHistory.length})
                </p>
                {refinementHistory.map((r, i) => (
                  <div key={i} className="text-xs text-muted-foreground bg-muted/50 rounded px-2.5 py-1.5 border">
                    {i + 1}. {r}
                  </div>
                ))}
              </div>
            )}

            {/* Refinement input */}
            <div className="rounded-xl border border-dashed border-primary/30 bg-primary/5 p-3 space-y-2">
              <p className="text-xs font-medium text-primary flex items-center gap-1.5">
                <MessageSquarePlus className="h-3.5 w-3.5" />Refine this plan
              </p>
              <Textarea
                data-testid="input-refinement-text"
                placeholder='e.g. "Add an email notification agent", "Remove the analytics workflow", "Rename Dashboard page to Overview"…'
                className="resize-none text-sm min-h-[64px] bg-background"
                value={refinementText}
                onChange={e => setRefinementText(e.target.value)}
                disabled={phase === "refining"}
              />
              <div className="flex justify-end">
                <Button size="sm" variant="outline" className="text-xs h-7"
                  data-testid="button-refine-plan"
                  disabled={!refinementText.trim() || phase === "refining"}
                  onClick={() => plan && refineMutation.mutate({ currentPlan: plan, refinement: refinementText })}>
                  {refineMutation.isPending ? <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Refining…</> : <><Sparkles className="h-3 w-3 mr-1.5" />Refine Plan</>}
                </Button>
              </div>
            </div>

            {/* Warning + Build */}
            <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              This will create {plan.agents.length} agent(s), {plan.workflows.length} workflow(s), and {plan.pages.length} page(s). Credit charges apply.
            </div>

            <div className="flex gap-3">
              <Button data-testid="button-build-app" className="flex-1 rounded-xl"
                onClick={() => startBuild(plan)}
                disabled={phase === "refining" || plan.agents.length + plan.pages.length === 0}>
                <Hammer className="h-4 w-4 mr-2" />Build App Now
              </Button>
              <Button variant="outline" className="rounded-xl" onClick={reset} data-testid="button-cancel-plan">Cancel</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── PHASE: BUILDING ──────────────────────────────────────────── */}
      {phase === "building" && (
        <div className="flex-1 flex flex-col items-center px-4 pt-16 pb-8">
          <div className="w-full max-w-2xl space-y-6 animate-in fade-in duration-300">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
                <Loader2 className="h-7 w-7 text-primary animate-spin" />
              </div>
              <p className="font-bold text-xl">Building your app…</p>
              <p className="text-sm text-muted-foreground">Each step completes in real time</p>
            </div>
            <div ref={buildLogRef} className="rounded-2xl border border-border bg-card p-4 space-y-1 max-h-80 overflow-y-auto">
              {buildLog.length === 0 && (
                <div className="flex items-center gap-3 py-1.5">
                  <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
                  <span className="text-sm text-muted-foreground">Initializing…</span>
                </div>
              )}
              {buildLog.map((entry, i) => (
                <div key={i} className="flex items-start gap-3 py-1.5 border-b border-border/40 last:border-0">
                  <StepIcon status={entry.status} />
                  <div className="flex-1 min-w-0">
                    <span className={`text-sm ${entry.status === "error" ? "text-destructive" : entry.status === "pending" ? "text-muted-foreground" : "text-foreground"}`}>
                      {entry.step}
                    </span>
                    {entry.detail && entry.status === "error" && (
                      <p className="text-xs text-destructive/70 mt-0.5">{entry.detail}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── PHASE: DONE ──────────────────────────────────────────────── */}
      {phase === "done" && buildResult && (
        <div className="flex-1 flex flex-col items-center px-4 pt-12 pb-8 overflow-y-auto">
          <div className="w-full max-w-2xl space-y-6 animate-in fade-in duration-300">
            <div className="text-center space-y-2">
              <div className="h-16 w-16 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
              </div>
              <h2 className="text-2xl font-bold">App Built &amp; Validated!</h2>
              <p className="text-muted-foreground text-sm">
                <strong>{buildResult.app?.name}</strong> is ready — agents, workflows, pages, and event bindings are all set up.
              </p>
            </div>

            {/* Stats */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex items-center gap-3 p-4 rounded-xl border border-blue-100 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/20">
                <Bot className="h-5 w-5 text-blue-500 shrink-0" />
                <div><p className="text-xs text-muted-foreground">Agents</p><p className="font-bold text-lg text-blue-700 dark:text-blue-300">{buildResult.agentIds?.length ?? 0}</p></div>
              </div>
              <div className="flex items-center gap-3 p-4 rounded-xl border border-violet-100 dark:border-violet-900 bg-violet-50/60 dark:bg-violet-950/20">
                <GitBranch className="h-5 w-5 text-violet-500 shrink-0" />
                <div><p className="text-xs text-muted-foreground">Workflows</p><p className="font-bold text-lg text-violet-700 dark:text-violet-300">{buildResult.workflowIds?.length ?? 0}</p></div>
              </div>
              <div className="flex items-center gap-3 p-4 rounded-xl border border-emerald-100 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20">
                <FileText className="h-5 w-5 text-emerald-500 shrink-0" />
                <div><p className="text-xs text-muted-foreground">Pages</p><p className="font-bold text-lg text-emerald-700 dark:text-emerald-300">{buildResult.pageIds?.length ?? 0}</p></div>
              </div>
            </div>

            {/* Build log summary */}
            {buildLog.some(e => e.status === "error") && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                <p className="font-medium text-sm text-amber-700 dark:text-amber-300 mb-1">Warnings during build:</p>
                {buildLog.filter(e => e.status === "error").map((e, i) => (
                  <p key={i} className="text-xs text-amber-600 dark:text-amber-400">• {e.step}: {e.detail}</p>
                ))}
              </div>
            )}

            {/* Pages with direct links */}
            {(() => {
              const pageEntries = buildLog.filter(e => e.step.startsWith("Page:") && e.status === "done" && e.detail);
              if (pageEntries.length === 0) return null;
              return (
                <div className="space-y-2">
                  <p className="text-sm font-semibold flex items-center gap-1.5"><FileText className="h-4 w-4 text-emerald-500" />Generated Pages</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {pageEntries.map((e, i) => (
                      <Link key={i} href={`/pages/${e.detail}`}>
                        <div className="flex items-center gap-2 p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 hover:border-emerald-400 transition-colors cursor-pointer group">
                          <FileText className="h-4 w-4 text-emerald-500 shrink-0" />
                          <span className="text-sm font-medium text-emerald-800 dark:text-emerald-200 flex-1 truncate">
                            {e.step.replace("Page: ", "")}
                          </span>
                          <ExternalLink className="h-3.5 w-3.5 text-emerald-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Actions */}
            <div className="flex gap-3 flex-wrap">
              {buildResult.app?.id && (
                <Button className="rounded-xl" data-testid="button-open-built-app"
                  onClick={() => navigate(`/apps/${buildResult.app.id}`)}>
                  <ExternalLink className="h-4 w-4 mr-2" />Open App
                </Button>
              )}
              <Button onClick={reset} variant="outline" className="rounded-xl" data-testid="button-build-another">
                <Plus className="h-4 w-4 mr-2" />Build Another App
              </Button>
              <Button asChild variant="outline" className="rounded-xl" data-testid="button-view-agents">
                <Link href="/ai-agents"><Eye className="h-4 w-4 mr-2" />View AI Agents</Link>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── ENHANCE DIALOG ───────────────────────────────────────────── */}
      <Dialog open={!!enhanceApp} onOpenChange={o => { if (!o) closeEnhanceDialog(); }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-primary" />Enhance App — {enhanceApp?.name}
            </DialogTitle>
          </DialogHeader>

          <ScrollArea className="flex-1 overflow-y-auto pr-1">
            <div className="space-y-4 py-1">
              {/* Context strip */}
              {enhanceApp && (
                <div className="flex flex-wrap gap-1.5 p-3 rounded-lg bg-muted/40 border text-xs text-muted-foreground">
                  <span className="font-medium text-foreground mr-1">{enhanceApp.name}</span>
                  <span className="inline-flex items-center gap-1 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border border-blue-100 dark:border-blue-900 px-1.5 py-0.5 rounded">
                    <Bot className="h-2.5 w-2.5" />{(enhanceApp.agentIds ?? []).length} agents
                  </span>
                  <span className="inline-flex items-center gap-1 bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-300 border border-violet-100 dark:border-violet-900 px-1.5 py-0.5 rounded">
                    <GitBranch className="h-2.5 w-2.5" />{(enhanceApp.workflowIds ?? []).length} workflows
                  </span>
                  <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-900 px-1.5 py-0.5 rounded">
                    <FileText className="h-2.5 w-2.5" />{(enhanceApp.pageIds ?? []).length} pages
                  </span>
                </div>
              )}

              {/* Prompt history */}
              {(enhanceApp?.enhanceHistory ?? []).length > 0 && (enhancePhase === "prompt" || enhancePhase === "planning") && (
                <details className="group">
                  <summary className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground list-none">
                    <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                    Previous prompts ({(enhanceApp?.enhanceHistory ?? []).length})
                  </summary>
                  <div className="mt-2 space-y-1.5 pl-5">
                    {(enhanceApp?.enhanceHistory ?? []).map((h, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/40 rounded px-2.5 py-1.5 border hover:bg-muted/60 cursor-pointer group/h"
                        onClick={() => setEnhancePrompt(h.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, ""))}>
                        <MessageSquarePlus className="h-3 w-3 mt-0.5 shrink-0 opacity-60" />
                        <span className="flex-1">{h}</span>
                        <span className="text-[10px] text-primary opacity-0 group-hover/h:opacity-100">use</span>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {/* Prompt phase */}
              {(enhancePhase === "prompt" || enhancePhase === "planning") && (
                <div className="space-y-3">
                  <Label htmlFor="enhance-prompt" className="text-sm font-medium">What would you like to add or improve?</Label>
                  <Textarea id="enhance-prompt" data-testid="input-enhance-prompt"
                    placeholder="e.g. Add a reporting page with monthly trend charts, an email notification agent, and a workflow to auto-alert managers on SLA breaches…"
                    className="min-h-[110px] resize-none text-sm"
                    value={enhancePrompt} onChange={e => setEnhancePrompt(e.target.value)}
                    disabled={enhancePhase === "planning"} />
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {["Add a detailed analytics dashboard with monthly trend charts", "Add an email notification agent and auto-alert workflow",
                      "Add a settings/configuration page for admin controls", "Add an audit log page showing all activity history",
                      "Add a bulk import page with CSV upload and validation", "Add a mobile-friendly summary page with KPI cards"]
                      .map((hint, i) => (
                        <button key={i} data-testid={`button-enhance-hint-${i}`} onClick={() => setEnhancePrompt(hint)}
                          disabled={enhancePhase === "planning"}
                          className="text-left text-xs p-2.5 rounded-lg border bg-muted/30 hover:bg-muted/60 transition-colors text-muted-foreground hover:text-foreground disabled:opacity-50">
                          {hint}
                        </button>
                      ))}
                  </div>
                  {enhancePhase === "planning" && (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
                      <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
                      <p className="text-sm text-primary">Planning enhancement…</p>
                    </div>
                  )}
                </div>
              )}

              {/* Plan review */}
              {enhancePhase === "plan" && enhancePlan && (
                <div className="space-y-3">
                  <div className="flex items-start gap-2.5 p-3 rounded-lg bg-primary/5 border border-primary/20">
                    <Sparkles className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <p className="text-sm">{enhancePlan.summary}</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {[
                      { key: "agents", label: "New Agents", color: "blue", Icon: Bot },
                      { key: "workflows", label: "New Workflows", color: "violet", Icon: GitBranch },
                      { key: "pages", label: "New Pages", color: "emerald", Icon: FileText },
                    ].map(({ key, label, color, Icon }) => (
                      <div key={key} className={`rounded-lg border bg-${color}-50/50 dark:bg-${color}-950/20 p-3`}>
                        <p className={`text-xs font-semibold text-${color}-700 dark:text-${color}-300 mb-2 flex items-center gap-1.5`}>
                          <Icon className="h-3.5 w-3.5" />{label}
                          <span className={`ml-auto bg-${color}-100 dark:bg-${color}-900 text-${color}-700 dark:text-${color}-300 rounded-full px-1.5 py-0.5 text-[10px] font-bold`}>
                            +{(enhancePlan[key] ?? []).length}
                          </span>
                        </p>
                        {(enhancePlan[key] ?? []).length === 0
                          ? <p className="text-xs text-muted-foreground italic">None</p>
                          : (enhancePlan[key] ?? []).map((item: any, i: number) => (
                            <div key={i} className={`text-xs font-medium text-${color}-800 dark:text-${color}-200 truncate mb-1`}>{item.name}</div>
                          ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Building */}
              {enhancePhase === "building" && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 mb-2">
                    <Loader2 className="h-4 w-4 text-primary animate-spin" />
                    <span className="text-sm font-medium text-primary">Building enhancements…</span>
                  </div>
                  {enhanceLog.map((entry, i) => (
                    <div key={i} className="flex items-center gap-3 py-1">
                      <StepIcon status={entry.status} />
                      <span className={`text-sm ${entry.status === "error" ? "text-destructive" : entry.status === "pending" ? "text-muted-foreground" : "text-foreground"}`}>
                        {entry.step}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Done */}
              {enhancePhase === "done" && enhanceResult && (
                <div className="space-y-4">
                  <div className="text-center py-4">
                    <div className="h-14 w-14 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto mb-3">
                      <CheckCircle2 className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <p className="font-semibold">Enhancement Complete!</p>
                    <p className="text-xs text-muted-foreground mt-1">New artifacts added to <strong>{enhanceApp?.name}</strong></p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      { count: enhanceResult.newAgentIds?.length ?? 0, label: "New agents", color: "blue", Icon: Bot },
                      { count: enhanceResult.newWorkflowIds?.length ?? 0, label: "New workflows", color: "violet", Icon: GitBranch },
                      { count: enhanceResult.newPageIds?.length ?? 0, label: "New pages", color: "emerald", Icon: FileText },
                    ].map(({ count, label, color, Icon }) => (
                      <div key={label} className={`flex items-center gap-2 p-3 rounded-lg bg-${color}-50 dark:bg-${color}-950/30 border border-${color}-100 dark:border-${color}-900`}>
                        <Icon className={`h-4 w-4 text-${color}-500`} />
                        <div><p className="text-[10px] text-muted-foreground">{label}</p><p className={`font-bold text-sm text-${color}-700 dark:text-${color}-300`}>+{count}</p></div>
                      </div>
                    ))}
                  </div>
                  {/* New page links */}
                  {(() => {
                    const newPageEntries = enhanceLog.filter(e => e.step.startsWith("Page:") && e.status === "done" && e.detail);
                    if (newPageEntries.length === 0) return null;
                    return (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">New pages created:</p>
                        {newPageEntries.map((e, i) => (
                          <Link key={i} href={`/pages/${e.detail}`}>
                            <div className="flex items-center gap-2 text-xs text-primary hover:underline py-0.5 cursor-pointer">
                              <FileText className="h-3.5 w-3.5" />{e.step.replace("Page: ", "")}
                              <ExternalLink className="h-3 w-3 ml-auto" />
                            </div>
                          </Link>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </ScrollArea>

          <DialogFooter className="pt-3 border-t mt-2 shrink-0">
            {enhancePhase === "prompt" && (
              <>
                <Button variant="outline" onClick={closeEnhanceDialog} data-testid="button-enhance-cancel">Cancel</Button>
                <Button data-testid="button-enhance-plan" disabled={!enhancePrompt.trim()}
                  onClick={() => enhanceApp && enhancePlanMutation.mutate({ appId: enhanceApp.id, prompt: enhancePrompt })}>
                  <Sparkles className="h-4 w-4 mr-2" />Plan Enhancement
                </Button>
              </>
            )}
            {enhancePhase === "planning" && <Button disabled><Loader2 className="h-4 w-4 mr-2 animate-spin" />Planning…</Button>}
            {enhancePhase === "plan" && (
              <>
                <Button variant="outline" onClick={() => setEnhancePhase("prompt")} data-testid="button-enhance-revise">Revise Prompt</Button>
                <Button data-testid="button-enhance-build"
                  disabled={(enhancePlan?.agents ?? []).length + (enhancePlan?.workflows ?? []).length + (enhancePlan?.pages ?? []).length === 0}
                  onClick={() => enhanceApp && startEnhanceBuild(enhanceApp.id, enhancePlan)}>
                  <Hammer className="h-4 w-4 mr-2" />Apply Enhancement
                </Button>
              </>
            )}
            {enhancePhase === "building" && <Button disabled><Loader2 className="h-4 w-4 mr-2 animate-spin" />Building…</Button>}
            {enhancePhase === "done" && (
              <>
                <Button variant="outline" data-testid="button-enhance-again"
                  onClick={() => { setEnhancePhase("prompt"); setEnhancePrompt(""); setEnhancePlan(null); setEnhanceLog([]); setEnhanceResult(null); }}>
                  <Wand2 className="h-4 w-4 mr-2" />Enhance Again
                </Button>
                <Button onClick={() => { closeEnhanceDialog(); if (enhanceApp) navigate(`/apps/${enhanceApp.id}`); }} data-testid="button-enhance-done">
                  <ExternalLink className="h-4 w-4 mr-2" />Open App
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── EDIT DIALOG ──────────────────────────────────────────────── */}
      <Dialog open={!!editTarget} onOpenChange={o => { if (!o) setEditTarget(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Pencil className="h-4 w-4 text-primary" />Edit App — {editTarget?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-4 p-3 rounded-lg bg-muted/40 border">
              <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <AppIcon icon={editForm.icon} className="h-6 w-6 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm truncate">{editForm.name || "App Name"}</p>
                <p className="text-xs text-muted-foreground line-clamp-1">{editForm.description || "App description…"}</p>
              </div>
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium border ${editForm.status === "active" ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800" : "bg-muted text-muted-foreground border-border"}`}>
                {editForm.status === "active" ? "Active" : "Inactive"}
              </span>
            </div>
            <div className="space-y-1.5">
              <Label>App Name</Label>
              <Input data-testid="input-edit-name" value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} placeholder="My Custom App" />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea data-testid="input-edit-description" value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} className="resize-none min-h-[72px]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Icon</Label>
                <Select value={editForm.icon} onValueChange={v => setEditForm(f => ({ ...f, icon: v }))}>
                  <SelectTrigger data-testid="select-edit-icon"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>
                        <span className="flex items-center gap-2"><AppIcon icon={opt.value} className="h-3.5 w-3.5" />{opt.label}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select value={editForm.status} onValueChange={v => setEditForm(f => ({ ...f, status: v }))}>
                  <SelectTrigger data-testid="select-edit-status"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button data-testid="button-save-edit" disabled={editMutation.isPending || !editForm.name.trim()}
              onClick={() => editTarget && editMutation.mutate({ id: editTarget.id, data: editForm })}>
              {editMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── SHARE DIALOG ─────────────────────────────────────────────── */}
      <Dialog open={!!shareDialogApp} onOpenChange={() => setShareDialogApp(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Share2 className="h-4 w-4 text-primary" />Share Access — {shareDialogApp?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label htmlFor="share-users" className="text-sm">User email addresses or IDs (comma-separated)</Label>
            <Input id="share-users" data-testid="input-share-users" placeholder="user@example.com, user2@example.com"
              value={shareUsers} onChange={e => setShareUsers(e.target.value)} />
            <p className="text-xs text-muted-foreground">These users will see this app and its pages in their sidebar.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShareDialogApp(null)}>Cancel</Button>
            <Button data-testid="button-confirm-share" disabled={shareMutation.isPending}
              onClick={() => { if (!shareDialogApp) return; shareMutation.mutate({ id: shareDialogApp.id, users: shareUsers.split(",").map(s => s.trim()).filter(Boolean) }); }}>
              {shareMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Update Access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── NEW APP IN APP STUDIO ─────────────────────────────────────── */}
      <Dialog open={studioOpen} onOpenChange={setStudioOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><MessageSquarePlus className="h-4 w-4 text-primary" />New app in App Studio</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            {isSuperAdmin && (
              <div className="space-y-1.5">
                <Label>Company</Label>
                <Select value={studioForm.companyId || "platform"} onValueChange={v => setStudioForm(f => ({ ...f, companyId: v === "platform" ? "" : v }))}>
                  <SelectTrigger data-testid="select-studio-company"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="platform">Platform (no company)</SelectItem>
                    {companies.map((c: any) => <SelectItem key={c.id} value={c.id}>{c.orgName}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">The app, its playbook and its data belong to this company.</p>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="studio-name">App name</Label>
              <Input id="studio-name" data-testid="input-studio-app-name" placeholder="e.g. Leave & Self-Service"
                value={studioForm.name} onChange={e => setStudioForm(f => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="studio-desc">What should it do? (optional)</Label>
              <Textarea id="studio-desc" rows={3} placeholder="You can also describe it in the chat."
                value={studioForm.description} onChange={e => setStudioForm(f => ({ ...f, description: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStudioOpen(false)}>Cancel</Button>
            <Button data-testid="button-create-studio-app" disabled={!studioForm.name.trim() || createStudioApp.isPending} onClick={() => createStudioApp.mutate()}>
              {createStudioApp.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Open App Studio"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── DELETE CONFIRM ───────────────────────────────────────────── */}
      <ConfirmDeleteDialog
        open={!!deleteTarget}
        onOpenChange={o => { if (!o) setDeleteTarget(null); }}
        title={`Delete "${deleteTarget?.name}"?`}
        description="This removes the Custom App record. The AI agents, workflows, and pages it created will remain and can be managed individually."
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
