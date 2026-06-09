import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ScrollText,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Filter,
} from "lucide-react";
import type { AiExecutionLog } from "@shared/schema";

const MODULES = [
  { value: "all", label: "All Modules" },
  { value: "recruitment", label: "Recruitment" },
  { value: "onboarding", label: "Onboarding" },
  { value: "employee-lifecycle", label: "Employee Life Cycle Management" },
  { value: "payroll", label: "Payroll" },
  { value: "leave", label: "Leave" },
  { value: "attendance", label: "Attendance" },
  { value: "expenses-claims", label: "Expenses/Claims" },
  { value: "flexi-benefits", label: "Flexi-benefit Module" },
  { value: "timesheeting", label: "Timesheeting" },
  { value: "performance", label: "Performance Management" },
  { value: "asset-module", label: "Asset Module" },
  { value: "learning-management", label: "Learning Management" },
];

function getStatusBadge(status: string) {
  switch (status) {
    case "completed":
      return (
        <Badge variant="default" className="bg-emerald-600 dark:bg-emerald-500" data-testid={`badge-status-${status}`}>
          <CheckCircle2 className="w-3 h-3 mr-1" />
          Completed
        </Badge>
      );
    case "failed":
      return (
        <Badge variant="destructive" data-testid={`badge-status-${status}`}>
          <XCircle className="w-3 h-3 mr-1" />
          Failed
        </Badge>
      );
    case "running":
      return (
        <Badge variant="secondary" data-testid={`badge-status-${status}`}>
          <Clock className="w-3 h-3 mr-1" />
          Running
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" data-testid={`badge-status-${status}`}>
          {status}
        </Badge>
      );
  }
}

