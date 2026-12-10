import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sparkles, Bot, GitBranch, FileText, CheckCircle2, Loader2,
  ChevronRight, Layers, Trash2, AppWindow, Users, BarChart3, Briefcase,
  Package, Hammer, Share2, CalendarDays, ShoppingCart, Truck,
  HeartPulse, BookOpen, Clock, Settings, Globe, Zap, Pencil, Headphones,
  MessageSquarePlus, ExternalLink,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { CustomApp, CustomPage } from "@shared/schema";
import { Link, useLocation } from "wouter";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { useAuth } from "@/lib/auth";

// App Builder: start a new app in App Studio and manage the apps already built.
// The older Describe → Plan → Build flow is retired; apps it made still open here and in App Studio.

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

const EXAMPLE_PROMPTS = [
  { label: "Employee self-service portal: my profile, payslips, leave balance and requests, attendance, documents", icon: Users, color: "text-sky-600 dark:text-sky-400" },
  { label: "Leave management app with approval workflows, leave balance tracking, and team calendar", icon: CalendarDays, color: "text-blue-600 dark:text-blue-400" },
  { label: "Inventory management system with stock tracking, supplier orders, and low-stock alerts", icon: Package, color: "text-amber-600 dark:text-amber-400" },
  { label: "Customer support portal with ticket management, SLA tracking, and agent performance dashboard", icon: Headphones, color: "text-violet-600 dark:text-violet-400" },
];

/** The first message App Studio sends for a new app (read once by app-studio.tsx). */
export const studioStartKey = (appId: string) => `zyphos-studio-start:${appId}`;

function nameFromPrompt(prompt: string) {
  const words = prompt.split(/[.,:;!?\n]/)[0].trim().split(/\s+/).slice(0, 5).join(" ");
  const name = words.length > 40 ? words.slice(0, 40).trim() : words;
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "New app";
}

export default function AppBuilderPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const isSuperAdmin = !!user && !(user as any)._isPlatformUser;

  const [form, setForm] = useState({ name: "", prompt: "", companyId: "" });

  // Edit / Share / Delete
  const [deleteTarget, setDeleteTarget] = useState<CustomApp | null>(null);
  const [editTarget, setEditTarget] = useState<CustomApp | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "", icon: "AppWindow", status: "active" });
  const [shareDialogApp, setShareDialogApp] = useState<CustomApp | null>(null);
  const [shareUsers, setShareUsers] = useState("");

  const { data: builtApps = [] } = useQuery<CustomApp[]>({ queryKey: ["/api/custom-apps"] });
  const { data: allPages = [] } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });
  const { data: companies = [] } = useQuery<any[]>({
    queryKey: ["/api/companies"],
    enabled: isSuperAdmin,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const createApp = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/app-studio/apps", {
      name: form.name.trim() || nameFromPrompt(form.prompt),
      description: form.prompt.trim().slice(0, 500),
      companyId: form.companyId || undefined,
    })).json(),
    onSuccess: (created: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-apps"] });
      if (form.prompt.trim()) sessionStorage.setItem(studioStartKey(created.id), form.prompt.trim());
      navigate(`/app-builder/studio/${created.id}`);
    },
    onError: (e: any) => toast({ title: "Could not create the app", description: e.message, variant: "destructive" }),
  });
  const canCreate = (!!form.name.trim() || !!form.prompt.trim()) && !createApp.isPending;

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

  return (
    <div className="min-h-screen bg-background flex flex-col" data-testid="page-app-builder">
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
              Describe it in plain language. Claude designs and builds it with you in App Studio, and you can keep changing it in the chat.
            </p>
          </div>

          <div className="rounded-2xl border-2 border-primary/30 focus-within:border-primary bg-card shadow-sm transition-colors">
            <div className="grid gap-2 px-4 pt-3 sm:grid-cols-2">
              <Input data-testid="input-studio-app-name" placeholder="App name (optional)" className="h-8"
                value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
              {isSuperAdmin && (
                <Select value={form.companyId || "platform"} onValueChange={v => setForm(f => ({ ...f, companyId: v === "platform" ? "" : v }))}>
                  <SelectTrigger className="h-8" data-testid="select-studio-company"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="platform">Platform (no company)</SelectItem>
                    {companies.map((c: any) => <SelectItem key={c.id} value={c.id}>{c.orgName}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
            <Textarea
              data-testid="input-app-prompt"
              placeholder="e.g. An employee self-service portal where employees see their payslips, apply for leave, and managers approve requests..."
              className="border-0 shadow-none rounded-2xl resize-none text-base min-h-[110px] focus-visible:ring-0 bg-transparent pt-3 px-4"
              value={form.prompt}
              onChange={e => setForm(f => ({ ...f, prompt: e.target.value }))}
              onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && canCreate) createApp.mutate(); }}
            />
            <div className="flex items-center justify-between px-4 py-3 border-t border-border/50">
              <span className="text-xs text-muted-foreground">{isSuperAdmin ? "The app, its playbook and its data belong to the company chosen above." : "Press Ctrl+Enter to start"}</span>
              <Button data-testid="button-create-studio-app" size="sm" className="rounded-xl shrink-0 ml-3" disabled={!canCreate} onClick={() => createApp.mutate()}>
                {createApp.isPending ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Opening…</> : <><Sparkles className="h-3.5 w-3.5 mr-1.5" />Build in App Studio</>}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Try an example</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {EXAMPLE_PROMPTS.map((ex, i) => (
                <button key={i} data-testid={`button-example-prompt-${i}`} onClick={() => setForm(f => ({ ...f, prompt: ex.label }))}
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
