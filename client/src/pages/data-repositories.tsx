import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Database, Plus, RefreshCw, Trash2, CheckCircle2, AlertCircle, Clock, Loader2,
  ChevronRight, ChevronDown, ChevronUp, ArrowRight, Eye, EyeOff, Pencil, Play, Pause, Link2,
  Table2, GitMerge, Layers, CalendarClock, ShieldCheck, Wand2, Copy, Check, Brain, Network,
  GitBranch, Star, Boxes, Link, Sparkles, Filter, BarChart3, Merge, FileSpreadsheet, Plug, X,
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
import type { DataRepository, DataRepositorySchemaItem, DataLake, DataLakeSyncSchedule, Integration } from "@shared/schema";

const DB_TYPES = [
  { value: "postgresql", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "mssql", label: "SQL Server" },
  { value: "mongodb", label: "MongoDB" },
  { value: "oracle", label: "Oracle" },
  { value: "bigquery", label: "Google BigQuery" },
  { value: "snowflake", label: "Snowflake" },
  { value: "api_integrator", label: "API Integrator" },
  { value: "excel", label: "Excel Import" },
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

// ── Add Semantic Layer Dialog ─────────────────────────────────────────────────
function AddSemanticLayerDialog({
  open,
  onClose,
  repos,
  defaultRepoId,
}: {
  open: boolean;
  onClose: () => void;
  repos: DataRepository[];
  defaultRepoId?: string;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState({ name: "", description: "", analyticalFocus: "", repositoryId: defaultRepoId || "" });

  useEffect(() => {
    if (open) setForm({ name: "", description: "", analyticalFocus: "", repositoryId: defaultRepoId || repos[0]?.id || "" });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultRepoId]); // intentionally omit repos — prevents mid-fill resets when query refetches

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!form.repositoryId) throw new Error("Select a data source");
      if (!form.name.trim()) throw new Error("Layer name is required");
      await apiRequest("POST", `/api/data-repositories/${form.repositoryId}/semantic-layers`, {
        name: form.name.trim(),
        description: form.description.trim() || null,
        analyticalFocus: form.analyticalFocus.trim() || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/semantic-layers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", form.repositoryId, "semantic-layers"] });
      toast({ title: "Semantic layer created" });
      onClose();
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-md" data-testid="dialog-add-semantic-layer">
        <DialogHeader>
          <DialogTitle>New Semantic Layer</DialogTitle>
          <DialogDescription>Define a business analytics schema — fact + dimension tables — over a data source.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Data Source</Label>
            <Select value={form.repositoryId} onValueChange={v => setForm(p => ({ ...p, repositoryId: v }))}>
              <SelectTrigger data-testid="select-layer-repo">
                <SelectValue placeholder="Choose a data source…" />
              </SelectTrigger>
              <SelectContent>
                {repos.map(r => (
                  <SelectItem key={r.id} value={r.id}>
                    <div className="flex items-center gap-2">
                      <Database className="w-3.5 h-3.5 text-muted-foreground" />
                      {r.name}
                      <span className="text-xs text-muted-foreground">({r.dbType})</span>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Layer Name</Label>
            <Input
              data-testid="input-layer-name"
              placeholder="e.g. HR Analytics Layer, Payroll Intelligence"
              value={form.name}
              onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Description <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Input
              data-testid="input-layer-description"
              placeholder="What analytical use case does this layer serve?"
              value={form.description}
              onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Analytics Focus <span className="text-muted-foreground font-normal">(optional — for AI generation)</span></Label>
            <Textarea
              data-testid="textarea-layer-focus"
              className="text-sm min-h-[70px] resize-none"
              placeholder='e.g. "Focus on payroll cost analytics by department and grade" or "Prioritise recruitment funnel and headcount trends"'
              value={form.analyticalFocus}
              onChange={e => setForm(p => ({ ...p, analyticalFocus: e.target.value }))}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending} data-testid="button-create-semantic-layer">
            {createMutation.isPending ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Creating…</> : "Create Layer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Entity HITL Bar ────────────────────────────────────────────────────────────
function EntityHITLBar({
  entity,
  repoId,
  layerId,
  onUpdated,
}: {
  entity: any;
  repoId: string;
  layerId: string;
  onUpdated: () => void;
}) {
  const { toast } = useToast();
  const [refineOpen, setRefineOpen] = useState(false);
  const [prompt, setPrompt] = useState("");

  const approveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", `/api/data-repositories/${repoId}/semantic-layers/${layerId}/entities/${entity.id}`, {
        approved: !entity.approved,
      });
      return res.json();
    },
    onSuccess: () => {
      onUpdated();
      toast({ title: entity.approved ? "Approval removed" : "Entity approved", description: entity.businessName });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const refineMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/data-repositories/${repoId}/semantic-layers/${layerId}/entities/${entity.id}/refine`, { prompt });
      return res.json();
    },
    onSuccess: () => {
      setRefineOpen(false);
      setPrompt("");
      onUpdated();
      toast({ title: "Entity refined", description: "Changes applied by AI." });
    },
    onError: (err: any) => toast({ title: "Refinement failed", description: err.message, variant: "destructive" }),
  });

  return (
    <div className="border-t mt-3 pt-2.5 space-y-2">
      <div className="flex items-center gap-2">
        <button
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
          onClick={() => setRefineOpen(v => !v)}
          data-testid={`button-refine-${entity.id}`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          {refineOpen ? "Close" : "Refine with AI"}
        </button>
        <div className="flex-1" />
        {entity.approved && (
          <span className="text-[10px] font-medium text-green-600 dark:text-green-400 flex items-center gap-0.5">
            <CheckCircle2 className="w-3 h-3" />Approved
          </span>
        )}
        <button
          onClick={() => approveMutation.mutate()}
          disabled={approveMutation.isPending}
          title={entity.approved ? "Remove approval" : "Approve this entity"}
          data-testid={`button-approve-${entity.id}`}
          className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all ${
            entity.approved
              ? "bg-green-500 border-green-500 text-white hover:bg-green-600"
              : "border-muted-foreground/30 text-muted-foreground hover:border-green-500 hover:text-green-500"
          }`}
        >
          {approveMutation.isPending
            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
            : <Check className="w-3.5 h-3.5" />}
        </button>
      </div>

      {refineOpen && (
        <div className="flex gap-2 items-start">
          <Textarea
            className="text-xs min-h-[52px] resize-none flex-1 bg-muted/30"
            placeholder='e.g. "Add a gross_margin measure" or "Remove columns not related to payroll" or "Rename to match business glossary"'
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            data-testid={`textarea-refine-${entity.id}`}
          />
          <Button
            size="sm"
            className="shrink-0 mt-0.5"
            onClick={() => refineMutation.mutate()}
            disabled={refineMutation.isPending || !prompt.trim()}
            data-testid={`button-run-refine-${entity.id}`}
          >
            {refineMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          </Button>
        </div>
      )}
    </div>
  );
}

// ── Dim Table Card (with expandable attributes) ───────────────────────────────
function DimTableCard({ dim, repoId, layerId, onUpdated }: { dim: any; repoId: string; layerId: string; onUpdated: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const VISIBLE = 8;
  const cols: any[] = dim.columns || [];
  const visible = expanded ? cols : cols.slice(0, VISIBLE);
  const overflow = cols.length - VISIBLE;

  return (
    <div className={`rounded-lg border p-3 transition-colors ${dim.approved ? "bg-green-500/5 border-green-500/30" : "bg-card"}`} data-testid={`dim-table-${dim.entityName}`}>
      <div className="flex items-start gap-2">
        <div className="w-8 h-8 rounded bg-muted flex items-center justify-center shrink-0">
          <Layers className="w-4 h-4 text-muted-foreground" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-medium text-sm">{dim.businessName}</div>
          <div className="text-[10px] font-mono text-muted-foreground">{dim.entityName}</div>
          {dim.description && <div className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{dim.description}</div>}
          {(dim.sourceTables || []).length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {dim.sourceTables.map((t: string, i: number) => (
                <span key={i} className="text-[10px] bg-muted/50 border rounded px-1.5 py-0.5 font-mono">{t}</span>
              ))}
            </div>
          )}
          {cols.length > 0 && (
            <div className="mt-2 space-y-0.5 border-t pt-2">
              <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1">Attributes ({cols.length})</div>
              {visible.map((col: any, i: number) => (
                <div key={i} className="flex items-center gap-2 text-[11px]">
                  <span className="font-mono text-foreground w-32 shrink-0 truncate">{col.name}</span>
                  <span className="text-muted-foreground/50 w-16 shrink-0 truncate">{col.type}</span>
                  <span className="text-muted-foreground flex-1 truncate">{col.description}</span>
                </div>
              ))}
              {overflow > 0 && (
                <button
                  onClick={() => setExpanded(v => !v)}
                  className="text-[10px] text-primary hover:text-primary/80 pt-1 flex items-center gap-1 transition-colors"
                  data-testid={`btn-expand-attrs-${dim.entityName}`}
                >
                  {expanded ? "▲ Show less" : `▼ +${overflow} more attributes`}
                </button>
              )}
            </div>
          )}
          <EntityHITLBar entity={dim} repoId={repoId} layerId={layerId} onUpdated={onUpdated} />
        </div>
      </div>
    </div>
  );
}

// ── Batch Refine Bar (applies one prompt to all facts OR all dims) ─────────────
function BatchRefineBar({
  entityType,
  entityCount,
  repoId,
  layerId,
  onUpdated,
}: {
  entityType: "fact_table" | "dimension_table";
  entityCount: number;
  repoId: string;
  layerId: string;
  onUpdated: () => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const label = entityType === "fact_table" ? "fact" : "dimension";

  const batchMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/data-repositories/${repoId}/semantic-layers/${layerId}/batch-refine`, {
        entityType,
        prompt,
      });
      return res.json();
    },
    onSuccess: (data: any) => {
      setOpen(false);
      setPrompt("");
      onUpdated();
      toast({ title: "Batch refinement complete", description: `${data.updated} of ${data.total} ${label} table(s) updated.` });
    },
    onError: (err: any) => toast({ title: "Batch refinement failed", description: err.message, variant: "destructive" }),
  });

  return (
    <div className={`rounded-lg border transition-all ${open ? "border-primary/30 bg-primary/5" : "border-dashed border-muted-foreground/25 hover:border-primary/30"} p-3`}>
      <button
        className="flex items-center gap-2 w-full text-left"
        onClick={() => setOpen(v => !v)}
        data-testid={`button-batch-refine-${entityType}`}
      >
        <div className="w-6 h-6 rounded bg-primary/15 flex items-center justify-center shrink-0">
          <Wand2 className="w-3.5 h-3.5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium">Apply AI change to all {entityCount} {label} table{entityCount !== 1 ? "s" : ""}</div>
          <div className="text-[10px] text-muted-foreground leading-tight mt-0.5">
            Describe a common change — AI updates every {label} table at once
          </div>
        </div>
        {open ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
      </button>

      {open && (
        <div className="mt-3 space-y-2">
          <Textarea
            className="text-xs min-h-[64px] resize-none bg-background"
            placeholder={
              entityType === "fact_table"
                ? 'e.g. "Add a created_at timestamp column to every fact table" or "Add an updated_by audit column to all facts"'
                : 'e.g. "Add a deleted_at soft-delete column to every dimension" or "Rename all description columns to business_description"'
            }
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            data-testid={`textarea-batch-refine-${entityType}`}
          />
          <div className="flex items-center gap-2 justify-end">
            <button
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => { setOpen(false); setPrompt(""); }}
            >
              Cancel
            </button>
            <Button
              size="sm"
              onClick={() => batchMutation.mutate()}
              disabled={batchMutation.isPending || !prompt.trim()}
              data-testid={`button-run-batch-refine-${entityType}`}
            >
              {batchMutation.isPending
                ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Running…</>
                : <><Wand2 className="w-3.5 h-3.5 mr-1.5" />Apply to all</>}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Semantic Layer Detail View ─────────────────────────────────────────────────
function SemanticLayerDetailView({
  layer,
  repo,
  onDeleted,
}: {
  layer: any;
  repo: DataRepository;
  onDeleted: () => void;
}) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("facts");
  const [analyticalFocus, setAnalyticalFocus] = useState(layer.analyticalFocus || "");
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(layer.name);
  const [editDesc, setEditDesc] = useState(layer.description || "");

  const { data: entities = [], refetch: refetchEntities } = useQuery<any[]>({
    queryKey: ["/api/data-repositories", repo.id, "semantic-layers", layer.id, "entities"],
    queryFn: async () => {
      const res = await fetch(`/api/data-repositories/${repo.id}/semantic-layers/${layer.id}/entities`, { credentials: "include" });
      return res.json();
    },
  });

  const { data: schemas = [] } = useQuery<DataRepositorySchemaItem[]>({
    queryKey: ["/api/data-repositories", repo.id, "schemas"],
    queryFn: async () => {
      const res = await fetch(`/api/data-repositories/${repo.id}/schemas`, { credentials: "include" });
      return res.json();
    },
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/data-repositories/${repo.id}/semantic-layers/${layer.id}/generate`, {
        analyticalFocus: analyticalFocus.trim() || undefined,
      });
      return res.json();
    },
    onSuccess: (data: any) => {
      refetchEntities();
      queryClient.invalidateQueries({ queryKey: ["/api/semantic-layers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "semantic-layers"] });
      toast({ title: "Layer generated", description: `${data.factTables} fact tables, ${data.dimensionTables} dimension tables, ${data.businessEntities} entities.` });
    },
    onError: (err: any) => toast({ title: "Generation failed", description: err.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PUT", `/api/data-repositories/${repo.id}/semantic-layers/${layer.id}`, {
        name: editName.trim() || layer.name,
        description: editDesc.trim() || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/semantic-layers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "semantic-layers"] });
      setIsEditing(false);
      toast({ title: "Layer updated" });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/data-repositories/${repo.id}/semantic-layers/${layer.id}`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories", repo.id, "semantic-layers"] });
      onDeleted();
      toast({ title: "Layer deleted" });
    },
    onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const factTables = entities.filter((e: any) => e.entityType === "fact_table");
  const dimTables = entities.filter((e: any) => e.entityType === "dimension_table");
  const bizEntities = entities.filter((e: any) => e.entityType === "business_entity");
  const isGenerating = layer.status === "generating" || generateMutation.isPending;

  const statusColors: Record<string, string> = {
    draft: "text-muted-foreground",
    generating: "text-amber-500",
    ready: "text-green-500",
    error: "text-destructive",
  };

  return (
    <div className="h-full flex flex-col">
      {/* Layer Header */}
      <div className="p-6 border-b space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            {isEditing ? (
              <div className="space-y-2">
                <Input
                  className="text-base font-semibold h-9"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  data-testid="input-edit-layer-name"
                />
                <Input
                  className="text-sm"
                  value={editDesc}
                  onChange={e => setEditDesc(e.target.value)}
                  placeholder="Layer description…"
                  data-testid="input-edit-layer-desc"
                />
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => updateMutation.mutate()} disabled={updateMutation.isPending}>
                    {updateMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}Save
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setIsEditing(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-primary shrink-0" />
                  <h2 className="text-lg font-bold truncate">{layer.name}</h2>
                  <span className={`text-xs font-medium capitalize ${statusColors[layer.status] || "text-muted-foreground"}`}>
                    {layer.status === "generating" ? "Generating…" : layer.status}
                  </span>
                </div>
                <div className="text-sm text-muted-foreground mt-0.5">
                  Source: <span className="font-medium">{repo.name}</span>
                  {layer.description && <span> · {layer.description}</span>}
                </div>
                {layer.businessContext && (
                  <div className="text-xs text-muted-foreground/70 mt-1 italic">{layer.businessContext}</div>
                )}
              </>
            )}
          </div>
          {!isEditing && (
            <div className="flex items-center gap-1 shrink-0">
              <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => { setEditName(layer.name); setEditDesc(layer.description || ""); setIsEditing(true); }} data-testid="button-edit-layer">
                <Pencil className="w-3.5 h-3.5" />
              </Button>
              <Button size="sm" variant="ghost" className="h-8 px-2 text-destructive hover:text-destructive" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending} data-testid="button-delete-layer">
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>

        {/* Generate Panel */}
        <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Wand2 className="w-3.5 h-3.5 text-primary" />
            <span>AI Generation — deep business-intent analysis</span>
          </div>
          <Textarea
            className="text-sm min-h-[56px] bg-background resize-none text-xs"
            placeholder='Optional focus: e.g. "Payroll cost analytics by department" or "Recruitment funnel and headcount trends" — leave blank for full auto-detection.'
            value={analyticalFocus}
            onChange={e => setAnalyticalFocus(e.target.value)}
            disabled={isGenerating}
            data-testid="textarea-layer-focus-generate"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] text-muted-foreground">
              {schemas.length > 0
                ? `${schemas.length} source tables available · 3-phase AI analysis: domain → facts → dimensions`
                : "No schema discovered yet — run AI Scan on the source first."}
            </div>
            <Button
              size="sm"
              onClick={() => generateMutation.mutate()}
              disabled={isGenerating || !schemas.length}
              className="shrink-0"
              data-testid="button-generate-semantic-layer"
            >
              {isGenerating
                ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />Generating…</>
                : <><Sparkles className="w-3.5 h-3.5 mr-1.5" />{entities.length > 0 ? "Regenerate" : "Generate Layer"}</>}
            </Button>
          </div>
          {layer.status === "error" && layer.errorMessage && (
            <div className="text-xs text-destructive flex items-start gap-1.5 pt-1">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {layer.errorMessage}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex-1 overflow-y-auto">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="h-full flex flex-col">
          <div className="px-6 pt-4 border-b shrink-0">
            <TabsList className="h-auto gap-1">
              <TabsTrigger value="facts" data-testid="tab-facts" className="text-xs">
                <BarChart3 className="w-3.5 h-3.5 mr-1" />Facts {factTables.length > 0 && `(${factTables.length})`}
              </TabsTrigger>
              <TabsTrigger value="dimensions" data-testid="tab-dimensions" className="text-xs">
                <Layers className="w-3.5 h-3.5 mr-1" />Dimensions {dimTables.length > 0 && `(${dimTables.length})`}
              </TabsTrigger>
              <TabsTrigger value="entities" data-testid="tab-entities" className="text-xs">
                <Boxes className="w-3.5 h-3.5 mr-1" />Entities {bizEntities.length > 0 && `(${bizEntities.length})`}
              </TabsTrigger>
              <TabsTrigger value="schema-ref" data-testid="tab-schema-ref" className="text-xs">
                <Table2 className="w-3.5 h-3.5 mr-1" />Schema Reference
              </TabsTrigger>
              <TabsTrigger value="relationships" data-testid="tab-relationships" className="text-xs">
                <Network className="w-3.5 h-3.5 mr-1" />Relationships
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            <TabsContent value="facts" className="mt-0">
              {factTables.length === 0 ? (
                <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-52 text-muted-foreground text-sm text-center gap-3 px-6">
                  <BarChart3 className="w-8 h-8 opacity-30" />
                  <div>
                    <div className="font-medium text-foreground">No fact tables yet</div>
                    <div className="text-xs mt-1">Click "Generate Layer" above to AI-design fact tables for each business process.</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5" /> Fact Tables ({factTables.length})
                  </div>
                  <BatchRefineBar
                    entityType="fact_table"
                    entityCount={factTables.length}
                    repoId={repo.id}
                    layerId={layer.id}
                    onUpdated={refetchEntities}
                  />
                  {factTables.map((ft: any) => (
                    <div key={ft.id} className={`rounded-lg border p-4 transition-colors ${ft.approved ? "bg-green-500/5 border-green-500/30" : "bg-primary/5 border-primary/20"}`} data-testid={`fact-table-${ft.entityName}`}>
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-lg bg-primary/20 flex items-center justify-center shrink-0">
                          <BarChart3 className="w-5 h-5 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold">{ft.businessName}</div>
                          <div className="text-xs font-mono text-muted-foreground">{ft.entityName}</div>
                          {ft.description && <div className="text-xs text-muted-foreground mt-1 leading-relaxed">{ft.description}</div>}
                          {(ft.sourceTables || []).length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {ft.sourceTables.map((t: string, i: number) => (
                                <span key={i} className="text-[10px] bg-muted/60 border rounded px-1.5 py-0.5 font-mono">{t}</span>
                              ))}
                            </div>
                          )}
                          {(ft.columns || []).length > 0 && (
                            <div className="mt-3 space-y-1 border-t pt-3">
                              <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Measures ({ft.columns.length})</div>
                              {ft.columns.map((col: any, i: number) => (
                                <div key={i} className="flex items-center gap-2 text-xs">
                                  <span className="font-mono text-foreground w-36 shrink-0 truncate">{col.name}</span>
                                  <span className="text-muted-foreground/50 w-20 shrink-0 truncate">{col.type}</span>
                                  <span className="text-muted-foreground flex-1 truncate">{col.description}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {(ft.relationships || []).length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              <span className="text-[10px] text-muted-foreground/60 mr-1">Links to:</span>
                              {ft.relationships.map((r: any, i: number) => (
                                <Badge key={i} variant="outline" className="text-[10px] py-0">
                                  <Link className="w-2 h-2 mr-0.5" />{r.relatedEntity}
                                </Badge>
                              ))}
                            </div>
                          )}
                          <EntityHITLBar entity={ft} repoId={repo.id} layerId={layer.id} onUpdated={refetchEntities} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="dimensions" className="mt-0">
              {dimTables.length === 0 ? (
                <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-52 text-muted-foreground text-sm text-center gap-3 px-6">
                  <Layers className="w-8 h-8 opacity-30" />
                  <div>
                    <div className="font-medium text-foreground">No dimension tables yet</div>
                    <div className="text-xs mt-1">Dimension tables will be designed during AI generation.</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" /> Dimension Tables ({dimTables.length})
                  </div>
                  <BatchRefineBar
                    entityType="dimension_table"
                    entityCount={dimTables.length}
                    repoId={repo.id}
                    layerId={layer.id}
                    onUpdated={refetchEntities}
                  />
                  {dimTables.map((dim: any) => (
                    <DimTableCard key={dim.id} dim={dim} repoId={repo.id} layerId={layer.id} onUpdated={refetchEntities} />
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="entities" className="mt-0">
              {bizEntities.length === 0 ? (
                <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-52 text-muted-foreground text-sm text-center gap-3 px-6">
                  <Boxes className="w-8 h-8 opacity-30" />
                  <div>
                    <div className="font-medium text-foreground">No business entities yet</div>
                    <div className="text-xs mt-1">Business entity catalogue will be built during AI generation.</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                    <Boxes className="w-3.5 h-3.5" /> Business Entities ({bizEntities.length})
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {bizEntities.map((e: any) => <BusinessEntityCard key={e.id} entity={e} />)}
                  </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="schema-ref" className="mt-0">
              <div className="space-y-3">
                <div className="rounded-lg border bg-amber-500/5 border-amber-500/20 px-3 py-2 text-xs text-amber-700 dark:text-amber-400 flex items-center gap-2">
                  <Table2 className="w-3.5 h-3.5 shrink-0" />
                  Schema reference — source tables from <strong>{repo.name}</strong>. Use this while designing your semantic layer.
                </div>
                {schemas.length === 0 ? (
                  <div className="rounded-lg border border-dashed flex items-center justify-center h-40 text-muted-foreground text-sm">
                    No schema discovered. Go to Data Sources and run AI Scan first.
                  </div>
                ) : (
                  <Accordion type="multiple" className="space-y-1">
                    {schemas.map((schema) => (
                      <AccordionItem key={schema.id} value={schema.id} className="border rounded-lg px-3" data-testid={`ref-schema-${schema.tableName}`}>
                        <AccordionTrigger className="hover:no-underline py-2.5">
                          <div className="flex items-center gap-2 text-sm">
                            <Table2 className="w-3.5 h-3.5 text-muted-foreground" />
                            <span className="font-medium">{schema.tableName}</span>
                            <Badge variant="outline" className="text-xs py-0 px-1.5">{schema.tableType}</Badge>
                            <span className="text-xs text-muted-foreground ml-auto mr-2">{(schema.columns as any[]).length} cols</span>
                          </div>
                        </AccordionTrigger>
                        <AccordionContent className="pb-3">
                          <div className="space-y-0.5">
                            {(schema.columns as any[]).map((col) => (
                              <div key={col.name} className="flex items-center gap-2 text-xs py-0.5 px-1.5 rounded hover:bg-muted/50">
                                <span className="font-mono font-medium w-32 truncate">{col.name}</span>
                                <span className="text-muted-foreground">{col.type}</span>
                                <div className="flex items-center gap-1 ml-auto">
                                  {col.isPrimaryKey && <Badge variant="outline" className="text-[10px] py-0 px-1">PK</Badge>}
                                  {col.isForeignKey && <Badge variant="outline" className="text-[10px] py-0 px-1">FK</Badge>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </AccordionContent>
                      </AccordionItem>
                    ))}
                  </Accordion>
                )}
              </div>
            </TabsContent>

            <TabsContent value="relationships" className="mt-0">
              <RelationshipView schemas={schemas} />
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </div>
  );
}

// ── Data Source View ───────────────────────────────────────────────────────────
function DataSourceView({ repo, onDelete }: { repo: DataRepository; onDelete: () => void }) {
  const [activeTab, setActiveTab] = useState("schema");
  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("DELETE", `/api/data-repositories/${repo.id}`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      onDelete();
    },
  });

  return (
    <div className="h-full flex flex-col">
      <div className="p-6 border-b">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <StatusIcon status={repo.status} />
            <div className="min-w-0">
              <h2 className="text-lg font-bold truncate">{repo.name}</h2>
              <div className="text-sm text-muted-foreground flex items-center gap-2 mt-0.5">
                <Database className="w-3.5 h-3.5" />
                <span className="capitalize">{repo.dbType}</span>
                {statusBadge(repo.status)}
              </div>
            </div>
          </div>
          <button
            className="p-2 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors shrink-0"
            onClick={() => deleteMutation.mutate()}
            disabled={deleteMutation.isPending}
            data-testid="button-delete-repo-detail"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
        {repo.description && <p className="text-sm text-muted-foreground mt-2">{repo.description}</p>}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
        <div className="px-6 pt-4 border-b shrink-0">
          <TabsList className="h-auto gap-1">
            <TabsTrigger value="schema" data-testid="tab-schema" className="text-xs">
              <Table2 className="w-3.5 h-3.5 mr-1" />Schema
            </TabsTrigger>
            <TabsTrigger value="connection" data-testid="tab-connection" className="text-xs">
              <Link2 className="w-3.5 h-3.5 mr-1" />Connection
            </TabsTrigger>
            <TabsTrigger value="lake-data" data-testid="tab-lake-data" className="text-xs">
              <Layers className="w-3.5 h-3.5 mr-1" />Lake Data
            </TabsTrigger>
            <TabsTrigger value="access" data-testid="tab-access" className="text-xs">
              <ShieldCheck className="w-3.5 h-3.5 mr-1" />Access
            </TabsTrigger>
          </TabsList>
        </div>
        <div className="flex-1 overflow-y-auto p-6">
          <TabsContent value="schema" className="mt-0"><SchemaTab repo={repo} /></TabsContent>
          <TabsContent value="connection" className="mt-0"><ConnectionTab repo={repo} /></TabsContent>
          <TabsContent value="lake-data" className="mt-0"><LakeDataTab repo={repo} /></TabsContent>
          <TabsContent value="access" className="mt-0"><AccessTab repo={repo} /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

// ── (Legacy) SemanticTab kept for backward compat if called directly ────────────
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
          {semanticEntities.length > 0 && (
            <div className="text-xs text-muted-foreground">
              Current layer: {semanticEntities.filter((e:any)=>e.entityType==="fact_table").length} facts · {semanticEntities.filter((e:any)=>e.entityType==="dimension_table").length} dims · {semanticEntities.filter((e:any)=>e.entityType==="business_entity").length} entities
            </div>
          )}
          <Button className="w-full" onClick={() => generateLayerMutation.mutate()}
            disabled={generateLayerMutation.isPending || !isReady} data-testid="button-generate-semantic-layer">
            {generateLayerMutation.isPending
              ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Generating semantic layer…</>
              : <><Sparkles className="w-4 h-4 mr-2" />{semanticEntities.length > 0 ? "Regenerate Semantic Layer" : "Generate Semantic Layer"}</>}
          </Button>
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
    proxyUrl: "",
    aiPrompt: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [aiMode, setAiMode] = useState(false);
  const [useConnString, setUseConnString] = useState(false);
  const [parsingAi, setParsingAi] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);

  // API Integrator state
  const [selectedIntegratorId, setSelectedIntegratorId] = useState("");
  const [apiParams, setApiParams] = useState<Array<{ key: string; value: string }>>([]);

  // Excel Import state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [excelFile, setExcelFile] = useState<File | null>(null);

  const isApiIntegrator = form.dbType === "api_integrator";
  const isExcel = form.dbType === "excel";
  const isSpecialType = isApiIntegrator || isExcel;

  const { data: integrators = [] } = useQuery<Integration[]>({
    queryKey: ["/api/integrations"],
    enabled: isApiIntegrator && open,
  });

  const { data: ipData, isLoading: ipLoading } = useQuery<{ ip: string | null }>({
    queryKey: ["client-ipv4"],
    queryFn: async () => {
      try {
        const res = await fetch("https://api.ipify.org?format=json");
        return (await res.json()) as { ip: string };
      } catch {
        return { ip: null };
      }
    },
    enabled: open && !isSpecialType,
    staleTime: 5 * 60 * 1000,
  });

  const selectedIntegrator = integrators.find((i: Integration) => i.id === selectedIntegratorId);

  const resetSpecialState = () => {
    setSelectedIntegratorId("");
    setApiParams([]);
    setExcelFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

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

  const createExcelMutation = useMutation({
    mutationFn: async (fd: FormData) => {
      const res = await fetch("/api/data-repositories/excel-import", {
        method: "POST",
        body: fd,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Import failed" }));
        throw new Error(err.error || "Import failed");
      }
      return res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-repositories"] });
      toast({ title: "Excel imported", description: `Created repository with ${data.sheetCount} sheet(s) and ${data.totalRows?.toLocaleString() ?? "?"} rows.` });
      onClose();
    },
    onError: (err: any) => toast({ title: "Import failed", description: err.message, variant: "destructive" }),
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
    if (!form.name.trim()) return toast({ title: "Name is required", variant: "destructive" });

    if (isExcel) {
      if (!excelFile) return toast({ title: "Please select a spreadsheet file", variant: "destructive" });
      const fd = new FormData();
      fd.append("file", excelFile);
      fd.append("name", form.name.trim());
      fd.append("description", form.description.trim());
      createExcelMutation.mutate(fd);
      return;
    }

    if (isApiIntegrator) {
      if (!selectedIntegratorId) return toast({ title: "Please select an integrator", variant: "destructive" });
      const params: Record<string, string> = {};
      apiParams.forEach(p => { if (p.key.trim()) params[p.key.trim()] = p.value; });
      createMutation.mutate({
        name: form.name.trim(),
        description: form.description.trim(),
        dbType: "api_integrator",
        connectionType: "api_integrator",
        integratorId: selectedIntegratorId,
        connectionConfig: { params },
        status: "active",
      });
      return;
    }

    const isMongoUri = USES_CONN_STRING.includes(form.dbType) && useConnString;
    if (isMongoUri && !form.connectionString.trim()) {
      return toast({ title: "Connection URI is required", variant: "destructive" });
    }
    const proxy = form.proxyUrl.trim() ? { proxyUrl: form.proxyUrl.trim() } : {};
    const connectionConfig = isMongoUri
      ? { connectionString: form.connectionString.trim(), ...proxy }
      : { host: form.host, port: form.port, database: form.database, user: form.user, password: form.password, ssl: form.ssl, ...proxy };
    createMutation.mutate({
      name: form.name.trim(),
      description: form.description.trim(),
      dbType: form.dbType,
      connectionType: "connection_string",
      connectionConfig,
    });
  };

  const isPending = createMutation.isPending || createExcelMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg flex flex-col max-h-[90vh]" data-testid="dialog-add-repository">
        <DialogHeader className="shrink-0">
          <DialogTitle>Connect Data Source</DialogTitle>
          <DialogDescription>Add a database, API, or file to start building a data lake.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2 overflow-y-auto flex-1 min-h-0 pr-1">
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
              <Label>Source Type</Label>
              <Select
                value={form.dbType}
                onValueChange={v => {
                  setForm(p => ({ ...p, dbType: v, port: DEFAULT_PORTS[v] ?? p.port }));
                  setUseConnString(false);
                  resetSpecialState();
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

          {/* ── API Integrator ───────────────────────────────────────────── */}
          {isApiIntegrator ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Plug className="w-4 h-4 text-primary" />
                <span>API Integrator</span>
              </div>
              <div className="space-y-1.5">
                <Label>Select Integrator</Label>
                <Select value={selectedIntegratorId} onValueChange={setSelectedIntegratorId}>
                  <SelectTrigger data-testid="select-integrator">
                    <SelectValue placeholder="Choose an integrator…" />
                  </SelectTrigger>
                  <SelectContent>
                    {integrators.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                        No integrators found. Create one in the Integrators module first.
                      </div>
                    ) : (
                      integrators.map((i: Integration) => (
                        <SelectItem key={i.id} value={i.id}>
                          <div className="flex flex-col items-start">
                            <span className="font-medium">{i.name}</span>
                            {i.description && <span className="text-xs text-muted-foreground">{i.description}</span>}
                          </div>
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>

              {selectedIntegrator && (
                <>
                  <div className="rounded-lg border bg-muted/20 p-3 text-xs space-y-1">
                    <div className="flex gap-2">
                      <span className="text-muted-foreground w-14">Endpoint</span>
                      <span className="font-mono">{selectedIntegrator.method} {selectedIntegrator.baseUrl}{selectedIntegrator.endpoint}</span>
                    </div>
                    <div className="flex gap-2">
                      <span className="text-muted-foreground w-14">Auth</span>
                      <span className="capitalize">{selectedIntegrator.authType}</span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm">Runtime Parameters <span className="text-muted-foreground font-normal">(optional)</span></Label>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs"
                        onClick={() => setApiParams(p => [...p, { key: "", value: "" }])}
                        data-testid="button-add-api-param"
                      >
                        <Plus className="w-3 h-3 mr-1" />Add
                      </Button>
                    </div>
                    {apiParams.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        Add key/value pairs to override or supplement the integrator's default query parameters.
                      </p>
                    )}
                    {apiParams.map((p, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        <Input
                          className="h-8 text-xs"
                          placeholder="key"
                          value={p.key}
                          data-testid={`input-api-param-key-${i}`}
                          onChange={e => setApiParams(prev => prev.map((x, j) => j === i ? { ...x, key: e.target.value } : x))}
                        />
                        <Input
                          className="h-8 text-xs"
                          placeholder="value"
                          value={p.value}
                          data-testid={`input-api-param-value-${i}`}
                          onChange={e => setApiParams(prev => prev.map((x, j) => j === i ? { ...x, value: e.target.value } : x))}
                        />
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-destructive shrink-0"
                          onClick={() => setApiParams(prev => prev.filter((_, j) => j !== i))}
                          data-testid={`button-remove-api-param-${i}`}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

          /* ── Excel Import ────────────────────────────────────────────── */
          ) : isExcel ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <FileSpreadsheet className="w-4 h-4 text-primary" />
                <span>Excel / CSV Import</span>
              </div>
              <div
                className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:border-primary/60 hover:bg-muted/20 transition-colors"
                onClick={() => fileInputRef.current?.click()}
                data-testid="dropzone-excel-upload"
              >
                <FileSpreadsheet className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />
                {excelFile ? (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">{excelFile.name}</p>
                    <p className="text-xs text-muted-foreground">{(excelFile.size / 1024).toFixed(0)} KB · Click to change</p>
                  </div>
                ) : (
                  <>
                    <p className="text-sm font-medium">Click to select a spreadsheet</p>
                    <p className="text-xs text-muted-foreground mt-1">Supports .xlsx, .xls, .csv — max 20 MB</p>
                    <p className="text-xs text-muted-foreground">Each sheet becomes a queryable table</p>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  data-testid="input-excel-file"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setExcelFile(f);
                      if (!form.name.trim()) {
                        setForm(p => ({ ...p, name: f.name.replace(/\.[^.]+$/, "") }));
                      }
                    }
                  }}
                />
              </div>
              {excelFile && (
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
                  onClick={() => {
                    setExcelFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  data-testid="button-clear-excel-file"
                >
                  <X className="w-3 h-3" />Clear selection
                </button>
              )}
            </div>

          /* ── Standard DB connection ──────────────────────────────────── */
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Connection Details</span>
                {!USES_URI.includes(form.dbType) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setAiMode(!aiMode)}
                    data-testid="button-toggle-ai-mode"
                  >
                    <Wand2 className="w-3.5 h-3.5 mr-1.5" />
                    {aiMode ? "Manual entry" : "Generate with AI"}
                  </Button>
                )}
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

                      {/* ── IPv4 Whitelist Banner ─────────────────────────── */}
                      <div className="col-span-2 rounded-lg border bg-blue-500/5 border-blue-500/20 p-3 flex items-center gap-3" data-testid="banner-outbound-ip">
                        <Network className="w-4 h-4 text-blue-500 shrink-0" />
                        <div className="flex-1 min-w-0">
                          {ipLoading ? (
                            <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                              <Loader2 className="w-3 h-3 animate-spin" />Detecting IPv4…
                            </span>
                          ) : ipData?.ip ? (
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <div>
                                <span className="font-mono text-base font-bold text-blue-600 dark:text-blue-400 tracking-wider select-all" data-testid="text-outbound-ip">
                                  {ipData.ip}
                                </span>
                                <p className="text-[11px] text-muted-foreground mt-0.5">
                                  Your device IPv4 — whitelist this, then use "Route via your device" below to connect from this IP
                                </p>
                              </div>
                              <button
                                type="button"
                                title="Copy IPv4"
                                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors shrink-0"
                                onClick={() => {
                                  navigator.clipboard.writeText(ipData.ip!);
                                  setCopiedIp(true);
                                  setTimeout(() => setCopiedIp(false), 2000);
                                }}
                                data-testid="button-copy-ip"
                              >
                                {copiedIp ? <><Check className="w-3.5 h-3.5 text-green-500" />Copied</> : <><Copy className="w-3.5 h-3.5" />Copy</>}
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">IPv4 unavailable — check network/proxy settings</span>
                          )}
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
                      <div className="col-span-2 rounded-lg border border-dashed border-muted-foreground/30 p-3 space-y-2">
                        <div>
                          <p className="text-xs font-medium">Route via your device <span className="text-muted-foreground font-normal">(optional)</span></p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">Run this command on your device to start a proxy, then enter <span className="font-mono">socks5://YOUR_DEVICE_IP:1080</span> below (use your actual IP, not 127.0.0.1).</p>
                          <code className="text-[11px] bg-muted text-muted-foreground px-2 py-1 rounded font-mono block mt-1.5 select-all">ssh -D 0.0.0.0:1080 -f -C -q -N localhost</code>
                        </div>
                        <Input
                          data-testid="input-proxy-url"
                          placeholder="socks5://171.76.80.6:1080"
                          value={form.proxyUrl}
                          onChange={e => setForm(p => ({ ...p, proxyUrl: e.target.value }))}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <DialogFooter className="shrink-0 pt-2 border-t">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={isPending} data-testid="button-create-repository">
            {isPending
              ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{isExcel ? "Importing…" : "Creating…"}</>
              : isExcel ? "Import Spreadsheet" : isApiIntegrator ? "Connect Integrator" : "Create Repository"
            }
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

function ConnectionTab({ repo }: { repo: DataRepository }) {
  const { toast } = useToast();
  const cfg = (repo.connectionConfig || {}) as Record<string, any>;
  const hasConnString = !!cfg.connectionString;

  const { data: relayInfo, refetch: refetchRelay } = useQuery<{
    token: string;
    connected: boolean;
    wsUrl: string;
    scriptUrl: string;
    serverIp: string | null;
  }>({
    queryKey: ["/api/data-repositories", repo.id, "relay-info"],
    queryFn: async () => {
      const res = await fetch(`/api/data-repositories/${repo.id}/relay-info`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load relay info");
      return res.json();
    },
    refetchInterval: 3000,
    staleTime: 0,
  });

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

  const buildConnCfg = () => {
    return (USES_CONN_STRING.includes(repo.dbType) && useConnStr)
      ? { connectionString: form.connectionString.trim() }
      : { host: form.host, port: form.port, database: form.database, user: form.user, password: form.password, ssl: form.ssl };
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", `/api/data-repositories/${repo.id}`, { connectionConfig: buildConnCfg() });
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
      await apiRequest("PUT", `/api/data-repositories/${repo.id}`, { connectionConfig: buildConnCfg() });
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
          <div className={`col-span-2 rounded-lg border p-3 space-y-3 transition-colors ${relayInfo?.connected ? "border-green-500/30 bg-green-500/5" : "border-amber-500/30 bg-amber-500/5"}`}>
            {/* Header row */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium">Local Connector</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {relayInfo?.connected
                    ? "Active — queries route through your machine. The database sees your IP."
                    : "Routes queries through your machine so the database sees your IP, not the server's."}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div
                  data-testid="status-relay-indicator"
                  className={`w-2 h-2 rounded-full transition-colors ${relayInfo?.connected ? "bg-green-500 shadow-[0_0_6px_1px_rgba(34,197,94,0.5)]" : "bg-amber-500/70"}`}
                />
                <span className={`text-[11px] font-medium whitespace-nowrap ${relayInfo?.connected ? "text-green-500" : "text-amber-500"}`}>
                  {relayInfo?.connected ? "Connected" : "Not running"}
                </span>
              </div>
            </div>

            {relayInfo?.connected && (
              <p className="text-[11px] text-green-600 dark:text-green-400">
                ✓ Queries will route through your machine — click Save &amp; Test now.
              </p>
            )}

            {!relayInfo?.connected && (
              <div className="space-y-3">
                {/* Option A — Local Connector */}
                {(() => {
                  const origin = window.location.origin;
                  const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
                  const scriptUrl = `${origin}/api/data-repositories/${repo.id}/relay-script`;
                  const wsUrl = relayInfo?.wsUrl ?? `${wsProto}//${window.location.host}/ws/relay/${relayInfo?.token ?? "…"}`;
                  const cmd = `curl -fsSL "${scriptUrl}" -o relay.js && node relay.js "${wsUrl}"`;
                  return (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-foreground/80 uppercase tracking-wide">Option A — Run connector on your device</p>
                      <p className="text-[11px] text-muted-foreground">
                        Run this once in a terminal (Node.js 14+, no npm install needed). Keep it open while working.
                      </p>
                      <div className="relative group">
                        <pre
                          data-testid="code-relay-command"
                          className="text-[11px] bg-black border border-white/10 text-green-400 px-3 py-2.5 rounded font-mono break-all whitespace-pre-wrap leading-relaxed pr-16"
                        >
                          {cmd}
                        </pre>
                        <Button
                          size="sm"
                          variant="ghost"
                          data-testid="button-copy-relay-command"
                          className="absolute top-1.5 right-1.5 h-6 px-2 text-[10px] opacity-0 group-hover:opacity-100 transition-opacity bg-white/10 hover:bg-white/20 text-white"
                          onClick={() => {
                            navigator.clipboard.writeText(cmd);
                            toast({ title: "Copied to clipboard" });
                          }}
                        >
                          Copy
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground/60">
                        The indicator turns green once connected. Then click Save &amp; Test.
                      </p>
                    </div>
                  );
                })()}

                {/* Divider */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-px bg-muted-foreground/20" />
                  <span className="text-[10px] text-muted-foreground/50 font-medium">OR</span>
                  <div className="flex-1 h-px bg-muted-foreground/20" />
                </div>

                {/* Option B — Whitelist server IP */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-foreground/80 uppercase tracking-wide">Option B — Whitelist server IP (no terminal needed)</p>
                  <p className="text-[11px] text-muted-foreground">
                    Add this IP to your database firewall. Zyphos will connect directly without any connector.
                  </p>
                  <div className="flex items-center gap-2">
                    <code
                      data-testid="code-server-ip"
                      className="flex-1 text-sm font-mono font-semibold bg-black border border-white/10 text-amber-400 px-3 py-2 rounded"
                    >
                      {relayInfo?.serverIp ?? "Fetching server IP…"}
                    </code>
                    {relayInfo?.serverIp && (
                      <Button
                        size="sm"
                        variant="outline"
                        data-testid="button-copy-server-ip"
                        className="shrink-0 h-9 px-3 text-[11px]"
                        onClick={() => {
                          navigator.clipboard.writeText(relayInfo.serverIp!);
                          toast({ title: "IP copied to clipboard" });
                        }}
                      >
                        Copy IP
                      </Button>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground/60">
                    In Azure SQL: go to your server → Networking → Firewall rules → add the IP above → Save.
                  </p>
                </div>
              </div>
            )}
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

// ── Lake Data Tab ──────────────────────────────────────────────────────────────
function LakeDataTab({ repo }: { repo: DataRepository }) {
  const { toast } = useToast();
  const [selectedLake, setSelectedLake] = useState<DataLake | null>(null);
  const [previewTable, setPreviewTable] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{ columns: string[]; rows: any[]; rowCount: number } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<{ success: boolean; message: string; errors: string[]; tablesSynced: number; tablesSkipped: number } | null>(null);

  const { data: lakes = [], isLoading: lakesLoading, refetch: refetchLakes } = useQuery<DataLake[]>({
    queryKey: ["/api/data-repositories", repo.id, "data-lakes"],
  });

  const activeLakes = lakes.filter((l: DataLake) => l.status === "active");
  const allLakes = lakes;

  // Auto-select first active lake
  const displayLake = selectedLake ?? activeLakes[0] ?? allLakes[0] ?? null;
  const tableMapping: Array<{ sourceTable: string; destinationTable: string; columns: string[]; columnCount: number }> =
    displayLake ? ((displayLake as any).tableMapping || []).map((m: any) => ({ ...m, columnCount: (m.columns || []).length })) : [];

  async function loadPreview(lake: DataLake, tableName: string) {
    setPreviewTable(tableName);
    setPreviewData(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const res = await apiRequest("GET", `/api/data-lakes/${lake.id}/preview-table?table=${encodeURIComponent(tableName)}&limit=100`);
      const data = await res.json();
      setPreviewData(data);
    } catch (err: any) {
      setPreviewError(err.message);
      toast({ title: "Preview failed", description: err.message, variant: "destructive" });
    } finally {
      setPreviewLoading(false);
    }
  }

  const syncPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function startSyncPoll(lakeId: string) {
    if (syncPollRef.current) clearInterval(syncPollRef.current);
    syncPollRef.current = setInterval(async () => {
      await refetchLakes();
      const fresh = (await refetchLakes()).data ?? [];
      const l = fresh.find((x: DataLake) => x.id === lakeId);
      if (l && l.status !== "syncing" && l.status !== "constructing") {
        clearInterval(syncPollRef.current!);
        syncPollRef.current = null;
        if (l.status === "active") {
          toast({ title: "Sync complete", description: "Data lake is now active." });
        } else if (l.status === "error") {
          toast({ title: "Sync failed", description: (l as any).errorMessage || "Check lake details.", variant: "destructive" });
        }
        if (previewTable && displayLake) loadPreview(displayLake, previewTable);
      }
    }, 4000);
  }

  const syncMutation = useMutation({
    mutationFn: async (lakeId: string) => {
      const res = await apiRequest("POST", `/api/data-lakes/${lakeId}/sync-now`, {});
      return res.json();
    },
    onSuccess: (data, lakeId) => {
      refetchLakes();
      if (data?.async) {
        toast({ title: "Sync started", description: "Syncing in the background — status will update automatically." });
        startSyncPoll(lakeId);
      } else {
        setSyncResult(data);
        if (previewTable && displayLake) loadPreview(displayLake, previewTable);
        if (data.success) {
          toast({ title: "Sync complete", description: data.message });
        } else {
          toast({ title: "Sync finished with errors", description: data.message, variant: "destructive" });
        }
      }
    },
    onError: (err: any) => {
      toast({ title: "Sync failed", description: err.message, variant: "destructive" });
    },
  });

  if (lakesLoading) {
    return <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center"><Loader2 className="w-4 h-4 animate-spin" />Loading lakes…</div>;
  }

  if (allLakes.length === 0) {
    return (
      <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-52 text-muted-foreground text-sm text-center gap-3 px-6">
        <Layers className="w-8 h-8 opacity-30" />
        <div>
          <div className="font-medium text-foreground">No Data Lakes configured</div>
          <div className="text-xs mt-1">Build a Data Lake pipeline to replicate this repository's data into a destination database for analytics.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Lake selector */}
      {allLakes.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {allLakes.map((l: DataLake) => (
            <button
              key={l.id}
              onClick={() => { setSelectedLake(l); setPreviewTable(null); setPreviewData(null); }}
              className={`text-xs px-3 py-1.5 rounded-full border transition-colors flex items-center gap-1.5 ${
                (displayLake?.id === l.id)
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
              data-testid={`button-select-lake-${l.id}`}
            >
              {l.status === "active" && <span className="w-1.5 h-1.5 rounded-full bg-green-400 shrink-0" />}
              {(l as any).name || l.id}
            </button>
          ))}
        </div>
      )}

      {displayLake && (
        <>
          {/* Lake status banner */}
          <div className="rounded-lg border bg-muted/20 px-3 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{(displayLake as any).name || "Data Lake"}</div>
                <div className="text-xs text-muted-foreground truncate">
                  Destination: <span className="font-mono uppercase">{displayLake.destinationDbType || "postgresql"}</span>
                  {" · "}{tableMapping.length} table{tableMapping.length !== 1 ? "s" : ""}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Badge
                variant={displayLake.status === "active" ? "default" : displayLake.status === "error" ? "destructive" : "secondary"}
                className="text-[10px]"
              >
                {displayLake.status}
              </Badge>
              {displayLake.destinationDbType === "mongodb" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 text-[10px] px-2 gap-1"
                  disabled={syncMutation.isPending}
                  onClick={() => { setSyncResult(null); syncMutation.mutate(displayLake.id); }}
                  data-testid={`btn-sync-now-${displayLake.id}`}
                >
                  {syncMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  {syncMutation.isPending ? "Syncing…" : "Sync Now"}
                </Button>
              )}
            </div>
          </div>

          {/* Sync result / error panel */}
          {syncResult && (
            <div className={`rounded-lg border px-3 py-2.5 text-xs space-y-1.5 ${syncResult.success ? "bg-green-500/5 border-green-500/20" : "bg-destructive/5 border-destructive/20"}`}>
              <div className={`font-medium flex items-center gap-1.5 ${syncResult.success ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>
                {syncResult.success ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                {syncResult.message}
              </div>
              {syncResult.errors.length > 0 && (
                <div className="space-y-1">
                  {syncResult.errors.map((err, i) => {
                    // Extract IP address from Azure SQL firewall error
                    const ipMatch = err.match(/IP address '([\d.]+)'/);
                    return (
                      <div key={i} className="text-muted-foreground">
                        <div className="leading-relaxed">{err}</div>
                        {ipMatch && (
                          <div className="mt-1 p-2 rounded bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 space-y-1.5">
                            <div><strong>Option A — Whitelist:</strong> Add IP <span className="font-mono font-bold">{ipMatch[1]}</span> to your Azure SQL firewall (Azure Portal → SQL Server → Networking → Firewall rules).</div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Persistent source-error from last sync (if no live syncResult yet) */}
          {!syncResult && (displayLake as any).errorMessage && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400 space-y-1">
              <div className="font-medium flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5 shrink-0" />Last sync warning</div>
              {((displayLake as any).errorMessage as string).split("\n").map((line: string, i: number) => {
                const ipMatch = line.match(/IP address '([\d.]+)'/);
                return (
                  <div key={i}>
                    <div className="text-muted-foreground">{line}</div>
                    {ipMatch && (
                      <div className="mt-1 p-2 rounded bg-amber-500/10 border border-amber-500/20 font-medium space-y-1.5">
                        <div><strong>Option A — Whitelist:</strong> Add IP <span className="font-mono font-bold">{ipMatch[1]}</span> to your Azure SQL / DB firewall, then click Sync Now.</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Table list + preview */}
          {tableMapping.length === 0 ? (
            <div className="rounded-lg border border-dashed flex flex-col items-center justify-center h-36 text-muted-foreground text-sm text-center gap-2">
              <Table2 className="w-6 h-6 opacity-30" />
              <span>No table mapping configured yet.</span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                <Table2 className="w-3.5 h-3.5" />Destination Tables
              </div>
              <div className="space-y-1">
                {tableMapping.map((m) => {
                  const isSelected = previewTable === m.destinationTable;
                  return (
                    <div key={m.destinationTable} className="rounded-lg border overflow-hidden">
                      <button
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-muted/30 ${isSelected ? "bg-primary/5 border-b border-primary/20" : ""}`}
                        onClick={() => {
                          if (isSelected) { setPreviewTable(null); setPreviewData(null); }
                          else loadPreview(displayLake, m.destinationTable);
                        }}
                        data-testid={`button-preview-table-${m.destinationTable}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Table2 className={`w-3.5 h-3.5 shrink-0 ${isSelected ? "text-primary" : "text-muted-foreground"}`} />
                          <span className={`text-sm font-mono font-medium truncate ${isSelected ? "text-primary" : ""}`}>{m.destinationTable}</span>
                          {m.sourceTable !== m.destinationTable && (
                            <span className="text-[10px] text-muted-foreground/50 shrink-0">← {m.sourceTable}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] text-muted-foreground">{m.columnCount} cols</span>
                          {isSelected
                            ? <ChevronUp className="w-3 h-3 text-muted-foreground" />
                            : <ChevronDown className="w-3 h-3 text-muted-foreground" />}
                        </div>
                      </button>

                      {/* Inline preview */}
                      {isSelected && (
                        <div className="border-t">
                          {previewLoading ? (
                            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                              <Loader2 className="w-4 h-4 animate-spin" />Loading rows…
                            </div>
                          ) : previewError ? (
                            <div className="px-3 py-4 text-sm text-destructive flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <div>
                                <div className="font-medium">Preview failed</div>
                                <div className="text-xs text-muted-foreground mt-0.5">{previewError}</div>
                              </div>
                            </div>
                          ) : previewData ? (
                            <div>
                              <div className="px-3 py-1.5 flex items-center justify-between text-[10px] text-muted-foreground bg-muted/10 border-b">
                                <span>{previewData.rowCount} row{previewData.rowCount !== 1 ? "s" : ""} · {previewData.columns.length} column{previewData.columns.length !== 1 ? "s" : ""}</span>
                                <span className="font-mono uppercase">{displayLake.destinationDbType || "postgresql"} destination</span>
                              </div>
                              {previewData.rows.length === 0 ? (
                                <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                                  Table is empty — no rows found.
                                </div>
                              ) : (
                                <ScrollArea className="w-full max-h-64">
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-xs min-w-max">
                                      <thead>
                                        <tr className="border-b bg-muted/20 sticky top-0">
                                          {previewData.columns.map((col) => (
                                            <th key={col} className="text-left px-3 py-1.5 font-medium text-muted-foreground whitespace-nowrap font-mono">
                                              {col}
                                            </th>
                                          ))}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {previewData.rows.map((row, ri) => (
                                          <tr key={ri} className="border-b last:border-0 hover:bg-muted/10 transition-colors" data-testid={`preview-row-${ri}`}>
                                            {previewData.columns.map((col) => {
                                              const val = row[col];
                                              const display = val === null || val === undefined ? <span className="italic opacity-30">null</span> : String(val);
                                              return (
                                                <td key={col} className="px-3 py-1.5 whitespace-nowrap max-w-[200px] truncate text-muted-foreground">
                                                  {display}
                                                </td>
                                              );
                                            })}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </ScrollArea>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Column listing for all tables */}
              {!previewTable && (
                <div className="text-xs text-muted-foreground text-center py-2">
                  Click a table above to preview its data from the destination database.
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Main Page (Two-Pane Layout) ────────────────────────────────────────────────
export default function DataRepositoriesPage() {
  const [showAddRepo, setShowAddRepo] = useState(false);
  const [showAddLayer, setShowAddLayer] = useState(false);
  const [selectedView, setSelectedView] = useState<
    | { type: "source"; repoId: string }
    | { type: "layer"; layerId: string; repoId: string }
    | null
  >(null);
  const [addLayerDefaultRepo, setAddLayerDefaultRepo] = useState<string | undefined>(undefined);

  const { data: repos = [], isLoading: reposLoading } = useQuery<DataRepository[]>({
    queryKey: ["/api/data-repositories"],
  });

  // Load all semantic layers for the company in one call
  const { data: allLayersRaw = [] } = useQuery<any[]>({
    queryKey: ["/api/semantic-layers"],
    queryFn: async () => {
      const res = await fetch("/api/semantic-layers", { credentials: "include" });
      return res.json();
    },
    refetchInterval: 8000, // auto-refresh to pick up generating → ready status
  });

  const allLayers = allLayersRaw.map((l: any) => ({
    ...l,
    _repoName: l.repoName || repos.find(r => r.id === l.repositoryId)?.name || "Unknown",
    _repoId: l.repositoryId,
  }));

  // Derive selected objects from state
  const selectedRepo = selectedView?.type === "source"
    ? repos.find(r => r.id === selectedView.repoId) ?? null
    : selectedView?.type === "layer"
      ? repos.find(r => r.id === selectedView.repoId) ?? null
      : null;

  const selectedLayer = selectedView?.type === "layer"
    ? allLayers.find(l => l.id === selectedView.layerId) ?? null
    : null;

  const layerStatusDot: Record<string, string> = {
    draft: "bg-muted-foreground/40",
    generating: "bg-amber-400 animate-pulse",
    ready: "bg-green-400",
    error: "bg-destructive",
  };

  return (
    <div className="flex h-[calc(100vh-64px)] overflow-hidden" data-testid="page-data-repositories">
      {/* ── Left Sidebar ───────────────────────────────────────────────────────── */}
      <div className="w-72 shrink-0 border-r flex flex-col overflow-hidden bg-muted/10">
        <button
          className="p-4 border-b shrink-0 w-full text-left hover:bg-muted/30 transition-colors"
          onClick={() => setSelectedView(null)}
          data-testid="button-data-repository-home"
        >
          <h1 className="text-base font-bold tracking-tight">Data Repository</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Sources · Schema · Semantic Layers</p>
        </button>

        <div className="flex-1 overflow-y-auto">
          {/* ── DATA SOURCES section ────────────────────────────────────────────── */}
          <div className="p-3 space-y-1">
            <div className="flex items-center justify-between px-1 mb-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/60">Data Sources</span>
              <button
                className="text-[10px] text-primary hover:underline flex items-center gap-0.5 font-medium"
                onClick={() => setShowAddRepo(true)}
                data-testid="button-connect-source-sidebar"
              >
                <Plus className="w-3 h-3" />Connect
              </button>
            </div>

            {reposLoading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground px-2 py-3">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />Loading…
              </div>
            ) : repos.length === 0 ? (
              <button
                className="w-full rounded-lg border border-dashed py-4 text-xs text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors flex flex-col items-center gap-1"
                onClick={() => setShowAddRepo(true)}
                data-testid="button-first-connect-source"
              >
                <Database className="w-5 h-5 opacity-30" />
                Connect first data source
              </button>
            ) : (
              repos.map(repo => {
                const isSelected = selectedView?.type === "source" && selectedView.repoId === repo.id;
                return (
                  <button
                    key={repo.id}
                    className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors flex items-start gap-2 ${isSelected ? "bg-primary/10 border border-primary/20" : "hover:bg-muted/40 border border-transparent"}`}
                    onClick={() => setSelectedView({ type: "source", repoId: repo.id })}
                    data-testid={`sidebar-repo-${repo.id}`}
                  >
                    <StatusIcon status={repo.status} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{repo.name}</div>
                      <div className="text-[11px] text-muted-foreground capitalize truncate">{repo.dbType} · {repo.status}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <Separator className="mx-3" />

          {/* ── SEMANTIC LAYERS section ─────────────────────────────────────────── */}
          <div className="p-3 space-y-1">
            <div className="flex items-center justify-between px-1 mb-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/60">Semantic Layers</span>
              <button
                className="text-[10px] text-primary hover:underline flex items-center gap-0.5 font-medium"
                onClick={() => { setAddLayerDefaultRepo(undefined); setShowAddLayer(true); }}
                data-testid="button-add-semantic-layer-sidebar"
              >
                <Plus className="w-3 h-3" />Add
              </button>
            </div>

            {allLayers.length === 0 && !reposLoading ? (
              <button
                className="w-full rounded-lg border border-dashed py-4 text-xs text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors flex flex-col items-center gap-1"
                onClick={() => { setAddLayerDefaultRepo(undefined); setShowAddLayer(true); }}
                data-testid="button-first-add-layer"
              >
                <Sparkles className="w-5 h-5 opacity-30" />
                Add first semantic layer
              </button>
            ) : (
              allLayers.map(layer => {
                const isSelected = selectedView?.type === "layer" && selectedView.layerId === layer.id;
                return (
                  <button
                    key={layer.id}
                    className={`w-full text-left rounded-lg px-3 py-2.5 transition-colors flex items-start gap-2 ${isSelected ? "bg-primary/10 border border-primary/20" : "hover:bg-muted/40 border border-transparent"}`}
                    onClick={() => setSelectedView({ type: "layer", layerId: layer.id, repoId: layer._repoId })}
                    data-testid={`sidebar-layer-${layer.id}`}
                  >
                    <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${layerStatusDot[layer.status] || "bg-muted-foreground/40"}`} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{layer.name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{layer._repoName}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* ── Right Content Pane ─────────────────────────────────────────────────── */}
      <div className="flex-1 min-w-0 overflow-hidden bg-background">
        {!selectedView ? (
          /* Empty state */
          <div className="h-full flex flex-col items-center justify-center gap-4 text-center p-8">
            <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center">
              <Database className="w-8 h-8 text-muted-foreground/40" />
            </div>
            <div>
              <h3 className="font-semibold text-lg">Data Repository</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Select a <strong>Data Source</strong> to view its schema, connection, and lake configuration — or select a <strong>Semantic Layer</strong> to build and generate your analytical schema.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-wrap justify-center">
              <Button onClick={() => setShowAddRepo(true)} data-testid="button-add-repository">
                <Plus className="w-4 h-4 mr-2" />Connect Source
              </Button>
              {repos.length > 0 && (
                <Button variant="outline" onClick={() => { setAddLayerDefaultRepo(undefined); setShowAddLayer(true); }} data-testid="button-add-layer-empty">
                  <Sparkles className="w-4 h-4 mr-2" />Add Semantic Layer
                </Button>
              )}
            </div>
          </div>
        ) : selectedView.type === "source" && selectedRepo ? (
          <DataSourceView
            repo={selectedRepo}
            onDelete={() => setSelectedView(null)}
          />
        ) : selectedView.type === "layer" && selectedLayer && selectedRepo ? (
          <SemanticLayerDetailView
            layer={selectedLayer}
            repo={selectedRepo}
            onDeleted={() => setSelectedView(null)}
          />
        ) : (
          <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
            <Loader2 className="w-4 h-4 animate-spin mr-2" />Loading…
          </div>
        )}
      </div>

      {/* Dialogs */}
      <AddRepositoryDialog open={showAddRepo} onClose={() => setShowAddRepo(false)} />
      <AddSemanticLayerDialog
        open={showAddLayer}
        onClose={() => setShowAddLayer(false)}
        repos={repos}
        defaultRepoId={addLayerDefaultRepo}
      />
    </div>
  );
}
