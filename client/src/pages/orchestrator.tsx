import { useState, useMemo } from "react";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import type { AiOrchestratorWorkflow, AiAgent, AiExecutionLog, Integration } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { GenerateWithAI } from "@/components/generate-with-ai";
import {
  GitBranch,
  Plus,
  MoreVertical,
  Pencil,
  Trash2,
  Play,
  ArrowDown,
  ArrowUp,
  Settings,
  Globe,
  Pause,
  Bell,
  BellOff,
  Info,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  Loader2,
  GripVertical,
  StopCircle,
  Square,
  RotateCcw,
  Eye,
  Shield,
  Layers,
  Zap,
  Box,
  Network,
  ChevronDown,
  ChevronRight,
  ThumbsUp,
  ThumbsDown,
  AlertTriangle,
  History,
  Cable,
  Search,
  LayoutGrid,
  List,
  ArrowUpDown,
  Check,
} from "lucide-react";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

type StepType = "agent" | "orchestration" | "service";

const SERVICE_TYPES = [
  { value: "trigger-payroll-run", label: "Payroll Run (Scheduler + Orchestration)", description: "Triggers DailyPayrollScheduler_Agent then runs IndiaPayrollCalculator_Orchestration" },
  { value: "trigger-orchestration", label: "Trigger Sub-Orchestration", description: "Execute another orchestration workflow as a nested step" },
  { value: "trigger-agent", label: "Trigger Agent Directly", description: "Call a specific AI agent and capture its output" },
  { value: "http-request", label: "HTTP / External API Call", description: "Make an external HTTP request to any service or API" },
  { value: "api-integration", label: "API Integration Touchpoint", description: "Execute a saved API integration from the Integrators module" },
];

interface WorkflowStep {
  name: string;
  stepType: StepType;
  agentId: string;
  workflowId: string;
  integrationId: string;
  serviceType: string;
  serviceConfig: Record<string, any>;
  action: string;
  input: string;
  stopOnError: boolean;
  roleLabel: string;
  requiresHumanApproval: boolean;
  retryOnFailure: boolean;
}

type WorkflowSubscription = {
  id: string;
  workflowId: string;
  companyId: string;
  subscribedAt: string;
};

function getPublishBadge(status: string) {
  switch (status) {
    case "published":
      return <Badge className="bg-emerald-600 dark:bg-emerald-500">Published</Badge>;
    case "paused":
      return <Badge variant="secondary" className="text-amber-600 dark:text-amber-400">Paused</Badge>;
    default:
      return <Badge variant="outline">Draft</Badge>;
  }
}

function getOrchestrationBadge(type: string) {
  switch (type) {
    case "supervisor":
      return <Badge className="bg-purple-600 dark:bg-purple-500" data-testid="badge-orchestration-type"><Shield className="h-3 w-3 mr-1" />Supervisor</Badge>;
    case "parallel":
      return <Badge className="bg-blue-600 dark:bg-blue-500" data-testid="badge-orchestration-type"><Zap className="h-3 w-3 mr-1" />Parallel</Badge>;
    default:
      return <Badge variant="outline" data-testid="badge-orchestration-type"><Layers className="h-3 w-3 mr-1" />Sequential</Badge>;
  }
}

function statusColor(status: string) {
  switch (status) {
    case "completed": return "text-emerald-600 dark:text-emerald-400";
    case "failed": case "rejected": return "text-red-600 dark:text-red-400";
    case "running": return "text-blue-600 dark:text-blue-400";
    case "pending_review": return "text-amber-600 dark:text-amber-400";
    case "skipped": return "text-gray-500";
    case "stopped": return "text-orange-600 dark:text-orange-400";
    default: return "text-muted-foreground";
  }
}

function statusIcon(status: string) {
  switch (status) {
    case "completed": return <CheckCircle2 className={`h-4 w-4 ${statusColor(status)}`} />;
    case "failed": case "rejected": return <XCircle className={`h-4 w-4 ${statusColor(status)}`} />;
    case "running": return <RotateCcw className={`h-4 w-4 ${statusColor(status)} animate-spin`} />;
    case "pending_review": return <Eye className={`h-4 w-4 ${statusColor(status)}`} />;
    case "skipped": return <Clock className={`h-4 w-4 ${statusColor(status)}`} />;
    case "stopped": return <StopCircle className={`h-4 w-4 ${statusColor(status)}`} />;
    default: return <Clock className="h-4 w-4 text-muted-foreground" />;
  }
}

function statusBadge(status: string) {
  const variants: Record<string, "default" | "destructive" | "secondary" | "outline"> = {
    completed: "default",
    failed: "destructive",
    rejected: "destructive",
    running: "secondary",
    pending_review: "secondary",
    skipped: "outline",
    stopped: "outline",
  };
  const labels: Record<string, string> = {
    completed: "Completed",
    failed: "Failed",
    rejected: "Rejected",
    running: "Running",
    pending_review: "Pending Review",
    skipped: "Skipped",
    partial: "Partial",
    stopped: "Stopped",
  };
  return (
    <Badge variant={variants[status] || "outline"} className={
      status === "pending_review" ? "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200" :
      status === "stopped" ? "bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200" : ""
    }>
      {labels[status] || status}
    </Badge>
  );
}

