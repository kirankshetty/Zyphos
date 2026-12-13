import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  AppWindow, Bot, GitBranch, FileText, Wand2, Pencil, Share2, Trash2,
  ExternalLink, ArrowLeft, CheckCircle2, XCircle, Loader2, Sparkles,
  Hammer, Plus, ChevronRight, Users, BarChart3, Briefcase, Package,
  CalendarDays, ShoppingCart, Truck, HeartPulse, BookOpen, Clock,
  Settings, Globe, Zap, Layers, AlertTriangle, MessageSquarePlus,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { getModelLabel } from "@/components/model-selector";
import type { CustomApp } from "@shared/schema";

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

type StepStatus = "pending" | "running" | "done" | "error";
type BuildLogEntry = { step: string; status: StepStatus; detail?: string };

async function consumeSSE(
  url: string, body: any,
  onStep: (event: BuildLogEntry) => void,
  onDone: (result: any) => void,
  onError: (message: string) => void,
) {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "include" });
  } catch (e: any) { onError(e.message || "Network error"); return; }
  if (!response.ok) {
    const err = await response.json().catch(() => ({ message: "Request failed" }));
    onError(err.message || "Build failed"); return;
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
      } catch { /* ignore */ }
    }
  }
}

export default function AppDetailPage({ id }: { id: string }) {
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const { data, isLoading, refetch } = useQuery<{ app: CustomApp; pages: any[]; agents: any[]; workflows: any[] }>({
    queryKey: ["/api/custom-apps", id, "full"],
    queryFn: async () => {
      const res = await fetch(`/api/custom-apps/${id}/full`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load app");
      return res.json();
    },
  });

  // Enhance dialog
  const [enhanceOpen, setEnhanceOpen] = useState(false);
  const [enhancePrompt, setEnhancePrompt] = useState("");
  const [enhancePhase, setEnhancePhase] = useState<"prompt" | "planning" | "plan" | "building" | "done">("prompt");
  const [enhancePlan, setEnhancePlan] = useState<any>(null);
  const [enhanceLog, setEnhanceLog] = useState<BuildLogEntry[]>([]);
  const [enhanceResult, setEnhanceResult] = useState<any>(null);

  // Modify-existing mode (inside enhance dialog)
  const [modifyMode, setModifyMode] = useState<"add" | "modify">("add");
  const [modifyType, setModifyType] = useState<"page" | "agent">("page");
  const [modifyTargetId, setModifyTargetId] = useState("");
  const [modifyInstruction, setModifyInstruction] = useState("");
  const [modifyLoading, setModifyLoading] = useState(false);
  const [modifyResult, setModifyResult] = useState<{ success: boolean; message: string } | null>(null);

  // Edit dialog
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", description: "", icon: "AppWindow", status: "active" });

  // Share dialog
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUsers, setShareUsers] = useState("");

  // Delete
  const [deleteOpen, setDeleteOpen] = useState(false);

  function upsertStep(prev: BuildLogEntry[], entry: BuildLogEntry): BuildLogEntry[] {
    const idx = prev.findIndex(e => e.step === entry.step);
    if (idx >= 0) return prev.map((e, i) => i === idx ? entry : e);
    return [...prev, entry];
  }

  function StepIcon({ status }: { status: StepStatus }) {
    if (status === "done") return <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />;
    if (status === "running") return <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />;
    if (status === "error") return <XCircle className="h-4 w-4 text-destructive shrink-0" />;
    return <div className="h-4 w-4 rounded-full border-2 border-muted-foreground/30 shrink-0" />;
  }

  const enhancePlanMutation = useMutation({
    mutationFn: async (p: string) => {
      const res = await apiRequest("POST", "/api/app-builder/enhance", { appId: id, prompt: p });
      return res.json();
    },
    onMutate: () => setEnhancePhase("planning"),
    onSuccess: (d) => { setEnhancePlan(d); setEnhancePhase("plan"); },
    onError: (err: any) => { setEnhancePhase("prompt"); toast({ title: "Planning failed", description: err.message, variant: "destructive" }); },
  });

  async function startEnhanceBuild(planToUse: any) {
    setEnhancePhase("building");
    setEnhanceLog([]);
    await consumeSSE(
      "/api/app-builder/enhance/build-stream", { appId: id, plan: { ...planToUse, prompt: enhancePrompt } },
      (entry) => setEnhanceLog(prev => upsertStep(prev, entry)),
      (result) => {
        setEnhanceResult(result); setEnhancePhase("done");
        queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
        refetch();
      },
      (msg) => { toast({ title: msg, variant: "destructive" }); setEnhancePhase("plan"); },
    );
  }

  function closeEnhance() {
    setEnhanceOpen(false); setEnhancePrompt(""); setEnhancePhase("prompt");
    setEnhancePlan(null); setEnhanceLog([]); setEnhanceResult(null);
    setModifyMode("add"); setModifyTargetId(""); setModifyInstruction(""); setModifyResult(null);
  }

  async function runModifyExisting() {
    if (!modifyTargetId || !modifyInstruction.trim()) return;
    setModifyLoading(true);
    setModifyResult(null);
    try {
      const url = modifyType === "page"
        ? `/api/custom-pages/${modifyTargetId}/modify-with-ai`
        : `/api/ai-agents/${modifyTargetId}/modify-with-ai`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ instruction: modifyInstruction, appId: id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setModifyResult({ success: false, message: data.message || "Modification failed" });
      } else {
        setModifyResult({ success: true, message: modifyType === "page" ? `Page updated successfully` : `Agent updated successfully` });
        toast({ title: "Done!", description: modifyType === "page" ? "Page has been modified by AI" : "Agent has been updated by AI" });
        refetch();
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      }
    } catch (e: any) {
      setModifyResult({ success: false, message: e.message });
    } finally {
      setModifyLoading(false);
    }
  }

  const editMutation = useMutation({
    mutationFn: async (form: typeof editForm) => {
      const res = await apiRequest("PATCH", `/api/custom-apps/${id}`, form);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "App updated" }); setEditOpen(false);
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] }); refetch();
    },
    onError: (err: any) => toast({ title: "Update failed", description: err.message, variant: "destructive" }),
  });

  const shareMutation = useMutation({
    mutationFn: async (users: string[]) => {
      const res = await apiRequest("PATCH", `/api/custom-apps/${id}/access`, { accessibleTo: users });
      return res.json();
    },
    onSuccess: () => { toast({ title: "Access updated" }); setShareOpen(false); refetch(); },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => { await apiRequest("DELETE", `/api/custom-apps/${id}`); },
    onSuccess: () => {
      toast({ title: "App deleted" });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      navigate("/app-builder");
    },
  });

  const validateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/custom-apps/${id}/validate`, { method: "POST", credentials: "include" });
      return res.json();
    },
    onSuccess: (d) => {
      const msg = d.totalFixed > 0 ? `Fixed ${d.totalFixed} binding(s) across ${d.report?.length ?? 0} page(s)` : `All pages validated — no binding issues`;
      toast({ title: "Validation complete", description: msg });
      refetch();
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center space-y-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Loading app…</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center space-y-3">
          <AlertTriangle className="h-8 w-8 text-destructive mx-auto" />
          <p className="font-semibold">App not found</p>
          <Button variant="outline" onClick={() => navigate("/app-builder")}><ArrowLeft className="h-4 w-4 mr-2" />Back to App Builder</Button>
        </div>
      </div>
    );
  }

  const { app, pages, agents, workflows } = data;

  return (
    <div className="flex flex-col min-h-screen bg-background" data-testid="page-app-detail">
      {/* Header */}
      <div className="border-b bg-card px-6 py-4">
        <div className="max-w-5xl mx-auto">
          <Link href="/app-builder">
            <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors mb-3" data-testid="link-back-to-builder">
              <ArrowLeft className="h-3.5 w-3.5" />App Builder
            </button>
          </Link>

          <div className="flex items-start gap-4">
            <div className="h-14 w-14 rounded-2xl bg-primary flex items-center justify-center shadow-sm shrink-0">
              <AppIcon icon={app.icon} className="h-7 w-7 text-primary-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-bold text-2xl" data-testid="text-app-name">{app.name}</h1>
                <Badge variant={app.status === "active" ? "default" : "secondary"} className="text-xs">
                  {app.status === "active" ? "Active" : "Inactive"}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">{app.description}</p>
              <div className="flex flex-wrap gap-2 mt-2">
                <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 border border-blue-100 dark:border-blue-900">
                  <Bot className="h-3 w-3" />{agents.length} agents
                </span>
                <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-300 border border-violet-100 dark:border-violet-900">
                  <GitBranch className="h-3 w-3" />{workflows.length} workflows
                </span>
                <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-900">
                  <FileText className="h-3 w-3" />{pages.length} pages
                </span>
                <Badge variant="outline" className="text-xs font-mono">{app.slug}</Badge>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-2 shrink-0 flex-wrap">
              <Button size="sm" onClick={() => { setEnhanceOpen(true); setEnhancePhase("prompt"); setEnhancePrompt(""); setEnhancePlan(null); setEnhanceLog([]); setEnhanceResult(null); }}
                data-testid="button-enhance-app">
                <Wand2 className="h-3.5 w-3.5 mr-1.5" />Enhance
              </Button>
              <Button size="sm" variant="outline" onClick={() => validateMutation.mutate()} disabled={validateMutation.isPending}
                data-testid="button-validate-app">
                {validateMutation.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}Validate
              </Button>
              <Button size="sm" variant="outline" data-testid="button-edit-app"
                onClick={() => { setEditForm({ name: app.name, description: app.description ?? "", icon: app.icon ?? "AppWindow", status: app.status ?? "active" }); setEditOpen(true); }}>
                <Pencil className="h-3.5 w-3.5 mr-1.5" />Edit
              </Button>
              <Button size="sm" variant="outline" data-testid="button-share-app"
                onClick={() => { setShareUsers((app.accessibleTo ?? []).join(", ")); setShareOpen(true); }}>
                <Share2 className="h-3.5 w-3.5 mr-1.5" />Share
              </Button>
              <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" data-testid="button-delete-app"
                onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {app.prompt && (
            <div className="mt-3 p-2.5 rounded-lg bg-muted/50 border text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Build prompt: </span>{app.prompt}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex-1 px-6 py-6">
        <div className="max-w-5xl mx-auto">
          <Tabs defaultValue="pages">
            <TabsList className="mb-5">
              <TabsTrigger value="pages" data-testid="tab-pages">
                <FileText className="h-3.5 w-3.5 mr-1.5" />Pages ({pages.length})
              </TabsTrigger>
              <TabsTrigger value="agents" data-testid="tab-agents">
                <Bot className="h-3.5 w-3.5 mr-1.5" />Agents ({agents.length})
              </TabsTrigger>
              <TabsTrigger value="workflows" data-testid="tab-workflows">
                <GitBranch className="h-3.5 w-3.5 mr-1.5" />Workflows ({workflows.length})
              </TabsTrigger>
            </TabsList>

            {/* Pages tab */}
            <TabsContent value="pages">
              {pages.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground">
                  <FileText className="h-10 w-10 mx-auto mb-3 opacity-30" />
                  <p className="font-medium">No pages yet</p>
                  <p className="text-sm mt-1">Use "Enhance" to add pages to this app</p>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {pages.map((pg: any) => {
                    const sections = pg.content?.sections ?? [];
                    const eventBindings = pg.eventBindings ?? [];
                    const hasBindings = eventBindings.length > 0;
                    const bindingHealth = hasBindings ? "healthy" : sections.some((s: any) => s.type === "form" || s.type === "action-bar") ? "warning" : "ok";

                    return (
                      <Card key={pg.id} className="hover:border-primary/40 transition-colors group" data-testid={`card-page-${pg.id}`}>
                        <CardContent className="p-4">
                          <div className="flex items-start gap-3 mb-3">
                            <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-center shrink-0">
                              <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="font-semibold text-sm truncate">{pg.name}</p>
                              <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{pg.description}</p>
                            </div>
                          </div>

                          {/* Binding health badge */}
                          <div className="flex flex-wrap gap-1.5 mb-3">
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                              {sections.length} sections
                            </span>
                            {hasBindings ? (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="h-2.5 w-2.5" />{eventBindings.length} binding(s)
                              </span>
                            ) : bindingHealth === "warning" ? (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="h-2.5 w-2.5" />No bindings
                              </span>
                            ) : null}
                            <Badge variant={pg.publishStatus === "published" ? "default" : "secondary"} className="text-[10px] px-1.5 py-0.5 h-auto">
                              {pg.publishStatus}
                            </Badge>
                          </div>

                          <Link href={`/pages/${pg.slug}`}>
                            <Button size="sm" variant="outline" className="w-full h-7 text-xs group-hover:border-primary/40" data-testid={`button-open-page-${pg.id}`}>
                              <ExternalLink className="h-3 w-3 mr-1.5" />Open Page
                            </Button>
                          </Link>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {/* Agents tab */}
            <TabsContent value="agents">
              {agents.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground">
                  <Bot className="h-10 w-10 mx-auto mb-3 opacity-30" />
                  <p className="font-medium">No agents yet</p>
                  <p className="text-sm mt-1">Use "Enhance" to add agents to this app</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {agents.map((agent: any) => (
                    <Card key={agent.id} data-testid={`card-agent-${agent.id}`}>
                      <CardContent className="p-4">
                        <div className="flex items-start gap-3">
                          <div className="h-9 w-9 rounded-lg bg-blue-50 dark:bg-blue-950/30 flex items-center justify-center shrink-0">
                            <Bot className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-sm">{agent.name}</p>
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4">{getModelLabel(agent.model || "platform:standard")}</Badge>
                              {agent.isActive ? (
                                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 className="h-2.5 w-2.5" />Active
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">Inactive</span>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">{agent.description}</p>
                            {agent.systemPrompt && (
                              <p className="text-xs text-muted-foreground mt-1.5 line-clamp-2 bg-muted/50 rounded px-2 py-1 border font-mono">
                                {agent.systemPrompt.slice(0, 140)}{agent.systemPrompt.length > 140 ? "…" : ""}
                              </p>
                            )}
                          </div>
                          <Link href="/ai-agents">
                            <Button size="sm" variant="ghost" className="h-7 text-xs shrink-0" data-testid={`button-manage-agent-${agent.id}`}>
                              <Settings className="h-3.5 w-3.5 mr-1" />Manage
                            </Button>
                          </Link>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* Workflows tab */}
            <TabsContent value="workflows">
              {workflows.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground">
                  <GitBranch className="h-10 w-10 mx-auto mb-3 opacity-30" />
                  <p className="font-medium">No workflows yet</p>
                  <p className="text-sm mt-1">Use "Enhance" to add orchestration workflows</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {workflows.map((wf: any) => {
                    const steps = wf.steps ?? [];
                    return (
                      <Card key={wf.id} data-testid={`card-workflow-${wf.id}`}>
                        <CardContent className="p-4">
                          <div className="flex items-start gap-3">
                            <div className="h-9 w-9 rounded-lg bg-violet-50 dark:bg-violet-950/30 flex items-center justify-center shrink-0">
                              <GitBranch className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-semibold text-sm">{wf.name}</p>
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4">{wf.orchestrationType || "sequential"}</Badge>
                                <Badge variant={wf.publishStatus === "published" ? "default" : "secondary"} className="text-[10px] px-1.5 py-0 h-4">
                                  {wf.publishStatus || "draft"}
                                </Badge>
                              </div>
                              <p className="text-xs text-muted-foreground mt-1">{wf.description}</p>
                              {steps.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-2">
                                  {steps.map((step: any, i: number) => (
                                    <span key={i} className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-300 border border-violet-100 dark:border-violet-900">
                                      {i + 1}. {step.name || step.agentName}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <Link href="/orchestrator">
                              <Button size="sm" variant="ghost" className="h-7 text-xs shrink-0" data-testid={`button-manage-workflow-${wf.id}`}>
                                <Settings className="h-3.5 w-3.5 mr-1" />Manage
                              </Button>
                            </Link>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* ── ENHANCE DIALOG ───────────────────────────────────────────── */}
      <Dialog open={enhanceOpen} onOpenChange={o => { if (!o) closeEnhance(); }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-primary" />Enhance — {app.name}
            </DialogTitle>
          </DialogHeader>

          <ScrollArea className="flex-1 overflow-y-auto pr-1">
            <div className="space-y-4 py-1">

              {/* Mode toggle — only show when not actively building */}
              {(enhancePhase === "prompt" || enhancePhase === "planning") && (
                <div className="flex rounded-lg border overflow-hidden text-xs font-medium">
                  <button
                    onClick={() => { setModifyMode("add"); setModifyResult(null); }}
                    className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 transition-colors ${modifyMode === "add" ? "bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:text-foreground"}`}
                    data-testid="button-mode-add">
                    <Plus className="h-3.5 w-3.5" />Add New Components
                  </button>
                  <button
                    onClick={() => {
                      setModifyMode("modify");
                      setModifyResult(null);
                      // Pre-fill instruction from whatever was typed in Add New box
                      if (enhancePrompt.trim() && !modifyInstruction.trim()) {
                        setModifyInstruction(enhancePrompt.trim());
                      }
                      // Auto-select first page if nothing selected yet
                      if (!modifyTargetId && pages.length > 0) {
                        setModifyTargetId(pages[0].id);
                      }
                    }}
                    className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 transition-colors ${modifyMode === "modify" ? "bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:text-foreground"}`}
                    data-testid="button-mode-modify">
                    <Pencil className="h-3.5 w-3.5" />Modify Existing
                  </button>
                </div>
              )}

              {/* Smart hint: suggest Modify Existing when prompt looks like a modification */}
              {modifyMode === "add" && (enhancePhase === "prompt" || enhancePhase === "planning") &&
                /\b(remove|replace|change|update|rename|delete|switch|swap|instead|modify|edit|fix|adjust|convert)\b/i.test(enhancePrompt) && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <div>
                    Your prompt looks like a modification request. Use{" "}
                    <button className="font-semibold underline underline-offset-2 hover:opacity-80"
                      onClick={() => {
                        setModifyMode("modify");
                        setModifyResult(null);
                        if (enhancePrompt.trim()) setModifyInstruction(enhancePrompt.trim());
                        if (!modifyTargetId && pages.length > 0) setModifyTargetId(pages[0].id);
                      }}>
                      Modify Existing
                    </button>
                    {" "}to change an existing page or agent.
                  </div>
                </div>
              )}

              {/* Prompt history */}
              {(app.enhanceHistory ?? []).length > 0 && (enhancePhase === "prompt" || enhancePhase === "planning") && (
                <details className="group">
                  <summary className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground list-none">
                    <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                    Previous prompts ({(app.enhanceHistory ?? []).length})
                  </summary>
                  <div className="mt-2 space-y-1.5 pl-5">
                    {(app.enhanceHistory ?? []).map((h, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/40 rounded px-2.5 py-1.5 border hover:bg-muted/60 cursor-pointer group/h"
                        onClick={() => { if (modifyMode === "add") setEnhancePrompt(h.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, "")); }}>
                        <MessageSquarePlus className="h-3 w-3 mt-0.5 shrink-0 opacity-60" />
                        <span className="flex-1">{h}</span>
                        {modifyMode === "add" && <span className="text-[10px] text-primary opacity-0 group-hover/h:opacity-100">use</span>}
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {/* ADD NEW mode */}
              {modifyMode === "add" && (enhancePhase === "prompt" || enhancePhase === "planning") && (
                <div className="space-y-3">
                  <Label className="text-sm font-medium">What would you like to add?</Label>
                  <Textarea data-testid="input-enhance-detail-prompt"
                    placeholder="e.g. Add a reporting page with trend charts, an email notification agent, and an auto-alert workflow for SLA breaches…"
                    className="min-h-[110px] resize-none text-sm"
                    value={enhancePrompt} onChange={e => setEnhancePrompt(e.target.value)} disabled={enhancePhase === "planning"} />
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {["Add a detailed analytics dashboard", "Add an email notification agent", "Add a settings/configuration page", "Add an audit log page"]
                      .map((hint, i) => (
                        <button key={i} onClick={() => setEnhancePrompt(hint)} disabled={enhancePhase === "planning"}
                          className="text-left text-xs p-2.5 rounded-lg border bg-muted/30 hover:bg-muted/60 transition-colors text-muted-foreground hover:text-foreground disabled:opacity-50">
                          {hint}
                        </button>
                      ))}
                  </div>
                  {enhancePhase === "planning" && (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
                      <Loader2 className="h-4 w-4 text-primary animate-spin" />
                      <p className="text-sm text-primary">Planning enhancement…</p>
                    </div>
                  )}
                </div>
              )}

              {/* MODIFY EXISTING mode */}
              {modifyMode === "modify" && (enhancePhase === "prompt" || enhancePhase === "planning") && (
                <div className="space-y-3">
                  {/* Type selector */}
                  <div className="flex gap-2">
                    <button onClick={() => { setModifyType("page"); setModifyTargetId(""); setModifyResult(null); }}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium transition-colors ${modifyType === "page" ? "border-primary bg-primary/5 text-primary" : "bg-muted/30 text-muted-foreground hover:text-foreground"}`}>
                      <FileText className="h-3.5 w-3.5" />Modify a Page
                    </button>
                    <button onClick={() => { setModifyType("agent"); setModifyTargetId(""); setModifyResult(null); }}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium transition-colors ${modifyType === "agent" ? "border-primary bg-primary/5 text-primary" : "bg-muted/30 text-muted-foreground hover:text-foreground"}`}>
                      <Bot className="h-3.5 w-3.5" />Modify an Agent
                    </button>
                  </div>

                  {/* Target selector */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">
                      {modifyType === "page" ? "Select page to modify" : "Select agent to modify"}
                    </Label>
                    <Select value={modifyTargetId} onValueChange={v => { setModifyTargetId(v); setModifyResult(null); }}>
                      <SelectTrigger className="h-8 text-sm" data-testid="select-modify-target">
                        <SelectValue placeholder={modifyType === "page" ? "Choose a page…" : "Choose an agent…"} />
                      </SelectTrigger>
                      <SelectContent>
                        {modifyType === "page"
                          ? pages.map((pg: any) => <SelectItem key={pg.id} value={pg.id}>{pg.name}</SelectItem>)
                          : agents.map((a: any) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)
                        }
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Instruction */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Describe the changes</Label>
                    <Textarea data-testid="input-modify-instruction"
                      placeholder={modifyType === "page"
                        ? "e.g. Add a summary stats row at the top showing total count. Add a date-range filter. Change the table to show 20 rows."
                        : "e.g. Make the agent more concise in responses. Add JSON output formatting. Focus only on HR-related queries."}
                      className="min-h-[90px] resize-none text-sm"
                      value={modifyInstruction} onChange={e => setModifyInstruction(e.target.value)} />
                  </div>

                  {/* Result */}
                  {modifyResult && (
                    <div className={`flex items-start gap-2.5 p-3 rounded-lg border text-sm ${modifyResult.success ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300" : "bg-destructive/10 border-destructive/30 text-destructive"}`}>
                      {modifyResult.success ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <XCircle className="h-4 w-4 shrink-0 mt-0.5" />}
                      {modifyResult.message}
                    </div>
                  )}

                  <Button
                    data-testid="button-apply-modify"
                    className="w-full"
                    disabled={!modifyTargetId || !modifyInstruction.trim() || modifyLoading}
                    onClick={runModifyExisting}>
                    {modifyLoading ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Modifying with AI…</> : <><Wand2 className="h-4 w-4 mr-2" />Apply Changes with AI</>}
                  </Button>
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
                      { key: "agents", label: "New Agents", Icon: Bot, colorClass: "text-blue-700 dark:text-blue-300 bg-blue-50/50 dark:bg-blue-950/20" },
                      { key: "workflows", label: "New Workflows", Icon: GitBranch, colorClass: "text-violet-700 dark:text-violet-300 bg-violet-50/50 dark:bg-violet-950/20" },
                      { key: "pages", label: "New Pages", Icon: FileText, colorClass: "text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20" },
                    ].map(({ key, label, Icon, colorClass }) => (
                      <div key={key} className={`rounded-lg border p-3 ${colorClass}`}>
                        <p className="text-xs font-semibold mb-2 flex items-center gap-1.5">
                          <Icon className="h-3.5 w-3.5" />{label}
                          <span className="ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-bold bg-white/50 dark:bg-black/20">+{(enhancePlan[key] ?? []).length}</span>
                        </p>
                        {(enhancePlan[key] ?? []).length === 0
                          ? <p className="text-xs italic opacity-60">None</p>
                          : (enhancePlan[key] ?? []).map((item: any, i: number) => <div key={i} className="text-xs font-medium truncate mb-1">{item.name}</div>)}
                      </div>
                    ))}
                  </div>
                  {(enhancePlan?.agents ?? []).length + (enhancePlan?.workflows ?? []).length + (enhancePlan?.pages ?? []).length === 0 && (
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 inline mr-1.5" />
                      The AI found nothing new to add. Try being more specific, or use "Modify Existing" to update what's already there.
                    </div>
                  )}
                </div>
              )}

              {/* Building */}
              {enhancePhase === "building" && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 mb-2">
                    <Loader2 className="h-4 w-4 text-primary animate-spin" />
                    <span className="text-sm font-medium text-primary">Building…</span>
                  </div>
                  {enhanceLog.map((entry, i) => (
                    <div key={i} className="flex items-center gap-3 py-1">
                      <StepIcon status={entry.status} />
                      <span className={`text-sm ${entry.status === "error" ? "text-destructive" : "text-foreground"}`}>{entry.step}</span>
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
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      { count: enhanceResult.newAgentIds?.length ?? 0, label: "New agents", Icon: Bot },
                      { count: enhanceResult.newWorkflowIds?.length ?? 0, label: "New workflows", Icon: GitBranch },
                      { count: enhanceResult.newPageIds?.length ?? 0, label: "New pages", Icon: FileText },
                    ].map(({ count, label, Icon }) => (
                      <div key={label} className="flex items-center gap-2 p-3 rounded-lg bg-muted/50 border">
                        <Icon className="h-4 w-4 text-primary shrink-0" />
                        <div><p className="text-[10px] text-muted-foreground">{label}</p><p className="font-bold text-sm">+{count}</p></div>
                      </div>
                    ))}
                  </div>
                  {(() => {
                    const newPageEntries = enhanceLog.filter(e => e.step.startsWith("Page:") && e.status === "done" && e.detail);
                    if (!newPageEntries.length) return null;
                    return (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">New pages:</p>
                        {newPageEntries.map((e, i) => (
                          <Link key={i} href={`/pages/${e.detail}`}>
                            <div className="flex items-center gap-2 text-xs text-primary hover:underline cursor-pointer py-0.5">
                              <FileText className="h-3.5 w-3.5" />{e.step.replace("Page: ", "")}<ExternalLink className="h-3 w-3 ml-auto" />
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
            {enhancePhase === "prompt" && modifyMode === "add" && (
              <>
                <Button variant="outline" onClick={closeEnhance}>Cancel</Button>
                <Button disabled={!enhancePrompt.trim()} onClick={() => enhancePlanMutation.mutate(enhancePrompt)}>
                  <Sparkles className="h-4 w-4 mr-2" />Plan Enhancement
                </Button>
              </>
            )}
            {enhancePhase === "prompt" && modifyMode === "modify" && (
              <Button variant="outline" onClick={closeEnhance}>Close</Button>
            )}
            {enhancePhase === "planning" && <Button disabled><Loader2 className="h-4 w-4 mr-2 animate-spin" />Planning…</Button>}
            {enhancePhase === "plan" && (
              <>
                <Button variant="outline" onClick={() => setEnhancePhase("prompt")}>Revise</Button>
                <Button disabled={(enhancePlan?.agents ?? []).length + (enhancePlan?.workflows ?? []).length + (enhancePlan?.pages ?? []).length === 0}
                  onClick={() => startEnhanceBuild(enhancePlan)}>
                  <Hammer className="h-4 w-4 mr-2" />Apply Enhancement
                </Button>
              </>
            )}
            {enhancePhase === "building" && <Button disabled><Loader2 className="h-4 w-4 mr-2 animate-spin" />Building…</Button>}
            {enhancePhase === "done" && (
              <>
                <Button variant="outline" onClick={() => { setEnhancePhase("prompt"); setEnhancePrompt(""); setEnhancePlan(null); setEnhanceLog([]); setEnhanceResult(null); }}>
                  Enhance Again
                </Button>
                <Button onClick={closeEnhance}>Done</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── EDIT DIALOG ──────────────────────────────────────────────── */}
      <Dialog open={editOpen} onOpenChange={o => { if (!o) setEditOpen(false); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Pencil className="h-4 w-4 text-primary" />Edit App</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>App Name</Label>
              <Input value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))} data-testid="input-edit-app-name" />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} className="resize-none min-h-[72px]" data-testid="input-edit-app-description" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Icon</Label>
                <Select value={editForm.icon} onValueChange={v => setEditForm(f => ({ ...f, icon: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map(opt => (<SelectItem key={opt.value} value={opt.value}><span className="flex items-center gap-2"><AppIcon icon={opt.value} className="h-3.5 w-3.5" />{opt.label}</span></SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select value={editForm.status} onValueChange={v => setEditForm(f => ({ ...f, status: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button disabled={editMutation.isPending || !editForm.name.trim()} onClick={() => editMutation.mutate(editForm)}>
              {editMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── SHARE DIALOG ─────────────────────────────────────────────── */}
      <Dialog open={shareOpen} onOpenChange={o => { if (!o) setShareOpen(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Share2 className="h-4 w-4 text-primary" />Share Access</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label>User emails or IDs (comma-separated)</Label>
            <Input placeholder="user@example.com, user2@example.com" value={shareUsers} onChange={e => setShareUsers(e.target.value)} data-testid="input-share-users-detail" />
            <p className="text-xs text-muted-foreground">These users will see this app and its pages in their sidebar.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShareOpen(false)}>Cancel</Button>
            <Button disabled={shareMutation.isPending} onClick={() => shareMutation.mutate(shareUsers.split(",").map(s => s.trim()).filter(Boolean))}>
              {shareMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}Update Access
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── DELETE CONFIRM ───────────────────────────────────────────── */}
      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={o => { if (!o) setDeleteOpen(false); }}
        title={`Delete "${app.name}"?`}
        description="This removes the Custom App record. The AI agents, workflows, and pages it created will remain and can be managed individually."
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
