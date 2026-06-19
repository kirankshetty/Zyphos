import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { SelfHealingRun, SelfHealingIssue } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Stethoscope, ScanLine, CheckCircle2, XCircle, AlertTriangle, ShieldAlert,
  ChevronDown, ChevronRight, Clock, Play, Trash2, Loader2,
} from "lucide-react";

function severityColor(sev: string) {
  switch (sev) {
    case "critical": return "bg-red-100 text-red-700 border-red-300 dark:bg-red-900/40 dark:text-red-300";
    case "high": return "bg-orange-100 text-orange-700 border-orange-300 dark:bg-orange-900/40 dark:text-orange-300";
    case "medium": return "bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300";
    default: return "bg-blue-100 text-blue-700 border-blue-300 dark:bg-blue-900/40 dark:text-blue-300";
  }
}
function statusBadge(status: string) {
  switch (status) {
    case "pending_review": return <Badge variant="outline">Pending Review</Badge>;
    case "approved": return <Badge className="bg-yellow-500 text-white">Approved</Badge>;
    case "fixing": return <Badge className="bg-purple-500 text-white">Fixing</Badge>;
    case "verified": return <Badge className="bg-green-500 text-white">Verified</Badge>;
    case "dismissed": return <Badge variant="secondary">Dismissed</Badge>;
    case "failed": return <Badge variant="destructive">Failed</Badge>;
    default: return <Badge variant="outline">{status}</Badge>;
  }
}
function riskBadge(risk: string) {
  switch (risk) {
    case "safe": return <Badge variant="outline" className="text-green-600 border-green-300">Safe</Badge>;
    case "moderate": return <Badge variant="outline" className="text-amber-600 border-amber-300">Moderate</Badge>;
    case "destructive": return <Badge variant="outline" className="text-red-600 border-red-300">Destructive</Badge>;
    default: return <Badge variant="outline">{risk}</Badge>;
  }
}

