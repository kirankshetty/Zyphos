import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Layers, Plus, Loader2, Wand2, Play, Copy, Check, CalendarClock,
  Database, Sparkles, ChevronDown, ChevronRight, Trash2, Eye, EyeOff,
  AlertCircle, CheckCircle2, Clock, RefreshCw, Zap, Pencil, Info,
  BarChart2, Shield, ShieldAlert, Table2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { DataLake, DataLakeSyncSchedule, DataRepository } from "@shared/schema";

const DB_TYPES = [
  { value: "postgresql", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "mssql", label: "SQL Server" },
  { value: "mongodb", label: "MongoDB" },
  { value: "oracle", label: "Oracle" },
  { value: "bigquery", label: "Google BigQuery" },
  { value: "snowflake", label: "Snowflake" },
];

const FREQ_OPTIONS = [
  { value: "hourly", label: "Every hour" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];

function statusBadge(status: string) {
  const map: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
    draft: { label: "Draft", variant: "secondary" },
    generating: { label: "Generating", variant: "secondary" },
    active: { label: "Active", variant: "default" },
    error: { label: "Error", variant: "destructive" },
    constructing: { label: "Deploying…", variant: "secondary" },
    syncing: { label: "Syncing…", variant: "secondary" },
  };
  const s = map[status] ?? { label: status, variant: "outline" as const };
  return <Badge variant={s.variant} className="text-[10px]">{s.label}</Badge>;
}

// ── Enhancement types ─────────────────────────────────────────────────────────
type PipelineRun = {
  id: string; trigger_type: string; layer: string; status: string;
  source_name: string | null; tables_synced: number; rows_ingested: number;
  rows_quarantined: number; duration_ms: number | null; error_message: string | null;
  started_at: string; completed_at: string | null;
};
type SilverRule = {
  id: string; source_bronze_table: string; destination_silver_table: string;
  rules: Array<{ rule_type: string; column: string; description?: string }>;
  rule_count: number;
  generated_by: string; status: string; updated_at: string;
};
type GoldDefinition = {
  id: string; gold_table: string; gold_type: string; description: string;
  source_silver_tables: string[]; status: string; last_refreshed_at: string | null;
};
type MedallionStatus = {
  silverRules: SilverRule[];
  goldDefinitions: GoldDefinition[];
  recentRuns: PipelineRun[];
};
type QualityRule = {
  id: string; rule_name: string; table_pattern: string; rule_type: string;
  field_name: string; min_value: string | null; max_value: string | null;
  is_enabled: boolean; created_at: string;
};
type Watermark = {
  id: string; source_table: string; watermark_column: string; last_value: string | null;
  rows_at_last_sync: number; updated_at: string;
};
type QuarantineSummary = {
  destination_table: string; rule_name: string; rule_type: string;
  total_violations: number; last_quarantined: string;
};

function runStatusBadge(status: string) {
  if (status === "completed") return <Badge variant="default" className="text-[9px] bg-green-600 hover:bg-green-600">Completed</Badge>;
  if (status === "running") return <Badge variant="secondary" className="text-[9px]">Running…</Badge>;
  if (status === "partial") return <Badge variant="outline" className="text-[9px] border-yellow-500 text-yellow-600">Partial</Badge>;
  if (status === "failed") return <Badge variant="destructive" className="text-[9px]">Failed</Badge>;
  return <Badge variant="outline" className="text-[9px]">{status}</Badge>;
}

function fmtDur(ms: number | null) {
  if (!ms) return "–";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
}

function nextRunCountdown(nextRunAt: string | null) {
  if (!nextRunAt) return "–";
  const diff = new Date(nextRunAt).getTime() - Date.now();
  if (diff <= 0) return "Overdue";
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return "<1m";
}

