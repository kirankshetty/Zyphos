import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  Sparkles, Send, Clock, Download, TrendingUp, TrendingDown, Minus,
  AlertTriangle, CheckCircle2, Info, Loader2, BarChart2, Table2,
  FileSpreadsheet, FileText, Image, ChevronDown, ChevronUp, History,
  Database, Lightbulb, X, Code2, ShieldAlert, ShieldCheck, Trash2,
  Layers, ChevronDown as ChevronDownSm,
} from "lucide-react";
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";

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
  resultData?: { analysis?: { tableData?: any[]; tableLabel?: string; insights?: InsightItem[] } };
  executionTimeMs?: number;
  createdAt: string;
}

// ── LLM Model options ─────────────────────────────────────────────────────────
const INSIGHT_MODELS = [
  { id: "claude-opus-4-7",               label: "Claude Opus 4.7",       provider: "anthropic", note: "Most capable · Recommended" },
  { id: "claude-opus-4-5",               label: "Claude Opus 4.5",       provider: "anthropic", note: "High capability" },
  { id: "claude-3-7-sonnet-20250219",    label: "Claude 3.7 Sonnet",     provider: "anthropic", note: "Balanced · Fast" },
  { id: "claude-3-5-sonnet-20241022",    label: "Claude 3.5 Sonnet",     provider: "anthropic", note: "Fast" },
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
  const lines = [
    keys.join(","),
    ...data.map(row => keys.map(k => JSON.stringify(row[k] ?? "")).join(",")),
  ];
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
  const lineH = 22;
  const padding = 24;
  const colW = 180;
  const keys = data.length ? Object.keys(data[0]) : [];
  const rows = data.slice(0, 30);
  const headerLines = [
    "Zyphos — Data Insights",
    new Date().toLocaleString(),
    "",
    summary || "",
    "",
  ];
  const cardLines = cards.map(c => `${c.title}: ${c.value}${c.detail ? " — " + c.detail : ""}`);
  const tableHeaderCount = keys.length ? 1 : 0;
  const totalLines = headerLines.length + (cardLines.length ? cardLines.length + 2 : 0) + tableHeaderCount + rows.length + 2;
  canvas.width = Math.max(900, keys.length * colW + padding * 2);
  canvas.height = totalLines * lineH + padding * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#111827";
  ctx.font = "bold 16px sans-serif";
  let y = padding + 16;
  ctx.fillText("Zyphos — Data Insights Report", padding, y); y += lineH * 1.5;
  ctx.font = "12px sans-serif";
  ctx.fillStyle = "#6b7280";
  ctx.fillText(new Date().toLocaleString(), padding, y); y += lineH * 1.5;
  if (summary) {
    ctx.fillStyle = "#111827";
    ctx.fillText(summary.slice(0, 120) + (summary.length > 120 ? "…" : ""), padding, y); y += lineH * 2;
  }
  if (cardLines.length) {
    ctx.font = "bold 11px sans-serif";
    ctx.fillStyle = "#374151";
    ctx.fillText("KEY METRICS", padding, y); y += lineH;
    ctx.font = "11px sans-serif";
    ctx.fillStyle = "#1d4ed8";
    cardLines.forEach(l => { ctx.fillText(l, padding, y); y += lineH; });
    y += lineH * 0.5;
  }
  if (keys.length) {
    ctx.fillStyle = "#f3f4f6";
    ctx.fillRect(padding - 4, y - 14, canvas.width - padding * 2 + 8, lineH);
    ctx.font = "bold 11px sans-serif";
    ctx.fillStyle = "#374151";
    keys.forEach((k, i) => { ctx.fillText(k, padding + i * colW, y); });
    y += lineH;
    ctx.font = "11px sans-serif";
    ctx.fillStyle = "#111827";
    rows.forEach((row, ri) => {
      if (ri % 2 === 0) { ctx.fillStyle = "#f9fafb"; ctx.fillRect(padding - 4, y - 14, canvas.width - padding * 2 + 8, lineH); ctx.fillStyle = "#111827"; }
      keys.forEach((k, i) => { ctx.fillText(String(row[k] ?? "").slice(0, 24), padding + i * colW, y); });
      y += lineH;
    });
  }
  const link = document.createElement("a");
  link.download = filename + "." + format;
  link.href = canvas.toDataURL("image/" + format, 0.95);
  link.click();
}

