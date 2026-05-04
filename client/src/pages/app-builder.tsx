import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Sparkles, Bot, GitBranch, FileText, CheckCircle2,
  Loader2, ChevronRight, Layers, Trash2,
  AlertTriangle, AppWindow, Users, BarChart3, Briefcase,
  Package, Hammer, Eye, Share2, XCircle, Plus,
  CalendarDays, ShoppingCart, Truck, HeartPulse, BookOpen,
  Clock, Settings, Globe, Zap, Pencil, Wand2, Headphones, ShieldCheck,
} from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import type { CustomApp, CustomPage } from "@shared/schema";
import { Link } from "wouter";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";

const ICON_MAP: Record<string, any> = {
  AppWindow, Users, BarChart3, Briefcase, Package, CalendarDays,
  ShoppingCart, Truck, HeartPulse, BookOpen, Clock, Settings,
  Globe, Zap, Bot, FileText, Layers, GitBranch, Sparkles,
};

const ICON_OPTIONS = [
  { value: "AppWindow", label: "App Window" },
  { value: "Bot", label: "Bot / AI" },
  { value: "BarChart3", label: "Bar Chart" },
  { value: "Briefcase", label: "Briefcase" },
  { value: "BookOpen", label: "Book" },
  { value: "CalendarDays", label: "Calendar" },
  { value: "Clock", label: "Clock" },
  { value: "FileText", label: "Document" },
  { value: "Globe", label: "Globe" },
  { value: "GitBranch", label: "Workflow" },
  { value: "HeartPulse", label: "Health" },
  { value: "Layers", label: "Layers" },
  { value: "Package", label: "Package" },
  { value: "Settings", label: "Settings" },
  { value: "ShoppingCart", label: "Shopping" },
  { value: "Sparkles", label: "Sparkles" },
  { value: "Truck", label: "Truck" },
  { value: "Users", label: "Users" },
  { value: "Zap", label: "Zap" },
];

function AppIcon({ icon, className = "h-5 w-5" }: { icon?: string | null; className?: string }) {
  const Comp = (icon && ICON_MAP[icon]) ? ICON_MAP[icon] : AppWindow;
  return <Comp className={className} />;
}

type BuildStep = { label: string; status: "pending" | "running" | "done" | "error"; detail?: string };

