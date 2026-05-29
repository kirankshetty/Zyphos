import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Database, Plus, RefreshCw, Trash2, CheckCircle2, AlertCircle, Clock, Loader2,
  ChevronRight, ChevronDown, ChevronUp, ArrowRight, Eye, EyeOff, Pencil, Play, Pause, Link2,
  Table2, GitMerge, Layers, CalendarClock, ShieldCheck, Wand2, Copy, Check, Brain, Network,
  GitBranch, Star, Boxes, Link, Sparkles, Filter, BarChart3, Merge,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
} from "@/components/ui/accordion";
import type { DataRepository, DataRepositorySchemaItem, DataLake, DataLakeSyncSchedule } from "@shared/schema";

const DB_TYPES = [
  { value: "postgresql", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "mssql", label: "SQL Server" },
  { value: "mongodb", label: "MongoDB" },
  { value: "oracle", label: "Oracle" },
  { value: "bigquery", label: "Google BigQuery" },
  { value: "snowflake", label: "Snowflake" },
];

const DEFAULT_PORTS: Record<string, string> = {
  postgresql: "5432",
  mysql: "3306",
  mssql: "1433",
  mongodb: "27017",
  oracle: "1521",
  bigquery: "",
  snowflake: "",
};

const USES_URI = ["bigquery", "snowflake"];
const USES_CONN_STRING = ["mongodb"];

const FREQ_OPTIONS = [
  { value: "hourly", label: "Every Hour" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];

function statusBadge(status: string) {
  const map: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
    pending:    { label: "Pending",    variant: "outline" },
    connected:  { label: "Connected",  variant: "default" },
    scanning:   { label: "Scanning…",  variant: "secondary" },
    scanned:    { label: "Scanned",    variant: "default" },
    error:      { label: "Error",      variant: "destructive" },
  };
  const s = map[status] ?? { label: status, variant: "outline" };
  return <Badge variant={s.variant} data-testid={`badge-status-${status}`}>{s.label}</Badge>;
}

function StatusIcon({ status }: { status: string }) {
  if (status === "connected" || status === "scanned") return <CheckCircle2 className="w-4 h-4 text-green-500" />;
  if (status === "error") return <AlertCircle className="w-4 h-4 text-destructive" />;
  if (status === "scanning") return <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />;
  return <Clock className="w-4 h-4 text-muted-foreground" />;
}

// ── Semantic Layer Components ─────────────────────────────────────────────────

