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
  Clock, Settings, Globe, Zap, Pencil,
} from "lucide-react";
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
  "Leave management app with approval workflows, leave balance tracking, and team calendar",
  "Inventory management system with stock tracking, supplier orders, and low-stock alerts",
  "Customer support portal with ticket management, SLA tracking, and agent performance dashboard",
  "Project management tool with task tracking, team workload view, and milestone reporting",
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
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex items-start gap-4">
        <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
          <Hammer className="h-6 w-6 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">App Builder</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Describe your app in plain language — Zyphos will create the AI Agents, Workflows, and Pages automatically.
          </p>
        </div>
      </div>

      {/* ── PHASE: PROMPT ─────────────────────────────────────────────── */}
      {phase === "prompt" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                Describe Your App
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea
                data-testid="input-app-prompt"
                placeholder="e.g. A leave management app where employees apply for leave, managers approve, and HR tracks balances and team calendars..."
                className="min-h-[140px] resize-none text-sm"
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
              />
              <Button
                data-testid="button-plan-app"
                className="w-full"
                disabled={!prompt.trim() || planMutation.isPending}
                onClick={() => planMutation.mutate(prompt)}
              >
                {planMutation.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Planning your app…</>
                ) : (
                  <><Sparkles className="h-4 w-4 mr-2" /> Plan My App</>
                )}
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Examples</p>
            {EXAMPLE_PROMPTS.map((ex, i) => (
              <button
                key={i}
                data-testid={`button-example-prompt-${i}`}
                onClick={() => setPrompt(ex)}
                className="w-full text-left text-xs p-3 rounded-lg border bg-muted/30 hover:bg-muted/60 transition-colors text-muted-foreground hover:text-foreground"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── PHASE: PLAN REVIEW ────────────────────────────────────────── */}
      {phase === "plan" && plan && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-lg">Review App Plan</h2>
            <Button variant="outline" size="sm" onClick={reset} data-testid="button-plan-reset">
              Start Over
            </Button>
          </div>

          {/* App info */}
          <Card>
            <CardContent className="pt-5 flex items-start gap-4">
              <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <AppIcon icon={plan.icon} className="h-6 w-6 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-lg leading-tight">{plan.appName}</p>
                <p className="text-sm text-muted-foreground mt-1">{plan.description}</p>
                <Badge variant="secondary" className="mt-2 text-xs">{plan.slug}</Badge>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-3">
            {/* Agents */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Bot className="h-4 w-4 text-blue-500" />
                  AI Agents
                  <Badge className="ml-auto text-xs" variant="secondary">{plan.agents?.length ?? 0}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(plan.agents ?? []).map((a, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 truncate">{a.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{a.description}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Workflows */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-violet-500" />
                  Workflows
                  <Badge className="ml-auto text-xs" variant="secondary">{plan.workflows?.length ?? 0}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(plan.workflows ?? []).map((w, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-violet-50 dark:bg-violet-950/30 border border-violet-100 dark:border-violet-900">
                    <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">{w.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{w.description}</p>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {(w.agentNames ?? []).map((n, j) => (
                        <span key={j} className="text-[10px] px-1.5 py-0.5 bg-violet-100 dark:bg-violet-900/40 text-violet-600 dark:text-violet-300 rounded">
                          {n.replace(/_Agent$/, "")}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Pages */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FileText className="h-4 w-4 text-emerald-500" />
                  Pages
                  <Badge className="ml-auto text-xs" variant="secondary">{plan.pages?.length ?? 0}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(plan.pages ?? []).map((pg, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900">
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{pg.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{pg.description}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            This will create {plan.agents?.length ?? 0} AI agent(s), {plan.workflows?.length ?? 0} workflow(s), and {plan.pages?.length ?? 0} page(s). Credit charges apply.
          </div>

          <div className="flex gap-3">
            <Button
              data-testid="button-build-app"
              className="flex-1"
              onClick={() => buildMutation.mutate(plan)}
              disabled={buildMutation.isPending}
            >
              <Hammer className="h-4 w-4 mr-2" />
              Build App Now
            </Button>
            <Button variant="outline" onClick={reset} data-testid="button-cancel-plan">
              Cancel
            </Button>
          </div>
        </div>
      )}

      {/* ── PHASE: BUILDING ────────────────────────────────────────────── */}
      {phase === "building" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Loader2 className="h-4 w-4 text-primary animate-spin" />
              Building your app…
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {buildSteps.map((step, i) => (
              <div key={i} className="flex items-center gap-3 py-1.5">
                {step.status === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />}
                {step.status === "running" && <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />}
                {step.status === "pending" && <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30 shrink-0" />}
                {step.status === "error" && <XCircle className="h-4 w-4 text-destructive shrink-0" />}
                <span className={`text-sm ${step.status === "pending" ? "text-muted-foreground" : step.status === "error" ? "text-destructive" : "text-foreground"}`}>
                  {step.label}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* ── PHASE: DONE ────────────────────────────────────────────────── */}
      {phase === "done" && buildResult && (
        <div className="space-y-5">
          <div className="text-center py-6">
            <div className="h-16 w-16 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <h2 className="text-xl font-bold">App Built Successfully!</h2>
            <p className="text-muted-foreground text-sm mt-1">
              <strong>{buildResult.app?.name}</strong> is ready. All agents, workflows, and pages have been created.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex items-center gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900">
              <Bot className="h-5 w-5 text-blue-500" />
              <div>
                <p className="text-xs text-muted-foreground">Agents created</p>
                <p className="font-bold text-blue-700 dark:text-blue-300">{buildResult.agentIds?.length ?? 0}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 p-3 rounded-lg bg-violet-50 dark:bg-violet-950/30 border border-violet-100 dark:border-violet-900">
              <GitBranch className="h-5 w-5 text-violet-500" />
              <div>
                <p className="text-xs text-muted-foreground">Workflows created</p>
                <p className="font-bold text-violet-700 dark:text-violet-300">{buildResult.workflowIds?.length ?? 0}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900">
              <FileText className="h-5 w-5 text-emerald-500" />
              <div>
                <p className="text-xs text-muted-foreground">Pages generated</p>
                <p className="font-bold text-emerald-700 dark:text-emerald-300">{buildResult.pageIds?.length ?? 0}</p>
              </div>
            </div>
          </div>

          {(buildResult.buildLog ?? []).some((l: any) => l.status === "error") && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm">
              <p className="font-medium text-amber-700 dark:text-amber-300 mb-1">Some steps had warnings:</p>
              {buildResult.buildLog.filter((l: any) => l.status === "error").map((l: any, i: number) => (
                <p key={i} className="text-xs text-amber-600 dark:text-amber-400">• {l.step}: {l.detail}</p>
              ))}
            </div>
          )}

          <div className="flex gap-3">
            <Button onClick={reset} variant="outline" data-testid="button-build-another">
              <Plus className="h-4 w-4 mr-2" />
              Build Another App
            </Button>
            <Button asChild data-testid="button-view-pages">
              <Link href="/ai-agents">
                <Eye className="h-4 w-4 mr-2" />
                View AI Agents
              </Link>
            </Button>
          </div>
        </div>
      )}

      {/* ── EXISTING APPS ─────────────────────────────────────────────── */}
      {builtApps.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Layers className="h-4 w-4 text-muted-foreground" />
              Custom Apps ({builtApps.length})
            </h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {builtApps.map(app => {
              const pages = appPages(app);
              return (
                <Card key={app.id} className="group hover:shadow-md transition-shadow" data-testid={`card-app-${app.id}`}>
                  <CardContent className="pt-4 pb-3">
                    <div className="flex items-start gap-3 mb-3">
                      <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                        <AppIcon icon={app.icon} className="h-5 w-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm truncate">{app.name}</p>
                        <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{app.description}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1 mb-3">
                      <Badge variant="secondary" className="text-[10px]">
                        <Bot className="h-2.5 w-2.5 mr-1" />
                        {(app.agentIds ?? []).length} agents
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        <GitBranch className="h-2.5 w-2.5 mr-1" />
                        {(app.workflowIds ?? []).length} workflows
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        <FileText className="h-2.5 w-2.5 mr-1" />
                        {(app.pageIds ?? []).length} pages
                      </Badge>
                    </div>

                    {pages.length > 0 && (
                      <div className="space-y-1 mb-3">
                        {pages.slice(0, 3).map(pg => (
                          <Link key={pg.id} href={`/pages/${pg.slug}`}>
                            <div className="flex items-center gap-1.5 text-xs text-primary hover:underline py-0.5 cursor-pointer">
                              <ChevronRight className="h-3 w-3" />
                              {pg.name}
                            </div>
                          </Link>
                        ))}
                        {pages.length > 3 && (
                          <p className="text-xs text-muted-foreground pl-4">+{pages.length - 3} more</p>
                        )}
                      </div>
                    )}

                    <div className="flex gap-1.5 mt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 h-7 text-xs"
                        data-testid={`button-edit-app-${app.id}`}
                        onClick={() => {
                          setEditTarget(app);
                          setEditForm({
                            name: app.name,
                            description: app.description ?? "",
                            icon: app.icon ?? "AppWindow",
                            status: app.status ?? "active",
                          });
                        }}
                      >
                        <Pencil className="h-3 w-3 mr-1" />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        data-testid={`button-share-app-${app.id}`}
                        onClick={() => {
                          setShareDialogApp(app);
                          setShareUsers((app.accessibleTo ?? []).join(", "));
                        }}
                      >
                        <Share2 className="h-3 w-3 mr-1" />
                        Share
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs text-destructive hover:text-destructive"
                        data-testid={`button-delete-app-${app.id}`}
                        onClick={() => setDeleteTarget(app)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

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
