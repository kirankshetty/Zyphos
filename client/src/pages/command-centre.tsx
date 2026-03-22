import { useState, useRef, useEffect, useCallback } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  AlertTriangle, Activity, Clock, Zap, Shield, Eye, RotateCcw, CheckCircle,
  XCircle, AlertCircle, TrendingUp, Bot, GitBranch, Timer, DollarSign,
  ChevronRight, Play, Pause, RefreshCw, Search, Filter, Send, X, Sparkles,
  MessageSquare, Loader2
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const SEVERITY_CONFIG: Record<string, { label: string; color: string; bgColor: string; borderColor: string; trigger: string; channel: string }> = {
  P0: { label: "P0 Critical", color: "text-red-700 dark:text-red-300", bgColor: "bg-red-50 dark:bg-red-950/50", borderColor: "border-red-200 dark:border-red-800", trigger: "Revenue impact (e.g., payroll fail >10%)", channel: "GWS + WhatsApp" },
  P1: { label: "P1 High", color: "text-orange-700 dark:text-orange-300", bgColor: "bg-orange-50 dark:bg-orange-950/50", borderColor: "border-orange-200 dark:border-orange-800", trigger: "Agent loops/hallucinations", channel: "GWS/Slack/Teams" },
  P2: { label: "P2 Medium", color: "text-amber-700 dark:text-amber-300", bgColor: "bg-amber-50 dark:bg-amber-950/50", borderColor: "border-amber-200 dark:border-amber-800", trigger: "Tool failures/high cost", channel: "Email/Dashboard" },
  P3: { label: "P3 Low", color: "text-blue-700 dark:text-blue-300", bgColor: "bg-blue-50 dark:bg-blue-950/50", borderColor: "border-blue-200 dark:border-blue-800", trigger: "Minor latency spikes", channel: "Logs only" },
};

