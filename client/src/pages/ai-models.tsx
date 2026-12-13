// Super-admin: which AI models Zyphos features and agents use (server/ai-models.ts).
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";

type Tier = "standard" | "advanced";
type Choice = { id: string; provider: "openai" | "anthropic"; label: string; price?: [number, number] };
type Settings = {
  defaults: Record<Tier, string>;
  platform: { standard: string | null; advanced: string | null; updatedAt: string | null };
  effective: Record<Tier, string>;
  overrides: { companyId: string; companyName: string; standard: string | null; advanced: string | null; updatedAt: string | null }[];
  agents: { model: string; count: number }[];
  companies: { id: string; name: string }[];
};

const INHERIT = "__inherit__";
const TIER_TEXT: Record<Tier, { title: string; uses: string }> = {
  standard: {
    title: "Standard model",
    uses: "Agents set to follow it, chat assistants (FAQ, onboarding, helpdesk replies, Command Centre), payroll set-up and salary calculation, the employee-import mapper, and the workflow and agent generators.",
  },
  advanced: {
    title: "Advanced model",
    uses: "Page generation and page assist, employee AI insights, the prompt generator, payroll commands, integration generation, and data repository scans.",
  },
};

const price = (c?: Choice) => (c?.price ? `$${c.price[0]} / $${c.price[1]} per M tokens` : "");

