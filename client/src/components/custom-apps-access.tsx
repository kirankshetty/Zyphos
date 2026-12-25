import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AppWindow, ExternalLink, Loader2, Plus, Shield, Trash2, User, X, ChevronDown, Download, MessageSquarePlus } from "lucide-react";
import { Link } from "wouter";
import { Textarea } from "@/components/ui/textarea";
import { StandaloneSignIn } from "@/components/standalone-sign-in";
import { Sparkles, Upload, Shuffle, ImageIcon, Link2, Ban } from "lucide-react";
import { AppRolesEditor, AppRolesPicker, type AppAccessInfo } from "@/components/app-roles-editor";
import { AppEmailEditor } from "@/components/app-email-editor";
import { AppHandbooksEditor } from "@/components/app-handbooks-editor";
import { AppCommandEditor } from "@/components/app-command-editor";

// Access Control → Custom Apps: who gets each app, which pages, and how (inside Zyphos, or as a
// standalone white-labelled app). Super-admins choose a company and can give it platform apps;
// company admins manage their own company's apps. Server: server/app-access.ts.

type Page = { id: string; name: string; slug: string };
type Assignment = { targetType: "role" | "user"; targetId: string; pageIds: string[] | null; mode: "embedded" | "standalone"; appOnly: boolean; appRoles: string[] };
type HeroSource = "ai" | "upload" | "link" | "pattern" | "none";
type Standalone = {
  enabled: boolean; pathSlug: string; title: string | null; logoUrl: string | null; primaryColor: string | null; poweredBy: boolean; domain: string | null; url: string | null;
  layout: "split" | "centered"; heroSource: HeroSource; heroImageUrl: string | null; heroSeed: number; imagePrompt: string | null; headline: string | null; subheadline: string | null;
};
type AppInfo = {
  id: string; name: string; description?: string; platform: boolean; studio: boolean;
  pages: Page[]; assignments: Assignment[]; standalone: Standalone | null; suggestedSlug: string;
  access: AppAccessInfo;
  installed?: boolean; sharedFrom?: string | null; ownerMentions?: { owner: string; pages: number; agents: number } | null;
};
type CompanyData = {
  company: { id: string; name: string; shortCode: string | null; logoUrl: string | null; parentId?: string | null };
  subCompanies?: { id: string; name: string; code: string }[];
  canInstall: boolean; canSetDomain: boolean;
  apps: AppInfo[]; installable: { id: string; name: string; owner: string | null }[];
  roles: { id: string; name: string }[]; users: { id: string; name: string; emailId: string }[];
};

