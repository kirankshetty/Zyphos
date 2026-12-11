import { useState, useEffect, useRef, useMemo } from "react";
import {
  BarChart, Bar, LineChart, Line,
  PieChart as RechartsPieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer,
} from "recharts";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { CustomPage, AiAgent, AiOrchestratorWorkflow, PageSection, Integration } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { GenerateWithAI } from "@/components/generate-with-ai";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import {
  FileText,
  Plus,
  MoreVertical,
  Pencil,
  Trash2,
  Sparkles,
  Loader2,
  Eye,
  Globe,
  GlobeLock,
  BarChart3,
  Layout,
  Link2,
  Zap,
  ClipboardPaste,
  Image,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Type,
  Table,
  FormInput,
  PieChart,
  MousePointerClick,
  Bot,
  GitBranch,
  ChevronUp,
  ChevronDown,
  SendHorizontal,
  MessageSquare,
  Copy,
  Check,
  WrapText,
  Wrench,
  Stethoscope,
  Layers,
  ScanSearch,
  ListChecks,
  ToggleLeft,
  ToggleRight,
  RefreshCcw,
  Wand2,
  ArrowUpDown,
  Cable,
  Search,
  LayoutGrid,
  List,
  Users,
  UserPlus,
  UserMinus,
  Briefcase,
  Calendar,
  DollarSign,
  TrendingUp,
  Heart,
  Star,
  Award,
  Activity,
  Clock,
  CheckCircle,
  AlertTriangle,
  Target,
  Package,
  Database,
  Settings,
  ShieldCheck,
  Wallet,
  ClipboardList,
  Building2,
  Phone,
  Mail,
  Lock as LockIcon,
  AppWindow,
} from "lucide-react";
import { Link } from "wouter";

const LUCIDE_ICON_MAP: Record<string, React.ElementType> = {
  Users, UserPlus, UserMinus, Briefcase, Calendar, DollarSign, TrendingUp,
  Heart, Star, Award, Activity, Clock, CheckCircle, AlertTriangle, Target,
  Package, Database, Settings, ShieldCheck, Wallet, ClipboardList, Building2,
  Phone, Mail, BarChart3, FileText, Globe, Layers, Zap, Eye, Bot, Layout,
  Search, ListChecks, Stethoscope, Wrench, GitBranch, PieChart, MessageSquare,
  CheckCircle2, XCircle, RefreshCcw, Sparkles, Cable, Wand2,
};

const COLOR_CYCLE = ["blue","amber","cyan","purple","green","orange","pink","indigo","emerald","teal"] as const;

const MENU_SECTIONS = ["Main", "Administration", "Finance", "Support", "Operations", "Configuration"];
const ICON_OPTIONS = [
  "FileText", "Users", "BarChart3", "ClipboardList", "Settings", "Activity",
  "Calendar", "DollarSign", "Shield", "Briefcase", "Heart", "Star",
  "Package", "Layers", "Database", "Globe", "Award", "TrendingUp",
];

function SectionIcon({ type }: { type: string }) {
  switch (type) {
    case "form": return <FormInput className="h-3.5 w-3.5" />;
    case "table": return <Table className="h-3.5 w-3.5" />;
    case "cards": case "stats": return <Layout className="h-3.5 w-3.5" />;
    case "chart": return <PieChart className="h-3.5 w-3.5" />;
    case "text": return <Type className="h-3.5 w-3.5" />;
    case "actions": return <MousePointerClick className="h-3.5 w-3.5" />;
    default: return <Layout className="h-3.5 w-3.5" />;
  }
}