const STATUS_COLORS: Record<string, string> = {
  completed: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  running: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  failed: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  pending_review: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  pending: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

function SeverityBadge({ severity }: { severity: string }) {
  const config = SEVERITY_CONFIG[severity] || SEVERITY_CONFIG.P3;
  return (
    <Badge variant="outline" className={`${config.bgColor} ${config.color} ${config.borderColor} font-semibold text-xs`} data-testid={`badge-severity-${severity}`}>
      {config.label}
    </Badge>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_COLORS[status] || STATUS_COLORS.pending;
  return (
    <Badge variant="outline" className={`${cls} font-medium text-xs capitalize border-0`} data-testid={`badge-status-${status}`}>
      {status.replace(/_/g, " ")}
    </Badge>
  );
}

function StatCard({ title, value, subtitle, icon: Icon, trend, alert }: {
  title: string; value: string | number; subtitle?: string;
  icon: any; trend?: string; alert?: boolean;
}) {
  return (
    <Card className={`${alert ? "border-red-300 dark:border-red-700 bg-red-50/50 dark:bg-red-950/20" : ""}`} data-testid={`stat-${title.toLowerCase().replace(/\s+/g, '-')}`}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{title}</p>
            <p className={`text-2xl font-bold ${alert ? "text-red-600 dark:text-red-400" : ""}`}>{value}</p>
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          <div className={`p-2 rounded-lg ${alert ? "bg-red-100 dark:bg-red-900/40" : "bg-primary/10"}`}>
            <Icon className={`w-4 h-4 ${alert ? "text-red-600 dark:text-red-400" : "text-primary"}`} />
          </div>
        </div>
        {trend && (
          <div className="mt-2 flex items-center gap-1">
            <TrendingUp className="w-3 h-3 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">{trend}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ThresholdIndicator({ label, current, threshold, unit }: {
  label: string; current: number; threshold: number; unit: string;
}) {
  const pct = Math.min((current / threshold) * 100, 100);
  const isOver = current > threshold;
  const barColor = isOver ? "bg-red-500" : pct > 80 ? "bg-amber-500" : "bg-emerald-500";

  return (
    <div className="space-y-1.5" data-testid={`threshold-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <div className="flex justify-between text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span className={`font-semibold ${isOver ? "text-red-600 dark:text-red-400" : ""}`}>
          {current}{unit} / {threshold}{unit}
        </span>
      </div>
      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
        <div className={`h-full ${barColor} rounded-full transition-all`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function AnomalyCard({ anomaly }: { anomaly: any }) {
  const config = SEVERITY_CONFIG[anomaly.severity] || SEVERITY_CONFIG.P3;
  return (
    <div className={`p-3 rounded-lg border ${config.bgColor} ${config.borderColor}`} data-testid={`anomaly-${anomaly.type}`}>
      <div className="flex items-start gap-2">
        <AlertTriangle className={`w-4 h-4 mt-0.5 flex-shrink-0 ${config.color}`} />
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <SeverityBadge severity={anomaly.severity} />
            <span className="text-xs font-mono text-muted-foreground">{anomaly.type}</span>
          </div>
          <p className={`text-sm font-medium ${config.color}`}>{anomaly.message}</p>
        </div>
      </div>
    </div>
  );
}

function ExecutionDetailDialog({ execution, open, onClose }: { execution: any; open: boolean; onClose: () => void }) {
  const { toast } = useToast();

  const replayMutation = useMutation({
    mutationFn: async (logId: string) => {
      const res = await apiRequest("POST", `/api/command-centre/replay/${logId}`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Replay queued", description: "The execution has been queued for replay." });
    },
  });

  if (!execution) return null;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Execution Details
            <StatusBadge status={execution.status} />
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Trace ID</p>
              <p className="text-sm font-mono bg-muted px-2 py-1 rounded" data-testid="text-trace-id">{execution.traceId}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Agent</p>
              <p className="text-sm font-medium" data-testid="text-agent-name">{execution.agentName}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Module</p>
              <p className="text-sm">{execution.module}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Duration</p>
              <p className="text-sm">{execution.durationMs ? `${execution.durationMs}ms` : "N/A"}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Retries</p>
              <p className="text-sm">{execution.retryCount || 0}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Started</p>
              <p className="text-sm">{new Date(execution.startedAt).toLocaleString()}</p>
            </div>
          </div>

          {execution.errorMessage && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800">
              <p className="text-xs font-medium text-red-700 dark:text-red-300 mb-1">Error Message</p>
              <p className="text-sm text-red-600 dark:text-red-400 font-mono">{execution.errorMessage}</p>
            </div>
          )}

          {execution.requiresHumanReview && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-amber-600" />
                <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
                  Human Review Required — Status: {execution.humanReviewStatus || "Pending"}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Input Sample</p>
            <pre className="text-xs bg-muted p-3 rounded-lg overflow-x-auto max-h-40" data-testid="text-input-sample">
              {JSON.stringify(execution.input, null, 2)}
            </pre>
          </div>

          {execution.output && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Output Sample</p>
              <pre className="text-xs bg-muted p-3 rounded-lg overflow-x-auto max-h-40" data-testid="text-output-sample">
                {JSON.stringify(execution.output, null, 2)}
              </pre>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => replayMutation.mutate(execution.id)}
              disabled={replayMutation.isPending}
              data-testid="button-replay"
            >
              <RotateCcw className="w-3 h-3 mr-1" />
              1-Click Replay
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface AiMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
}

function AiResolutionAgent({ commandCentreData, isOpen, onClose }: { commandCentreData: any; isOpen: boolean; onClose: () => void }) {
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  const buildContext = useCallback(() => {
    if (!commandCentreData) return null;
    return {
      summary: commandCentreData.summary,
      anomalies: commandCentreData.anomalies,
      thresholds: commandCentreData.thresholds,
      alertCount: commandCentreData.alerts?.length || 0,
      alerts: commandCentreData.alerts?.slice(0, 5),
      agentStats: commandCentreData.agentStats?.map((a: any) => ({
        name: a.name, module: a.module, errorRate: a.errorRate,
        avgLatency: a.avgLatency, failedExecutions: a.failedExecutions,
        totalExecutions: a.totalExecutions, retries: a.retries,
      })),
      recentFailures: commandCentreData.recentExecutions
        ?.filter((e: any) => e.status === "failed")
        .slice(0, 5)
        .map((e: any) => ({
          agentName: e.agentName, action: e.action, errorMessage: e.errorMessage,
          durationMs: e.durationMs, retryCount: e.retryCount, startedAt: e.startedAt,
        })),
      pendingReviews: commandCentreData.recentExecutions
        ?.filter((e: any) => e.requiresHumanReview && e.humanReviewStatus !== "approved")
        .slice(0, 3)
        .map((e: any) => ({
          agentName: e.agentName, action: e.action, humanReviewStatus: e.humanReviewStatus,
        })),
    };
  }, [commandCentreData]);

  const abortControllerRef = useRef<AbortController | null>(null);

  const sendMessage = async (customMessage?: string) => {
    const messageText = customMessage || input.trim();
    if (!messageText || isStreaming) return;
    if (!customMessage) setInput("");

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const userMsg: AiMessage = { role: "user", content: messageText, timestamp: new Date() };
    const assistantMsg: AiMessage = { role: "assistant", content: "", timestamp: new Date() };
    setMessages(prev => [...prev, userMsg, assistantMsg]);
    setIsStreaming(true);

    try {
      const response = await fetch("/api/command-centre/ai-resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: messageText, context: buildContext() }),
        credentials: "include",
        signal: abortController.signal,
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({ message: "Failed to connect to Co-Pilot" }));
        throw new Error(errorBody.message || "Failed to connect to Co-Pilot");
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        let buffer = "";
        let streamDone = false;
        while (!streamDone) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (line.startsWith("data: ")) {
              try {
                const parsed = JSON.parse(line.slice(6));
                if (parsed.done) { streamDone = true; break; }
                if (parsed.error) throw new Error(parsed.error);
                if (parsed.content) {
                  setMessages(prev => {
                    const updated = [...prev];
                    const lastIdx = updated.length - 1;
                    if (lastIdx >= 0 && updated[lastIdx].role === "assistant") {
                      updated[lastIdx] = { ...updated[lastIdx], content: updated[lastIdx].content + parsed.content };
                    }
                    return updated;
                  });
                }
              } catch (e) {
                if (e instanceof SyntaxError) continue;
                throw e;
              }
            }
          }
        }
        reader.cancel();
      }

      queryClient.invalidateQueries({ queryKey: ["/api/command-centre"] });
    } catch (error: any) {
      if (error.name === "AbortError") return;
      setMessages(prev => {
        const updated = [...prev];
        const lastIdx = updated.length - 1;
        if (lastIdx >= 0 && updated[lastIdx].role === "assistant" && !updated[lastIdx].content) {
          updated[lastIdx] = { ...updated[lastIdx], content: "I encountered an error while processing your request. Please try again." };
        }
        return updated;
      });
      toast({ title: "Co-Pilot Error", description: error.message, variant: "destructive" });
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const quickActions = [
    { label: "Analyze all issues", prompt: "Analyze all current anomalies and alerts. What's the root cause and how can we fix them?" },
    { label: "Fix high latency", prompt: "The P99 latency is above threshold. Diagnose the root cause and recommend specific actions to resolve the latency issue." },
    { label: "Review pending items", prompt: "Review all pending human review items and provide recommendations for each." },
    { label: "System health check", prompt: "Perform a comprehensive system health check. Analyze error rates, latency, retries, and agent performance. Provide an overall status report." },
  ];

  if (!isOpen) return null;

  return (
    <div className="fixed bottom-0 right-0 w-full md:w-[440px] h-[600px] bg-background border-l border-t rounded-tl-xl shadow-2xl z-50 flex flex-col" data-testid="panel-ai-resolution">
      <div className="flex items-center justify-between px-4 py-3 border-b bg-gradient-to-r from-primary/5 to-primary/10">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-primary/10">
            <Sparkles className="w-4 h-4 text-primary" />
          </div>
          <div>
            <h3 className="text-sm font-semibold">AI Resolution Agent</h3>
            <p className="text-[10px] text-muted-foreground">Analyzes issues and recommends fixes</p>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} data-testid="button-close-ai-panel">
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="text-center py-8 space-y-4">
            <div className="p-3 rounded-full bg-primary/10 w-fit mx-auto">
              <Bot className="w-8 h-8 text-primary" />
            </div>
            <div>
              <p className="text-sm font-medium">How can I help resolve issues?</p>
              <p className="text-xs text-muted-foreground mt-1">I can analyze anomalies, diagnose root causes, and help fix problems in your AI agent orchestration as your Co-Pilot.</p>
            </div>
            <div className="space-y-2">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">Quick Actions</p>
              {quickActions.map((action, i) => (
                <Button
                  key={i}
                  variant="outline"
                  size="sm"
                  className="w-full justify-start text-left text-xs"
                  onClick={() => sendMessage(action.prompt)}
                  data-testid={`button-quick-action-${i}`}
                >
                  <Sparkles className="w-3 h-3 mr-2 flex-shrink-0 text-primary" />
                  {action.label}
                </Button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-lg px-3 py-2 ${
              msg.role === "user"
                ? "bg-primary text-primary-foreground"
                : "bg-muted"
            }`} data-testid={`message-${msg.role}-${i}`}>
              {msg.role === "assistant" && (
                <div className="flex items-center gap-1 mb-1">
                  <Bot className="w-3 h-3 text-primary" />
                  <span className="text-[10px] font-medium text-primary">Co-Pilot</span>
                </div>
              )}
              <div className="text-sm whitespace-pre-wrap">{msg.content || (
                <span className="flex items-center gap-1 text-muted-foreground">
                  <Loader2 className="w-3 h-3 animate-spin" /> Analyzing...
                </span>
              )}</div>
              <p className={`text-[9px] mt-1 ${msg.role === "user" ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                {msg.timestamp.toLocaleTimeString()}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="border-t p-3 space-y-2">
        {messages.length > 0 && !isStreaming && (
          <div className="flex gap-1 overflow-x-auto pb-1">
            {quickActions.slice(0, 2).map((action, i) => (
              <Button
                key={i}
                variant="outline"
                size="sm"
                className="text-[10px] flex-shrink-0"
                onClick={() => sendMessage(action.prompt)}
                data-testid={`button-followup-${i}`}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Describe the issue or ask for help..."
            className="min-h-[40px] max-h-[100px] resize-none text-sm"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            disabled={isStreaming}
            data-testid="input-ai-message"
          />
          <Button
            size="icon"
            onClick={() => sendMessage()}
            disabled={!input.trim() || isStreaming}
            data-testid="button-send-ai-message"
          >
            {isStreaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function CommandCentrePage() {
  const { toast } = useToast();
  const [selectedExecution, setSelectedExecution] = useState<any>(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [agentFilter, setAgentFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [aiPanelOpen, setAiPanelOpen] = useState(false);

  const { data, isLoading } = useQuery<any>({
    queryKey: ["/api/command-centre"],
    refetchInterval: 30000,
  });

  const alertMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await apiRequest("PATCH", `/api/command-centre/alerts/${id}`, { status });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/command-centre"] });
      toast({ title: "Alert updated" });
    },
  });

  const DAILY_PAYROLL_AGENT_ID = "0ecdd7ac-505f-48d0-9a53-9a217c00e1a2";

  const { data: schedulerStatus, isLoading: schedulerLoading, refetch: refetchScheduler } = useQuery<any>({
    queryKey: ["/api/command-centre/agent-trigger-status", DAILY_PAYROLL_AGENT_ID],
    queryFn: async () => {
      const res = await fetch(`/api/command-centre/agent-trigger-status/${DAILY_PAYROLL_AGENT_ID}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch scheduler status");
      return res.json();
    },
    refetchInterval: 30000,
  });

  const triggerSchedulerMutation = useMutation({
    mutationFn: async () => {
      const today = new Date().toISOString().split("T")[0];
      const res = await apiRequest("POST", `/api/ai-agents/${DAILY_PAYROLL_AGENT_ID}/execute`, {
        action: "daily-schedule",
        input: {
          prompt: `Run the daily payroll scheduling task for ${today}. Check all active employees for payroll eligibility, validate payroll configurations, compute any scheduled pay runs, and report a summary of the scheduling decisions made today.`,
          date: today,
          triggeredFrom: "Command Centre",
        },
      });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "DailyPayrollScheduler_Agent triggered", description: "Agent is running — refresh in a moment to see results." });
      setTimeout(() => refetchScheduler(), 3000);
    },
    onError: (err: any) => {
      toast({ title: "Trigger failed", description: err.message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  const summary = data?.summary || {};
  const dailyStats = data?.dailyStats || [];
  const agentStats = data?.agentStats || [];
  const orchestrators = data?.orchestrators || [];
  const scheduledWorkflows = data?.scheduledWorkflows || [];
  const alerts = data?.alerts || [];
  const anomalies = data?.anomalies || [];
  const thresholds = data?.thresholds || {};
  const recentExecutions = data?.recentExecutions || [];

  const filteredExecutions = recentExecutions.filter((e: any) => {
    if (agentFilter !== "all" && e.agentId !== agentFilter) return false;
    if (statusFilter !== "all" && e.status !== statusFilter) return false;
    return true;
  });

  const maxDayTotal = Math.max(...dailyStats.map((d: any) => d.total), 1);

  return (
    <TooltipProvider>
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold" data-testid="text-page-title">Command Centre</h1>
            <p className="text-sm text-muted-foreground">AI orchestration monitoring, observability, and alerting</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant={aiPanelOpen ? "default" : "outline"}
              size="sm"
              onClick={() => setAiPanelOpen(!aiPanelOpen)}
              data-testid="button-co-pilot"
            >
              <Sparkles className="w-4 h-4 mr-1" />
              Co-Pilot
              {(summary.openAlerts > 0 || anomalies.length > 0) && (
                <Badge variant="destructive" className="ml-1 text-[10px] px-1">{(summary.openAlerts || 0) + anomalies.length}</Badge>
              )}
            </Button>
            <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/command-centre"] })} data-testid="button-refresh">
              <RefreshCw className="w-4 h-4 mr-1" />
              Refresh
            </Button>
          </div>
        </div>

        {(anomalies.length > 0 || summary.p0Alerts > 0) && (
          <div className="space-y-2" data-testid="section-active-anomalies">
            <h3 className="text-sm font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              Active Anomalies & Critical Alerts
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {anomalies.map((a: any, i: number) => <AnomalyCard key={i} anomaly={a} />)}
              {summary.p0Alerts > 0 && (
                <div className="p-3 rounded-lg border bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                    <span className="text-sm font-medium text-red-700 dark:text-red-300">
                      {summary.p0Alerts} P0 Critical alert(s) require immediate attention
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
          <StatCard title="Executions (24h)" value={summary.totalExecutions24h || 0} icon={Activity} subtitle="Total runs" />
          <StatCard title="Failures (24h)" value={summary.failedExecutions24h || 0} icon={XCircle} alert={summary.failedExecutions24h > 0} subtitle={`${summary.errorRate || 0}% error rate`} />
          <StatCard title="Avg Latency" value={`${summary.avgLatency || 0}ms`} icon={Timer} subtitle="Mean response" />
          <StatCard title="P99 Latency" value={`${summary.p99Latency || 0}ms`} icon={Clock} alert={summary.p99Latency > 800} subtitle={summary.p99Latency > 800 ? "Above threshold" : "Within limits"} />
          <StatCard title="Retries" value={summary.totalRetries || 0} icon={RotateCcw} alert={summary.totalRetries > 0} subtitle="Auto-retry count" />
          <StatCard title="Pending Reviews" value={summary.pendingReviews || 0} icon={Shield} alert={summary.pendingReviews > 0} subtitle="Human-in-loop" />
          <StatCard title="Open Alerts" value={summary.openAlerts || 0} icon={AlertTriangle} alert={summary.openAlerts > 0} subtitle={`${summary.p0Alerts || 0} critical`} />
          <StatCard title="Error Rate" value={`${summary.errorRate || 0}%`} icon={Zap} alert={summary.errorRate > 5} subtitle={summary.errorRate > 5 ? "Threshold breached" : "Healthy"} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Execution Trend (7 Days)</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-end gap-1 h-32" data-testid="chart-execution-trend">
                {dailyStats.map((day: any, i: number) => {
                  const totalHeight = Math.max((day.total / maxDayTotal) * 100, 2);
                  const failedHeight = day.total > 0 ? (day.failed / day.total) * totalHeight : 0;
                  const completedHeight = totalHeight - failedHeight;
                  return (
                    <Tooltip key={i}>
                      <TooltipTrigger asChild>
                        <div className="flex-1 flex flex-col justify-end cursor-pointer" data-testid={`bar-day-${i}`}>
                          <div className="bg-red-400 dark:bg-red-600 rounded-t-sm" style={{ height: `${failedHeight}%` }} />
                          <div className="bg-emerald-400 dark:bg-emerald-600 rounded-b-sm" style={{ height: `${completedHeight}%` }} />
                          <p className="text-[9px] text-center text-muted-foreground mt-1">{day.date.slice(5)}</p>
                        </div>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p className="text-xs font-medium">{day.date}</p>
                        <p className="text-xs">Total: {day.total} | Failed: {day.failed}</p>
                        <p className="text-xs">Avg Latency: {day.avgLatency}ms</p>
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-emerald-400" /> Completed</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-red-400" /> Failed</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Threshold Monitoring</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ThresholdIndicator label="Error Rate" current={summary.errorRate || 0} threshold={thresholds.errorRateThreshold || 5} unit="%" />
              <ThresholdIndicator label="P99 Latency" current={summary.p99Latency || 0} threshold={thresholds.p99LatencyThreshold || 800} unit="ms" />
              <ThresholdIndicator label="Payroll Accuracy" current={95} threshold={thresholds.payrollAccuracyThreshold || 95} unit="%" />
              <div className="pt-2 border-t space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Alert Configuration</p>
                <p className="text-[10px] text-muted-foreground">Error rate &gt;{thresholds.errorRateThreshold}% for {thresholds.errorRateDurationMins}+ mins</p>
                <p className="text-[10px] text-muted-foreground">P99 latency &gt;{thresholds.p99LatencyThreshold}ms sustained</p>
                <p className="text-[10px] text-muted-foreground">Cooldown: {thresholds.cooldownSeconds}s group_wait</p>
                <p className="text-[10px] text-muted-foreground">P0 auto-escalation: {thresholds.p0EscalationMins} mins</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList data-testid="tabs-command-centre">
            <TabsTrigger value="overview" data-testid="tab-overview">Agent Overview</TabsTrigger>
            <TabsTrigger value="schedules" data-testid="tab-schedules">Scheduled Workflows</TabsTrigger>
            <TabsTrigger value="traces" data-testid="tab-traces">Traces & Executions</TabsTrigger>
            <TabsTrigger value="alerts" data-testid="tab-alerts">
              Alerts
              {alerts.length > 0 && (
                <Badge variant="destructive" className="ml-1 text-[10px] h-4 px-1">{alerts.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="severity" data-testid="tab-severity">Severity Tiers</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            {agentStats.length === 0 && (
              <Card>
                <CardContent className="py-12 text-center">
                  <Bot className="w-12 h-12 mx-auto text-muted-foreground/30 mb-3" />
                  <p className="text-muted-foreground">No active AI agents configured</p>
                  <p className="text-xs text-muted-foreground mt-1">Configure agents in the AI Agents section to see observability data here</p>
                </CardContent>
              </Card>
            )}
            {(() => {
              const agentIdToOrchestrators = new Map<string, any[]>();
              orchestrators.forEach((orch: any) => {
                (orch.agentIds || []).forEach((agentId: string) => {
                  if (!agentIdToOrchestrators.has(agentId)) agentIdToOrchestrators.set(agentId, []);
                  agentIdToOrchestrators.get(agentId)!.push(orch);
                });
              });

              const groupedByOrchestrator = new Map<string, { orchestrator: any; agents: any[] }>();
              const ungroupedAgents: any[] = [];

              agentStats.forEach((agent: any) => {
                const orchList = agentIdToOrchestrators.get(agent.id);
                if (orchList && orchList.length > 0) {
                  orchList.forEach((orch: any) => {
                    if (!groupedByOrchestrator.has(orch.id)) {
                      groupedByOrchestrator.set(orch.id, { orchestrator: orch, agents: [] });
                    }
                    groupedByOrchestrator.get(orch.id)!.agents.push(agent);
                  });
                } else {
                  ungroupedAgents.push(agent);
                }
              });

              const groups = Array.from(groupedByOrchestrator.values());

              const renderAgentCard = (agent: any) => {
                const hasIssue = agent.errorRate > 5 || agent.failedExecutions > 0;
                return (
                  <Card key={agent.id} className={`${hasIssue ? "border-red-200 dark:border-red-800" : ""}`} data-testid={`card-agent-${agent.id}`}>
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between">
                        <div className="space-y-0.5">
                          <h3 className="text-sm font-semibold">{agent.name}</h3>
                          <p className="text-xs text-muted-foreground capitalize">{agent.module}</p>
                        </div>
                        <Badge variant={agent.isActive ? "default" : "secondary"} className="text-[10px]">
                          {agent.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="text-center p-1.5 rounded bg-muted/50">
                          <p className="text-lg font-bold">{agent.totalExecutions}</p>
                          <p className="text-[10px] text-muted-foreground">Runs</p>
                        </div>
                        <div className={`text-center p-1.5 rounded ${agent.failedExecutions > 0 ? "bg-red-50 dark:bg-red-950/30" : "bg-muted/50"}`}>
                          <p className={`text-lg font-bold ${agent.failedExecutions > 0 ? "text-red-600 dark:text-red-400" : ""}`}>{agent.failedExecutions}</p>
                          <p className="text-[10px] text-muted-foreground">Failed</p>
                        </div>
                        <div className="text-center p-1.5 rounded bg-muted/50">
                          <p className="text-lg font-bold">{agent.avgLatency}<span className="text-xs font-normal">ms</span></p>
                          <p className="text-[10px] text-muted-foreground">Avg</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Error Rate</span>
                        <span className={`font-semibold ${agent.errorRate > 5 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                          {agent.errorRate}%
                        </span>
                      </div>
                      <div className="h-1 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${agent.errorRate > 5 ? "bg-red-500" : agent.errorRate > 2 ? "bg-amber-500" : "bg-emerald-500"}`}
                          style={{ width: `${Math.min(agent.errorRate, 100)}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Cost: ${agent.cost.toFixed(2)}</span>
                        <span>Retries: {agent.retries}</span>
                      </div>

                      {agent.lastExecution && (
                        <div className="flex items-center gap-1 text-[10px] text-muted-foreground border-t pt-2">
                          <Clock className="w-3 h-3" />
                          Last: {new Date(agent.lastExecution.startedAt).toLocaleString()} — <StatusBadge status={agent.lastExecution.status} />
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              };

              return (
                <>
                  {groups.map(({ orchestrator, agents }) => (
                    <div key={orchestrator.id} className="space-y-3" data-testid={`orchestrator-group-${orchestrator.id}`}>
                      <div className="flex items-center gap-2">
                        <GitBranch className="w-4 h-4 text-primary" />
                        <h3 className="text-sm font-semibold">{orchestrator.name}</h3>
                        <Badge variant="outline" className="text-[10px] capitalize">{orchestrator.orchestrationType}</Badge>
                        <Badge variant={orchestrator.isActive ? "default" : "secondary"} className="text-[10px]">
                          {orchestrator.isActive ? "Active" : "Inactive"}
                        </Badge>
                        <span className="text-xs text-muted-foreground ml-auto">{agents.length} agent{agents.length !== 1 ? "s" : ""}</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pl-6 border-l-2 border-primary/20">
                        {agents.map(renderAgentCard)}
                      </div>
                    </div>
                  ))}
                  {ungroupedAgents.length > 0 && (
                    <div className="space-y-3" data-testid="orchestrator-group-unassigned">
                      <div className="flex items-center gap-2">
                        <Bot className="w-4 h-4 text-muted-foreground" />
                        <h3 className="text-sm font-semibold text-muted-foreground">Unassigned Agents</h3>
                        <span className="text-xs text-muted-foreground ml-auto">{ungroupedAgents.length} agent{ungroupedAgents.length !== 1 ? "s" : ""}</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pl-6 border-l-2 border-muted">
                        {ungroupedAgents.map(renderAgentCard)}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </TabsContent>

          <TabsContent value="schedules" className="space-y-4">
            {/* DailyPayrollScheduler_Agent Status Panel */}
            <Card className={`border-2 ${schedulerStatus?.triggeredToday ? "border-emerald-200 dark:border-emerald-800" : "border-amber-200 dark:border-amber-800"}`} data-testid="card-payroll-scheduler-status">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${schedulerStatus?.triggeredToday ? "bg-emerald-100 dark:bg-emerald-950/40" : "bg-amber-100 dark:bg-amber-950/40"}`}>
                      <DollarSign className={`h-5 w-5 ${schedulerStatus?.triggeredToday ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`} />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold">DailyPayrollScheduler_Agent</CardTitle>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Daily payroll scheduling · Today: {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {schedulerLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    ) : schedulerStatus?.triggeredToday ? (
                      <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle className="h-4 w-4" />
                        <span className="text-sm font-medium">Triggered today ({schedulerStatus.todayCount}×)</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                        <AlertCircle className="h-4 w-4" />
                        <span className="text-sm font-medium">Not triggered today</span>
                      </div>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => triggerSchedulerMutation.mutate()}
                      disabled={triggerSchedulerMutation.isPending}
                      data-testid="button-trigger-payroll-scheduler"
                    >
                      {triggerSchedulerMutation.isPending ? (
                        <><Loader2 className="h-3.5 w-3.5 animate-spin" />Running…</>
                      ) : (
                        <><Play className="h-3.5 w-3.5" />Trigger Now</>
                      )}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => refetchScheduler()} data-testid="button-refresh-scheduler">
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {schedulerStatus?.todayLogs?.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Today's Runs</p>
                    {schedulerStatus.todayLogs.map((log: any) => (
                      <div key={log.id} className="flex items-center gap-3 px-3 py-2 rounded-md bg-muted/40" data-testid={`row-scheduler-log-${log.id}`}>
                        <StatusBadge status={log.status} />
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(log.startedAt).toLocaleTimeString()}
                        </span>
                        {log.durationMs && (
                          <span className="text-xs text-muted-foreground">{log.durationMs}ms</span>
                        )}
                        <span className="text-xs text-muted-foreground capitalize ml-auto">via {log.triggeredBy || "manual"}</span>
                        {log.errorMessage && (
                          <span className="text-xs text-red-600 dark:text-red-400 truncate max-w-xs">{log.errorMessage}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : schedulerStatus && !schedulerLoading ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                    <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>
                      {schedulerStatus.lastLog
                        ? `Not triggered today. Last run: ${new Date(schedulerStatus.lastLog.startedAt).toLocaleString()} — ${schedulerStatus.lastLog.status}`
                        : "No execution history found. The agent has not been triggered yet."}
                    </span>
                  </div>
                ) : null}

                {schedulerStatus?.recentHistory?.length > 0 && (
                  <div className="mt-4">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Recent History</p>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/30">
                            <TableHead className="text-xs">When</TableHead>
                            <TableHead className="text-xs">Status</TableHead>
                            <TableHead className="text-xs">Action</TableHead>
                            <TableHead className="text-xs">Duration</TableHead>
                            <TableHead className="text-xs">Triggered By</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {schedulerStatus.recentHistory.map((log: any) => (
                            <TableRow key={log.id} data-testid={`row-history-${log.id}`}>
                              <TableCell className="text-xs text-muted-foreground">{new Date(log.startedAt).toLocaleString()}</TableCell>
                              <TableCell><StatusBadge status={log.status} /></TableCell>
                              <TableCell className="text-xs capitalize">{log.action || "execute"}</TableCell>
                              <TableCell className="text-xs">{log.durationMs ? `${log.durationMs}ms` : "—"}</TableCell>
                              <TableCell className="text-xs capitalize">{log.triggeredBy || "manual"}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Workflow</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Schedule</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Executions (24h)</TableHead>
                      <TableHead>Failures</TableHead>
                      <TableHead>Last Run</TableHead>
                      <TableHead>Last Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {scheduledWorkflows.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-12 text-muted-foreground">
                          <GitBranch className="w-8 h-8 mx-auto text-muted-foreground/30 mb-2" />
                          No scheduled workflows configured
                        </TableCell>
                      </TableRow>
                    )}
                    {scheduledWorkflows.map((wf: any) => (
                      <TableRow key={wf.id} className={wf.failedExecutions > 0 ? "bg-red-50/50 dark:bg-red-950/10" : ""} data-testid={`row-workflow-${wf.id}`}>
                        <TableCell className="font-medium">{wf.name}</TableCell>
                        <TableCell className="capitalize text-xs">{wf.orchestrationType}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="capitalize text-xs">{wf.schedule}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={wf.isActive ? "default" : "secondary"} className="text-xs">
                            {wf.isActive ? "Active" : "Paused"}
                          </Badge>
                        </TableCell>
                        <TableCell>{wf.totalExecutions}</TableCell>
                        <TableCell>
                          {wf.failedExecutions > 0 ? (
                            <span className="text-red-600 dark:text-red-400 font-semibold">{wf.failedExecutions}</span>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {wf.lastRun ? new Date(wf.lastRun).toLocaleString() : "Never"}
                        </TableCell>
                        <TableCell>{wf.lastStatus ? <StatusBadge status={wf.lastStatus} /> : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="traces" className="space-y-4">
            <div className="flex items-center gap-3">
              <Select value={agentFilter} onValueChange={setAgentFilter}>
                <SelectTrigger className="w-48" data-testid="select-agent-filter">
                  <Filter className="w-3 h-3 mr-1" />
                  <SelectValue placeholder="Filter by Agent" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Agents</SelectItem>
                  {agentStats.map((a: any) => (
                    <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-40" data-testid="select-status-filter">
                  <SelectValue placeholder="Filter by Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="running">Running</SelectItem>
                  <SelectItem value="pending_review">Pending Review</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Trace ID</TableHead>
                      <TableHead>Agent</TableHead>
                      <TableHead>Module</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Duration</TableHead>
                      <TableHead>Retries</TableHead>
                      <TableHead>Review</TableHead>
                      <TableHead>Started</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredExecutions.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={10} className="text-center py-12 text-muted-foreground">
                          <Search className="w-8 h-8 mx-auto text-muted-foreground/30 mb-2" />
                          No execution traces found
                        </TableCell>
                      </TableRow>
                    )}
                    {filteredExecutions.map((exec: any) => (
                      <TableRow
                        key={exec.id}
                        className={`cursor-pointer hover:bg-muted/50 ${exec.status === "failed" ? "bg-red-50/50 dark:bg-red-950/10" : ""}`}
                        onClick={() => setSelectedExecution(exec)}
                        data-testid={`row-trace-${exec.id}`}
                      >
                        <TableCell className="font-mono text-xs text-muted-foreground">{exec.traceId?.slice(0, 8)}...</TableCell>
                        <TableCell className="font-medium text-sm">{exec.agentName}</TableCell>
                        <TableCell className="text-xs capitalize">{exec.module}</TableCell>
                        <TableCell className="text-xs">{exec.action}</TableCell>
                        <TableCell><StatusBadge status={exec.status} /></TableCell>
                        <TableCell className="text-xs">{exec.durationMs ? `${exec.durationMs}ms` : "—"}</TableCell>
                        <TableCell>
                          {exec.retryCount > 0 ? (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold text-xs">{exec.retryCount}</span>
                          ) : (
                            <span className="text-xs text-muted-foreground">0</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {exec.requiresHumanReview ? (
                            <Badge variant="outline" className="text-[10px] bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200">
                              {exec.humanReviewStatus || "Pending"}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{new Date(exec.startedAt).toLocaleString()}</TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" data-testid={`button-view-trace-${exec.id}`}>
                            <Eye className="w-3 h-3" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="alerts" className="space-y-4">
            {alerts.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center">
                  <CheckCircle className="w-12 h-12 mx-auto text-emerald-400 mb-3" />
                  <p className="text-lg font-medium">All Clear</p>
                  <p className="text-sm text-muted-foreground mt-1">No open alerts at the moment</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {alerts.map((alert: any) => {
                  const config = SEVERITY_CONFIG[alert.severity] || SEVERITY_CONFIG.P3;
                  return (
                    <Card key={alert.id} className={`${config.borderColor} ${config.bgColor}`} data-testid={`card-alert-${alert.id}`}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-2 flex-1">
                            <div className="flex items-center gap-2">
                              <SeverityBadge severity={alert.severity} />
                              <Badge variant="outline" className="text-[10px] capitalize">{alert.category}</Badge>
                              <Badge variant="outline" className="text-[10px]">{alert.channel}</Badge>
                              {alert.status === "escalated" && (
                                <Badge variant="destructive" className="text-[10px]">Escalated</Badge>
                              )}
                            </div>
                            <h4 className={`text-sm font-semibold ${config.color}`}>{alert.title}</h4>
                            {alert.description && <p className="text-xs text-muted-foreground">{alert.description}</p>}
                            <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                              {alert.traceId && <span className="font-mono">Trace: {alert.traceId.slice(0, 8)}</span>}
                              <span>{new Date(alert.createdAt).toLocaleString()}</span>
                            </div>
                          </div>
                          <div className="flex gap-1">
                            {alert.status !== "acknowledged" && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => alertMutation.mutate({ id: alert.id, status: "acknowledged" })}
                                disabled={alertMutation.isPending}
                                data-testid={`button-ack-${alert.id}`}
                              >
                                <Eye className="w-3 h-3 mr-1" /> Ack
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => alertMutation.mutate({ id: alert.id, status: "resolved" })}
                              disabled={alertMutation.isPending}
                              data-testid={`button-resolve-${alert.id}`}
                            >
                              <CheckCircle className="w-3 h-3 mr-1" /> Resolve
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="severity" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-semibold">Severity Tier Definitions</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Level</TableHead>
                      <TableHead>Trigger</TableHead>
                      <TableHead>Channel</TableHead>
                      <TableHead>Response</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(SEVERITY_CONFIG).map(([key, config]) => (
                      <TableRow key={key} className={config.bgColor} data-testid={`row-severity-${key}`}>
                        <TableCell><SeverityBadge severity={key} /></TableCell>
                        <TableCell className="text-sm">{config.trigger}</TableCell>
                        <TableCell className="text-sm">{config.channel}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {key === "P0" && "Auto-escalate after 10 min; GWS + WhatsApp notification"}
                          {key === "P1" && "Alert before auto-retry limits; suppress during maintenance"}
                          {key === "P2" && "Dashboard alert with 30s cooldown grouping"}
                          {key === "P3" && "Logged only; auto-suppressed if transient"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold">Suppression & Escalation Rules</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-start gap-2">
                    <Pause className="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                    <div>
                      <p className="font-medium">Cooldown (group_wait: 30s)</p>
                      <p className="text-xs text-muted-foreground">Similar alerts grouped within 30-second windows to prevent noise</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Shield className="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                    <div>
                      <p className="font-medium">Maintenance Suppression</p>
                      <p className="text-xs text-muted-foreground">Auto-suppress alerts during scheduled maintenance windows</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 mt-0.5 text-red-500 flex-shrink-0" />
                    <div>
                      <p className="font-medium">P0 Auto-Escalation</p>
                      <p className="text-xs text-muted-foreground">P0 alerts auto-escalate after 10 minutes without acknowledgment</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold">Human-in-the-Loop Controls</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-start gap-2">
                    <RotateCcw className="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                    <div>
                      <p className="font-medium">Auto-Retry Limits</p>
                      <p className="text-xs text-muted-foreground">Alert triggered before max retries reached (5 attempts)</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Activity className="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                    <div>
                      <p className="font-medium">Eval Score Monitoring</p>
                      <p className="text-xs text-muted-foreground">Alert when payroll accuracy drops below 95% threshold</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Eye className="w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                    <div>
                      <p className="font-medium">ML Anomaly Detection</p>
                      <p className="text-xs text-muted-foreground">Correlates error + high retry signals to detect systemic issues</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>

        <ExecutionDetailDialog
          execution={selectedExecution}
          open={!!selectedExecution}
          onClose={() => setSelectedExecution(null)}
        />

        <AiResolutionAgent
          commandCentreData={data}
          isOpen={aiPanelOpen}
          onClose={() => setAiPanelOpen(false)}
        />
      </div>
    </TooltipProvider>
  );
}
