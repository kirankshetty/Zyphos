import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown, ChevronRight, KeyRound, Loader2, Plus, RotateCcw, Trash2, UserCog } from "lucide-react";

// Access Control → Custom Apps → Roles & permissions: the app's own roles, which pages each
// role sees, what each role may do with each kind of data, and named actions. The server
// enforces all of it (server/app-rbac.ts). Company admins and super-admins edit it per company.

export type Scope = "none" | "own" | "department" | "all";
export type Reach = "none" | "own" | "all";
export type CollectionPerm = { view: Scope; create: boolean; edit: Reach; delete: Reach };
export type AppRole = { key: string; name: string; description?: string; guest?: boolean };
export type AppAction = {
  key: string; name: string; description?: string; roles: string[]; fields: string[]; agents: string[];
  email?: boolean; integrations?: string[]; guests?: boolean; company?: boolean; command?: boolean; switchCompany?: boolean; users?: boolean;
};
export type AccessModel = {
  roles: AppRole[];
  defaultRole: string | null;
  pages: Record<string, string[]>;
  data: Record<string, Record<string, CollectionPerm>>;
  actions: AppAction[];
};
export type AppAccessInfo = { model: AccessModel; customized: boolean; hasDefault: boolean; collections: string[]; agents: string[]; integrations?: string[] };

const FALLBACK: CollectionPerm = { view: "own", create: true, edit: "own", delete: "none" };
const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const VIEW_LABELS: Record<Scope, string> = { none: "No access", own: "Own records", department: "Own department", all: "All records" };
const REACH_LABELS: Record<Reach, string> = { none: "No", own: "Own", all: "All" };
const humanize = (c: string) => (c === "*" ? "All other data" : c.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (x) => x.toUpperCase()));