function ModelSelect({ value, onChange, models, inheritLabel, testId }: {
  value: string | null; onChange: (v: string | null) => void; models: Choice[]; inheritLabel: string; testId: string;
}) {
  const groups: [string, Choice[]][] = [
    ["OpenAI", models.filter((m) => m.provider === "openai")],
    ["Anthropic (Claude)", models.filter((m) => m.provider === "anthropic")],
  ];
  const known = !value || models.some((m) => m.id === value);
  return (
    <Select value={value ?? INHERIT} onValueChange={(v) => onChange(v === INHERIT ? null : v)}>
      <SelectTrigger className="w-full" data-testid={testId}><SelectValue /></SelectTrigger>
      <SelectContent className="max-h-80">
        <SelectItem value={INHERIT}>{inheritLabel}</SelectItem>
        {!known && value && <SelectItem value={value}>{value} (not offered now)</SelectItem>}
        {groups.map(([name, list]) => list.length > 0 && (
          <SelectGroup key={name}>
            <SelectLabel>{name}</SelectLabel>
            {list.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                <span>{m.label}</span>
                {m.price && <span className="ml-2 text-xs text-muted-foreground">{price(m)}</span>}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function AiModelsPage() {
  const { toast } = useToast();
  const settings = useQuery<Settings>({ queryKey: ["/api/ai-models/settings"] });
  const available = useQuery<{ models: Choice[]; errors: string[] }>({ queryKey: ["/api/ai-models/available"], staleTime: 60 * 60_000 });
  const models = available.data?.models ?? [];
  const byId = useMemo(() => Object.fromEntries(models.map((m) => [m.id, m])), [models]);

  const [platform, setPlatform] = useState<Record<Tier, string | null>>({ standard: null, advanced: null });
  useEffect(() => {
    if (settings.data) setPlatform({ standard: settings.data.platform.standard, advanced: settings.data.platform.advanced });
  }, [settings.data]);

  const [company, setCompany] = useState<string>("");
  const [companyModels, setCompanyModels] = useState<Record<Tier, string | null>>({ standard: null, advanced: null });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["/api/ai-models/settings"] });
  const fail = (e: any) => toast({ title: "Not saved", description: String(e?.message ?? e).replace(/^\d+:\s*/, ""), variant: "destructive" });

  const save = useMutation({
    mutationFn: (body: any) => apiRequest("PUT", "/api/ai-models/settings", body),
    onSuccess: (_r, body: any) => {
      toast({ title: body.companyId ? "Company models saved" : "Platform models saved" });
      if (body.companyId) { setCompany(""); setCompanyModels({ standard: null, advanced: null }); }
      refresh();
    },
    onError: fail,
  });
  const removeOverride = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/ai-models/settings/${id}`),
    onSuccess: () => { toast({ title: "The company now uses the platform models" }); refresh(); },
    onError: fail,
  });
  const follow = useMutation({
    mutationFn: (body: { from: string; tier: Tier }) => apiRequest("POST", "/api/ai-models/agents/follow", body).then((r) => r.json()),
    onSuccess: (r: any) => { toast({ title: `${r.updated} agent${r.updated === 1 ? "" : "s"} now follow the platform model` }); refresh(); },
    onError: fail,
  });

  if (settings.isLoading) return <div className="p-6 space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-64 w-full" /></div>;
  const s = settings.data;
  if (!s) return <div className="p-6 text-sm text-muted-foreground">AI model settings could not be loaded.</div>;

  const dirty = platform.standard !== s.platform.standard || platform.advanced !== s.platform.advanced;
  const tierAgents = s.agents.filter((a) => a.model.startsWith("platform:"));
  const fixedAgents = s.agents.filter((a) => !a.model.startsWith("platform:"));
  const label = (id: string | null) => (id ? byId[id]?.label ?? id : "");

  return (
    <div className="p-6 space-y-6 max-w-5xl" data-testid="ai-models-page">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Models</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Choose the models that Zyphos features and agents use. Claude models are called through Anthropic, OpenAI models through OpenAI.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => queryClient.fetchQuery({ queryKey: ["/api/ai-models/available?refresh=1"] }).then((d: any) => queryClient.setQueryData(["/api/ai-models/available"], d))}
          disabled={available.isFetching} data-testid="button-refresh-models">
          <RefreshCw className={`h-4 w-4 mr-2 ${available.isFetching ? "animate-spin" : ""}`} />Refresh model list
        </Button>
      </div>

      {available.data?.errors?.length ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm">
          Some models could not be listed: {available.data.errors.join("; ")}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Platform models</CardTitle>
          <CardDescription>Used by every company that has no models of its own. A new model gets one short test call before it is saved.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {(["standard", "advanced"] as Tier[]).map((t) => (
            <div key={t} className="grid md:grid-cols-[1fr_320px] gap-3 items-start">
              <div>
                <div className="font-medium flex items-center gap-2">
                  {TIER_TEXT[t].title}
                  <Badge variant="secondary" className="font-normal">now {label(s.effective[t])}</Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-1">{TIER_TEXT[t].uses}</p>
                {byId[s.effective[t]]?.price && <p className="text-xs text-muted-foreground mt-1">{price(byId[s.effective[t]])}</p>}
              </div>
              <ModelSelect value={platform[t]} onChange={(v) => setPlatform({ ...platform, [t]: v })} models={models}
                inheritLabel={`Zyphos default (${s.defaults[t]})`} testId={`select-platform-${t}`} />
            </div>
          ))}
          <div className="flex justify-end gap-2">
            {dirty && <Button variant="ghost" onClick={() => setPlatform({ standard: s.platform.standard, advanced: s.platform.advanced })}>Undo</Button>}
            <Button disabled={!dirty || save.isPending} onClick={() => save.mutate({ companyId: "", ...platform })} data-testid="button-save-platform">
              {save.isPending && !save.variables?.companyId && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Save platform models
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Company models</CardTitle>
          <CardDescription>Give one company other models, for example a premium plan. Its sub-companies use the same models. A tier left on "Platform model" follows the platform.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {s.overrides.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Company</TableHead><TableHead>Standard</TableHead><TableHead>Advanced</TableHead><TableHead className="w-24" /></TableRow>
              </TableHeader>
              <TableBody>
                {s.overrides.map((o) => (
                  <TableRow key={o.companyId} data-testid={`row-override-${o.companyId}`}>
                    <TableCell className="font-medium">{o.companyName}</TableCell>
                    <TableCell>{o.standard ? label(o.standard) : <span className="text-muted-foreground">Platform model</span>}</TableCell>
                    <TableCell>{o.advanced ? label(o.advanced) : <span className="text-muted-foreground">Platform model</span>}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="sm" onClick={() => { setCompany(o.companyId); setCompanyModels({ standard: o.standard, advanced: o.advanced }); }}>Edit</Button>
                      <Button variant="ghost" size="icon" aria-label="Use platform models" disabled={removeOverride.isPending} onClick={() => removeOverride.mutate(o.companyId)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <div className="grid md:grid-cols-3 gap-3 items-end">
            <div>
              <div className="text-xs font-medium mb-1">Company</div>
              <Select value={company} onValueChange={(v) => {
                setCompany(v);
                const o = s.overrides.find((x) => x.companyId === v);
                setCompanyModels({ standard: o?.standard ?? null, advanced: o?.advanced ?? null });
              }}>
                <SelectTrigger data-testid="select-company"><SelectValue placeholder="Choose a company" /></SelectTrigger>
                <SelectContent className="max-h-80">
                  {s.companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {(["standard", "advanced"] as Tier[]).map((t) => (
              <div key={t}>
                <div className="text-xs font-medium mb-1">{TIER_TEXT[t].title}</div>
                <ModelSelect value={companyModels[t]} onChange={(v) => setCompanyModels({ ...companyModels, [t]: v })} models={models}
                  inheritLabel={`Platform model (${label(s.effective[t])})`} testId={`select-company-${t}`} />
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <Button disabled={!company || save.isPending} onClick={() => save.mutate({ companyId: company, ...companyModels })} data-testid="button-save-company">
              {save.isPending && !!save.variables?.companyId && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Save company models
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Agents</CardTitle>
          <CardDescription>
            An agent follows a platform model or keeps a model of its own (set in AI Agents). Agents on a Claude model run on Claude.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {tierAgents.map((a) => (
            <div key={a.model} className="flex items-center justify-between text-sm">
              <span>{a.count} agent{a.count === 1 ? "" : "s"} follow the {a.model === "platform:advanced" ? "advanced" : "standard"} model</span>
              <Badge variant="secondary" className="font-normal">{label(s.effective[a.model === "platform:advanced" ? "advanced" : "standard"])}</Badge>
            </div>
          ))}
          {fixedAgents.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Own model</TableHead><TableHead className="w-20">Agents</TableHead><TableHead className="w-80" /></TableRow>
              </TableHeader>
              <TableBody>
                {fixedAgents.map((a) => (
                  <TableRow key={a.model}>
                    <TableCell>{label(a.model)}{!byId[a.model] && models.length > 0 && <span className="ml-2 text-xs text-amber-600">not offered now</span>}</TableCell>
                    <TableCell>{a.count}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button variant="outline" size="sm" className="mr-2" disabled={follow.isPending} onClick={() => follow.mutate({ from: a.model, tier: "standard" })}
                        data-testid={`button-follow-standard-${a.model}`}>Follow standard</Button>
                      <Button variant="outline" size="sm" disabled={follow.isPending} onClick={() => follow.mutate({ from: a.model, tier: "advanced" })}>Follow advanced</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
