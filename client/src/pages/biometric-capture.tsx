import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Fingerprint, Send, CheckCircle2, XCircle, AlertTriangle,
  Loader2, Clock, MapPin, Monitor, User, ChevronDown, ChevronUp
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const AGENT_ID = "22e9dcc5-716e-462c-9fe6-5a06195cd7ea";

const TODAY = new Date().toISOString().split("T")[0];

const BIOMETRIC_RECORDS = [
  {
    employeeId: "EMP001",
    employeeName: "Priya Sharma",
    deviceId: "BIO-DEV-01",
    deviceType: "Fingerprint Scanner",
    location: "Head Office — Mumbai",
    date: TODAY,
    punchIn: "09:02:31",
    punchOut: "18:15:44",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
  {
    employeeId: "EMP0007",
    employeeName: "Priya Nair",
    deviceId: "BIO-DEV-02",
    deviceType: "Fingerprint Scanner",
    location: "Head Office — Mumbai",
    date: TODAY,
    punchIn: "09:35:10",
    punchOut: "17:58:23",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
  {
    employeeId: "EMP0008",
    employeeName: "Rahul Mehta",
    deviceId: "BIO-DEV-03",
    deviceType: "Fingerprint Scanner",
    location: "Branch Office — Pune",
    date: TODAY,
    punchIn: "08:55:45",
    punchOut: "17:45:12",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
  {
    employeeId: "EMP002",
    employeeName: "Rahul Verma",
    deviceId: "BIO-DEV-04",
    deviceType: "Fingerprint Scanner",
    location: "Branch Office — Pune",
    date: TODAY,
    punchIn: "10:12:00",
    punchOut: "18:30:55",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
  {
    employeeId: "Test00300",
    employeeName: "Rahul Sharma",
    deviceId: "BIO-DEV-05",
    deviceType: "VPN + Face Recognition",
    location: "Work From Home",
    date: TODAY,
    punchIn: "09:00:00",
    punchOut: null,
    biometricMethod: "Face Recognition",
    verificationStatus: "pending",
  },
  {
    employeeId: "EMP003",
    employeeName: "Ananya Patel",
    deviceId: "BIO-DEV-06",
    deviceType: "Fingerprint Scanner",
    location: "Head Office — Mumbai",
    date: TODAY,
    punchIn: "08:48:22",
    punchOut: "17:52:13",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
  {
    employeeId: "EMP0006",
    employeeName: "Arjun Sharma",
    deviceId: "BIO-DEV-07",
    deviceType: "Fingerprint Scanner",
    location: "Head Office — Mumbai",
    date: TODAY,
    punchIn: "09:15:33",
    punchOut: "18:05:44",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
  {
    employeeId: "Test00224",
    employeeName: "Amit M Singh",
    deviceId: "BIO-DEV-08",
    deviceType: "Fingerprint Scanner",
    location: "Branch Office — Delhi",
    date: TODAY,
    punchIn: "09:30:00",
    punchOut: "18:20:00",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
  {
    employeeId: "Test00200",
    employeeName: "Amol Kumamekar",
    deviceId: "BIO-DEV-09",
    deviceType: "Fingerprint Scanner",
    location: "Head Office — Mumbai",
    date: TODAY,
    punchIn: null,
    punchOut: null,
    biometricMethod: "Fingerprint",
    verificationStatus: "failed",
  },
  {
    employeeId: "Test00283",
    employeeName: "Akash Gaikwad",
    deviceId: "BIO-DEV-10",
    deviceType: "Fingerprint Scanner",
    location: "Branch Office — Pune",
    date: TODAY,
    punchIn: "09:05:17",
    punchOut: "17:55:31",
    biometricMethod: "Fingerprint",
    verificationStatus: "verified",
  },
];

function computeHours(punchIn: string | null, punchOut: string | null): string {
  if (!punchIn || !punchOut) return "—";
  const [ih, im, is_] = punchIn.split(":").map(Number);
  const [oh, om, os] = punchOut.split(":").map(Number);
  const diffSec = (oh * 3600 + om * 60 + os) - (ih * 3600 + im * 60 + is_);
  if (diffSec <= 0) return "—";
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  return `${h}h ${m}m`;
}

function statusBadge(status: string) {
  if (status === "verified") return <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800" variant="outline">Verified</Badge>;
  if (status === "pending") return <Badge className="bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border-amber-200 dark:border-amber-800" variant="outline">Pending</Badge>;
  return <Badge className="bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400 border-red-200 dark:border-red-800" variant="outline">Failed</Badge>;
}

interface ProcessedRecord {
  employeeId?: string;
  employeeName?: string;
  name?: string;
  date?: string;
  punchIn?: string;
  punch_in?: string;
  punchOut?: string;
  punch_out?: string;
  hoursClocked?: string;
  hours_clocked?: string;
  status?: string;
  anomalies?: string[];
  flags?: string[];
  remarks?: string;
  location?: string;
  shift?: string;
}

interface AgentOutput {
  processed?: ProcessedRecord[];
  records?: ProcessedRecord[];
  summary?: {
    totalProcessed?: number;
    verified?: number;
    anomalies?: number;
    failed?: number;
    message?: string;
  };
  anomalies?: string[];
  message?: string;
  response?: string;
  [key: string]: any;
}

export default function BiometricCapturePage() {
  const { toast } = useToast();
  const [result, setResult] = useState<{ logId: string; status: string; output: AgentOutput; durationMs: number } | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const captureMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        action: "capture",
        input: {
          source: "Biometric Device Feed",
          format: "JSON",
          capturedAt: new Date().toISOString(),
          records: BIOMETRIC_RECORDS,
          prompt: `Process the following biometric attendance records for ${BIOMETRIC_RECORDS.length} employees. For each record: 1) Validate the data 2) Compute hours clocked 3) Determine attendance status (Present/Absent/Late/Half-Day) 4) Flag any anomalies (late arrivals, missing punch-out, failed biometric verification) 5) Return a structured JSON with processed records and a summary. Employees include Priya Sharma, Priya Nair, Rahul Mehta, Rahul Verma, Rahul Sharma, Ananya Patel, Arjun Sharma, Amit M Singh, Amol Kumamekar, and Akash Gaikwad. Return JSON with keys: processed (array of records), summary (totals and stats), anomalies (list of issues found).\n\nBiometric data:\n${JSON.stringify(BIOMETRIC_RECORDS, null, 2)}`,
        },
      };
      const res = await apiRequest("POST", `/api/ai-agents/${AGENT_ID}/execute`, payload);
      return res.json();
    },
    onSuccess: (data) => {
      setResult(data);
      toast({ title: "Biometric data processed", description: `Agent completed in ${((data.durationMs || 0) / 1000).toFixed(1)}s` });
    },
    onError: (err: any) => {
      toast({ title: "Processing failed", description: err.message, variant: "destructive" });
    },
  });

  const toggleRow = (idx: number) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      next.has(idx) ? next.delete(idx) : next.add(idx);
      return next;
    });
  };

  const processedRecords: ProcessedRecord[] = result?.output?.processed || result?.output?.records || [];
  const summary = result?.output?.summary;
  const agentAnomalies: string[] = result?.output?.anomalies || [];

  const formatDate = (d: string) => {
    const [y, m, day] = d.split("-");
    return `${day}/${m}/${y}`;
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Fingerprint className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-semibold tracking-tight" data-testid="heading-biometric-capture">Biometric Attendance Feed</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Simulated biometric punch data for 10 employees — send to AttendanceCapture_Agent for processing and validation.
          </p>
        </div>
        <Button
          onClick={() => captureMutation.mutate()}
          disabled={captureMutation.isPending}
          className="shrink-0 gap-2"
          data-testid="button-send-biometric"
        >
          {captureMutation.isPending ? (
            <><Loader2 className="h-4 w-4 animate-spin" />Processing…</>
          ) : (
            <><Send className="h-4 w-4" />Send to AttendanceCapture_Agent</>
          )}
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">Biometric Records — {formatDate(TODAY)}</CardTitle>
          <CardDescription>10 employees · Device data captured from fingerprint scanners and face recognition systems</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="text-xs font-semibold uppercase tracking-wide">Employee</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wide">Device</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wide">Location</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wide">Punch In</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wide">Punch Out</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wide">Hours</TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wide">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {BIOMETRIC_RECORDS.map((rec, idx) => (
                  <TableRow key={idx} data-testid={`row-biometric-${idx}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                          <User className="h-3.5 w-3.5 text-primary" />
                        </div>
                        <div>
                          <p className="text-sm font-medium leading-tight">{rec.employeeName}</p>
                          <p className="text-xs text-muted-foreground">{rec.employeeId}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Monitor className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <div>
                          <p className="text-xs font-medium">{rec.deviceId}</p>
                          <p className="text-xs text-muted-foreground">{rec.biometricMethod}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span>{rec.location}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1 text-sm">
                        <Clock className="h-3 w-3 text-muted-foreground" />
                        <span className={rec.punchIn ? "" : "text-muted-foreground italic"}>{rec.punchIn ?? "No data"}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1 text-sm">
                        <Clock className="h-3 w-3 text-muted-foreground" />
                        <span className={rec.punchOut ? "" : "text-muted-foreground italic"}>{rec.punchOut ?? (rec.punchIn ? "Still in" : "No data")}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm font-mono">{computeHours(rec.punchIn, rec.punchOut)}</span>
                    </TableCell>
                    <TableCell>{statusBadge(rec.verificationStatus)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {captureMutation.isPending && (
        <Card className="border-primary/20">
          <CardContent className="flex items-center gap-3 py-5">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <div>
              <p className="text-sm font-medium">AttendanceCapture_Agent is processing…</p>
              <p className="text-xs text-muted-foreground">Standardising records, computing metrics, and flagging anomalies</p>
            </div>
          </CardContent>
        </Card>
      )}

      {result && (
        <div className="space-y-4" data-testid="section-agent-results">
          <div className="flex items-center gap-2">
            {result.status === "completed" ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            ) : (
              <XCircle className="h-5 w-5 text-red-600" />
            )}
            <h2 className="text-lg font-semibold">Processing Results</h2>
            <Badge variant="outline" className="ml-auto text-xs text-muted-foreground">
              Log ID: {result.logId}
            </Badge>
            <Badge variant="outline" className="text-xs text-muted-foreground">
              {((result.durationMs || 0) / 1000).toFixed(1)}s
            </Badge>
          </div>

          {summary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {summary.totalProcessed !== undefined && (
                <Card className="border-0 bg-muted/40">
                  <CardContent className="p-4">
                    <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-1">Total Processed</p>
                    <p className="text-2xl font-bold" data-testid="stat-total-processed">{summary.totalProcessed}</p>
                  </CardContent>
                </Card>
              )}
              {summary.verified !== undefined && (
                <Card className="border-0 bg-emerald-50 dark:bg-emerald-950/20">
                  <CardContent className="p-4">
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 uppercase tracking-wide font-medium mb-1">Verified</p>
                    <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400" data-testid="stat-verified">{summary.verified}</p>
                  </CardContent>
                </Card>
              )}
              {summary.anomalies !== undefined && (
                <Card className="border-0 bg-amber-50 dark:bg-amber-950/20">
                  <CardContent className="p-4">
                    <p className="text-xs text-amber-700 dark:text-amber-400 uppercase tracking-wide font-medium mb-1">Anomalies</p>
                    <p className="text-2xl font-bold text-amber-700 dark:text-amber-400" data-testid="stat-anomalies">{summary.anomalies}</p>
                  </CardContent>
                </Card>
              )}
              {summary.failed !== undefined && (
                <Card className="border-0 bg-red-50 dark:bg-red-950/20">
                  <CardContent className="p-4">
                    <p className="text-xs text-red-700 dark:text-red-400 uppercase tracking-wide font-medium mb-1">Failed</p>
                    <p className="text-2xl font-bold text-red-700 dark:text-red-400" data-testid="stat-failed">{summary.failed}</p>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {summary?.message && (
            <Card className="border-blue-100 dark:border-blue-900/40 bg-blue-50/50 dark:bg-blue-950/10">
              <CardContent className="py-3 px-4 text-sm text-blue-800 dark:text-blue-300">
                {summary.message}
              </CardContent>
            </Card>
          )}

          {agentAnomalies.length > 0 && (
            <Card className="border-amber-200 dark:border-amber-800/50">
              <CardHeader className="pb-2 pt-4 px-4">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-4 w-4" />
                  <CardTitle className="text-sm font-medium">Anomalies Detected</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="px-4 pb-4">
                <ul className="space-y-1">
                  {agentAnomalies.map((a, i) => (
                    <li key={i} className="text-sm text-amber-800 dark:text-amber-300 flex items-start gap-2">
                      <span className="mt-0.5 shrink-0">•</span>
                      <span>{a}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {processedRecords.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-medium">Processed Records</CardTitle>
                <CardDescription>{processedRecords.length} records returned by the agent</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y">
                  {processedRecords.map((rec, idx) => {
                    const expanded = expandedRows.has(idx);
                    const name = rec.employeeName || rec.name || `Record ${idx + 1}`;
                    const empId = rec.employeeId || "—";
                    const status = rec.status || "—";
                    const hours = rec.hoursClocked || rec.hours_clocked || "—";
                    const punch_in = rec.punchIn || rec.punch_in || "—";
                    const punch_out = rec.punchOut || rec.punch_out || "—";
                    const anomalies: string[] = rec.anomalies || rec.flags || [];

                    return (
                      <div key={idx} data-testid={`row-processed-${idx}`}>
                        <button
                          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/40 transition-colors text-left"
                          onClick={() => toggleRow(idx)}
                          data-testid={`button-expand-processed-${idx}`}
                        >
                          <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                            <User className="h-3.5 w-3.5 text-primary" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{name}</p>
                            <p className="text-xs text-muted-foreground">{empId}</p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-xs text-muted-foreground font-mono">{hours}</span>
                            <Badge
                              variant="outline"
                              className={
                                status.toLowerCase().includes("present") ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/20 dark:text-emerald-400" :
                                status.toLowerCase().includes("late") ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/20 dark:text-amber-400" :
                                status.toLowerCase().includes("absent") ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/20 dark:text-red-400" :
                                "bg-muted/60 text-muted-foreground"
                              }
                            >
                              {status}
                            </Badge>
                            {anomalies.length > 0 && (
                              <AlertTriangle className="h-4 w-4 text-amber-500" />
                            )}
                            {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                          </div>
                        </button>

                        {expanded && (
                          <div className="px-4 pb-4 pt-1 bg-muted/20 text-sm space-y-2 border-t">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-2">
                              <div>
                                <p className="text-xs text-muted-foreground mb-0.5">Date</p>
                                <p className="font-medium">{rec.date || "—"}</p>
                              </div>
                              <div>
                                <p className="text-xs text-muted-foreground mb-0.5">Punch In</p>
                                <p className="font-medium">{punch_in}</p>
                              </div>
                              <div>
                                <p className="text-xs text-muted-foreground mb-0.5">Punch Out</p>
                                <p className="font-medium">{punch_out}</p>
                              </div>
                              <div>
                                <p className="text-xs text-muted-foreground mb-0.5">Location</p>
                                <p className="font-medium">{rec.location || "—"}</p>
                              </div>
                            </div>
                            {anomalies.length > 0 && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-1">Anomalies / Flags</p>
                                <ul className="space-y-0.5">
                                  {anomalies.map((a, ai) => (
                                    <li key={ai} className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
                                      <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                                      <span>{a}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {rec.remarks && (
                              <div>
                                <p className="text-xs text-muted-foreground mb-0.5">Remarks</p>
                                <p className="text-xs text-foreground/80">{rec.remarks}</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {!processedRecords.length && result.output?.response && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Agent Response</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="text-xs whitespace-pre-wrap text-foreground/80 leading-relaxed">{result.output.response}</pre>
              </CardContent>
            </Card>
          )}

          {!processedRecords.length && !result.output?.response && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Raw Output</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="text-xs whitespace-pre-wrap text-foreground/80 leading-relaxed overflow-auto max-h-96">{JSON.stringify(result.output, null, 2)}</pre>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
