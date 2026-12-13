import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSidebar } from "@/components/ui/sidebar";
import { ArrowLeft, Check, Loader2, Monitor, RotateCcw, Send, Smartphone, X, Eye, RefreshCw, Plus, BookOpen, ExternalLink, Pause, Play, Square } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Message = { role: "user" | "assistant" | "system"; content: string; checkpointNumber?: number | null; meta?: any; createdAt?: string };
type Checkpoint = { number: number; title: string; summary?: string; restoredFrom?: number | null; createdAt: string };
type Guardrails = { confirmDeletes: boolean; maskPersonalData: boolean; reposReadOnly: boolean; publishNeedsApproval: boolean; monthlyCostCapUsd: number | null };
type StudioData = {
  app: { id: string; name: string; slug: string; companyId: string | null };
  companyName: string | null;
  draft: { name: string; description: string; pages: { key: string; name: string; description?: string }[]; access?: { roles?: { key: string; name: string }[] } | null };
  uses: { agents: { id: string; name: string; description: string }[]; workflows: { id: string; name: string }[]; integrations: { id: string; name: string }[] };
  current: number;
  published: number | null;
  pending: { checkpoint: number; mine: boolean } | null;
  guardrails: Guardrails;
  checkpoints: Checkpoint[];
  messages: Message[];
  model: string;
  busy: boolean;
};
type Doc = { id: string; appId: string | null; title: string; kind: string; body: string; updatedAt: string };
type Step = { label: string; status: "running" | "done" | "error" };

const TABS = [
  { id: "checkpoints", label: "Checkpoints" },
  { id: "playbook", label: "Playbook" },
  { id: "guardrails", label: "Guardrails" },
  { id: "blocks", label: "Building blocks" },
] as const;

