import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import {
  CheckCircle2, XCircle, Loader2, Plus, Sparkles,
  CalendarDays, TrendingUp, CreditCard, DollarSign,
  Clock, User, ChevronRight, RotateCcw, FileDown, FileSpreadsheet,
  Calculator, Settings2, ChevronDown, ChevronUp, Save,
} from "lucide-react";

const EXAMPLE_COMMANDS = [
  { label: "Add 1 day attendance for Rahul", icon: CalendarDays, color: "text-blue-600 dark:text-blue-400" },
  { label: "Add Other Earnings of ₹1,000 for Priya", icon: DollarSign, color: "text-emerald-600 dark:text-emerald-400" },
  { label: "Add Salary Advance of ₹10,000 for Neha", icon: CreditCard, color: "text-violet-600 dark:text-violet-400" },
  { label: "Process 10% salary increment for Priya and Rahul without changing any existing pay components", icon: TrendingUp, color: "text-amber-600 dark:text-amber-400" },
  { label: "Generate the Employee Master Report", icon: FileSpreadsheet, color: "text-teal-600 dark:text-teal-400" },
];

const ACTION_TYPE_LABELS: Record<string, { label: string; icon: any; color: string }> = {
  add_attendance: { label: "Attendance Added", icon: CalendarDays, color: "text-blue-600" },
  add_other_earnings: { label: "Other Earnings Added", icon: DollarSign, color: "text-emerald-600" },
  add_other_deductions: { label: "Deduction Added", icon: DollarSign, color: "text-red-500" },
  add_salary_advance: { label: "Salary Advance Recorded", icon: CreditCard, color: "text-violet-600" },
  salary_increment: { label: "Salary Incremented", icon: TrendingUp, color: "text-amber-600" },
  generate_report: { label: "Report Generated", icon: FileSpreadsheet, color: "text-teal-600" },
  show_computation: { label: "Salary Computation", icon: Calculator, color: "text-indigo-600" },
  error: { label: "Action Failed", icon: XCircle, color: "text-red-600" },
};

