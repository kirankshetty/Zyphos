// Access Control → Custom Apps → Handbooks (server/handbooks.ts): the playbooks a Custom App
// follows, written in Markdown with ```process blocks, checked against the app, approved by an
// administrator, and handbook mode (off / on / automatic when AI fails).
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BookOpen, CheckCircle2, ChevronDown, ChevronRight, Loader2, AlertTriangle, XCircle } from "lucide-react";

type Issue = { level: "error" | "warning"; where: string; message: string };
type Hb = { id: string; key: string; title: string; version: number; status: "draft" | "approved" | "archived"; scope: "app" | "company"; markdown: string; issues: Issue[]; steps: number; createdAt: string; approvedAt: string | null };
type Info = { mode: "off" | "on" | "auto"; ai: { down: boolean; error?: string }; format: string; canEditAppDefault: boolean; handbooks: Hb[] };

const MODES = {
  off: "Off: never (AI only)",
  auto: "Automatic: when AI isn't working",
  on: "On: always follow the handbooks, no AI",
};

function Issues({ issues }: { issues: Issue[] }) {
  if (!issues.length) return <p className="text-xs text-emerald-700 flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" />No problems found.</p>;
  return (
    <ul className="space-y-0.5">
      {issues.map((i, n) => (
        <li key={n} className={`text-xs flex items-start gap-1 ${i.level === "error" ? "text-red-700" : "text-amber-700"}`}>
          {i.level === "error" ? <XCircle className="h-3.5 w-3.5 shrink-0 mt-px" /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />}
          <span><b>{i.where}</b>: {i.message}</span>
        </li>
      ))}
    </ul>
  );
}