export default function SelfHealingPage() {
  const { toast } = useToast();
  const [selectedIssues, setSelectedIssues] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [expandedIssue, setExpandedIssue] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"issues" | "runs">("issues");

  const { data: issuesData, isLoading: issuesLoading } = useQuery<{ data: SelfHealingIssue[]; total: number }>({
    queryKey: ["/api/self-healing/issues"],
    select: (res: any) => res?.data ? res : { data: Array.isArray(res) ? res : [], total: 0 },
  });
  const issues = issuesData?.data ?? [];

  const { data: runsData, isLoading: runsLoading } = useQuery<{ data: SelfHealingRun[]; total: number }>({
    queryKey: ["/api/self-healing/runs"],
    select: (res: any) => res?.data ? res : { data: Array.isArray(res) ? res : [], total: 0 },
  });
  const runs = runsData?.data ?? [];

  const scanMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/self-healing/scan");
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: `Scan complete — ${data.issuesFound} issue(s) found` });
      queryClient.invalidateQueries({ queryKey: ["/api/self-healing/issues"] });
      queryClient.invalidateQueries({ queryKey: ["/api/self-healing/runs"] });
    },
    onError: (err: any) => toast({ title: "Scan failed", description: err.message, variant: "destructive" }),
  });

  const approveMutation = useMutation({
    mutationFn: async ({ issueIds, confirmText }: { issueIds: string[]; confirmText?: string }) => {
      const res = await apiRequest("POST", "/api/self-healing/approve", { issueIds, confirmText });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Issues approved" });
      setSelectedIssues(new Set());
      setConfirmOpen(false);
      setConfirmText("");
      queryClient.invalidateQueries({ queryKey: ["/api/self-healing/issues"] });
    },
    onError: (err: any) => toast({ title: "Approval failed", description: err.message, variant: "destructive" }),
  });

  const executeMutation = useMutation({
    mutationFn: async (issueId: string) => {
      const res = await apiRequest("POST", "/api/self-healing/execute", { issueId });
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: "Fix executed", description: `${data.rowsAffected} rows affected` });
      setExecutingId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/self-healing/issues"] });
    },
    onError: (err: any) => {
      toast({ title: "Fix failed", description: err.message, variant: "destructive" });
      setExecutingId(null);
    },
  });

  const dismissMutation = useMutation({
    mutationFn: async (issueId: string) => {
      const res = await apiRequest("POST", "/api/self-healing/dismiss", { issueId });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Issue dismissed" });
      queryClient.invalidateQueries({ queryKey: ["/api/self-healing/issues"] });
    },
    onError: (err: any) => toast({ title: "Dismiss failed", description: err.message, variant: "destructive" }),
  });

  const pendingIssues = issues.filter(i => i.status === "pending_review");
  const approvedIssues = issues.filter(i => i.status === "approved");
  const fixingIssues = issues.filter(i => i.status === "fixing");
  const verifiedIssues = issues.filter(i => i.status === "verified");
  const dismissedIssues = issues.filter(i => i.status === "dismissed");
  const failedIssues = issues.filter(i => i.status === "failed");

  const healthScore = Math.max(0, 100 - (pendingIssues.length * 5) - (approvedIssues.length * 3) - (failedIssues.length * 10));

  const hasDestructive = Array.from(selectedIssues).some(id => {
    const issue = issues.find(i => i.id === id);
    return issue?.riskLevel === "destructive";
  });
  const hasCritical = Array.from(selectedIssues).some(id => {
    const issue = issues.find(i => i.id === id);
    return issue?.severity === "critical";
  });

  function toggleIssue(id: string) {
    const next = new Set(selectedIssues);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIssues(next);
  }

  function handleApprove() {
    if (selectedIssues.size === 0) return;
    if (hasDestructive) {
      setConfirmOpen(true);
      return;
    }
    if (hasCritical && selectedIssues.size > 1) {
      toast({ title: "Critical issues must be approved individually", variant: "destructive" });
      return;
    }
    approveMutation.mutate({ issueIds: Array.from(selectedIssues) });
  }

  function confirmDestructive() {
    if (confirmText !== "CONFIRM") {
      toast({ title: "Type CONFIRM to approve destructive fixes", variant: "destructive" });
      return;
    }
    approveMutation.mutate({ issueIds: Array.from(selectedIssues), confirmText: "CONFIRM" });
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Stethoscope className="h-6 w-6 text-primary" />
            Self-Healing System
          </h1>
          <p className="text-sm text-muted-foreground">Detect, diagnose, and fix system issues automatically with admin approval.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-muted rounded-lg px-3 py-2">
            <span className="text-sm font-medium">Health Score</span>
            <span className={`text-sm font-bold ${healthScore >= 80 ? "text-green-600" : healthScore >= 50 ? "text-amber-600" : "text-red-600"}`}>
              {healthScore}
            </span>
          </div>
          <Button
            onClick={() => scanMutation.mutate()}
            disabled={scanMutation.isPending}
            data-testid="button-scan"
          >
            {scanMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <ScanLine className="h-4 w-4 mr-2" />}
            Run Scan
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <Card><CardContent className="p-3 flex items-center gap-3"><AlertTriangle className="h-5 w-5 text-red-500" /><div><p className="text-xs text-muted-foreground">Pending</p><p className="text-lg font-bold">{pendingIssues.length}</p></div></CardContent></Card>
        <Card><CardContent className="p-3 flex items-center gap-3"><CheckCircle2 className="h-5 w-5 text-yellow-500" /><div><p className="text-xs text-muted-foreground">Approved</p><p className="text-lg font-bold">{approvedIssues.length}</p></div></CardContent></Card>
        <Card><CardContent className="p-3 flex items-center gap-3"><Play className="h-5 w-5 text-purple-500" /><div><p className="text-xs text-muted-foreground">Fixing</p><p className="text-lg font-bold">{fixingIssues.length}</p></div></CardContent></Card>
        <Card><CardContent className="p-3 flex items-center gap-3"><ShieldAlert className="h-5 w-5 text-green-500" /><div><p className="text-xs text-muted-foreground">Verified</p><p className="text-lg font-bold">{verifiedIssues.length}</p></div></CardContent></Card>
        <Card><CardContent className="p-3 flex items-center gap-3"><XCircle className="h-5 w-5 text-gray-500" /><div><p className="text-xs text-muted-foreground">Dismissed</p><p className="text-lg font-bold">{dismissedIssues.length}</p></div></CardContent></Card>
        <Card><CardContent className="p-3 flex items-center gap-3"><AlertTriangle className="h-5 w-5 text-red-500" /><div><p className="text-xs text-muted-foreground">Failed</p><p className="text-lg font-bold">{failedIssues.length}</p></div></CardContent></Card>
      </div>

      <div className="flex items-center gap-2">
        <Button variant={activeTab === "issues" ? "default" : "outline"} size="sm" onClick={() => setActiveTab("issues")}>Issues</Button>
        <Button variant={activeTab === "runs" ? "default" : "outline"} size="sm" onClick={() => setActiveTab("runs")}>Scan History</Button>
      </div>

      {activeTab === "issues" && (
        <div className="space-y-4">
          {pendingIssues.length > 0 && (
            <div className="flex items-center gap-3">
              <Button
                onClick={handleApprove}
                disabled={selectedIssues.size === 0 || approveMutation.isPending}
                data-testid="button-approve-selected"
              >
                {approveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                Approve Selected ({selectedIssues.size})
              </Button>
              {hasDestructive && <Badge variant="destructive">Destructive fix selected — requires typed confirmation</Badge>}
              {hasCritical && selectedIssues.size > 1 && <Badge variant="destructive">Critical issues must be approved individually</Badge>}
            </div>
          )}

          {issuesLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : issues.length === 0 ? (
            <Card><CardContent className="p-8 text-center text-muted-foreground">No issues detected. Run a scan to check system health.</CardContent></Card>
          ) : (
            <div className="space-y-2">
              {issues.map(issue => (
                <Card key={issue.id} className={issue.status === "pending_review" ? "border-l-4 border-l-amber-400" : ""}>
                  <CardContent className="p-4">
                    <div className="flex items-start gap-3">
                      {issue.status === "pending_review" && (
                        <Checkbox
                          checked={selectedIssues.has(issue.id)}
                          onCheckedChange={() => toggleIssue(issue.id)}
                          className="mt-1"
                          data-testid={`checkbox-issue-${issue.id}`}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm">{issue.title}</span>
                          <Badge className={severityColor(issue.severity)}>{issue.severity}</Badge>
                          {riskBadge(issue.riskLevel)}
                          {statusBadge(issue.status)}
                          <Badge variant="outline" className="text-xs">{issue.category}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">{issue.description}</p>
                        <div className="flex items-center gap-2 mt-2">
                          <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => setExpandedIssue(expandedIssue === issue.id ? null : issue.id)}>
                            {expandedIssue === issue.id ? <ChevronDown className="h-3 w-3 mr-1" /> : <ChevronRight className="h-3 w-3 mr-1" />}
                            Details
                          </Button>
                          {issue.status === "approved" && issue.fixSql && (
                            <Button
                              variant="default" size="sm" className="h-6 text-xs"
                              onClick={() => { setExecutingId(issue.id); executeMutation.mutate(issue.id); }}
                              disabled={executeMutation.isPending && executingId === issue.id}
                              data-testid={`button-execute-${issue.id}`}
                            >
                              {executeMutation.isPending && executingId === issue.id ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Play className="h-3 w-3 mr-1" />}
                              Execute Fix
                            </Button>
                          )}
                          {issue.status === "pending_review" && (
                            <Button variant="ghost" size="sm" className="h-6 text-xs text-muted-foreground" onClick={() => dismissMutation.mutate(issue.id)}>
                              <Trash2 className="h-3 w-3 mr-1" /> Dismiss
                            </Button>
                          )}
                          {issue.resultMessage && (
                            <span className="text-xs text-muted-foreground">{issue.resultMessage}</span>
                          )}
                        </div>
                        {expandedIssue === issue.id && (
                          <div className="mt-3 space-y-2 text-sm bg-muted/50 rounded-md p-3">
                            <div><span className="font-medium">Diagnosis:</span> {issue.diagnosis}</div>
                            <div><span className="font-medium">Proposed Fix:</span> {issue.proposedFix}</div>
                            <div><span className="font-medium">Impact:</span> {issue.estimatedImpact}</div>
                            {issue.fixSql && (
                              <div>
                                <span className="font-medium">Fix SQL:</span>
                                <pre className="mt-1 text-xs bg-black/80 text-green-400 p-2 rounded overflow-x-auto">{issue.fixSql}</pre>
                              </div>
                            )}
                            {issue.resultRowsAffected !== null && (
                              <div><span className="font-medium">Rows Affected:</span> {issue.resultRowsAffected}</div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "runs" && (
        <div>
          {runsLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : runs.length === 0 ? (
            <Card><CardContent className="p-8 text-center text-muted-foreground">No scan history yet.</CardContent></Card>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Run ID</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead>Issues Found</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map(run => (
                  <TableRow key={run.id}>
                    <TableCell className="font-mono text-xs">{run.id.slice(0, 8)}</TableCell>
                    <TableCell>{run.startedAt ? new Date(run.startedAt).toLocaleString() : "—"}</TableCell>
                    <TableCell>{run.completedAt ? new Date(run.completedAt).toLocaleString() : "—"}</TableCell>
                    <TableCell>{run.issueCount}</TableCell>
                    <TableCell>
                      {run.status === "completed" ? <Badge className="bg-green-500 text-white">Completed</Badge>
                        : run.status === "failed" ? <Badge variant="destructive">Failed</Badge>
                        : <Badge variant="outline"><Clock className="h-3 w-3 mr-1" />Running</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <ShieldAlert className="h-5 w-5" />
              Confirm Destructive Fix
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm">You have selected <strong>destructive</strong> fixes. These changes may permanently alter data. To confirm, type <strong>CONFIRM</strong> below:</p>
            <div className="space-y-2">
              <Label>Confirmation</Label>
              <Input value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder="Type CONFIRM" data-testid="input-confirm" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setConfirmOpen(false); setConfirmText(""); }}>Cancel</Button>
              <Button variant="destructive" onClick={confirmDestructive} disabled={confirmText !== "CONFIRM" || approveMutation.isPending}>
                {approveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                Approve Destructive Fix
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
