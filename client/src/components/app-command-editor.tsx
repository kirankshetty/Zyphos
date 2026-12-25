// Access Control → Custom Apps → Command Centre (server/app-command.ts): whether people can give the
// app instructions in plain words, which app roles, instructions for the AI, and the saved reports.
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ChevronDown, ChevronRight, Loader2, FileSpreadsheet, Trash2, Terminal } from "lucide-react";

type Info = {
  settings: { enabled: boolean; instructions: string; inherited: string; scope: "company" | "app" | "inherited" | "none"; subCompany: boolean };
  companyCopy: boolean; canEditAppDefault: boolean;
  actions: { key: string; name: string; roles: string[] }[]; hasRoles: boolean;
  reports: { id: string; key: string; name: string; scope: "app" | "company"; spec: any; updatedAt: string }[];
  stats: { n: number; done: number; tokens: number; cost: string | null }; reportFormat: string;
};

export function AppCommandEditor({ appId, companyId }: { appId: string; companyId: string }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const url = `/api/app-access/apps/${appId}/command?companyId=${encodeURIComponent(companyId)}`;
  const { data, isLoading } = useQuery<Info>({ queryKey: [url], enabled: open });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [url] });
  const [form, setForm] = useState<{ enabled: boolean; instructions: string } | null>(null);
  const [scope, setScope] = useState<"company" | "app">("company");
  const [specText, setSpecText] = useState<string | null>(null);
  const [showSpec, setShowSpec] = useState<string | null>(null);
  useEffect(() => { if (data) setForm({ enabled: data.settings.enabled, instructions: data.settings.instructions }); }, [data]);
  const fail = (e: any) => toast({ title: e.message?.replace(/^\d+:\s*/, "") ?? "Failed", variant: "destructive" });

  const save = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/app-access/apps/${appId}/command`, { companyId, scope, ...form })).json(),
    onSuccess: () => { refresh(); toast({ title: "Command Centre saved" }); }, onError: fail,
  });
  const reset = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/app-access/apps/${appId}/command`, { companyId, reset: true })).json(),
    onSuccess: () => { refresh(); toast({ title: "This company now uses the app's own setting" }); }, onError: fail,
  });
  const saveReport = useMutation({
    mutationFn: async () => {
      let spec: any;
      try { spec = JSON.parse(specText ?? ""); } catch { throw new Error("The report isn't valid JSON"); }
      return (await apiRequest("POST", `/api/app-access/apps/${appId}/command/reports`, { companyId, scope, spec })).json();
    },
    onSuccess: () => { refresh(); setSpecText(null); toast({ title: "Report saved" }); }, onError: fail,
  });
  const delReport = useMutation({
    mutationFn: async (r: Info["reports"][number]) => (await apiRequest("DELETE", `/api/app-access/apps/${appId}/command/reports/${r.id}?companyId=${encodeURIComponent(companyId)}${r.scope === "app" ? "&scope=app" : ""}`)).json(),
    onSuccess: () => { refresh(); toast({ title: "Report deleted" }); }, onError: fail,
  });

  return (
    <div className="space-y-3 border-t pt-4" data-testid={`command-editor-${appId}`}>
      <button type="button" className="flex items-start gap-1.5 text-left" onClick={() => setOpen(!open)} data-testid={`button-toggle-command-${appId}`}>
        {open ? <ChevronDown className="h-4 w-4 mt-0.5" /> : <ChevronRight className="h-4 w-4 mt-0.5" />}
        <span>
          <span className="text-sm font-medium flex items-center gap-2">Command Centre{data && <Badge variant={data.settings.enabled ? "default" : "outline"} className="text-[10px]">{data.settings.enabled ? "On" : "Off"}</Badge>}</span>
          <span className="block text-xs text-muted-foreground">People tell the app what to do in plain words ("add a bonus of 2,000 for Rahul", "salary register for December, only code, name and net"). They see every change before it happens, within their own permissions.</span>
        </span>
      </button>
      {open && (isLoading || !data || !form ? (
        <div className="pl-5 text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading…</div>
      ) : (
        <div className="space-y-4 pl-5">
          <div className="flex items-center gap-3">
            <Switch checked={form.enabled} onCheckedChange={(v) => setForm({ ...form, enabled: v })} data-testid="switch-command-enabled" />
            <span className="text-sm">Command Centre {form.enabled ? "on" : "off"}</span>
            <span className="text-xs text-muted-foreground">
              {data.settings.scope === "company" ? "This company's own setting" : data.settings.scope === "app" ? "The app's own setting" : "On by default"} · {data.stats.n} commands in 30 days, {data.stats.done} carried out{data.stats.cost ? `, ${"$"}${Number(data.stats.cost).toFixed(2)} of AI credits` : ""}
            </span>
          </div>
          <div className="text-xs space-y-1" data-testid="command-access">
            <div>Who can use it follows the app's roles: <b>Roles &amp; permissions</b> → an action with "These roles use the Command Centre". Administrators always can.</div>
            {data.actions.length ? data.actions.map((a) => (
              <div key={a.key} className="flex items-center gap-1.5 flex-wrap"><Badge variant="secondary" className="text-[10px]">{a.name}</Badge>{a.roles.length ? a.roles.map((r) => <Badge key={r} variant="outline" className="text-[10px]">{r}</Badge>) : <span className="text-muted-foreground">no roles yet</span>}</div>
            )) : <div className="text-amber-700">{data.hasRoles ? "No role has it yet, so only administrators can use it." : "This app has no roles: everyone with the app can use it."}</div>}
            <div className="text-muted-foreground">AI use is charged to the company's credits by tokens (Pricing Config). Without credits, or in handbook mode, it works from the handbooks' phrases and the saved reports.</div>
          </div>
          {data.settings.subCompany && (
            <div className="text-xs space-y-1" data-testid="command-inherited">
              <div>This sub-company follows the company's AI instructions{data.settings.inherited ? ":" : " (none set)."}</div>
              {data.settings.inherited && <pre className="whitespace-pre-wrap rounded bg-muted p-2 text-[11px]">{data.settings.inherited}</pre>}
              <div className="text-muted-foreground">Add its own below: the AI gets both, and this sub-company's win where they differ. Its saved reports are its own.</div>
            </div>
          )}
          <div>
            <div className="text-xs mb-1">{data.settings.subCompany ? "This sub-company's own instructions for the AI (optional)" : "Instructions for the AI (optional)"}</div>
            <Textarea rows={3} className="text-sm" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })}
              placeholder="e.g. Payroll inputs always go to the current open month unless a month is named. Never change employees' salaries from here." />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {data.canEditAppDefault && (
              <select className="h-8 text-xs border rounded px-2 bg-background" value={scope} onChange={(e) => setScope(e.target.value as any)}>
                <option value="company">For this company</option>
                <option value="app">For every company using the app</option>
              </select>
            )}
            <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending} data-testid="button-command-save">{save.isPending && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}Save</Button>
            {data.companyCopy && <Button size="sm" variant="ghost" onClick={() => reset.mutate()}>{data.settings.subCompany ? "Use only the company's setting" : "Use the app's own setting"}</Button>}
          </div>
          <p className="text-[11px] text-muted-foreground">
            With AI, Zyphos works out a plan from the app's data, handbooks and reports. In handbook mode, or when AI isn't working, it follows the handbooks' phrases (say: in a step) and the saved reports by name. Changes are previewed, run all-or-nothing on confirmation, logged, and can be undone for 24 hours. Handbook steps can't be undone, because their emails may already have gone.
          </p>

          <div className="space-y-2">
            <div className="flex items-center gap-2"><Terminal className="h-4 w-4" /><span className="text-sm font-medium flex-1">Saved reports</span>
              <Button size="sm" variant="outline" className="h-7" onClick={() => setSpecText(specText == null ? JSON.stringify({ name: "", source: "", columns: [{ label: "", path: "" }] }, null, 2) : null)}>{specText == null ? "Add a report" : "Close"}</Button></div>
            {data.reports.map((r) => (
              <div key={r.id} className="rounded-md border p-2 space-y-1" data-testid={`command-report-${r.key}`}>
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm flex-1">{r.name}</span>
                  <Badge variant="outline" className="text-[10px]">{r.scope === "app" ? "App" : "This company"}</Badge>
                  <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setShowSpec(showSpec === r.id ? null : r.id)}>{showSpec === r.id ? "Hide" : "Definition"}</Button>
                  <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setSpecText(JSON.stringify(r.spec, null, 2))}>Edit</Button>
                  {(r.scope === "company" || data.canEditAppDefault) && (
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { if (window.confirm(`Delete the report "${r.name}"?`)) delReport.mutate(r); }} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></Button>
                  )}
                </div>
                {r.spec?.description && <p className="text-xs text-muted-foreground">{r.spec.description}</p>}
                {showSpec === r.id && <pre className="text-[11px] bg-muted rounded p-2 overflow-x-auto max-h-64">{JSON.stringify(r.spec, null, 2)}</pre>}
              </div>
            ))}
            {!data.reports.length && <p className="text-xs text-muted-foreground">No saved reports. People can save one from the Command Centre, or add one here.</p>}
            {specText != null && (
              <div className="space-y-2">
                <Textarea rows={14} className="font-mono text-[11px]" value={specText} onChange={(e) => setSpecText(e.target.value)} data-testid="input-report-spec" />
                <details className="text-[11px] text-muted-foreground"><summary>Report format</summary><pre className="whitespace-pre-wrap">{data.reportFormat}</pre></details>
                <Button size="sm" onClick={() => saveReport.mutate()} disabled={saveReport.isPending}>Save report{scope === "app" ? " for every company" : ""}</Button>
                <p className="text-[11px] text-muted-foreground">Saving with the same name replaces that report.</p>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