export function AppHandbooksEditor({ appId, companyId }: { appId: string; companyId: string }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const url = `/api/app-access/apps/${appId}/handbooks?companyId=${encodeURIComponent(companyId)}`;
  const { data, isLoading } = useQuery<Info>({ queryKey: [url], enabled: open });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [url] });
  const [editing, setEditing] = useState<{ markdown: string; scope: "app" | "company" } | null>(null);
  const [checked, setChecked] = useState<{ issues: Issue[]; title: string | null; steps: any[] } | null>(null);
  const [showFormat, setShowFormat] = useState(false);
  const fail = (e: any) => toast({ title: e.message?.replace(/^\d+:\s*/, "") ?? "Failed", variant: "destructive" });

  const mode = useMutation({
    mutationFn: async (m: string) => (await apiRequest("PUT", `/api/app-access/apps/${appId}/handbooks/mode`, { companyId, mode: m })).json(),
    onSuccess: () => { refresh(); toast({ title: "Handbook mode saved" }); }, onError: fail,
  });
  const check = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/app-access/apps/${appId}/handbooks/check`, { companyId, markdown: editing!.markdown })).json(),
    onSuccess: (d) => setChecked(d), onError: fail,
  });
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/app-access/apps/${appId}/handbooks`, { companyId, markdown: editing!.markdown, scope: editing!.scope })).json(),
    onSuccess: (d) => { refresh(); setEditing(null); setChecked(null); toast({ title: `Draft v${d.version} saved`, description: "Approve it to make the app follow it." }); }, onError: fail,
  });
  const approve = useMutation({
    mutationFn: async (h: Hb) => (await apiRequest("POST", `/api/app-access/apps/${appId}/handbooks/${h.id}/approve`, { companyId, scope: h.scope })).json(),
    onSuccess: (d) => { refresh(); toast({ title: `Version ${d.version} approved` }); }, onError: fail,
  });
  const archive = useMutation({
    mutationFn: async (h: Hb) => (await apiRequest("POST", `/api/app-access/apps/${appId}/handbooks/${h.id}/archive`, { companyId, scope: h.scope })).json(),
    onSuccess: () => refresh(), onError: fail,
  });

  // Newest first per handbook and scope; archived versions folded away.
  const visible = (data?.handbooks ?? []).filter((h) => h.status !== "archived");
  const keys = Array.from(new Set(visible.map((h) => h.key)));
  const following = (key: string) => visible.find((h) => h.key === key && h.scope === "company" && h.status === "approved") ?? visible.find((h) => h.key === key && h.scope === "app" && h.status === "approved");

  return (
    <div className="space-y-3 border-t pt-4" data-testid={`handbooks-editor-${appId}`}>
      <button type="button" className="flex items-start gap-1.5 text-left" onClick={() => setOpen(!open)} data-testid={`button-toggle-handbooks-${appId}`}>
        {open ? <ChevronDown className="h-4 w-4 mt-0.5" /> : <ChevronRight className="h-4 w-4 mt-0.5" />}
        <span>
          <span className="text-sm font-medium flex items-center gap-2">Handbooks{data && <Badge variant="secondary" className="text-[10px]">{keys.length}</Badge>}</span>
          <span className="block text-xs text-muted-foreground">The approved playbook of each process, readable by people and by Zyphos, which can run the process from it without AI.</span>
        </span>
      </button>
      {open && (isLoading || !data ? (
        <div className="pl-5 text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading…</div>
      ) : (
        <div className="space-y-4 pl-5">
          <div className="grid sm:grid-cols-[1fr_auto] gap-2 items-end">
            <div>
              <div className="text-xs mb-1">Handbook mode</div>
              <Select value={data.mode} onValueChange={(v) => mode.mutate(v)}>
                <SelectTrigger className="h-9" data-testid={`select-handbook-mode-${appId}`}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(MODES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Badge variant={data.ai.down ? "destructive" : "outline"} className="h-9 justify-center">{data.ai.down ? "AI failing now" : "AI working"}</Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">In handbook mode the app's assistants answer from the handbooks, and people follow each process from the Handbook button on the app's pages: what's next for a record, what blocks it, who does it, and a form that does the step.</p>

          {keys.length === 0 && !editing && <p className="text-xs text-muted-foreground">No handbooks yet. App Studio writes them with the app, or write one here.</p>}
          {keys.map((key) => {
            const versions = visible.filter((h) => h.key === key);
            const live = following(key);
            return (
              <div key={key} className="rounded-md border p-3 space-y-2" data-testid={`handbook-${key}`}>
                <div className="flex items-center gap-2 flex-wrap">
                  <BookOpen className="h-4 w-4" /><span className="text-sm font-medium">{versions[0].title}</span>
                  {live ? <Badge className="text-[10px]">Following v{live.version}{live.scope === "company" ? " (this company)" : ""}</Badge> : <Badge variant="outline" className="text-[10px]">Not approved</Badge>}
                </div>
                {versions.map((h) => (
                  <div key={h.id} className="flex items-start gap-2 text-xs border-t pt-2">
                    <div className="flex-1 space-y-1">
                      <p>v{h.version} · {h.scope === "app" ? "the app's own" : "this company's copy"} · {h.status} · {h.steps} steps · {new Date(h.approvedAt ?? h.createdAt).toLocaleDateString()}</p>
                      {h.status === "draft" && <Issues issues={h.issues} />}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button size="sm" variant="outline" className="h-7" onClick={() => { setEditing({ markdown: h.markdown, scope: h.scope === "app" && data.canEditAppDefault ? "app" : "company" }); setChecked(null); }} data-testid={`button-handbook-edit-${h.id}`}>Edit</Button>
                      {h.status === "draft" && (h.scope === "company" || data.canEditAppDefault) && (
                        <Button size="sm" className="h-7" disabled={approve.isPending || h.issues.some((i) => i.level === "error")} onClick={() => approve.mutate(h)} data-testid={`button-handbook-approve-${h.id}`}>Approve</Button>
                      )}
                      {(h.scope === "company" || data.canEditAppDefault) && <Button size="sm" variant="ghost" className="h-7" onClick={() => archive.mutate(h)}>Archive</Button>}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}

          {!editing ? (
            <Button size="sm" variant="outline" onClick={() => { setEditing({ markdown: "", scope: data.canEditAppDefault ? "app" : "company" }); setChecked(null); }} data-testid={`button-handbook-new-${appId}`}>New handbook</Button>
          ) : (
            <div className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-medium flex-1">Handbook (Markdown with ```process blocks)</span>
                {data.canEditAppDefault && (
                  <Select value={editing.scope} onValueChange={(v) => setEditing({ ...editing, scope: v as any })}>
                    <SelectTrigger className="h-7 w-[200px] text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="app">The app's own (all companies)</SelectItem><SelectItem value="company">This company's copy</SelectItem></SelectContent>
                  </Select>
                )}
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setShowFormat(!showFormat)}>{showFormat ? "Hide" : "Show"} format</Button>
              </div>
              {showFormat && <pre className="text-[11px] bg-muted rounded p-2 overflow-x-auto whitespace-pre-wrap">{data.format}</pre>}
              <Textarea className="font-mono text-xs min-h-[360px]" value={editing.markdown} onChange={(e) => { setEditing({ ...editing, markdown: e.target.value }); setChecked(null); }} data-testid={`textarea-handbook-${appId}`} />
              {checked && (
                <div className="space-y-1">
                  {checked.title && <p className="text-xs">{checked.title}: {checked.steps.map((s) => s.name).join(" → ")}</p>}
                  <Issues issues={checked.issues} />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => { setEditing(null); setChecked(null); }}>Cancel</Button>
                <Button size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate()} data-testid={`button-handbook-check-${appId}`}>Check</Button>
                <Button size="sm" disabled={save.isPending || !editing.markdown.trim()} onClick={() => save.mutate()} data-testid={`button-handbook-save-${appId}`}>{save.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Save draft</Button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