function time(s?: string) {
  if (!s) return "";
  const d = new Date(s);
  return d.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function AppStudioPage({ id }: { id: string }) {
  const { toast } = useToast();
  const key = `/api/app-studio/apps/${id}`;
  const { data, isLoading, error } = useQuery<StudioData>({ queryKey: [key] });

  const [input, setInput] = useState("");
  const [stopping, setStopping] = useState<"pause" | "cancel" | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [streaming, setStreaming] = useState<{ user: string; text: string; steps: Step[]; progress?: string } | null>(null);
  // While Claude works, the preview shows its work in progress ("wip") after each saved page.
  const [showWip, setShowWip] = useState(false);
  const [previewErrors, setPreviewErrors] = useState<Array<{ page: string; pageName: string; message: string }>>([]);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("checkpoints");
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [viewAs, setViewAs] = useState<string>("");
  const [pageKey, setPageKey] = useState<string | null>(null);
  const [viewCheckpoint, setViewCheckpoint] = useState<number | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const chatEnd = useRef<HTMLDivElement>(null);

  // The studio needs the width: fold the Zyphos menu away while it's open, restore it on leave.
  const { open: sidebarOpen, setOpen: setSidebarOpen } = useSidebar();
  useEffect(() => {
    const wasOpen = sidebarOpen;
    setSidebarOpen(false);
    return () => { if (wasOpen) setSidebarOpen(true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "end" }); }, [data?.messages.length, streaming?.text, streaming?.steps.length]);
  useEffect(() => {
    if (streaming) return; // Claude may be adding pages the saved draft doesn't have yet
    if (data && (!pageKey || !data.draft.pages.some((p) => p.key === pageKey))) setPageKey(data.draft.pages[0]?.key ?? null);
  }, [data, pageKey, streaming]);

  // Messages from the preview frame: the page it navigated to, and script errors.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.source !== "zyphos-preview") return;
      if (e.data.type === "page") setActiveKey(e.data.page);
      if (e.data.type === "error") {
        setPreviewErrors((list) => list.some((x) => x.message === e.data.message) ? list : [...list, { page: e.data.page, pageName: e.data.pageName, message: e.data.message }].slice(-5));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [key] });
    queryClient.invalidateQueries({ queryKey: [`${key}/playbook`] });
    setPreviewNonce((n) => n + 1);
    setPreviewErrors([]);
  };

  const reloadPreviewSoon = () => {
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => { setPreviewErrors([]); setPreviewNonce((n) => n + 1); }, 500);
  };

  // A new app from the App Builder page brings its description: send it as the first message, once.
  const startSent = useRef(false);
  useEffect(() => {
    if (!data || startSent.current || streaming) return;
    const storeKey = `zyphos-studio-start:${id}`;
    const start = sessionStorage.getItem(storeKey);
    if (!start) return;
    startSent.current = true;
    sessionStorage.removeItem(storeKey);
    if (data.messages.length === 0) sendMessage(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  async function sendMessage(text?: string) {
    const message = (text ?? input).trim();
    if (!message || streaming) return;
    if (text === undefined) setInput("");
    setViewCheckpoint(null);
    setStreaming({ user: message, text: "", steps: [] });
    try {
      const res = await fetch(`${key}/chat`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const raw of events) {
          const line = raw.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const ev = JSON.parse(line.slice(6));
          if (ev.type === "text") setStreaming((s) => s && { ...s, text: s.text + ev.text });
          else if (ev.type === "progress") setStreaming((s) => s && { ...s, progress: ev.label });
          else if (ev.type === "step") {
            setStreaming((s) => {
              if (!s) return s;
              const steps = [...s.steps];
              const i = steps.findIndex((x) => x.label === ev.label && x.status === "running");
              if (i >= 0) steps[i] = { label: ev.label, status: ev.status };
              else steps.push({ label: ev.label, status: ev.status });
              return { ...s, steps, progress: undefined };
            });
            if (ev.status === "done" && ev.refresh) {
              setShowWip(true);
              if (ev.page) { setPageKey(ev.page); setActiveKey(ev.page); }
              reloadPreviewSoon();
            }
          } else if (ev.type === "stopped") {
            toast({
              title: ev.mode === "cancel" ? "Prompt cancelled" : "Prompt paused",
              description: ev.mode === "cancel" ? "Nothing from it was kept." : ev.checkpoint ? `The work so far is saved as checkpoint ${ev.checkpoint}. Press Resume to continue.` : "Press Resume to continue.",
            });
          } else if (ev.type === "error") toast({ title: "App Builder", description: ev.message, variant: "destructive" });
        }
      }
    } catch (err: any) {
      toast({ title: "Message not sent", description: err.message, variant: "destructive" });
    } finally {
      setStreaming(null);
      setShowWip(false);
      setStopping(null);
      refresh();
    }
  }

  // Pause keeps what Claude finished (as a checkpoint) and can be resumed; cancel discards it.
  async function stopTurn(mode: "pause" | "cancel") {
    setStopping(mode);
    try {
      const r = await (await apiRequest("POST", `${key}/stop`, { mode })).json();
      if (!r.running) { setStopping(null); refresh(); }
      else if (!streaming) {
        // Started in another tab: wait for the server to finish stopping.
        setTimeout(() => { setStopping(null); refresh(); }, 2500);
      }
    } catch (err: any) {
      setStopping(null);
      toast({ title: "Could not stop", description: err.message, variant: "destructive" });
    }
  }

  const restore = useMutation({
    mutationFn: async (n: number) => (await apiRequest("POST", `${key}/checkpoints/${n}/restore`)).json(),
    onSuccess: (r: any) => { setViewCheckpoint(null); refresh(); toast({ title: `Restored. Saved as checkpoint ${r.checkpoint}.` }); },
    onError: (e: any) => toast({ title: "Restore failed", description: e.message, variant: "destructive" }),
  });

  const publish = useMutation({
    mutationFn: async (approve: boolean) => (await apiRequest("POST", approve ? `${key}/publish/approve` : `${key}/publish`, {})).json(),
    onSuccess: (r: any) => {
      refresh();
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      toast({ title: r.status === "pending" ? `Checkpoint ${r.checkpoint} is waiting for another admin's approval` : `Checkpoint ${r.checkpoint} is live` });
    },
    onError: (e: any) => toast({ title: "Publish failed", description: e.message, variant: "destructive" }),
  });

  if (isLoading) return <div className="flex-1 flex items-center justify-center p-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (error || !data) return <div className="p-8 text-sm text-destructive">Could not open the app: {(error as Error)?.message}</div>;

  const shownCheckpoint = viewCheckpoint ?? data.current;
  const appRoles = data?.draft.access?.roles ?? [];
  const viewAsRole = appRoles.some((r) => r.key === viewAs) ? viewAs : "";
  const previewSrc = `/app-preview/${id}?checkpoint=${showWip && streaming ? "wip" : shownCheckpoint}${pageKey ? `&page=${encodeURIComponent(pageKey)}` : ""}${viewAsRole ? `&as=${encodeURIComponent(viewAsRole)}` : ""}`;
  const highlighted = activeKey ?? pageKey;
  const isLive = data.published === data.current;
  const busy = !!streaming || data.busy;
  const lastMessage = data.messages[data.messages.length - 1];
  const lastPaused = lastMessage?.role === "assistant" && !!lastMessage.meta?.paused;

  return (
    <div className="flex flex-col h-full min-h-0 bg-muted/30" data-testid="page-app-studio">
      {/* Header */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 bg-background border-b">
        <Link href="/app-builder" className="text-muted-foreground hover:text-foreground" aria-label="Back to App Builder"><ArrowLeft className="h-4 w-4" /></Link>
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-muted-foreground truncate">{data.companyName ?? "Platform"}</span>
          <span className="text-muted-foreground">/</span>
          <span className="font-semibold truncate" data-testid="text-studio-app-name">{data.draft.name}</span>
          <Badge variant="outline" className={isLive ? "border-emerald-300 text-emerald-700" : "border-amber-300 text-amber-800 bg-amber-50"} data-testid="badge-studio-status">
            {isLive ? `Live · checkpoint ${data.current}` : `Draft · checkpoint ${data.current}`}
          </Badge>
          {data.published && !isLive && <span className="text-xs text-muted-foreground">Live: checkpoint {data.published}</span>}
        </div>
        <div className="flex-1" />
        {data.pending ? (
          data.pending.mine ? (
            <Badge variant="outline" className="border-amber-300 text-amber-800">Checkpoint {data.pending.checkpoint} waiting for approval</Badge>
          ) : (
            <Button size="sm" onClick={() => publish.mutate(true)} disabled={publish.isPending} data-testid="button-approve-publish">
              Approve &amp; publish checkpoint {data.pending.checkpoint}
            </Button>
          )
        ) : (
          <Button size="sm" onClick={() => publish.mutate(false)} disabled={publish.isPending || isLive || busy || data.draft.pages.length === 0} data-testid="button-publish">
            {publish.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
            {isLive ? "Published" : data.guardrails.publishNeedsApproval ? "Request publish" : `Publish checkpoint ${data.current}`}
          </Button>
        )}
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Chat */}
        <section className="lg:w-[320px] xl:w-[360px] shrink-0 bg-background border-r flex flex-col min-h-[320px]" aria-label="Chat with Claude">
          <div className="px-4 py-2.5 border-b flex justify-between items-center text-sm">
            <span className="font-semibold">Chat</span>
            <span className="text-xs text-muted-foreground">{data.model}</span>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm" data-testid="studio-chat">
            {data.messages.length === 0 && !streaming && (
              <div className="text-muted-foreground space-y-2">
                <p>Describe what this app should do, or what to change. Claude builds it here and the preview updates.</p>
                <p className="text-xs">Example: "An employee self-service app where staff apply for leave and see their balances, and managers approve."</p>
              </div>
            )}
            {data.messages.map((m, i) => <ChatMessage key={i} m={m} />)}
            {streaming && (
              <>
                <ChatMessage m={{ role: "user", content: streaming.user }} />
                <div className="space-y-2">
                  {streaming.steps.length > 0 && (
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {streaming.steps.map((s, i) => (
                        <li key={i} className="flex items-center gap-1.5">
                          {s.status === "running" ? <Loader2 className="h-3 w-3 animate-spin" /> : s.status === "done" ? <Check className="h-3 w-3 text-emerald-600" /> : <X className="h-3 w-3 text-destructive" />}
                          {s.label}
                        </li>
                      ))}
                    </ul>
                  )}
                  {streaming.progress && (
                    <p className="text-xs text-primary flex items-center gap-1.5" data-testid="text-studio-progress"><Loader2 className="h-3 w-3 animate-spin" />{streaming.progress}</p>
                  )}
                  {streaming.text ? <p className="whitespace-pre-wrap">{streaming.text}</p> : !streaming.progress && <p className="text-muted-foreground flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />Claude is working…</p>}
                </div>
              </>
            )}
            <div ref={chatEnd} />
          </div>
          <div className="p-3 border-t space-y-2">
            <Label htmlFor="studio-input" className="text-xs text-muted-foreground font-normal">Uses {data.companyName ?? "the platform"}'s playbook and this app's guardrails</Label>
            {busy && (
              <div className="flex items-center gap-2" data-testid="studio-stop-controls">
                <span className="text-xs text-muted-foreground flex-1 flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />{stopping === "pause" ? "Pausing…" : stopping === "cancel" ? "Cancelling…" : "Claude is working"}
                </span>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => stopTurn("pause")} disabled={!!stopping} data-testid="button-studio-pause">
                  <Pause className="h-3.5 w-3.5 mr-1" />Pause
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-xs text-destructive hover:text-destructive" onClick={() => setConfirmCancel(true)} disabled={!!stopping} data-testid="button-studio-cancel">
                  <Square className="h-3.5 w-3.5 mr-1" />Cancel
                </Button>
              </div>
            )}
            {!busy && lastPaused && (
              <Button size="sm" variant="secondary" className="w-full h-8 text-xs" onClick={() => sendMessage("Continue where you left off.")} data-testid="button-studio-resume">
                <Play className="h-3.5 w-3.5 mr-1" />Resume the paused prompt
              </Button>
            )}
            <div className="flex gap-2 items-end">
              <Textarea
                id="studio-input" rows={2} value={input} onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
                placeholder={busy ? "Claude is working…" : "Ask Claude to change the app…"} disabled={busy}
                className="resize-none text-sm" data-testid="input-studio-message"
              />
              <Button size="icon" onClick={() => sendMessage()} disabled={busy || !input.trim()} aria-label="Send" data-testid="button-studio-send"><Send className="h-4 w-4" /></Button>
            </div>
          </div>
        </section>

        <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancel this prompt?</AlertDialogTitle>
              <AlertDialogDescription>
                Claude stops now and nothing it changed for this prompt is kept: the app goes back to the last checkpoint. To keep the work done so far, pause instead.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep working</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => stopTurn("cancel")} data-testid="button-confirm-cancel">
                Cancel prompt
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Preview */}
        <section className="flex-1 min-w-0 min-h-[420px] p-3 flex flex-col gap-2" aria-label="Live preview">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1">
              {data.draft.pages.map((p) => (
                <Button key={p.key} size="sm" variant={p.key === highlighted ? "outline" : "ghost"} className={p.key === highlighted ? "text-primary" : ""} onClick={() => { setPageKey(p.key); setActiveKey(p.key); setPreviewNonce((n) => n + 1); }} data-testid={`button-preview-page-${p.key}`}>
                  {p.name}
                </Button>
              ))}
            </div>
            <div className="flex-1" />
            {viewCheckpoint !== null && viewCheckpoint !== data.current && (
              <Badge variant="outline" className="border-amber-300 text-amber-800">Viewing checkpoint {viewCheckpoint}
                <button className="ml-1 underline" onClick={() => setViewCheckpoint(null)}>back to latest</button>
              </Badge>
            )}
            {appRoles.length > 0 && (
              <Select value={viewAsRole || "__full"} onValueChange={(v) => setViewAs(v === "__full" ? "" : v)}>
                <SelectTrigger className="h-8 w-[190px] text-xs" aria-label="View the preview as" data-testid="select-view-as"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__full">View as: admin (full access)</SelectItem>
                  {appRoles.map((r) => <SelectItem key={r.key} value={r.key}>View as: {r.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Button size="icon" variant="ghost" onClick={() => setPreviewNonce((n) => n + 1)} aria-label="Reload preview"><RefreshCw className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" asChild aria-label="Open preview in a new tab"><a href={previewSrc} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /></a></Button>
            <div className="flex rounded-md border bg-background p-0.5" role="group" aria-label="Device">
              <Button size="sm" variant={device === "desktop" ? "default" : "ghost"} className="h-7" onClick={() => setDevice("desktop")}><Monitor className="h-3.5 w-3.5 mr-1" />Desktop</Button>
              <Button size="sm" variant={device === "phone" ? "default" : "ghost"} className="h-7" onClick={() => setDevice("phone")} data-testid="button-device-phone"><Smartphone className="h-3.5 w-3.5 mr-1" />Phone</Button>
            </div>
          </div>
          {previewErrors.length > 0 && !busy && (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs flex items-start gap-3" role="alert" data-testid="banner-preview-error">
              <div className="flex-1 min-w-0">
                <p className="font-medium text-destructive">The {previewErrors[0].pageName} page reported {previewErrors.length === 1 ? "an error" : `${previewErrors.length} errors`}</p>
                <p className="text-muted-foreground truncate">{previewErrors[0].message}</p>
              </div>
              <Button size="sm" variant="outline" className="h-7 shrink-0" data-testid="button-fix-error"
                onClick={() => sendMessage(`The "${previewErrors[0].pageName}" page (key ${previewErrors[0].page}) shows these script errors in the preview. Please find the cause and fix them:\n${previewErrors.map((e) => `- ${e.message}`).join("\n")}`)}>
                Ask Claude to fix
              </Button>
            </div>
          )}
          <div className="flex-1 min-h-0 rounded-lg bg-muted p-3 flex justify-center overflow-auto">
            <iframe
              key={`${previewSrc}-${previewNonce}`} src={previewSrc} title="App preview"
              className="h-full min-h-[480px] bg-background rounded-md shadow-sm border shrink-0"
              style={{ width: device === "phone" ? 390 : "100%" }} data-testid="iframe-app-preview"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {showWip && streaming ? "Preview of Claude's work in progress." : `Preview of checkpoint ${shownCheckpoint}.`} The preview has its own copy of the app's data; agents run for real. Employees see the published version{data.published ? ` (checkpoint ${data.published})` : ""} until you publish.
          </p>
        </section>

        {/* Side panel */}
        <aside className="lg:w-[300px] xl:w-[340px] shrink-0 bg-background border-l flex flex-col min-h-0" aria-label="App panel">
          <div className="flex flex-wrap border-b px-2" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={`px-2.5 py-2.5 text-xs font-semibold border-b-2 ${tab === t.id ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
                data-testid={`tab-studio-${t.id}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-3 text-sm">
            {tab === "checkpoints" && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Every change is saved. Restoring adds a new checkpoint, so nothing is lost.</p>
                {data.checkpoints.map((c) => (
                  <div key={c.number} className={`rounded-lg border p-2.5 flex gap-2 ${c.number === data.current ? "bg-primary/5 border-primary/40" : ""}`} data-testid={`checkpoint-${c.number}`}>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm leading-snug">{c.number} · {c.title}</p>
                      <p className="text-xs text-muted-foreground">{time(c.createdAt)}{c.number === data.published ? " · live" : ""}</p>
                    </div>
                    <div className="flex flex-col gap-1 items-end">
                      {c.number === data.current ? (
                        <span className="text-[10px] font-bold text-primary">CURRENT</span>
                      ) : (
                        <>
                          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => restore.mutate(c.number)} disabled={restore.isPending || busy} data-testid={`button-restore-${c.number}`}>
                            <RotateCcw className="h-3 w-3 mr-1" />Restore
                          </Button>
                          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setViewCheckpoint(c.number)}><Eye className="h-3 w-3 mr-1" />View</Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {tab === "playbook" && <PlaybookPanel appKey={key} companyName={data.companyName} />}
            {tab === "guardrails" && <GuardrailsPanel appKey={key} value={data.guardrails} />}
            {tab === "blocks" && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">What this app uses. Existing items are reused, not copied.</p>
                <Block title="Pages" items={data.draft.pages.map((p) => p.name)} />
                <Block title="AI Agents" items={data.uses.agents.map((a) => a.name)} href="/ai-agents" />
                <Block title="Orchestrator workflows" items={data.uses.workflows.map((w) => w.name)} href="/orchestrator" />
                <Block title="Integrators" items={data.uses.integrations.map((i) => i.name)} href="/integrators" />
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function ChatMessage({ m }: { m: Message }) {
  if (m.role === "user") return <div className="ml-auto max-w-[88%] rounded-xl rounded-br-sm bg-primary/10 px-3 py-2 whitespace-pre-wrap">{m.content}</div>;
  if (m.role === "system") return <div className="rounded-lg bg-amber-50 text-amber-900 px-3 py-2 text-xs">{m.content}</div>;
  const steps: string[] = m.meta?.steps ?? [];
  return (
    <div className="space-y-1.5">
      {steps.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {steps.map((s, i) => <li key={i} className="flex items-center gap-1.5"><Check className="h-3 w-3 text-emerald-600" />{s}</li>)}
        </ul>
      )}
      <p className={`whitespace-pre-wrap ${m.meta?.error ? "text-destructive" : m.meta?.cancelled ? "text-muted-foreground" : ""}`}>{m.content}</p>
      {m.checkpointNumber ? <p className="text-xs text-muted-foreground">Saved as checkpoint {m.checkpointNumber}</p> : null}
    </div>
  );
}

function Block({ title, items, href }: { title: string; items: string[]; href?: string }) {
  return (
    <div className="border-t pt-2 space-y-1">
      <div className="flex justify-between items-center">
        <span className="font-semibold text-sm">{title}</span>
        {href && <Link href={href} className="text-xs text-primary">Open</Link>}
      </div>
      <p className="text-sm text-muted-foreground">{items.length ? items.join(" · ") : "None"}</p>
    </div>
  );
}

function GuardrailsPanel({ appKey, value }: { appKey: string; value: Guardrails }) {
  const { toast } = useToast();
  const [cap, setCap] = useState(value.monthlyCostCapUsd?.toString() ?? "");
  const save = useMutation({
    mutationFn: async (next: Guardrails) => (await apiRequest("PUT", `${appKey}/guardrails`, next)).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [appKey] }),
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const rows: { key: keyof Guardrails; title: string; detail: string }[] = [
    { key: "confirmDeletes", title: "Ask before removing", detail: "Claude must get your confirmation before removing pages or parts of the app" },
    { key: "maskPersonalData", title: "Mask personal data sent to the AI", detail: "PAN, Aadhaar, IFSC and bank account numbers are replaced before Claude sees them" },
    { key: "reposReadOnly", title: "Data repositories are read-only", detail: "Claude won't design features that write to external databases" },
    { key: "publishNeedsApproval", title: "Publishing needs a second admin", detail: "Company admins request a publish; another admin or a super-admin approves it" },
  ];
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground pb-1">Rules for Claude while building this app. They're enforced by the server, not just asked of the AI.</p>
      {rows.map((r) => (
        <div key={r.key} className="flex items-start gap-3 border-t py-2.5">
          <Switch id={`g-${r.key}`} checked={value[r.key] as boolean} onCheckedChange={(c) => save.mutate({ ...value, [r.key]: c })} data-testid={`switch-guardrail-${r.key}`} />
          <Label htmlFor={`g-${r.key}`} className="font-normal space-y-0.5 cursor-pointer">
            <span className="block font-medium">{r.title}</span>
            <span className="block text-xs text-muted-foreground">{r.detail}</span>
          </Label>
        </div>
      ))}
      <div className="border-t py-2.5 space-y-1.5">
        <Label htmlFor="g-cap" className="font-medium">Monthly AI limit for this app (USD)</Label>
        <div className="flex gap-2">
          <Input id="g-cap" inputMode="decimal" placeholder="No limit" value={cap} onChange={(e) => setCap(e.target.value)} className="h-8" />
          <Button size="sm" variant="outline" className="h-8" onClick={() => save.mutate({ ...value, monthlyCostCapUsd: cap.trim() === "" ? null : Number(cap) })}>Save</Button>
        </div>
        <p className="text-xs text-muted-foreground">Chat stops for the month once Claude's usage for this app reaches it.</p>
      </div>
    </div>
  );
}

function PlaybookPanel({ appKey, companyName }: { appKey: string; companyName: string | null }) {
  const { toast } = useToast();
  const { data: docs = [] } = useQuery<Doc[]>({
    queryKey: [`${appKey}/playbook`],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });
  const [editing, setEditing] = useState<Partial<Doc> & { scope?: "company" | "app" } | null>(null);

  const save = useMutation({
    mutationFn: async (d: Partial<Doc> & { scope?: string }) => {
      if (d.id) return (await apiRequest("PATCH", `/api/app-studio/playbook/${d.id}`, { title: d.title, body: d.body, kind: d.kind })).json();
      return (await apiRequest("POST", `${appKey}/playbook`, { title: d.title, body: d.body, kind: d.kind, scope: d.scope })).json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [`${appKey}/playbook`] }); setEditing(null); },
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: async (docId: string) => (await apiRequest("DELETE", `/api/app-studio/playbook/${docId}`)).json(),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [`${appKey}/playbook`] }); setEditing(null); },
  });

  const companyDocs = docs.filter((d) => !d.appId);
  const appDocs = docs.filter((d) => d.appId);
  const list = (rows: Doc[]) => rows.length === 0
    ? <p className="text-xs text-muted-foreground">No documents yet.</p>
    : rows.map((d) => (
      <button key={d.id} onClick={() => setEditing(d)} className="w-full text-left flex justify-between gap-2 rounded-md border px-2.5 py-2 hover:border-primary/40" data-testid={`doc-${d.id}`}>
        <span className="truncate">{d.title}</span><span className="text-xs text-muted-foreground shrink-0">{d.kind}</span>
      </button>
    ));

  return (
    <div className="space-y-2">
      <div className="rounded-md bg-primary/5 text-primary px-2.5 py-2 text-xs flex gap-2">
        <BookOpen className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>{companyName ?? "Platform"} playbook. Only this company's admins can read it, and Claude reads it only while building this company's apps.</span>
      </div>
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground pt-1">Company</p>
      {list(companyDocs)}
      <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground pt-2">This app</p>
      {list(appDocs)}
      <Button variant="outline" size="sm" className="w-full border-dashed mt-2" onClick={() => setEditing({ title: "", body: "", kind: "policy", scope: "company" })} data-testid="button-add-doc">
        <Plus className="h-3.5 w-3.5 mr-1" />Add document
      </Button>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{editing?.id ? "Edit document" : "New playbook document"}</DialogTitle></DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2 space-y-1">
                  <Label htmlFor="doc-title">Title</Label>
                  <Input id="doc-title" value={editing.title ?? ""} onChange={(e) => setEditing({ ...editing, title: e.target.value })} data-testid="input-doc-title" />
                </div>
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select value={editing.kind ?? "note"} onValueChange={(v) => setEditing({ ...editing, kind: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["policy", "glossary", "approval-matrix", "branding", "overview", "data-model", "runbook", "change-log", "decision", "note"].map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {!editing.id && (
                <div className="space-y-1">
                  <Label>Applies to</Label>
                  <Select value={editing.scope ?? "company"} onValueChange={(v: any) => setEditing({ ...editing, scope: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="company">The whole company (all its apps)</SelectItem>
                      <SelectItem value="app">Only this app</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor="doc-body">Content (Markdown)</Label>
                <Textarea id="doc-body" rows={14} value={editing.body ?? ""} onChange={(e) => setEditing({ ...editing, body: e.target.value })} className="font-mono text-xs" data-testid="input-doc-body" />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            {editing?.id && <Button variant="ghost" className="text-destructive mr-auto" onClick={() => editing.id && remove.mutate(editing.id)}>Delete</Button>}
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={() => editing && save.mutate(editing)} disabled={!editing?.title?.trim() || save.isPending} data-testid="button-save-doc">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