type AppPlan = {
  appName: string;
  slug: string;
  description: string;
  icon: string;
  originalPrompt?: string;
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

export default function AppBuilderPage() {
  const { toast } = useToast();
  const [prompt, setPrompt] = useState("");
  const [phase, setPhase] = useState<"prompt" | "plan" | "building" | "done">("prompt");
  const [plan, setPlan] = useState<AppPlan | null>(null);
  const [buildResult, setBuildResult] = useState<any>(null);
  const [buildSteps, setBuildSteps] = useState<BuildStep[]>([]);
  const [shareDialogApp, setShareDialogApp] = useState<CustomApp | null>(null);
  const [shareUsers, setShareUsers] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CustomApp | null>(null);
  const [editTarget, setEditTarget] = useState<CustomApp | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "", icon: "AppWindow", status: "active" });
  const [enhanceApp, setEnhanceApp] = useState<CustomApp | null>(null);
  const [enhancePrompt, setEnhancePrompt] = useState("");
  const [enhancePhase, setEnhancePhase] = useState<"prompt" | "planning" | "plan" | "building" | "done">("prompt");
  const [enhancePlan, setEnhancePlan] = useState<any>(null);
  const [enhanceSteps, setEnhanceSteps] = useState<BuildStep[]>([]);
  const [enhanceResult, setEnhanceResult] = useState<any>(null);

  const { data: builtApps = [], refetch: refetchApps } = useQuery<CustomApp[]>({
    queryKey: ["/api/custom-apps"],
  });

  const { data: allPages = [] } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages"],
  });

  const planMutation = useMutation({
    mutationFn: async (p: string) => {
      const res = await apiRequest("POST", "/api/app-builder/plan", { prompt: p });
      return res.json();
    },
    onSuccess: (data) => {
      setPlan(data);
      setPhase("plan");
    },
    onError: (err: any) => {
      toast({ title: "Planning failed", description: err.message, variant: "destructive" });
    },
  });

  const buildMutation = useMutation({
    mutationFn: async (p: AppPlan) => {
      setPhase("building");
      const steps: BuildStep[] = [
        ...(p.agents ?? []).map(a => ({ label: `Creating agent: ${a.name}`, status: "pending" as const })),
        ...(p.workflows ?? []).map(w => ({ label: `Creating workflow: ${w.name}`, status: "pending" as const })),
        ...(p.pages ?? []).map(pg => ({ label: `Generating page: ${pg.name}`, status: "pending" as const })),
        { label: "Saving Custom App record", status: "pending" },
      ];
      setBuildSteps(steps);

      let idx = 0;
      const tick = setInterval(() => {
        setBuildSteps(prev => prev.map((s, i) => {
          if (i < idx) return s;
          if (i === idx) return { ...s, status: "running" };
          return s;
        }));
        idx++;
        if (idx >= steps.length) clearInterval(tick);
      }, 600);

      const res = await apiRequest("POST", "/api/app-builder/build", { plan: p });
      clearInterval(tick);
      return res.json();
    },
    onSuccess: (data) => {
      setBuildResult(data);
      setBuildSteps(prev => prev.map(s => ({ ...s, status: "done" })));
      setPhase("done");
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/my-pages"] });
    },
    onError: (err: any) => {
      setBuildSteps(prev => prev.map(s => s.status === "running" ? { ...s, status: "error" } : s));
      toast({ title: "Build failed", description: err.message, variant: "destructive" });
      setPhase("plan");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/custom-apps/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      toast({ title: "App deleted" });
      setDeleteTarget(null);
    },
  });

  const enhancePlanMutation = useMutation({
    mutationFn: async ({ appId, prompt }: { appId: string; prompt: string }) => {
      setEnhancePhase("planning");
      const res = await apiRequest("POST", "/api/app-builder/enhance", { appId, prompt });
      return res.json();
    },
    onSuccess: (data) => {
      setEnhancePlan(data);
      setEnhancePhase("plan");
    },
    onError: (err: any) => {
      setEnhancePhase("prompt");
      toast({ title: "Planning failed", description: err.message, variant: "destructive" });
    },
  });

  const enhanceBuildMutation = useMutation({
    mutationFn: async ({ appId, plan }: { appId: string; plan: any }) => {
      setEnhancePhase("building");
      const steps: BuildStep[] = [
        ...(plan.agents ?? []).map((a: any) => ({ label: `Creating agent: ${a.name}`, status: "pending" as const })),
        ...(plan.workflows ?? []).map((w: any) => ({ label: `Creating workflow: ${w.name}`, status: "pending" as const })),
        ...(plan.pages ?? []).map((pg: any) => ({ label: `Generating page: ${pg.name}`, status: "pending" as const })),
        { label: "Updating app record", status: "pending" as const },
      ];
      setEnhanceSteps(steps);
      let idx = 0;
      const tick = setInterval(() => {
        setEnhanceSteps(prev => prev.map((s, i) => {
          if (i < idx) return s;
          if (i === idx) return { ...s, status: "running" };
          return s;
        }));
        idx++;
        if (idx >= steps.length) clearInterval(tick);
      }, 700);
      const res = await apiRequest("POST", "/api/app-builder/enhance/build", { appId, plan });
      clearInterval(tick);
      return res.json();
    },
    onSuccess: (data) => {
      setEnhanceResult(data);
      setEnhanceSteps(prev => prev.map(s => ({ ...s, status: "done" })));
      setEnhancePhase("done");
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/my-pages"] });
      refetchApps();
    },
    onError: (err: any) => {
      setEnhanceSteps(prev => prev.map(s => s.status === "running" ? { ...s, status: "error" } : s));
      toast({ title: "Enhancement failed", description: err.message, variant: "destructive" });
      setEnhancePhase("plan");
    },
  });

  function closeEnhanceDialog() {
    setEnhanceApp(null);
    setEnhancePrompt("");
    setEnhancePhase("prompt");
    setEnhancePlan(null);
    setEnhanceSteps([]);
    setEnhanceResult(null);
  }

  const editMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: typeof editForm }) => {
      const res = await apiRequest("PATCH", `/api/custom-apps/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      toast({ title: "App updated successfully" });
      setEditTarget(null);
    },
    onError: (err: any) => {
      toast({ title: "Update failed", description: err.message, variant: "destructive" });
    },
  });

  const shareMutation = useMutation({
    mutationFn: async ({ id, users }: { id: string; users: string[] }) => {
      const res = await apiRequest("PATCH", `/api/custom-apps/${id}/access`, { accessibleTo: users });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      toast({ title: "Access updated" });
      setShareDialogApp(null);
    },
  });

  function reset() {
    setPrompt("");
    setPlan(null);
    setBuildResult(null);
    setBuildSteps([]);
    setPhase("prompt");
  }

  const appPages = (app: CustomApp) =>
    allPages.filter(p => (app.pageIds ?? []).includes(p.id));

  return (
    <div className="min-h-screen bg-background flex flex-col" data-testid="page-app-builder">

      {/* ── PHASE: PROMPT ─────────────────────────────────────────────── */}
      {phase === "prompt" && (
        <div className="flex-1 flex flex-col items-center justify-start px-4 pt-12 pb-8">
          <div className="w-full max-w-2xl space-y-8 animate-in fade-in duration-500">

            {/* Hero */}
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
            </div>

            {/* Input container */}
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
                  size="sm"
                  className="rounded-xl"
                  disabled={!prompt.trim() || planMutation.isPending}
                  onClick={() => planMutation.mutate(prompt)}
                >
                  {planMutation.isPending ? (
                    <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Planning…</>
                  ) : (
                    <><Sparkles className="h-3.5 w-3.5 mr-1.5" /> Plan My App</>
                  )}
                </Button>
              </div>
            </div>

            {/* Example prompts */}
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Try an example</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {EXAMPLE_PROMPTS.map((ex, i) => (
                  <button
                    key={i}
                    data-testid={`button-example-prompt-${i}`}
                    onClick={() => setPrompt(ex.label)}
                    className="flex items-center gap-2.5 text-left p-3 rounded-xl border border-border hover:border-primary/40 hover:bg-muted/50 transition-all group"
                  >
                    <ex.icon className={`h-4 w-4 shrink-0 ${ex.color}`} />
                    <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors line-clamp-2">{ex.label}</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground ml-auto shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Existing apps section — shown below the hero */}
          {builtApps.length > 0 && (
            <div className="w-full max-w-2xl mt-12 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-sm flex items-center gap-2 text-muted-foreground uppercase tracking-wide">
                  <Layers className="h-4 w-4" />
                  Custom Apps ({builtApps.length})
                </h2>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {builtApps.map(app => {
                  const pages = appPages(app);
                  return (
                    <div key={app.id} className="group rounded-xl border border-border hover:border-primary/40 bg-card p-4 transition-all hover:shadow-sm" data-testid={`card-app-${app.id}`}>
                      <div className="flex items-start gap-3 mb-3">
                        <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                          <AppIcon icon={app.icon} className="h-4.5 w-4.5 text-primary" />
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
                                <ChevronRight className="h-3 w-3" />
                                {pg.name}
                              </div>
                            </Link>
                          ))}
                          {pages.length > 2 && (
                            <p className="text-xs text-muted-foreground pl-4">+{pages.length - 2} more</p>
                          )}
                        </div>
                      )}

                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full h-7 text-xs border-primary/30 text-primary hover:bg-primary/5 mb-1.5"
                        data-testid={`button-enhance-app-${app.id}`}
                        onClick={() => { setEnhanceApp(app); setEnhancePhase("prompt"); setEnhancePrompt(""); setEnhancePlan(null); setEnhanceSteps([]); setEnhanceResult(null); }}
                      >
                        <Wand2 className="h-3 w-3 mr-1.5" />
                        Enhance with AI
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

      {/* ── PHASE: PLAN REVIEW ────────────────────────────────────────── */}
      {phase === "plan" && plan && (
        <div className="flex-1 flex flex-col items-center px-4 pt-10 pb-8">
          <div className="w-full max-w-2xl space-y-5 animate-in fade-in duration-300">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-xl">Review Your App Plan</h2>
              <Button variant="outline" size="sm" onClick={reset} data-testid="button-plan-reset">Start Over</Button>
            </div>

            {/* App identity */}
            <div className="flex items-start gap-4 p-4 rounded-2xl border border-border bg-card">
              <div className="h-12 w-12 rounded-xl bg-primary flex items-center justify-center shrink-0 shadow-sm">
                <AppIcon icon={plan.icon} className="h-6 w-6 text-primary-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-lg leading-tight">{plan.appName}</p>
                <p className="text-sm text-muted-foreground mt-0.5">{plan.description}</p>
                <Badge variant="secondary" className="mt-2 text-xs font-mono">{plan.slug}</Badge>
              </div>
            </div>

            {/* Artifacts grid */}
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-blue-100 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/20 p-3">
                <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 mb-2 flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5" /> AI Agents
                  <span className="ml-auto bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded-full px-1.5 text-[10px] font-bold">{plan.agents?.length ?? 0}</span>
                </p>
                {(plan.agents ?? []).map((a, i) => (
                  <div key={i} className="py-1 border-t border-blue-100 dark:border-blue-900/50 first:border-0">
                    <p className="text-xs font-medium text-blue-800 dark:text-blue-200 truncate">{a.name}</p>
                    <p className="text-[11px] text-muted-foreground line-clamp-1">{a.description}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-violet-100 dark:border-violet-900 bg-violet-50/60 dark:bg-violet-950/20 p-3">
                <p className="text-xs font-semibold text-violet-700 dark:text-violet-300 mb-2 flex items-center gap-1.5">
                  <GitBranch className="h-3.5 w-3.5" /> Workflows
                  <span className="ml-auto bg-violet-100 dark:bg-violet-900 text-violet-700 dark:text-violet-300 rounded-full px-1.5 text-[10px] font-bold">{plan.workflows?.length ?? 0}</span>
                </p>
                {(plan.workflows ?? []).map((w, i) => (
                  <div key={i} className="py-1 border-t border-violet-100 dark:border-violet-900/50 first:border-0">
                    <p className="text-xs font-medium text-violet-800 dark:text-violet-200 truncate">{w.name}</p>
                    <p className="text-[11px] text-muted-foreground line-clamp-1">{w.description}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-emerald-100 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 p-3">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 mb-2 flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5" /> Pages
                  <span className="ml-auto bg-emerald-100 dark:bg-emerald-900 text-emerald-700 dark:text-emerald-300 rounded-full px-1.5 text-[10px] font-bold">{plan.pages?.length ?? 0}</span>
                </p>
                {(plan.pages ?? []).map((pg, i) => (
                  <div key={i} className="py-1 border-t border-emerald-100 dark:border-emerald-900/50 first:border-0">
                    <p className="text-xs font-medium text-emerald-800 dark:text-emerald-200 truncate">{pg.name}</p>
                    <p className="text-[11px] text-muted-foreground line-clamp-1">{pg.description}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              This will create {plan.agents?.length ?? 0} agent(s), {plan.workflows?.length ?? 0} workflow(s), and {plan.pages?.length ?? 0} page(s). Credit charges apply.
            </div>

            <div className="flex gap-3">
              <Button data-testid="button-build-app" className="flex-1 rounded-xl" onClick={() => buildMutation.mutate(plan)} disabled={buildMutation.isPending}>
                <Hammer className="h-4 w-4 mr-2" /> Build App Now
              </Button>
              <Button variant="outline" className="rounded-xl" onClick={reset} data-testid="button-cancel-plan">Cancel</Button>
            </div>
          </div>
        </div>
      )}

      {/* ── PHASE: BUILDING ────────────────────────────────────────────── */}
      {phase === "building" && (
        <div className="flex-1 flex flex-col items-center px-4 pt-16 pb-8">
          <div className="w-full max-w-2xl space-y-6 animate-in fade-in duration-300">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
                <Loader2 className="h-7 w-7 text-primary animate-spin" />
              </div>
              <p className="font-bold text-xl">Building your app…</p>
              <p className="text-sm text-muted-foreground">Creating agents, workflows, and pages</p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 space-y-1">
              {buildSteps.map((step, i) => (
                <div key={i} className="flex items-center gap-3 py-1.5 border-b border-border/40 last:border-0">
                  {step.status === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />}
                  {step.status === "running" && <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />}
                  {step.status === "pending" && <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30 shrink-0" />}
                  {step.status === "error" && <XCircle className="h-4 w-4 text-destructive shrink-0" />}
                  <span className={`text-sm ${step.status === "pending" ? "text-muted-foreground" : step.status === "error" ? "text-destructive" : "text-foreground"}`}>
                    {step.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── PHASE: DONE ────────────────────────────────────────────────── */}
      {phase === "done" && buildResult && (
        <div className="flex-1 flex flex-col items-center px-4 pt-16 pb-8">
          <div className="w-full max-w-2xl space-y-6 animate-in fade-in duration-300">
            <div className="text-center space-y-2">
              <div className="h-16 w-16 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
              </div>
              <h2 className="text-2xl font-bold">App Built & Validated!</h2>
              <p className="text-muted-foreground text-sm">
                <strong>{buildResult.app?.name}</strong> is ready — all agents, workflows, pages, and button bindings verified.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="flex items-center gap-3 p-4 rounded-xl border border-blue-100 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/20">
                <Bot className="h-5 w-5 text-blue-500 shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Agents</p>
                  <p className="font-bold text-lg text-blue-700 dark:text-blue-300">{buildResult.agentIds?.length ?? 0}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-4 rounded-xl border border-violet-100 dark:border-violet-900 bg-violet-50/60 dark:bg-violet-950/20">
                <GitBranch className="h-5 w-5 text-violet-500 shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Workflows</p>
                  <p className="font-bold text-lg text-violet-700 dark:text-violet-300">{buildResult.workflowIds?.length ?? 0}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-4 rounded-xl border border-emerald-100 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20">
                <FileText className="h-5 w-5 text-emerald-500 shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Pages</p>
                  <p className="font-bold text-lg text-emerald-700 dark:text-emerald-300">{buildResult.pageIds?.length ?? 0}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-4 rounded-xl border border-amber-100 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20">
                <ShieldCheck className="h-5 w-5 text-amber-500 shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Validated</p>
                  <p className="font-bold text-lg text-amber-700 dark:text-amber-300">
                    {(buildResult.buildLog ?? []).filter((l: any) => l.step?.startsWith("Validated")).length} pages
                  </p>
                </div>
              </div>
            </div>

            {/* Validation summary from buildLog */}
            {(() => {
              const validationSteps = (buildResult.buildLog ?? []).filter((l: any) => l.step?.startsWith("Validated"));
              const bindingSteps = validationSteps.filter((l: any) => l.step?.includes("linked"));
              const errors = (buildResult.buildLog ?? []).filter((l: any) => l.status === "error");
              return (
                <div className="space-y-2">
                  {bindingSteps.length > 0 && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-sm">
                      <p className="font-medium text-emerald-700 dark:text-emerald-300 mb-1 flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4" /> Button bindings auto-configured:
                      </p>
                      {bindingSteps.map((l: any, i: number) => (
                        <p key={i} className="text-xs text-emerald-600 dark:text-emerald-400">✓ {l.step}</p>
                      ))}
                    </div>
                  )}
                  {errors.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm">
                      <p className="font-medium text-amber-700 dark:text-amber-300 mb-1">Warnings:</p>
                      {errors.map((l: any, i: number) => (
                        <p key={i} className="text-xs text-amber-600 dark:text-amber-400">• {l.step}: {l.detail}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex gap-3 flex-wrap">
              <Button onClick={reset} variant="outline" className="rounded-xl" data-testid="button-build-another">
                <Plus className="h-4 w-4 mr-2" /> Build Another App
              </Button>
              <Button asChild className="rounded-xl" data-testid="button-view-pages">
                <Link href="/ai-agents">
                  <Eye className="h-4 w-4 mr-2" /> View AI Agents
                </Link>
              </Button>
              {buildResult.app?.id && (
                <Button
                  variant="outline"
                  className="rounded-xl"
                  data-testid="button-revalidate"
                  onClick={async () => {
                    const r = await fetch(`/api/custom-apps/${buildResult.app.id}/validate`, { method: "POST", credentials: "include" });
                    const d = await r.json();
                    if (r.ok) {
                      const msg = d.totalFixed > 0
                        ? `Fixed ${d.totalFixed} binding(s) across ${d.report.length} page(s)`
                        : `All ${d.report.length} page(s) validated — no issues found`;
                      alert(`Validation complete: ${msg}`);
                    }
                  }}
                >
                  <ShieldCheck className="h-4 w-4 mr-2" /> Re-validate
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Enhance dialog ───────────────────────────────────────────── */}
      <Dialog open={!!enhanceApp} onOpenChange={o => { if (!o) closeEnhanceDialog(); }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-primary" />
              Enhance App — {enhanceApp?.name}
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

              {/* ── Phase: PROMPT ── */}
              {(enhancePhase === "prompt" || enhancePhase === "planning") && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="enhance-prompt" className="text-sm font-medium">
                      What would you like to add or improve?
                    </Label>
                    <Textarea
                      id="enhance-prompt"
                      data-testid="input-enhance-prompt"
                      placeholder="e.g. Add a reporting page with monthly trend charts, an email notification agent, and a workflow to auto-alert managers on SLA breaches…"
                      className="min-h-[110px] resize-none text-sm"
                      value={enhancePrompt}
                      onChange={e => setEnhancePrompt(e.target.value)}
                      disabled={enhancePhase === "planning"}
                    />
                  </div>

                  {/* Example enhancement prompts */}
                  <div className="space-y-1.5">
                    <p className="text-xs text-muted-foreground font-medium">Quick ideas:</p>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {[
                        "Add a detailed analytics dashboard with monthly trend charts",
                        "Add an email notification agent and auto-alert workflow",
                        "Add a settings/configuration page for admin controls",
                        "Add an audit log page showing all activity history",
                        "Add a bulk import page with CSV upload and validation",
                        "Add a mobile-friendly summary page with KPI cards",
                      ].map((hint, i) => (
                        <button
                          key={i}
                          data-testid={`button-enhance-hint-${i}`}
                          onClick={() => setEnhancePrompt(hint)}
                          disabled={enhancePhase === "planning"}
                          className="text-left text-xs p-2.5 rounded-lg border bg-muted/30 hover:bg-muted/60 transition-colors text-muted-foreground hover:text-foreground disabled:opacity-50"
                        >
                          {hint}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ── Phase: PLANNING ── */}
              {enhancePhase === "planning" && (
                <div className="flex items-center gap-3 p-4 rounded-lg bg-primary/5 border border-primary/20">
                  <Loader2 className="h-5 w-5 text-primary animate-spin shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-primary">Planning enhancement…</p>
                    <p className="text-xs text-muted-foreground mt-0.5">Analysing current app and generating additions</p>
                  </div>
                </div>
              )}

              {/* ── Phase: PLAN REVIEW ── */}
              {enhancePhase === "plan" && enhancePlan && (
                <div className="space-y-3">
                  {/* Summary banner */}
                  <div className="flex items-start gap-2.5 p-3 rounded-lg bg-primary/5 border border-primary/20">
                    <Sparkles className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <p className="text-sm text-foreground">{enhancePlan.summary}</p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    {/* New Agents */}
                    <div className="rounded-lg border bg-blue-50/50 dark:bg-blue-950/20 p-3">
                      <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 mb-2 flex items-center gap-1.5">
                        <Bot className="h-3.5 w-3.5" />New Agents
                        <span className="ml-auto bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 rounded-full px-1.5 py-0.5 text-[10px] font-bold">
                          +{(enhancePlan.agents ?? []).length}
                        </span>
                      </p>
                      {(enhancePlan.agents ?? []).length === 0 ? (
                        <p className="text-xs text-muted-foreground italic">None</p>
                      ) : (enhancePlan.agents ?? []).map((a: any, i: number) => (
                        <div key={i} className="text-xs font-medium text-blue-800 dark:text-blue-200 truncate mb-1">{a.name}</div>
                      ))}
                    </div>

                    {/* New Workflows */}
                    <div className="rounded-lg border bg-violet-50/50 dark:bg-violet-950/20 p-3">
                      <p className="text-xs font-semibold text-violet-700 dark:text-violet-300 mb-2 flex items-center gap-1.5">
                        <GitBranch className="h-3.5 w-3.5" />New Workflows
                        <span className="ml-auto bg-violet-100 dark:bg-violet-900 text-violet-700 dark:text-violet-300 rounded-full px-1.5 py-0.5 text-[10px] font-bold">
                          +{(enhancePlan.workflows ?? []).length}
                        </span>
                      </p>
                      {(enhancePlan.workflows ?? []).length === 0 ? (
                        <p className="text-xs text-muted-foreground italic">None</p>
                      ) : (enhancePlan.workflows ?? []).map((w: any, i: number) => (
                        <div key={i} className="text-xs font-medium text-violet-800 dark:text-violet-200 truncate mb-1">{w.name}</div>
                      ))}
                    </div>

                    {/* New Pages */}
                    <div className="rounded-lg border bg-emerald-50/50 dark:bg-emerald-950/20 p-3">
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 mb-2 flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5" />New Pages
                        <span className="ml-auto bg-emerald-100 dark:bg-emerald-900 text-emerald-700 dark:text-emerald-300 rounded-full px-1.5 py-0.5 text-[10px] font-bold">
                          +{(enhancePlan.pages ?? []).length}
                        </span>
                      </p>
                      {(enhancePlan.pages ?? []).length === 0 ? (
                        <p className="text-xs text-muted-foreground italic">None</p>
                      ) : (enhancePlan.pages ?? []).map((pg: any, i: number) => (
                        <div key={i} className="text-xs font-medium text-emerald-800 dark:text-emerald-200 truncate mb-1">{pg.name}</div>
                      ))}
                    </div>
                  </div>

                  {(enhancePlan.agents ?? []).length + (enhancePlan.workflows ?? []).length + (enhancePlan.pages ?? []).length === 0 && (
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      No new artifacts planned — try rephrasing your prompt.
                    </div>
                  )}
                </div>
              )}

              {/* ── Phase: BUILDING ── */}
              {enhancePhase === "building" && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 mb-3">
                    <Loader2 className="h-4 w-4 text-primary animate-spin" />
                    <span className="text-sm font-medium text-primary">Building enhancements…</span>
                  </div>
                  {enhanceSteps.map((step, i) => (
                    <div key={i} className="flex items-center gap-3 py-1">
                      {step.status === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />}
                      {step.status === "running" && <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />}
                      {step.status === "pending" && <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30 shrink-0" />}
                      {step.status === "error" && <XCircle className="h-4 w-4 text-destructive shrink-0" />}
                      <span className={`text-sm ${step.status === "pending" ? "text-muted-foreground" : step.status === "error" ? "text-destructive" : "text-foreground"}`}>
                        {step.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* ── Phase: DONE ── */}
              {enhancePhase === "done" && enhanceResult && (
                <div className="space-y-4">
                  <div className="text-center py-4">
                    <div className="h-14 w-14 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto mb-3">
                      <CheckCircle2 className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <p className="font-semibold text-base">Enhancement Complete!</p>
                    <p className="text-xs text-muted-foreground mt-1">New artifacts have been added to <strong>{enhanceApp?.name}</strong></p>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900">
                      <Bot className="h-4 w-4 text-blue-500" />
                      <div>
                        <p className="text-[10px] text-muted-foreground">New agents</p>
                        <p className="font-bold text-sm text-blue-700 dark:text-blue-300">+{enhanceResult.newAgentIds?.length ?? 0}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-violet-50 dark:bg-violet-950/30 border border-violet-100 dark:border-violet-900">
                      <GitBranch className="h-4 w-4 text-violet-500" />
                      <div>
                        <p className="text-[10px] text-muted-foreground">New workflows</p>
                        <p className="font-bold text-sm text-violet-700 dark:text-violet-300">+{enhanceResult.newWorkflowIds?.length ?? 0}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900">
                      <FileText className="h-4 w-4 text-emerald-500" />
                      <div>
                        <p className="text-[10px] text-muted-foreground">New pages</p>
                        <p className="font-bold text-sm text-emerald-700 dark:text-emerald-300">+{enhanceResult.newPageIds?.length ?? 0}</p>
                      </div>
                    </div>
                  </div>

                  {(enhanceResult.buildLog ?? []).some((l: any) => l.status === "error") && (
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs">
                      <p className="font-medium text-amber-700 dark:text-amber-300 mb-1">Some steps had warnings:</p>
                      {enhanceResult.buildLog.filter((l: any) => l.status === "error").map((l: any, i: number) => (
                        <p key={i} className="text-amber-600 dark:text-amber-400">• {l.step}: {l.detail}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </ScrollArea>

          <DialogFooter className="pt-3 border-t mt-2 shrink-0">
            {/* PROMPT phase */}
            {enhancePhase === "prompt" && (
              <>
                <Button variant="outline" onClick={closeEnhanceDialog} data-testid="button-enhance-cancel">Cancel</Button>
                <Button
                  data-testid="button-enhance-plan"
                  disabled={!enhancePrompt.trim()}
                  onClick={() => enhanceApp && enhancePlanMutation.mutate({ appId: enhanceApp.id, prompt: enhancePrompt })}
                >
                  <Sparkles className="h-4 w-4 mr-2" />
                  Plan Enhancement
                </Button>
              </>
            )}

            {/* PLANNING phase */}
            {enhancePhase === "planning" && (
              <Button disabled>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />Planning…
              </Button>
            )}

            {/* PLAN phase */}
            {enhancePhase === "plan" && (
              <>
                <Button variant="outline" onClick={() => setEnhancePhase("prompt")} data-testid="button-enhance-revise">
                  Revise Prompt
                </Button>
                <Button
                  data-testid="button-enhance-build"
                  disabled={(enhancePlan?.agents ?? []).length + (enhancePlan?.workflows ?? []).length + (enhancePlan?.pages ?? []).length === 0}
                  onClick={() => enhanceApp && enhanceBuildMutation.mutate({ appId: enhanceApp.id, plan: enhancePlan })}
                >
                  <Hammer className="h-4 w-4 mr-2" />
                  Apply Enhancement
                </Button>
              </>
            )}

            {/* BUILDING phase */}
            {enhancePhase === "building" && (
              <Button disabled>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />Building…
              </Button>
            )}

            {/* DONE phase */}
            {enhancePhase === "done" && (
              <>
                <Button variant="outline"
                  data-testid="button-enhance-again"
                  onClick={() => { setEnhancePhase("prompt"); setEnhancePrompt(""); setEnhancePlan(null); setEnhanceSteps([]); setEnhanceResult(null); }}
                >
                  <Wand2 className="h-4 w-4 mr-2" />Enhance Again
                </Button>
                <Button onClick={closeEnhanceDialog} data-testid="button-enhance-done">Done</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Edit dialog ──────────────────────────────────────────────── */}
      <Dialog open={!!editTarget} onOpenChange={o => { if (!o) setEditTarget(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-primary" />
              Edit App — {editTarget?.name}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Live icon preview */}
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

            {/* Name */}
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">App Name</Label>
              <Input
                id="edit-name"
                data-testid="input-edit-name"
                value={editForm.name}
                onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                placeholder="My Custom App"
              />
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label htmlFor="edit-description">Description</Label>
              <Textarea
                id="edit-description"
                data-testid="input-edit-description"
                value={editForm.description}
                onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))}
                placeholder="What does this app do?"
                className="resize-none min-h-[72px]"
              />
            </div>

            {/* Icon + Status row */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Icon</Label>
                <Select value={editForm.icon} onValueChange={v => setEditForm(f => ({ ...f, icon: v }))}>
                  <SelectTrigger data-testid="select-edit-icon">
                    <SelectValue>
                      <span className="flex items-center gap-2">
                        <AppIcon icon={editForm.icon} className="h-3.5 w-3.5" />
                        {ICON_OPTIONS.find(o => o.value === editForm.icon)?.label ?? editForm.icon}
                      </span>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>
                        <span className="flex items-center gap-2">
                          <AppIcon icon={opt.value} className="h-3.5 w-3.5 text-muted-foreground" />
                          {opt.label}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select value={editForm.status} onValueChange={v => setEditForm(f => ({ ...f, status: v }))}>
                  <SelectTrigger data-testid="select-edit-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Read-only artifact summary */}
            {editTarget && (
              <div className="flex flex-wrap gap-2 pt-1">
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground bg-muted/50 px-2 py-1 rounded-md border">
                  <Bot className="h-3 w-3" /> {(editTarget.agentIds ?? []).length} agents
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground bg-muted/50 px-2 py-1 rounded-md border">
                  <GitBranch className="h-3 w-3" /> {(editTarget.workflowIds ?? []).length} workflows
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground bg-muted/50 px-2 py-1 rounded-md border">
                  <FileText className="h-3 w-3" /> {(editTarget.pageIds ?? []).length} pages
                </span>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} data-testid="button-cancel-edit">
              Cancel
            </Button>
            <Button
              data-testid="button-save-edit"
              disabled={editMutation.isPending || !editForm.name.trim()}
              onClick={() => editTarget && editMutation.mutate({ id: editTarget.id, data: editForm })}
            >
              {editMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Share dialog */}
      <Dialog open={!!shareDialogApp} onOpenChange={() => setShareDialogApp(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Share2 className="h-4 w-4 text-primary" />
              Share Access — {shareDialogApp?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label htmlFor="share-users" className="text-sm">
              Enter user email addresses or IDs (comma-separated)
            </Label>
            <Input
              id="share-users"
              data-testid="input-share-users"
              placeholder="user@example.com, user2@example.com"
              value={shareUsers}
              onChange={e => setShareUsers(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              These users will see this app and its pages in their sidebar under Custom Apps.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShareDialogApp(null)}>Cancel</Button>
            <Button
              data-testid="button-confirm-share"
              disabled={shareMutation.isPending}
              onClick={() => {
                if (!shareDialogApp) return;
                const users = shareUsers.split(",").map(s => s.trim()).filter(Boolean);
                shareMutation.mutate({ id: shareDialogApp.id, users });
              }}
            >
              {shareMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Update Access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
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