function fmt(amount: number, currency = "₹") {
  return `${currency}${Number(amount).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function ComputationBreakdown({ computation }: { computation: any }) {
  const { earnings = [], deductions = [], summary, currency = "₹", period } = computation;
  return (
    <div className="mt-3 rounded-lg border border-indigo-100 dark:border-indigo-900/40 bg-indigo-50/50 dark:bg-indigo-950/20 overflow-hidden" data-testid="computation-breakdown">
      <div className="px-3 py-2 bg-indigo-100/60 dark:bg-indigo-900/30 flex items-center justify-between">
        <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 uppercase tracking-wide">Pay Computation — {period}</span>
        <span className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">{computation.employeeName}</span>
      </div>
      <div className="p-3 space-y-3">
        {earnings.length > 0 && (
          <div>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Earnings</p>
            <div className="space-y-1">
              {earnings.map((e: any, i: number) => (
                <div key={i} className="flex justify-between text-xs">
                  <span className="text-foreground/80">{e.name}</span>
                  <span className="font-medium tabular-nums">{fmt(e.amount, currency)}</span>
                </div>
              ))}
              <div className="flex justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-border/50">
                <span>Total Earnings</span>
                <span className="tabular-nums">{fmt(summary?.totalEarnings ?? 0, currency)}</span>
              </div>
            </div>
          </div>
        )}
        {deductions.length > 0 && (
          <div>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Deductions</p>
            <div className="space-y-1">
              {deductions.map((d: any, i: number) => (
                <div key={i} className="flex justify-between text-xs">
                  <span className="text-foreground/80">{d.name}</span>
                  <span className="font-medium tabular-nums text-red-600 dark:text-red-400">−{fmt(d.amount, currency)}</span>
                </div>
              ))}
              <div className="flex justify-between text-xs font-semibold text-red-700 dark:text-red-400 pt-1 border-t border-border/50">
                <span>Total Deductions</span>
                <span className="tabular-nums">−{fmt(summary?.totalDeductions ?? 0, currency)}</span>
              </div>
            </div>
          </div>
        )}
        <Separator className="opacity-40" />
        <div className="flex justify-between items-center">
          <span className="text-sm font-bold">Net Pay</span>
          <span className="text-base font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">{fmt(summary?.netSalary ?? 0, currency)}</span>
        </div>
      </div>
    </div>
  );
}

function ActionResultCard({ result }: { result: any }) {
  const meta = ACTION_TYPE_LABELS[result.type] || ACTION_TYPE_LABELS.error;
  const Icon = meta.icon;
  const isSuccess = result.status === "success";

  return (
    <Card className={`border ${isSuccess ? "border-border" : "border-red-200 dark:border-red-900"}`} data-testid={`result-card-${result.type}`}>
      <CardContent className="p-4 flex items-start gap-3">
        <div className={`mt-0.5 shrink-0 ${meta.color}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold">{meta.label}</span>
            <Badge variant={isSuccess ? "default" : "destructive"} className="text-[10px]">
              {isSuccess ? "Success" : "Failed"}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {result.message || result.reason || "Action processed"}
          </p>
          {result.employeeName && result.type !== "show_computation" && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground pt-0.5">
              <User className="h-3 w-3" />
              <span>{result.employeeName}</span>
              {result.type === "salary_increment" && result.incrementPercent && (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium ml-1">+{result.incrementPercent}%</span>
              )}
              {result.type === "add_other_earnings" && result.amount && (
                <span className="text-emerald-600 dark:text-emerald-400 font-medium ml-1">₹{Number(result.amount).toLocaleString("en-IN")}</span>
              )}
              {result.type === "add_other_deductions" && result.amount && (
                <span className="text-red-600 dark:text-red-400 font-medium ml-1">−₹{Number(result.amount).toLocaleString("en-IN")}</span>
              )}
              {result.type === "add_salary_advance" && result.amount && (
                <span className="text-violet-600 dark:text-violet-400 font-medium ml-1">₹{Number(result.amount).toLocaleString("en-IN")}</span>
              )}
              {result.type === "add_attendance" && result.date && (
                <span className="ml-1 flex items-center gap-1"><Clock className="h-3 w-3" />{result.date}</span>
              )}
            </div>
          )}
          {result.type === "generate_report" && result.downloadUrl && (
            <a
              href={result.downloadUrl}
              download={result.fileName || "report.xlsx"}
              className="inline-flex items-center gap-1.5 mt-2 text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline"
              data-testid="link-download-report"
            >
              <FileDown className="h-3.5 w-3.5" />
              Download {result.fileName || "report.xlsx"}
            </a>
          )}
          {result.computation && <ComputationBreakdown computation={result.computation} />}
        </div>
        {isSuccess && (
          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
        )}
      </CardContent>
    </Card>
  );
}

interface CommandResult {
  command: string;
  summary: string;
  results: any[];
  successCount: number;
  errorCount: number;
  executedAt: string;
}