// ── Pipeline Dashboard ────────────────────────────────────────────────────────
function LakePipelineDashboard({ lake }: { lake: DataLake }) {
  const { toast } = useToast();
  const [tab, setTab] = useState<"pipeline" | "quality" | "schedule" | "data">("pipeline");
  const isActive = lake.status === "syncing" || lake.status === "constructing";

  const { data: runs = [], refetch: refetchRuns } = useQuery<PipelineRun[]>({
    queryKey: ["/api/data-lakes", lake.id, "pipeline-runs"],
    queryFn: async () => {
      const r = await fetch(`/api/data-lakes/${lake.id}/pipeline-runs`, { credentials: "include" });
      return r.json();
    },
    refetchInterval: isActive ? 4000 : false,
    staleTime: 0,
  });

  const { data: medallion, refetch: refetchMedallion } = useQuery<MedallionStatus>({
    queryKey: ["/api/data-lakes", lake.id, "medallion-status"],
    queryFn: async () => {
      const r = await fetch(`/api/data-lakes/${lake.id}/medallion-status`, { credentials: "include" });
      return r.json();
    },
    refetchInterval: isActive ? 5000 : false,
    staleTime: 0,
  });

  useEffect(() => { if (!isActive) refetchMedallion(); }, [lake.status]);

  const { data: qualityRules = [], refetch: refetchRules } = useQuery<QualityRule[]>({
    queryKey: ["/api/data-lakes", lake.id, "quality-rules"],
    queryFn: async () => {
      const r = await fetch(`/api/data-lakes/${lake.id}/quality-rules`, { credentials: "include" });
      return r.json();
    },
    staleTime: 0,
  });

  const { data: watermarks = [] } = useQuery<Watermark[]>({
    queryKey: ["/api/data-lakes", lake.id, "watermarks"],
    queryFn: async () => {
      const r = await fetch(`/api/data-lakes/${lake.id}/watermarks`, { credentials: "include" });
      return r.json();
    },
    staleTime: 0,
  });

  const { data: quarantine = [] } = useQuery<QuarantineSummary[]>({
    queryKey: ["/api/data-lakes", lake.id, "quarantine-summary"],
    queryFn: async () => {
      const r = await fetch(`/api/data-lakes/${lake.id}/quarantine-summary`, { credentials: "include" });
      return r.json();
    },
    staleTime: 0,
  });

  const { data: schedules = [] } = useQuery<DataLakeSyncSchedule[]>({
    queryKey: ["/api/data-lakes", lake.id, "sync-schedules"],
    queryFn: async () => {
      const r = await fetch(`/api/data-lakes/${lake.id}/sync-schedules`, { credentials: "include" });
      return r.json();
    },
  });

  useEffect(() => { if (!isActive) refetchRuns(); }, [lake.status]);

  const lastRun = runs[0] ?? null;
  const activeSchedule = schedules.find(s => s.isActive) ?? null;
  const totalQuarantined = quarantine.reduce((s, q) => s + Number(q.total_violations), 0);

  const TabBtn = ({ id, icon, label, count }: { id: typeof tab; icon: any; label: string; count?: number }) => (
    <button onClick={() => setTab(id)} data-testid={`btn-tab-${id}-${lake.id}`}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
        tab === id ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
      }`}>
      {icon}
      {label}
      {(count ?? 0) > 0 && <Badge variant="secondary" className="text-[9px] py-0 px-1 h-3.5 ml-0.5">{count}</Badge>}
    </button>
  );

  return (
    <div className="border-t mt-3 pt-3 space-y-3">
      {/* Deploy result inline banner */}
      {lastRun && (
        <div className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-xs border ${
          lastRun.status === "completed" ? "bg-green-950/20 border-green-800/30 text-green-400" :
          lastRun.status === "failed" ? "bg-destructive/10 border-destructive/30 text-destructive" :
          lastRun.status === "partial" ? "bg-yellow-950/20 border-yellow-700/30 text-yellow-400" :
          "bg-muted/10 border-muted/30 text-muted-foreground"
        }`} data-testid={`deploy-result-${lake.id}`}>
          {lastRun.status === "completed" && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
          {lastRun.status === "failed" && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
          {lastRun.status === "running" && <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />}
          {lastRun.status === "partial" && <ShieldAlert className="w-3.5 h-3.5 shrink-0" />}
          <div className="min-w-0 flex-1">
            <span className="font-medium capitalize">{lastRun.trigger_type}</span>
            {lastRun.status === "completed" && ` — ${lastRun.tables_synced} table${lastRun.tables_synced !== 1 ? "s" : ""} synced in ${fmtDur(lastRun.duration_ms)}`}
            {lastRun.status === "partial" && ` — ${lastRun.tables_synced} tables, ${lastRun.rows_quarantined} quarantined`}
            {lastRun.status === "failed" && lastRun.error_message && (
              <span className="ml-1 truncate opacity-80">— {lastRun.error_message.slice(0, 80)}</span>
            )}
            {lastRun.status === "running" && " in progress…"}
          </div>
          <span className="text-[10px] opacity-60 shrink-0">{new Date(lastRun.started_at).toLocaleTimeString()}</span>
        </div>
      )}

      {/* Tab bar */}
      <div className="flex gap-0.5 flex-wrap">
        <TabBtn id="pipeline" icon={<BarChart2 className="w-3.5 h-3.5" />} label="Pipeline" count={runs.length} />
        <TabBtn id="quality" icon={<Shield className="w-3.5 h-3.5" />} label="Quality" count={qualityRules.length} />
        <TabBtn id="schedule" icon={<CalendarClock className="w-3.5 h-3.5" />} label="Schedule" count={schedules.length} />
        {lake.status === "active" && (
          <TabBtn id="data" icon={<Table2 className="w-3.5 h-3.5" />} label="Data" />
        )}
      </div>

      {/* ── Pipeline Tab ──────────────────────────────────────────────────────── */}
      {tab === "pipeline" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border bg-muted/5 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">Last Run</div>
              {lastRun ? (
                <>
                  <div className="mt-0.5">{runStatusBadge(lastRun.status)}</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">{new Date(lastRun.started_at).toLocaleString()}</div>
                </>
              ) : <div className="text-xs text-muted-foreground mt-0.5">No runs yet</div>}
            </div>
            <div className="rounded-lg border bg-muted/5 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">Tables Synced</div>
              <div className="text-sm font-semibold mt-0.5">{lastRun?.tables_synced ?? "–"}</div>
              <div className="text-[10px] text-muted-foreground">{fmtDur(lastRun?.duration_ms ?? null)}</div>
            </div>
            <div className="rounded-lg border bg-muted/5 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">Quarantined</div>
              <div className={`text-sm font-semibold mt-0.5 ${totalQuarantined > 0 ? "text-yellow-500" : ""}`}>{totalQuarantined}</div>
              <div className="text-[10px] text-muted-foreground">rule violations</div>
            </div>
            <div className="rounded-lg border bg-muted/5 px-3 py-2">
              <div className="text-[10px] text-muted-foreground">Next Run</div>
              <div className="text-sm font-semibold mt-0.5">{activeSchedule ? nextRunCountdown((activeSchedule as any).nextRunAt) : "–"}</div>
              <div className="text-[10px] text-muted-foreground capitalize">{activeSchedule ? activeSchedule.frequency : "No schedule"}</div>
            </div>
          </div>

          {/* Medallion architecture status */}
          <div className="rounded-lg border bg-muted/5 p-3 space-y-2">
            <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Medallion Architecture</div>
            {/* Bronze */}
            <div className="flex items-start gap-2">
              <span className="mt-0.5 px-1.5 py-0.5 rounded bg-amber-950/50 border border-amber-700/40 text-amber-400 font-mono font-medium text-[10px] shrink-0">Bronze</span>
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-muted-foreground">Raw source data — copied as-is with column aliasing</div>
                {lake.tableMapping && Array.isArray((lake as any).tableMapping) && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {[...new Set(((lake as any).tableMapping as Array<{destinationTable: string}>).map(m => m.destinationTable))].map(t => (
                      <span key={t} className="font-mono text-[9px] px-1 py-0.5 rounded bg-amber-950/30 text-amber-400 border border-amber-800/30">{t}</span>
                    ))}
                  </div>
                )}
              </div>
              <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0 mt-0.5" />
            </div>

            <div className="border-l-2 border-muted/30 ml-3 pl-2">
              <span className="text-[9px] text-muted-foreground">Auto-transforms after every sync ↓</span>
            </div>

            {/* Silver */}
            <div className="flex items-start gap-2">
              <span className="mt-0.5 px-1.5 py-0.5 rounded bg-slate-800/60 border border-slate-600/40 text-slate-300 font-mono font-medium text-[10px] shrink-0">Silver</span>
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-muted-foreground">
                  {medallion?.silverRules?.length
                    ? `${medallion.silverRules.length} table(s) — AI-generated cleaning rules`
                    : "Cleaning rules generated on first sync"}
                </div>
                {(medallion?.silverRules?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {medallion!.silverRules.map(sr => (
                      <span key={sr.source_bronze_table} className="font-mono text-[9px] px-1 py-0.5 rounded bg-slate-800/40 text-slate-300 border border-slate-600/30" title={`${sr.rule_count ?? sr.rules?.length ?? 0} rules`}>
                        {sr.destination_silver_table} ({sr.rule_count ?? sr.rules?.length ?? 0} rules)
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {(medallion?.silverRules?.length ?? 0) > 0
                ? <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0 mt-0.5" />
                : <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />}
            </div>

            <div className="border-l-2 border-muted/30 ml-3 pl-2">
              <span className="text-[9px] text-muted-foreground">Joins + aggregations ↓</span>
            </div>

            {/* Gold */}
            <div className="flex items-start gap-2">
              <span className="mt-0.5 px-1.5 py-0.5 rounded bg-yellow-950/50 border border-yellow-700/40 text-yellow-400 font-mono font-medium text-[10px] shrink-0">Gold</span>
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-muted-foreground">
                  {medallion?.goldDefinitions?.length
                    ? `${medallion.goldDefinitions.length} output(s) — business-ready views & tables`
                    : "Gold outputs generated on first sync"}
                </div>
                {(medallion?.goldDefinitions?.length ?? 0) > 0 && (
                  <div className="space-y-1 mt-1">
                    {medallion!.goldDefinitions.map(gd => (
                      <div key={gd.id} className="flex items-center gap-1.5">
                        <span className="font-mono text-[9px] px-1 py-0.5 rounded bg-yellow-950/30 text-yellow-400 border border-yellow-800/30">{gd.gold_table}</span>
                        <span className="text-[9px] text-muted-foreground capitalize">{gd.gold_type}</span>
                        {gd.last_refreshed_at && (
                          <span className="text-[9px] text-muted-foreground">· {new Date(gd.last_refreshed_at).toLocaleTimeString()}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {(medallion?.goldDefinitions?.length ?? 0) > 0
                ? <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0 mt-0.5" />
                : <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />}
            </div>
          </div>

          {/* Recent runs */}
          {runs.length > 0 ? (
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Recent Runs</div>
              {runs.slice(0, 8).map(run => (
                <div key={run.id} className="flex items-center justify-between rounded border px-2.5 py-2 gap-2 text-xs" data-testid={`row-run-${run.id}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    {runStatusBadge(run.status)}
                    <span className="text-muted-foreground capitalize">{run.trigger_type}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-[10px] text-muted-foreground">
                    <span className="hidden sm:inline">{new Date(run.started_at).toLocaleString()}</span>
                    <span>{run.tables_synced} tbl</span>
                    {run.rows_quarantined > 0 && <span className="text-yellow-500">{run.rows_quarantined} quar.</span>}
                    <span>{fmtDur(run.duration_ms)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground text-center py-4 border rounded-md">
              No pipeline runs yet. Deploy the lake or trigger a sync to see run history.
            </div>
          )}

          {/* Watermarks */}
          {watermarks.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Incremental Watermarks</div>
              <div className="rounded border divide-y">
                {watermarks.slice(0, 6).map(wm => (
                  <div key={wm.id} className="flex items-center justify-between px-2.5 py-1.5 text-[10px]">
                    <span className="font-mono text-muted-foreground truncate mr-2">{wm.source_table}</span>
                    <div className="text-right shrink-0">
                      <div className="text-foreground">{wm.last_value ? new Date(wm.last_value).toLocaleString() : "–"}</div>
                      <div className="text-muted-foreground">{wm.rows_at_last_sync} rows synced</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Quality Tab ───────────────────────────────────────────────────────── */}
      {tab === "quality" && (
        <QualityTabContent lake={lake} rules={qualityRules} quarantine={quarantine} onRuleChange={refetchRules} />
      )}

      {/* ── Schedule Tab ──────────────────────────────────────────────────────── */}
      {tab === "schedule" && (
        <ScheduleTabContent lake={lake} schedules={schedules} />
      )}
    </div>
  );
}

// ── Quality Rules Tab ─────────────────────────────────────────────────────────
function QualityTabContent({
  lake, rules, quarantine, onRuleChange,
}: { lake: DataLake; rules: QualityRule[]; quarantine: QuarantineSummary[]; onRuleChange: () => void }) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    ruleName: "", tablePattern: "*", ruleType: "not_null", fieldName: "", minValue: "", maxValue: "",
  });

  const createMutation = useMutation({
    mutationFn: async (d: typeof form) => {
      const r = await apiRequest("POST", `/api/data-lakes/${lake.id}/quality-rules`, {
        ruleName: d.ruleName, tablePattern: d.tablePattern, ruleType: d.ruleType,
        fieldName: d.fieldName, minValue: d.minValue || undefined, maxValue: d.maxValue || undefined,
      });
      return r.json();
    },
    onSuccess: () => {
      onRuleChange();
      setForm({ ruleName: "", tablePattern: "*", ruleType: "not_null", fieldName: "", minValue: "", maxValue: "" });
      toast({ title: "Quality rule added" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, isEnabled }: { id: string; isEnabled: boolean }) => {
      const r = await apiRequest("PUT", `/api/data-lakes/${lake.id}/quality-rules/${id}`, { isEnabled });
      return r.json();
    },
    onSuccess: () => onRuleChange(),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/data-lakes/${lake.id}/quality-rules/${id}`); },
    onSuccess: () => { onRuleChange(); toast({ title: "Rule deleted" }); },
  });

  return (
    <div className="space-y-3">
      {quarantine.length > 0 && (
        <div className="rounded-lg border border-yellow-600/30 bg-yellow-950/20 p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-yellow-500">
            <ShieldAlert className="w-3.5 h-3.5" /> Quarantine Summary
          </div>
          {quarantine.map((q, i) => (
            <div key={i} className="flex items-center justify-between text-[10px]">
              <span className="font-mono text-muted-foreground truncate">{q.destination_table}</span>
              <span className="text-yellow-500 font-medium shrink-0 ml-2">{q.total_violations} {q.rule_type} violations</span>
            </div>
          ))}
        </div>
      )}

      {rules.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Rules ({rules.length})</div>
          {rules.map(rule => (
            <div key={rule.id} className="flex items-center justify-between rounded border px-2.5 py-2 gap-2" data-testid={`row-rule-${rule.id}`}>
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">{rule.rule_name}</div>
                <div className="text-[10px] text-muted-foreground">
                  {rule.rule_type === "not_null" && `NOT NULL on ${rule.field_name}`}
                  {rule.rule_type === "range" && `${rule.field_name}: [${rule.min_value ?? "–"}, ${rule.max_value ?? "–"}]`}
                  {rule.rule_type === "no_duplicates" && `No duplicates on ${rule.field_name}`}
                  {rule.table_pattern !== "*" && ` · table: ${rule.table_pattern}`}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Switch checked={rule.is_enabled}
                  onCheckedChange={v => toggleMutation.mutate({ id: rule.id, isEnabled: v })}
                  data-testid={`switch-rule-${rule.id}`} />
                <button onClick={() => deleteMutation.mutate(rule.id)}
                  className="text-muted-foreground hover:text-destructive" data-testid={`btn-del-rule-${rule.id}`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-lg border bg-muted/10 p-3 space-y-2.5">
        <div className="text-xs font-medium">Add Quality Rule</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Rule Name</Label>
            <Input className="h-8 text-xs" placeholder="Employee ID not null" value={form.ruleName}
              onChange={e => setForm(p => ({ ...p, ruleName: e.target.value }))} data-testid={`input-rule-name-${lake.id}`} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Check Type</Label>
            <Select value={form.ruleType} onValueChange={v => setForm(p => ({ ...p, ruleType: v }))}>
              <SelectTrigger className="h-8 text-xs" data-testid={`select-rule-type-${lake.id}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="not_null">Not Null</SelectItem>
                <SelectItem value="range">Numeric Range</SelectItem>
                <SelectItem value="no_duplicates">No Duplicates</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Field Name</Label>
            <Input className="h-8 text-xs" placeholder="employee_id" value={form.fieldName}
              onChange={e => setForm(p => ({ ...p, fieldName: e.target.value }))} data-testid={`input-field-name-${lake.id}`} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Table Pattern</Label>
            <Input className="h-8 text-xs" placeholder="* (all tables)" value={form.tablePattern}
              onChange={e => setForm(p => ({ ...p, tablePattern: e.target.value }))} data-testid={`input-table-pattern-${lake.id}`} />
          </div>
          {form.ruleType === "range" && (
            <>
              <div className="space-y-1">
                <Label className="text-xs">Min Value</Label>
                <Input className="h-8 text-xs" type="number" placeholder="0" value={form.minValue}
                  onChange={e => setForm(p => ({ ...p, minValue: e.target.value }))} data-testid={`input-min-${lake.id}`} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Max Value</Label>
                <Input className="h-8 text-xs" type="number" placeholder="999999" value={form.maxValue}
                  onChange={e => setForm(p => ({ ...p, maxValue: e.target.value }))} data-testid={`input-max-${lake.id}`} />
              </div>
            </>
          )}
        </div>
        <Button size="sm" className="h-7 text-xs w-full" onClick={() => createMutation.mutate(form)}
          disabled={!form.ruleName || !form.fieldName || createMutation.isPending}
          data-testid={`btn-add-rule-${lake.id}`}>
          {createMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Plus className="w-3 h-3 mr-1" />}
          Add Rule
        </Button>
      </div>
    </div>
  );
}

// ── Schedule Tab ──────────────────────────────────────────────────────────────
function ScheduleTabContent({ lake, schedules }: { lake: DataLake; schedules: DataLakeSyncSchedule[] }) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    frequency: "daily", syncMode: "incremental", isActive: false, startTime: "00:00", startDate: "",
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const r = await apiRequest("POST", `/api/data-lakes/${lake.id}/sync-schedules`, data);
      return r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-lakes", lake.id, "sync-schedules"] });
      toast({ title: "Schedule created" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ scheduleId, isActive }: { scheduleId: string; isActive: boolean }) => {
      const r = await apiRequest("PUT", `/api/data-lakes/${lake.id}/sync-schedules/${scheduleId}`, { isActive });
      return r.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/data-lakes", lake.id, "sync-schedules"] }),
  });

  const isHourly = form.frequency === "hourly";
  const needsDateTime = ["daily", "weekly", "monthly"].includes(form.frequency);

  return (
    <div className="space-y-3">
      <div className="rounded-lg border bg-muted/10 p-3 space-y-3">
        <div className="text-xs font-medium">New Schedule</div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Frequency</Label>
            <Select value={form.frequency} onValueChange={v => setForm(p => ({ ...p, frequency: v, startDate: "" }))}>
              <SelectTrigger className="h-8 text-xs" data-testid={`select-freq-${lake.id}`}><SelectValue /></SelectTrigger>
              <SelectContent>{FREQ_OPTIONS.map(f => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Mode</Label>
            <Select value={form.syncMode} onValueChange={v => setForm(p => ({ ...p, syncMode: v }))}>
              <SelectTrigger className="h-8 text-xs" data-testid={`select-mode-${lake.id}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="incremental">Incremental</SelectItem>
                <SelectItem value="full">Full Replace</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {isHourly && (
          <div className="space-y-1">
            <Label className="text-xs">Start Time</Label>
            <Input type="time" className="h-8 text-xs" value={form.startTime}
              onChange={e => setForm(p => ({ ...p, startTime: e.target.value }))} data-testid={`input-start-time-${lake.id}`} />
          </div>
        )}
        {needsDateTime && (
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">{form.frequency === "daily" ? "Start Date" : "First Run Date"}</Label>
              <Input type="date" className="h-8 text-xs" value={form.startDate}
                onChange={e => setForm(p => ({ ...p, startDate: e.target.value }))} data-testid={`input-start-date-${lake.id}`} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Start Time</Label>
              <Input type="time" className="h-8 text-xs" value={form.startTime}
                onChange={e => setForm(p => ({ ...p, startTime: e.target.value }))} data-testid={`input-start-time-${lake.id}`} />
            </div>
          </div>
        )}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Switch id={`sched-active-${lake.id}`} checked={form.isActive}
              onCheckedChange={v => setForm(p => ({ ...p, isActive: v }))} data-testid={`switch-sched-active-${lake.id}`} />
            <Label htmlFor={`sched-active-${lake.id}`} className="text-xs cursor-pointer">Activate immediately</Label>
          </div>
          <Button size="sm" className="h-7 text-xs" onClick={() => createMutation.mutate(form)}
            disabled={createMutation.isPending} data-testid={`btn-create-sched-${lake.id}`}>
            {createMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Plus className="w-3 h-3 mr-1" />}
            Add
          </Button>
        </div>
      </div>
      {schedules.length > 0 && (
        <div className="space-y-1.5">
          {schedules.map(sch => (
            <div key={sch.id} className="flex items-center justify-between rounded-md border px-3 py-2" data-testid={`row-sch-${sch.id}`}>
              <div>
                <span className="text-xs font-medium capitalize">{sch.frequency}</span>
                <span className="text-xs text-muted-foreground"> · {sch.syncMode}</span>
                {(sch as any).startTime && <span className="text-xs text-muted-foreground"> · {(sch as any).startTime}</span>}
                {sch.lastRunAt && (
                  <div className="text-[10px] text-muted-foreground">Last: {new Date(sch.lastRunAt).toLocaleString()} · {sch.lastRunStatus}</div>
                )}
              </div>
              <Switch checked={sch.isActive}
                onCheckedChange={v => toggleMutation.mutate({ scheduleId: sch.id, isActive: v })}
                data-testid={`switch-toggle-sch-${sch.id}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Edit Lake Dialog ────────────────────────────────────────────────────────
function EditLakeDialog({ lake, semanticLayers, open, onClose, onSaved }: {
  lake: DataLake; semanticLayers: any[]; open: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { toast } = useToast();
  const destCfg = (lake.destinationConfig ?? {}) as Record<string, any>;
  const [form, setForm] = useState({
    name: lake.name,
    description: lake.description ?? "",
    constructionPrompt: lake.constructionPrompt ?? "",
    semanticLayerIds: (((lake as any).semanticLayerIds as string[] | null) ?? []).filter(Boolean),
    destinationDbType: lake.destinationDbType ?? "postgresql",
    host: destCfg.host ?? "",
    port: destCfg.port ?? "5432",
    database: destCfg.database ?? "",
    user: destCfg.user ?? "",
    password: destCfg.password ?? "",
  });
  const [showPwd, setShowPwd] = useState(false);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("PUT", `/api/data-lakes/${lake.id}`, {
        name: form.name,
        description: form.description,
        constructionPrompt: form.constructionPrompt,
        semanticLayerIds: form.semanticLayerIds,
        destinationDbType: form.destinationDbType,
        destinationConfig: { host: form.host, port: form.port, database: form.database, user: form.user, password: form.password },
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.message); }
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Data Lake updated" });
      onSaved();
      onClose();
    },
    onError: (e: any) => toast({ title: "Failed to save", description: e.message, variant: "destructive" }),
  });

  const toggleLayer = (id: string) =>
    setForm(p => ({
      ...p,
      semanticLayerIds: p.semanticLayerIds.includes(id)
        ? p.semanticLayerIds.filter(l => l !== id)
        : [...p.semanticLayerIds, id],
    }));

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="w-4 h-4 text-primary" />Edit Data Lake
          </DialogTitle>
          <DialogDescription>Update the lake details, semantic layer sources, destination, and AI prompt.</DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[70vh] pr-1">
          <div className="space-y-4 p-0.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Lake Name <span className="text-destructive">*</span></Label>
              <Input className="h-8 text-sm" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} data-testid="input-edit-lake-name" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Description</Label>
              <Input className="h-8 text-sm" value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} data-testid="input-edit-lake-desc" />
            </div>

            <Separator />
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />Semantic Layers
            </div>
            <div className="text-[10px] text-muted-foreground -mt-2">Select one or more semantic layers to feed this lake</div>
            <div className="rounded-lg border divide-y max-h-48 overflow-y-auto">
              {semanticLayers.length === 0 ? (
                <div className="p-3 text-xs text-muted-foreground text-center">No semantic layers available. Create a semantic layer in Data Repository first.</div>
              ) : semanticLayers.map((layer: any) => (
                <label key={layer.id} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-muted/30 transition-colors" data-testid={`check-layer-${layer.id}`}>
                  <Checkbox checked={form.semanticLayerIds.includes(layer.id)} onCheckedChange={() => toggleLayer(layer.id)} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate">{layer.name}</div>
                    <div className="text-[10px] text-muted-foreground">{layer.repoName} · {layer.dbType}</div>
                  </div>
                  <Badge variant="outline" className="text-[9px] py-0 px-1.5 shrink-0">{layer.status ?? "draft"}</Badge>
                </label>
              ))}
            </div>
            {form.semanticLayerIds.length > 0 && (
              <div className="text-[10px] text-primary font-medium">{form.semanticLayerIds.length} semantic layer{form.semanticLayerIds.length !== 1 ? "s" : ""} selected</div>
            )}

            <Separator />
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Destination</div>
            <div className="space-y-2">
              <div className="space-y-1">
                <Label className="text-xs">Type</Label>
                <Select value={form.destinationDbType} onValueChange={v => setForm(p => ({ ...p, destinationDbType: v }))}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>{DB_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Host</Label>
                  <Input className="h-8 text-sm" value={form.host} onChange={e => setForm(p => ({ ...p, host: e.target.value }))} placeholder="db.example.com" data-testid="input-edit-host" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Port</Label>
                  <Input className="h-8 text-sm" value={form.port} onChange={e => setForm(p => ({ ...p, port: e.target.value }))} placeholder="5432" data-testid="input-edit-port" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Database</Label>
                  <Input className="h-8 text-sm" value={form.database} onChange={e => setForm(p => ({ ...p, database: e.target.value }))} placeholder="analytics_lake" data-testid="input-edit-database" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Username</Label>
                  <Input className="h-8 text-sm" value={form.user} onChange={e => setForm(p => ({ ...p, user: e.target.value }))} placeholder="postgres" data-testid="input-edit-user" />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Password</Label>
                <div className="relative">
                  <Input className="h-8 text-sm" type={showPwd ? "text" : "password"} value={form.password}
                    onChange={e => setForm(p => ({ ...p, password: e.target.value }))} placeholder="••••••" data-testid="input-edit-password" />
                  <button type="button" className="absolute right-2 top-1.5 text-muted-foreground" onClick={() => setShowPwd(v => !v)}>
                    {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <Separator />
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" />AI Construction Prompt
            </div>
            <Textarea
              className="text-sm min-h-[90px]"
              value={form.constructionPrompt}
              onChange={e => setForm(p => ({ ...p, constructionPrompt: e.target.value }))}
              placeholder="Describe the analytics focus for this lake…"
              data-testid="textarea-edit-prompt"
            />
          </div>
        </ScrollArea>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || !form.name || form.semanticLayerIds.length === 0} data-testid="btn-save-lake">
            {saveMutation.isPending ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />Saving…</> : <><Check className="w-3.5 h-3.5 mr-1.5" />Save Changes</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Lake Card ──────────────────────────────────────────────────────────────
function LakeCard({ lake, repos, semanticLayers, onRefresh }: { lake: DataLake; repos: DataRepository[]; semanticLayers: any[]; onRefresh: () => void }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [ddlOpen, setDdlOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [validationErrors, setValidationErrors] = useState<{ errors: string[]; warnings: string[] } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const prevStatusRef = useRef<string>(lake.status ?? "");

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("DELETE", `/api/data-lakes/${lake.id}`);
      if (!r.ok) { const e = await r.json(); throw new Error(e.message); }
    },
    onSuccess: () => {
      toast({ title: "Data Lake deleted" });
      queryClient.removeQueries({ queryKey: ["/api/data-lakes"] });
      onRefresh();
    },
    onError: (e: any) => toast({ title: "Failed to delete", description: e.message, variant: "destructive" }),
  });

  const lakeSemanticLayerIds: string[] = (((lake as any).semanticLayerIds as string[] | null) ?? []).filter(Boolean);
  const sourceLabels = lakeSemanticLayerIds.length > 0
    ? lakeSemanticLayerIds.map(id => semanticLayers.find((l: any) => l.id === id)?.name ?? id)
    : (((lake as any).repositoryIds as string[] | null) ?? [lake.repositoryId]).map((id: string) => repos.find(r => r.id === id)?.name ?? id);
  const sourceIcon = lakeSemanticLayerIds.length > 0 ? Layers : Database;

  // Watch for status leaving "constructing" or "syncing" → show final toast and stop polling
  useEffect(() => {
    const prev = prevStatusRef.current;
    const curr = lake.status ?? "";
    if ((prev === "constructing" || prev === "syncing") && curr !== prev) {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      if (curr === "active") {
        toast({ title: prev === "constructing" ? "Deploy complete" : "Sync complete", description: "Data lake is now active." });
      } else if (curr === "error") {
        toast({ title: prev === "constructing" ? "Deploy failed" : "Sync failed", description: (lake as any).errorMessage || "Check lake details.", variant: "destructive" });
      }
    }
    prevStatusRef.current = curr;
  }, [lake.status]);

  // Cleanup on unmount
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  function startPolling() {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(() => { onRefresh(); }, 4000);
  }

  const syncNowMutation = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", `/api/data-lakes/${lake.id}/sync-now`, {});
      if (!r.ok) { const e = await r.json(); throw new Error(e.message); }
      return r.json();
    },
    onSuccess: () => {
      onRefresh();
      toast({ title: "Sync started", description: "Pulling latest data from source — status will update automatically." });
      startPolling();
    },
    onError: (e: any) => toast({ title: "Sync failed", description: e.message, variant: "destructive" }),
  });

  const generateDDLMutation = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", `/api/data-lakes/${lake.id}/generate-ddl`, {});
      const data = await r.json();
      return data;
    },
    onSuccess: (data) => {
      onRefresh();
      toast({ title: "DDL generated", description: `Script ready — ${data?.ddl?.split("\n")?.length ?? 0} lines. Review and deploy.` });
    },
    onError: (e: any) => toast({ title: "DDL generation failed", description: e.message, variant: "destructive" }),
  });

  const deployMutation = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", `/api/data-lakes/${lake.id}/construct`, {});
      const data = await r.json();
      // Treat validation failures as a thrown error so we can inspect the payload
      if (!r.ok) throw Object.assign(new Error(data?.message || "Deploy failed"), { payload: data });
      return data;
    },
    onSuccess: (data) => {
      setValidationErrors(null);
      onRefresh();
      if (data?.async) {
        toast({ title: "Deploy started", description: "Deploying in the background — status will update automatically." });
        startPolling();
      } else {
        toast({ title: "Data Lake deployed", description: "Tables created on destination." });
      }
    },
    onError: (e: any) => {
      const payload = (e as any).payload;
      if (payload?.validationFailed) {
        setValidationErrors({ errors: payload.errors ?? [], warnings: payload.warnings ?? [] });
        toast({ title: "DDL validation failed", description: "The script has compatibility issues — see details on the card.", variant: "destructive" });
      } else {
        setValidationErrors(null);
        toast({ title: "Deployment failed", description: e.message, variant: "destructive" });
      }
    },
  });

  const copyDDL = () => {
    if (lake.ddlScript) {
      navigator.clipboard.writeText(lake.ddlScript);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <TooltipProvider>
      <Card data-testid={`card-lake-${lake.id}`}>
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Layers className="w-4 h-4 text-primary shrink-0" />
                <CardTitle className="text-sm">{lake.name}</CardTitle>
                {statusBadge(lake.status)}
              </div>
              {lake.description && (
                <CardDescription className="text-xs mt-1">{lake.description}</CardDescription>
              )}
              <div className="flex flex-wrap gap-1 mt-2">
                {sourceLabels.map((n: string) => (
                  <Badge key={n} variant="outline" className="text-[10px] py-0 px-1.5 h-4 gap-1">
                    {sourceIcon === Layers
                      ? <Layers className="w-2.5 h-2.5" />
                      : <Database className="w-2.5 h-2.5" />}
                    {n}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Edit button */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0"
                    onClick={() => setEditOpen(true)} data-testid={`btn-edit-lake-${lake.id}`}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">Edit lake details</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => setDeleteOpen(true)} data-testid={`btn-delete-lake-${lake.id}`}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">Delete data lake</TooltipContent>
              </Tooltip>

              {/* Generate DDL (no DDL yet) or Regenerate DDL (DDL exists) */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant={lake.ddlScript ? "ghost" : "outline"}
                    className={lake.ddlScript ? "h-7 w-7 p-0" : "h-7 text-xs"}
                    onClick={() => generateDDLMutation.mutate()}
                    disabled={generateDDLMutation.isPending}
                    data-testid={`btn-gen-ddl-${lake.id}`}
                  >
                    {generateDDLMutation.isPending
                      ? <Loader2 className="w-3 h-3 animate-spin" />
                      : <RefreshCw className="w-3 h-3" />}
                    {!lake.ddlScript && <span className="ml-1">Generate DDL</span>}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-[240px] text-xs leading-relaxed">
                  <p className="font-medium mb-0.5">{lake.ddlScript ? "Regenerate DDL" : "Generate DDL"}</p>
                  <p>
                    {lake.ddlScript
                      ? "Re-run the AI to produce a fresh DDL script based on the current prompt and source schemas. This will replace the existing script."
                      : "AI reads your source schemas and produces the SQL Data Definition Language (CREATE TABLE, indexes, partitions) needed to build this lake on your destination database. Review the output before deploying."}
                  </p>
                </TooltipContent>
              </Tooltip>

              {lake.status === "active" && (() => {
                const isSyncBusy = syncNowMutation.isPending || lake.status === "syncing";
                return (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button size="sm" className="h-7 text-xs"
                        onClick={() => syncNowMutation.mutate()}
                        disabled={isSyncBusy}
                        data-testid={`btn-sync-now-${lake.id}`}
                      >
                        {isSyncBusy
                          ? <Loader2 className="w-3 h-3 animate-spin mr-1" />
                          : <Zap className="w-3 h-3 mr-1" />}
                        {isSyncBusy ? "Syncing…" : "Sync Now"}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[220px] text-xs leading-relaxed">
                      <p className="font-medium mb-0.5">Sync Now</p>
                      <p>Pull the latest data from your source into the bronze layer, then auto-apply silver and gold transforms.</p>
                    </TooltipContent>
                  </Tooltip>
                );
              })()}
              {lake.ddlScript && lake.status !== "active" && (() => {
                const directDeploy = ["postgresql", "postgres", "mssql", "sqlserver", "sql_server", "mongodb"].includes((lake.destinationDbType || "postgresql").toLowerCase());
                const isDeployBusy = deployMutation.isPending
                  || generateDDLMutation.isPending
                  || lake.status === "generating"
                  || lake.status === "constructing"
                  || lake.status === "syncing";
                if (directDeploy) {
                  return (
                    <Button size="sm" className="h-7 text-xs"
                      onClick={() => deployMutation.mutate()}
                      disabled={isDeployBusy}
                      data-testid={`btn-deploy-${lake.id}`}
                    >
                      {isDeployBusy ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Play className="w-3 h-3 mr-1" />}
                      {lake.status === "constructing" ? "Deploying…" : lake.status === "syncing" ? "Syncing…" : generateDDLMutation.isPending ? "Generating…" : "Deploy"}
                    </Button>
                  );
                }
                return (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge variant="outline" className="h-7 px-2 text-[10px] text-muted-foreground cursor-default select-none flex items-center gap-1">
                        <Copy className="w-3 h-3" /> Copy &amp; Run Manually
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[260px] text-xs leading-relaxed">
                      <p className="font-medium mb-0.5">Manual deployment required</p>
                      <p>{lake.destinationDbType === "mongodb" ? "MongoDB is schema-less — adapt the DDL to your collection structure and insert it via your MongoDB client." : "Direct deployment is not supported for this database type. Copy the DDL script and run it in your destination database client."}</p>
                    </TooltipContent>
                  </Tooltip>
                );
              })()}
              {lake.ddlScript && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0"
                      onClick={() => setDdlOpen(v => !v)} data-testid={`btn-ddl-toggle-${lake.id}`}>
                      {ddlOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">{ddlOpen ? "Hide DDL script" : "View DDL script"}</TooltipContent>
                </Tooltip>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pb-3 space-y-2">
          {lake.constructionPrompt && (
            <div className="text-xs text-muted-foreground bg-muted/30 rounded px-2.5 py-1.5 flex items-start gap-1.5">
              <Sparkles className="w-3 h-3 shrink-0 mt-0.5 text-primary" />
              <span className="italic">{lake.constructionPrompt}</span>
            </div>
          )}
          {lake.ddlScript && ddlOpen && (
            <div className="relative">
              <pre className="text-xs bg-muted/50 rounded-lg p-3 overflow-x-auto max-h-48 font-mono whitespace-pre-wrap border">
                {lake.ddlScript}
              </pre>
              <button className="absolute top-2 right-2 p-1 rounded bg-background border"
                onClick={copyDDL} data-testid={`btn-copy-ddl-${lake.id}`}>
                {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5 text-muted-foreground" />}
              </button>
            </div>
          )}
          {/* ── DDL validation error panel ─────────────────────────────────── */}
          {validationErrors && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 space-y-2" data-testid={`validation-errors-${lake.id}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-destructive">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  DDL Validation Failed — {validationErrors.errors.length} issue{validationErrors.errors.length !== 1 ? "s" : ""} found
                </div>
                <button onClick={() => setValidationErrors(null)} className="text-muted-foreground hover:text-foreground text-[10px] underline shrink-0">
                  Dismiss
                </button>
              </div>
              <ul className="space-y-1.5 pl-5 list-disc">
                {validationErrors.errors.map((err, i) => (
                  <li key={i} className="text-[11px] text-destructive/90 leading-snug font-mono whitespace-pre-wrap">{err}</li>
                ))}
              </ul>
              {validationErrors.warnings.length > 0 && (
                <div className="space-y-1 border-t border-destructive/20 pt-2">
                  <div className="text-[10px] font-medium text-yellow-600">Warnings (non-blocking):</div>
                  <ul className="space-y-1 pl-4 list-disc">
                    {validationErrors.warnings.map((w, i) => (
                      <li key={i} className="text-[11px] text-yellow-600/90 leading-snug">{w}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="text-[10px] text-muted-foreground pt-1 border-t border-destructive/20">
                Click the <strong>wand icon</strong> to regenerate the DDL with the corrected syntax, then try Deploy again.
              </div>
            </div>
          )}

          {lake.errorMessage && (() => {
            const ipMatch = lake.errorMessage.match(/IP address '([\d.]+)'/);
            const blockedIp = ipMatch?.[1];
            return (
              <div className="text-xs text-destructive bg-destructive/10 rounded-lg px-2.5 py-2 flex flex-col gap-1.5">
                <div className="flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  {blockedIp ? (
                    <span>
                      <strong>Azure SQL firewall blocked sync.</strong> This server's outbound IP <code className="bg-destructive/20 px-1 rounded font-mono">{blockedIp}</code> is not whitelisted.
                    </span>
                  ) : (
                    <span>{lake.errorMessage}</span>
                  )}
                </div>
                {blockedIp && (
                  <div className="pl-5 space-y-0.5 text-destructive/80">
                    <div><strong>Option A:</strong> Azure Portal → SQL Server → Networking → Firewall rules → add <code className="bg-destructive/20 px-1 rounded font-mono">{blockedIp}</code></div>
                    <div><strong>Option B:</strong> In the source repository settings, enable the Local Connector and run the relay script on your machine to route queries through your network.</div>
                  </div>
                )}
              </div>
            );
          })()}
          <LakePipelineDashboard lake={lake} />
        </CardContent>
      </Card>

      <EditLakeDialog
        lake={lake}
        semanticLayers={semanticLayers}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={onRefresh}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-destructive" />Delete Data Lake
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <strong>{lake.name}</strong> including its DDL script and sync schedules. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid={`btn-delete-cancel-${lake.id}`}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              data-testid={`btn-delete-confirm-${lake.id}`}
            >
              {deleteMutation.isPending
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />Deleting…</>
                : <><Trash2 className="w-3.5 h-3.5 mr-1.5" />Delete Lake</>}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  );
}

// ── Create Dialog ───────────────────────────────────────────────────────────
function CreateLakeDialog({ open, onClose, onCreated }: {
  open: boolean; onClose: () => void; onCreated: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState({
    name: "", description: "", constructionPrompt: "",
    semanticLayerIds: [] as string[],
    destinationDbType: "postgresql",
    host: "", port: "5432", database: "", user: "", password: "", ssl: false,
  });
  const [showPwd, setShowPwd] = useState(false);
  const [step, setStep] = useState<"sources" | "config" | "prompt" | "preview">("sources");

  const { data: semanticLayers = [] } = useQuery<any[]>({
    queryKey: ["/api/semantic-layers"],
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const r = await apiRequest("POST", "/api/data-lakes", {
        name: form.name,
        description: form.description,
        constructionPrompt: form.constructionPrompt,
        semanticLayerIds: form.semanticLayerIds,
        destinationDbType: form.destinationDbType,
        destinationConfig: { host: form.host, port: form.port, database: form.database, user: form.user, password: form.password, ssl: form.ssl },
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.message); }
      return r.json();
    },
    onSuccess: () => {
      toast({ title: "Data Lake created", description: "Configure sync and generate DDL to activate it." });
      onCreated();
      onClose();
      setForm({ name: "", description: "", constructionPrompt: "", semanticLayerIds: [], destinationDbType: "postgresql", host: "", port: "5432", database: "", user: "", password: "", ssl: false });
      setStep("sources");
    },
    onError: (e: any) => toast({ title: "Failed", description: e.message, variant: "destructive" }),
  });

  const toggleLayer = (id: string) => {
    setForm(p => ({
      ...p,
      semanticLayerIds: p.semanticLayerIds.includes(id)
        ? p.semanticLayerIds.filter(l => l !== id)
        : [...p.semanticLayerIds, id],
    }));
  };

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />New Data Lake
          </DialogTitle>
          <DialogDescription>Select semantic layers as sources and define your analytics lake.</DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[65vh] pr-1">
          <div className="space-y-4 p-0.5">
            {/* Step tabs */}
            <div className="flex items-center gap-1 bg-muted/40 rounded-lg p-1">
              {(["sources", "config", "prompt", "preview"] as const).map((s, i) => {
                const labels = ["Sources", "Destination", "AI Prompt", "Preview"];
                const past = ["sources", "config", "prompt", "preview"].indexOf(step) > i;
                return (
                  <button key={s} onClick={() => setStep(s)}
                    className={`flex-1 text-xs py-1.5 rounded-md font-medium transition-colors flex items-center justify-center gap-1
                      ${step === s ? "bg-background shadow text-foreground" : past ? "text-primary/70 hover:text-primary" : "text-muted-foreground hover:text-foreground"}`}
                    data-testid={`btn-step-${s}`}>
                    {past && <Check className="w-3 h-3" />}
                    {!past && <span>{i + 1}.</span>} {labels[i]}
                  </button>
                );
              })}
            </div>

            {/* ── Sources step ── */}
            {step === "sources" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Lake Name <span className="text-destructive">*</span></Label>
                  <Input className="h-8 text-sm" placeholder="e.g. HR Analytics Lake"
                    value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                    data-testid="input-lake-name" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Description</Label>
                  <Input className="h-8 text-sm" placeholder="What this lake is used for…"
                    value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                    data-testid="input-lake-description" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-primary" />Semantic Layers <span className="text-destructive">*</span>
                  </Label>
                  <div className="text-[10px] text-muted-foreground">Select one or more semantic layers to feed this lake</div>
                  <div className="rounded-lg border divide-y max-h-52 overflow-y-auto">
                    {semanticLayers.length === 0 ? (
                      <div className="p-4 text-xs text-muted-foreground text-center space-y-1">
                        <Layers className="w-5 h-5 mx-auto opacity-30 mb-2" />
                        No semantic layers available. Go to Data Repository → Semantic Layer to create one first.
                      </div>
                    ) : semanticLayers.map((layer: any) => (
                      <label key={layer.id} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-muted/30 transition-colors" data-testid={`check-layer-${layer.id}`}>
                        <Checkbox
                          checked={form.semanticLayerIds.includes(layer.id)}
                          onCheckedChange={() => toggleLayer(layer.id)}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{layer.name}</div>
                          <div className="text-[10px] text-muted-foreground">{layer.repoName} · {layer.dbType}</div>
                        </div>
                        <Badge variant="outline" className="text-[9px] py-0 px-1.5 shrink-0">{layer.status ?? "draft"}</Badge>
                      </label>
                    ))}
                  </div>
                  {form.semanticLayerIds.length > 0 && (
                    <div className="text-[10px] text-primary font-medium">{form.semanticLayerIds.length} semantic layer{form.semanticLayerIds.length !== 1 ? "s" : ""} selected</div>
                  )}
                </div>
                <Button className="w-full" size="sm" onClick={() => setStep("config")}
                  disabled={!form.name || form.semanticLayerIds.length === 0}
                  data-testid="btn-step-next-sources">
                  Next: Destination <ChevronRight className="w-3.5 h-3.5 ml-1.5" />
                </Button>
              </div>
            )}

            {/* ── Destination step ── */}
            {step === "config" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Destination Type</Label>
                  <Select value={form.destinationDbType} onValueChange={v => setForm(p => ({ ...p, destinationDbType: v }))}>
                    <SelectTrigger className="h-8 text-sm" data-testid="select-dest-type"><SelectValue /></SelectTrigger>
                    <SelectContent>{DB_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Host</Label>
                  <Input className="h-8 text-sm" placeholder="analytics.db.example.com"
                    value={form.host} onChange={e => setForm(p => ({ ...p, host: e.target.value }))}
                    data-testid="input-dest-host" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Port</Label>
                    <Input className="h-8 text-sm" placeholder="5432"
                      value={form.port} onChange={e => setForm(p => ({ ...p, port: e.target.value }))}
                      data-testid="input-dest-port" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Database</Label>
                    <Input className="h-8 text-sm" placeholder="analytics_lake"
                      value={form.database} onChange={e => setForm(p => ({ ...p, database: e.target.value }))}
                      data-testid="input-dest-database" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Username</Label>
                    <Input className="h-8 text-sm" placeholder="postgres"
                      value={form.user} onChange={e => setForm(p => ({ ...p, user: e.target.value }))}
                      data-testid="input-dest-user" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Password</Label>
                    <div className="relative">
                      <Input className="h-8 text-sm" type={showPwd ? "text" : "password"} placeholder="••••••"
                        value={form.password} onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                        data-testid="input-dest-password" />
                      <button type="button" className="absolute right-2 top-1.5 text-muted-foreground"
                        onClick={() => setShowPwd(v => !v)}>
                        {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => setStep("sources")}>Back</Button>
                  <Button size="sm" className="flex-1" onClick={() => setStep("prompt")} data-testid="btn-step-next-config">
                    Next: AI Prompt <ChevronRight className="w-3.5 h-3.5 ml-1.5" />
                  </Button>
                </div>
              </div>
            )}

            {/* ── Prompt step ── */}
            {step === "prompt" && (
              <div className="space-y-3">
                <div className="rounded-lg border bg-primary/5 p-3 space-y-1">
                  <div className="text-xs font-medium flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-primary" />AI Construction Prompt
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Tell AI how to shape this lake — what analytics it should support, partitioning strategy, naming conventions, or which business processes to prioritise.
                  </div>
                </div>
                <Textarea
                  className="text-sm min-h-[140px]"
                  placeholder={`Examples:\n• "Build a data lake optimised for HR headcount and payroll cost analytics, partitioned by month and department."\n• "Create a recruitment funnel lake tracking candidate stages with time-to-hire metrics."\n• "Optimise for attendance and leave trend analysis with daily grain."`}
                  value={form.constructionPrompt}
                  onChange={e => setForm(p => ({ ...p, constructionPrompt: e.target.value }))}
                  data-testid="textarea-lake-prompt"
                />
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => setStep("config")}>Back</Button>
                  <Button size="sm" className="flex-1" onClick={() => setStep("preview")} data-testid="btn-step-next-prompt">
                    Preview &amp; Confirm <ChevronRight className="w-3.5 h-3.5 ml-1.5" />
                  </Button>
                </div>
              </div>
            )}

            {/* ── Preview step ── */}
            {step === "preview" && (
              <div className="space-y-3">
                {/* Header */}
                <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                      <Layers className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">{form.name}</div>
                      {form.description && <div className="text-xs text-muted-foreground mt-0.5">{form.description}</div>}
                    </div>
                    <Badge variant="secondary" className="ml-auto shrink-0 text-[10px]">Draft</Badge>
                  </div>
                </div>

                {/* Sources */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Layers className="w-3 h-3" />Semantic Layers
                  </div>
                  <div className="rounded-lg border divide-y">
                    {form.semanticLayerIds.map(id => {
                      const layer = semanticLayers.find((l: any) => l.id === id);
                      return (
                        <div key={id} className="flex items-center gap-3 px-3 py-2.5">
                          <div className="w-6 h-6 rounded bg-primary/10 flex items-center justify-center shrink-0">
                            <Layers className="w-3 h-3 text-primary" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-medium truncate">{layer?.name ?? id}</div>
                            <div className="text-[10px] text-muted-foreground">{layer?.repoName ?? "—"} · {layer?.dbType ?? "—"}</div>
                          </div>
                          <Badge variant="outline" className="text-[9px] py-0 px-1.5 h-4 shrink-0">
                            {layer?.status ?? "draft"}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Destination */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Zap className="w-3 h-3" />Destination
                  </div>
                  <div className="rounded-lg border px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-muted-foreground">Type</span>
                      <Badge variant="outline" className="text-[10px] font-mono">{form.destinationDbType || "—"}</Badge>
                    </div>
                    {form.host && (
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Host</span>
                        <span className="text-xs font-mono">{form.host}{form.port ? `:${form.port}` : ""}</span>
                      </div>
                    )}
                    {form.database && (
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Database</span>
                        <span className="text-xs font-mono">{form.database}</span>
                      </div>
                    )}
                    {form.user && (
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Username</span>
                        <span className="text-xs font-mono">{form.user}</span>
                      </div>
                    )}
                    {form.password && (
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-muted-foreground">Password</span>
                        <span className="text-xs font-mono tracking-widest">••••••</span>
                      </div>
                    )}
                    {!form.host && !form.database && (
                      <div className="text-xs text-muted-foreground italic">No destination configured — you can set this up later.</div>
                    )}
                  </div>
                </div>

                {/* AI Prompt */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3" />AI Construction Prompt
                  </div>
                  {form.constructionPrompt ? (
                    <div className="rounded-lg border bg-primary/5 px-3 py-2.5 text-xs text-foreground/80 italic leading-relaxed">
                      "{form.constructionPrompt}"
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground italic">
                      No AI prompt specified — AI will generate a standard lake structure based on your source schemas.
                    </div>
                  )}
                </div>

                <Separator />

                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => setStep("prompt")}>Back</Button>
                  <Button size="sm" className="flex-1 bg-primary"
                    onClick={() => createMutation.mutate()}
                    disabled={createMutation.isPending}
                    data-testid="btn-create-lake">
                    {createMutation.isPending
                      ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Creating…</>
                      : <><CheckCircle2 className="w-4 h-4 mr-2" />Confirm &amp; Create Lake</>}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

// ── Main Page ───────────────────────────────────────────────────────────────
export default function DataLakesPage() {
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);

  const { data: lakes = [], isLoading, refetch } = useQuery<DataLake[]>({
    queryKey: ["/api/data-lakes"],
    queryFn: async () => {
      const r = await fetch("/api/data-lakes", { credentials: "include" });
      return r.json();
    },
  });

  const { data: repos = [] } = useQuery<DataRepository[]>({
    queryKey: ["/api/data-repositories"],
  });

  const { data: semanticLayers = [] } = useQuery<any[]>({
    queryKey: ["/api/semantic-layers"],
  });

  const stats = {
    total: lakes.length,
    active: lakes.filter(l => l.status === "active").length,
    draft: lakes.filter(l => l.status === "draft").length,
  };

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Layers className="w-5 h-5 text-primary" />Data Lakes
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Select semantic layers as sources and build a unified analytics data lake with automated sync scheduling.
          </p>
        </div>
        <Button onClick={() => setShowCreate(true)} data-testid="btn-new-lake">
          <Plus className="w-4 h-4 mr-2" />New Data Lake
        </Button>
      </div>

      {/* Stats */}
      {lakes.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Total Lakes", value: stats.total, icon: Layers },
            { label: "Active", value: stats.active, icon: CheckCircle2 },
            { label: "Draft", value: stats.draft, icon: Clock },
          ].map(s => (
            <Card key={s.label} className="p-3">
              <div className="flex items-center gap-2">
                <s.icon className="w-4 h-4 text-muted-foreground" />
                <div>
                  <div className="text-lg font-semibold leading-none">{s.value}</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">{s.label}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="flex items-center justify-center h-40">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : lakes.length === 0 ? (
        <div className="text-center py-20 border border-dashed rounded-xl text-muted-foreground">
          <Layers className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <div className="font-medium text-sm mb-1">No data lakes yet</div>
          <div className="text-xs max-w-xs mx-auto mb-4">
            Select semantic layers and build a unified analytics lake with automated sync scheduling.
          </div>
          <Button size="sm" onClick={() => setShowCreate(true)} data-testid="btn-empty-new-lake">
            <Plus className="w-3.5 h-3.5 mr-1.5" />Create your first Data Lake
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {lakes.map(lake => (
            <LakeCard key={lake.id} lake={lake} repos={repos} semanticLayers={semanticLayers} onRefresh={refetch} />
          ))}
        </div>
      )}

      <CreateLakeDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={refetch}
      />
    </div>
  );
}