/** Which app roles a role or user gets (an assignment row). Empty: the app's default role. */
export function AppRolesPicker({ roles, defaultRole, value, onChange, testId }: {
  roles: AppRole[]; defaultRole: string | null; value: string[]; onChange: (v: string[]) => void; testId?: string;
}) {
  const names = value.map((k) => roles.find((r) => r.key === k)?.name).filter(Boolean);
  const def = roles.find((r) => r.key === defaultRole)?.name;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 w-full justify-between font-normal" data-testid={testId}>
          <span className="truncate text-left">{names.length ? names.join(", ") : <span className="text-muted-foreground">{def ? `${def} (default)` : "Default role"}</span>}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <p className="text-[11px] text-muted-foreground px-1 pb-1.5">App roles for this role or user. None ticked: the default role.</p>
        {roles.map((r) => (
          <label key={r.key} className="flex items-start gap-2 rounded px-1 py-1.5 hover:bg-muted cursor-pointer text-sm">
            <Checkbox className="mt-0.5" checked={value.includes(r.key)}
              onCheckedChange={(c) => onChange(c ? [...value, r.key] : value.filter((k) => k !== r.key))} />
            <span><span className="block">{r.name}</span>{r.description && <span className="block text-[11px] text-muted-foreground">{r.description}</span>}</span>
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export function AppRolesEditor({ appId, appName, pages, access, companyParam, companyId }: {
  appId: string; appName: string; pages: { id: string; name: string }[]; access: AppAccessInfo;
  companyParam: Record<string, string>; companyId: string;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [m, setM] = useState<AccessModel>(access.model);
  const server = JSON.stringify(access.model);
  useEffect(() => { setM(access.model); }, [server]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(m) !== server;
  const refresh = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/app-access/") || q.queryKey[0] === "/api/my-apps" || q.queryKey[0] === "app-access" });

  const save = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/app-access/apps/${appId}/roles`, { ...companyParam, model: m })).json(),
    onSuccess: () => { refresh(); toast({ title: "Roles and permissions saved", description: appName }); },
    onError: (e: any) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const reset = useMutation({
    mutationFn: async () => { await apiRequest("DELETE", `/api/app-access/apps/${appId}/roles?companyId=${encodeURIComponent(companyId)}`); },
    onSuccess: () => { refresh(); toast({ title: "Back to the app's default roles", description: appName }); },
    onError: (e: any) => toast({ title: "Not reset", description: e.message, variant: "destructive" }),
  });

  const set = (patch: Partial<AccessModel>) => setM({ ...m, ...patch });
  const roles = m.roles;

  // Roles
  const addRole = () => {
    let n = roles.length + 1;
    while (roles.some((r) => r.key === `role-${n}`)) n++;
    const role = { key: `role-${n}`, name: `Role ${n}` };
    set({ roles: [...roles, role], defaultRole: m.defaultRole ?? role.key });
  };
  const renameRole = (i: number, name: string) => set({ roles: roles.map((r, j) => (j === i ? { ...r, name } : r)) });
  const removeRole = (key: string) => {
    const left = roles.filter((r) => r.key !== key);
    const data: AccessModel["data"] = {};
    for (const [c, per] of Object.entries(m.data)) {
      const { [key]: _gone, ...rest } = per;
      if (Object.keys(rest).length) data[c] = rest;
    }
    setM({
      roles: left,
      defaultRole: m.defaultRole === key ? left[0]?.key ?? null : m.defaultRole,
      pages: Object.fromEntries(Object.entries(m.pages).map(([p, rs]) => [p, rs.filter((k) => k !== key)])),
      data,
      actions: m.actions.map((a) => ({ ...a, roles: a.roles.filter((k) => k !== key) })),
    });
  };

  // Pages: no entry = every role
  const pageRoles = (pageId: string) => m.pages[pageId] ?? roles.map((r) => r.key);
  const togglePage = (pageId: string, role: string, on: boolean) => {
    const cur = pageRoles(pageId);
    const next = on ? Array.from(new Set([...cur, role])) : cur.filter((k) => k !== role);
    const pagesNext = { ...m.pages };
    if (next.length >= roles.length) delete pagesNext[pageId];
    else pagesNext[pageId] = next;
    set({ pages: pagesNext });
  };

  // Data
  const collections = Array.from(new Set([...access.collections, ...Object.keys(m.data).filter((c) => c !== "*")])).sort();
  collections.push("*");
  const perm = (c: string, role: string): CollectionPerm => m.data[c]?.[role] ?? (c !== "*" ? m.data["*"]?.[role] : undefined) ?? FALLBACK;
  const setPerm = (c: string, role: string, patch: Partial<CollectionPerm>) =>
    set({ data: { ...m.data, [c]: { ...(m.data[c] ?? {}), [role]: { ...perm(c, role), ...patch } } } });

  // Actions
  const addAction = () => {
    let n = m.actions.length + 1;
    while (m.actions.some((a) => a.key === `action-${n}`)) n++;
    set({ actions: [...m.actions, { key: `action-${n}`, name: `New action ${n}`, roles: [], fields: [], agents: [] }] });
  };
  const updAction = (i: number, patch: Partial<AppAction>) => set({ actions: m.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  return (
    <div className="space-y-3 border-t pt-4" data-testid={`roles-editor-${appId}`}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="flex items-start gap-1.5 text-left" onClick={() => setOpen(!open)} data-testid={`button-toggle-roles-${appId}`}>
          {open ? <ChevronDown className="h-4 w-4 mt-0.5" /> : <ChevronRight className="h-4 w-4 mt-0.5" />}
          <span>
            <span className="text-sm font-medium flex items-center gap-2">
              Roles &amp; permissions
              {roles.length > 0 ? <Badge variant="secondary" className="text-[10px]">{roles.length} roles</Badge> : <Badge variant="outline" className="text-[10px]">Not set: full access</Badge>}
              {access.customized && <Badge variant="outline" className="text-[10px]">Changed for this company</Badge>}
            </span>
            <span className="block text-xs text-muted-foreground">What each kind of user can see and do inside the app. Company administrators always have full access.</span>
          </span>
        </button>
      </div>

      {open && (
        <div className="space-y-5 pl-5">
          {/* Roles */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground flex items-center gap-1.5"><UserCog className="h-3.5 w-3.5" />App roles</p>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={addRole} data-testid={`button-add-app-role-${appId}`}><Plus className="h-3 w-3 mr-1" />Add role</Button>
            </div>
            {roles.length === 0 ? (
              <p className="text-xs text-muted-foreground border rounded-md p-3">
                No roles yet, so everyone given the app can do everything in it. Add roles here, or ask Claude in App Studio to propose them for the app.
              </p>
            ) : (
              <div className="border rounded-md divide-y">
                {roles.map((r, i) => (
                  <div key={r.key} className="grid grid-cols-[1fr_1.6fr_auto_auto_auto] gap-2 px-3 py-2 items-center" data-testid={`row-app-role-${appId}-${r.key}`}>
                    <Input className="h-8" value={r.name} onChange={(e) => renameRole(i, e.target.value)} aria-label="Role name" />
                    <Input className="h-8" placeholder="Who has this role" value={r.description ?? ""}
                      onChange={(e) => set({ roles: roles.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} aria-label="Role description" />
                    <label className="flex items-center gap-1.5 text-xs whitespace-nowrap"
                      title="For people who aren't Zyphos users, such as candidates: they sign in at the app's address + /join with an access code and see only their own records">
                      <Checkbox checked={!!r.guest} data-testid={`check-role-guest-${appId}-${r.key}`}
                        onCheckedChange={(c) => set({ roles: roles.map((x, j) => (j === i ? { ...x, guest: c === true } : x)), ...(c === true && m.defaultRole === r.key ? { defaultRole: roles.find((x) => !x.guest && x.key !== r.key)?.key ?? null } : {}) })} />Guest
                    </label>
                    <label className={`flex items-center gap-1.5 text-xs whitespace-nowrap ${r.guest ? "opacity-40" : ""}`} title="The role for people given the app without an app role">
                      <input type="radio" name={`default-${appId}`} disabled={!!r.guest} checked={m.defaultRole === r.key} onChange={() => set({ defaultRole: r.key })} />Default
                    </label>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove ${r.name}`}
                      onClick={() => { if (confirm(`Remove the role "${r.name}"? People who have only this role get the default role.`)) removeRole(r.key); }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {roles.length > 0 && (
            <>
              {/* Pages */}
              <section className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Pages each role sees</p>
                <div className="border rounded-md overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead><tr className="bg-muted/50"><th className="text-left font-medium px-3 py-1.5">Page</th>{roles.map((r) => <th key={r.key} className="font-medium px-2 py-1.5 text-center whitespace-nowrap">{r.name}</th>)}</tr></thead>
                    <tbody className="divide-y">
                      {pages.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-1.5">{p.name}</td>
                          {roles.map((r) => (
                            <td key={r.key} className="text-center px-2 py-1.5">
                              <Checkbox checked={pageRoles(p.id).includes(r.key)} onCheckedChange={(c) => togglePage(p.id, r.key, !!c)}
                                aria-label={`${r.name} sees ${p.name}`} data-testid={`check-page-${appId}-${p.id}-${r.key}`} />
                            </td>
                          ))}
                        </tr>
                      ))}
                      {pages.length === 0 && <tr><td className="px-3 py-2 text-muted-foreground" colSpan={roles.length + 1}>Publish the app to set page access.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Data */}
              <section className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">What each role can do with the data</p>
                <p className="text-[11px] text-muted-foreground">Own: records the person created. Own department: also records created by people in the same department (from the employee records). Checked by the server on every request.</p>
                <div className="border rounded-md overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50">
                        <th className="text-left font-medium px-3 py-1.5">Data</th><th className="text-left font-medium px-2 py-1.5">Role</th>
                        <th className="text-left font-medium px-2 py-1.5">See</th><th className="font-medium px-2 py-1.5">Add</th>
                        <th className="text-left font-medium px-2 py-1.5">Change</th><th className="text-left font-medium px-2 py-1.5">Delete</th>
                      </tr>
                    </thead>
                    <tbody>
                      {collections.map((c) => roles.map((r, ri) => {
                        const p = perm(c, r.key);
                        return (
                          <tr key={`${c}-${r.key}`} className={ri === 0 ? "border-t" : ""} data-testid={`row-data-${appId}-${c}-${r.key}`}>
                            {ri === 0 && <td rowSpan={roles.length} className="px-3 py-1.5 align-top font-medium">{humanize(c)}</td>}
                            <td className="px-2 py-1 whitespace-nowrap">{r.name}</td>
                            <td className="px-2 py-1">
                              <Select value={p.view} onValueChange={(v: any) => setPerm(c, r.key, { view: v })}>
                                <SelectTrigger className="h-7 w-[140px] text-xs" data-testid={`select-view-${appId}-${c}-${r.key}`}><SelectValue /></SelectTrigger>
                                <SelectContent>{(Object.keys(VIEW_LABELS) as Scope[]).map((v) => <SelectItem key={v} value={v}>{VIEW_LABELS[v]}</SelectItem>)}</SelectContent>
                              </Select>
                            </td>
                            <td className="px-2 py-1 text-center"><Checkbox checked={p.create} onCheckedChange={(v) => setPerm(c, r.key, { create: !!v })} aria-label={`${r.name} can add ${humanize(c)}`} /></td>
                            {(["edit", "delete"] as const).map((k) => (
                              <td key={k} className="px-2 py-1">
                                <Select value={p[k]} onValueChange={(v: any) => setPerm(c, r.key, { [k]: v } as any)}>
                                  <SelectTrigger className="h-7 w-[84px] text-xs" data-testid={`select-${k}-${appId}-${c}-${r.key}`}><SelectValue /></SelectTrigger>
                                  <SelectContent>{(Object.keys(REACH_LABELS) as Reach[]).map((v) => <SelectItem key={v} value={v}>{REACH_LABELS[v]}</SelectItem>)}</SelectContent>
                                </Select>
                              </td>
                            ))}
                          </tr>
                        );
                      }))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Actions */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground flex items-center gap-1.5"><KeyRound className="h-3.5 w-3.5" />Actions</p>
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={addAction} data-testid={`button-add-action-${appId}`}><Plus className="h-3 w-3 mr-1" />Add action</Button>
                </div>
                <p className="text-[11px] text-muted-foreground">Named permissions such as "Approve leave". Pages show or hide buttons with them; protected fields (collection.field, e.g. leaveRequests.status) can be changed only by roles with the action, and the listed agents and integrations run only for them. Once an action has "Only these roles send email", other roles can't send email from the app's pages.</p>
                {m.actions.length === 0 ? (
                  <p className="text-xs text-muted-foreground border rounded-md p-3">No actions.</p>
                ) : (
                  <div className="border rounded-md divide-y">
                    {m.actions.map((a, i) => (
                      <div key={i} className="px-3 py-2 space-y-2" data-testid={`row-action-${appId}-${a.key}`}>
                        <div className="flex items-center gap-2">
                          <Input className="h-8 flex-1" value={a.name} onChange={(e) => updAction(i, { name: e.target.value })} aria-label="Action name" />
                          <code className="text-[11px] text-muted-foreground hidden sm:block" title="Pages check it with zyphos.can()">{a.key}</code>
                          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove ${a.name}`} onClick={() => set({ actions: m.actions.filter((_, j) => j !== i) })}><Trash2 className="h-3.5 w-3.5" /></Button>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {roles.map((r) => (
                            <label key={r.key} className="flex items-center gap-1.5 text-xs">
                              <Checkbox checked={a.roles.includes(r.key)} onCheckedChange={(c) => updAction(i, { roles: c ? [...a.roles, r.key] : a.roles.filter((k) => k !== r.key) })}
                                data-testid={`check-action-${appId}-${a.key}-${r.key}`} />{r.name}
                            </label>
                          ))}
                        </div>
                        <div className="grid sm:grid-cols-2 gap-2">
                          <Input className="h-8 text-xs" placeholder="Protected fields, e.g. leaveRequests.status" value={a.fields.join(", ")}
                            onChange={(e) => updAction(i, { fields: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} aria-label="Protected fields" />
                          <Input className="h-8 text-xs" placeholder={access.agents.length ? `Agents only these roles run: ${access.agents.slice(0, 2).join(", ")}` : "Agents only these roles run"}
                            value={a.agents.join(", ")} onChange={(e) => updAction(i, { agents: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} aria-label="Agents" />
                          <Input className="h-8 text-xs" placeholder={access.integrations?.length ? `Integrations only these roles call: ${access.integrations.slice(0, 2).join(", ")}` : "Integrations only these roles call"}
                            value={(a.integrations ?? []).join(", ")} onChange={(e) => updAction(i, { integrations: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} aria-label="Integrations" />
                          <label className="flex items-center gap-1.5 text-xs">
                            <Checkbox checked={!!a.email} onCheckedChange={(c) => updAction(i, { email: c === true })} data-testid={`check-action-email-${appId}-${a.key}`} />
                            Only these roles send email from pages
                          </label>
                          <label className="flex items-center gap-1.5 text-xs">
                            <Checkbox checked={!!a.guests} onCheckedChange={(c) => updAction(i, { guests: c === true })} data-testid={`check-action-guests-${appId}-${a.key}`} />
                            These roles invite guests (candidates); otherwise only administrators
                          </label>
                          <label className="flex items-center gap-1.5 text-xs">
                            <Checkbox checked={!!a.company} onCheckedChange={(c) => updAction(i, { company: c === true })} data-testid={`check-action-company-${appId}-${a.key}`} />
                            These roles edit the company's details in Zyphos (address, GST, contacts, logo, sub-companies); otherwise only administrators
                          </label>
                          <label className="flex items-center gap-1.5 text-xs">
                            <Checkbox checked={!!a.command} onCheckedChange={(c) => updAction(i, { command: c === true })} data-testid={`check-action-command-${appId}-${a.key}`} />
                            These roles use the Command Centre (instructions in plain words, reports); otherwise only administrators
                          </label>
                          <label className="flex items-center gap-1.5 text-xs">
                            <Checkbox checked={!!a.switchCompany} onCheckedChange={(c) => updAction(i, { switchCompany: c === true })} data-testid={`check-action-switch-${appId}-${a.key}`} />
                            These roles (at company level) switch to a sub-company and work in its data; otherwise only administrators
                          </label>
                          <label className="flex items-center gap-1.5 text-xs">
                            <Checkbox checked={!!a.users} onCheckedChange={(c) => updAction(i, { users: c === true })} data-testid={`check-action-users-${appId}-${a.key}`} />
                            These roles add and change the company's users in the app (giving only roles they hold); otherwise only administrators
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          <div className="flex items-center justify-end gap-2">
            {access.customized && access.hasDefault && (
              <Button size="sm" variant="ghost" className="mr-auto text-xs" disabled={reset.isPending}
                onClick={() => { if (confirm("Use the app's default roles and permissions (from App Studio) instead of this company's changes?")) reset.mutate(); }}>
                <RotateCcw className="h-3.5 w-3.5 mr-1" />Use the app's default
              </Button>
            )}
            {dirty && <Button size="sm" variant="ghost" onClick={() => setM(access.model)}>Undo changes</Button>}
            <Button size="sm" disabled={!dirty || save.isPending || roles.some((r) => !r.name.trim())} onClick={() => save.mutate()} data-testid={`button-save-roles-${appId}`}>
              {save.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}Save roles &amp; permissions
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export { keyOf as roleKeyOf };