export default function PayrollCommandCentrePage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const isAdmin = !!(user as any)?._isAdmin;

  const [command, setCommand] = useState("");
  const [lastResult, setLastResult] = useState<CommandResult | null>(null);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [draftInstructions, setDraftInstructions] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const { data: instrData } = useQuery<{ instructions: string; updatedAt: string | null }>({
    queryKey: ["/api/command-centre/instructions"],
    enabled: isAdmin,
  });

  const saveInstructionsMutation = useMutation({
    mutationFn: async (instructions: string) => {
      const res = await apiRequest("PUT", "/api/command-centre/instructions", { instructions });
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/command-centre/instructions"] });
      setDraftInstructions(null);
      toast({ title: "Instructions saved", description: "The AI will follow these instructions on all future commands." });
    },
    onError: () => toast({ title: "Save failed", variant: "destructive" }),
  });

  const currentInstructions = draftInstructions ?? instrData?.instructions ?? "";

  const displayName = (user as any)?.firstName
    ? (user as any).firstName
    : (user as any)?.name?.split(" ")[0] || "there";

  const executeMutation = useMutation({
    mutationFn: async (cmd: string) => {
      const res = await apiRequest("POST", "/api/payroll-command/execute", { command: cmd });
      return res.json();
    },
    onSuccess: (data: CommandResult) => {
      setLastResult(data);
      setCommand("");
      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    },
  });

  function handleSubmit() {
    if (!command.trim() || executeMutation.isPending) return;
    setLastResult(null);
    executeMutation.mutate(command.trim());
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSubmit();
    }
  }

  function useExample(text: string) {
    setCommand(text);
    textareaRef.current?.focus();
  }

  function handleReset() {
    setLastResult(null);
    setCommand("");
    textareaRef.current?.focus();
  }

  return (
    <div className="min-h-screen bg-background flex flex-col" data-testid="page-payroll-command-centre">

      {/* Admin Instructions Panel */}
      {isAdmin && (
        <div className="border-b border-border bg-muted/30">
          <div className="max-w-2xl mx-auto px-4">
            <button
              className="w-full flex items-center justify-between py-3 text-left group"
              onClick={() => setInstructionsOpen(o => !o)}
              data-testid="button-toggle-instructions"
            >
              <div className="flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                  AI Instructions
                </span>
                {instrData?.instructions && (
                  <Badge variant="secondary" className="text-[10px] h-4 px-1.5">Active</Badge>
                )}
              </div>
              {instructionsOpen ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
            </button>
            {instructionsOpen && (
              <div className="pb-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                <p className="text-xs text-muted-foreground">
                  Write instructions the AI should always follow when executing payroll commands — e.g. default country, rounding rules, currency, policies.
                </p>
                <Textarea
                  value={currentInstructions}
                  onChange={e => setDraftInstructions(e.target.value)}
                  placeholder="e.g. All employees belong to India. Always use INR currency. Use India payroll config for salary computations. Round all amounts to nearest rupee."
                  className="min-h-[100px] text-sm resize-none"
                  data-testid="textarea-instructions"
                />
                <div className="flex items-center justify-between">
                  {instrData?.updatedAt && (
                    <span className="text-[11px] text-muted-foreground">
                      Last saved {new Date(instrData.updatedAt).toLocaleString()}
                    </span>
                  )}
                  <Button
                    size="sm"
                    onClick={() => saveInstructionsMutation.mutate(currentInstructions)}
                    disabled={saveInstructionsMutation.isPending || draftInstructions === null}
                    className="ml-auto"
                    data-testid="button-save-instructions"
                  >
                    {saveInstructionsMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Save Instructions
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col items-center justify-start px-4 pt-12 pb-8">

        {!lastResult && !executeMutation.isPending && (
          <div className="w-full max-w-2xl space-y-8 animate-in fade-in duration-500">
            <div className="text-center space-y-1">
              <div className="flex items-center justify-center gap-2 mb-3">
                <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center">
                  <Sparkles className="h-5 w-5 text-primary-foreground" />
                </div>
              </div>
              <h1 className="text-3xl font-bold tracking-tight" data-testid="text-greeting">
                Hi {displayName}, what do you want to do?
              </h1>
              <p className="text-muted-foreground text-sm">
                Issue payroll commands in plain language. The AI understands and executes them instantly.
              </p>
            </div>

            <div className="relative">
              <div className="rounded-2xl border-2 border-primary/30 focus-within:border-primary bg-card shadow-sm transition-colors">
                <Textarea
                  ref={textareaRef}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Describe your payroll command, Agent will execute it..."
                  className="border-0 shadow-none rounded-2xl resize-none text-base min-h-[100px] focus-visible:ring-0 bg-transparent pt-4 px-4"
                  data-testid="input-command"
                />
                <div className="flex items-center justify-between px-4 py-3 border-t border-border/50">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-md border border-border flex items-center justify-center cursor-pointer hover:bg-muted transition-colors">
                      <Plus className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                    <span className="text-xs text-muted-foreground">Press Ctrl+Enter to run</span>
                  </div>
                  <Button
                    onClick={handleSubmit}
                    disabled={!command.trim() || executeMutation.isPending}
                    size="sm"
                    className="rounded-xl"
                    data-testid="button-run-command"
                  >
                    <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                    Run Command
                  </Button>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Try an example</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {EXAMPLE_COMMANDS.map((ex) => (
                  <button
                    key={ex.label}
                    onClick={() => useExample(ex.label)}
                    className="flex items-center gap-2.5 text-left p-3 rounded-xl border border-border hover:border-primary/40 hover:bg-muted/50 transition-all group"
                    data-testid={`example-command-${ex.label.slice(0, 10).replace(/\s+/g, "-")}`}
                  >
                    <ex.icon className={`h-4 w-4 shrink-0 ${ex.color}`} />
                    <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors line-clamp-2">{ex.label}</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground ml-auto shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {executeMutation.isPending && (
          <div className="w-full max-w-2xl flex flex-col items-center justify-center gap-4 py-24 animate-in fade-in duration-300">
            <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
              <Loader2 className="h-6 w-6 text-primary animate-spin" />
            </div>
            <div className="text-center space-y-1">
              <p className="font-semibold text-lg">Processing your command...</p>
              <p className="text-sm text-muted-foreground">The AI is interpreting and executing your request</p>
            </div>
            <div className="mt-2 p-3 rounded-xl bg-muted/50 border border-border max-w-md w-full">
              <p className="text-sm text-muted-foreground text-center italic">"{executeMutation.variables}"</p>
            </div>
          </div>
        )}

        {lastResult && !executeMutation.isPending && (
          <div ref={resultsRef} className="w-full max-w-2xl space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-400">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <h2 className="font-bold text-xl" data-testid="text-result-summary">Executed</h2>
                <p className="text-sm text-muted-foreground">{lastResult.summary}</p>
              </div>
              <div className="flex items-center gap-2">
                {lastResult.successCount > 0 && (
                  <Badge className="bg-emerald-600 dark:bg-emerald-500" data-testid="badge-success-count">
                    {lastResult.successCount} done
                  </Badge>
                )}
                {lastResult.errorCount > 0 && (
                  <Badge variant="destructive" data-testid="badge-error-count">
                    {lastResult.errorCount} failed
                  </Badge>
                )}
              </div>
            </div>

            <div className="rounded-lg bg-muted/50 border border-border p-3 flex items-start gap-2">
              <Sparkles className="h-4 w-4 text-primary mt-0.5 shrink-0" />
              <p className="text-sm italic text-muted-foreground">"{lastResult.command}"</p>
            </div>

            <div className="space-y-3">
              {lastResult.results.map((result, idx) => (
                <ActionResultCard key={idx} result={result} />
              ))}
            </div>

            <div className="flex gap-3 pt-2">
              <Button
                onClick={handleReset}
                variant="outline"
                className="flex-1 rounded-xl"
                data-testid="button-new-command"
              >
                <RotateCcw className="h-4 w-4 mr-2" />
                New Command
              </Button>
              <Button
                onClick={() => {
                  setLastResult(null);
                  setCommand(lastResult.command);
                  textareaRef.current?.focus();
                }}
                variant="ghost"
                className="rounded-xl"
                data-testid="button-edit-command"
              >
                Edit &amp; Rerun
              </Button>
            </div>
          </div>
        )}

        {executeMutation.isError && !executeMutation.isPending && (
          <div className="w-full max-w-2xl">
            <Card className="border-red-200 dark:border-red-900">
              <CardContent className="p-4 flex items-center gap-3 text-red-600 dark:text-red-400">
                <XCircle className="h-5 w-5 shrink-0" />
                <div>
                  <p className="font-semibold text-sm">Command failed</p>
                  <p className="text-xs text-muted-foreground">{(executeMutation.error as Error)?.message || "Something went wrong"}</p>
                </div>
              </CardContent>
            </Card>
            <Button onClick={handleReset} variant="ghost" size="sm" className="mt-3" data-testid="button-retry">
              Try again
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