function exportPDF(summary: string, cards: InsightCard[], data: any[], filename: string) {
  const lines: string[] = [
    "ZYPHOS DATA INSIGHTS REPORT",
    "=".repeat(60),
    "",
    "SUMMARY",
    "-".repeat(40),
    summary,
    "",
  ];
  if (cards.length) {
    lines.push("KEY METRICS", "-".repeat(40));
    cards.forEach(c => lines.push(`${c.title}: ${c.value}${c.detail ? " — " + c.detail : ""}`));
    lines.push("");
  }
  if (data.length) {
    const keys = Object.keys(data[0]);
    lines.push("DATA TABLE", "-".repeat(40));
    lines.push(keys.join("\t"));
    data.forEach(row => lines.push(keys.map(k => String(row[k] ?? "")).join("\t")));
  }
  const blob = new Blob([lines.join("\n")], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename + ".txt"; a.click();
  URL.revokeObjectURL(url);
}

// ── Inline Chart ───────────────────────────────────────────────────────────────
const CHART_COLORS = ["hsl(var(--primary))", "#22c55e", "#3b82f6", "#f59e0b", "#ef4444", "#a855f7"];

function InlineChart({ data, vizType }: { data: any[]; vizType?: string }) {
  if (!data.length || !vizType || vizType === "table" || vizType === "cards") return null;
  const keys = Object.keys(data[0]);
  const categoryKey = keys.find(k => typeof data[0][k] === "string") || keys[0];
  const valueKeys = keys.filter(k => k !== categoryKey && (typeof data[0][k] === "number" || !isNaN(Number(data[0][k])) && data[0][k] !== null));
  if (!valueKeys.length) return null;

  const chartData = data.slice(0, 20).map(row => {
    const r: Record<string, any> = { name: String(row[categoryKey] ?? "").slice(0, 24) };
    valueKeys.forEach(k => { r[k] = typeof row[k] === "number" ? row[k] : Number(row[k]) || 0; });
    return r;
  });

  const vizLabel: Record<string, string> = { bar: "Bar Chart", line: "Line Chart", pie: "Pie Chart" };

  return (
    <div className="space-y-2" data-testid="panel-inline-chart">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium">
        <BarChart2 className="w-3.5 h-3.5" />
        {vizLabel[vizType] || "Chart"} — {valueKeys[0]}
      </div>
      <div className="w-full h-56 rounded-lg border bg-muted/20 p-2">
        <ResponsiveContainer width="100%" height="100%">
          {vizType === "pie" ? (
            <PieChart>
              <Pie
                data={chartData.map(r => ({ name: r.name, value: r[valueKeys[0]] }))}
                dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80}
                label={({ name, percent }) => `${String(name).slice(0, 12)} (${(percent * 100).toFixed(0)}%)`}
                labelLine={false}
              >
                {chartData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
              </Pie>
              <Tooltip />
            </PieChart>
          ) : vizType === "line" ? (
            <LineChart data={chartData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip />
              {valueKeys.slice(0, 4).map((k, i) => (
                <Line key={k} type="monotone" dataKey={k} stroke={CHART_COLORS[i % CHART_COLORS.length]} dot={false} strokeWidth={2} />
              ))}
            </LineChart>
          ) : (
            <BarChart data={chartData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip />
              {valueKeys.slice(0, 3).map((k, i) => (
                <Bar key={k} dataKey={k} fill={CHART_COLORS[i % CHART_COLORS.length]} radius={[3, 3, 0, 0]} />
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
        <button
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          data-testid="toggle-generated-sql"
        >
          {blockedCount > 0
            ? <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
            : <ShieldCheck className="w-3.5 h-3.5 text-green-500" />
          }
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
                {q.blocked
                  ? <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  : <ShieldCheck className="w-3.5 h-3.5 text-green-500 shrink-0" />
                }
                <span className="font-medium">{q.label}</span>
                <Badge variant="outline" className="text-[10px] py-0">{q.repoId === "builtin" ? "Built-in HR DB" : q.repoId.slice(0, 8)}</Badge>
              </div>
              {q.blocked && <Badge variant="outline" className="text-amber-600 text-[10px] py-0">Blocked</Badge>}
            </div>
            {q.blocked && q.blockReason && (
              <div className="px-3 py-1.5 text-amber-700 dark:text-amber-400 border-b">{q.blockReason}</div>
            )}
            <pre className="px-3 py-2 overflow-x-auto text-[11px] font-mono text-muted-foreground leading-relaxed whitespace-pre-wrap">
              {q.sql}
            </pre>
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
    : /medium/i.test(card.value) ? "text-amber-600 dark:text-amber-400"
    : "text-foreground";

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
              <tr>
                {keys.map(k => (
                  <th key={k} className="text-left px-3 py-2 font-medium text-muted-foreground whitespace-nowrap">{k.replace(/_/g, " ").toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.slice(0, 50).map((row, i) => (
                <tr key={i} className="border-t hover:bg-muted/30 transition-colors" data-testid={`row-insight-${i}`}>
                  {keys.map(k => (
                    <td key={k} className="px-3 py-1.5 whitespace-nowrap">{
                      typeof row[k] === "object" ? JSON.stringify(row[k]) : String(row[k] ?? "—")
                    }</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.length > 50 && (
          <div className="text-center text-xs text-muted-foreground py-2 border-t bg-muted/30">
            Showing 50 of {data.length} rows. Download for full dataset.
          </div>
        )}
      </div>
    </div>
  );
}

// ── Insight Items ──────────────────────────────────────────────────────────────
function InsightList({ insights }: { insights: InsightItem[] }) {
  if (!insights.length) return null;
  const importanceColor = (imp: string) =>
    imp === "high" ? "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
    : imp === "medium" ? "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30"
    : "border-border bg-muted/30";
  const importanceBadge = (imp: string) =>
    imp === "high" ? "destructive" : imp === "medium" ? "secondary" : "outline";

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
          <Download className="w-3.5 h-3.5 mr-1.5" />
          Download
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => exportCSV(tableData, filename)} data-testid="menu-download-csv">
          <FileText className="w-3.5 h-3.5 mr-2" />Download CSV
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportXLSX(tableData, filename)} data-testid="menu-download-xlsx">
          <FileSpreadsheet className="w-3.5 h-3.5 mr-2" />Download XLSX
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportPDF(summary, cards, tableData, filename)} data-testid="menu-download-pdf">
          <FileText className="w-3.5 h-3.5 mr-2" />Download PDF (text)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportImage(tableData, summary, cards, filename, "png")} data-testid="menu-download-png">
          <Image className="w-3.5 h-3.5 mr-2" />Download PNG
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => exportImage(tableData, summary, cards, filename, "jpeg")} data-testid="menu-download-jpeg">
          <Image className="w-3.5 h-3.5 mr-2" />Download JPEG
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── Result Panel ───────────────────────────────────────────────────────────────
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
            <div className="text-xs text-muted-foreground mt-2">
              Data Insights only works with HR operations, recruitment, payroll, attendance, employee management, and connected data repositories.
            </div>
          </div>
          <button onClick={onDismiss} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card ref={containerRef} data-testid="panel-insight-result">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            AI Analysis
            {result.executionTimeMs && (
              <span className="text-xs text-muted-foreground font-normal">({(result.executionTimeMs / 1000).toFixed(1)}s)</span>
            )}
          </CardTitle>
          <div className="flex items-center gap-2">
            <DownloadBar result={result} containerRef={containerRef} />
            <button onClick={onDismiss} className="text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {result.summary && (
          <CardDescription className="text-sm text-foreground/80 leading-relaxed mt-2">
            {result.summary}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-5 pt-0">
        {/* Metric cards */}
        {result.cards && result.cards.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {result.cards.map((c, i) => <MetricCard key={i} card={c} />)}
          </div>
        )}

        {/* Data table */}
        {result.tableData && result.tableData.length > 0 && (
          <InsightTable data={result.tableData} label={result.tableLabel} />
        )}

        {/* Insights / recommendations */}
        {result.insights && result.insights.length > 0 && (
          <InsightList insights={result.insights} />
        )}

        {/* Inline chart (AI-recommended visualization) */}
        {result.tableData && result.tableData.length > 0 && result.vizType && result.vizType !== "table" && (
          <InlineChart data={result.tableData} vizType={result.vizType} />
        )}

        {/* Raw query results (collapsed) */}
        {result.rawQueryResults && result.rawQueryResults.some(r => r.rows.length > 0) && (
          <Collapsible open={rawOpen} onOpenChange={setRawOpen}>
            <CollapsibleTrigger asChild>
              <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors" data-testid="toggle-raw-results">
                <Database className="w-3.5 h-3.5" />
                Raw query results
                {rawOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-3">
              {result.rawQueryResults.map((qr, i) => (
                qr.rows.length > 0 && (
                  <InsightTable key={i} data={qr.rows} label={qr.label} />
                )
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}

        {/* Generated SQL transparency */}
        <GeneratedSQLPanel queries={result.generatedSQL} />
      </CardContent>
    </Card>
  );
}

// ── History Item ───────────────────────────────────────────────────────────────
function HistoryItem({
  record,
  onRerun,
  onDelete,
}: {
  record: HistoryRecord;
  onRerun: (prompt: string) => void;
  onDelete: (id: string) => void;
}) {
  const cards = record.resultCards || [];
  const tableData = record.resultData?.analysis?.tableData || [];
  const insights = record.resultData?.analysis?.insights || [];
  const containerRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fakeResult: InsightResponse = {
    id: record.id,
    isInScope: record.isInScope,
    summary: record.resultSummary || undefined,
    cards,
    insights,
    tableData,
    tableLabel: record.resultData?.analysis ? undefined : undefined,
    executionTimeMs: record.executionTimeMs || undefined,
  };

  return (
    <div className="rounded-lg border bg-muted/20 p-3 space-y-2" data-testid={`history-item-${record.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium line-clamp-2">{record.prompt}</div>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs text-muted-foreground">{new Date(record.createdAt).toLocaleString()}</span>
            {!record.isInScope && <Badge variant="outline" className="text-xs py-0 text-amber-600">Out of scope</Badge>}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            onClick={() => onRerun(record.prompt)}
            data-testid={`button-rerun-${record.id}`}
          >
            Re-run
          </Button>
          {record.isInScope && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() => setExpanded(!expanded)}
              data-testid={`button-expand-history-${record.id}`}
            >
              {expanded ? "Hide" : "View"}
            </Button>
          )}
          {confirmDelete ? (
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="destructive"
                className="h-7 text-xs px-2"
                onClick={() => { onDelete(record.id); setConfirmDelete(false); }}
                data-testid={`button-confirm-delete-${record.id}`}
              >
                Delete
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs px-2"
                onClick={() => setConfirmDelete(false)}
                data-testid={`button-cancel-delete-${record.id}`}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
              onClick={() => setConfirmDelete(true)}
              data-testid={`button-delete-${record.id}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {record.resultSummary && !expanded && (
        <div className="text-xs text-muted-foreground line-clamp-2">{record.resultSummary}</div>
      )}

      {expanded && record.isInScope && (
        <div className="pt-1">
          <ResultPanel result={fakeResult} onDismiss={() => setExpanded(false)} />
        </div>
      )}
    </div>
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const selectedModelMeta = INSIGHT_MODELS.find(m => m.id === selectedModel) ?? INSIGHT_MODELS[0];

  const { data: history = [], isLoading: historyLoading } = useQuery<HistoryRecord[]>({
    queryKey: ["/api/data-insights/history"],
  });

  const { data: allLakes = [] } = useQuery<any[]>({
    queryKey: ["/api/data-lakes"],
    select: (data: any) => (Array.isArray(data) ? data : data?.data ?? []).filter((l: any) => l.status === "active"),
  });

  const queryMutation = useMutation({
    mutationFn: async (p: string) => {
      const body: Record<string, any> = { prompt: p, model: selectedModel };
      if (scopeLakeId) body.scopeLakeId = scopeLakeId;
      const res = await apiRequest("POST", "/api/data-insights/query", body);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Query failed");
      }
      return res.json() as Promise<InsightResponse>;
    },
    onSuccess: (data) => {
      setResult(data);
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
      queryClient.setQueryData<HistoryRecord[]>(
        ["/api/data-insights/history"],
        (old) => (old || []).filter(r => r.id !== id),
      );
      return { previous };
    },
    onError: (_err, _id, context: any) => {
      if (context?.previous) {
        queryClient.setQueryData(["/api/data-insights/history"], context.previous);
      }
      toast({ title: "Delete failed", description: "Could not delete the record.", variant: "destructive" });
    },
    onSuccess: () => {
      toast({ title: "Record deleted", description: "Query history record removed." });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/data-insights/history"] });
    },
  });

  const handleSubmit = () => {
    const p = prompt.trim();
    if (!p) return;
    setResult(null);
    queryMutation.mutate(p);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleSubmit();
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="p-6 pb-4 border-b">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Data Insights</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              AI-powered analytics over your HR data and connected repositories.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Main content */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <ScrollArea className="flex-1">
            <div className="p-6 space-y-6 max-w-4xl">
              {/* Prompt editor */}
              <div className="space-y-3">
                <div className="relative">
                  <Textarea
                    ref={textareaRef}
                    data-testid="textarea-insight-prompt"
                    className="min-h-[120px] resize-none pr-28 text-sm font-medium"
                    placeholder='Ask anything about your HR data…&#10;e.g. "What is the closability score for our open Data Engineer requirement?"'
                    value={prompt}
                    onChange={e => setPrompt(e.target.value)}
                    onKeyDown={handleKeyDown}
                    disabled={queryMutation.isPending}
                  />
                  <div className="absolute bottom-3 right-3 flex items-center gap-2">
                    <span className="text-xs text-muted-foreground hidden sm:block">⌘↵</span>
                    <Button
                      size="sm"
                      onClick={handleSubmit}
                      disabled={!prompt.trim() || queryMutation.isPending}
                      data-testid="button-submit-insight"
                    >
                      {queryMutation.isPending
                        ? <><Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />Analysing…</>
                        : <><Send className="w-3.5 h-3.5 mr-1" />Analyse</>}
                    </Button>
                  </div>
                </div>

                {/* Data source scope + model selectors */}
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Lake scope selector */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs gap-1.5 font-normal"
                        data-testid="button-scope-selector"
                      >
                        <Layers className="w-3 h-3 shrink-0" />
                        {scopeLakeId
                          ? (allLakes.find((l: any) => l.id === scopeLakeId)?.name ?? "Selected Lake")
                          : "All sources"}
                        <ChevronDownSm className="w-3 h-3 shrink-0 opacity-60" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-[200px]">
                      <DropdownMenuItem
                        onSelect={() => setScopeLakeId(null)}
                        data-testid="scope-option-all"
                        className={!scopeLakeId ? "font-medium" : ""}
                      >
                        <Database className="w-3.5 h-3.5 mr-2 opacity-60" />
                        All sources
                        {!scopeLakeId && <CheckCircle2 className="w-3 h-3 ml-auto text-primary" />}
                      </DropdownMenuItem>
                      {allLakes.length > 0 && (
                        <>
                          <div className="px-2 py-1 text-xs text-muted-foreground font-medium">Active Data Lakes</div>
                          {allLakes.map((lake: any) => (
                            <DropdownMenuItem
                              key={lake.id}
                              onSelect={() => setScopeLakeId(lake.id)}
                              data-testid={`scope-option-lake-${lake.id}`}
                              className={scopeLakeId === lake.id ? "font-medium" : ""}
                            >
                              <Layers className="w-3.5 h-3.5 mr-2 text-primary/70" />
                              {lake.name}
                              {scopeLakeId === lake.id && <CheckCircle2 className="w-3 h-3 ml-auto text-primary" />}
                            </DropdownMenuItem>
                          ))}
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* LLM model selector */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs gap-1.5 font-normal"
                        data-testid="button-model-selector"
                      >
                        <Sparkles className="w-3 h-3 shrink-0 text-primary/70" />
                        {selectedModelMeta.label}
                        <ChevronDownSm className="w-3 h-3 shrink-0 opacity-60" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-[260px]">
                      <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">Anthropic</DropdownMenuLabel>
                      {INSIGHT_MODELS.filter(m => m.provider === "anthropic").map(m => (
                        <DropdownMenuItem
                          key={m.id}
                          onSelect={() => setSelectedModel(m.id)}
                          data-testid={`model-option-${m.id}`}
                          className={selectedModel === m.id ? "font-medium" : ""}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              {m.label}
                              {selectedModel === m.id && <CheckCircle2 className="w-3 h-3 text-primary shrink-0" />}
                            </div>
                            <div className="text-xs text-muted-foreground">{m.note}</div>
                          </div>
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="text-xs text-muted-foreground font-medium">OpenAI</DropdownMenuLabel>
                      {INSIGHT_MODELS.filter(m => m.provider === "openai").map(m => (
                        <DropdownMenuItem
                          key={m.id}
                          onSelect={() => setSelectedModel(m.id)}
                          data-testid={`model-option-${m.id}`}
                          className={selectedModel === m.id ? "font-medium" : ""}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              {m.label}
                              {selectedModel === m.id && <CheckCircle2 className="w-3 h-3 text-primary shrink-0" />}
                            </div>
                            <div className="text-xs text-muted-foreground">{m.note}</div>
                          </div>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {scopeLakeId && (
                    <Badge variant="secondary" className="text-xs h-5 gap-1 pr-1">
                      Scoped to lake
                      <button
                        onClick={() => setScopeLakeId(null)}
                        className="ml-0.5 hover:text-destructive"
                        data-testid="button-clear-scope"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </Badge>
                  )}
                </div>

                {/* Scope notice */}
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  {scopeLakeId
                    ? <span>Queries will use <strong>only</strong> the selected Data Lake as the data source — built-in HR tables are excluded.</span>
                    : <span>Prompts are scoped to your HR data and connected data repositories. Select a Data Lake above to query only that source.</span>
                  }
                </div>
              </div>

              {/* Suggested prompts */}
              {!result && !queryMutation.isPending && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">Suggested prompts</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {SUGGESTED_PROMPTS.map((p, i) => (
                      <button
                        key={i}
                        onClick={() => setPrompt(p)}
                        className="text-left text-xs px-3 py-2.5 rounded-lg border bg-muted/30 hover:bg-muted/60 hover:border-primary/30 transition-colors"
                        data-testid={`suggestion-${i}`}
                      >
                        <Sparkles className="w-3 h-3 inline mr-1.5 text-primary/60" />
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}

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

              {/* Result */}
              {result && !queryMutation.isPending && (
                <ResultPanel result={result} onDismiss={() => setResult(null)} />
              )}
            </div>
          </ScrollArea>
        </div>

        {/* History sidebar */}
        <div className="w-80 border-l flex flex-col shrink-0 hidden lg:flex">
          <div className="p-4 border-b">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm font-medium">Recent Queries</span>
              <Badge variant="outline" className="ml-auto text-xs">{history.length}</Badge>
            </div>
          </div>
          <ScrollArea className="flex-1">
            <div className="p-3 space-y-2">
              {historyLoading ? (
                <div className="flex items-center justify-center h-24">
                  <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                </div>
              ) : history.length === 0 ? (
                <div className="text-center text-xs text-muted-foreground py-8">
                  <Clock className="w-6 h-6 mx-auto mb-2 opacity-40" />
                  Your last 3 queries will appear here.
                </div>
              ) : (
                history.map(record => (
                  <HistoryItem
                    key={record.id}
                    record={record}
                    onRerun={(p) => { setPrompt(p); textareaRef.current?.focus(); }}
                    onDelete={(id) => deleteMutation.mutate(id)}
                  />
                ))
              )}
            </div>
          </ScrollArea>
        </div>
      </div>
    </div>
  );
}
