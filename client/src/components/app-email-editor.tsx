// Access Control → Custom Apps → Email: which account an app sends from, its limits, its email
// rules, and the latest emails it sent. Server: server/app-email.ts, routes in server/app-access.ts.
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown, ChevronRight, Loader2, Mail, Plus, RotateCcw, Trash2, X } from "lucide-react";

type Settings = { emailConfigId: string | null; fromName: string | null; replyTo: string | null; allowExternal: boolean; hourlyLimit: number };
type Recipient = { type: "creator" | "field" | "role" | "email"; value?: string };
type Rule = {
  key: string; name: string; enabled: boolean; collection: string; event: "created" | "updated" | "deleted";
  when?: { field: string; equals: string } | null; to: Recipient[]; subject: string; body: string;
};
type EmailInfo = {
  settings: Settings;
  accounts: { id: string; name: string; fromEmail: string; fromName: string; isDefault: boolean; isActive: boolean }[];
  fallback: { kind: "company" | "platform"; name: string; fromEmail: string } | null;
  rules: Rule[];
  customized: boolean;
  hasDefault: boolean;
  roles: { key: string; name: string }[];
  log: { env: string; ruleKey: string | null; recipients: string[]; subject: string; status: string; error: string | null; attachments?: { name: string; size: number }[] | null; createdAt: string }[];
};

const DEFAULT_ACCOUNT = "__default__";
const EVENTS: Record<Rule["event"], string> = { created: "is added", updated: "is changed", deleted: "is deleted" };
const RECIPIENT_TYPES: Record<Recipient["type"], string> = { creator: "Who created it", field: "Address in a field", role: "Everyone with app role", email: "A fixed address" };