function ArchitecturePanel({ onClose }: { onClose: () => void }) {
  return (
    <div className="space-y-6" data-testid="architecture-panel">
      <div className="text-center mb-6">
        <h2 className="text-lg font-semibold">Supervisor (Coordinator) Pattern</h2>
        <p className="text-sm text-muted-foreground mt-1">Centralized AI Agent Orchestration Architecture for HR Workflows</p>
      </div>

      <div className="flex flex-col items-center gap-3">
        <Card className="w-full max-w-md border-2 border-purple-500 dark:border-purple-400">
          <CardContent className="p-4 text-center">
            <div className="flex items-center justify-center gap-2 mb-1">
              <Shield className="h-5 w-5 text-purple-600 dark:text-purple-400" />
              <span className="font-semibold text-purple-700 dark:text-purple-300">Master Orchestrator (Supervisor)</span>
            </div>
            <p className="text-xs text-muted-foreground">Decomposes tasks, delegates, monitors progress, aggregates results</p>
          </CardContent>
        </Card>
        <ArrowDown className="h-5 w-5 text-muted-foreground" />
        <div className="grid grid-cols-3 gap-3 w-full max-w-lg">
          {[
            { icon: <Zap className="h-4 w-4" />, label: "Data Fetcher", desc: "Retrieves HR data" },
            { icon: <Eye className="h-4 w-4" />, label: "Analyzer", desc: "Processes & analyzes" },
            { icon: <CheckCircle2 className="h-4 w-4" />, label: "Validator", desc: "Validates results" },
          ].map((agent, i) => (
            <Card key={i} className="border-blue-300 dark:border-blue-600">
              <CardContent className="p-3 text-center">
                <div className="flex items-center justify-center gap-1 mb-1">
                  {agent.icon}
                  <span className="text-xs font-medium">{agent.label}</span>
                </div>
                <p className="text-[10px] text-muted-foreground">{agent.desc}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Layers className="h-4 w-4 text-blue-500" />
              <h3 className="font-medium text-sm">Modularity</h3>
            </div>
            <p className="text-xs text-muted-foreground">Each specialist agent is a self-contained module with its own system prompt, model, and tools. Agents can be reused across workflows and swapped independently.</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Settings className="h-4 w-4 text-green-500" />
              <h3 className="font-medium text-sm">State Management</h3>
            </div>
            <p className="text-xs text-muted-foreground">Full workflow state is persisted at each step via JSONB snapshots. Intermediate outputs are accumulated and passed forward, enabling stateful multi-step processing.</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <RotateCcw className="h-4 w-4 text-amber-500" />
              <h3 className="font-medium text-sm">Error Handling & Retry</h3>
            </div>
            <p className="text-xs text-muted-foreground">Configurable retry with exponential backoff. Failed steps can escalate to human-in-the-loop review for high-stakes HR decisions. Error policies: stop, skip, or retry-then-skip.</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Network className="h-4 w-4 text-purple-500" />
              <h3 className="font-medium text-sm">Scalability</h3>
            </div>
            <p className="text-xs text-muted-foreground">Event-driven architecture for async workflows (Kafka streams). Supports Temporal/Cadence workflow engines for complex flows. Parallel execution mode for independent steps.</p>
          </CardContent>
        </Card>
        <Card className="md:col-span-2">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Box className="h-4 w-4 text-cyan-500" />
              <h3 className="font-medium text-sm">Deployment</h3>
            </div>
            <p className="text-xs text-muted-foreground">Containerizable microservice architecture. Each agent can be deployed independently. Supports peer-to-peer communication for massive scale. Stateless AI calls ensure data security — no model training on HR data.</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button variant="outline" onClick={onClose} data-testid="button-close-architecture">Close</Button>
      </div>
    </div>
  );
}

function ExecutionResultsView({ executeResult, onHumanReview }: {
  executeResult: string | null;
  onHumanReview: (logId: string, decision: string, notes: string) => void;
}) {
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const toggleStep = (idx: number) => {
    setExpandedSteps(prev => ({ ...prev, [idx]: !prev[idx] }));
  };

  try {
    const parsed = JSON.parse(executeResult || "{}");
    const stepResults = parsed.results || [];
    const orchestrationType = parsed.orchestrationType || "sequential";

    const completedCount = stepResults.filter((r: any) => r.status === "completed").length;
    const failedCount = stepResults.filter((r: any) => r.status === "failed" || r.status === "rejected").length;
    const pendingCount = stepResults.filter((r: any) => r.status === "pending_review").length;
    const totalDuration = stepResults.reduce((sum: number, r: any) => sum + (r.durationMs || 0), 0);

    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3 flex-wrap">
          {getOrchestrationBadge(orchestrationType)}
          <span className="text-xs text-muted-foreground">{stepResults.length} steps</span>
          <span className="text-xs text-muted-foreground">•</span>
          <span className="text-xs text-emerald-600 dark:text-emerald-400">{completedCount} completed</span>
          {failedCount > 0 && <span className="text-xs text-red-600 dark:text-red-400">{failedCount} failed</span>}
          {pendingCount > 0 && <span className="text-xs text-amber-600 dark:text-amber-400">{pendingCount} pending review</span>}
          <span className="text-xs text-muted-foreground ml-auto">{(totalDuration / 1000).toFixed(1)}s total</span>
        </div>

        <div className="space-y-2">
          {stepResults.map((r: any, idx: number) => (
            <div key={idx} className="border rounded-lg overflow-hidden" data-testid={`result-step-${idx}`}>
              <button
                className="w-full flex items-center gap-3 p-3 hover:bg-muted/50 transition-colors text-left"
                onClick={() => toggleStep(idx)}
                data-testid={`button-toggle-step-${idx}`}
              >
                {statusIcon(r.status)}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm truncate">{r.step}</span>
                    {r.role && r.role !== "general" && (
                      <Badge variant="outline" className="text-[10px] shrink-0">{r.role}</Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {r.retryCount > 0 && (
                    <Badge variant="outline" className="text-[10px]">
                      <RotateCcw className="h-2.5 w-2.5 mr-1" />{r.retryCount} retries
                    </Badge>
                  )}
                  {r.durationMs && (
                    <span className="text-xs text-muted-foreground">{(r.durationMs / 1000).toFixed(1)}s</span>
                  )}
                  {statusBadge(r.status)}
                  {expandedSteps[idx] ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </div>
              </button>

              {expandedSteps[idx] && (
                <div className="border-t p-3 space-y-3 bg-muted/20">
                  {r.output && (
                    <div>
                      <Label className="text-xs text-muted-foreground mb-1 block">Output</Label>
                      <div className="bg-muted/50 p-3 rounded-md overflow-auto max-h-60">
                        <pre className="text-xs whitespace-pre-wrap" data-testid={`text-step-output-${idx}`}>
                          {typeof r.output === "object" && r.output.response
                            ? r.output.response
                            : JSON.stringify(r.output, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                  {r.error && (
                    <div>
                      <Label className="text-xs text-muted-foreground mb-1 block">Error</Label>
                      <p className="text-xs text-destructive bg-red-50 dark:bg-red-950/30 p-2 rounded" data-testid={`text-step-error-${idx}`}>{r.error}</p>
                    </div>
                  )}
                  {r.reason && (
                    <p className="text-xs text-muted-foreground">{r.reason}</p>
                  )}
                  {r.requiresHumanReview && r.status === "pending_review" && r.logId && (
                    <div className="border-t pt-3 space-y-2" data-testid={`human-review-panel-${idx}`}>
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                        <span className="text-sm font-medium">Human Review Required</span>
                      </div>
                      <Textarea
                        placeholder="Review notes (optional)..."
                        value={reviewNotes[r.logId] || ""}
                        onChange={(e) => setReviewNotes(prev => ({ ...prev, [r.logId]: e.target.value }))}
                        className="text-sm"
                        data-testid={`input-review-notes-${idx}`}
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => onHumanReview(r.logId, "approved", reviewNotes[r.logId] || "")}
                          data-testid={`button-approve-step-${idx}`}
                        >
                          <ThumbsUp className="h-3.5 w-3.5 mr-1" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => onHumanReview(r.logId, "rejected", reviewNotes[r.logId] || "")}
                          data-testid={`button-reject-step-${idx}`}
                        >
                          <ThumbsDown className="h-3.5 w-3.5 mr-1" /> Reject
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {orchestrationType === "supervisor" && stepResults.length > 0 && (
          <div className="border-t pt-4 mt-4">
            <h4 className="font-medium text-sm mb-2 flex items-center gap-2">
              <Shield className="h-4 w-4 text-purple-500" />
              Supervisor Summary
            </h4>
            {(() => {
              const aggregation = stepResults.find((r: any) => r.step === "Result Aggregation" && r.status === "completed");
              if (aggregation?.output) {
                const summary = aggregation.output;
                return (
                  <div className="space-y-3" data-testid="supervisor-summary">
                    {summary.summary && (
                      <p className="text-sm bg-purple-50 dark:bg-purple-950/30 p-3 rounded-md">{summary.summary}</p>
                    )}
                    {summary.keyFindings?.length > 0 && (
                      <div>
                        <Label className="text-xs text-muted-foreground block mb-1">Key Findings</Label>
                        <ul className="text-xs space-y-1 list-disc pl-4">
                          {summary.keyFindings.map((f: string, i: number) => <li key={i}>{f}</li>)}
                        </ul>
                      </div>
                    )}
                    {summary.recommendations?.length > 0 && (
                      <div>
                        <Label className="text-xs text-muted-foreground block mb-1">Recommendations</Label>
                        <ul className="text-xs space-y-1 list-disc pl-4">
                          {summary.recommendations.map((r: string, i: number) => <li key={i}>{r}</li>)}
                        </ul>
                      </div>
                    )}
                    {summary.actionsRequired?.length > 0 && (
                      <div>
                        <Label className="text-xs text-muted-foreground block mb-1">Actions Required</Label>
                        <ul className="text-xs space-y-1 list-disc pl-4 text-amber-700 dark:text-amber-300">
                          {summary.actionsRequired.map((a: string, i: number) => <li key={i}>{a}</li>)}
                        </ul>
                      </div>
                    )}
                    {!summary.summary && !summary.keyFindings && (
                      <div className="bg-muted/50 p-3 rounded-md overflow-auto max-h-40">
                        <pre className="text-xs whitespace-pre-wrap">{typeof summary === "string" ? summary : JSON.stringify(summary, null, 2)}</pre>
                      </div>
                    )}
                  </div>
                );
              }
              return <p className="text-xs text-muted-foreground">No aggregated summary available</p>;
            })()}
          </div>
        )}
      </div>
    );
  } catch {
    return (
      <pre className="text-xs font-mono bg-muted p-3 rounded-md overflow-auto max-h-96">
        {executeResult}
      </pre>
    );
  }
}

function ExecutionHistorySection({ workflowId }: { workflowId: string }) {
  const { toast } = useToast();
  const { data: logs = [] } = useQuery<AiExecutionLog[]>({
    queryKey: ["/api/ai-execution-logs"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const stopMutation = useMutation({
    mutationFn: async (logId: string) => {
      const res = await apiRequest("POST", `/api/ai-execution-logs/${logId}/stop`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-execution-logs"] });
      toast({ title: "Execution stopped" });
    },
    onError: (err: Error) => toast({ title: err.message || "Failed to stop execution", variant: "destructive" }),
  });

  const workflowLogs = logs
    .filter(l => l.workflowId === workflowId && !l.parentLogId)
    .slice(0, 5);

  if (workflowLogs.length === 0) return null;

  return (
    <div className="space-y-2 pt-2 border-t" data-testid={`execution-history-${workflowId}`}>
      <div className="flex items-center gap-1.5">
        <History className="h-3 w-3 text-muted-foreground" />
        <span className="text-xs text-muted-foreground font-medium">Recent Executions</span>
      </div>
      {workflowLogs.map(log => (
        <div key={log.id} className="flex items-center gap-2 text-xs">
          {statusIcon(log.status)}
          <span className="text-muted-foreground">
            {log.startedAt ? new Date(log.startedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}
          </span>
          {log.durationMs && <span className="text-muted-foreground">({(log.durationMs / 1000).toFixed(1)}s)</span>}
          {statusBadge(log.status)}
          {(log.status === "running" || log.status === "pending_review") && (
            <Button
              variant="ghost"
              size="icon"
              className="h-5 w-5 ml-auto"
              onClick={() => stopMutation.mutate(log.id)}
              disabled={stopMutation.isPending}
              data-testid={`button-stop-execution-${log.id}`}
            >
              <Square className="h-3 w-3 text-red-500 fill-red-500" />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

export default function OrchestratorPage() {
  const { user } = useAuth();
  const isPlatformUser = !!(user as any)?._isPlatformUser;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState<AiOrchestratorWorkflow | null>(null);
  const [pendingDeleteWorkflowId, setPendingDeleteWorkflowId] = useState<string | null>(null);
  const [executeDialogOpen, setExecuteDialogOpen] = useState(false);
  const [executingWorkflowId, setExecutingWorkflowId] = useState<string | null>(null);
  const [executeResult, setExecuteResult] = useState<string | null>(null);
  const [resultsDialogOpen, setResultsDialogOpen] = useState(false);
  const [architectureOpen, setArchitectureOpen] = useState(false);

  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formTriggerType, setFormTriggerType] = useState("manual");
  const [formIsActive, setFormIsActive] = useState(true);
  const [formSteps, setFormSteps] = useState<WorkflowStep[]>([]);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [generatePrompt, setGeneratePrompt] = useState("");
  const [generatedWorkflow, setGeneratedWorkflow] = useState<AiOrchestratorWorkflow | null>(null);

  const [formOrchestrationType, setFormOrchestrationType] = useState("sequential");
  const [formSupervisorConfig, setFormSupervisorConfig] = useState({
    maxRetries: 2,
    humanReviewThreshold: "none",
    autoDecompose: false,
    errorEscalation: "stop",
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const { toast } = useToast();

  const { data: workflows = [], isLoading } = useQuery<AiOrchestratorWorkflow[]>({
    queryKey: [isPlatformUser ? "/api/ai-workflows/published" : "/api/ai-workflows"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const filteredWorkflows = useMemo(() => {
    let result = [...workflows];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(w =>
        w.name.toLowerCase().includes(q) || (w.description || "").toLowerCase().includes(q)
      );
    }
    result.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "name-desc") return b.name.localeCompare(a.name);
      if (sortBy === "active") return (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0);
      if (sortBy === "steps") return ((b.steps as any[])?.length || 0) - ((a.steps as any[])?.length || 0);
      return 0;
    });
    return result;
  }, [workflows, searchQuery, sortBy]);

  const { data: agents = [] } = useQuery<AiAgent[]>({
    queryKey: ["/api/ai-agents?limit=200"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: allIntegrations = [] } = useQuery<Integration[]>({
    queryKey: ["/api/integrations?limit=200"],
    enabled: !isPlatformUser,
  });

  const { data: allWorkflows = [] } = useQuery<AiOrchestratorWorkflow[]>({
    queryKey: ["/api/ai-workflows?limit=200"],
    enabled: !isPlatformUser,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: mySubscriptions = [] } = useQuery<WorkflowSubscription[]>({
    queryKey: ["/api/workflow-subscriptions/my"],
    enabled: isPlatformUser,
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/ai-workflows", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      setDialogOpen(false);
      resetForm();
      toast({ title: "Workflow created successfully" });
    },
    onError: () => toast({ title: "Failed to create workflow", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/ai-workflows/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      setDialogOpen(false);
      setEditingWorkflow(null);
      resetForm();
      toast({ title: "Workflow updated successfully" });
    },
    onError: () => toast({ title: "Failed to update workflow", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/ai-workflows/${id}`); },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      toast({ title: "Workflow deleted successfully" });
    },
    onError: () => toast({ title: "Failed to delete workflow", variant: "destructive" }),
  });

  const publishMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/publish`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows/published"] });
      toast({ title: "Workflow published" });
    },
    onError: () => toast({ title: "Failed to publish workflow", variant: "destructive" }),
  });

  const pauseMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/pause`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows/published"] });
      toast({ title: "Workflow paused" });
    },
    onError: () => toast({ title: "Failed to pause workflow", variant: "destructive" }),
  });

  const subscribeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/subscribe`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflow-subscriptions/my"] });
      toast({ title: "Subscribed to workflow" });
    },
    onError: (err: Error) => toast({ title: err.message || "Failed to subscribe", variant: "destructive" }),
  });

  const unsubscribeMutation = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/ai-workflows/${id}/subscribe`); },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflow-subscriptions/my"] });
      toast({ title: "Unsubscribed from workflow" });
    },
    onError: () => toast({ title: "Failed to unsubscribe", variant: "destructive" }),
  });

  const copyMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/copy`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows/published"] });
      toast({ title: "Workflow copied as local copy" });
    },
    onError: (err: Error) => toast({ title: err.message || "Failed to copy workflow", variant: "destructive" }),
  });

  const generateWorkflowMutation = useMutation({
    mutationFn: async (data: { prompt: string }) => {
      const res = await apiRequest("POST", "/api/ai-workflows/generate", data);
      const json = await res.json();
      if (!json.workflow) throw new Error(json.message || "Failed to generate workflow");
      return json;
    },
    onSuccess: (data) => {
      setGeneratedWorkflow(data.workflow);
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/account-statement"] });
      toast({ title: `Workflow created with ${data.stepCount} steps` });
    },
    onError: (err: Error) => {
      toast({ title: err.message || "Failed to generate workflow", variant: "destructive" });
    },
  });

  const executeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/execute`, {});
      return res.json();
    },
    onSuccess: (data) => {
      setExecuteResult(JSON.stringify(data, null, 2));
      setExecuteDialogOpen(false);
      setResultsDialogOpen(true);
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-execution-logs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/account-statement"] });
      toast({ title: "Workflow executed successfully" });
    },
    onError: () => toast({ title: "Failed to execute workflow", variant: "destructive" }),
  });

  const humanReviewMutation = useMutation({
    mutationFn: async ({ logId, decision, notes }: { logId: string; decision: string; notes: string }) => {
      const res = await apiRequest("POST", `/api/ai-execution-logs/${logId}/human-review`, { decision, notes });
      return { ...(await res.json()), _logId: logId, _decision: decision };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-execution-logs"] });
      if (executeResult) {
        try {
          const parsed = JSON.parse(executeResult);
          if (parsed.results) {
            parsed.results = parsed.results.map((r: any) =>
              r.logId === data._logId
                ? { ...r, status: data._decision === "approved" ? "completed" : "rejected", requiresHumanReview: false }
                : r
            );
            setExecuteResult(JSON.stringify(parsed, null, 2));
          }
        } catch {}
      }
      toast({ title: "Review submitted successfully" });
    },
    onError: () => toast({ title: "Failed to submit review", variant: "destructive" }),
  });

  function resetForm() {
    setFormName("");
    setFormDescription("");
    setFormTriggerType("manual");
    setFormIsActive(true);
    setFormSteps([]);
    setFormOrchestrationType("sequential");
    setFormSupervisorConfig({ maxRetries: 2, humanReviewThreshold: "none", autoDecompose: false, errorEscalation: "stop" });
  }

  function openCreateDialog() {
    setEditingWorkflow(null);
    resetForm();
    setDialogOpen(true);
  }

  function openEditDialog(workflow: AiOrchestratorWorkflow) {
    setEditingWorkflow(workflow);
    setFormName(workflow.name);
    setFormDescription(workflow.description || "");
    setFormTriggerType(workflow.triggerType);
    setFormIsActive(workflow.isActive);
    setFormOrchestrationType((workflow as any).orchestrationType || "sequential");
    const sc = (workflow as any).supervisorConfig || {};
    setFormSupervisorConfig({
      maxRetries: sc.maxRetries ?? 2,
      humanReviewThreshold: sc.humanReviewThreshold || "none",
      autoDecompose: sc.autoDecompose || false,
      errorEscalation: sc.errorEscalation || "stop",
    });
    const steps = (workflow.steps as any[]) || [];
    setFormSteps(
      steps.map((s: any) => ({
        name: s.name || "",
        stepType: (s.stepType as StepType) || "agent",
        agentId: s.agentId || "",
        workflowId: s.workflowId || "",
        integrationId: s.integrationId || "",
        serviceType: s.serviceType || "trigger-payroll-run",
        serviceConfig: s.serviceConfig || {},
        action: s.action || "",
        input: typeof s.input === "object" && s.input?.prompt ? s.input.prompt : (typeof s.input === "string" ? s.input : ""),
        stopOnError: s.stopOnError || false,
        roleLabel: s.roleLabel || "",
        requiresHumanApproval: s.requiresHumanApproval || false,
        retryOnFailure: s.retryOnFailure || false,
      })),
    );
    setDialogOpen(true);
  }

  function handleSubmit() {
    const parsedSteps = formSteps.map((step) => {
      const base = {
        name: step.name,
        stepType: step.stepType || "agent",
        action: step.action,
        stopOnError: step.stopOnError,
        roleLabel: step.roleLabel,
        requiresHumanApproval: step.requiresHumanApproval,
        retryOnFailure: step.retryOnFailure,
      };
      if (step.stepType === "orchestration") {
        return { ...base, workflowId: step.workflowId, agentId: "", input: {} };
      }
      if (step.stepType === "service") {
        const cfg: Record<string, any> = { ...step.serviceConfig };
        if (step.serviceType === "trigger-orchestration" && step.workflowId) cfg.orchestrationId = step.workflowId;
        if (step.serviceType === "trigger-agent" && step.agentId) cfg.agentId = step.agentId;
        if (step.serviceType === "trigger-agent" && step.input.trim()) cfg.prompt = step.input.trim();
        if (step.serviceType === "api-integration" && step.integrationId) cfg.integrationId = step.integrationId;
        return { ...base, serviceType: step.serviceType, serviceConfig: cfg, integrationId: step.integrationId || "", agentId: "", workflowId: "", input: {} };
      }
      return { ...base, agentId: step.agentId, input: step.input.trim() ? { prompt: step.input.trim() } : {} };
    });

    const payload: any = {
      name: formName,
      description: formDescription,
      triggerType: formTriggerType,
      isActive: formIsActive,
      steps: parsedSteps,
      orchestrationType: formOrchestrationType,
      supervisorConfig: formOrchestrationType !== "sequential" ? formSupervisorConfig : {},
      metadata: {},
    };

    if (editingWorkflow) {
      updateMutation.mutate({ id: editingWorkflow.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  function addStep() {
    setFormSteps([...formSteps, { name: "", stepType: "agent", agentId: "", workflowId: "", integrationId: "", serviceType: "trigger-payroll-run", serviceConfig: {}, action: "", input: "", stopOnError: false, roleLabel: "", requiresHumanApproval: false, retryOnFailure: false }]);
  }

  function removeStep(index: number) {
    setFormSteps(formSteps.filter((_, i) => i !== index));
  }

  function moveStepUp(index: number) {
    if (index <= 0) return;
    const updated = [...formSteps];
    [updated[index - 1], updated[index]] = [updated[index], updated[index - 1]];
    setFormSteps(updated);
  }

  function moveStepDown(index: number) {
    if (index >= formSteps.length - 1) return;
    const updated = [...formSteps];
    [updated[index], updated[index + 1]] = [updated[index + 1], updated[index]];
    setFormSteps(updated);
  }

  function updateStep(index: number, field: keyof WorkflowStep, value: any) {
    const updated = [...formSteps];
    (updated[index] as any)[field] = value;
    setFormSteps(updated);
  }

  function getAgentName(agentId: string) {
    const agent = agents.find((a) => a.id === agentId);
    return agent?.name || agentId;
  }

  function isSubscribed(workflowId: string) {
    return mySubscriptions.some((s) => s.workflowId === workflowId);
  }

  function handleHumanReview(logId: string, decision: string, notes: string) {
    humanReviewMutation.mutate({ logId, decision, notes });
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-4" data-testid="loading-orchestrator">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (<Skeleton key={i} className="h-48" />))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="orchestrator-page">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <GitBranch className="h-6 w-6 text-muted-foreground" />
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            AI Agent Orchestrator
          </h1>
          {isPlatformUser && (
            <Badge variant="outline" className="ml-2">Subscription View</Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setArchitectureOpen(true)} data-testid="button-architecture-info">
            <Info className="h-4 w-4 mr-1" /> Architecture
          </Button>
          <Button variant="outline" onClick={() => { setGenerateDialogOpen(true); setGeneratePrompt(""); setGeneratedWorkflow(null); }} data-testid="button-generate-workflow">
            <Sparkles className="h-4 w-4 mr-2" /> Generate with AI
          </Button>
          <Button onClick={openCreateDialog} data-testid="button-create-workflow">
            <Plus className="h-4 w-4 mr-2" /> Create Workflow
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            placeholder="Search workflows…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-ring"
            data-testid="input-search-workflows"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" data-testid="select-sort-workflows" title="Sort">
              <ArrowUpDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {[
              { value: "name", label: "Name (A–Z)" },
              { value: "name-desc", label: "Name (Z–A)" },
              { value: "active", label: "Active first" },
              { value: "steps", label: "Most steps" },
            ].map(opt => (
              <DropdownMenuItem key={opt.value} onClick={() => setSortBy(opt.value)} className="gap-2">
                <Check className={`h-3.5 w-3.5 ${sortBy === opt.value ? "opacity-100" : "opacity-0"}`} />
                {opt.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex items-center border rounded-md overflow-hidden">
          <Button variant={viewMode === "grid" ? "default" : "ghost"} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode("grid")} data-testid="button-view-grid-workflows">
            <LayoutGrid className="h-4 w-4" />
          </Button>
          <Button variant={viewMode === "list" ? "default" : "ghost"} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode("list")} data-testid="button-view-list-workflows">
            <List className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {workflows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Settings className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-empty-state">
              {isPlatformUser
                ? "No published workflows available for subscription."
                : "No workflows yet. Create one to get started."}
            </p>
          </CardContent>
        </Card>
      ) : filteredWorkflows.length === 0 ? (
        <div className="text-center py-10 text-muted-foreground text-sm" data-testid="text-no-results-workflows">
          No workflows match your search.
        </div>
      ) : viewMode === "list" ? (
        <div className="space-y-2" data-testid="workflows-list-view">
          {filteredWorkflows.map((workflow) => {
            const steps = (workflow.steps as any[]) || [];
            const subscribed = isPlatformUser && isSubscribed(workflow.id);
            const orchType = (workflow as any).orchestrationType || "sequential";
            return (
              <div key={workflow.id} className="flex items-center gap-3 p-3 border rounded-lg bg-card hover:bg-muted/30 transition-colors" data-testid={`card-workflow-${workflow.id}`}>
                <GitBranch className="w-5 h-5 text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate" data-testid={`text-workflow-name-${workflow.id}`}>{workflow.name.replace(" (Local Copy)", "")}</p>
                  {workflow.description && <p className="text-xs text-muted-foreground truncate">{workflow.description}</p>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <Badge variant={workflow.isActive ? "default" : "secondary"} data-testid={`badge-workflow-status-${workflow.id}`}>{workflow.isActive ? "Active" : "Inactive"}</Badge>
                  <Badge variant="outline" className="hidden sm:inline-flex" data-testid={`badge-workflow-steps-${workflow.id}`}>{steps.length} step{steps.length !== 1 ? "s" : ""}</Badge>
                  {getPublishBadge(workflow.publishStatus)}
                </div>
                {!isPlatformUser && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" data-testid={`button-workflow-menu-${workflow.id}`}>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEditDialog(workflow)} data-testid={`button-edit-workflow-${workflow.id}`}><Pencil className="h-4 w-4 mr-2" /> Edit</DropdownMenuItem>
                      {workflow.publishStatus !== "published" && <DropdownMenuItem onClick={() => publishMutation.mutate(workflow.id)} data-testid={`button-publish-workflow-${workflow.id}`}><Globe className="h-4 w-4 mr-2" /> Publish</DropdownMenuItem>}
                      {workflow.publishStatus === "published" && <DropdownMenuItem onClick={() => pauseMutation.mutate(workflow.id)} data-testid={`button-pause-workflow-${workflow.id}`}><Pause className="h-4 w-4 mr-2" /> Pause</DropdownMenuItem>}
                      <DropdownMenuItem onClick={() => setPendingDeleteWorkflowId(workflow.id)} className="text-destructive" data-testid={`button-delete-workflow-${workflow.id}`}><Trash2 className="h-4 w-4 mr-2" /> Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                {isPlatformUser && (
                  <Button size="sm" variant={subscribed ? "secondary" : "default"} className="shrink-0 h-7 text-xs"
                    onClick={() => subscribed ? unsubscribeMutation.mutate(workflow.id) : subscribeMutation.mutate(workflow.id)}>
                    {subscribed ? "Unsubscribe" : "Subscribe"}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredWorkflows.map((workflow) => {
            const steps = (workflow.steps as any[]) || [];
            const subscribed = isPlatformUser && isSubscribed(workflow.id);
            const orchType = (workflow as any).orchestrationType || "sequential";
            return (
              <Card key={workflow.id} data-testid={`card-workflow-${workflow.id}`}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-medium truncate" data-testid={`text-workflow-name-${workflow.id}`}>
                          {workflow.name.replace(" (Local Copy)", "")}
                        </h3>
                        {isPlatformUser && (workflow as any).companyId && (
                          <Badge variant="outline" className="text-xs shrink-0 border-blue-500 text-blue-600" data-testid={`badge-local-copy-${workflow.id}`}>
                            Local Copy
                          </Badge>
                        )}
                      </div>
                      {workflow.description && (
                        <p className="text-sm text-muted-foreground mt-1 line-clamp-2" data-testid={`text-workflow-desc-${workflow.id}`}>
                          {workflow.description}
                        </p>
                      )}
                    </div>
                    {!isPlatformUser && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon" variant="ghost" data-testid={`button-workflow-menu-${workflow.id}`}>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openEditDialog(workflow)} data-testid={`button-edit-workflow-${workflow.id}`}>
                            <Pencil className="h-4 w-4 mr-2" /> Edit
                          </DropdownMenuItem>
                          {workflow.publishStatus !== "published" && (
                            <DropdownMenuItem onClick={() => publishMutation.mutate(workflow.id)} data-testid={`button-publish-workflow-${workflow.id}`}>
                              <Globe className="h-4 w-4 mr-2" /> Publish
                            </DropdownMenuItem>
                          )}
                          {workflow.publishStatus === "published" && (
                            <DropdownMenuItem onClick={() => pauseMutation.mutate(workflow.id)} data-testid={`button-pause-workflow-${workflow.id}`}>
                              <Pause className="h-4 w-4 mr-2" /> Pause
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => setPendingDeleteWorkflowId(workflow.id)} className="text-destructive" data-testid={`button-delete-workflow-${workflow.id}`}>
                            <Trash2 className="h-4 w-4 mr-2" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant={workflow.isActive ? "default" : "secondary"} data-testid={`badge-workflow-status-${workflow.id}`}>
                      {workflow.isActive ? "Active" : "Inactive"}
                    </Badge>
                    {getOrchestrationBadge(orchType)}
                    <Badge variant="outline" data-testid={`badge-workflow-trigger-${workflow.id}`}>
                      {workflow.triggerType}
                    </Badge>
                    <Badge variant="outline" data-testid={`badge-workflow-steps-${workflow.id}`}>
                      {steps.length} step{steps.length !== 1 ? "s" : ""}
                    </Badge>
                    <span data-testid={`badge-workflow-publish-${workflow.id}`}>
                      {getPublishBadge(workflow.publishStatus)}
                    </span>
                  </div>

                  {steps.length > 0 && (
                    <div className="space-y-1 pt-2" data-testid={`pipeline-${workflow.id}`}>
                      {steps.map((step: any, idx: number) => (
                        <div key={idx} className="flex flex-col items-center">
                          <div className="flex items-center gap-2 w-full rounded-md border p-2 text-xs">
                            {step.stepType === "orchestration" ? (
                              <Network className="h-3 w-3 text-blue-500 shrink-0" />
                            ) : step.stepType === "service" ? (
                              <Zap className="h-3 w-3 text-amber-500 shrink-0" />
                            ) : (
                              <Sparkles className="h-3 w-3 text-violet-500 shrink-0" />
                            )}
                            <span className="truncate font-medium">{step.name || `Step ${idx + 1}`}</span>
                            {step.stepType === "orchestration" && (
                              <Badge variant="outline" className="text-[10px] shrink-0 border-blue-300 text-blue-600 dark:text-blue-400">Sub-Orch</Badge>
                            )}
                            {step.stepType === "service" && step.serviceType !== "api-integration" && (
                              <Badge variant="outline" className="text-[10px] shrink-0 border-amber-300 text-amber-600 dark:text-amber-400">Service</Badge>
                            )}
                            {step.stepType === "service" && step.serviceType === "api-integration" && (
                              <Badge variant="outline" className="text-[10px] shrink-0 border-cyan-300 text-cyan-600 dark:text-cyan-400">Integration</Badge>
                            )}
                            {step.roleLabel && step.stepType !== "orchestration" && step.stepType !== "service" && (
                              <Badge variant="outline" className="text-[10px] shrink-0">{step.roleLabel}</Badge>
                            )}
                            <span className="text-muted-foreground truncate ml-auto">
                              {step.stepType === "orchestration"
                                ? (workflows.find(w => w.id === step.workflowId)?.name || step.workflowId || "—")
                                : step.stepType === "service" && step.serviceType === "api-integration"
                                ? (allIntegrations.find(i => i.id === (step.integrationId || step.serviceConfig?.integrationId))?.name || "Integration")
                                : step.stepType === "service"
                                ? (SERVICE_TYPES.find(s => s.value === step.serviceType)?.label || step.serviceType || "—")
                                : getAgentName(step.agentId)}
                            </span>
                          </div>
                          {idx < steps.length - 1 && (
                            <ArrowDown className="h-3 w-3 text-muted-foreground my-0.5" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2 mt-2">
                    {isPlatformUser ? (
                      (workflow as any).companyId ? (
                        <>
                          <Button variant="outline" size="sm" className="flex-1" onClick={() => openEditDialog(workflow)} data-testid={`button-edit-local-${workflow.id}`}>
                            <Pencil className="h-4 w-4 mr-2" /> Edit
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setPendingDeleteWorkflowId(workflow.id)} data-testid={`button-delete-local-${workflow.id}`}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      ) : (
                        <>
                          {subscribed ? (
                            <Button variant="outline" size="sm" className="flex-1" onClick={() => unsubscribeMutation.mutate(workflow.id)} disabled={unsubscribeMutation.isPending} data-testid={`button-unsubscribe-workflow-${workflow.id}`}>
                              <BellOff className="h-4 w-4 mr-2" />
                              {unsubscribeMutation.isPending ? "Unsubscribing..." : "Unsubscribe"}
                            </Button>
                          ) : (
                            <Button size="sm" className="flex-1" onClick={() => subscribeMutation.mutate(workflow.id)} disabled={subscribeMutation.isPending} data-testid={`button-subscribe-workflow-${workflow.id}`}>
                              <Bell className="h-4 w-4 mr-2" />
                              {subscribeMutation.isPending ? "Subscribing..." : "Subscribe"}
                            </Button>
                          )}
                          <Button variant="outline" size="sm" onClick={() => copyMutation.mutate(workflow.id)} disabled={copyMutation.isPending} data-testid={`button-copy-workflow-${workflow.id}`}>
                            {copyMutation.isPending ? "Copying..." : "Copy"}
                          </Button>
                        </>
                      )
                    ) : (
                      workflow.isActive && (
                        <Button variant="outline" size="sm" className="w-full" onClick={() => { setExecutingWorkflowId(workflow.id); setExecuteDialogOpen(true); }} data-testid={`button-execute-workflow-${workflow.id}`}>
                          <Play className="h-4 w-4 mr-2" /> Execute
                        </Button>
                      )
                    )}
                  </div>

                  {!isPlatformUser && <ExecutionHistorySection workflowId={workflow.id} />}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) { setEditingWorkflow(null); resetForm(); } }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-dialog-title">
              {editingWorkflow ? "Edit Workflow" : "Create Workflow"}
            </DialogTitle>
          </DialogHeader>
          <Tabs defaultValue="general" className="w-full">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="general" data-testid="tab-general">General</TabsTrigger>
              <TabsTrigger value="orchestration" data-testid="tab-orchestration">Orchestration</TabsTrigger>
              <TabsTrigger value="steps" data-testid="tab-steps">Steps ({formSteps.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="general" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="wf-name">Name</Label>
                <Input id="wf-name" value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="Workflow name" data-testid="input-workflow-name" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wf-desc">Description</Label>
                <Textarea id="wf-desc" value={formDescription} onChange={(e) => setFormDescription(e.target.value)} placeholder="Describe what this workflow does" data-testid="input-workflow-description" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wf-trigger">Trigger Type</Label>
                <Select value={formTriggerType} onValueChange={setFormTriggerType}>
                  <SelectTrigger data-testid="select-trigger-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Manual</SelectItem>
                    <SelectItem value="scheduled">Scheduled</SelectItem>
                    <SelectItem value="event-driven">Event-driven</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="wf-active" checked={formIsActive} onCheckedChange={(checked) => setFormIsActive(checked as boolean)} data-testid="checkbox-workflow-active" />
                <Label htmlFor="wf-active">Active</Label>
              </div>
            </TabsContent>

            <TabsContent value="orchestration" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label>Orchestration Type</Label>
                <Select value={formOrchestrationType} onValueChange={setFormOrchestrationType}>
                  <SelectTrigger data-testid="select-orchestration-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sequential">Sequential</SelectItem>
                    <SelectItem value="supervisor">Supervisor (Coordinator)</SelectItem>
                    <SelectItem value="parallel">Parallel</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {formOrchestrationType === "sequential" && "Steps execute one after another, passing context forward."}
                  {formOrchestrationType === "supervisor" && "Master orchestrator decomposes tasks, delegates to specialists, monitors progress, and aggregates results."}
                  {formOrchestrationType === "parallel" && "All steps execute simultaneously for independent tasks."}
                </p>
              </div>

              {formOrchestrationType !== "sequential" && (
                <Card className="border-dashed">
                  <CardContent className="p-4 space-y-4">
                    <h4 className="font-medium text-sm flex items-center gap-2">
                      <Settings className="h-4 w-4" />
                      {formOrchestrationType === "supervisor" ? "Supervisor" : "Parallel"} Configuration
                    </h4>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Max Retries per Step</Label>
                        <Input
                          type="number" min={0} max={5}
                          value={formSupervisorConfig.maxRetries}
                          onChange={(e) => setFormSupervisorConfig(prev => ({ ...prev, maxRetries: parseInt(e.target.value) || 0 }))}
                          data-testid="input-max-retries"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Error Escalation Policy</Label>
                        <Select value={formSupervisorConfig.errorEscalation} onValueChange={(val) => setFormSupervisorConfig(prev => ({ ...prev, errorEscalation: val }))}>
                          <SelectTrigger data-testid="select-error-escalation"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="stop">Stop on Error</SelectItem>
                            <SelectItem value="skip">Skip Failed Steps</SelectItem>
                            <SelectItem value="retry-then-skip">Retry then Skip</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs">Human Review Threshold</Label>
                      <Select value={formSupervisorConfig.humanReviewThreshold} onValueChange={(val) => setFormSupervisorConfig(prev => ({ ...prev, humanReviewThreshold: val }))}>
                        <SelectTrigger data-testid="select-human-review"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No Human Review</SelectItem>
                          <SelectItem value="high-stakes-only">High-Stakes Steps Only</SelectItem>
                          <SelectItem value="all">All Steps Require Review</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {formOrchestrationType === "supervisor" && (
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="auto-decompose"
                          checked={formSupervisorConfig.autoDecompose}
                          onCheckedChange={(checked) => setFormSupervisorConfig(prev => ({ ...prev, autoDecompose: checked as boolean }))}
                          data-testid="checkbox-auto-decompose"
                        />
                        <Label htmlFor="auto-decompose" className="text-sm">Auto-decompose tasks (AI plans execution before running)</Label>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="steps" className="space-y-4 mt-4">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-base font-medium">Pipeline Steps</Label>
                <Button variant="outline" size="sm" onClick={addStep} data-testid="button-add-step">
                  <Plus className="h-4 w-4 mr-1" /> Add Step
                </Button>
              </div>

              {formSteps.map((step, idx) => (
                <Card key={idx} data-testid={`card-step-${idx}`}>
                  <CardContent className="p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <GripVertical className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-medium text-muted-foreground">Step {idx + 1}</span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveStepUp(idx)} disabled={idx === 0} data-testid={`button-move-step-up-${idx}`}>
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveStepDown(idx)} disabled={idx === formSteps.length - 1} data-testid={`button-move-step-down-${idx}`}>
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => removeStep(idx)} data-testid={`button-remove-step-${idx}`}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label>Name</Label>
                        <Input value={step.name} onChange={(e) => updateStep(idx, "name", e.target.value)} placeholder="Step name" data-testid={`input-step-name-${idx}`} />
                      </div>
                      <div className="space-y-1">
                        <Label>Step Type</Label>
                        <Select value={step.stepType || "agent"} onValueChange={(val) => updateStep(idx, "stepType", val as StepType)}>
                          <SelectTrigger data-testid={`select-step-type-${idx}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="agent">
                              <span className="flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5 text-violet-500" /> AI Agent</span>
                            </SelectItem>
                            <SelectItem value="orchestration">
                              <span className="flex items-center gap-1.5"><Network className="h-3.5 w-3.5 text-blue-500" /> Sub-Orchestration</span>
                            </SelectItem>
                            <SelectItem value="service">
                              <span className="flex items-center gap-1.5"><Zap className="h-3.5 w-3.5 text-amber-500" /> Service Call</span>
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {(step.stepType === "agent" || !step.stepType) && (
                      <>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label>Agent</Label>
                            <Select value={step.agentId} onValueChange={(val) => updateStep(idx, "agentId", val)}>
                              <SelectTrigger data-testid={`select-step-agent-${idx}`}><SelectValue placeholder="Select agent" /></SelectTrigger>
                              <SelectContent>
                                {agents.map((agent) => (
                                  <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label>Agent Role</Label>
                            <Select value={step.roleLabel || "general"} onValueChange={(val) => updateStep(idx, "roleLabel", val === "general" ? "" : val)}>
                              <SelectTrigger data-testid={`select-step-role-${idx}`}><SelectValue placeholder="Select role" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="general">General</SelectItem>
                                <SelectItem value="Data Fetcher">Data Fetcher</SelectItem>
                                <SelectItem value="Analyzer">Analyzer</SelectItem>
                                <SelectItem value="Validator">Validator</SelectItem>
                                <SelectItem value="Recommender">Recommender</SelectItem>
                                <SelectItem value="Reporter">Reporter</SelectItem>
                                <SelectItem value="Compliance Checker">Compliance Checker</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <Label>Action Label</Label>
                          <Input value={step.action} onChange={(e) => updateStep(idx, "action", e.target.value)} placeholder="e.g. calculate_payroll, validate_attendance" data-testid={`input-step-action-${idx}`} />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <Label>Prompt</Label>
                            <GenerateWithAI
                              type="step-prompt"
                              context={step.agentId ? `Step name: ${step.name}. Agent action: ${step.action}` : `Step name: ${step.name}`}
                              onGenerate={(text) => updateStep(idx, "input", text)}
                            />
                          </div>
                          <Textarea value={step.input} onChange={(e) => updateStep(idx, "input", e.target.value)} placeholder="Describe what this agent step should do. Previous step outputs are injected automatically." className="text-sm" rows={3} data-testid={`input-step-prompt-${idx}`} />
                        </div>
                      </>
                    )}

                    {step.stepType === "orchestration" && (
                      <>
                        <div className="bg-blue-50 dark:bg-blue-950/30 rounded-md p-2.5 text-xs text-blue-700 dark:text-blue-300 flex items-start gap-1.5">
                          <Network className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                          <span>This step will execute the selected orchestration as a nested sub-workflow. Outputs from previous steps are passed as context.</span>
                        </div>
                        <div className="space-y-1">
                          <Label>Target Orchestration</Label>
                          <Select value={step.workflowId} onValueChange={(val) => updateStep(idx, "workflowId", val)}>
                            <SelectTrigger data-testid={`select-step-workflow-${idx}`}><SelectValue placeholder="Select orchestration to call" /></SelectTrigger>
                            <SelectContent>
                              {(allWorkflows.length > 0 ? allWorkflows : workflows).filter(w => w.id !== (editingWorkflow?.id || "")).map((wf) => (
                                <SelectItem key={wf.id} value={wf.id}>{wf.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label>Action Label</Label>
                          <Input value={step.action} onChange={(e) => updateStep(idx, "action", e.target.value)} placeholder="e.g. run_payroll_calculation" data-testid={`input-step-action-orch-${idx}`} />
                        </div>
                      </>
                    )}

                    {step.stepType === "service" && (
                      <>
                        <div className="space-y-1">
                          <Label>Service Type</Label>
                          <Select value={step.serviceType || "trigger-payroll-run"} onValueChange={(val) => updateStep(idx, "serviceType", val)}>
                            <SelectTrigger data-testid={`select-step-service-${idx}`}><SelectValue placeholder="Select service" /></SelectTrigger>
                            <SelectContent>
                              {SERVICE_TYPES.map((svc) => (
                                <SelectItem key={svc.value} value={svc.value}>{svc.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {step.serviceType && (
                            <p className="text-[11px] text-muted-foreground pt-0.5">
                              {SERVICE_TYPES.find(s => s.value === step.serviceType)?.description}
                            </p>
                          )}
                        </div>

                        {step.serviceType === "trigger-orchestration" && (
                          <div className="space-y-1">
                            <Label>Target Orchestration</Label>
                            <Select value={step.workflowId} onValueChange={(val) => updateStep(idx, "workflowId", val)}>
                              <SelectTrigger data-testid={`select-step-svc-workflow-${idx}`}><SelectValue placeholder="Select orchestration to trigger" /></SelectTrigger>
                              <SelectContent>
                                {(allWorkflows.length > 0 ? allWorkflows : workflows).filter(w => w.id !== (editingWorkflow?.id || "")).map((wf) => (
                                  <SelectItem key={wf.id} value={wf.id}>{wf.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}

                        {step.serviceType === "trigger-agent" && (
                          <>
                            <div className="space-y-1">
                              <Label>Agent to Trigger</Label>
                              <Select value={step.agentId} onValueChange={(val) => updateStep(idx, "agentId", val)}>
                                <SelectTrigger data-testid={`select-step-svc-agent-${idx}`}><SelectValue placeholder="Select agent" /></SelectTrigger>
                                <SelectContent>
                                  {agents.map((agent) => (
                                    <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label>Prompt</Label>
                              <Textarea value={step.input} onChange={(e) => updateStep(idx, "input", e.target.value)} placeholder="Prompt to send to the agent..." className="text-sm" rows={2} data-testid={`input-step-svc-prompt-${idx}`} />
                            </div>
                          </>
                        )}

                        {step.serviceType === "http-request" && (
                          <>
                            <div className="grid grid-cols-3 gap-2">
                              <div className="space-y-1">
                                <Label>Method</Label>
                                <Select value={step.serviceConfig?.method || "GET"} onValueChange={(val) => updateStep(idx, "serviceConfig", { ...step.serviceConfig, method: val })}>
                                  <SelectTrigger data-testid={`select-step-http-method-${idx}`}><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="GET">GET</SelectItem>
                                    <SelectItem value="POST">POST</SelectItem>
                                    <SelectItem value="PUT">PUT</SelectItem>
                                    <SelectItem value="PATCH">PATCH</SelectItem>
                                    <SelectItem value="DELETE">DELETE</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="col-span-2 space-y-1">
                                <Label>URL</Label>
                                <Input value={step.serviceConfig?.url || ""} onChange={(e) => updateStep(idx, "serviceConfig", { ...step.serviceConfig, url: e.target.value })} placeholder="https://api.example.com/endpoint" data-testid={`input-step-http-url-${idx}`} />
                              </div>
                            </div>
                          </>
                        )}

                        {step.serviceType === "api-integration" && (
                          <div className="space-y-1">
                            <Label>API Integration Touchpoint</Label>
                            <Select value={step.integrationId} onValueChange={(val) => updateStep(idx, "integrationId", val)}>
                              <SelectTrigger data-testid={`select-step-integration-${idx}`}><SelectValue placeholder="Select integration" /></SelectTrigger>
                              <SelectContent>
                                {allIntegrations.filter(i => i.status === "active").map((intg) => (
                                  <SelectItem key={intg.id} value={intg.id}>
                                    <div className="flex items-center gap-2">
                                      <Cable className="h-3 w-3 shrink-0" />
                                      <span>{intg.name}</span>
                                      <span className="text-muted-foreground text-xs">{intg.method}</span>
                                    </div>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {step.integrationId && (() => {
                              const intg = allIntegrations.find(i => i.id === step.integrationId);
                              return intg ? (
                                <p className="text-[11px] text-muted-foreground pt-0.5">{intg.method} {intg.baseUrl}{intg.endpoint}</p>
                              ) : null;
                            })()}
                          </div>
                        )}

                        <div className="space-y-1">
                          <Label>Action Label</Label>
                          <Input value={step.action} onChange={(e) => updateStep(idx, "action", e.target.value)} placeholder="e.g. trigger_payroll_service" data-testid={`input-step-action-svc-${idx}`} />
                        </div>
                      </>
                    )}
                    <div className="flex items-center gap-4 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Checkbox checked={step.stopOnError} onCheckedChange={(checked) => updateStep(idx, "stopOnError", checked as boolean)} data-testid={`checkbox-step-stop-on-error-${idx}`} />
                        <Label className="text-xs">Stop on error</Label>
                      </div>
                      {formOrchestrationType !== "sequential" && (
                        <>
                          <div className="flex items-center gap-2">
                            <Checkbox checked={step.requiresHumanApproval} onCheckedChange={(checked) => updateStep(idx, "requiresHumanApproval", checked as boolean)} data-testid={`checkbox-step-human-approval-${idx}`} />
                            <Label className="text-xs">Requires human approval</Label>
                          </div>
                          <div className="flex items-center gap-2">
                            <Checkbox checked={step.retryOnFailure} onCheckedChange={(checked) => updateStep(idx, "retryOnFailure", checked as boolean)} data-testid={`checkbox-step-retry-${idx}`} />
                            <Label className="text-xs">Retry on failure</Label>
                          </div>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </TabsContent>
          </Tabs>

          <Button
            onClick={handleSubmit}
            disabled={!formName || createMutation.isPending || updateMutation.isPending}
            className="w-full mt-4"
            data-testid="button-submit-workflow"
          >
            {createMutation.isPending || updateMutation.isPending
              ? "Saving..."
              : editingWorkflow ? "Update Workflow" : "Create Workflow"}
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog open={executeDialogOpen} onOpenChange={setExecuteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle data-testid="text-execute-dialog-title">Execute Workflow</DialogTitle>
          </DialogHeader>
          {executingWorkflowId && (() => {
            const wf = workflows.find(w => w.id === executingWorkflowId);
            const orchType = (wf as any)?.orchestrationType || "sequential";
            return (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  {getOrchestrationBadge(orchType)}
                  <span className="text-sm font-medium">{wf?.name}</span>
                </div>
                {orchType === "supervisor" && (
                  <div className="bg-purple-50 dark:bg-purple-950/30 p-3 rounded-md text-xs text-purple-800 dark:text-purple-200">
                    <div className="flex items-center gap-1.5 mb-1 font-medium">
                      <Shield className="h-3.5 w-3.5" /> Supervisor Mode
                    </div>
                    The orchestrator will decompose tasks, delegate to specialist agents, retry on failures, and aggregate results. Steps flagged for human review will pause for your approval.
                  </div>
                )}
                {orchType === "parallel" && (
                  <div className="bg-blue-50 dark:bg-blue-950/30 p-3 rounded-md text-xs text-blue-800 dark:text-blue-200">
                    <div className="flex items-center gap-1.5 mb-1 font-medium">
                      <Zap className="h-3.5 w-3.5" /> Parallel Mode
                    </div>
                    All steps will execute simultaneously for faster processing.
                  </div>
                )}
                <p className="text-sm text-muted-foreground">Are you sure you want to execute this workflow?</p>
              </div>
            );
          })()}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setExecuteDialogOpen(false)} data-testid="button-cancel-execute">Cancel</Button>
            <Button onClick={() => { if (executingWorkflowId) executeMutation.mutate(executingWorkflowId); }} disabled={executeMutation.isPending} data-testid="button-confirm-execute">
              <Play className="h-4 w-4 mr-2" />
              {executeMutation.isPending ? "Executing..." : "Execute"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={resultsDialogOpen} onOpenChange={setResultsDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-results-dialog-title">Execution Results</DialogTitle>
          </DialogHeader>
          <div data-testid="text-execution-result">
            <ExecutionResultsView executeResult={executeResult} onHumanReview={handleHumanReview} />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={architectureOpen} onOpenChange={setArchitectureOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Orchestration Architecture</DialogTitle>
          </DialogHeader>
          <ArchitecturePanel onClose={() => setArchitectureOpen(false)} />
        </DialogContent>
      </Dialog>

      <Dialog open={generateDialogOpen} onOpenChange={setGenerateDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-generate-workflow-title">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                Generate Orchestrator Workflow with AI
              </div>
            </DialogTitle>
          </DialogHeader>

          {!generatedWorkflow ? (
            <div className="space-y-4">
              <div className="bg-muted/50 p-4 rounded-lg space-y-2">
                <p className="text-sm text-muted-foreground">
                  Describe what you want the workflow to accomplish. The AI will analyze your available agents and intelligently sequence them into an orchestrator workflow with the optimal orchestration type.
                </p>
                <p className="text-sm italic text-muted-foreground">
                  Example: "Create a full recruitment pipeline that fetches job data, screens candidates, analyzes their qualifications, validates compliance, and generates hiring recommendations"
                </p>
              </div>

              {agents.length === 0 && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 rounded-md text-sm text-amber-800 dark:text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                  No AI agents found. Create some agents first on the AI Agents page so the workflow can reference them.
                </div>
              )}

              {agents.length > 0 && (
                <div className="text-xs text-muted-foreground">
                  {agents.length} agent{agents.length !== 1 ? "s" : ""} available across modules
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="generate-prompt">Describe your workflow</Label>
                <Textarea
                  id="generate-prompt"
                  value={generatePrompt}
                  onChange={(e) => setGeneratePrompt(e.target.value)}
                  placeholder="Describe the workflow you want to create..."
                  className="min-h-[120px]"
                  data-testid="input-generate-workflow-prompt"
                />
              </div>

              <Button
                onClick={() => generateWorkflowMutation.mutate({ prompt: generatePrompt })}
                disabled={!generatePrompt.trim() || generateWorkflowMutation.isPending || agents.length === 0}
                className="w-full"
                data-testid="button-run-generate-workflow"
              >
                {generateWorkflowMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Generating workflow... This may take a moment
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 mr-2" />
                    Generate Workflow
                  </>
                )}
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-3 rounded-md">
                <p className="text-sm font-medium text-emerald-800 dark:text-emerald-200" data-testid="text-generate-workflow-success">
                  Workflow created successfully
                </p>
              </div>

              <Card>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-base" data-testid="text-generated-workflow-name">{generatedWorkflow.name}</h3>
                    {getOrchestrationBadge((generatedWorkflow as any).orchestrationType || "sequential")}
                  </div>
                  <p className="text-sm text-muted-foreground">{generatedWorkflow.description}</p>

                  <div className="space-y-2 mt-3">
                    <Label className="text-sm font-medium">Pipeline Steps ({((generatedWorkflow.steps as any[]) || []).length})</Label>
                    {((generatedWorkflow.steps as any[]) || []).map((step: any, idx: number) => (
                      <div key={idx} className="flex items-center gap-3 p-2.5 bg-muted/50 rounded-md" data-testid={`generated-step-${idx}`}>
                        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-primary/10 text-primary text-xs font-bold flex-shrink-0">
                          {idx + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium truncate">{step.name}</span>
                            {step.roleLabel && (
                              <Badge variant="outline" className="text-[10px]">{step.roleLabel}</Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {step.stepType === "orchestration"
                              ? ("Sub-Orchestration: " + (workflows.find(w => w.id === step.workflowId)?.name || step.workflowId || "—"))
                              : step.stepType === "service"
                              ? ("Service: " + (SERVICE_TYPES.find(s => s.value === step.serviceType)?.label || step.serviceType || "—"))
                              : (getAgentName(step.agentId) + (step.action ? " \u00b7 " + step.action : ""))}
                          </p>
                        </div>
                        <div className="flex gap-1 flex-shrink-0">
                          {step.stopOnError && <Badge variant="secondary" className="text-[9px]">Stop on Error</Badge>}
                          {step.requiresHumanApproval && <Badge variant="secondary" className="text-[9px]">Human Review</Badge>}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    openEditDialog(generatedWorkflow);
                    setGenerateDialogOpen(false);
                  }}
                  data-testid="button-edit-generated-workflow"
                >
                  <Pencil className="h-4 w-4 mr-2" /> Edit Workflow
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => setGenerateDialogOpen(false)}
                  data-testid="button-close-generate-workflow"
                >
                  Done
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={!!pendingDeleteWorkflowId}
        onOpenChange={(open) => { if (!open) setPendingDeleteWorkflowId(null); }}
        title="Delete workflow?"
        description="This will permanently remove this AI orchestration workflow. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteWorkflowId) { deleteMutation.mutate(pendingDeleteWorkflowId); setPendingDeleteWorkflowId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