function RelationshipView({ schemas }: { schemas: any[] }) {
  const [filter, setFilter] = useState<"all" | "explicit" | "ai">("all");

  const explicitFKs: any[] = [];
  schemas.forEach(s => {
    const cols = (s.columns || []) as any[];
    cols.forEach(col => {
      if (col.isForeignKey && col.references) {
        explicitFKs.push({ fromTable: s.tableName, fromColumn: col.name, toTable: col.references, toColumn: "Id", type: "many-to-one", source: "explicit", confidence: 1.0 });
      }
    });
  });

  const aiRels: any[] = [];
  schemas.forEach(s => {
    const rels = (s.aiRelationships || []) as any[];
    rels.forEach(r => {
      aiRels.push({ fromTable: s.tableName, fromColumn: r.joinColumn, toTable: r.relatedTable, toColumn: r.relatedColumn, type: r.relationshipType, source: "ai", confidence: r.confidence || 0, reasoning: r.reasoning });
    });
  });

  const all = [...explicitFKs, ...aiRels];
  const displayed = filter === "explicit" ? explicitFKs : filter === "ai" ? aiRels : all;

  if (!all.length) return (
    <div className="text-center py-8 border border-dashed rounded-lg text-sm text-muted-foreground">
      <GitBranch className="w-8 h-8 mx-auto mb-2 opacity-30" />
      No relationships found. Run AI Scan then Generate Semantic Layer.
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        {(["all","explicit","ai"] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={`text-xs px-3 py-1 rounded-full border transition-colors ${filter === f ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
            data-testid={`filter-rel-${f}`}>
            {f === "all" ? `All (${all.length})` : f === "explicit" ? `Explicit FK (${explicitFKs.length})` : `AI-Inferred (${aiRels.length})`}
          </button>
        ))}
      </div>

      <div className="rounded-lg border overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b bg-muted/30">
              <th className="text-left px-3 py-2 font-medium text-muted-foreground">From</th>
              <th className="px-1 py-2 text-muted-foreground">→</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground">To</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground">Type</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground">Source</th>
              <th className="text-left px-3 py-2 font-medium text-muted-foreground">Confidence</th>
            </tr>
          </thead>
          <tbody>
            {displayed.map((r, i) => (
              <tr key={i} className="border-b last:border-0 hover:bg-muted/10 transition-colors" data-testid={`rel-row-${i}`}>
                <td className="px-3 py-2">
                  <div className="font-mono font-medium text-foreground">{r.fromTable}</div>
                  {r.fromColumn && <div className="text-muted-foreground/70">.{r.fromColumn}</div>}
                </td>
                <td className="px-1 py-2 text-center"><ArrowRight className="w-3 h-3 text-muted-foreground" /></td>
                <td className="px-3 py-2">
                  <div className="font-mono font-medium text-foreground">{r.toTable}</div>
                  {r.toColumn && <div className="text-muted-foreground/70">.{r.toColumn}</div>}
                </td>
                <td className="px-3 py-2"><Badge variant="outline" className="text-[10px] py-0 capitalize">{r.type?.replace(/-/g, " ")}</Badge></td>
                <td className="px-3 py-2">
                  {r.source === "explicit"
                    ? <Badge className="text-[10px] py-0 bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30">FK Constraint</Badge>
                    : <Badge className="text-[10px] py-0 bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/30">AI Inferred</Badge>}
                </td>
                <td className="px-3 py-2 text-muted-foreground">
                  {r.confidence < 1 ? (
                    <div title={r.reasoning} className="flex items-center gap-1">
                      <div className="w-12 h-1.5 rounded-full bg-muted overflow-hidden">
                        <div className="h-full bg-primary rounded-full" style={{ width: `${Math.round(r.confidence * 100)}%` }} />
                      </div>
                      <span className="text-[10px]">{Math.round(r.confidence * 100)}%</span>
                    </div>
                  ) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BusinessEntityCard({ entity }: { entity: any }) {
  const [expanded, setExpanded] = useState(false);
  const cols = (entity.columns || []) as any[];
  const rels = (entity.relationships || []) as any[];
  const sources = (entity.sourceTables || []) as string[];

  return (
    <div className="rounded-lg border bg-card" data-testid={`entity-card-${entity.entityName}`}>
      <div className="flex items-start gap-3 p-3">
        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <Boxes className="w-4 h-4 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-sm">{entity.businessName}</div>
              <div className="text-[10px] font-mono text-muted-foreground">{entity.entityName}</div>
            </div>
            <button onClick={() => setExpanded(!expanded)} className="text-muted-foreground hover:text-foreground p-1 shrink-0" data-testid={`expand-entity-${entity.entityName}`}>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
          {entity.description && <div className="text-xs text-muted-foreground mt-1">{entity.description}</div>}
          <div className="flex flex-wrap gap-1 mt-2">
            {sources.map((t, i) => (
              <span key={i} className="text-[10px] bg-muted/50 border rounded px-1.5 py-0.5 font-mono">{t}</span>
            ))}
            {rels.map((r, i) => (
              <Badge key={i} variant="outline" className="text-[10px] py-0">
                <ArrowRight className="w-2 h-2 mr-0.5" />{r.relatedEntity}
              </Badge>
            ))}
          </div>
        </div>
      </div>
      {expanded && cols.length > 0 && (
        <div className="border-t px-3 pb-3">
          <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide pt-3 pb-2">Columns ({cols.length})</div>
          <div className="space-y-1 max-h-48 overflow-y-auto">
            {cols.map((col, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <span className="font-mono text-foreground w-32 shrink-0 truncate">{col.name}</span>
                <span className="text-muted-foreground/50 w-16 shrink-0 truncate">{col.type}</span>
                <span className="text-muted-foreground flex-1 truncate">{col.description}</span>
                {col.sourceTable && <span className="text-[10px] text-muted-foreground/40 shrink-0 font-mono">← {col.sourceTable}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StarSchemaView({ entities }: { entities: any[] }) {
  const factTable = entities.find(e => e.starSchemaRole === "fact");
  const dimTables = entities.filter(e => e.starSchemaRole === "dimension");

  if (!factTable && !dimTables.length) return (
    <div className="text-center py-8 border border-dashed rounded-lg text-sm text-muted-foreground">
      <Star className="w-8 h-8 mx-auto mb-2 opacity-30" />
      No star schema generated yet. Click "Generate Semantic Layer" to create one.
    </div>
  );

  return (
    <div className="space-y-4">
      {factTable && (
        <div>
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" /> Fact Table
          </div>
          <div className="rounded-lg border bg-primary/5 border-primary/20 p-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/20 flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5 text-primary" />
              </div>
              <div className="flex-1">
                <div className="font-semibold">{factTable.businessName}</div>
                <div className="text-xs font-mono text-muted-foreground">{factTable.entityName}</div>
                {factTable.description && <div className="text-xs text-muted-foreground mt-1">{factTable.description}</div>}
                <div className="flex flex-wrap gap-1 mt-2">
                  {(factTable.sourceTables || []).map((t: string, i: number) => (
                    <span key={i} className="text-[10px] bg-muted/50 border rounded px-1.5 py-0.5 font-mono">{t}</span>
                  ))}
                </div>
                {(factTable.columns || []).length > 0 && (
                  <div className="mt-3 space-y-1 max-h-36 overflow-y-auto">
                    {(factTable.columns || []).map((col: any, i: number) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <span className="font-mono text-foreground w-28 shrink-0 truncate">{col.name}</span>
                        <span className="text-muted-foreground/50 w-14 shrink-0 truncate">{col.type}</span>
                        <span className="text-muted-foreground flex-1 truncate">{col.description}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {dimTables.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" /> Dimension Tables ({dimTables.length})
          </div>
          <div className="grid grid-cols-1 gap-3">
            {dimTables.map((dim: any) => (
              <div key={dim.id} className="rounded-lg border bg-card p-3" data-testid={`dim-${dim.entityName}`}>
                <div className="flex items-start gap-2">
                  <div className="w-7 h-7 rounded bg-muted flex items-center justify-center shrink-0">
                    <Layers className="w-3.5 h-3.5 text-muted-foreground" />
                  </div>
                  <div className="flex-1">
                    <div className="font-medium text-sm">{dim.businessName}</div>
                    <div className="text-[10px] font-mono text-muted-foreground">{dim.entityName}</div>
                    {dim.description && <div className="text-xs text-muted-foreground mt-0.5">{dim.description}</div>}
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {(dim.sourceTables || []).map((t: string, i: number) => (
                        <span key={i} className="text-[10px] bg-muted/50 border rounded px-1.5 py-0.5 font-mono">{t}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EntityCard({ schema, onSave }: {
  schema: DataRepositorySchemaItem & { tableDescription?: string; columnDescriptions?: Record<string, string> };
  onSave: (desc: string, colDescs: Record<string, string>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [desc, setDesc] = useState(schema.tableDescription || "");
  const [colDescs, setColDescs] = useState<Record<string, string>>(schema.columnDescriptions || {});
  const [expanded, setExpanded] = useState(false);
  const cols = (schema.columns || []) as any[];
  const pkCols = cols.filter(c => c.isPrimaryKey);
  const relationships = ((schema.confirmedRelationships as any[] || []).length
    ? schema.confirmedRelationships as any[]
    : schema.aiRelationships as any[] || []);

  const save = () => { onSave(desc, colDescs); setEditing(false); };

  return (
    <div className="rounded-lg border bg-card" data-testid={`entity-card-${schema.tableName}`}>
      <div className="flex items-start gap-2 p-3">
        <Table2 className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-sm">{schema.tableName}</span>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <Badge variant="outline" className="text-[10px] py-0">{schema.tableType}</Badge>
                {schema.rowEstimate != null && <span className="text-xs text-muted-foreground">~{schema.rowEstimate.toLocaleString()} rows</span>}
                {pkCols.length > 0 && <span className="text-xs text-muted-foreground">PK: {pkCols.map((c: any) => c.name).join(", ")}</span>}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {!editing && (
                <button
                  className="text-muted-foreground hover:text-foreground p-1"
                  onClick={() => { setDesc(schema.tableDescription || ""); setColDescs(schema.columnDescriptions || {}); setEditing(true); setExpanded(true); }}
                  data-testid={`button-edit-entity-${schema.tableName}`}
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
              <button
                className="text-muted-foreground hover:text-foreground p-1"
                onClick={() => setExpanded(!expanded)}
                data-testid={`button-expand-entity-${schema.tableName}`}
              >
                {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            </div>
          </div>

          {/* Description */}
          <div className="mt-1.5">
            {editing ? (
              <div className="space-y-2">
                <Textarea
                  className="text-xs min-h-[60px] resize-none"
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                  placeholder="Describe the business purpose of this table…"
                  data-testid={`textarea-entity-desc-${schema.tableName}`}
                />
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">
                {schema.tableDescription || <span className="italic opacity-50">No description — click edit to add or re-run AI enrichment.</span>}
              </div>
            )}
          </div>

          {/* Relationships */}
          {relationships.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {relationships.slice(0, 4).map((r: any, i: number) => (
                <Badge key={i} variant={(schema.confirmedRelationships as any[] || []).length ? "default" : "outline"} className="text-[10px] py-0">
                  <ArrowRight className="w-2.5 h-2.5 mr-0.5" />{r.relatedTable}
                  <span className="ml-1 opacity-60">{r.relationshipType?.replace(/-/g, "→")}</span>
                </Badge>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Columns expanded view */}
      {expanded && (
        <div className="border-t">
          <div className="p-3 space-y-1 max-h-56 overflow-y-auto">
            {cols.map((col: any) => (
              <div key={col.name} className="flex items-start gap-2 text-xs">
                <div className="flex items-center gap-1 w-32 shrink-0">
                  <span className={`font-mono font-medium truncate ${col.isPrimaryKey ? "text-amber-600 dark:text-amber-400" : col.isForeignKey ? "text-blue-600 dark:text-blue-400" : ""}`}>
                    {col.name}
                  </span>
                  {col.isPrimaryKey && <span className="text-[9px] bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-1 rounded shrink-0">PK</span>}
                  {col.isForeignKey && <span className="text-[9px] bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-1 rounded shrink-0">FK</span>}
                </div>
                <span className="text-muted-foreground/50 shrink-0 w-16 truncate">{col.type}</span>
                <div className="flex-1 text-muted-foreground">
                  {editing ? (
                    <input
                      className="w-full text-xs bg-transparent border-b border-dashed border-border/60 focus:outline-none focus:border-primary placeholder:opacity-40"
                      value={colDescs[col.name] || ""}
                      onChange={e => setColDescs(p => ({ ...p, [col.name]: e.target.value }))}
                      placeholder="Describe this column…"
                    />
                  ) : (
                    <span className={colDescs[col.name] ? "" : "italic opacity-40"}>{colDescs[col.name] || "—"}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
          {editing && (
            <div className="flex gap-2 px-3 pb-3">
              <Button size="sm" className="h-7 text-xs" onClick={save}>Save</Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SemanticTab({ repo }: { repo: DataRepository }) {
  const { toast } = useToast();
  const [contextEdit, setContextEdit] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("relationships");
  const [semanticPrompt, setSemanticPrompt] = useState("");

  const { data: schemas = [], refetch: refetchSchemas } = useQuery<DataRepositorySchemaItem[]>({
    queryKey: ["/api/data-repositories", repo.id, "schemas"],
  });

  const { data: semanticEntities = [], refetch: refetchEntities } = useQuery<any[]>({
    queryKey: ["/api/data-repositories", repo.id, "semantic-entities"],
  });

  const generateLayerMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/data-repositories/${repo.id}/generate-semantic-layer`, {
        userPrompt: semanticPrompt.trim() || undefined,
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.message); }
      return res.json();
    },
    onSuccess: (data: any) => {
      refetchEntities();
      refetchSchemas();
      toast({ title: "Semantic layer generated", description: `${data.entitiesCreated} entities created, ${data.inferredRelationships} relationships inferred.` });
    },
    onError: (err: any) => toast({ title: "Generation failed", description: err.message, variant: "destructive" }),
  });

  const saveContextMutation = useMutation({
    mutationFn: async (context: string) => {
      const res = await apiRequest("PUT", `/api/data-repositories/${repo.id}`, { semanticContext: context });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      setContextEdit(null);
      toast({ title: "Business context saved" });
    },
  });

  const updateSchemaMutation = useMutation({
    mutationFn: async ({ id, tableDescription, columnDescriptions }: any) => {
      const res = await apiRequest("PUT", `/api/data-repositories/${repo.id}/schemas/${id}`, { tableDescription, columnDescriptions });
      return res.json();
    },
    onSuccess: () => refetchSchemas(),
  });

  const guardrailsMutation = useMutation({
    mutationFn: async (allow: boolean) => {
      const res = await apiRequest("PUT", `/api/data-repositories/${repo.id}`, {
        queryGuardrails: { allowDestructive: allow, allowedOps: allow ? ["SELECT","INSERT","UPDATE","DELETE"] : ["SELECT"] },
      });
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] }),
  });

  const guardrails = (repo as any).queryGuardrails as { allowDestructive: boolean } | null ?? { allowDestructive: false };
  const semanticContext = (repo as any).semanticContext as string | null;
  const hasDescriptions = schemas.some((s: any) => s.tableDescription);
  const businessEntities = semanticEntities.filter((e: any) => e.entityType === "business_entity");
  const starEntities = semanticEntities.filter((e: any) => e.entityType === "fact_table" || e.entityType === "dimension_table");
  const isReady = ["scanned","connected","error"].includes(repo.status) && schemas.length > 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-semibold text-sm flex items-center gap-2">
              <Brain className="w-4 h-4 text-primary" />AI Semantic Layer
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Business analytics schema — fact tables per business process, dimension tables for analytical context
            </div>
          </div>
          {semanticEntities.length > 0 && !generateLayerMutation.isPending && (
            <div className="shrink-0 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Boxes className="w-3.5 h-3.5" />{semanticEntities.length} objects
            </div>
          )}
        </div>
        {/* Prompt + Generate */}
        <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
          <div className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5" />Analytics focus <span className="font-normal opacity-60">(optional)</span>
          </div>
          <Textarea
            className="text-sm min-h-[60px] bg-background resize-none"
            placeholder={`Describe what analytical use cases matter most — e.g. "Focus on payroll cost analytics by department and grade" or "Prioritise recruitment funnel and headcount trends" — or leave blank for full auto-detection.`}
            value={semanticPrompt}
            onChange={e => setSemanticPrompt(e.target.value)}
            disabled={generateLayerMutation.isPending}
            data-testid="textarea-semantic-prompt"
          />
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground">
              {semanticEntities.length > 0
                ? `Current layer: ${semanticEntities.filter((e:any)=>e.entityType==="fact_table").length} facts · ${semanticEntities.filter((e:any)=>e.entityType==="dimension_table").length} dims · ${semanticEntities.filter((e:any)=>e.entityType==="business_entity").length} entities`
                : "No semantic layer yet — AI will auto-detect domain and design the star schema"}
            </div>
            <Button size="sm" onClick={() => generateLayerMutation.mutate()}
              disabled={generateLayerMutation.isPending || !isReady} data-testid="button-generate-semantic-layer">
              {generateLayerMutation.isPending
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />Generating…</>
                : <><Sparkles className="w-3.5 h-3.5 mr-1.5" />{semanticEntities.length > 0 ? "Regenerate" : "Generate Semantic Layer"}</>}
            </Button>
          </div>
        </div>
      </div>

      {schemas.length === 0 ? (
        <div className="text-center text-sm text-muted-foreground py-10 border border-dashed rounded-lg">
          <Network className="w-8 h-8 mx-auto mb-2 opacity-30" />
          No schema discovered yet. Run an AI Scan from the Schema tab first.
        </div>
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="h-8 text-xs">
            <TabsTrigger value="relationships" className="text-xs" data-testid="semtab-relationships">
              <GitBranch className="w-3 h-3 mr-1" />Relationships
            </TabsTrigger>
            <TabsTrigger value="entities" className="text-xs" data-testid="semtab-entities">
              <Boxes className="w-3 h-3 mr-1" />Business Entities
              {businessEntities.length > 0 && <Badge className="ml-1 text-[9px] py-0 px-1 h-4">{businessEntities.length}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="star" className="text-xs" data-testid="semtab-star">
              <Star className="w-3 h-3 mr-1" />Star Schema
              {starEntities.length > 0 && <Badge className="ml-1 text-[9px] py-0 px-1 h-4">{starEntities.length}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="settings" className="text-xs" data-testid="semtab-settings">
              <ShieldCheck className="w-3 h-3 mr-1" />Settings
            </TabsTrigger>
          </TabsList>

          {/* ── Relationships Tab ── */}
          <TabsContent value="relationships" className="mt-3">
            <RelationshipView schemas={schemas} />
          </TabsContent>

          {/* ── Business Entities Tab ── */}
          <TabsContent value="entities" className="mt-3 space-y-3">
            {businessEntities.length === 0 ? (
              <div className="text-center py-10 border border-dashed rounded-lg text-sm text-muted-foreground">
                <Merge className="w-8 h-8 mx-auto mb-2 opacity-30" />
                <div className="font-medium">No business entities yet</div>
                <div className="text-xs mt-1">Click "Generate Semantic Layer" to let AI combine technical tables into business-friendly entities like EmployeeInfo, PayrollReport etc.</div>
              </div>
            ) : (
              <>
                <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Boxes className="w-3 h-3" />{businessEntities.length} business entities generated by AI
                </div>
                {businessEntities.map((entity: any) => (
                  <BusinessEntityCard key={entity.id} entity={entity} />
                ))}
              </>
            )}
            {/* Also show raw table entities with descriptions for editing */}
            <div className="pt-2 border-t">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Source Tables ({schemas.length})</div>
              <div className="space-y-2">
                {schemas.map((schema: any) => (
                  <EntityCard key={schema.id} schema={schema}
                    onSave={(desc, colDescs) => updateSchemaMutation.mutate({ id: schema.id, tableDescription: desc, columnDescriptions: colDescs })} />
                ))}
              </div>
            </div>
          </TabsContent>

          {/* ── Star Schema Tab ── */}
          <TabsContent value="star" className="mt-3">
            <StarSchemaView entities={semanticEntities} />
          </TabsContent>

          {/* ── Settings Tab ── */}
          <TabsContent value="settings" className="mt-3 space-y-4">
            {/* Query Guardrails */}
            <div className="rounded-lg border p-3 space-y-2">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Query Guardrails</div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium">Allow write queries</div>
                  <div className="text-xs text-muted-foreground">When off, only SELECT queries are permitted via Data Insights</div>
                </div>
                <Switch checked={guardrails.allowDestructive} onCheckedChange={v => guardrailsMutation.mutate(v)} data-testid="switch-allow-destructive" />
              </div>
            </div>

            {/* Business Context */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Business Context</div>
                {contextEdit === null && (
                  <button className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1" onClick={() => setContextEdit(semanticContext || "")}>
                    <Pencil className="w-3 h-3" />Edit
                  </button>
                )}
              </div>
              {contextEdit !== null ? (
                <div className="space-y-2">
                  <Textarea className="text-sm min-h-[80px]" value={contextEdit}
                    onChange={e => setContextEdit(e.target.value)}
                    placeholder="Describe the business purpose of this database and the data it contains…"
                    data-testid="textarea-semantic-context" />
                  <div className="flex gap-2">
                    <Button size="sm" className="h-7 text-xs" onClick={() => saveContextMutation.mutate(contextEdit)} disabled={saveContextMutation.isPending}>
                      {saveContextMutation.isPending && <Loader2 className="w-3 h-3 animate-spin mr-1" />}Save
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setContextEdit(null)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground rounded-lg border bg-muted/20 p-3 min-h-[56px]">
                  {semanticContext || <span className="italic opacity-50">No business context yet. Run AI enrichment to auto-generate, or click Edit to add manually.</span>}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ── Add Repository Dialog ──────────────────────────────────────────────────────
function AddRepositoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    name: "", description: "", dbType: "postgresql",
    connectionType: "connection_string",
    host: "", port: "5432", database: "", user: "", password: "", ssl: false,
    connectionString: "",
    aiPrompt: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [aiMode, setAiMode] = useState(false);
  const [useConnString, setUseConnString] = useState(false);
  const [parsingAi, setParsingAi] = useState(false);

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/data-repositories", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      toast({ title: "Repository created", description: "Configure and test the connection." });
      onClose();
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const parseWithAI = async () => {
    setParsingAi(true);
    try {
      const res = await apiRequest("POST", "/api/data-repositories/parse-connection", { prompt: form.aiPrompt });
      const data = await res.json();
      if (data.config) {
        setForm(prev => ({
          ...prev,
          host: data.config.host || prev.host,
          port: data.config.port ? String(data.config.port) : prev.port,
          database: data.config.database || prev.database,
          user: data.config.user || prev.user,
          password: data.config.password || prev.password,
          ssl: data.config.ssl ?? prev.ssl,
        }));
        setAiMode(false);
        toast({ title: "Connection parsed", description: "Review and confirm the extracted details." });
      }
    } catch (e: any) {
      toast({ title: "AI parse failed", description: e.message, variant: "destructive" });
    } finally {
      setParsingAi(false);
    }
  };

  const handleSubmit = () => {
    if (!form.name) return toast({ title: "Name is required", variant: "destructive" });
    const isMongoUri = USES_CONN_STRING.includes(form.dbType) && useConnString;
    if (isMongoUri && !form.connectionString.trim()) {
      return toast({ title: "Connection URI is required", variant: "destructive" });
    }
    const connectionConfig = isMongoUri
      ? { connectionString: form.connectionString.trim() }
      : { host: form.host, port: form.port, database: form.database, user: form.user, password: form.password, ssl: form.ssl };
    createMutation.mutate({
      name: form.name,
      description: form.description,
      dbType: form.dbType,
      connectionType: "connection_string",
      connectionConfig,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg" data-testid="dialog-add-repository">
        <DialogHeader>
          <DialogTitle>Connect Data Source</DialogTitle>
          <DialogDescription>Add a database connection to start building a data lake.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Repository Name</Label>
              <Input
                data-testid="input-repo-name"
                placeholder="e.g. Production CRM"
                value={form.name}
                onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Database Type</Label>
              <Select
                value={form.dbType}
                onValueChange={v => {
                  setForm(p => ({ ...p, dbType: v, port: DEFAULT_PORTS[v] ?? p.port }));
                  setUseConnString(false);
                }}
              >
                <SelectTrigger data-testid="select-db-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DB_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Description (optional)</Label>
            <Input
              data-testid="input-repo-description"
              placeholder="What data does this source contain?"
              value={form.description}
              onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Connection Details</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAiMode(!aiMode)}
              data-testid="button-toggle-ai-mode"
            >
              <Wand2 className="w-3.5 h-3.5 mr-1.5" />
              {aiMode ? "Manual entry" : "Generate with AI"}
            </Button>
          </div>
          {aiMode ? (
            <div className="space-y-2">
              <Textarea
                data-testid="textarea-ai-connection-prompt"
                placeholder='e.g. "Connect to PostgreSQL at db.example.com:5432, database analytics_db, user admin, password secret123"'
                rows={3}
                value={form.aiPrompt}
                onChange={e => setForm(p => ({ ...p, aiPrompt: e.target.value }))}
              />
              <Button
                size="sm"
                onClick={parseWithAI}
                disabled={!form.aiPrompt || parsingAi}
                data-testid="button-parse-ai-connection"
              >
                {parsingAi ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Parsing…</> : <><Wand2 className="w-3.5 h-3.5 mr-1.5" />Parse Connection</>}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {USES_CONN_STRING.includes(form.dbType) && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Use connection URI instead of individual fields</span>
                  <Switch
                    data-testid="switch-use-conn-string"
                    checked={useConnString}
                    onCheckedChange={setUseConnString}
                  />
                </div>
              )}
              {USES_CONN_STRING.includes(form.dbType) && useConnString ? (
                <div className="space-y-1.5">
                  <Label>Connection URI</Label>
                  <Input
                    data-testid="input-connection-string"
                    placeholder="mongodb+srv://user:pass@cluster.mongodb.net/mydb"
                    value={form.connectionString}
                    onChange={e => setForm(p => ({ ...p, connectionString: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">Supports mongodb:// and mongodb+srv:// URIs</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5 col-span-2">
                    <Label>Host</Label>
                    <Input
                      data-testid="input-db-host"
                      placeholder="db.example.com"
                      value={form.host}
                      onChange={e => {
                        const val = e.target.value;
                        if (USES_CONN_STRING.includes(form.dbType) && (val.startsWith("mongodb://") || val.startsWith("mongodb+srv://"))) {
                          setUseConnString(true);
                          setForm(p => ({ ...p, host: "", connectionString: val }));
                        } else {
                          setForm(p => ({ ...p, host: val }));
                        }
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Port</Label>
                    <Input data-testid="input-db-port" placeholder={DEFAULT_PORTS[form.dbType] || "port"} value={form.port} onChange={e => setForm(p => ({ ...p, port: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Database</Label>
                    <Input data-testid="input-db-name" placeholder="mydb" value={form.database} onChange={e => setForm(p => ({ ...p, database: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Username</Label>
                    <Input data-testid="input-db-user" placeholder="admin" value={form.user} onChange={e => setForm(p => ({ ...p, user: e.target.value }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Password</Label>
                    <div className="relative">
                      <Input
                        data-testid="input-db-password"
                        type={showPassword ? "text" : "password"}
                        placeholder="••••••••"
                        value={form.password}
                        onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                      />
                      <button type="button" className="absolute right-2.5 top-2.5 text-muted-foreground" onClick={() => setShowPassword(!showPassword)}>
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  {!USES_URI.includes(form.dbType) && (
                    <div className="flex items-center gap-2 col-span-2">
                      <Switch
                        id="ssl-toggle"
                        data-testid="switch-ssl"
                        checked={form.ssl}
                        onCheckedChange={v => setForm(p => ({ ...p, ssl: v }))}
                      />
                      <Label htmlFor="ssl-toggle">Enable SSL / TLS</Label>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={createMutation.isPending} data-testid="button-create-repository">
            {createMutation.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Creating…</> : "Create Repository"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Schema Viewer & HITL Relationship Editor ───────────────────────────────────
function SchemaTab({ repo }: { repo: DataRepository }) {
  const { toast } = useToast();
  const { data: schemas = [], isLoading } = useQuery<DataRepositorySchemaItem[]>({
    queryKey: ["/api/data-repositories", repo.id, "schemas"],
    queryFn: async () => {
      const res = await fetch(`/api/data-repositories/${repo.id}/schemas`, { credentials: "include" });
      return res.json();
    },
    enabled: !!repo.id,
  });

  const scanMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/data-repositories/${repo.id}/scan`, {});
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "schemas"] });
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      toast({ title: "Scan complete", description: `Discovered ${data.tableCount} tables/views.` });
    },
    onError: (err: any) => toast({ title: "Scan failed", description: err.message, variant: "destructive" }),
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/data-repositories/${repo.id}/test-connection`, {});
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      toast({ title: "Connection successful", description: `Connected to ${data.database}` });
    },
    onError: (err: any) => toast({ title: "Connection failed", description: err.message, variant: "destructive" }),
  });

  const updateSchemaMutation = useMutation({
    mutationFn: async ({ schemaId, data }: { schemaId: string; data: any }) => {
      const res = await apiRequest("PUT", `/api/data-repositories/${repo.id}/schemas/${schemaId}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "schemas"] });
      toast({ title: "Schema updated" });
    },
  });

  const canScan = repo.status === "connected" || repo.status === "scanned";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {schemas.length > 0
            ? `${schemas.length} tables/views discovered`
            : "No schema discovered yet. Test connection then run a scan."}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => testMutation.mutate()}
            disabled={testMutation.isPending}
            data-testid="button-test-connection"
          >
            {testMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Link2 className="w-3.5 h-3.5 mr-1.5" />}
            Test Connection
          </Button>
          <Button
            size="sm"
            onClick={() => scanMutation.mutate()}
            disabled={!canScan || scanMutation.isPending || repo.status === "scanning"}
            data-testid="button-run-scan"
          >
            {scanMutation.isPending || repo.status === "scanning"
              ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />Scanning…</>
              : <><RefreshCw className="w-3.5 h-3.5 mr-1.5" />Run AI Scan</>}
          </Button>
        </div>
      </div>

      {repo.scanLog && (
        <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground font-mono">{repo.scanLog}</div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : schemas.length === 0 ? (
        <div className="rounded-lg border border-dashed flex items-center justify-center h-40 text-muted-foreground text-sm">
          Run an AI scan to discover tables and relationships
        </div>
      ) : (
        <Accordion type="multiple" className="space-y-1">
          {schemas.map((schema) => (
            <AccordionItem key={schema.id} value={schema.id} className="border rounded-lg px-3" data-testid={`schema-table-${schema.tableName}`}>
              <AccordionTrigger className="hover:no-underline py-2.5">
                <div className="flex items-center gap-2 text-sm">
                  <Table2 className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="font-medium">{schema.tableName}</span>
                  <Badge variant="outline" className="text-xs py-0 px-1.5">{schema.tableType}</Badge>
                  {schema.rowEstimate != null && (
                    <span className="text-xs text-muted-foreground">{schema.rowEstimate.toLocaleString()} rows</span>
                  )}
                  <div className="ml-auto flex items-center gap-2 mr-2">
                    {schema.isConfirmed && <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />}
                    <span className="text-xs text-muted-foreground">
                      {(schema.columns as any[]).length} cols
                    </span>
                  </div>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pb-3">
                <div className="space-y-3">
                  {/* Columns */}
                  <div>
                    <div className="text-xs font-medium text-muted-foreground mb-1.5">Columns</div>
                    <div className="grid grid-cols-1 gap-0.5">
                      {(schema.columns as any[]).map((col) => (
                        <div key={col.name} className="flex items-center gap-2 text-xs py-0.5 px-1.5 rounded hover:bg-muted/50">
                          <span className="font-mono font-medium w-32 truncate">{col.name}</span>
                          <span className="text-muted-foreground">{col.type}</span>
                          <div className="flex items-center gap-1 ml-auto">
                            {col.isPrimaryKey && <Badge variant="outline" className="text-[10px] py-0 px-1">PK</Badge>}
                            {col.isForeignKey && <Badge variant="outline" className="text-[10px] py-0 px-1">FK</Badge>}
                            {!col.nullable && <span className="text-[10px] text-muted-foreground">NOT NULL</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* AI Relationships */}
                  {(schema.aiRelationships as any[]).length > 0 && (
                    <div>
                      <div className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1.5">
                        <GitMerge className="w-3 h-3" />
                        AI-Identified Relationships
                      </div>
                      <div className="space-y-1">
                        {(schema.aiRelationships as any[]).map((rel, i) => (
                          <div key={i} className="flex items-center gap-2 text-xs bg-muted/40 rounded px-2 py-1.5">
                            <span className="font-mono">{schema.tableName}.{rel.joinColumn}</span>
                            <ArrowRight className="w-3 h-3 text-muted-foreground shrink-0" />
                            <span className="font-mono">{rel.relatedTable}.{rel.relatedColumn}</span>
                            <Badge variant="secondary" className="text-[10px] py-0 px-1 ml-auto">{rel.relationshipType}</Badge>
                            <span className="text-muted-foreground">{Math.round(rel.confidence * 100)}%</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* HITL Actions */}
                  <div className="flex items-center gap-2 pt-1">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Switch
                        id={`include-${schema.id}`}
                        data-testid={`switch-include-${schema.id}`}
                        checked={schema.isIncludedInLake ?? true}
                        onCheckedChange={(v) => updateSchemaMutation.mutate({ schemaId: schema.id, data: { isIncludedInLake: v } })}
                      />
                      <Label htmlFor={`include-${schema.id}`} className="text-xs cursor-pointer">Include in Data Lake</Label>
                    </div>
                    <div className="ml-auto">
                      <Button
                        size="sm"
                        variant={schema.isConfirmed ? "outline" : "default"}
                        className="h-7 text-xs"
                        onClick={() => updateSchemaMutation.mutate({ schemaId: schema.id, data: { isConfirmed: !schema.isConfirmed, confirmedRelationships: schema.aiRelationships } })}
                        data-testid={`button-confirm-schema-${schema.id}`}
                      >
                        {schema.isConfirmed ? <><CheckCircle2 className="w-3 h-3 mr-1" />Confirmed</> : <><CheckCircle2 className="w-3 h-3 mr-1" />Confirm Schema</>}
                      </Button>
                    </div>
                  </div>
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </div>
  );
}

// ── Data Lake Tab ──────────────────────────────────────────────────────────────
function DataLakeTab({ repo }: { repo: DataRepository }) {
  const { toast } = useToast();
  const [showAddLake, setShowAddLake] = useState(false);
  const [lakeForm, setLakeForm] = useState({
    name: "", description: "", constructionPrompt: "",
    destinationDbType: "postgresql",
    host: "", port: "5432", database: "", user: "", password: "", ssl: false,
  });
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const { data: lakes = [], isLoading } = useQuery<DataLake[]>({
    queryKey: ["/api/data-repositories", repo.id, "data-lakes"],
    queryFn: async () => {
      const res = await fetch(`/api/data-repositories/${repo.id}/data-lakes`, { credentials: "include" });
      return res.json();
    },
  });

  const createLakeMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", `/api/data-repositories/${repo.id}/data-lakes`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "data-lakes"] });
      toast({ title: "Data Lake created" });
      setShowAddLake(false);
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const generateDDLMutation = useMutation({
    mutationFn: async (lakeId: string) => {
      const res = await apiRequest("POST", `/api/data-lakes/${lakeId}/generate-ddl`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "data-lakes"] });
      toast({ title: "DDL Generated", description: "Review and deploy the data lake." });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const constructMutation = useMutation({
    mutationFn: async (lakeId: string) => {
      const res = await apiRequest("POST", `/api/data-lakes/${lakeId}/construct`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "data-lakes"] });
      toast({ title: "Data Lake deployed", description: "Tables created on destination." });
    },
    onError: (err: any) => toast({ title: "Deployment failed", description: err.message, variant: "destructive" }),
  });

  const copyDDL = (ddl: string, id: string) => {
    navigator.clipboard.writeText(ddl);
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  const handleCreateLake = () => {
    if (!lakeForm.name) return toast({ title: "Name is required", variant: "destructive" });
    createLakeMutation.mutate({
      name: lakeForm.name,
      description: lakeForm.description,
      constructionPrompt: lakeForm.constructionPrompt,
      destinationDbType: lakeForm.destinationDbType,
      destinationConfig: {
        host: lakeForm.host, port: lakeForm.port, database: lakeForm.database,
        user: lakeForm.user, password: lakeForm.password, ssl: lakeForm.ssl,
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {lakes.length > 0 ? `${lakes.length} data lake(s)` : "No data lakes configured yet."}
        </div>
        <Button size="sm" onClick={() => setShowAddLake(true)} data-testid="button-add-data-lake">
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          New Data Lake
        </Button>
      </div>

      {showAddLake && (
        <Card className="border-primary/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Configure Data Lake</CardTitle>
            <CardDescription className="text-xs">Define where the data lake will be built and what it should contain.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Lake Name</Label>
                <Input data-testid="input-lake-name" placeholder="e.g. Analytics Lake" className="h-8 text-sm" value={lakeForm.name} onChange={e => setLakeForm(p => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Destination DB Type</Label>
                <Select value={lakeForm.destinationDbType} onValueChange={v => setLakeForm(p => ({ ...p, destinationDbType: v }))}>
                  <SelectTrigger className="h-8 text-sm" data-testid="select-destination-db-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {DB_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">AI Construction Prompt (optional)</Label>
              <Textarea
                data-testid="textarea-lake-prompt"
                className="text-sm"
                rows={2}
                placeholder='e.g. "Build a data lake optimized for customer behaviour analytics, with daily partitioning."'
                value={lakeForm.constructionPrompt}
                onChange={e => setLakeForm(p => ({ ...p, constructionPrompt: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5 col-span-2">
                <Label className="text-xs">Destination Host</Label>
                <Input data-testid="input-dest-host" className="h-8 text-sm" placeholder="dest-db.example.com" value={lakeForm.host} onChange={e => setLakeForm(p => ({ ...p, host: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Port</Label>
                <Input data-testid="input-dest-port" className="h-8 text-sm" placeholder="5432" value={lakeForm.port} onChange={e => setLakeForm(p => ({ ...p, port: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Database</Label>
                <Input data-testid="input-dest-database" className="h-8 text-sm" placeholder="analytics_lake" value={lakeForm.database} onChange={e => setLakeForm(p => ({ ...p, database: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Username</Label>
                <Input data-testid="input-dest-user" className="h-8 text-sm" placeholder="postgres" value={lakeForm.user} onChange={e => setLakeForm(p => ({ ...p, user: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Password</Label>
                <div className="relative">
                  <Input
                    data-testid="input-dest-password"
                    className="h-8 text-sm"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={lakeForm.password}
                    onChange={e => setLakeForm(p => ({ ...p, password: e.target.value }))}
                  />
                  <button type="button" className="absolute right-2 top-1.5 text-muted-foreground" onClick={() => setShowPassword(!showPassword)}>
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Button size="sm" onClick={handleCreateLake} disabled={createLakeMutation.isPending} data-testid="button-save-lake">
                {createLakeMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : null}
                Save Lake
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowAddLake(false)}>Cancel</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center h-24"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="space-y-3">
          {lakes.map((lake) => (
            <Card key={lake.id} data-testid={`card-lake-${lake.id}`}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-muted-foreground" />
                    <CardTitle className="text-sm">{lake.name}</CardTitle>
                    {statusBadge(lake.status)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!lake.ddlScript && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => generateDDLMutation.mutate(lake.id)}
                        disabled={generateDDLMutation.isPending}
                        data-testid={`button-generate-ddl-${lake.id}`}
                      >
                        {generateDDLMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Wand2 className="w-3 h-3 mr-1" />}
                        Generate DDL
                      </Button>
                    )}
                    {lake.ddlScript && lake.status !== "active" && (
                      <Button
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => constructMutation.mutate(lake.id)}
                        disabled={constructMutation.isPending}
                        data-testid={`button-deploy-lake-${lake.id}`}
                      >
                        {constructMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Play className="w-3 h-3 mr-1" />}
                        Deploy
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              {lake.ddlScript && (
                <CardContent className="pb-3">
                  <div className="relative">
                    <pre className="text-xs bg-muted/50 rounded p-3 overflow-x-auto max-h-40 font-mono whitespace-pre-wrap">
                      {lake.ddlScript}
                    </pre>
                    <button
                      className="absolute top-2 right-2 p-1 rounded bg-background border"
                      onClick={() => copyDDL(lake.ddlScript!, lake.id)}
                      data-testid={`button-copy-ddl-${lake.id}`}
                    >
                      {copied === lake.id ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5 text-muted-foreground" />}
                    </button>
                  </div>
                  {lake.errorMessage && (
                    <div className="mt-2 text-xs text-destructive bg-destructive/10 rounded p-2">{lake.errorMessage}</div>
                  )}
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Sync Scheduler Tab ─────────────────────────────────────────────────────────
function SyncTab({ repo }: { repo: DataRepository }) {
  const { toast } = useToast();
  const { data: lakes = [] } = useQuery<DataLake[]>({
    queryKey: ["/api/data-repositories", repo.id, "data-lakes"],
    queryFn: async () => {
      const res = await fetch(`/api/data-repositories/${repo.id}/data-lakes`, { credentials: "include" });
      return res.json();
    },
  });

  const [selectedLake, setSelectedLake] = useState<string>("");
  const [scheduleForm, setScheduleForm] = useState({ frequency: "daily", syncMode: "incremental", isActive: false });

  const activeLakes = lakes.filter(l => l.status === "active");

  const { data: schedules = [] } = useQuery<DataLakeSyncSchedule[]>({
    queryKey: ["/api/data-lakes", selectedLake, "sync-schedules"],
    queryFn: async () => {
      const res = await fetch(`/api/data-lakes/${selectedLake}/sync-schedules`, { credentials: "include" });
      return res.json();
    },
    enabled: !!selectedLake,
  });

  const createScheduleMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", `/api/data-lakes/${selectedLake}/sync-schedules`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-lakes", selectedLake, "sync-schedules"] });
      toast({ title: "Sync schedule created" });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const toggleScheduleMutation = useMutation({
    mutationFn: async ({ lakeId, scheduleId, isActive }: { lakeId: string; scheduleId: string; isActive: boolean }) => {
      const res = await apiRequest("PUT", `/api/data-lakes/${lakeId}/sync-schedules/${scheduleId}`, { isActive });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-lakes", selectedLake, "sync-schedules"] });
    },
  });

  if (activeLakes.length === 0) {
    return (
      <div className="rounded-lg border border-dashed flex items-center justify-center h-40 text-muted-foreground text-sm text-center p-6">
        No active data lakes. Deploy a data lake first to configure sync scheduling.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label>Select Data Lake</Label>
        <Select value={selectedLake} onValueChange={setSelectedLake}>
          <SelectTrigger data-testid="select-sync-lake"><SelectValue placeholder="Choose a data lake…" /></SelectTrigger>
          <SelectContent>
            {activeLakes.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {selectedLake && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">New Sync Schedule</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Frequency</Label>
                  <Select value={scheduleForm.frequency} onValueChange={v => setScheduleForm(p => ({ ...p, frequency: v }))}>
                    <SelectTrigger className="h-8 text-sm" data-testid="select-frequency"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {FREQ_OPTIONS.map(f => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Sync Mode</Label>
                  <Select value={scheduleForm.syncMode} onValueChange={v => setScheduleForm(p => ({ ...p, syncMode: v }))}>
                    <SelectTrigger className="h-8 text-sm" data-testid="select-sync-mode"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="full">Full Replace</SelectItem>
                      <SelectItem value="incremental">Incremental</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="schedule-active"
                  data-testid="switch-schedule-active"
                  checked={scheduleForm.isActive}
                  onCheckedChange={v => setScheduleForm(p => ({ ...p, isActive: v }))}
                />
                <Label htmlFor="schedule-active" className="text-xs cursor-pointer">Activate immediately</Label>
              </div>
              <Button
                size="sm"
                onClick={() => createScheduleMutation.mutate(scheduleForm)}
                disabled={createScheduleMutation.isPending}
                data-testid="button-create-schedule"
              >
                {createScheduleMutation.isPending ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5 mr-1" />}
                Create Schedule
              </Button>
            </CardContent>
          </Card>

          {schedules.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">Active Schedules</div>
              {schedules.map((sch) => (
                <div key={sch.id} className="flex items-center justify-between rounded-lg border px-3 py-2.5" data-testid={`row-schedule-${sch.id}`}>
                  <div className="flex items-center gap-3">
                    <CalendarClock className="w-4 h-4 text-muted-foreground" />
                    <div>
                      <div className="text-sm font-medium capitalize">{sch.frequency} • {sch.syncMode}</div>
                      {sch.lastRunAt && (
                        <div className="text-xs text-muted-foreground">
                          Last run: {new Date(sch.lastRunAt).toLocaleString()} — {sch.lastRunStatus}
                        </div>
                      )}
                    </div>
                  </div>
                  <Switch
                    data-testid={`switch-toggle-schedule-${sch.id}`}
                    checked={sch.isActive}
                    onCheckedChange={(v) => toggleScheduleMutation.mutate({ lakeId: selectedLake, scheduleId: sch.id, isActive: v })}
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Connection Settings Tab ────────────────────────────────────────────────────
function ConnectionTab({ repo }: { repo: DataRepository }) {
  const { toast } = useToast();
  const cfg = (repo.connectionConfig || {}) as Record<string, any>;
  const hasConnString = !!cfg.connectionString;

  const [useConnStr, setUseConnStr] = useState(hasConnString);
  const [form, setForm] = useState({
    host: cfg.host || "",
    port: cfg.port ? String(cfg.port) : (DEFAULT_PORTS[repo.dbType] || ""),
    database: cfg.database || "",
    user: cfg.user || "",
    password: cfg.password || "",
    ssl: cfg.ssl ?? false,
    connectionString: cfg.connectionString || "",
  });
  const [showPw, setShowPw] = useState(false);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const connectionConfig = (USES_CONN_STRING.includes(repo.dbType) && useConnStr)
        ? { connectionString: form.connectionString.trim() }
        : { host: form.host, port: form.port, database: form.database, user: form.user, password: form.password, ssl: form.ssl };
      const res = await apiRequest("PUT", `/api/data-repositories/${repo.id}`, { connectionConfig });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      toast({ title: "Connection settings saved" });
    },
    onError: (err: any) => toast({ title: "Failed to save", description: err.message, variant: "destructive" }),
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      const connectionConfig = (USES_CONN_STRING.includes(repo.dbType) && useConnStr)
        ? { connectionString: form.connectionString.trim() }
        : { host: form.host, port: form.port, database: form.database, user: form.user, password: form.password, ssl: form.ssl };
      await apiRequest("PUT", `/api/data-repositories/${repo.id}`, { connectionConfig });
      const res = await apiRequest("POST", `/api/data-repositories/${repo.id}/test-connection`, {});
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      toast({ title: "Connection successful", description: `Connected to ${data.database}` });
    },
    onError: (err: any) => toast({ title: "Connection failed", description: err.message, variant: "destructive" }),
  });

  const isCloud = USES_URI.includes(repo.dbType);
  const isNoSql = USES_CONN_STRING.includes(repo.dbType);

  if (isCloud) {
    return (
      <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-40 text-muted-foreground text-sm text-center gap-2">
        <Database className="w-6 h-6" />
        <p>{repo.dbType === "bigquery" ? "Google BigQuery" : "Snowflake"} uses service account credentials.</p>
        <p className="text-xs">Configure this integration via the Integrators module.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="text-sm text-muted-foreground">
        Update the credentials for this data source. Saving will apply new settings immediately.
      </div>

      {isNoSql && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Use connection URI (mongodb+srv:// or mongodb://)</span>
          <Switch
            data-testid="switch-edit-conn-string"
            checked={useConnStr}
            onCheckedChange={setUseConnStr}
          />
        </div>
      )}

      {isNoSql && useConnStr ? (
        <div className="space-y-1.5">
          <Label>Connection URI</Label>
          <Input
            data-testid="input-edit-connection-string"
            placeholder="mongodb+srv://user:pass@cluster.mongodb.net/mydb"
            value={form.connectionString}
            onChange={e => setForm(p => ({ ...p, connectionString: e.target.value }))}
          />
          <p className="text-xs text-muted-foreground">Supports mongodb:// and mongodb+srv:// URIs</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5 col-span-2">
            <Label>Host</Label>
            <Input
              data-testid="input-edit-host"
              placeholder="db.example.com"
              value={form.host}
              onChange={e => {
                const val = e.target.value;
                if (isNoSql && (val.startsWith("mongodb://") || val.startsWith("mongodb+srv://"))) {
                  setUseConnStr(true);
                  setForm(p => ({ ...p, host: "", connectionString: val }));
                } else {
                  setForm(p => ({ ...p, host: val }));
                }
              }}
            />
            {isNoSql && !useConnStr && (
              <p className="text-xs text-amber-500">Tip: for Atlas clusters paste the full mongodb+srv:// URI and use the URI toggle above.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Port</Label>
            <Input
              data-testid="input-edit-port"
              placeholder={DEFAULT_PORTS[repo.dbType] || "port"}
              value={form.port}
              onChange={e => setForm(p => ({ ...p, port: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Database</Label>
            <Input
              data-testid="input-edit-database"
              placeholder="mydb"
              value={form.database}
              onChange={e => setForm(p => ({ ...p, database: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Username</Label>
            <Input
              data-testid="input-edit-user"
              placeholder="admin"
              value={form.user}
              onChange={e => setForm(p => ({ ...p, user: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Password</Label>
            <div className="relative">
              <Input
                data-testid="input-edit-password"
                type={showPw ? "text" : "password"}
                placeholder="••••••••"
                value={form.password}
                onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
              />
              <button
                type="button"
                className="absolute right-2.5 top-2.5 text-muted-foreground"
                onClick={() => setShowPw(!showPw)}
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 col-span-2">
            <Switch
              id="edit-ssl"
              data-testid="switch-edit-ssl"
              checked={form.ssl}
              onCheckedChange={v => setForm(p => ({ ...p, ssl: v }))}
            />
            <Label htmlFor="edit-ssl">Enable SSL / TLS</Label>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 pt-2 border-t">
        <Button
          size="sm"
          variant="outline"
          onClick={() => testMutation.mutate()}
          disabled={testMutation.isPending || saveMutation.isPending}
          data-testid="button-edit-test-connection"
        >
          {testMutation.isPending
            ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Testing…</>
            : <><Link2 className="w-3.5 h-3.5 mr-1.5" />Save & Test</>}
        </Button>
        <Button
          size="sm"
          onClick={() => saveMutation.mutate()}
          disabled={saveMutation.isPending || testMutation.isPending}
          data-testid="button-edit-save-connection"
        >
          {saveMutation.isPending
            ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Saving…</>
            : "Save Settings"}
        </Button>
      </div>
    </div>
  );
}

// ── Access Management Tab ──────────────────────────────────────────────────────
function AccessTab({ repo }: { repo: DataRepository }) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-40 text-muted-foreground text-sm text-center gap-2">
        <ShieldCheck className="w-6 h-6" />
        <p>Table-level access control is managed via <strong>Access Control</strong> in the Administration menu.</p>
        <p className="text-xs">Use Resource Access Mappings with resource type "data-table" and the repository ID.</p>
      </div>
    </div>
  );
}

// ── Repository Detail Sheet ────────────────────────────────────────────────────
function RepositorySheet({ repo, onClose }: { repo: DataRepository; onClose: () => void }) {
  const [activeTab, setActiveTab] = useState("schema");

  return (
    <Sheet open onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-2xl overflow-hidden flex flex-col" data-testid="sheet-repository-detail">
        <SheetHeader className="pb-4">
          <div className="flex items-center gap-2">
            <StatusIcon status={repo.status} />
            <SheetTitle>{repo.name}</SheetTitle>
            {statusBadge(repo.status)}
          </div>
          <SheetDescription>{repo.description || `${repo.dbType} data source`}</SheetDescription>
        </SheetHeader>
        <ScrollArea className="flex-1">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="h-full">
            <TabsList className="mb-4" data-testid="tabs-repo-detail">
              <TabsTrigger value="schema" data-testid="tab-schema">
                <Table2 className="w-3.5 h-3.5 mr-1.5" />Schema
              </TabsTrigger>
              <TabsTrigger value="semantic" data-testid="tab-semantic">
                <Brain className="w-3.5 h-3.5 mr-1.5" />Semantic
              </TabsTrigger>
              <TabsTrigger value="lake" data-testid="tab-lake">
                <Layers className="w-3.5 h-3.5 mr-1.5" />Data Lake
              </TabsTrigger>
              <TabsTrigger value="sync" data-testid="tab-sync">
                <CalendarClock className="w-3.5 h-3.5 mr-1.5" />Sync
              </TabsTrigger>
              <TabsTrigger value="connection" data-testid="tab-connection">
                <Link2 className="w-3.5 h-3.5 mr-1.5" />Connection
              </TabsTrigger>
              <TabsTrigger value="access" data-testid="tab-access">
                <ShieldCheck className="w-3.5 h-3.5 mr-1.5" />Access
              </TabsTrigger>
            </TabsList>
            <TabsContent value="schema" className="pr-4">
              <SchemaTab repo={repo} />
            </TabsContent>
            <TabsContent value="semantic" className="pr-4">
              <SemanticTab repo={repo} />
            </TabsContent>
            <TabsContent value="lake" className="pr-4">
              <DataLakeTab repo={repo} />
            </TabsContent>
            <TabsContent value="sync" className="pr-4">
              <SyncTab repo={repo} />
            </TabsContent>
            <TabsContent value="connection" className="pr-4">
              <ConnectionTab repo={repo} />
            </TabsContent>
            <TabsContent value="access" className="pr-4">
              <AccessTab repo={repo} />
            </TabsContent>
          </Tabs>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function DataRepositoriesPage() {
  const { toast } = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [selectedRepo, setSelectedRepo] = useState<DataRepository | null>(null);

  const { data: repos = [], isLoading } = useQuery<DataRepository[]>({
    queryKey: ["/api/data-repositories"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/data-repositories/${id}`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      if (selectedRepo) setSelectedRepo(null);
      toast({ title: "Repository removed" });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Data Repositories</h1>
          <p className="text-muted-foreground mt-1">
            Connect database sources, discover schemas with AI, and build data lakes.
          </p>
        </div>
        <Button onClick={() => setShowAdd(true)} data-testid="button-add-repository">
          <Plus className="w-4 h-4 mr-2" />
          Connect Source
        </Button>
      </div>

      {/* Workflow steps banner */}
      <div className="flex items-center gap-1 text-xs text-muted-foreground overflow-x-auto pb-1">
        {["Connect Source", "Test Connection", "AI Schema Scan", "Review Relationships", "Build Data Lake", "Configure Sync", "Manage Access"].map((step, i) => (
          <div key={step} className="flex items-center gap-1 shrink-0">
            <span className="flex items-center gap-1 bg-muted/60 rounded px-2 py-1">
              <span className="font-medium text-foreground/70">{i + 1}.</span> {step}
            </span>
            {i < 6 && <ChevronRight className="w-3 h-3 shrink-0" />}
          </div>
        ))}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-32 rounded-lg bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : repos.length === 0 ? (
        <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-64 gap-4 text-center">
          <div className="w-14 h-14 rounded-full bg-muted flex items-center justify-center">
            <Database className="w-7 h-7 text-muted-foreground" />
          </div>
          <div>
            <h3 className="font-semibold">No repositories connected</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Connect a database source to start building your data lake.
            </p>
          </div>
          <Button onClick={() => setShowAdd(true)} data-testid="button-first-repository">
            <Plus className="w-4 h-4 mr-2" />
            Connect First Source
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {repos.map((repo) => (
            <Card
              key={repo.id}
              className="cursor-pointer hover:border-primary/40 transition-colors"
              onClick={() => setSelectedRepo(repo)}
              data-testid={`card-repo-${repo.id}`}
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusIcon status={repo.status} />
                    <CardTitle className="text-sm truncate">{repo.name}</CardTitle>
                  </div>
                  {statusBadge(repo.status)}
                </div>
                {repo.description && (
                  <CardDescription className="text-xs line-clamp-2">{repo.description}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="pt-0">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Database className="w-3 h-3" />
                    <span className="capitalize">{repo.dbType}</span>
                    <span>·</span>
                    <span>{repo.connectionType === "connection_string" ? "Direct" : "Integrator"}</span>
                  </div>
                  <button
                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    onClick={(e) => { e.stopPropagation(); deleteMutation.mutate(repo.id); }}
                    data-testid={`button-delete-repo-${repo.id}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AddRepositoryDialog open={showAdd} onClose={() => setShowAdd(false)} />
      {selectedRepo && <RepositorySheet repo={selectedRepo} onClose={() => setSelectedRepo(null)} />}
    </div>
  );
}
