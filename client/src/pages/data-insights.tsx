import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Sparkles, Send, Clock, Download, TrendingUp, TrendingDown, Minus,
  AlertTriangle, CheckCircle2, Info, Loader2, BarChart2,
  FileSpreadsheet, FileText, Image, ChevronDown, ChevronUp, History,
  Database, Lightbulb, X, Code2, ShieldAlert, ShieldCheck, Trash2,
  Layers, ChevronDown as ChevronDownSm, Calendar, Mail, HelpCircle,
  CalendarClock, RefreshCw, Plus,
} from "lucide-react";
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuSeparator, DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

// ── Types ─────────────────────────────────────────────────────────────────────
interface InsightCard { title: string; value: string; detail?: string; trend?: "up" | "down" | "neutral" }
interface InsightItem  { heading: string; body: string; importance: "high" | "medium" | "low" }
interface QueryResult  { label: string; rows: any[] }
interface GeneratedQuery { repoId: string; label: string; sql: string; blocked?: boolean; blockReason?: string }

interface InsightResponse {
  id: string;
  isInScope: boolean;
  scopeReason?: string;
  summary?: string;
  cards?: InsightCard[];
  insights?: InsightItem[];
  tableLabel?: string;
  tableData?: any[];
  rawQueryResults?: QueryResult[];
  generatedSQL?: GeneratedQuery[];
  vizType?: "bar" | "line" | "pie" | "table" | "cards";
  executionTimeMs?: number;
}

interface HistoryRecord {
  id: string;
  prompt: string;
  isInScope: boolean;
  resultSummary?: string;
  resultCards?: InsightCard[];
  resultData?: {
    analysis?: {
      tableData?: any[];
      tableLabel?: string;
      insights?: InsightItem[];
      vizType?: string;
    };
  };
  sqlGenerated?: GeneratedQuery[];
  executionTimeMs?: number;
  createdAt: string;
}

interface InsightReportSchedule {
  id: string;
  name: string;
  frequency: string;
  recipients: string[];
  queryId: string;
  status: string;
  nextRunAt?: string;
  lastRunAt?: string;
  createdAt: string;
}

// ── LLM Model options ─────────────────────────────────────────────────────────
const INSIGHT_MODELS = [
  { id: "claude-opus-4-7",               label: "Claude Opus 4.7",       provider: "anthropic", note: "Recommended" },
  { id: "claude-opus-5-5",               label: "Claude Opus 5.5",       provider: "anthropic", note: "Most capable · Slower" },
  { id: "claude-sonnet-5-5",             label: "Claude Sonnet 5.5",     provider: "anthropic", note: "Balanced · Fast" },
  { id: "claude-haiku-5-5",              label: "Claude Haiku 5.5",      provider: "anthropic", note: "Fastest · Lowest cost" },
  { id: "gpt-4o",                        label: "GPT-4o",                provider: "openai",    note: "OpenAI flagship" },
  { id: "gpt-4-turbo",                   label: "GPT-4 Turbo",           provider: "openai",    note: "OpenAI powerful" },
  { id: "o1",                            label: "o1",                    provider: "openai",    note: "OpenAI reasoning" },
  { id: "o3-mini",                       label: "o3-mini",               provider: "openai",    note: "OpenAI fast reasoning" },
];
const DEFAULT_MODEL = "claude-opus-4-7";

// ── Suggested prompts ─────────────────────────────────────────────────────────
const SUGGESTED_PROMPTS = [
  "What is the closability score for the open Senior Backend Engineer requirement?",
  "Who is the best recruiter available to close the current Data Scientist openings?",
  "Show me employee attrition patterns over the last 6 months.",
  "Which departments have the highest leave utilisation this quarter?",
  "Analyse payroll trends and flag any anomalies in the last 3 pay periods.",
  "What sourcing channels performed best for roles closed in the last 90 days?",
];