function PagePreview({ content, eventBindings }: { content: any; eventBindings: any[] }) {
  if (!content || !content.sections) return <p className="text-sm text-muted-foreground">No content defined</p>;

  return (
    <div className="space-y-4" data-testid="page-preview">
      <div className="mb-4">
        <h2 className="text-lg font-semibold">{content.title || "Untitled Page"}</h2>
        {content.subtitle && <p className="text-sm text-muted-foreground">{content.subtitle}</p>}
      </div>
      <div className={`space-y-4 ${content.layout === "two-column" ? "grid grid-cols-2 gap-4 space-y-0" : content.layout === "dashboard-grid" ? "grid grid-cols-2 gap-4 space-y-0" : ""}`}>
        {(content.sections || []).map((section: any, idx: number) => (
          <Card key={section.id || idx} className={
            (content.layout === "two-column" || content.layout === "dashboard-grid") &&
            (section.spanFull === true || (section.type === "table" && section.spanFull !== false) || section.type === "listing")
              ? "col-span-full"
              : ""
          }>
            <CardContent className="p-4">
              {section.title && (
                <div className="flex items-center gap-2 mb-3">
                  <SectionIcon type={section.type} />
                  <h3 className="text-sm font-semibold">{section.title}</h3>
                  <Badge variant="outline" className="text-[10px]">{section.type}</Badge>
                </div>
              )}

              {section.type === "form" && section.fields && (
                <div className="grid grid-cols-2 gap-3">
                  {section.fields.map((field: any) => (
                    <div key={field.id} className="space-y-1">
                      <Label className="text-xs">{field.label} {field.required && <span className="text-red-500">*</span>}</Label>
                      {field.type === "textarea" ? (
                        <Textarea placeholder={field.placeholder} className="text-sm h-16" disabled />
                      ) : field.type === "select" ? (
                        <Select disabled>
                          <SelectTrigger className="text-sm"><SelectValue placeholder={field.placeholder || "Select..."} /></SelectTrigger>
                          <SelectContent>
                            {(field.options || []).map((opt: any) => (
                              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : field.type === "checkbox" ? (
                        <div className="flex items-center gap-2">
                          <input type="checkbox" disabled className="h-4 w-4" />
                          <span className="text-xs text-muted-foreground">{field.placeholder}</span>
                        </div>
                      ) : (
                        <Input type={field.type || "text"} placeholder={field.placeholder} className="text-sm" disabled />
                      )}
                      {field.validation && <p className="text-[10px] text-muted-foreground">{field.validation}</p>}
                    </div>
                  ))}
                </div>
              )}

              {section.type === "table" && section.fields && (
                <div className="border rounded-md overflow-hidden">
                  <div className="bg-muted/50 flex">
                    {section.fields.map((col: any) => (
                      <div key={col.id} className="flex-1 px-3 py-2 text-xs font-medium border-r last:border-r-0">{col.label}</div>
                    ))}
                  </div>
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="flex border-t">
                      {section.fields.map((col: any) => (
                        <div key={col.id} className="flex-1 px-3 py-2">
                          <Skeleton className="h-3 w-3/4" />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {section.type === "list" && section.items && (
                <div className="space-y-2">
                  {section.filters && section.filters.length > 0 && (
                    <div className="flex gap-3 mb-3 pb-3 border-b">
                      {section.filters.map((f: any) => (
                        <div key={f.id} className="space-y-1">
                          <p className="text-[10px] text-muted-foreground">{f.label}</p>
                          <div className="flex items-center gap-1 border rounded px-2 py-1 bg-background min-w-[120px]">
                            <span className="text-xs flex-1">{f.defaultValue || "All"}</span>
                            <svg className="h-3 w-3 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {(section.items || []).map((item: any, i: number) => (
                    <div key={item.id || i} className="flex items-center gap-3 px-3 py-2.5 rounded-lg border bg-card hover:bg-muted/30 transition-colors">
                      <div className="h-9 w-9 rounded-full bg-muted flex items-center justify-center text-xs font-semibold shrink-0 text-muted-foreground">
                        {item.initials || (item.name ? item.name.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase() : "?")}
                      </div>
                      <div className="w-36 min-w-0 shrink-0">
                        <p className="text-sm font-medium leading-tight truncate">{item.name}</p>
                        {item.subtitle && <p className="text-xs text-muted-foreground truncate">{item.subtitle}</p>}
                      </div>
                      {(item.meta || []).map((m: any, mi: number) => (
                        <div key={mi} className="flex-1 min-w-0">
                          <p className="text-[10px] text-muted-foreground leading-none mb-0.5">{m.label}</p>
                          <p className="text-xs font-medium truncate">{m.value}</p>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {(section.type === "cards" || section.type === "stats") && section.items && (
                <div className={`grid gap-3 ${section.columns === 4 ? "grid-cols-4" : section.columns === 3 ? "grid-cols-3" : section.columns === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                  {section.items.map((item: any, itemIdx: number) => {
                    const colorMap: Record<string, { bg: string; border: string; iconBg: string; iconText: string }> = {
                      blue:    { bg: "bg-blue-50 dark:bg-blue-950/30",      border: "border-blue-200 dark:border-blue-800",    iconBg: "bg-blue-200 dark:bg-blue-800",    iconText: "text-blue-700 dark:text-blue-200" },
                      green:   { bg: "bg-green-50 dark:bg-green-950/30",    border: "border-green-200 dark:border-green-800",  iconBg: "bg-green-200 dark:bg-green-800",  iconText: "text-green-700 dark:text-green-200" },
                      amber:   { bg: "bg-amber-50 dark:bg-amber-950/30",    border: "border-amber-200 dark:border-amber-800",  iconBg: "bg-amber-200 dark:bg-amber-800",  iconText: "text-amber-700 dark:text-amber-200" },
                      red:     { bg: "bg-red-50 dark:bg-red-950/30",        border: "border-red-200 dark:border-red-800",      iconBg: "bg-red-200 dark:bg-red-800",      iconText: "text-red-700 dark:text-red-200" },
                      purple:  { bg: "bg-purple-50 dark:bg-purple-950/30",  border: "border-purple-200 dark:border-purple-800",iconBg: "bg-purple-200 dark:bg-purple-800",iconText: "text-purple-700 dark:text-purple-200" },
                      indigo:  { bg: "bg-indigo-50 dark:bg-indigo-950/30",  border: "border-indigo-200 dark:border-indigo-800",iconBg: "bg-indigo-200 dark:bg-indigo-800",iconText: "text-indigo-700 dark:text-indigo-200" },
                      emerald: { bg: "bg-emerald-50 dark:bg-emerald-950/30",border: "border-emerald-200 dark:border-emerald-800",iconBg: "bg-emerald-200 dark:bg-emerald-800",iconText: "text-emerald-700 dark:text-emerald-200" },
                      orange:  { bg: "bg-orange-50 dark:bg-orange-950/30",  border: "border-orange-200 dark:border-orange-800",iconBg: "bg-orange-200 dark:bg-orange-800",iconText: "text-orange-700 dark:text-orange-200" },
                      cyan:    { bg: "bg-cyan-50 dark:bg-cyan-950/30",      border: "border-cyan-200 dark:border-cyan-800",    iconBg: "bg-cyan-200 dark:bg-cyan-800",    iconText: "text-cyan-700 dark:text-cyan-200" },
                      pink:    { bg: "bg-pink-50 dark:bg-pink-950/30",      border: "border-pink-200 dark:border-pink-800",    iconBg: "bg-pink-200 dark:bg-pink-800",    iconText: "text-pink-700 dark:text-pink-200" },
                      teal:    { bg: "bg-teal-50 dark:bg-teal-950/30",      border: "border-teal-200 dark:border-teal-800",    iconBg: "bg-teal-200 dark:bg-teal-800",    iconText: "text-teal-700 dark:text-teal-200" },
                    };
                    const statusBadgeMap: Record<string, string> = {
                      "success":     "bg-green-100 text-green-700 border-green-300 dark:bg-green-900/40 dark:text-green-300",
                      "in-progress": "bg-blue-100 text-blue-700 border-blue-300 dark:bg-blue-900/40 dark:text-blue-300",
                      "warning":     "bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300",
                      "error":       "bg-red-100 text-red-700 border-red-300 dark:bg-red-900/40 dark:text-red-300",
                    };
                    const resolvedColor = item.color || COLOR_CYCLE[itemIdx % COLOR_CYCLE.length];
                    const c = colorMap[resolvedColor] || colorMap.blue;
                    const badgeStyle = item.status ? (statusBadgeMap[item.status] || statusBadgeMap["in-progress"]) : null;
                    const isRichCard = item.status || item.badge || item.description || item.agent || item.subtitle;
                    const IconComp = (item.icon && LUCIDE_ICON_MAP[item.icon]) ? LUCIDE_ICON_MAP[item.icon] : BarChart3;
                    if (isRichCard) {
                      return (
                        <div key={item.id} className={`p-4 rounded-xl border-2 ${c.bg} ${c.border} flex flex-col gap-2 min-h-[120px]`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold leading-tight">{item.title}</p>
                              {item.subtitle && <p className="text-xs text-muted-foreground mt-0.5">{item.subtitle}</p>}
                            </div>
                            {(item.badge || item.status) && badgeStyle && (
                              <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${badgeStyle}`}>
                                {item.badge || item.status}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-bold">{item.value || "—"}</p>
                          {item.description && <p className="text-xs text-muted-foreground leading-snug">{item.description}</p>}
                          {item.agent && (
                            <div className="flex items-center gap-1 mt-auto pt-1 border-t border-current/10">
                              <span className="text-[10px] text-muted-foreground">Agent:</span>
                              <span className="text-[10px] font-medium">{item.agent}</span>
                            </div>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div key={item.id} className={`relative p-4 rounded-xl border ${c.bg} ${c.border} min-h-[90px] overflow-hidden`}>
                        <div className={`absolute top-3 right-3 h-9 w-9 rounded-full flex items-center justify-center ${c.iconBg}`}>
                          <IconComp className={`h-4 w-4 ${c.iconText}`} />
                        </div>
                        <p className="text-2xl font-bold pr-10 mt-1 leading-tight">{item.value || "—"}</p>
                        <p className="text-xs text-muted-foreground mt-1 leading-snug pr-10">{item.title}</p>
                      </div>
                    );
                  })}
                </div>
              )}

              {section.type === "actions" && section.actions && (
                <div className="flex gap-2 flex-wrap">
                  {section.actions.map((action: any) => {
                    const binding = eventBindings?.find((b: any) => b.elementId === action.id);
                    return (
                      <div key={action.id} className="relative">
                        <Button
                          variant={action.variant || "default"}
                          size="sm"
                          disabled
                          data-testid={`preview-action-${action.id}`}
                        >
                          {action.label}
                        </Button>
                        {binding && (
                          <Badge className="absolute -top-2 -right-2 text-[8px] px-1 h-4 bg-purple-600">
                            <Zap className="h-2 w-2 mr-0.5" />
                            {binding.targetType === "agent" ? "AI" : binding.targetType === "page" ? "Pg" : binding.targetType === "integration" ? "API" : binding.targetType === "video" ? "Vid" : "Orch"}
                          </Badge>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {section.type === "chart" && (() => {
                const cd = section.chartData;
                const ct = section.chartType || "bar";

                // ── PIE / DONUT ──────────────────────────────────────────────
                if (ct === "pie" && cd?.labels?.length && cd?.datasets?.length) {
                  const ds0 = cd.datasets[0];
                  const DEFAULT_COLORS = ["#c4b5fd","#93c5fd","#fca5a5","#86efac","#fdba74","#f9a8d4","#6ee7b7"];
                  const pieData = cd.labels.map((label: string, i: number) => ({
                    name: label,
                    value: ds0.data?.[i] ?? 10,
                    color: (ds0.colors?.[i]) || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
                  }));
                  const total = section.centerLabel || pieData.reduce((s: number, d: any) => s + d.value, 0);
                  return (
                    <div>
                      <div className="relative">
                        <ResponsiveContainer width="100%" height={170}>
                          <RechartsPieChart>
                            <Pie data={pieData} cx="50%" cy="50%" innerRadius={48} outerRadius={72}
                              paddingAngle={2} dataKey="value" startAngle={90} endAngle={-270}>
                              {pieData.map((entry: any, i: number) => (
                                <Cell key={i} fill={entry.color} />
                              ))}
                            </Pie>
                            <RechartsTooltip contentStyle={{ fontSize: 10 }} formatter={(v: any, n: any) => [v, n]} />
                          </RechartsPieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                          <div className="text-center">
                            <p className="text-base font-bold leading-none">{typeof total === "number" ? total : String(total).replace(/\s*HOURS\s*/i, "")}</p>
                            <p className="text-[9px] text-muted-foreground mt-0.5">HOURS</p>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 px-1">
                        {pieData.map((d: any, i: number) => (
                          <div key={i} className="flex items-center gap-1">
                            <div className="h-2 w-2 rounded-sm shrink-0" style={{ backgroundColor: d.color }} />
                            <span className="text-[9px] text-muted-foreground">{d.name}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }

                // ── HORIZONTAL BAR ────────────────────────────────────────────
                if (ct === "bar-horizontal" && cd?.labels?.length && cd?.datasets?.length) {
                  const hData = cd.labels.map((label: string, i: number) => {
                    const point: Record<string, any> = { name: label };
                    cd.datasets.forEach((ds: any) => { point[ds.label] = ds.data?.[i] ?? 0; });
                    return point;
                  });
                  const hHeight = Math.max(120, cd.labels.length * 32 + 20);
                  return (
                    <ResponsiveContainer width="100%" height={hHeight}>
                      <BarChart data={hData} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 9 }} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={110} />
                        <RechartsTooltip contentStyle={{ fontSize: 10 }} />
                        {cd.datasets.map((ds: any) => (
                          <Bar key={ds.label} dataKey={ds.label} fill={ds.color || "#1e3a5f"} radius={[0, 3, 3, 0]} maxBarSize={14} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  );
                }

                // ── LINE / AREA ────────────────────────────────────────────────
                if ((ct === "line" || ct === "area") && cd?.labels?.length && cd?.datasets?.length) {
                  const lineData = cd.labels.map((label: string, i: number) => {
                    const point: Record<string, any> = { name: label };
                    cd.datasets.forEach((ds: any) => { point[ds.label] = ds.data?.[i] ?? 0; });
                    return point;
                  });
                  return (
                    <ResponsiveContainer width="100%" height={200}>
                      <LineChart data={lineData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                        <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                        <YAxis tick={{ fontSize: 9 }} />
                        <RechartsTooltip contentStyle={{ fontSize: 10 }} />
                        <Legend iconSize={8} wrapperStyle={{ fontSize: 9 }} />
                        {cd.datasets.map((ds: any) => (
                          <Line key={ds.label} type="monotone" dataKey={ds.label} stroke={ds.color || "#93c5fd"} strokeWidth={2} dot={false} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  );
                }

                // ── VERTICAL BAR (default) ────────────────────────────────────
                if (cd?.labels?.length && cd?.datasets?.length) {
                  const barData = cd.labels.map((label: string, i: number) => {
                    const point: Record<string, any> = { name: label };
                    cd.datasets.forEach((ds: any) => { point[ds.label] = ds.data?.[i] ?? 0; });
                    return point;
                  });
                  return (
                    <ResponsiveContainer width="100%" height={200}>
                      <BarChart data={barData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                        <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                        <YAxis tick={{ fontSize: 9 }} />
                        <RechartsTooltip contentStyle={{ fontSize: 10 }} />
                        <Legend iconSize={8} wrapperStyle={{ fontSize: 9 }} />
                        {cd.datasets.map((ds: any) => (
                          <Bar key={ds.label} dataKey={ds.label} fill={ds.color || "#93c5fd"} radius={[3, 3, 0, 0]} maxBarSize={18} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  );
                }

                return (
                  <div className="h-36 bg-muted/30 rounded-md flex flex-col items-center justify-center gap-2">
                    <PieChart className="h-8 w-8 text-muted-foreground/30" />
                    <p className="text-xs text-muted-foreground">Chart</p>
                  </div>
                );
              })()}

              {section.type === "text" && (
                <p className="text-sm text-muted-foreground">{section.title || "Text content"}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

export default function CustomPagesPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedPage, setSelectedPage] = useState<CustomPage | null>(null);
  const [pendingDeletePageId, setPendingDeletePageId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [figmaUrl, setFigmaUrl] = useState("");
  const [pendingEditorOpen, setPendingEditorOpen] = useState<any>(null);
  const [generatePrompt, setGeneratePrompt] = useState("");
  const capturedGenerationPromptRef = useRef("");
  const [generatePageType, setGeneratePageType] = useState("interface");
  const [generatedDef, setGeneratedDef] = useState<any>(null);
  const [sourceType, setSourceType] = useState("prompt");
  const [pasteContent, setPasteContent] = useState("");
  const [pastedImageBase64, setPastedImageBase64] = useState<string | null>(null);
  const [screenshotImageBase64, setScreenshotImageBase64] = useState<string | null>(null);

  const [editName, setEditName] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPageType, setEditPageType] = useState("interface");
  const [editMenuSection, setEditMenuSection] = useState("Main");
  const [editMenuIcon, setEditMenuIcon] = useState("FileText");
  const [editSectionId, setEditSectionId] = useState("");
  const [editContent, setEditContent] = useState<any>({});
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  const [editEventBindings, setEditEventBindings] = useState<any[]>([]);
  const [editGenerationPrompt, setEditGenerationPrompt] = useState("");
  const [editTab, setEditTab] = useState("design");

  // AI Page Assistant state (Preview tab)
  const [assistMessages, setAssistMessages] = useState<{ role: "user" | "assistant"; content: string; verified?: boolean | null }[]>([]);
  const [assistInput, setAssistInput] = useState("");
  const [assistLoading, setAssistLoading] = useState(false);
  const [assistFixes, setAssistFixes] = useState<Record<number, { description: string; content: any }>>({});
  const [assistApplying, setAssistApplying] = useState<number | null>(null);
  const [assistDiagnoseMode, setAssistDiagnoseMode] = useState(false);
  const [assistQuickPromptsOpen, setAssistQuickPromptsOpen] = useState(false);
  const assistTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [syncingPrompt, setSyncingPrompt] = useState(false);
  const [syncingDesign, setSyncingDesign] = useState(false);

  // Page scanner
  type ScanIssue = {
    id: string; severity: "error" | "warning";
    title: string; description: string; section?: string;
    fix?: { description: string; content?: any; eventBindings?: any[]; generationPrompt?: string };
  };
  const [scanResults, setScanResults] = useState<ScanIssue[]>([]);
  const [scanSummary, setScanSummary] = useState("");
  const [scanLoading, setScanLoading] = useState(false);
  const [scanDone, setScanDone] = useState(false);
  const [scanFixes, setScanFixes] = useState<Record<string, boolean>>({}); // issueId → applying
  const [fixedIssues, setFixedIssues] = useState<Set<string>>(new Set());

  const [bindDialogOpen, setBindDialogOpen] = useState(false);
  const [bindElementId, setBindElementId] = useState("");
  const [bindEventType, setBindEventType] = useState("click");
  const [bindTargetType, setBindTargetType] = useState("agent");
  const [bindTargetId, setBindTargetId] = useState("");
  const [bindTargetSearch, setBindTargetSearch] = useState("");
  const [editingBindingIdx, setEditingBindingIdx] = useState<number | null>(null);

  const { toast } = useToast();

  const { data: allPages = [], isLoading } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });
  // Templates is a native system page managed separately — exclude it from Pages admin
  const pages = allPages.filter((p: any) => p.slug !== "native-templates");

  // Which Custom App each page belongs to. App Studio pages are edited only in App Studio.
  const { data: pageApps = {} } = useQuery<Record<string, { appId: string; appName: string; studio: boolean }>>({
    queryKey: ["/api/app-access/page-apps"],
  });
  const [appFilter, setAppFilter] = useState("all");
  const [studioLocked, setStudioLocked] = useState<{ page: CustomPage; appId: string; appName: string; action: "edit" | "delete" } | null>(null);
  const appOptions = useMemo(() => {
    const m = new Map<string, string>();
    Object.values(pageApps).forEach(a => m.set(a.appId, a.appName));
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [pageApps]);

  const filteredPages = useMemo(() => {
    let result = [...pages];
    if (appFilter === "none") result = result.filter(p => !pageApps[p.id]);
    else if (appFilter !== "all") result = result.filter(p => pageApps[p.id]?.appId === appFilter);
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q)
      );
    }
    result.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "name-desc") return b.name.localeCompare(a.name);
      if (sortBy === "type") return (a.pageType || "").localeCompare(b.pageType || "");
      if (sortBy === "section") return (a.menuSection || "").localeCompare(b.menuSection || "");
      return 0;
    });
    return result;
  }, [pages, searchQuery, sortBy, appFilter, pageApps]);

  const { data: agents = [] } = useQuery<AiAgent[]>({
    queryKey: ["/api/ai-agents?limit=200"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: workflows = [] } = useQuery<AiOrchestratorWorkflow[]>({
    queryKey: ["/api/ai-workflows?limit=200"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: integrations = [] } = useQuery<Integration[]>({
    queryKey: ["/api/integrations?limit=200"],
  });

  const { data: pageSectionsData = [] } = useQuery<PageSection[]>({
    queryKey: ["/api/page-sections?limit=200"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/custom-pages", data);
      return res.json();
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      toast({ title: "Page created successfully" });
      setPendingEditorOpen(created);
    },
    onError: (err: Error) => toast({ title: err.message || "Failed to create page", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/custom-pages/${id}`, data);
      return res.json();
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      setSelectedPage(updated);
      toast({ title: "Page updated" });
    },
    onError: () => toast({ title: "Failed to update page", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/custom-pages/${id}`); },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      setSelectedPage(null);
      toast({ title: "Page deleted" });
    },
    onError: () => toast({ title: "Failed to delete page", variant: "destructive" }),
  });

  const publishMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "publish" | "unpublish" }) => {
      const res = await apiRequest("POST", `/api/custom-pages/${id}/${action}`, {});
      return res.json();
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      setSelectedPage(updated);
      toast({ title: updated.publishStatus === "published" ? "Page published" : "Page unpublished" });
    },
    onError: () => toast({ title: "Failed to update publish status", variant: "destructive" }),
  });

  const generateMutation = useMutation({
    mutationFn: async (data: { prompt: string; pageType: string; imageBase64?: string | null }) => {
      const res = await apiRequest("POST", "/api/custom-pages/generate", data);
      return res.json();
    },
    onSuccess: (data) => {
      setGeneratedDef(data);
      toast({ title: "Page design generated" });
    },
    onError: (err: Error) => toast({ title: err.message || "Failed to generate page", variant: "destructive" }),
  });

  function injectQuickPrompt(prompt: string) {
    setAssistInput(prompt);
    setAssistQuickPromptsOpen(false);
    setTimeout(() => assistTextareaRef.current?.focus(), 50);
  }

  function injectSectionRef(sectionTitle: string) {
    setAssistInput(prev => prev ? `${prev.trim()} — regarding the "${sectionTitle}" section` : `Regarding the "${sectionTitle}" section: `);
    setTimeout(() => assistTextareaRef.current?.focus(), 50);
  }

  async function runFullAudit() {
    const auditPrompt = "Run a comprehensive audit of this page. Check all of the following and fix any issues found: (1) fields that describe conditional visibility in validation text but are missing conditionalOn, (2) event bindings whose elementId does not match any action button id, (3) required fields with no label or placeholder, (4) select fields missing options, (5) any structural problems. Return a fix if you find issues.";
    await sendAssistMessageWith(auditPrompt);
  }

  async function runScan() {
    if (!selectedPage || scanLoading) return;
    setScanLoading(true);
    setScanDone(false);
    setScanResults([]);
    setScanSummary("");
    setFixedIssues(new Set());
    try {
      const res = await apiRequest("POST", `/api/custom-pages/${selectedPage.id}/scan`, {});
      const data = await res.json();
      setScanResults(data.issues || []);
      setScanSummary(data.summary || "");
      setScanDone(true);
    } catch {
      setScanSummary("Scan failed — please try again.");
      setScanDone(true);
    } finally {
      setScanLoading(false);
    }
  }

  async function applyIssueFix(issue: ScanIssue) {
    if (!selectedPage || !issue.fix) return;
    setScanFixes(prev => ({ ...prev, [issue.id]: true }));
    try {
      const payload: Record<string, any> = {};
      if (issue.fix.content) payload.content = issue.fix.content;
      if (issue.fix.eventBindings) {
        // Safety merge: for each incoming binding, spread the existing binding first
        // so no property (outputSectionId, outputTransform, etc.) can be silently lost
        const existing: any[] = (selectedPage.eventBindings as any[]) || [];
        const merged = issue.fix.eventBindings.map((incoming: any) => {
          const existingBinding = existing.find(e => e.elementId === incoming.elementId && e.targetId === incoming.targetId)
            || existing.find(e => e.elementId === incoming.elementId);
          return existingBinding ? { ...existingBinding, ...incoming } : incoming;
        });
        // Also keep any existing bindings not touched by this fix
        const touchedIds = new Set(issue.fix.eventBindings.map((b: any) => b.elementId));
        const untouched = existing.filter(e => !touchedIds.has(e.elementId));
        payload.eventBindings = [...merged, ...untouched];
      }
      if (issue.fix.generationPrompt) payload.generationPrompt = issue.fix.generationPrompt;
      const res = await apiRequest("PATCH", `/api/custom-pages/${selectedPage.id}`, payload);
      const updated = await res.json();
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      setSelectedPage(updated);
      if (updated.content) { setEditContent(updated.content); setJsonText(JSON.stringify(updated.content, null, 2)); setJsonError(false); }
      if (issue.fix.eventBindings) setEditEventBindings(issue.fix.eventBindings);
      if (issue.fix.generationPrompt) setEditGenerationPrompt(issue.fix.generationPrompt);
      setFixedIssues(prev => new Set([...prev, issue.id]));
      toast({ title: `Fixed: ${issue.fix.description}` });
    } catch (err: any) {
      toast({ title: "Fix failed", description: (err as Error).message, variant: "destructive" });
    } finally {
      setScanFixes(prev => ({ ...prev, [issue.id]: false }));
    }
  }

  // Auto-scan when the Preview tab is opened (once per page selection)
  useEffect(() => {
    if (editTab === "preview" && selectedPage && !scanDone && !scanLoading) {
      runScan();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTab, selectedPage?.id]);

  async function syncPromptFromDesign() {
    if (!selectedPage) return;
    setSyncingPrompt(true);
    try {
      const res = await apiRequest("POST", `/api/custom-pages/${selectedPage.id}/assist`, {
        message: "Read the current page design carefully and write an accurate generation prompt that describes exactly what this page does — its purpose, each section (type, title, fields, action buttons), and any special behaviors. The prompt must be detailed enough to re-generate an equivalent page from scratch.",
        history: [],
        mode: "sync-prompt-from-design",
      });
      const data = await res.json();
      const newPrompt = data.fix?.generationPrompt;
      if (newPrompt) {
        setEditGenerationPrompt(newPrompt);
        // Also persist it
        await apiRequest("PATCH", `/api/custom-pages/${selectedPage.id}`, { generationPrompt: newPrompt });
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
        toast({ title: "Prompt synced from design", description: "The Prompt tab now reflects the current page design." });
        setAssistMessages(prev => [...prev,
          { role: "assistant" as const, content: `↑ Synced prompt from design:\n\n${newPrompt}` },
        ]);
      } else {
        toast({ title: "Couldn't derive prompt", description: data.response || "Try again.", variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Sync failed", description: (err as Error).message, variant: "destructive" });
    } finally {
      setSyncingPrompt(false);
    }
  }

  async function applyPromptToDesign() {
    if (!selectedPage || !editGenerationPrompt.trim()) return;
    setSyncingDesign(true);
    try {
      const res = await apiRequest("POST", `/api/custom-pages/${selectedPage.id}/assist`, {
        message: `The generation prompt has been updated to:\n\n"${editGenerationPrompt}"\n\nMake targeted updates to the existing page content to align it with the new prompt. Preserve all existing section IDs where possible and do NOT touch event bindings. Only adjust what needs to change to match the prompt.`,
        history: [],
        mode: "apply-prompt-to-design",
      });
      const data = await res.json();
      const newContent = data.fix?.content;
      const newPrompt = data.fix?.generationPrompt || editGenerationPrompt;
      if (newContent) {
        setEditContent(newContent);
        setJsonText(JSON.stringify(newContent, null, 2));
        setJsonError(false);
        setEditGenerationPrompt(newPrompt);
        await apiRequest("PATCH", `/api/custom-pages/${selectedPage.id}`, { content: newContent, generationPrompt: newPrompt });
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
        toast({ title: "Design updated from prompt", description: "Switch to the Design tab to review the changes." });
        setAssistMessages(prev => [...prev,
          { role: "assistant" as const, content: `↓ Applied prompt changes to design: ${data.response}` },
        ]);
      } else {
        toast({ title: "No design changes needed", description: data.response || "The design already matches the prompt.", });
      }
    } catch (err: any) {
      toast({ title: "Sync failed", description: (err as Error).message, variant: "destructive" });
    } finally {
      setSyncingDesign(false);
    }
  }

  async function sendAssistMessage() {
    if (!assistInput.trim() || !selectedPage) return;
    await sendAssistMessageWith(assistInput.trim());
    setAssistInput("");
  }

  async function sendAssistMessageWith(rawText: string, mode?: string) {
    if (!selectedPage) return;
    const finalText = (assistDiagnoseMode && mode !== "verify")
      ? `[DIAGNOSE & FIX MODE] ${rawText}`
      : rawText;
    const userMsg = { role: "user" as const, content: mode === "verify" ? rawText : rawText };
    const newHistory = [...assistMessages, userMsg];
    setAssistMessages(newHistory);
    setAssistInput("");
    setAssistLoading(true);
    try {
      const res = await apiRequest("POST", `/api/custom-pages/${selectedPage.id}/assist`, {
        message: finalText,
        history: assistMessages,
        mode,
      });
      const data = await res.json();
      const assistantIdx = newHistory.length;
      const verifiedFlag: boolean | null = data.verified ?? null;
      const marker = verifiedFlag === true ? "✓ " : verifiedFlag === false ? "⚠ " : "";
      setAssistMessages([...newHistory, { role: "assistant", content: marker + data.response, verified: verifiedFlag }]);
      if (data.fix) {
        setAssistFixes(prev => ({ ...prev, [assistantIdx]: data.fix }));
      }
    } catch {
      setAssistMessages([...newHistory, { role: "assistant", content: "Sorry, I couldn't process that request. Please try again." }]);
    } finally {
      setAssistLoading(false);
    }
  }

  async function applyAssistFix(msgIdx: number) {
    if (!selectedPage) return;
    const fix = assistFixes[msgIdx];
    if (!fix) return;
    setAssistApplying(msgIdx);
    try {
      const payload: Record<string, any> = {};
      if (fix.content) payload.content = fix.content;
      if (fix.eventBindings) {
        // Safety merge: preserve ALL properties from existing bindings so AI fixes can't strip outputSectionId/outputTransform
        const existing: any[] = (selectedPage.eventBindings as any[]) || [];
        const merged = fix.eventBindings.map((incoming: any) => {
          const existingBinding = existing.find(e => e.elementId === incoming.elementId && e.targetId === incoming.targetId)
            || existing.find(e => e.elementId === incoming.elementId);
          return existingBinding ? { ...existingBinding, ...incoming } : incoming;
        });
        const touchedIds = new Set(fix.eventBindings.map((b: any) => b.elementId));
        const untouched = existing.filter(e => !touchedIds.has(e.elementId));
        payload.eventBindings = [...merged, ...untouched];
      }
      if (fix.generationPrompt) payload.generationPrompt = fix.generationPrompt;
      const res = await apiRequest("PATCH", `/api/custom-pages/${selectedPage.id}`, payload);
      const updated = await res.json();
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      setSelectedPage(updated);
      if (updated.content) {
        setEditContent(updated.content);
        setJsonText(JSON.stringify(updated.content, null, 2));
        setJsonError(false);
      }
      if (fix.generationPrompt) setEditGenerationPrompt(fix.generationPrompt);
      setAssistFixes(prev => {
        const next = { ...prev };
        delete next[msgIdx];
        return next;
      });
      // Append confirmation then auto-verify
      setAssistMessages(prev => [
        ...prev,
        { role: "assistant" as const, content: `Fix applied: ${fix.description}. Running verification…` },
      ]);
      // Auto-verify: re-read the live page and check the fix is complete
      setAssistApplying(null);
      await sendAssistMessageWith(
        `A fix was just applied to this page ("${fix.description}"). Please verify the current page definition is now fully correct. Trace through every button's runtime behavior to confirm everything works end-to-end. Report any remaining issues and provide a fix if needed.`,
        "verify"
      );
    } catch (err: any) {
      setAssistMessages(prev => [
        ...prev,
        { role: "assistant" as const, content: `Failed to apply fix: ${(err as Error).message}` },
      ]);
      setAssistApplying(null);
    }
  }

  function tryEdit(page: CustomPage, action: "edit" | "delete" = "edit") {
    const owner = pageApps[page.id];
    if (owner?.studio) return setStudioLocked({ page, appId: owner.appId, appName: owner.appName, action });
    if (action === "delete") setPendingDeletePageId(page.id);
    else openEditor(page);
  }

  function openEditor(page: CustomPage) {
    setSelectedPage(page);
    setAssistMessages([]);
    setScanResults([]);
    setScanSummary("");
    setScanDone(false);
    setFixedIssues(new Set());
    setAssistInput("");
    setAssistFixes({});
    setAssistApplying(null);
    setEditName(page.name);
    setEditSlug(page.slug);
    setEditDescription(page.description || "");
    setEditPageType(page.pageType);
    setEditMenuSection(page.menuSection);
    setEditMenuIcon(page.menuIcon || "FileText");
    setEditSectionId((page as any).sectionId || "");
    const content = page.content || {};
    setEditContent(content);
    setJsonText(JSON.stringify(content, null, 2));
    setJsonError(false);
    setEditEventBindings((page.eventBindings as any[]) || []);
    setEditGenerationPrompt((page as any).generationPrompt || "");
    // Pages with a nativeUrl are rendered by a React component — open Settings first
    setEditTab((page.content as any)?.nativeUrl ? "settings" : "design");
    setDialogOpen(true);
  }

  async function openCreateFromGenerated() {
    if (!generatedDef) return;
    const baseSlug = (generatedDef.slug || generatedDef.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")).replace(/-+$/, "");
    setGenerateDialogOpen(false);
    setGeneratedDef(null);

    const payload = (slug: string) => ({
      name: generatedDef.name,
      slug,
      description: generatedDef.description || "",
      pageType: generatedDef.pageType || generatePageType,
      menuSection: generatedDef.menuSection || "Main",
      menuIcon: generatedDef.menuIcon || "FileText",
      content: generatedDef.content || {},
      eventBindings: generatedDef.eventBindings || [],
      sourceType,
      generationPrompt: capturedGenerationPromptRef.current || undefined,
    });

    for (let attempt = 0; attempt <= 9; attempt++) {
      const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
      try {
        const res = await apiRequest("POST", "/api/custom-pages", payload(slug));
        const created = await res.json();
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
        queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
        toast({ title: "Page created successfully" });
        setPendingEditorOpen(created);
        return;
      } catch (err: any) {
        if (err.message?.includes("slug already exists") && attempt < 9) {
          continue;
        }
        toast({ title: err.message || "Failed to create page", variant: "destructive" });
        return;
      }
    }
  }

  function saveEdits() {
    if (!selectedPage) return;
    updateMutation.mutate({
      id: selectedPage.id,
      data: {
        name: editName,
        description: editDescription,
        pageType: editPageType,
        menuSection: editMenuSection,
        menuIcon: editMenuIcon,
        sectionId: editSectionId || null,
        content: editContent,
        eventBindings: editEventBindings,
        generationPrompt: editGenerationPrompt || undefined,
      },
    });
  }

  const reGenerateMutation = useMutation({
    mutationFn: async (data: { prompt: string; pageType: string }) => {
      const res = await apiRequest("POST", "/api/custom-pages/generate", data);
      return res.json();
    },
    onSuccess: (data) => {
      const content = data.content || {};
      setEditContent(content);
      setJsonText(JSON.stringify(content, null, 2));
      setJsonError(false);
      setEditEventBindings(data.eventBindings || []);
      toast({ title: "Page regenerated", description: "Review the updated design in the Design and Preview tabs before saving." });
      setEditTab("design");
    },
    onError: (err: Error) => toast({ title: err.message || "Failed to regenerate page", variant: "destructive" }),
  });

  useEffect(() => {
    if (pendingEditorOpen) {
      openEditor(pendingEditorOpen);
      setEditTab("prompt");
      setPendingEditorOpen(null);
    }
  }, [pendingEditorOpen]);

  function buildBindingObject() {
    let targetName = bindTargetId;
    if (bindTargetType === "agent") {
      targetName = agents.find(a => a.id === bindTargetId)?.name ?? bindTargetId;
    } else if (bindTargetType === "orchestrator") {
      targetName = workflows.find(w => w.id === bindTargetId)?.name ?? bindTargetId;
    } else if (bindTargetType === "page") {
      targetName = pages.find(p => p.id === bindTargetId)?.name ?? bindTargetId;
    } else if (bindTargetType === "integration") {
      targetName = integrations.find(i => i.id === bindTargetId)?.name ?? bindTargetId;
    } else if (bindTargetType === "video") {
      targetName = bindTargetId; // URL is its own label
    }
    return {
      elementId: bindElementId,
      eventType: bindEventType,
      targetType: bindTargetType,
      targetId: bindTargetId,
      targetName,
      description: bindTargetType === "video"
        ? `${bindEventType} → Play Video`
        : `${bindEventType} → ${bindTargetType}: ${targetName}`,
    };
  }

  function addEventBinding() {
    if (!bindElementId || !bindTargetId) return;
    const binding = buildBindingObject();
    if (editingBindingIdx !== null) {
      const updated = [...editEventBindings];
      updated[editingBindingIdx] = binding;
      setEditEventBindings(updated);
    } else {
      setEditEventBindings([...editEventBindings, binding]);
    }
    setBindDialogOpen(false);
    setBindElementId("");
    setBindTargetId("");
    setBindTargetSearch("");
    setEditingBindingIdx(null);
  }

  function openEditBinding(idx: number) {
    const b = editEventBindings[idx];
    setBindElementId(b.elementId);
    setBindEventType(b.eventType);
    setBindTargetType(b.targetType);
    setBindTargetId(b.targetId);
    setBindTargetSearch("");
    setEditingBindingIdx(idx);
    setBindDialogOpen(true);
  }

  function removeEventBinding(idx: number) {
    setEditEventBindings(editEventBindings.filter((_, i) => i !== idx));
  }

  function moveBindingUp(idx: number) {
    if (idx === 0) return;
    const updated = [...editEventBindings];
    [updated[idx - 1], updated[idx]] = [updated[idx], updated[idx - 1]];
    setEditEventBindings(updated);
  }

  function moveBindingDown(idx: number) {
    if (idx === editEventBindings.length - 1) return;
    const updated = [...editEventBindings];
    [updated[idx], updated[idx + 1]] = [updated[idx + 1], updated[idx]];
    setEditEventBindings(updated);
  }

  function extractPromptButtonNames(prompt: string): { id: string; label: string; type: string }[] {
    if (!prompt) return [];
    const names: string[] = [];
    const seen = new Set<string>();
    function addName(raw: string) {
      const n = raw.trim();
      const key = n.toLowerCase();
      if (n.length >= 2 && n.length <= 40 && !seen.has(key)) {
        seen.add(key);
        names.push(n);
      }
    }
    // 1. Text within double quotes — user's most explicit intent
    for (const m of prompt.matchAll(/"([^"]{2,40})"/g)) addName(m[1]);
    // 2. One or more consecutive Title-Cased words immediately before "button"
    //    e.g. "Import button" → "Import", "Cancel Import button" → "Cancel Import"
    //    Strips leading articles/conjunctions that are capitalised at sentence start (A, An, The, And, Or)
    const LEADING_STOPWORDS = new Set(["a", "an", "the", "and", "or", "but", "to", "at", "in", "of"]);
    for (const m of prompt.matchAll(/\b([A-Z][a-zA-Z]*(?:\s+[A-Z][a-zA-Z]*)*)\s+button\b/g)) {
      const words = m[1].split(/\s+/);
      // Drop leading stopwords (e.g. "The", "A", "An" at sentence start)
      while (words.length > 1 && LEADING_STOPWORDS.has(words[0].toLowerCase())) words.shift();
      if (words.length > 0 && !LEADING_STOPWORDS.has(words[0].toLowerCase())) {
        addName(words.join(" "));
      }
    }
    return names.map(n => ({ id: n, label: n, type: "button" }));
  }

  function getAllInteractiveElements(): { id: string; label: string; type: string }[] {
    const elements: { id: string; label: string; type: string }[] = [];
    const seenLabels = new Set<string>();

    // 1. Prompt-derived names first — these are the user's exact intent
    for (const btn of extractPromptButtonNames(editGenerationPrompt)) {
      const key = btn.label.toLowerCase();
      if (!seenLabels.has(key)) {
        seenLabels.add(key);
        elements.push(btn);
      }
    }

    // 2. JSON content buttons/fields — add any not already covered by the prompt
    const sections = editContent?.sections || [];
    for (const section of sections) {
      if (Array.isArray(section.actions)) {
        for (const action of section.actions) {
          const key = (action.label || action.id || "").toLowerCase();
          if (action.id && !seenLabels.has(key)) {
            seenLabels.add(key);
            elements.push({ id: action.id, label: action.label || action.id, type: "button" });
          }
        }
      }
      if (Array.isArray(section.fields)) {
        for (const field of section.fields) {
          const key = (field.label || field.id || "").toLowerCase();
          if (field.id && !seenLabels.has(key)) {
            seenLabels.add(key);
            elements.push({ id: field.id, label: field.label || field.id, type: "field" });
          }
        }
      }
    }
    return elements;
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-40" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="custom-pages-page">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <FileText className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">Pages</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => { setGenerateDialogOpen(true); setGeneratePrompt(""); setGeneratedDef(null); setSourceType("prompt"); setPasteContent(""); setPastedImageBase64(null); setScreenshotImageBase64(null); }}
            data-testid="button-generate-page"
          >
            <Sparkles className="h-4 w-4 mr-2" /> Generate with AI
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            placeholder="Search pages…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-ring"
            data-testid="input-search-pages"
          />
        </div>
        {appOptions.length > 0 && (
          <select
            value={appFilter}
            onChange={e => setAppFilter(e.target.value)}
            className="h-9 px-2 text-sm border rounded-md bg-background"
            data-testid="select-filter-app"
            aria-label="Filter by Custom App"
          >
            <option value="all">All pages</option>
            <option value="none">Not in a Custom App</option>
            {appOptions.map(([id, name]) => <option key={id} value={id}>Custom App: {name}</option>)}
          </select>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" data-testid="select-sort-pages" title="Sort">
              <ArrowUpDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {[
              { value: "name", label: "Name (A–Z)" },
              { value: "name-desc", label: "Name (Z–A)" },
              { value: "type", label: "Type" },
              { value: "section", label: "Section" },
            ].map(opt => (
              <DropdownMenuItem key={opt.value} onClick={() => setSortBy(opt.value)} className="gap-2">
                <Check className={`h-3.5 w-3.5 ${sortBy === opt.value ? "opacity-100" : "opacity-0"}`} />
                {opt.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex items-center border rounded-md overflow-hidden">
          <Button variant={viewMode === "grid" ? "default" : "ghost"} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode("grid")} data-testid="button-view-grid-pages">
            <LayoutGrid className="h-4 w-4" />
          </Button>
          <Button variant={viewMode === "list" ? "default" : "ghost"} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode("list")} data-testid="button-view-list-pages">
            <List className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {pages.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <FileText className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-empty-state">No pages yet. Generate one using AI to get started.</p>
          </CardContent>
        </Card>
      ) : filteredPages.length === 0 ? (
        <div className="text-center py-10 text-muted-foreground text-sm" data-testid="text-no-results-pages">
          No pages match your search.
        </div>
      ) : viewMode === "list" ? (
        <div className="space-y-2" data-testid="pages-list-view">
          {filteredPages.map(page => {
            const isNative = (page as any).sourceType === "native";
            return (
              <div key={page.id} className="flex items-center gap-3 p-3 border rounded-lg bg-card hover:bg-muted/30 transition-colors" data-testid={`card-page-${page.id}`}>
                <div className="h-8 w-8 rounded-md flex items-center justify-center flex-shrink-0 bg-primary/10">
                  {page.pageType === "report" ? <BarChart3 className="h-4 w-4 text-primary" /> : <Layout className="h-4 w-4 text-primary" />}
                </div>
                <div className="flex-1 min-w-0">
                  {pageApps[page.id] && (
                    <p className="text-[11px] font-medium text-primary flex items-center gap-1 truncate" data-testid={`text-page-app-${page.id}`}>
                      <AppWindow className="h-3 w-3 shrink-0" />{pageApps[page.id].appName}
                    </p>
                  )}
                  <p className="font-medium text-sm truncate" data-testid={`text-page-name-${page.id}`}>{page.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{page.description || `/${page.slug}`}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge variant="outline" className="text-[10px] hidden sm:inline-flex">{page.menuSection}</Badge>
                  {page.publishStatus === "published"
                    ? <Badge className="bg-emerald-600 text-[10px]">Published</Badge>
                    : <Badge variant="secondary" className="text-[10px]">Draft</Badge>
                  }
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-7 w-7 flex-shrink-0" data-testid={`button-page-menu-${page.id}`}>
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => tryEdit(page)} data-testid={`menu-edit-${page.id}`}><Pencil className="h-4 w-4 mr-2" /> Edit</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => publishMutation.mutate({ id: page.id, action: page.publishStatus === "published" ? "unpublish" : "publish" })} data-testid={`menu-publish-${page.id}`}>
                      {page.publishStatus === "published" ? <><GlobeLock className="h-4 w-4 mr-2" /> Unpublish</> : <><Globe className="h-4 w-4 mr-2" /> Publish</>}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => tryEdit(page, "delete")} className="text-destructive" data-testid={`menu-delete-${page.id}`}><Trash2 className="h-4 w-4 mr-2" /> Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPages.map(page => {
            const isNative = (page as any).sourceType === "native";
            const nativeUrl = (page.content as any)?.nativeUrl || null;
            return (
            <Card key={page.id} className="cursor-pointer hover:shadow-md transition-shadow" data-testid={`card-page-${page.id}`}>
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="h-8 w-8 rounded-md flex items-center justify-center flex-shrink-0 bg-primary/10">
                      {page.pageType === "report" ? <BarChart3 className="h-4 w-4 text-primary" /> : <Layout className="h-4 w-4 text-primary" />}
                    </div>
                    <div className="min-w-0">
                      {pageApps[page.id] && (
                        <p className="text-[11px] font-medium text-primary flex items-center gap-1 truncate" data-testid={`text-page-app-${page.id}`}>
                          <AppWindow className="h-3 w-3 shrink-0" />{pageApps[page.id].appName}
                        </p>
                      )}
                      <h3 className="font-medium text-sm truncate" data-testid={`text-page-name-${page.id}`}>{page.name}</h3>
                      <p className="text-xs text-muted-foreground truncate">{page.description || "No description"}</p>
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7 flex-shrink-0" data-testid={`button-page-menu-${page.id}`}>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => tryEdit(page)} data-testid={`menu-edit-${page.id}`}>
                        <Pencil className="h-4 w-4 mr-2" /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => publishMutation.mutate({ id: page.id, action: page.publishStatus === "published" ? "unpublish" : "publish" })}
                        data-testid={`menu-publish-${page.id}`}
                      >
                        {page.publishStatus === "published"
                          ? <><GlobeLock className="h-4 w-4 mr-2" /> Unpublish</>
                          : <><Globe className="h-4 w-4 mr-2" /> Publish</>
                        }
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => tryEdit(page, "delete")} className="text-destructive" data-testid={`menu-delete-${page.id}`}>
                        <Trash2 className="h-4 w-4 mr-2" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="flex items-center gap-2 mt-3 flex-wrap">
                  {pageApps[page.id] && (
                    <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                      Custom App{pageApps[page.id].studio ? " · App Studio" : ""}
                    </Badge>
                  )}
                  <Badge variant="outline" className="text-[10px]">{page.pageType === "report" ? "Report" : "Interface"}</Badge>
                  <Badge variant="outline" className="text-[10px]">{page.menuSection}</Badge>
                  {page.publishStatus === "published"
                    ? <Badge className="bg-emerald-600 text-[10px]">Published</Badge>
                    : <Badge variant="secondary" className="text-[10px]">Draft</Badge>
                  }
                  {((page.eventBindings as any[]) || []).length > 0 && (
                    <Badge variant="outline" className="text-[10px] border-purple-300 text-purple-600">
                      <Zap className="h-2.5 w-2.5 mr-0.5" /> {((page.eventBindings as any[]) || []).length} binding{((page.eventBindings as any[]) || []).length !== 1 ? "s" : ""}
                    </Badge>
                  )}
                </div>

                <div className="mt-3">
                  <Button variant="outline" size="sm" className="w-full" onClick={() => tryEdit(page)} data-testid={`button-open-editor-${page.id}`}>
                    {pageApps[page.id]?.studio
                      ? <><LockIcon className="h-3.5 w-3.5 mr-1" /> Edit in App Studio</>
                      : <><Eye className="h-3.5 w-3.5 mr-1" /> Open Editor</>}
                  </Button>
                </div>
              </CardContent>
            </Card>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) setSelectedPage(null); }}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-editor-title">
              <div className="flex items-center gap-2">
                <Pencil className="h-5 w-5" />
                Edit Page: {editName}
              </div>
            </DialogTitle>
          </DialogHeader>

          {selectedPage && (selectedPage.content as any)?.nativeUrl && (
            <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-900 px-4 py-3 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
              <p className="text-sm text-blue-800 dark:text-blue-200">
                This page is rendered by a <strong>built-in React component</strong>. The <strong>Design tab</strong> contains a full JSON definition of all sections, stats, charts, and tables so it can be replicated as a custom page. Use <strong>Settings</strong> to update name, description, section assignment, or publish status.
              </p>
            </div>
          )}
          <Tabs value={editTab} onValueChange={setEditTab} className="w-full">
            <TabsList className="grid grid-cols-5 w-full">
              <TabsTrigger value="design" data-testid="tab-design">Design</TabsTrigger>
              <TabsTrigger value="settings" data-testid="tab-settings">Settings</TabsTrigger>
              <TabsTrigger value="bindings" data-testid="tab-bindings">Bindings ({editEventBindings.length})</TabsTrigger>
              <TabsTrigger value="prompt" data-testid="tab-prompt">
                <Sparkles className="h-3.5 w-3.5 mr-1" />Prompt
              </TabsTrigger>
              <TabsTrigger value="preview" data-testid="tab-preview">Preview</TabsTrigger>
            </TabsList>

            <TabsContent value="design" className="space-y-4 mt-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Page Content (JSON)</Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs gap-1.5"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(jsonText);
                          const pretty = JSON.stringify(parsed, null, 2);
                          setJsonText(pretty);
                          setJsonError(false);
                        } catch {
                          setJsonError(true);
                        }
                      }}
                      data-testid="button-format-json"
                    >
                      <WrapText className="w-3.5 h-3.5" />
                      Format
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs gap-1.5"
                      onClick={() => {
                        navigator.clipboard.writeText(jsonText).then(() => {
                          setJsonCopied(true);
                          setTimeout(() => setJsonCopied(false), 2000);
                        });
                      }}
                      data-testid="button-copy-json"
                    >
                      {jsonCopied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {jsonCopied ? "Copied!" : "Copy"}
                    </Button>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs gap-1.5 text-purple-600 border-purple-200 hover:bg-purple-50 dark:border-purple-800 dark:hover:bg-purple-950/30"
                            onClick={syncPromptFromDesign}
                            disabled={syncingPrompt}
                            data-testid="button-sync-prompt-from-design"
                          >
                            {syncingPrompt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUpDown className="w-3.5 h-3.5" />}
                            Sync Prompt
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="text-xs max-w-48">
                          AI reads the current design and rewrites the Prompt tab to accurately describe it
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </div>
                <Textarea
                  value={jsonText}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setJsonText(raw);
                    try {
                      const parsed = JSON.parse(raw);
                      setEditContent(parsed);
                      setJsonError(false);
                    } catch {
                      setJsonError(true);
                    }
                  }}
                  className={`font-mono text-xs min-h-[480px] resize-y leading-relaxed ${jsonError ? "border-red-400 focus-visible:ring-red-400" : ""}`}
                  spellCheck={false}
                  data-testid="input-content-json"
                />
                {jsonError ? (
                  <p className="text-xs text-red-500 flex items-center gap-1">
                    <XCircle className="w-3.5 h-3.5" />
                    Invalid JSON — fix errors before saving. Changes will not be applied until valid.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Edit the page layout and sections directly. Select, copy, and paste freely. Use Format to re-indent.
                  </p>
                )}
              </div>
            </TabsContent>

            <TabsContent value="settings" className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Page Name</Label>
                  <Input value={editName} onChange={(e) => setEditName(e.target.value)} data-testid="input-edit-name" />
                </div>
                <div className="space-y-2">
                  <Label>Slug (URL path)</Label>
                  <Input value={editSlug} disabled className="bg-muted" data-testid="input-edit-slug" />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea value={editDescription} onChange={(e) => setEditDescription(e.target.value)} data-testid="input-edit-description" />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Page Type</Label>
                  <Select value={editPageType} onValueChange={setEditPageType}>
                    <SelectTrigger data-testid="select-edit-page-type"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="interface">Interface</SelectItem>
                      <SelectItem value="report">Report</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Menu Section</Label>
                  <Select value={editMenuSection} onValueChange={setEditMenuSection}>
                    <SelectTrigger data-testid="select-edit-menu-section"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MENU_SECTIONS.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Menu Icon</Label>
                  <Select value={editMenuIcon} onValueChange={setEditMenuIcon}>
                    <SelectTrigger data-testid="select-edit-icon"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ICON_OPTIONS.map(icon => <SelectItem key={icon} value={icon}>{icon}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Section</Label>
                  <Select value={editSectionId || "__none__"} onValueChange={(v) => setEditSectionId(v === "__none__" ? "" : v)}>
                    <SelectTrigger data-testid="select-edit-section"><SelectValue placeholder="No section" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No Section</SelectItem>
                      {pageSectionsData.filter(s => s.status === "active").map(s => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">Assign to a section to group in sidebar</p>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="bindings" className="space-y-4 mt-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-medium text-sm">Event Bindings</h3>
                  <p className="text-xs text-muted-foreground">Link AI Agents or Orchestrator workflows to button clicks and field validations</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => { setBindDialogOpen(true); setBindElementId(""); setBindTargetId(""); setBindEventType("click"); setBindTargetType("agent"); setBindTargetSearch(""); setEditingBindingIdx(null); }} data-testid="button-add-binding">
                  <Plus className="h-4 w-4 mr-1" /> Add Binding
                </Button>
              </div>

              {editEventBindings.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  <Link2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  No event bindings configured
                </div>
              ) : (
                <div className="space-y-2">
                  {editEventBindings.map((binding, idx) => (
                    <Card key={idx} data-testid={`card-binding-${idx}`}>
                      <CardContent className="p-3 flex items-center gap-3">
                        <div className="flex flex-col gap-0.5 flex-shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => moveBindingUp(idx)}
                            disabled={idx === 0}
                            data-testid={`button-move-up-binding-${idx}`}
                            title="Move up"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => moveBindingDown(idx)}
                            disabled={idx === editEventBindings.length - 1}
                            data-testid={`button-move-down-binding-${idx}`}
                            title="Move down"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </Button>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0 w-5 justify-center">
                          <span className="text-xs font-mono text-muted-foreground">{idx + 1}</span>
                        </div>

                        <div className="h-8 w-8 rounded-md bg-purple-100 dark:bg-purple-950/30 flex items-center justify-center flex-shrink-0">
                          {binding.targetType === "agent"
                            ? <Bot className="h-4 w-4 text-purple-600" />
                            : binding.targetType === "page"
                            ? <FileText className="h-4 w-4 text-purple-600" />
                            : binding.targetType === "integration"
                            ? <Cable className="h-4 w-4 text-purple-600" />
                            : <GitBranch className="h-4 w-4 text-purple-600" />}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium">{binding.elementId}</span>
                            <Badge variant="outline" className="text-[10px]">{binding.eventType}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            → {binding.targetType === "agent" ? "AI Agent" : binding.targetType === "page" ? "Page" : binding.targetType === "integration" ? "API Integration" : binding.targetType === "video" ? "Play Video" : "Orchestrator"}{binding.targetType !== "video" && `: ${binding.targetName}`}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => openEditBinding(idx)}
                            data-testid={`button-edit-binding-${idx}`}
                            title="Edit binding"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            onClick={() => removeEventBinding(idx)}
                            data-testid={`button-remove-binding-${idx}`}
                            title="Remove binding"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="prompt" className="space-y-4 mt-4">
              <div className="rounded-lg border bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-900 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <ArrowUpDown className="h-4 w-4 text-purple-600" />
                  <p className="text-sm font-medium text-purple-900 dark:text-purple-100">Two-way sync with AI</p>
                </div>
                <p className="text-xs text-purple-700 dark:text-purple-300">
                  <strong>Design → Prompt:</strong> Use <em>Sync Prompt</em> on the Design tab to have AI derive an accurate prompt from the current design.<br />
                  <strong>Prompt → Design:</strong> Edit the prompt below, then click <em>Apply to Design</em> for targeted AI updates — preserves event bindings. Use <em>Re-generate</em> only if you want a full rebuild.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-generation-prompt">Prompt</Label>
                <Textarea
                  id="edit-generation-prompt"
                  value={editGenerationPrompt}
                  onChange={(e) => setEditGenerationPrompt(e.target.value)}
                  rows={8}
                  placeholder="Describe what you want this page to look like or do..."
                  data-testid="textarea-generation-prompt"
                />
              </div>

              {!editGenerationPrompt && (
                <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                  No prompt was recorded for this page. Add one above to enable AI re-generation.
                </div>
              )}

              <div className="flex justify-between items-center gap-2">
                {selectedPage && (selectedPage as any).sourceType !== "native" && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        onClick={applyPromptToDesign}
                        disabled={!editGenerationPrompt.trim() || syncingDesign}
                        className="gap-1.5 text-purple-600 border-purple-200 hover:bg-purple-50 dark:border-purple-800 dark:hover:bg-purple-950/30"
                        data-testid="button-apply-prompt-to-design"
                      >
                        {syncingDesign ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                        Apply to Design
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-xs max-w-52">
                      AI reads the updated prompt and makes targeted changes to the Design — preserving event bindings. Use instead of Re-generate to avoid losing configurations.
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
                )}
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      updateMutation.mutate({
                        id: selectedPage!.id,
                        data: { generationPrompt: editGenerationPrompt || null },
                      });
                    }}
                    disabled={updateMutation.isPending}
                    data-testid="button-save-prompt-only"
                  >
                    Save Prompt
                  </Button>
                  {selectedPage && (selectedPage as any).sourceType !== "native" && (
                    <Button
                      onClick={() => reGenerateMutation.mutate({ prompt: editGenerationPrompt, pageType: editPageType })}
                      disabled={!editGenerationPrompt.trim() || reGenerateMutation.isPending}
                      data-testid="button-regenerate-page"
                    >
                      {reGenerateMutation.isPending ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Re-generating...</>
                      ) : (
                        <><Sparkles className="h-4 w-4 mr-2" />Re-generate Page</>
                      )}
                    </Button>
                  )}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="preview" className="mt-4 space-y-4">
              <Card>
                <CardContent className="p-6">
                  <PagePreview content={editContent} eventBindings={editEventBindings} />
                </CardContent>
              </Card>

              {/* AI Page Assistant */}
              <Card className="border-purple-200 dark:border-purple-900">
                <CardContent className="p-4 space-y-4">
                  {/* Scanner Section */}
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <ScanSearch className="h-4 w-4 text-purple-600" />
                      <h3 className="text-sm font-semibold">Page Health Check</h3>
                      <div className="ml-auto flex items-center gap-2">
                        {scanDone && (
                          <span className={`text-xs font-medium ${scanResults.filter(i => i.severity === "error" && !fixedIssues.has(i.id)).length > 0 ? "text-red-600" : "text-green-600"}`}>
                            {scanResults.filter(i => !fixedIssues.has(i.id)).length === 0 ? "✓ All clear" : scanSummary}
                          </span>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs gap-1.5"
                          onClick={runScan}
                          disabled={scanLoading}
                          data-testid="button-run-scan"
                        >
                          {scanLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCcw className="h-3 w-3" />}
                          {scanLoading ? "Scanning…" : "Re-scan"}
                        </Button>
                      </div>
                    </div>

                    {/* Scan results */}
                    {scanLoading && (
                      <div className="rounded-lg border bg-muted/20 p-4 flex items-center gap-3 text-xs text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin text-purple-600 flex-shrink-0" />
                        Scanning page configuration for issues…
                      </div>
                    )}

                    {scanDone && !scanLoading && (
                      <div className="space-y-2">
                        {scanResults.filter(i => !fixedIssues.has(i.id)).length === 0 ? (
                          <div className="rounded-lg border border-green-200 bg-green-50 dark:bg-green-950/20 dark:border-green-900 p-3 flex items-center gap-2.5 text-xs text-green-800 dark:text-green-200">
                            <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-green-600" />
                            No issues found — this page is fully configured correctly.
                          </div>
                        ) : (
                          scanResults.filter(i => !fixedIssues.has(i.id)).map(issue => (
                            <div key={issue.id} className={`rounded-lg border p-3 space-y-1.5 ${
                              issue.severity === "error"
                                ? "border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-900"
                                : "border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900"
                            }`} data-testid={`issue-card-${issue.id}`}>
                              <div className="flex items-start gap-2">
                                <Badge variant="outline" className={`text-[10px] px-1.5 py-0 mt-0.5 flex-shrink-0 ${
                                  issue.severity === "error" ? "border-red-400 text-red-700 bg-red-100 dark:bg-red-900/40 dark:text-red-300" : "border-amber-400 text-amber-700 bg-amber-100 dark:bg-amber-900/40 dark:text-amber-300"
                                }`}>
                                  {issue.severity === "error" ? "Error" : "Warning"}
                                </Badge>
                                <span className="text-xs font-medium leading-tight">{issue.title}</span>
                              </div>
                              {issue.section && (
                                <p className="text-[10px] text-muted-foreground ml-8">Affects: {issue.section}</p>
                              )}
                              <p className="text-xs text-muted-foreground leading-relaxed ml-8">{issue.description}</p>
                              {issue.fix && (
                                <div className="ml-8 pt-0.5">
                                  <Button
                                    size="sm"
                                    className={`h-6 px-2.5 text-[11px] gap-1 ${
                                      issue.severity === "error"
                                        ? "bg-red-600 hover:bg-red-700 text-white"
                                        : "bg-amber-600 hover:bg-amber-700 text-white"
                                    }`}
                                    onClick={() => applyIssueFix(issue)}
                                    disabled={!!scanFixes[issue.id]}
                                    data-testid={`button-fix-issue-${issue.id}`}
                                  >
                                    {scanFixes[issue.id] ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Wrench className="h-2.5 w-2.5" />}
                                    {scanFixes[issue.id] ? "Fixing…" : `Fix: ${issue.fix.description}`}
                                  </Button>
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* Divider */}
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-px bg-border" />
                    <span className="text-[10px] text-muted-foreground">Ask the assistant</span>
                    <div className="flex-1 h-px bg-border" />
                  </div>

                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <Bot className="h-4 w-4 text-purple-600" />
                      <h3 className="text-sm font-semibold">AI Assistant</h3>
                      <span className="text-xs text-muted-foreground ml-auto">Follow-up questions or custom fixes</span>
                    </div>

                  {/* Message history */}
                  <div className="rounded-lg border bg-muted/20 p-3 mb-3 min-h-[60px] max-h-48 overflow-y-auto space-y-3">
                    {assistMessages.length === 0 ? (
                      <div className="text-center text-xs text-muted-foreground py-3">
                        <MessageSquare className="h-5 w-5 mx-auto mb-1.5 opacity-40" />
                        Ask about a specific section, binding, or behaviour
                      </div>
                    ) : (
                      assistMessages.map((msg, i) => (
                        <div key={i} className={`flex gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                          {msg.role === "assistant" && (
                            <div className={`h-6 w-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${
                              msg.verified === true
                                ? "bg-green-100 dark:bg-green-950/50"
                                : msg.verified === false
                                ? "bg-amber-100 dark:bg-amber-950/50"
                                : "bg-purple-100 dark:bg-purple-950/50"
                            }`}>
                              <Bot className={`h-3.5 w-3.5 ${
                                msg.verified === true ? "text-green-600" : msg.verified === false ? "text-amber-600" : "text-purple-600"
                              }`} />
                            </div>
                          )}
                          <div className="max-w-[85%] flex flex-col gap-1.5">
                            <div className={`rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                              msg.role === "user"
                                ? "bg-primary text-primary-foreground"
                                : msg.verified === true
                                ? "bg-green-50 dark:bg-green-950/30 border border-green-300 dark:border-green-800 text-green-900 dark:text-green-100"
                                : msg.verified === false
                                ? "bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100"
                                : "bg-background border"
                            }`}>
                              {msg.content}
                            </div>
                            {msg.role === "assistant" && assistFixes[i] && (
                              <Button
                                size="sm"
                                variant="default"
                                className="self-start text-xs h-7 px-2.5 bg-purple-600 hover:bg-purple-700 text-white gap-1.5"
                                onClick={() => applyAssistFix(i)}
                                disabled={assistApplying === i}
                                data-testid={`button-apply-fix-${i}`}
                              >
                                {assistApplying === i ? (
                                  <><Loader2 className="h-3 w-3 animate-spin" /> Applying…</>
                                ) : (
                                  <><Wrench className="h-3 w-3" /> Apply Fix: {assistFixes[i].description}</>
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                    {assistLoading && (
                      <div className="flex gap-2 justify-start">
                        <div className="h-6 w-6 rounded-full bg-purple-100 dark:bg-purple-950/50 flex items-center justify-center flex-shrink-0">
                          <Loader2 className="h-3.5 w-3.5 text-purple-600 animate-spin" />
                        </div>
                        <div className="bg-background border rounded-lg px-3 py-2 text-xs text-muted-foreground">Thinking...</div>
                      </div>
                    )}
                  </div>

                  {/* Enhanced input area */}
                  <TooltipProvider delayDuration={300}>
                    <div className={`rounded-lg border bg-background transition-colors ${assistDiagnoseMode ? "border-purple-400 ring-1 ring-purple-300" : "border-input"}`}>
                      <Textarea
                        ref={assistTextareaRef}
                        className="text-sm min-h-[64px] max-h-32 resize-none border-0 shadow-none focus-visible:ring-0 rounded-b-none"
                        placeholder={assistDiagnoseMode ? "Describe what to diagnose and fix…" : "Ask about bindings, sections, or describe an issue…"}
                        value={assistInput}
                        onChange={e => setAssistInput(e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendAssistMessage(); } }}
                        disabled={assistLoading}
                        data-testid="input-page-assistant"
                      />

                      {/* Bottom toolbar */}
                      <div className="flex items-center gap-1 px-2 py-1.5 border-t">
                        {/* + Quick prompts */}
                        <Popover open={assistQuickPromptsOpen} onOpenChange={setAssistQuickPromptsOpen}>
                          <PopoverTrigger asChild>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" data-testid="button-assistant-quick-prompts">
                                  <Plus className="h-4 w-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top">Quick prompts</TooltipContent>
                            </Tooltip>
                          </PopoverTrigger>
                          <PopoverContent side="top" align="start" className="w-72 p-1">
                            <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground px-2 py-1">Diagnostic Questions</DropdownMenuLabel>
                            {[
                              { icon: <ScanSearch className="h-3.5 w-3.5" />, label: "Full page health check", prompt: "Are there any issues with this page? Check bindings, conditional fields, and structure." },
                              { icon: <Link2 className="h-3.5 w-3.5" />, label: "Verify event bindings", prompt: "Are all event bindings configured correctly? List any that are missing or broken." },
                              { icon: <GitBranch className="h-3.5 w-3.5" />, label: "Check conditional visibility", prompt: "Check all fields for conditional visibility rules. Are any using validation text instead of conditionalOn?" },
                              { icon: <Layers className="h-3.5 w-3.5" />, label: "Explain page structure", prompt: "Explain each section and field on this page and what it does." },
                              { icon: <MousePointerClick className="h-3.5 w-3.5" />, label: "Simulate all actions", prompt: "Simulate what happens when each action button is clicked, based on its event binding." },
                              { icon: <ListChecks className="h-3.5 w-3.5" />, label: "Check required fields", prompt: "Are there any required fields missing labels, placeholders, or validation? List them." },
                            ].map(item => (
                              <button
                                key={item.label}
                                className="flex items-center gap-2 w-full px-2 py-1.5 text-xs rounded hover:bg-muted text-left"
                                onClick={() => injectQuickPrompt(item.prompt)}
                                data-testid={`button-quick-prompt-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                              >
                                <span className="text-muted-foreground">{item.icon}</span>
                                {item.label}
                              </button>
                            ))}
                          </PopoverContent>
                        </Popover>

                        {/* Section picker */}
                        {(() => {
                          const sections = (typeof editContent === "object" && editContent !== null)
                            ? ((editContent as any).sections || [])
                            : [];
                          return sections.length > 0 ? (
                            <DropdownMenu>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" data-testid="button-assistant-section-picker">
                                      <Layers className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                </TooltipTrigger>
                                <TooltipContent side="top">Focus on a section</TooltipContent>
                              </Tooltip>
                              <DropdownMenuContent side="top" align="start" className="w-56">
                                <DropdownMenuLabel className="text-xs">Ask about a section</DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {sections.map((s: any) => (
                                  <DropdownMenuItem key={s.id} className="text-xs" onClick={() => injectSectionRef(s.title || s.id)}>
                                    {s.title || s.id}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null;
                        })()}

                        {/* Diagnose mode toggle */}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className={`h-7 px-2 text-xs gap-1 ${assistDiagnoseMode ? "text-purple-600 font-semibold" : "text-muted-foreground"}`}
                              onClick={() => setAssistDiagnoseMode(m => !m)}
                              data-testid="button-assistant-diagnose-mode"
                            >
                              {assistDiagnoseMode ? <ToggleRight className="h-3.5 w-3.5" /> : <ToggleLeft className="h-3.5 w-3.5" />}
                              Diagnose
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            {assistDiagnoseMode ? "Diagnose & Fix mode ON — AI will return fixable patches" : "Enable Diagnose & Fix mode"}
                          </TooltipContent>
                        </Tooltip>

                        {/* Full audit */}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-purple-600"
                              onClick={runFullAudit}
                              disabled={assistLoading}
                              data-testid="button-assistant-full-audit"
                            >
                              <Stethoscope className="h-4 w-4" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">Run full page audit</TooltipContent>
                        </Tooltip>

                        <div className="flex-1" />

                        {/* Send */}
                        <Button
                          size="sm"
                          className="h-7 px-3 gap-1.5"
                          onClick={sendAssistMessage}
                          disabled={!assistInput.trim() || assistLoading}
                          data-testid="button-page-assistant-send"
                        >
                          {assistLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SendHorizontal className="h-3.5 w-3.5" />}
                          Send
                        </Button>
                      </div>
                    </div>
                  </TooltipProvider>
                  </div>{/* end Ask the assistant section */}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          <div className="flex gap-2 justify-end mt-4">
            {selectedPage && (
              <Button
                variant={selectedPage.publishStatus === "published" ? "outline" : "default"}
                onClick={() => publishMutation.mutate({ id: selectedPage.id, action: selectedPage.publishStatus === "published" ? "unpublish" : "publish" })}
                disabled={publishMutation.isPending}
                data-testid="button-editor-publish"
              >
                {selectedPage.publishStatus === "published"
                  ? <><GlobeLock className="h-4 w-4 mr-2" /> Unpublish</>
                  : <><Globe className="h-4 w-4 mr-2" /> Publish</>
                }
              </Button>
            )}
            <Button onClick={saveEdits} disabled={updateMutation.isPending} data-testid="button-save-page">
              {updateMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={bindDialogOpen} onOpenChange={(open) => { setBindDialogOpen(open); if (!open) { setEditingBindingIdx(null); setBindTargetSearch(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingBindingIdx !== null ? "Edit Event Binding" : "Add Event Binding"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Element</Label>
              {getAllInteractiveElements().length > 0 ? (
                <Select value={bindElementId} onValueChange={setBindElementId}>
                  <SelectTrigger data-testid="select-bind-element"><SelectValue placeholder="Select element" /></SelectTrigger>
                  <SelectContent>
                    {getAllInteractiveElements().map(el => (
                      <SelectItem key={el.id} value={el.id}>{el.label} ({el.type})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input value={bindElementId} onChange={(e) => setBindElementId(e.target.value)} placeholder="Element ID" data-testid="input-bind-element" />
              )}
            </div>
            <div className="space-y-2">
              <Label>Event Type</Label>
              <Select value={bindEventType} onValueChange={setBindEventType}>
                <SelectTrigger data-testid="select-bind-event"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="click">Click</SelectItem>
                  <SelectItem value="submit">Submit</SelectItem>
                  <SelectItem value="validate">Validate</SelectItem>
                  <SelectItem value="change">Change</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Target Type</Label>
              <Select value={bindTargetType} onValueChange={(val) => { setBindTargetType(val); setBindTargetId(""); setBindTargetSearch(""); }}>
                <SelectTrigger data-testid="select-bind-target-type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="agent">AI Agent</SelectItem>
                  <SelectItem value="orchestrator">Orchestrator Workflow</SelectItem>
                  <SelectItem value="page">Page</SelectItem>
                  <SelectItem value="integration">API Integration</SelectItem>
                  <SelectItem value="video">Play Video</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>
                {bindTargetType === "agent" ? "AI Agent"
                  : bindTargetType === "page" ? "Page"
                  : bindTargetType === "integration" ? "API Integration"
                  : bindTargetType === "video" ? "Video URL"
                  : "Orchestrator Workflow"}
              </Label>
              {bindTargetType === "video" ? (
                <div className="space-y-1">
                  <Input
                    placeholder="YouTube, Vimeo, Google Drive (file), or direct .mp4/.webm URL"
                    value={bindTargetId}
                    onChange={e => setBindTargetId(e.target.value)}
                    className="text-sm"
                    data-testid="input-bind-video-url"
                  />
                  <p className="text-xs text-muted-foreground">
                    Supports YouTube, Vimeo, Google Drive video files, and direct MP4 / WebM links. Note: Google Drive <em>folder</em> links are not playable — use a shareable file link instead.
                  </p>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Input
                      placeholder={`Search ${bindTargetType === "agent" ? "agents" : bindTargetType === "page" ? "pages" : bindTargetType === "integration" ? "integrations" : "workflows"}...`}
                      value={bindTargetSearch}
                      onChange={e => setBindTargetSearch(e.target.value)}
                      className="text-sm mb-1.5 pr-8"
                      data-testid="input-bind-target-search"
                    />
                    {bindTargetSearch && (
                      <button
                        className="absolute right-2 top-2 text-muted-foreground hover:text-foreground"
                        onClick={() => setBindTargetSearch("")}
                        tabIndex={-1}
                        type="button"
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {(() => {
                    const q = bindTargetSearch.toLowerCase();
                    const filteredAgents = agents.filter(a =>
                      a.name.toLowerCase().includes(q) || (a.module || "").toLowerCase().includes(q)
                    );
                    const filteredWorkflows = workflows.filter(w =>
                      w.name.toLowerCase().includes(q)
                    );
                    const filteredPages = pages.filter(p =>
                      p.name.toLowerCase().includes(q) || (p.slug || "").toLowerCase().includes(q)
                    );
                    const filteredIntegrations = integrations.filter(i =>
                      i.name.toLowerCase().includes(q) || (i.baseUrl || "").toLowerCase().includes(q)
                    );
                    const items = bindTargetType === "agent" ? filteredAgents
                      : bindTargetType === "page" ? filteredPages
                      : bindTargetType === "integration" ? filteredIntegrations
                      : filteredWorkflows;
                    const emptyLabel = bindTargetType === "agent" ? "agents"
                      : bindTargetType === "page" ? "pages"
                      : bindTargetType === "integration" ? "integrations"
                      : "workflows";

                    if (items.length === 0) {
                      return (
                        <p className="text-xs text-muted-foreground text-center py-3 border rounded-md">
                          No {emptyLabel} match "{bindTargetSearch}"
                        </p>
                      );
                    }

                    return (
                      <Select value={bindTargetId} onValueChange={setBindTargetId}>
                        <SelectTrigger data-testid="select-bind-target">
                          <SelectValue placeholder="Select target" />
                        </SelectTrigger>
                        <SelectContent>
                          {bindTargetType === "agent"
                            ? filteredAgents.map(a => (
                                <SelectItem key={a.id} value={a.id}>
                                  <span className="font-medium">{a.name}</span>
                                  {a.module && <span className="text-muted-foreground ml-1 text-xs">({a.module})</span>}
                                </SelectItem>
                              ))
                            : bindTargetType === "page"
                            ? filteredPages.map(p => (
                                <SelectItem key={p.id} value={p.id}>
                                  <span className="font-medium">{p.name}</span>
                                  {p.slug && <span className="text-muted-foreground ml-1 text-xs">/{p.slug}</span>}
                                </SelectItem>
                              ))
                            : bindTargetType === "integration"
                            ? filteredIntegrations.map(i => (
                                <SelectItem key={i.id} value={i.id}>
                                  <span className="font-medium">{i.name}</span>
                                  <span className="text-muted-foreground ml-1 text-xs">{i.method} {i.baseUrl}</span>
                                </SelectItem>
                              ))
                            : filteredWorkflows.map(w => (
                                <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                              ))
                          }
                        </SelectContent>
                      </Select>
                    );
                  })()}
                </>
              )}
            </div>
            <Button className="w-full" onClick={addEventBinding} disabled={!bindElementId || !bindTargetId} data-testid="button-submit-binding">
              {editingBindingIdx !== null ? "Update Binding" : "Add Binding"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={generateDialogOpen} onOpenChange={setGenerateDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-generate-page-title">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                Create New Page
              </div>
            </DialogTitle>
          </DialogHeader>

          {!generatedDef ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Source</Label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { value: "prompt", label: "AI Prompt", icon: Sparkles },
                    { value: "paste", label: "Copy/Paste", icon: ClipboardPaste },
                    { value: "screenshot", label: "Screenshot", icon: Image },
                    { value: "figma", label: "Figma Link", icon: ExternalLink },
                  ].map(s => (
                    <Button
                      key={s.value}
                      variant={sourceType === s.value ? "default" : "outline"}
                      size="sm"
                      onClick={() => setSourceType(s.value)}
                      className="flex-col h-auto py-3 gap-1"
                      data-testid={`button-source-${s.value}`}
                    >
                      <s.icon className="h-4 w-4" />
                      <span className="text-xs">{s.label}</span>
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Page Type</Label>
                <Select value={generatePageType} onValueChange={setGeneratePageType}>
                  <SelectTrigger data-testid="select-generate-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="interface">User Interface</SelectItem>
                    <SelectItem value="report">Report / Data Listing</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {sourceType === "prompt" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Describe the page you want to create</Label>
                    <GenerateWithAI
                      type="page-description"
                      onGenerate={(text) => setGeneratePrompt(text)}
                    />
                  </div>
                  <Textarea
                    value={generatePrompt}
                    onChange={(e) => setGeneratePrompt(e.target.value)}
                    placeholder="e.g., Create an employee onboarding form with fields for personal details, emergency contact, bank information, and document upload. Include a progress tracker and submit button."
                    className="min-h-[120px]"
                    data-testid="input-generate-prompt"
                  />
                </div>
              )}

              {sourceType === "paste" && (
                <div className="space-y-3">
                  <Label>Paste text, HTML/markup, or an image (Ctrl+V)</Label>
                  <div
                    className="relative border-2 border-dashed rounded-lg p-4 transition-colors focus-within:border-primary hover:border-primary/50 cursor-text"
                    onPaste={(e) => {
                      const items = e.clipboardData?.items;
                      if (items) {
                        for (let i = 0; i < items.length; i++) {
                          if (items[i].type.startsWith("image/")) {
                            e.preventDefault();
                            const file = items[i].getAsFile();
                            if (file) {
                              const reader = new FileReader();
                              reader.onload = (ev) => {
                                const base64 = ev.target?.result as string;
                                setPastedImageBase64(base64);
                                setGeneratePrompt("Generate a page matching this pasted UI screenshot");
                              };
                              reader.readAsDataURL(file);
                            }
                            return;
                          }
                        }
                      }
                    }}
                    data-testid="paste-zone"
                  >
                    {pastedImageBase64 ? (
                      <div className="space-y-2">
                        <div className="relative inline-block">
                          <img
                            src={pastedImageBase64}
                            alt="Pasted screenshot"
                            className="max-h-48 rounded-md border object-contain"
                            data-testid="img-pasted-preview"
                          />
                          <Button
                            variant="destructive"
                            size="icon"
                            className="absolute -top-2 -right-2 h-6 w-6 rounded-full"
                            onClick={() => { setPastedImageBase64(null); setGeneratePrompt(""); }}
                            data-testid="button-remove-pasted-image"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <p className="text-xs text-emerald-600 flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" /> Image pasted — the AI will analyze this screenshot
                        </p>
                        <div className="space-y-1">
                          <Label className="text-xs">Additional instructions (optional)</Label>
                          <Textarea
                            value={generatePrompt === "Generate a page matching this pasted UI screenshot" ? "" : generatePrompt}
                            onChange={(e) => setGeneratePrompt(e.target.value || "Generate a page matching this pasted UI screenshot")}
                            placeholder="Add any additional instructions about what you want from this screenshot..."
                            className="min-h-[60px] text-sm"
                            data-testid="input-paste-instructions"
                          />
                        </div>
                      </div>
                    ) : (
                      <Textarea
                        value={pasteContent}
                        onChange={(e) => { setPasteContent(e.target.value); setGeneratePrompt(e.target.value); }}
                        placeholder="Paste your UI description, HTML structure, component markup, or paste an image (Ctrl+V / Cmd+V)..."
                        className="min-h-[120px] font-mono text-xs border-0 p-0 focus-visible:ring-0 shadow-none resize-none"
                        data-testid="input-paste-content"
                      />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">You can paste text or an image directly. Images will be analyzed by AI to generate a matching page layout.</p>
                </div>
              )}

              {sourceType === "screenshot" && (
                <div className="space-y-3">
                  <Label>Upload a screenshot</Label>
                  {screenshotImageBase64 ? (
                    <div className="space-y-3">
                      <div className="relative inline-block">
                        <img
                          src={screenshotImageBase64}
                          alt="Uploaded screenshot"
                          className="max-h-56 rounded-md border object-contain"
                          data-testid="img-screenshot-preview"
                        />
                        <Button
                          variant="destructive"
                          size="icon"
                          className="absolute -top-2 -right-2 h-6 w-6 rounded-full"
                          onClick={() => { setScreenshotImageBase64(null); setGeneratePrompt(""); }}
                          data-testid="button-remove-screenshot"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <p className="text-xs text-emerald-600 flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Screenshot uploaded — the AI will analyze this image
                      </p>
                      <div className="space-y-1">
                        <Label className="text-xs">Additional instructions (optional)</Label>
                        <Textarea
                          value={generatePrompt === "Generate a page matching this uploaded UI screenshot" ? "" : generatePrompt}
                          onChange={(e) => setGeneratePrompt(e.target.value || "Generate a page matching this uploaded UI screenshot")}
                          placeholder="Add any additional context or specific instructions about how the page should be generated from this screenshot..."
                          className="min-h-[60px] text-sm"
                          data-testid="input-screenshot-instructions"
                        />
                      </div>
                    </div>
                  ) : (
                    <label
                      className="flex flex-col items-center justify-center gap-3 border-2 border-dashed rounded-lg p-8 cursor-pointer transition-colors hover:border-primary/50 hover:bg-muted/30"
                      data-testid="label-screenshot-upload"
                    >
                      <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center">
                        <Image className="h-6 w-6 text-muted-foreground" />
                      </div>
                      <div className="text-center">
                        <p className="text-sm font-medium">Click to upload a screenshot</p>
                        <p className="text-xs text-muted-foreground mt-1">Supports PNG, JPG, JPEG, WebP</p>
                      </div>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => {
                              const base64 = ev.target?.result as string;
                              setScreenshotImageBase64(base64);
                              setGeneratePrompt("Generate a page matching this uploaded UI screenshot");
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                        data-testid="input-screenshot-file"
                      />
                    </label>
                  )}
                </div>
              )}

              {sourceType === "figma" && (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>Figma File URL</Label>
                    <Input
                      value={figmaUrl}
                      onChange={(e) => setFigmaUrl(e.target.value)}
                      placeholder="https://www.figma.com/design/..."
                      data-testid="input-figma-url"
                    />
                    <p className="text-xs text-muted-foreground">Paste the Figma file or frame URL. The system will fetch the real design structure from the Figma API.</p>
                  </div>
                  <div className="space-y-2">
                    <Label>Optional: describe the page (helps focus the output)</Label>
                    <Textarea
                      value={generatePrompt}
                      onChange={(e) => setGeneratePrompt(e.target.value)}
                      placeholder="e.g. Employee dashboard with KPI cards and a payroll chart..."
                      className="min-h-[80px]"
                      data-testid="input-figma-description"
                    />
                  </div>
                </div>
              )}

              <Button
                onClick={() => {
                  const effectivePrompt = generatePrompt || pasteContent;
                  capturedGenerationPromptRef.current = effectivePrompt;
                  const imageData = sourceType === "paste" ? pastedImageBase64 : sourceType === "screenshot" ? screenshotImageBase64 : null;
                  generateMutation.mutate({
                    prompt: effectivePrompt,
                    pageType: generatePageType,
                    imageBase64: imageData,
                    figmaUrl: sourceType === "figma" ? figmaUrl.trim() : undefined,
                  });
                }}
                disabled={
                  generateMutation.isPending ||
                  (sourceType === "figma" ? !figmaUrl.trim() : (!generatePrompt.trim() && !pasteContent.trim() && !pastedImageBase64 && !screenshotImageBase64))
                }
                className="w-full"
                data-testid="button-run-generate-page"
              >
                {generateMutation.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Generating page design...</>
                ) : (
                  <><Sparkles className="h-4 w-4 mr-2" /> Generate Page</>
                )}
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-3 rounded-md flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <p className="text-sm font-medium text-emerald-800 dark:text-emerald-200" data-testid="text-generate-page-success">
                  Page design generated successfully
                </p>
              </div>

              <Card>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold" data-testid="text-generated-page-name">{generatedDef.name}</h3>
                    <div className="flex gap-1">
                      <Badge variant="outline" className="text-[10px]">{generatedDef.pageType === "report" ? "Report" : "Interface"}</Badge>
                      <Badge variant="outline" className="text-[10px]">{generatedDef.menuSection || "Main"}</Badge>
                    </div>
                  </div>
                  {generatedDef.description && <p className="text-sm text-muted-foreground">{generatedDef.description}</p>}

                  <div className="border rounded-md p-4 bg-muted/20">
                    <PagePreview content={generatedDef.content} eventBindings={generatedDef.eventBindings || []} />
                  </div>

                  {generatedDef.eventBindings && generatedDef.eventBindings.length > 0 && (
                    <div className="space-y-2">
                      <Label className="text-sm">Suggested Event Bindings</Label>
                      {generatedDef.eventBindings.map((b: any, idx: number) => (
                        <div key={idx} className="flex items-center gap-2 text-xs bg-purple-50 dark:bg-purple-950/20 p-2 rounded">
                          <Zap className="h-3 w-3 text-purple-500" />
                          <span className="font-medium">{b.elementId}</span>
                          <span className="text-muted-foreground">({b.eventType})</span>
                          <span>→</span>
                          <Badge variant="outline" className="text-[10px]">{b.targetType}</Badge>
                          <span className="truncate">{b.targetName}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setGeneratedDef(null)} data-testid="button-regenerate-page">
                  <Sparkles className="h-4 w-4 mr-2" /> Regenerate
                </Button>
                <Button className="flex-1" onClick={openCreateFromGenerated} disabled={createMutation.isPending} data-testid="button-create-from-generated">
                  {createMutation.isPending ? "Creating..." : "Create Page"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* App Studio pages: edited only in App Studio */}
      <Dialog open={!!studioLocked} onOpenChange={(o) => { if (!o) setStudioLocked(null); }}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-studio-locked">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><LockIcon className="h-4 w-4 text-primary" />Edit this page in App Studio</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>
              <b className="text-foreground">{studioLocked?.page.name}</b> is part of the Custom App <b className="text-foreground">{studioLocked?.appName}</b>, built in App Studio.
              {studioLocked?.action === "delete"
                ? " Pages built in App Studio can't be deleted here: remove the page in App Studio (ask Claude in the chat), then publish."
                : " Pages built in App Studio can only be changed there, so that the app stays consistent and the next publish doesn't overwrite your changes."}
            </p>
            <p>You can still publish or unpublish the page here.</p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setStudioLocked(null)}>Close</Button>
            {studioLocked && (
              <Link href={`/app-builder/studio/${studioLocked.appId}`}>
                <Button data-testid="button-open-in-studio"><AppWindow className="h-4 w-4 mr-1.5" />Open in App Studio</Button>
              </Link>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={!!pendingDeletePageId}
        onOpenChange={(open) => { if (!open) setPendingDeletePageId(null); }}
        title="Delete page?"
        description="This will permanently remove this custom page and all its sections. This action cannot be undone."
        onConfirm={() => { if (pendingDeletePageId) { deleteMutation.mutate(pendingDeletePageId); setPendingDeletePageId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