export function AppEmailEditor({ appId, appName, collections, companyId }: { appId: string; appName: string; collections: string[]; companyId: string }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const url = `/api/app-access/apps/${appId}/email?companyId=${encodeURIComponent(companyId)}`;
  const { data, isLoading } = useQuery<EmailInfo>({ queryKey: [url], enabled: open });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  useEffect(() => { if (data) { setSettings(data.settings); setRules(data.rules); } }, [data]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [url] });
  const fail = (title: string) => (e: any) => toast({ title, description: String(e?.message ?? e).replace(/^\d+:\s*/, ""), variant: "destructive" });

  const saveSettings = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/app-access/apps/${appId}/email/settings`, { companyId, settings })).json(),
    onSuccess: () => { refresh(); toast({ title: "Email settings saved", description: appName }); },
    onError: fail("Settings not saved"),
  });
  const saveRules = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/app-access/apps/${appId}/email/rules`, { companyId, rules })).json(),
    onSuccess: () => { refresh(); toast({ title: "Email rules saved", description: appName }); },
    onError: fail("Rules not saved"),
  });
  const resetRules = useMutation({
    mutationFn: async () => { await apiRequest("DELETE", `/api/app-access/apps/${appId}/email/rules?companyId=${encodeURIComponent(companyId)}`); },
    onSuccess: () => { refresh(); toast({ title: "Back to the app's default email rules", description: appName }); },
    onError: fail("Not reset"),
  });

  const settingsDirty = !!data && !!settings && JSON.stringify(settings) !== JSON.stringify(data.settings);
  const rulesDirty = !!data && JSON.stringify(rules) !== JSON.stringify(data.rules);
  const upd = (i: number, patch: Partial<Rule>) => setRules(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRule = () => {
    let n = rules.length + 1;
    while (rules.some((r) => r.key === `rule-${n}`)) n++;
    setRules([...rules, { key: `rule-${n}`, name: `New rule ${n}`, enabled: true, collection: collections[0] ?? "", event: "created", when: null, to: [{ type: "creator" }], subject: "", body: "" }]);
  };

  return (
    <div className="space-y-3 border-t pt-4" data-testid={`email-editor-${appId}`}>
      <button type="button" className="flex items-start gap-1.5 text-left" onClick={() => setOpen(!open)} data-testid={`button-toggle-email-${appId}`}>
        {open ? <ChevronDown className="h-4 w-4 mt-0.5" /> : <ChevronRight className="h-4 w-4 mt-0.5" />}
        <span>
          <span className="text-sm font-medium flex items-center gap-2">
            Email
            {data && <Badge variant="secondary" className="text-[10px]">{data.rules.filter((r) => r.enabled).length} rules</Badge>}
            {data?.customized && <Badge variant="outline" className="text-[10px]">Rules changed for this company</Badge>}
          </span>
          <span className="block text-xs text-muted-foreground">The account the app sends from, who it may email, and emails sent automatically when records change.</span>
        </span>
      </button>

      {open && (isLoading || !data || !settings ? (
        <div className="pl-5 text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading…</div>
      ) : (
        <div className="space-y-5 pl-5">
          {/* Sender */}
          <section className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />Sender</p>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <div className="text-xs mb-1">Email account</div>
                <Select value={settings.emailConfigId ?? DEFAULT_ACCOUNT} onValueChange={(v) => setSettings({ ...settings, emailConfigId: v === DEFAULT_ACCOUNT ? null : v })}>
                  <SelectTrigger className="h-9" data-testid={`select-email-account-${appId}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={DEFAULT_ACCOUNT}>
                      {data.fallback ? `${data.fallback.kind === "company" ? "Company default" : "Platform account"} (${data.fallback.fromEmail})` : "Company default (none set up)"}
                    </SelectItem>
                    {data.accounts.filter((a) => a.isActive).map((a) => <SelectItem key={a.id} value={a.id}>{a.name} ({a.fromEmail})</SelectItem>)}
                  </SelectContent>
                </Select>
                {!data.accounts.length && (
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {data.fallback ? "This company has no email account of its own, so the platform's is used. " : "No email account is set up: emails can't be sent. "}
                    Add one in Email Service to send from the company's own address.
                  </p>
                )}
              </div>
              <div>
                <div className="text-xs mb-1">From name</div>
                <Input className="h-9" placeholder={appName} value={settings.fromName ?? ""} onChange={(e) => setSettings({ ...settings, fromName: e.target.value || null })} data-testid={`input-email-from-${appId}`} />
              </div>
              <div>
                <div className="text-xs mb-1">Reply-to address (optional)</div>
                <Input className="h-9" placeholder="hr@company.com" value={settings.replyTo ?? ""} onChange={(e) => setSettings({ ...settings, replyTo: e.target.value || null })} />
              </div>
              <div>
                <div className="text-xs mb-1">Emails each user may send an hour from pages</div>
                <Input className="h-9" type="number" min={1} max={500} value={settings.hourlyLimit} onChange={(e) => setSettings({ ...settings, hourlyLimit: Number(e.target.value) || 1 })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={settings.allowExternal} onCheckedChange={(c) => setSettings({ ...settings, allowExternal: c })} data-testid={`switch-email-external-${appId}`} />
              Allow addresses outside the company
              <span className="text-xs text-muted-foreground">(off: only the company's users and employees can receive the app's emails)</span>
            </label>
            <div className="flex justify-end gap-2">
              {settingsDirty && <Button size="sm" variant="ghost" onClick={() => setSettings(data.settings)}>Undo</Button>}
              <Button size="sm" disabled={!settingsDirty || saveSettings.isPending} onClick={() => saveSettings.mutate()} data-testid={`button-save-email-settings-${appId}`}>
                {saveSettings.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Save sender
              </Button>
            </div>
          </section>

          {/* Rules */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Email rules</p>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={addRule} data-testid={`button-add-email-rule-${appId}`}><Plus className="h-3 w-3 mr-1" />Add rule</Button>
            </div>
            <p className="text-[11px] text-muted-foreground">Sent by the server when a record changes, even if nobody has the page open. Use {"{{field}}"} in the subject and message to fill in the record's values, e.g. {"{{employeeName}}"}.</p>
            <datalist id={`collections-${appId}`}>{collections.map((c) => <option key={c} value={c} />)}</datalist>
            {rules.length === 0 ? (
              <p className="text-xs text-muted-foreground border rounded-md p-3">No email rules. Add one here, or ask Claude in App Studio to propose them.</p>
            ) : (
              <div className="border rounded-md divide-y">
                {rules.map((r, i) => (
                  <div key={i} className="px-3 py-3 space-y-2" data-testid={`row-email-rule-${appId}-${r.key}`}>
                    <div className="flex items-center gap-2">
                      <Switch checked={r.enabled} onCheckedChange={(c) => upd(i, { enabled: c })} aria-label="Rule on" />
                      <Input className="h-8 flex-1" value={r.name} onChange={(e) => upd(i, { name: e.target.value })} aria-label="Rule name" />
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove ${r.name}`} onClick={() => setRules(rules.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span>When a record in</span>
                      <Input className="h-8 w-40 text-xs" list={`collections-${appId}`} value={r.collection} onChange={(e) => upd(i, { collection: e.target.value.trim() })} aria-label="Collection" />
                      <Select value={r.event} onValueChange={(v) => upd(i, { event: v as Rule["event"] })}>
                        <SelectTrigger className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>{Object.entries(EVENTS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
                      </Select>
                      <span>{r.event === "updated" ? "and" : "with"}</span>
                      <Input className="h-8 w-32 text-xs" placeholder="field (optional)" value={r.when?.field ?? ""}
                        onChange={(e) => upd(i, { when: e.target.value ? { field: e.target.value.trim(), equals: r.when?.equals ?? "" } : null })} aria-label="Condition field" />
                      <span>{r.event === "updated" ? "changes to" : "="}</span>
                      <Input className="h-8 w-32 text-xs" placeholder="value" disabled={!r.when?.field} value={r.when?.equals ?? ""}
                        onChange={(e) => upd(i, { when: { field: r.when?.field ?? "", equals: e.target.value } })} aria-label="Condition value" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span>Email</span>
                      {r.to.map((t, k) => (
                        <span key={k} className="flex items-center gap-1 border rounded-md pl-1 pr-0.5 py-0.5">
                          <Select value={t.type} onValueChange={(v) => upd(i, { to: r.to.map((x, j) => (j === k ? { type: v as Recipient["type"], value: v === "creator" ? undefined : "" } : x)) })}>
                            <SelectTrigger className="h-7 w-44 text-xs border-0 shadow-none"><SelectValue /></SelectTrigger>
                            <SelectContent>{Object.entries(RECIPIENT_TYPES).map(([k2, label]) => <SelectItem key={k2} value={k2}>{label}</SelectItem>)}</SelectContent>
                          </Select>
                          {t.type === "role" ? (
                            <Select value={t.value || undefined} onValueChange={(v) => upd(i, { to: r.to.map((x, j) => (j === k ? { ...x, value: v } : x)) })}>
                              <SelectTrigger className="h-7 w-36 text-xs"><SelectValue placeholder={data.roles.length ? "Choose role" : "No app roles"} /></SelectTrigger>
                              <SelectContent>{data.roles.map((ro) => <SelectItem key={ro.key} value={ro.key}>{ro.name}</SelectItem>)}</SelectContent>
                            </Select>
                          ) : t.type !== "creator" ? (
                            <Input className="h-7 w-44 text-xs" placeholder={t.type === "field" ? "field, e.g. managerEmail" : "name@company.com"} value={t.value ?? ""}
                              onChange={(e) => upd(i, { to: r.to.map((x, j) => (j === k ? { ...x, value: e.target.value.trim() } : x)) })} aria-label="Recipient" />
                          ) : null}
                          <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Remove recipient" onClick={() => upd(i, { to: r.to.filter((_, j) => j !== k) })}><X className="h-3 w-3" /></Button>
                        </span>
                      ))}
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => upd(i, { to: [...r.to, { type: "creator" }] })}><Plus className="h-3 w-3 mr-1" />Recipient</Button>
                    </div>
                    <Input className="h-8 text-xs" placeholder="Subject, e.g. Your leave request was {{status}}" value={r.subject} onChange={(e) => upd(i, { subject: e.target.value })} aria-label="Subject" />
                    <Textarea rows={3} className="text-xs" placeholder="Message" value={r.body} onChange={(e) => upd(i, { body: e.target.value })} aria-label="Message" />
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              {data.customized && data.hasDefault && (
                <Button size="sm" variant="ghost" className="mr-auto text-xs" disabled={resetRules.isPending}
                  onClick={() => { if (confirm("Use the app's default email rules again? This company's changes are removed.")) resetRules.mutate(); }}>
                  <RotateCcw className="h-3.5 w-3.5 mr-1" />Use the app's default rules
                </Button>
              )}
              {rulesDirty && <Button size="sm" variant="ghost" onClick={() => setRules(data.rules)}>Undo</Button>}
              <Button size="sm" disabled={!rulesDirty || saveRules.isPending} onClick={() => saveRules.mutate()} data-testid={`button-save-email-rules-${appId}`}>
                {saveRules.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Save rules
              </Button>
            </div>
          </section>

          {/* Log */}
          <section className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Latest emails</p>
            {data.log.length === 0 ? (
              <p className="text-xs text-muted-foreground">None sent yet.</p>
            ) : (
              <div className="border rounded-md divide-y text-xs">
                {data.log.slice(0, 10).map((l, i) => (
                  <div key={i} className="px-3 py-1.5 flex items-center gap-2">
                    <span className="text-muted-foreground w-32 shrink-0">{new Date(l.createdAt).toLocaleString()}</span>
                    <Badge variant={l.status === "sent" ? "secondary" : l.status === "partly-sent" ? "outline" : "destructive"} className="text-[10px]">{l.status.replace("-", " ")}</Badge>
                    {l.env === "draft" && <Badge variant="outline" className="text-[10px]">preview</Badge>}
                    <span className="truncate flex-1" title={l.error ?? l.subject}>{l.subject}{l.attachments?.length ? ` · 📎 ${l.attachments.map((x: any) => x.name).join(", ")}` : ""}{l.error ? ` · ${l.error}` : ""}</span>
                    <span className="text-muted-foreground shrink-0">{l.ruleKey ? `rule ${l.ruleKey}` : "page"} · {l.recipients.length} recipient{l.recipients.length === 1 ? "" : "s"}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ))}
    </div>
  );
}