// ── Export helpers ─────────────────────────────────────────────────────────────
function exportCSV(data: any[], filename: string) {
  if (!data.length) return;
  const keys = Object.keys(data[0]);
  const lines = [keys.join(","), ...data.map(row => keys.map(k => JSON.stringify(row[k] ?? "")).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename + ".csv"; a.click();
  URL.revokeObjectURL(url);
}

function exportXLSX(data: any[], filename: string) {
  import("xlsx").then(XLSX => {
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Insights");
    XLSX.writeFile(wb, filename + ".xlsx");
  });
}

function exportImage(data: any[], summary: string, cards: InsightCard[], filename: string, format: "png" | "jpeg") {
  const canvas = document.createElement("canvas");
  const lineH = 22, padding = 24, colW = 180;
  const keys = data.length ? Object.keys(data[0]) : [];
  const rows = data.slice(0, 30);
  const cardLines = cards.map(c => `${c.title}: ${c.value}${c.detail ? " — " + c.detail : ""}`);
  const totalLines = 5 + (cardLines.length ? cardLines.length + 2 : 0) + (keys.length ? 1 : 0) + rows.length + 2;
  canvas.width = Math.max(900, keys.length * colW + padding * 2);
  canvas.height = totalLines * lineH + padding * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#111827"; ctx.font = "bold 16px sans-serif";
  let y = padding + 16;
  ctx.fillText("Zyphos — Data Insights Report", padding, y); y += lineH * 1.5;
  ctx.font = "12px sans-serif"; ctx.fillStyle = "#6b7280";
  ctx.fillText(new Date().toLocaleString(), padding, y); y += lineH * 1.5;
  if (summary) { ctx.fillStyle = "#111827"; ctx.fillText(summary.slice(0, 120) + (summary.length > 120 ? "…" : ""), padding, y); y += lineH * 2; }
  if (cardLines.length) {
    ctx.font = "bold 11px sans-serif"; ctx.fillStyle = "#374151"; ctx.fillText("KEY METRICS", padding, y); y += lineH;
    ctx.font = "11px sans-serif"; ctx.fillStyle = "#1d4ed8";
    cardLines.forEach(l => { ctx.fillText(l, padding, y); y += lineH; }); y += lineH * 0.5;
  }
  if (keys.length) {
    ctx.fillStyle = "#f3f4f6"; ctx.fillRect(padding - 4, y - 14, canvas.width - padding * 2 + 8, lineH);
    ctx.font = "bold 11px sans-serif"; ctx.fillStyle = "#374151";
    keys.forEach((k, i) => { ctx.fillText(k, padding + i * colW, y); }); y += lineH;
    ctx.font = "11px sans-serif"; ctx.fillStyle = "#111827";
    rows.forEach((row, ri) => {
      if (ri % 2 === 0) { ctx.fillStyle = "#f9fafb"; ctx.fillRect(padding - 4, y - 14, canvas.width - padding * 2 + 8, lineH); ctx.fillStyle = "#111827"; }
      keys.forEach((k, i) => { ctx.fillText(String(row[k] ?? "").slice(0, 24), padding + i * colW, y); }); y += lineH;
    });
  }
  const link = document.createElement("a");
  link.download = filename + "." + format;
  link.href = canvas.toDataURL("image/" + format, 0.95);
  link.click();
}

function exportPDF(summary: string, cards: InsightCard[], data: any[], filename: string) {
  const lines: string[] = ["ZYPHOS DATA INSIGHTS REPORT", "=".repeat(60), "", "SUMMARY", "-".repeat(40), summary, ""];
  if (cards.length) {
    lines.push("KEY METRICS", "-".repeat(40));
    cards.forEach(c => lines.push(`${c.title}: ${c.value}${c.detail ? " — " + c.detail : ""}`));
    lines.push("");
  }
  if (data.length) {
    const keys = Object.keys(data[0]);
    lines.push("DATA TABLE", "-".repeat(40)); lines.push(keys.join("\t"));
    data.forEach(row => lines.push(keys.map(k => String(row[k] ?? "")).join("\t")));
  }
  const blob = new Blob([lines.join("\n")], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename + ".txt"; a.click();
  URL.revokeObjectURL(url);
}

// ── Inline Chart ───────────────────────────────────────────────────────────────
const CHART_COLORS = ["hsl(var(--primary))", "#22c55e", "#3b82f6", "#f59e0b", "#ef4444", "#a855f7"];

function InlineChart({ data, vizType, mini = false }: { data: any[]; vizType?: string; mini?: boolean }) {
  if (!data.length || !vizType || vizType === "table" || vizType === "cards") return null;
  const keys = Object.keys(data[0]);
  const categoryKey = keys.find(k => typeof data[0][k] === "string") || keys[0];
  const valueKeys = keys.filter(k => k !== categoryKey && (typeof data[0][k] === "number" || (!isNaN(Number(data[0][k])) && data[0][k] !== null)));
  if (!valueKeys.length) return null;
  const chartData = data.slice(0, mini ? 10 : 20).map(row => {
    const r: Record<string, any> = { name: String(row[categoryKey] ?? "").slice(0, mini ? 12 : 24) };
    valueKeys.forEach(k => { r[k] = typeof row[k] === "number" ? row[k] : Number(row[k]) || 0; });
    return r;
  });
  const h = mini ? 90 : 220;
  return (
    <div className={mini ? "" : "space-y-2"} data-testid="panel-inline-chart">
      {!mini && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
          <BarChart2 className="w-3.5 h-3.5" />
          {vizType === "pie" ? "Pie" : vizType === "line" ? "Line" : "Bar"} Chart — {valueKeys[0]}
        </div>
      )}
      <div className={`w-full rounded-lg ${mini ? "" : "border bg-muted/20 p-2"}`} style={{ height: h }}>
        <ResponsiveContainer width="100%" height="100%">
          {vizType === "pie" ? (
            <PieChart>
              <Pie data={chartData.map(r => ({ name: r.name, value: r[valueKeys[0]] }))} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={mini ? 35 : 80} label={mini ? undefined : ({ name, percent }) => `${String(name).slice(0, 12)} (${(percent * 100).toFixed(0)}%)`} labelLine={false}>
                {chartData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
              </Pie>
              {!mini && <Tooltip />}
            </PieChart>
          ) : vizType === "line" ? (
            <LineChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 4 }}>
              {!mini && <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />}
              <XAxis dataKey="name" tick={{ fontSize: 9 }} hide={mini} />
              <YAxis tick={{ fontSize: 9 }} hide={mini} />
              {!mini && <Tooltip />}
              {valueKeys.slice(0, mini ? 1 : 4).map((k, i) => (
                <Line key={k} type="monotone" dataKey={k} stroke={CHART_COLORS[i % CHART_COLORS.length]} dot={false} strokeWidth={mini ? 1.5 : 2} />
              ))}
            </LineChart>
          ) : (
            <BarChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 4 }}>
              {!mini && <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />}
              <XAxis dataKey="name" tick={{ fontSize: 9 }} hide={mini} />
              <YAxis tick={{ fontSize: 9 }} hide={mini} />
              {!mini && <Tooltip />}
              {valueKeys.slice(0, mini ? 1 : 3).map((k, i) => (
                <Bar key={k} dataKey={k} fill={CHART_COLORS[i % CHART_COLORS.length]} radius={[2, 2, 0, 0]} />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ── Generated SQL Panel ─────────────────────────────────────────────────────────
function GeneratedSQLPanel({ queries }: { queries?: GeneratedQuery[] }) {
  const [open, setOpen] = useState(false);
  if (!queries?.length) return null;
  const blockedCount = queries.filter(q => q.blocked).length;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors" data-testid="toggle-generated-sql">
          {blockedCount > 0 ? <ShieldAlert className="w-3.5 h-3.5 text-amber-500" /> : <ShieldCheck className="w-3.5 h-3.5 text-green-500" />}
          <Code2 className="w-3.5 h-3.5" />
          Generated SQL ({queries.length} {queries.length === 1 ? "query" : "queries"}{blockedCount > 0 ? `, ${blockedCount} blocked` : ""})
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-2">
        {queries.map((q, i) => (
          <div key={i} className={`rounded-lg border text-xs ${q.blocked ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30" : "bg-muted/30"}`}>
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b">
              <div className="flex items-center gap-2">
                {q.blocked ? <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" /> : <ShieldCheck className="w-3.5 h-3.5 text-green-500 shrink-0" />}
                <span className="font-medium">{q.label}</span>
                <Badge variant="outline" className="text-[10px] py-0">{q.repoId === "builtin" ? "Built-in HR DB" : q.repoId.slice(0, 8)}</Badge>
              </div>
              {q.blocked && <Badge variant="outline" className="text-amber-600 text-[10px] py-0">Blocked</Badge>}
            </div>
            {q.blocked && q.blockReason && <div className="px-3 py-1.5 text-amber-700 dark:text-amber-400 border-b">{q.blockReason}</div>}
            <pre className="px-3 py-2 overflow-x-auto text-[11px] font-mono text-muted-foreground leading-relaxed whitespace-pre-wrap">{q.sql}</pre>
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

// ── Metric Cards ───────────────────────────────────────────────────────────────
function MetricCard({ card }: { card: InsightCard }) {
  const trendIcon = card.trend === "up" ? <TrendingUp className="w-4 h-4 text-green-500" />
    : card.trend === "down" ? <TrendingDown className="w-4 h-4 text-red-500" />
    : <Minus className="w-4 h-4 text-muted-foreground" />;
  const valueColor = /high/i.test(card.value) ? "text-green-600 dark:text-green-400"
    : /low/i.test(card.value) ? "text-red-600 dark:text-red-400"
    : /medium/i.test(card.value) ? "text-amber-600 dark:text-amber-400" : "text-foreground";
  return (
    <Card className="min-w-[160px]" data-testid={`card-metric-${card.title.replace(/\s+/g, "-").toLowerCase()}`}>
      <CardContent className="pt-4 pb-3 px-4">
        <div className="flex items-start justify-between gap-2">
          <div className="text-xs text-muted-foreground font-medium">{card.title}</div>
          {trendIcon}
        </div>
        <div className={`text-xl font-bold mt-1 ${valueColor}`}>{card.value}</div>
        {card.detail && <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{card.detail}</div>}
      </CardContent>
    </Card>
  );
}

// ── Data Table ─────────────────────────────────────────────────────────────────
function InsightTable({ data, label }: { data: any[]; label?: string }) {
  if (!data.length) return null;
  const keys = Object.keys(data[0]);
  return (
    <div className="space-y-2">
      {label && <div className="text-sm font-medium">{label}</div>}
      <div className="rounded-lg border overflow-hidden">
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-xs">
            <thead className="bg-muted/60 sticky top-0">
              <tr>{keys.map(k => <th key={k} className="text-left px-3 py-2 font-medium text-muted-foreground whitespace-nowrap">{k.replace(/_/g, " ").toUpperCase()}</th>)}</tr>
            </thead>
            <tbody>
              {data.slice(0, 50).map((row, i) => (
                <tr key={i} className="border-t hover:bg-muted/30 transition-colors" data-testid={`row-insight-${i}`}>
                  {keys.map(k => <td key={k} className="px-3 py-1.5 whitespace-nowrap">{typeof row[k] === "object" ? JSON.stringify(row[k]) : String(row[k] ?? "—")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.length > 50 && <div className="text-center text-xs text-muted-foreground py-2 border-t bg-muted/30">Showing 50 of {data.length} rows. Download for full dataset.</div>}
      </div>
    </div>
  );
}

// ── Insight Items ──────────────────────────────────────────────────────────────
function InsightList({ insights }: { insights: InsightItem[] }) {
  if (!insights.length) return null;
  const importanceColor = (imp: string) => imp === "high" ? "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
    : imp === "medium" ? "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30"
    : "border-border bg-muted/30";
  const importanceBadge = (imp: string) => imp === "high" ? "destructive" : imp === "medium" ? "secondary" : "outline";
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium flex items-center gap-2"><Lightbulb className="w-4 h-4" />Recommendations</div>
      {insights.map((item, i) => (
        <div key={i} className={`rounded-lg border p-3 ${importanceColor(item.importance)}`} data-testid={`insight-item-${i}`}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="text-sm font-medium">{item.heading}</div>
            <Badge variant={importanceBadge(item.importance) as any} className="text-xs py-0 shrink-0 capitalize">{item.importance}</Badge>
          </div>
          <div className="text-xs text-muted-foreground">{item.body}</div>
        </div>
      ))}
    </div>
  );
}

// ── Download Bar ───────────────────────────────────────────────────────────────
function DownloadBar({ result, containerRef }: { result: InsightResponse; containerRef: React.RefObject<HTMLDivElement> }) {
  const filename = `zyphos-insight-${new Date().toISOString().slice(0, 10)}`;
  const tableData = result.tableData || [];
  const summary = result.summary || "";
  const cards = result.cards || [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" data-testid="button-download-results">
          <Download className="w-3.5 h-3.5 mr-1.5" />Download
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => exportCSV(tableData, filename)} data-testid="menu-download-csv"><FileText className="w-3.5 h-3.5 mr-2" />Download CSV</DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportXLSX(tableData, filename)} data-testid="menu-download-xlsx"><FileSpreadsheet className="w-3.5 h-3.5 mr-2" />Download XLSX</DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportPDF(summary, cards, tableData, filename)} data-testid="menu-download-pdf"><FileText className="w-3.5 h-3.5 mr-2" />Download PDF (text)</DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportImage(tableData, summary, cards, filename, "png")} data-testid="menu-download-png"><Image className="w-3.5 h-3.5 mr-2" />Download PNG</DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportImage(tableData, summary, cards, filename, "jpeg")} data-testid="menu-download-jpeg"><Image className="w-3.5 h-3.5 mr-2" />Download JPEG</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── Result Panel (active query result) ─────────────────────────────────────────
function ResultPanel({ result, onDismiss }: { result: InsightResponse; onDismiss: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [rawOpen, setRawOpen] = useState(false);
  if (!result.isInScope) {
    return (
      <Card className="border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30">
        <CardContent className="py-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-semibold text-amber-800 dark:text-amber-300">Prompt out of scope</div>
            <div className="text-sm text-amber-700 dark:text-amber-400 mt-1">{result.scopeReason}</div>
            <div className="text-xs text-muted-foreground mt-2">Data Insights only works with HR operations, recruitment, payroll, attendance, employee management, and connected data repositories.</div>
          </div>
          <button onClick={onDismiss} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card ref={containerRef} data-testid="panel-insight-result">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />AI Analysis
            {result.executionTimeMs && <span className="text-xs text-muted-foreground font-normal">({(result.executionTimeMs / 1000).toFixed(1)}s)</span>}
          </CardTitle>
          <div className="flex items-center gap-2">
            <DownloadBar result={result} containerRef={containerRef} />
            <button onClick={onDismiss} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
          </div>
        </div>
        {result.summary && <CardDescription className="text-sm text-foreground/80 leading-relaxed mt-2">{result.summary}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-5 pt-0">
        {result.cards && result.cards.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-1">{result.cards.map((c, i) => <MetricCard key={i} card={c} />)}</div>
        )}
        {result.tableData && result.tableData.length > 0 && <InsightTable data={result.tableData} label={result.tableLabel} />}
        {result.insights && result.insights.length > 0 && <InsightList insights={result.insights} />}
        {result.tableData && result.tableData.length > 0 && result.vizType && result.vizType !== "table" && (
          <InlineChart data={result.tableData} vizType={result.vizType} />
        )}
        {result.rawQueryResults && result.rawQueryResults.some(r => r.rows.length > 0) && (
          <Collapsible open={rawOpen} onOpenChange={setRawOpen}>
            <CollapsibleTrigger asChild>
              <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors" data-testid="toggle-raw-results">
                <Database className="w-3.5 h-3.5" />Raw query results
                {rawOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-3">
              {result.rawQueryResults.map((qr, i) => qr.rows.length > 0 && <InsightTable key={i} data={qr.rows} label={qr.label} />)}
            </CollapsibleContent>
          </Collapsible>
        )}
        <GeneratedSQLPanel queries={result.generatedSQL} />
      </CardContent>
    </Card>
  );
}

// ── "How did you get this?" Dialog ────────────────────────────────────────────
function HowDidYouGetThisDialog({ record, onClose }: { record: HistoryRecord; onClose: () => void }) {
  const sqlQueries = record.sqlGenerated || [];
  const dataSources = Array.from(new Set(sqlQueries.map(q => q.repoId === "builtin" ? "Built-in HR Database" : `Repository: ${q.repoId.slice(0, 8)}…`)));
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-primary" />How did we get this?
          </DialogTitle>
          <DialogDescription className="text-xs line-clamp-2 mt-1">"{record.prompt}"</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Summary / logic */}
          {record.resultSummary && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Analysis Summary</div>
              <p className="text-sm text-foreground/80 leading-relaxed">{record.resultSummary}</p>
            </div>
          )}

          {/* Data sources */}
          {dataSources.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Data Sources Queried</div>
              <div className="flex flex-wrap gap-2">
                {dataSources.map((src, i) => (
                  <Badge key={i} variant="secondary" className="text-xs gap-1">
                    <Database className="w-3 h-3" />{src}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* SQL queries */}
          {sqlQueries.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                SQL Queries Generated ({sqlQueries.length})
              </div>
              {sqlQueries.map((q, i) => (
                <div key={i} className={`rounded-lg border text-xs ${q.blocked ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30" : "bg-muted/30"}`}>
                  <div className="flex items-center justify-between gap-2 px-3 py-2 border-b">
                    <div className="flex items-center gap-2">
                      {q.blocked ? <ShieldAlert className="w-3.5 h-3.5 text-amber-500" /> : <ShieldCheck className="w-3.5 h-3.5 text-green-500" />}
                      <span className="font-medium">{q.label}</span>
                      <Badge variant="outline" className="text-[10px] py-0">{q.repoId === "builtin" ? "Built-in HR DB" : q.repoId.slice(0, 8)}</Badge>
                    </div>
                    {q.blocked && <Badge variant="outline" className="text-amber-600 text-[10px] py-0">Blocked</Badge>}
                  </div>
                  {q.blocked && q.blockReason && <div className="px-3 py-1.5 text-amber-700 dark:text-amber-400 border-b">{q.blockReason}</div>}
                  <pre className="px-3 py-2 overflow-x-auto text-[11px] font-mono text-muted-foreground leading-relaxed whitespace-pre-wrap">{q.sql}</pre>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border bg-muted/20 px-4 py-6 text-center">
              <Code2 className="w-8 h-8 mx-auto mb-2 text-muted-foreground opacity-40" />
              <p className="text-sm text-muted-foreground">SQL details were not captured for this query.</p>
              <p className="text-xs text-muted-foreground mt-1">Re-run the query to capture the generated SQL.</p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Schedule Dialog (create schedule for a query) ─────────────────────────────
function ScheduleDialog({
  record, onClose, onSuccess,
}: {
  record: HistoryRecord;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState(record.prompt.slice(0, 80));
  const [frequency, setFrequency] = useState("weekly");
  const [recipients, setRecipients] = useState("");

  const nextRunLabel = frequency === "daily" ? "tomorrow" : frequency === "monthly" ? "in 30 days" : "in 7 days";

  const createMutation = useMutation({
    mutationFn: async () => {
      const recipientList = recipients.split(/[,\n]/).map(r => r.trim()).filter(Boolean);
      if (!recipientList.length) throw new Error("Please add at least one recipient email.");
      const res = await apiRequest("POST", "/api/insight-schedules", {
        queryId: record.id,
        name: name.trim(),
        frequency,
        recipients: recipientList,
      });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error || "Failed to create schedule"); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/insight-schedules"] });
      toast({ title: "Schedule created", description: `"${name.slice(0, 40)}" will run ${frequency}.` });
      onSuccess();
    },
    onError: (err: any) => {
      toast({ title: "Failed to create schedule", description: err.message, variant: "destructive" });
    },
  });

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-primary" />Schedule Report
          </DialogTitle>
          <DialogDescription>Automatically email this insight on a recurring schedule.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="sched-name">Report Name</Label>
            <Input
              id="sched-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Weekly Attrition Report"
              data-testid="input-schedule-name"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Frequency</Label>
            <Select value={frequency} onValueChange={setFrequency}>
              <SelectTrigger data-testid="select-schedule-frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="daily">Daily</SelectItem>
                <SelectItem value="weekly">Weekly</SelectItem>
                <SelectItem value="monthly">Monthly</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">First delivery: {nextRunLabel}</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sched-recipients">Recipients</Label>
            <Textarea
              id="sched-recipients"
              value={recipients}
              onChange={e => setRecipients(e.target.value)}
              placeholder={"alice@company.com\nbob@company.com"}
              className="min-h-[80px] text-sm resize-none"
              data-testid="textarea-schedule-recipients"
            />
            <p className="text-xs text-muted-foreground">One email per line, or comma-separated.</p>
          </div>

          <div className="rounded-lg bg-muted/30 border px-3 py-2.5 text-xs text-muted-foreground">
            <Info className="w-3.5 h-3.5 inline mr-1.5" />
            Reports use your configured email service. Ensure an email provider is set up in Settings → Email Configuration.
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            onClick={() => createMutation.mutate()}
            disabled={createMutation.isPending || !name.trim()}
            data-testid="button-create-schedule"
          >
            {createMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Calendar className="w-3.5 h-3.5 mr-1.5" />}
            Create Schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Schedules Manager Dialog ───────────────────────────────────────────────────
function SchedulesManagerDialog({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: schedules = [], isLoading } = useQuery<InsightReportSchedule[]>({
    queryKey: ["/api/insight-schedules"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/insight-schedules/${id}`);
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/insight-schedules"] });
      toast({ title: "Schedule removed" });
    },
    onError: () => toast({ title: "Delete failed", variant: "destructive" }),
  });

  const freqLabel: Record<string, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };

  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-primary" />Scheduled Reports
          </DialogTitle>
          <DialogDescription>Manage automated insight reports sent via email.</DialogDescription>
        </DialogHeader>

        <ScrollArea className="flex-1 min-h-0">
          <div className="py-2 space-y-2 pr-1">
            {isLoading ? (
              <div className="flex items-center justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
            ) : schedules.length === 0 ? (
              <div className="text-center py-10">
                <CalendarClock className="w-10 h-10 mx-auto mb-3 text-muted-foreground opacity-30" />
                <p className="text-sm text-muted-foreground">No scheduled reports yet.</p>
                <p className="text-xs text-muted-foreground mt-1">Click "Schedule" on any dashboard card to create one.</p>
              </div>
            ) : schedules.map(sched => (
              <div key={sched.id} className="rounded-lg border bg-muted/20 px-4 py-3 flex items-start justify-between gap-3" data-testid={`schedule-row-${sched.id}`}>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm truncate">{sched.name}</span>
                    <Badge variant="outline" className="text-[10px] py-0 capitalize">{freqLabel[sched.frequency] || sched.frequency}</Badge>
                    <Badge variant={sched.status === "active" ? "default" : "secondary"} className="text-[10px] py-0 capitalize">{sched.status}</Badge>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                    <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{(sched.recipients || []).length} recipient(s)</span>
                    {sched.nextRunAt && (
                      <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />Next: {new Date(sched.nextRunAt).toLocaleDateString()}</span>
                    )}
                    {sched.lastRunAt && (
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" />Last: {new Date(sched.lastRunAt).toLocaleDateString()}</span>
                    )}
                  </div>
                  {(sched.recipients || []).length > 0 && (
                    <div className="text-xs text-muted-foreground truncate">{(sched.recipients || []).slice(0, 3).join(", ")}{(sched.recipients || []).length > 3 ? ` +${(sched.recipients || []).length - 3} more` : ""}</div>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => deleteMutation.mutate(sched.id)}
                  disabled={deleteMutation.isPending}
                  data-testid={`button-delete-schedule-${sched.id}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </ScrollArea>

        <DialogFooter className="pt-2 border-t mt-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Mini Dashboard Card (history record as a dashboard) ───────────────────────
function MiniDashboardCard({
  record, onRerun, onDelete, onSchedule, onExpand,
}: {
  record: HistoryRecord;
  onRerun: (prompt: string) => void;
  onDelete: (id: string) => void;
  onSchedule: (record: HistoryRecord) => void;
  onExpand: (record: HistoryRecord) => void;
}) {
  const [showHow, setShowHow] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const cards = record.resultCards || [];
  const tableData = record.resultData?.analysis?.tableData || [];
  const vizType = record.resultData?.analysis?.vizType;
  const hasChart = tableData.length > 0 && vizType && vizType !== "table" && vizType !== "cards";
  const hasMetrics = cards.length > 0;

  return (
    <>
      <Card className="flex flex-col h-full hover:border-primary/30 transition-colors" data-testid={`mini-dashboard-${record.id}`}>
        <CardHeader className="pb-2 pt-3 px-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium line-clamp-2 leading-snug">{record.prompt}</div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-[11px] text-muted-foreground">{new Date(record.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                {!record.isInScope && <Badge variant="outline" className="text-[10px] py-0 text-amber-600">Out of scope</Badge>}
                {record.executionTimeMs && <span className="text-[11px] text-muted-foreground">{(record.executionTimeMs / 1000).toFixed(1)}s</span>}
              </div>
            </div>
          </div>
        </CardHeader>

        {record.isInScope && (
          <CardContent className="px-4 pb-3 pt-0 flex-1 flex flex-col gap-2.5">
            {/* Summary */}
            {record.resultSummary && (
              <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{record.resultSummary}</p>
            )}

            {/* Metric chips */}
            {hasMetrics && (
              <div className="flex flex-wrap gap-1.5">
                {cards.slice(0, 4).map((c, i) => (
                  <div key={i} className="bg-muted/40 border rounded-md px-2 py-1 text-center min-w-[80px]">
                    <div className="text-[9px] text-muted-foreground uppercase tracking-wide font-medium truncate">{c.title}</div>
                    <div className="text-sm font-bold leading-tight truncate">{c.value}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Mini chart */}
            {hasChart && (
              <div className="rounded-lg overflow-hidden border bg-muted/10">
                <InlineChart data={tableData} vizType={vizType} mini />
              </div>
            )}

            {/* No data state */}
            {!hasMetrics && !hasChart && !record.resultSummary && (
              <div className="text-xs text-muted-foreground italic">No data returned for this query.</div>
            )}
          </CardContent>
        )}

        {!record.isInScope && (
          <CardContent className="px-4 pb-3 pt-0">
            <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Query was out of scope for Data Insights.
            </div>
          </CardContent>
        )}

        {/* Action bar */}
        <div className="px-4 pb-3 pt-1 border-t mt-auto flex items-center gap-1 flex-wrap">
          <Button size="sm" variant="ghost" className="h-6 text-xs px-2 gap-1" onClick={() => onRerun(record.prompt)} data-testid={`button-rerun-${record.id}`}>
            <RefreshCw className="w-3 h-3" />Re-run
          </Button>
          {record.isInScope && (
            <>
              <Button size="sm" variant="ghost" className="h-6 text-xs px-2 gap-1" onClick={() => onExpand(record)} data-testid={`button-view-${record.id}`}>
                View
              </Button>
              <Button size="sm" variant="ghost" className="h-6 text-xs px-2 gap-1 text-muted-foreground" onClick={() => setShowHow(true)} data-testid={`button-how-${record.id}`}>
                <HelpCircle className="w-3 h-3" />How?
              </Button>
              <Button size="sm" variant="ghost" className="h-6 text-xs px-2 gap-1 text-muted-foreground" onClick={() => onSchedule(record)} data-testid={`button-schedule-${record.id}`}>
                <CalendarClock className="w-3 h-3" />Schedule
              </Button>
            </>
          )}
          <div className="ml-auto">
            {confirmDelete ? (
              <div className="flex items-center gap-1">
                <Button size="sm" variant="destructive" className="h-6 text-xs px-2" onClick={() => { onDelete(record.id); setConfirmDelete(false); }} data-testid={`button-confirm-delete-${record.id}`}>Delete</Button>
                <Button size="sm" variant="ghost" className="h-6 text-xs px-2" onClick={() => setConfirmDelete(false)}>Cancel</Button>
              </div>
            ) : (
              <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)} data-testid={`button-delete-${record.id}`}>
                <Trash2 className="w-3 h-3" />
              </Button>
            )}
          </div>
        </div>
      </Card>

      {showHow && <HowDidYouGetThisDialog record={record} onClose={() => setShowHow(false)} />}
    </>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
export default function DataInsightsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<InsightResponse | null>(null);
  const [scopeLakeId, setScopeLakeId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState(DEFAULT_MODEL);
  const [scheduleTarget, setScheduleTarget] = useState<HistoryRecord | null>(null);
  const [expandedRecord, setExpandedRecord] = useState<HistoryRecord | null>(null);
  const [showSchedulesManager, setShowSchedulesManager] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const selectedModelMeta = INSIGHT_MODELS.find(m => m.id === selectedModel) ?? INSIGHT_MODELS[0];

  const { data: history = [], isLoading: historyLoading } = useQuery<HistoryRecord[]>({
    queryKey: ["/api/data-insights/history"],
  });

  const { data: allLakes = [] } = useQuery<any[]>({
    queryKey: ["/api/data-lakes"],
    select: (data: any) => (Array.isArray(data) ? data : data?.data ?? []).filter((l: any) => l.status === "active"),
  });

  const { data: schedules = [] } = useQuery<InsightReportSchedule[]>({
    queryKey: ["/api/insight-schedules"],
  });

  const queryMutation = useMutation({
    mutationFn: async (p: string) => {
      const body: Record<string, any> = { prompt: p, model: selectedModel };
      if (scopeLakeId) body.scopeLakeId = scopeLakeId;
      const res = await apiRequest("POST", "/api/data-insights/query", body);
      if (!res.ok) { const err = await res.json(); throw new Error(err.error || "Query failed"); }
      return res.json() as Promise<InsightResponse>;
    },
    onSuccess: (data) => {
      setResult(data);
      setPrompt("");
      queryClient.invalidateQueries({ queryKey: ["/api/data-insights/history"] });
    },
    onError: (err: any) => {
      toast({ title: "Query failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/data-insights/history/${id}`);
      if (!res.ok) throw new Error("Delete failed");
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["/api/data-insights/history"] });
      const previous = queryClient.getQueryData<HistoryRecord[]>(["/api/data-insights/history"]);
      queryClient.setQueryData<HistoryRecord[]>(["/api/data-insights/history"], (old) => (old || []).filter(r => r.id !== id));
      return { previous };
    },
    onError: (_err, _id, context: any) => {
      if (context?.previous) queryClient.setQueryData(["/api/data-insights/history"], context.previous);
      toast({ title: "Delete failed", description: "Could not delete the record.", variant: "destructive" });
    },
    onSuccess: () => toast({ title: "Record deleted" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["/api/data-insights/history"] }),
  });

  const handleSubmit = () => {
    const p = prompt.trim();
    if (!p) return;
    setResult(null);
    setExpandedRecord(null);
    queryMutation.mutate(p);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleSubmit();
  };

  const handleRerun = (p: string) => {
    setPrompt(p);
    setResult(null);
    setExpandedRecord(null);
    textareaRef.current?.focus();
  };

  // Build a fakeResult from an expanded history record so we can reuse ResultPanel
  const expandedResult: InsightResponse | null = expandedRecord ? {
    id: expandedRecord.id,
    isInScope: expandedRecord.isInScope,
    summary: expandedRecord.resultSummary,
    cards: expandedRecord.resultCards,
    insights: expandedRecord.resultData?.analysis?.insights,
    tableData: expandedRecord.resultData?.analysis?.tableData,
    tableLabel: expandedRecord.resultData?.analysis?.tableLabel,
    generatedSQL: expandedRecord.sqlGenerated,
    vizType: expandedRecord.resultData?.analysis?.vizType as any,
    executionTimeMs: expandedRecord.executionTimeMs,
  } : null;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-4 border-b shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Data Insights</h1>
              <p className="text-xs text-muted-foreground mt-0.5">AI-powered analytics over your HR data and connected repositories.</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 shrink-0"
            onClick={() => setShowSchedulesManager(true)}
            data-testid="button-manage-schedules"
          >
            <CalendarClock className="w-4 h-4" />
            Scheduled Reports
            {schedules.length > 0 && <Badge variant="secondary" className="text-[10px] py-0 px-1.5 ml-0.5">{schedules.length}</Badge>}
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-6 space-y-6 max-w-7xl mx-auto">

          {/* Prompt area */}
          <div className="space-y-3">
            <div className="relative">
              <Textarea
                ref={textareaRef}
                data-testid="textarea-insight-prompt"
                className="min-h-[110px] resize-none pr-28 text-sm font-medium"
                placeholder={'Ask anything about your HR data…\ne.g. "What is the closability score for our open Data Engineer requirement?"'}
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={queryMutation.isPending}
              />
              <div className="absolute bottom-3 right-3 flex items-center gap-2">
                <span className="text-xs text-muted-foreground hidden sm:block">⌘↵</span>
                <Button size="sm" onClick={handleSubmit} disabled={!prompt.trim() || queryMutation.isPending} data-testid="button-submit-insight">
                  {queryMutation.isPending ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />Analysing…</> : <><Send className="w-3.5 h-3.5 mr-1" />Analyse</>}
                </Button>
              </div>
            </div>

            {/* Selectors */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Lake scope */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 font-normal" data-testid="button-scope-selector">
                    <Layers className="w-3 h-3 shrink-0" />
                    {scopeLakeId ? (allLakes.find((l: any) => l.id === scopeLakeId)?.name ?? "Selected Lake") : "All sources"}
                    <ChevronDownSm className="w-3 h-3 shrink-0 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[200px]">
                  <DropdownMenuItem onSelect={() => setScopeLakeId(null)} data-testid="scope-option-all" className={!scopeLakeId ? "font-medium" : ""}>
                    <Database className="w-3.5 h-3.5 mr-2 opacity-60" />All sources{!scopeLakeId && <CheckCircle2 className="w-3 h-3 ml-auto text-primary" />}
                  </DropdownMenuItem>
                  {allLakes.length > 0 && (
                    <>
                      <div className="px-2 py-1 text-xs text-muted-foreground font-medium">Active Data Lakes</div>
                      {allLakes.map((lake: any) => (
                        <DropdownMenuItem key={lake.id} onSelect={() => setScopeLakeId(lake.id)} data-testid={`scope-option-lake-${lake.id}`} className={scopeLakeId === lake.id ? "font-medium" : ""}>
                          <Layers className="w-3.5 h-3.5 mr-2 text-primary/70" />{lake.name}
                          {scopeLakeId === lake.id && <CheckCircle2 className="w-3 h-3 ml-auto text-primary" />}
                        </DropdownMenuItem>
                      ))}
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Model selector */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 font-normal" data-testid="button-model-selector">
                    <Sparkles className="w-3 h-3 shrink-0 text-primary/70" />{selectedModelMeta.label}
                    <ChevronDownSm className="w-3 h-3 shrink-0 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[260px]">
                  <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">Anthropic</DropdownMenuLabel>
                  {INSIGHT_MODELS.filter(m => m.provider === "anthropic").map(m => (
                    <DropdownMenuItem key={m.id} onSelect={() => setSelectedModel(m.id)} data-testid={`model-option-${m.id}`} className={selectedModel === m.id ? "font-medium" : ""}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">{m.label}{selectedModel === m.id && <CheckCircle2 className="w-3 h-3 text-primary shrink-0" />}</div>
                        <div className="text-xs text-muted-foreground">{m.note}</div>
                      </div>
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">OpenAI</DropdownMenuLabel>
                  {INSIGHT_MODELS.filter(m => m.provider === "openai").map(m => (
                    <DropdownMenuItem key={m.id} onSelect={() => setSelectedModel(m.id)} data-testid={`model-option-${m.id}`} className={selectedModel === m.id ? "font-medium" : ""}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">{m.label}{selectedModel === m.id && <CheckCircle2 className="w-3 h-3 text-primary shrink-0" />}</div>
                        <div className="text-xs text-muted-foreground">{m.note}</div>
                      </div>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {scopeLakeId && (
                <Badge variant="secondary" className="text-xs h-5 gap-1 pr-1">
                  Scoped to lake
                  <button onClick={() => setScopeLakeId(null)} className="ml-0.5 hover:text-destructive" data-testid="button-clear-scope"><X className="w-2.5 h-2.5" /></button>
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Info className="w-3.5 h-3.5 shrink-0" />
              {scopeLakeId
                ? <span>Queries will use <strong>only</strong> the selected Data Lake as the data source — built-in HR tables are excluded.</span>
                : <span>Prompts are scoped to your HR data and connected data repositories. Select a Data Lake above to query only that source.</span>}
            </div>
          </div>

          {/* Loading state */}
          {queryMutation.isPending && (
            <Card className="border-dashed">
              <CardContent className="py-10 flex flex-col items-center gap-3">
                <Loader2 className="w-8 h-8 animate-spin text-primary/60" />
                <div className="text-sm font-medium">Analysing your data…</div>
                <div className="text-xs text-muted-foreground text-center max-w-sm">
                  Identifying relevant data sources, running queries, and generating AI-powered insights.
                </div>
              </CardContent>
            </Card>
          )}

          {/* Active result from a fresh query */}
          {result && !queryMutation.isPending && (
            <ResultPanel result={result} onDismiss={() => setResult(null)} />
          )}

          {/* Expanded history record */}
          {expandedResult && !result && !queryMutation.isPending && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs text-muted-foreground font-medium">Viewing saved result</div>
                <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setExpandedRecord(null)}>
                  <X className="w-3 h-3 mr-1" />Close
                </Button>
              </div>
              <ResultPanel result={expandedResult} onDismiss={() => setExpandedRecord(null)} />
            </div>
          )}

          {/* My Dashboards grid */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-muted-foreground" />
                <span className="text-sm font-medium">My Dashboards</span>
                {!historyLoading && <Badge variant="outline" className="text-xs">{history.length}</Badge>}
              </div>
              {!historyLoading && history.length > 0 && (
                <span className="text-xs text-muted-foreground">Showing up to 20 recent queries</span>
              )}
            </div>

            {historyLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="h-48 rounded-lg border bg-muted/20 animate-pulse" />
                ))}
              </div>
            ) : history.length === 0 ? (
              <div className="rounded-xl border border-dashed bg-muted/10 py-16 flex flex-col items-center gap-3">
                <BarChart2 className="w-10 h-10 text-muted-foreground opacity-30" />
                <div className="text-center">
                  <p className="text-sm font-medium text-muted-foreground">No dashboards yet</p>
                  <p className="text-xs text-muted-foreground mt-1">Run a query above to create your first insight dashboard.</p>
                </div>
                <div className="space-y-1.5 w-full max-w-lg px-4 mt-2">
                  <div className="text-xs text-muted-foreground text-center font-medium mb-2">Try one of these:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {SUGGESTED_PROMPTS.slice(0, 4).map((p, i) => (
                      <button key={i} onClick={() => { setPrompt(p); textareaRef.current?.focus(); }} className="text-left text-xs px-3 py-2.5 rounded-lg border bg-muted/30 hover:bg-muted/60 hover:border-primary/30 transition-colors" data-testid={`suggestion-${i}`}>
                        <Sparkles className="w-3 h-3 inline mr-1.5 text-primary/60" />{p}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Suggested prompts when there's history */}
                {!result && !queryMutation.isPending && !expandedRecord && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {SUGGESTED_PROMPTS.slice(0, 3).map((p, i) => (
                      <button key={i} onClick={() => { setPrompt(p); textareaRef.current?.focus(); }} className="text-left text-xs px-3 py-2 rounded-lg border bg-muted/20 hover:bg-muted/50 hover:border-primary/30 transition-colors" data-testid={`suggestion-${i}`}>
                        <Sparkles className="w-3 h-3 inline mr-1.5 text-primary/60" />{p}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {history.map(record => (
                    <MiniDashboardCard
                      key={record.id}
                      record={record}
                      onRerun={handleRerun}
                      onDelete={(id) => deleteMutation.mutate(id)}
                      onSchedule={setScheduleTarget}
                      onExpand={setExpandedRecord}
                    />
                  ))}
                </div>
              </>
            )}
          </div>

        </div>
      </ScrollArea>

      {/* Dialogs */}
      {scheduleTarget && (
        <ScheduleDialog
          record={scheduleTarget}
          onClose={() => setScheduleTarget(null)}
          onSuccess={() => setScheduleTarget(null)}
        />
      )}
      {showSchedulesManager && (
        <SchedulesManagerDialog onClose={() => setShowSchedulesManager(false)} />
      )}
    </div>
  );
}