function PagesPicker({ pages, value, onChange, testId }: { pages: Page[]; value: string[] | null; onChange: (v: string[] | null) => void; testId: string }) {
  const chosen = value ?? pages.map((p) => p.id);
  const label = value === null ? `All pages (${pages.length})` : `${chosen.length} of ${pages.length} pages`;
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    if (next.length === 0) return; // at least one page
    onChange(next.length === pages.length ? null : next);
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 w-full justify-between font-normal" data-testid={testId}>
          <span className="truncate">{label}</span><ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <label className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm font-medium border-b mb-1">
          <Checkbox checked={value === null} onCheckedChange={(c) => onChange(c ? null : pages.slice(0, 1).map((p) => p.id))} data-testid={`${testId}-all`} />
          All pages, including pages added later
        </label>
        <div className="max-h-64 overflow-y-auto">
          {pages.map((p) => (
            <label key={p.id} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-sm">
              <Checkbox checked={chosen.includes(p.id)} onCheckedChange={() => toggle(p.id)} />
              <span className="truncate">{p.name}</span>
            </label>
          ))}
          {pages.length === 0 && <p className="text-xs text-muted-foreground px-2 py-2">No published pages yet.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Shows a 1280×800 page scaled down to the width of its box. */
function ScaledPreview({ children }: { children: React.ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    const box = inner.current?.parentElement;
    if (!box) return;
    const fit = () => setScale(box.clientWidth / 1280);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={inner} className="absolute left-0 top-0 origin-top-left pointer-events-none select-none" style={{ width: 1280, height: 800, transform: `scale(${scale})` }} aria-hidden="true">
      {children}
    </div>
  );
}

// The sign-in page of a standalone app: layout, the picture beside the form, its words, and a live preview.
function SignInDesigner({ app, st, setSt, data, companyParam }: {
  app: AppInfo; st: Standalone; setSt: (s: Standalone) => void; data: CompanyData; companyParam: Record<string, string>;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<"ai" | "upload" | null>(null);
  const color = st.primaryColor || "#2563eb";
  const defaultPrompt = `Abstract, modern illustration for a workplace app called "${st.title || app.name}"${app.description ? ` (${app.description.slice(0, 140)})` : ""}. Calm, optimistic, soft light, colours around ${color}, no text, no letters, no logos`;
  const prompt = st.imagePrompt ?? defaultPrompt;
  const set = (patch: Partial<Standalone>) => setSt({ ...st, ...patch });

  async function generate() {
    setBusy("ai");
    try {
      const res = await apiRequest("POST", `/api/app-access/apps/${app.id}/standalone/generate-image`, { ...companyParam, prompt });
      const body = await res.json();
      set({ heroSource: "ai", heroImageUrl: body.url, imagePrompt: prompt });
      toast({ title: "Picture ready", description: "Save the standalone settings to use it." });
    } catch (e: any) {
      toast({ title: "No picture this time", description: String(e.message || "").replace(/^\d+:\s*/, "").replace(/^\{"message":"(.*)"\}$/, "$1"), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  async function upload(file: File) {
    setBusy("upload");
    try {
      const form = new FormData();
      form.append("image", file);
      const qs = companyParam.companyId ? `?companyId=${encodeURIComponent(companyParam.companyId)}` : "";
      const res = await fetch(`/api/app-access/apps/${app.id}/standalone/upload-image${qs}`, { method: "POST", body: form, credentials: "include" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Upload failed");
      set({ heroSource: "upload", heroImageUrl: body.url });
    } catch (e: any) {
      toast({ title: "Not uploaded", description: e.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  const sources: { id: HeroSource; label: string; icon: any }[] = [
    { id: "ai", label: "AI picture", icon: Sparkles },
    { id: "upload", label: "Upload", icon: Upload },
    { id: "link", label: "Image link", icon: Link2 },
    { id: "pattern", label: "Brand pattern", icon: Shuffle },
    { id: "none", label: "Plain colour", icon: Ban },
  ];

  return (
    <div className="rounded-lg border p-3 space-y-3" data-testid={`signin-designer-${app.id}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium flex items-center gap-1.5"><ImageIcon className="h-4 w-4 text-muted-foreground" />Sign-in page</p>
        <Select value={st.layout} onValueChange={(v: any) => set({ layout: v })}>
          <SelectTrigger className="h-8 w-[170px]" data-testid={`select-signin-layout-${app.id}`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="split">Split screen</SelectItem>
            <SelectItem value="centered">Centred card</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {st.layout === "split" && (
        <>
          <div className="space-y-1.5">
            <Label className="text-xs">Picture beside the form</Label>
            <div className="flex flex-wrap gap-1.5">
              {sources.map((x) => (
                <Button key={x.id} type="button" size="sm" variant={st.heroSource === x.id ? "default" : "outline"} className="h-7 text-xs"
                  onClick={() => set({ heroSource: x.id, heroImageUrl: x.id === st.heroSource ? st.heroImageUrl : null })}
                  data-testid={`button-hero-${x.id}-${app.id}`}>
                  <x.icon className="h-3 w-3 mr-1" />{x.label}
                </Button>
              ))}
            </div>
          </div>

          {st.heroSource === "ai" && (
            <div className="space-y-1.5">
              <Textarea rows={3} className="text-xs" value={prompt} onChange={(e) => set({ imagePrompt: e.target.value })} data-testid={`input-hero-prompt-${app.id}`} />
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" className="h-8" disabled={busy !== null || prompt.trim().length < 3} onClick={generate} data-testid={`button-generate-hero-${app.id}`}>
                  {busy === "ai" ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Creating… (up to a minute)</> : <><Sparkles className="h-3.5 w-3.5 mr-1.5" />{st.heroImageUrl ? "Create another" : "Create picture"}</>}
                </Button>
                {st.imagePrompt !== null && st.imagePrompt !== defaultPrompt && (
                  <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => set({ imagePrompt: null })}>Reset description</Button>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Free AI pictures from Pollinations.ai, a public image service: the description above is sent to it, so leave out anything confidential. About one picture every 45 seconds.
              </p>
            </div>
          )}
          {st.heroSource === "upload" && (
            <div className="flex items-center gap-2">
              <label className={`inline-flex items-center h-8 px-3 rounded-md border text-xs cursor-pointer hover:bg-muted ${busy ? "opacity-50 pointer-events-none" : ""}`}>
                {busy === "upload" ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1.5" />}Choose picture
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" data-testid={`input-hero-upload-${app.id}`}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
              </label>
              <span className="text-[11px] text-muted-foreground">JPG, PNG or WebP, up to 5 MB. Tall pictures fit best.</span>
            </div>
          )}
          {st.heroSource === "link" && (
            <Input className="h-8" placeholder="https://www.yourcompany.com/images/office.jpg" value={st.heroImageUrl ?? ""}
              onChange={(e) => set({ heroImageUrl: e.target.value.trim() || null })} data-testid={`input-hero-link-${app.id}`} />
          )}
          {st.heroSource === "pattern" && (
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => set({ heroSeed: Math.floor(Math.random() * 999_999) + 1 })} data-testid={`button-shuffle-pattern-${app.id}`}>
              <Shuffle className="h-3.5 w-3.5 mr-1.5" />Shuffle pattern
            </Button>
          )}
        </>
      )}

      <div className="grid sm:grid-cols-2 gap-3">
        {st.layout === "split" && (
          <div className="space-y-1">
            <Label className="text-xs">Headline on the picture</Label>
            <Input className="h-8" placeholder={st.title || app.name} value={st.headline ?? ""} onChange={(e) => set({ headline: e.target.value })} data-testid={`input-headline-${app.id}`} />
          </div>
        )}
        <div className={`space-y-1 ${st.layout === "split" ? "" : "sm:col-span-2"}`}>
          <Label className="text-xs">Short description</Label>
          <Input className="h-8" placeholder="e.g. Leave, payslips and HR help in one place" value={st.subheadline ?? ""} onChange={(e) => set({ subheadline: e.target.value })} data-testid={`input-subheadline-${app.id}`} />
        </div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Preview</Label>
        <div className="relative w-full overflow-hidden rounded-md border bg-background" style={{ aspectRatio: "16 / 10" }} data-testid={`signin-preview-${app.id}`}>
          <ScaledPreview>
            <StandaloneSignIn preview d={{
              title: st.title || app.name, logoUrl: st.logoUrl || data.company.logoUrl, primaryColor: st.primaryColor, poweredBy: st.poweredBy,
              layout: st.layout, heroSource: st.heroSource, heroImageUrl: st.heroImageUrl, heroSeed: st.heroSeed, headline: st.headline, subheadline: st.subheadline,
            }} />
          </ScaledPreview>
        </div>
      </div>
    </div>
  );
}

function AppAccessCard({ app, data, companyParam }: { app: AppInfo; data: CompanyData; companyParam: Record<string, string> }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<Assignment[]>(app.assignments);
  const [st, setSt] = useState<Standalone>(app.standalone ?? {
    enabled: false, pathSlug: app.suggestedSlug, title: null, logoUrl: null, primaryColor: null, poweredBy: true, domain: null, url: null,
    layout: "split", heroSource: "pattern", heroImageUrl: null, heroSeed: Math.floor(Math.random() * 999_999) + 1, imagePrompt: null, headline: null, subheadline: null,
  });
  const serverRows = JSON.stringify(app.assignments);
  const serverSt = JSON.stringify(app.standalone);
  useEffect(() => { setRows(app.assignments); }, [serverRows]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (app.standalone) setSt(app.standalone); }, [serverSt]); // eslint-disable-line react-hooks/exhaustive-deps
  const rowsDirty = JSON.stringify(rows) !== serverRows;
  const refresh = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/app-access/") || q.queryKey[0] === "/api/my-apps" });

  const saveRows = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/app-access/apps/${app.id}/assignments`, { ...companyParam, assignments: rows })).json(),
    onSuccess: () => { refresh(); toast({ title: "Access saved", description: app.name }); },
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const saveSt = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/app-access/apps/${app.id}/standalone`, { ...companyParam, ...st })).json(),
    onSuccess: () => { refresh(); toast({ title: "Standalone app saved", description: st.enabled ? "People given this app as a standalone app can open it now." : "Standalone app is switched off." }); },
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const uninstall = useMutation({
    mutationFn: async () => { await apiRequest("DELETE", `/api/app-access/installs/${app.id}?companyId=${encodeURIComponent(data.company.id)}`); },
    onSuccess: () => { refresh(); toast({ title: "App removed from this company", description: "Its data for this company is kept." }); },
    onError: (e: any) => toast({ title: "Not removed", description: e.message, variant: "destructive" }),
  });

  const used = new Set(rows.map((r) => `${r.targetType}:${r.targetId}`));
  const addRow = (targetType: "role" | "user") => {
    const list = targetType === "role" ? data.roles : data.users;
    const free = list.find((x) => !used.has(`${targetType}:${x.id}`));
    if (!free) return toast({ title: targetType === "role" ? "Every role is already listed" : "Every user is already listed" });
    setRows([...rows, { targetType, targetId: free.id, pageIds: null, mode: "embedded", appOnly: false, appRoles: [] }]);
  };
  const update = (i: number, patch: Partial<Assignment>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const hasStandaloneRows = rows.some((r) => r.mode === "standalone");
  const prefix = `${window.location.origin}/${data.company.shortCode ?? "<company>"}/`;
  const appRoles = app.access.model.roles.filter((r) => !r.guest); // guest roles are for invited guests, not company users
  const cols = appRoles.length ? "md:grid-cols-[1.3fr_1.1fr_1.1fr_1fr_auto_auto]" : "md:grid-cols-[1.3fr_1.2fr_1fr_auto_auto]";

  return (
    <Card data-testid={`card-app-access-${app.id}`}>
      <CardHeader className="pb-3">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><AppWindow className="h-4 w-4 text-primary" /></div>
          <div className="flex-1 min-w-0">
            <CardTitle className="text-base flex items-center gap-2 flex-wrap">
              {app.name}
              {app.platform ? <Badge variant="secondary" className="text-[10px]">Platform app · shared install</Badge>
                : app.sharedFrom ? <Badge variant="secondary" className="text-[10px]" title="Built by another company. It is edited there; this company has its own data, roles and settings.">From {app.sharedFrom} · shared install</Badge>
                : <Badge variant="outline" className="text-[10px]">Company app</Badge>}
              {app.studio && <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">App Studio</Badge>}
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">{app.pages.length} pages{app.description ? ` · ${app.description}` : ""}</p>
            {app.sharedFrom && (
              <p className="text-xs text-muted-foreground mt-1">Only the app's pages and features come from {app.sharedFrom}; this company starts with its own empty lists (templates, pay groups, policies …).</p>
            )}
            {app.ownerMentions && (
              <p className="text-xs text-amber-700 dark:text-amber-400 mt-1" data-testid={`warn-owner-mentions-${app.id}`}>
                Its {[app.ownerMentions.pages ? `${app.ownerMentions.pages} page${app.ownerMentions.pages === 1 ? "" : "s"}` : "", app.ownerMentions.agents ? `${app.ownerMentions.agents} AI agent${app.ownerMentions.agents === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")} still
                name {app.ownerMentions.owner}. Ask {app.ownerMentions.owner} to replace that with the using company's name in App Studio.
              </p>
            )}
          </div>
          {(app.installed ?? app.platform) && data.canInstall && (
            <Button size="sm" variant="ghost" className="text-destructive" disabled={uninstall.isPending}
              onClick={() => { if (confirm(`Remove "${app.name}" from ${data.company.name}? People lose access; the company's data in the app is kept.`)) uninstall.mutate(); }}
              data-testid={`button-uninstall-${app.id}`}>
              <Trash2 className="h-3.5 w-3.5 mr-1" />Remove from company
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Who has it */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Who has this app</p>
            <div className="flex gap-1.5">
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => addRow("role")} data-testid={`button-add-role-${app.id}`}><Shield className="h-3 w-3 mr-1" />Add role</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => addRow("user")} data-testid={`button-add-user-${app.id}`}><User className="h-3 w-3 mr-1" />Add user</Button>
            </div>
          </div>
          {rows.length === 0 ? (
            <p className="text-xs text-muted-foreground border rounded-md p-3">Nobody yet. Company administrators always see the company's apps inside Zyphos.</p>
          ) : (
            <div className="border rounded-md divide-y">
              <div className={`hidden md:grid ${cols} gap-2 px-3 py-1.5 text-[11px] uppercase tracking-wide text-muted-foreground`}>
                <span>Role or user</span>{appRoles.length > 0 && <span>App role</span>}<span>Pages</span><span>How they get it</span><span>App only</span><span />
              </div>
              {rows.map((r, i) => {
                const list = r.targetType === "role" ? data.roles : data.users;
                return (
                  <div key={i} className={`grid ${cols} gap-2 px-3 py-2 items-center`} data-testid={`row-assignment-${app.id}-${i}`}>
                    <Select value={r.targetId} onValueChange={(v) => update(i, { targetId: v })}>
                      <SelectTrigger className="h-8 justify-start gap-1.5 [&>span]:flex-1 [&>span]:text-left" title={r.targetType === "role" ? "Role" : "User"}>
                        {r.targetType === "role" ? <Shield className="h-3 w-3 shrink-0 text-muted-foreground" /> : <User className="h-3 w-3 shrink-0 text-muted-foreground" />}
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {list.filter((x) => x.id === r.targetId || !used.has(`${r.targetType}:${x.id}`)).map((x: any) => (
                          <SelectItem key={x.id} value={x.id}>{x.name}{x.emailId ? ` · ${x.emailId}` : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {appRoles.length > 0 && (
                      <AppRolesPicker roles={appRoles} defaultRole={app.access.model.defaultRole} value={r.appRoles ?? []}
                        onChange={(v) => update(i, { appRoles: v })} testId={`app-roles-${app.id}-${i}`} />
                    )}
                    <PagesPicker pages={app.pages} value={r.pageIds} onChange={(v) => update(i, { pageIds: v })} testId={`pages-${app.id}-${i}`} />
                    <Select value={r.mode} onValueChange={(v: any) => update(i, { mode: v, appOnly: v === "standalone" ? r.appOnly : false })}>
                      <SelectTrigger className="h-8" data-testid={`select-mode-${app.id}-${i}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="embedded">Inside Zyphos</SelectItem>
                        <SelectItem value="standalone">Standalone app</SelectItem>
                      </SelectContent>
                    </Select>
                    <div className="flex items-center gap-1.5 justify-center" title="Keep them in the standalone app only (no Zyphos menu)">
                      <Switch checked={r.appOnly} disabled={r.mode !== "standalone"} onCheckedChange={(c) => update(i, { appOnly: c })} data-testid={`switch-app-only-${app.id}-${i}`} />
                    </div>
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove"><X className="h-3.5 w-3.5" /></Button>
                  </div>
                );
              })}
            </div>
          )}
          {hasStandaloneRows && !app.standalone?.enabled && (
            <p className="text-xs text-amber-600">Some people get this app as a standalone app: switch on the standalone app below so they can open it.</p>
          )}
          <div className="flex justify-end gap-2">
            {rowsDirty && <Button size="sm" variant="ghost" onClick={() => setRows(app.assignments)}>Undo changes</Button>}
            <Button size="sm" disabled={!rowsDirty || saveRows.isPending} onClick={() => saveRows.mutate()} data-testid={`button-save-access-${app.id}`}>
              {saveRows.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Save access
            </Button>
          </div>
        </div>

        <AppRolesEditor appId={app.id} appName={app.name} pages={app.pages} access={app.access} companyParam={companyParam} companyId={data.company.id} />

        <AppEmailEditor appId={app.id} appName={app.name} collections={app.access.collections} companyId={data.company.id} />

        <AppHandbooksEditor appId={app.id} companyId={data.company.id} />
        <AppCommandEditor appId={app.id} companyId={data.company.id} />

        {/* Standalone, white-labelled */}
        <div className="space-y-3 border-t pt-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Standalone app (white-labelled)</p>
              <p className="text-xs text-muted-foreground">Its own address and sign-in page, with this name and logo instead of Zyphos, and no Zyphos menu.</p>
            </div>
            <Switch checked={st.enabled} onCheckedChange={(c) => setSt({ ...st, enabled: c })} data-testid={`switch-standalone-${app.id}`} />
          </div>
          {st.enabled && (
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Address</Label>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">{prefix}</span>
                  <Input className="h-8 max-w-[220px]" value={st.pathSlug} onChange={(e) => setSt({ ...st, pathSlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} data-testid={`input-standalone-slug-${app.id}`} />
                </div>
                {st.domain && <p className="text-[11px] text-muted-foreground">Also at https://{st.domain}/ once the domain is set up.</p>}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">App name shown to users</Label>
                <Input className="h-8" placeholder={app.name} value={st.title ?? ""} onChange={(e) => setSt({ ...st, title: e.target.value })} data-testid={`input-standalone-title-${app.id}`} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Logo (https:// address; empty = company logo)</Label>
                <Input className="h-8" placeholder={data.company.logoUrl ?? "https://…/logo.png"} value={st.logoUrl ?? ""} onChange={(e) => setSt({ ...st, logoUrl: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Brand colour (sign-in page)</Label>
                <div className="flex items-center gap-2">
                  <input type="color" className="h-8 w-10 rounded border bg-transparent" value={st.primaryColor || "#2563eb"} onChange={(e) => setSt({ ...st, primaryColor: e.target.value })} aria-label="Brand colour" />
                  <Input className="h-8" placeholder="#2563eb" value={st.primaryColor ?? ""} onChange={(e) => setSt({ ...st, primaryColor: e.target.value })} />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-md border px-3">
                <Label className="text-xs">Show "Powered by Zyphos"</Label>
                <Switch checked={st.poweredBy} onCheckedChange={(c) => setSt({ ...st, poweredBy: c })} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Custom domain {data.canSetDomain ? "(optional)" : "(set by the Zyphos administrator)"}</Label>
                <Input className="h-8" placeholder="hub.yourcompany.com" disabled={!data.canSetDomain} value={st.domain ?? ""}
                  onChange={(e) => setSt({ ...st, domain: e.target.value.trim().toLowerCase() || null })} data-testid={`input-standalone-domain-${app.id}`} />
                {data.canSetDomain && st.domain && (
                  <p className="text-[11px] text-muted-foreground">
                    Also needed once per domain: add <b>{st.domain}</b> as a custom domain of this Zyphos service in the Render dashboard, and ask the customer to point a CNAME record for it at the service's onrender.com address. Render issues the certificate.
                  </p>
                )}
              </div>
              <div className="sm:col-span-2">
                <SignInDesigner app={app} st={st} setSt={setSt} data={data} companyParam={companyParam} />
              </div>
            </div>
          )}
          <div className="flex items-center justify-end gap-2">
            {app.standalone?.enabled && app.standalone.url && (
              <a href={app.standalone.url} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline flex items-center gap-1 mr-auto" data-testid={`link-standalone-${app.id}`}>
                <ExternalLink className="h-3 w-3" />{app.standalone.url.startsWith("/") ? `${window.location.origin}${app.standalone.url}` : app.standalone.url}
              </a>
            )}
            <Button size="sm" variant="outline" disabled={saveSt.isPending || (!st.enabled && !app.standalone)} onClick={() => saveSt.mutate()} data-testid={`button-save-standalone-${app.id}`}>
              {saveSt.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Save standalone settings
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function CustomAppsAccess({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const { toast } = useToast();
  const [companyId, setCompanyId] = useState("");
  // "": the company itself; else one of its sub-companies, managed on its own (its users, roles
  // copy, handbooks, Command Centre settings and reports; it has the company's apps).
  const [subId, setSubId] = useState("");
  const [installId, setInstallId] = useState("");
  const { data: companies = [] } = useQuery<{ id: string; orgName: string }[]>({
    queryKey: ["/api/companies"],
    enabled: isSuperAdmin,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });
  const managed = subId || (isSuperAdmin ? companyId : "");
  const url = managed ? `/api/app-access/company?companyId=${encodeURIComponent(managed)}` : "/api/app-access/company";
  const { data, isLoading, error } = useQuery<CompanyData>({ queryKey: [url], enabled: !isSuperAdmin || !!companyId });
  const companyParam = useMemo((): Record<string, string> => (managed ? { companyId: managed } : {}), [managed]);
  // The sub-companies stay listed while one of them is chosen.
  const [subs, setSubs] = useState<{ id: string; name: string; code: string }[]>([]);
  useEffect(() => { if (data && !subId) setSubs(data.subCompanies ?? []); }, [data, subId]);

  const install = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/app-access/installs", { companyId, appId: installId })).json(),
    onSuccess: (r: any) => {
      setInstallId("");
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/app-access/") });
      toast({ title: "App given to the company", description: r?.startingData === false
        ? "Only its pages and features were given; the company adds its own lists (templates, pay groups …). Now choose who gets it."
        : "Now choose who gets it." });
    },
    onError: (e: any) => toast({ title: "Not installed", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="space-y-4" data-testid="custom-apps-access">
      <Card>
        <CardContent className="pt-5 space-y-3">
          <p className="text-sm text-muted-foreground">
            Give each Custom App to roles or users, with all its pages or a chosen set, either <b>inside Zyphos</b> (in their menu) or as a
            <b> standalone app</b> with its own address, name and logo. Company administrators see all of the company's apps inside Zyphos.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            {isSuperAdmin && (
              <div className="space-y-1 min-w-[240px]">
                <Label className="text-xs">Company</Label>
                <Select value={companyId} onValueChange={(v) => { setCompanyId(v); setSubId(""); setSubs([]); }}>
                  <SelectTrigger className="h-9" data-testid="select-apps-company"><SelectValue placeholder="Choose a company" /></SelectTrigger>
                  <SelectContent>{companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.orgName}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            {subs.length > 0 && (
              <div className="space-y-1 min-w-[240px]">
                <Label className="text-xs">Sub-company</Label>
                <Select value={subId || "-"} onValueChange={(v) => setSubId(v === "-" ? "" : v)}>
                  <SelectTrigger className="h-9" data-testid="select-apps-subcompany"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="-">The company itself</SelectItem>
                    {subs.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}{u.code ? ` (${u.code})` : ""}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {isSuperAdmin && data?.canInstall && (
              <div className="flex items-end gap-2">
                <div className="space-y-1 min-w-[240px]">
                  <Label className="text-xs">Give an app to this company</Label>
                  <Select value={installId} onValueChange={setInstallId}>
                    <SelectTrigger className="h-9" data-testid="select-install-app"><SelectValue placeholder={data.installable.length ? "Choose an app" : "No other apps"} /></SelectTrigger>
                    <SelectContent>{data.installable.map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.name}<span className="text-muted-foreground"> · {a.owner ? `by ${a.owner}` : "platform"}</span></SelectItem>
                    ))}</SelectContent>
                  </Select>
                </div>
                <Button size="sm" className="h-9" disabled={!installId || install.isPending} onClick={() => install.mutate()} data-testid="button-install-app">
                  {install.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1.5" />}Install
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {isSuperAdmin && !companyId && <p className="text-sm text-muted-foreground text-center py-8">Choose a company to manage its Custom Apps.</p>}
      {isLoading && <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {data && data.apps.length === 0 && (
        <div className="text-center py-10 space-y-2">
          <p className="text-sm text-muted-foreground">{data.company.name} has no Custom Apps yet.</p>
          <Link href="/app-builder"><Button size="sm" variant="outline"><MessageSquarePlus className="h-3.5 w-3.5 mr-1.5" />Build one in App Studio</Button></Link>
        </div>
      )}
      {subId && data && (
        <p className="text-xs text-muted-foreground" data-testid="text-subcompany-note">
          {data.company.name} has the company's apps. Its data is its own. Roles &amp; permissions, email, handbooks and the Command Centre follow the company's until you save a copy for {data.company.name} here; give the apps to its users and roles below.
        </p>
      )}
      {data?.apps.map((a) => <AppAccessCard key={`${data.company.id}-${a.id}`} app={a} data={data} companyParam={companyParam} />)}
      {data && data.apps.length > 0 && (
        <p className="text-xs text-muted-foreground flex items-center gap-1"><Plus className="h-3 w-3" />New apps come from App Builder. Pages appear here once they are published in App Studio.</p>
      )}
    </div>
  );
}