function formatDuration(ms: number | null | undefined) {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatTimestamp(ts: string | Date | null | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString();
}

export default function ExecutionLogsPage() {
  const [statusFilter, setStatusFilter] = useState("all");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [selectedLog, setSelectedLog] = useState<AiExecutionLog | null>(null);

  const { data: logs, isLoading } = useQuery<AiExecutionLog[]>({
    queryKey: ["/api/ai-execution-logs"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const filteredLogs = (logs || []).filter((log) => {
    if (statusFilter !== "all" && log.status !== statusFilter) return false;
    if (moduleFilter !== "all" && log.module !== moduleFilter) return false;
    return true;
  });

  const totalExecutions = (logs || []).length;
  const completedCount = (logs || []).filter((l) => l.status === "completed").length;
  const failedCount = (logs || []).filter((l) => l.status === "failed").length;
  const avgDuration = (() => {
    const withDuration = (logs || []).filter((l) => l.durationMs != null);
    if (withDuration.length === 0) return 0;
    const sum = withDuration.reduce((acc, l) => acc + (l.durationMs || 0), 0);
    return Math.round(sum / withDuration.length);
  })();

  return (
    <div className="flex flex-col h-full">
      <div className="p-6 space-y-6 overflow-auto flex-1">
        <div className="flex items-center gap-3 flex-wrap">
          <ScrollText className="w-6 h-6 text-muted-foreground" />
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            Execution Logs
          </h1>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card data-testid="card-stat-total">
            <CardContent className="pt-5 pb-4 px-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md flex items-center justify-center bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400">
                  <ScrollText className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Total Executions</p>
                  <p className="text-2xl font-bold" data-testid="text-stat-total">{totalExecutions}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card data-testid="card-stat-completed">
            <CardContent className="pt-5 pb-4 px-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md flex items-center justify-center bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Completed</p>
                  <p className="text-2xl font-bold" data-testid="text-stat-completed">{completedCount}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card data-testid="card-stat-failed">
            <CardContent className="pt-5 pb-4 px-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md flex items-center justify-center bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Failed</p>
                  <p className="text-2xl font-bold" data-testid="text-stat-failed">{failedCount}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card data-testid="card-stat-duration">
            <CardContent className="pt-5 pb-4 px-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md flex items-center justify-center bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Avg Duration</p>
                  <p className="text-2xl font-bold" data-testid="text-stat-avg-duration">{formatDuration(avgDuration)}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <Filter className="w-4 h-4 text-muted-foreground" />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[160px]" data-testid="select-status-filter">
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" data-testid="option-status-all">All Statuses</SelectItem>
              <SelectItem value="running" data-testid="option-status-running">Running</SelectItem>
              <SelectItem value="completed" data-testid="option-status-completed">Completed</SelectItem>
              <SelectItem value="failed" data-testid="option-status-failed">Failed</SelectItem>
            </SelectContent>
          </Select>
          <Select value={moduleFilter} onValueChange={setModuleFilter}>
            <SelectTrigger className="w-[220px]" data-testid="select-module-filter">
              <SelectValue placeholder="Filter by module" />
            </SelectTrigger>
            <SelectContent>
              {MODULES.map((m) => (
                <SelectItem key={m.value} value={m.value} data-testid={`option-module-${m.value}`}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {isLoading ? (
          <div className="space-y-3" data-testid="loading-skeleton">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-muted-foreground" data-testid="text-no-logs">
                No execution logs found matching the current filters.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <div className="overflow-auto">
              <Table data-testid="table-logs">
                <TableHeader>
                  <TableRow>
                    <TableHead>Agent Name</TableHead>
                    <TableHead>Module</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Triggered By</TableHead>
                    <TableHead>Started At</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.map((log) => (
                    <TableRow
                      key={log.id}
                      className="cursor-pointer hover-elevate"
                      onClick={() => setSelectedLog(log)}
                      data-testid={`row-log-${log.id}`}
                    >
                      <TableCell className="font-medium" data-testid={`text-agent-name-${log.id}`}>
                        {log.agentName}
                      </TableCell>
                      <TableCell data-testid={`text-module-${log.id}`}>
                        <Badge variant="outline">{log.module}</Badge>
                      </TableCell>
                      <TableCell data-testid={`text-action-${log.id}`}>{log.action}</TableCell>
                      <TableCell>{getStatusBadge(log.status)}</TableCell>
                      <TableCell data-testid={`text-duration-${log.id}`}>
                        {formatDuration(log.durationMs)}
                      </TableCell>
                      <TableCell data-testid={`text-triggered-by-${log.id}`}>
                        <Badge variant="outline">{log.triggeredBy}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm" data-testid={`text-started-at-${log.id}`}>
                        {formatTimestamp(log.startedAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </div>

      <Dialog open={!!selectedLog} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-auto" data-testid="dialog-log-detail">
          <DialogHeader>
            <DialogTitle data-testid="text-dialog-title">Execution Detail</DialogTitle>
          </DialogHeader>
          {selectedLog && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Agent Name</p>
                  <p className="font-medium" data-testid="text-detail-agent-name">{selectedLog.agentName}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Module</p>
                  <p className="font-medium" data-testid="text-detail-module">{selectedLog.module}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Action</p>
                  <p className="font-medium" data-testid="text-detail-action">{selectedLog.action}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Status</p>
                  <div>{getStatusBadge(selectedLog.status)}</div>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Duration</p>
                  <p className="font-medium" data-testid="text-detail-duration">{formatDuration(selectedLog.durationMs)}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Triggered By</p>
                  <p className="font-medium" data-testid="text-detail-triggered-by">{selectedLog.triggeredBy}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Started At</p>
                  <p className="font-medium" data-testid="text-detail-started-at">{formatTimestamp(selectedLog.startedAt)}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Completed At</p>
                  <p className="font-medium" data-testid="text-detail-completed-at">{formatTimestamp(selectedLog.completedAt)}</p>
                </div>
              </div>

              {selectedLog.errorMessage && (
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Error Message</p>
                  <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-sm" data-testid="text-detail-error">
                    {selectedLog.errorMessage}
                  </div>
                </div>
              )}

              <div>
                <p className="text-sm text-muted-foreground mb-1">Input</p>
                <pre
                  className="p-3 rounded-md bg-muted text-sm overflow-auto max-h-48"
                  data-testid="text-detail-input"
                >
                  {JSON.stringify(selectedLog.input, null, 2)}
                </pre>
              </div>

              <div>
                <p className="text-sm text-muted-foreground mb-1">Output</p>
                <pre
                  className="p-3 rounded-md bg-muted text-sm overflow-auto max-h-48"
                  data-testid="text-detail-output"
                >
                  {selectedLog.output
                    ? JSON.stringify(selectedLog.output, null, 2)
                    : "—"}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
