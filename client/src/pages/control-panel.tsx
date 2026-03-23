import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DollarSign, CreditCard, CalendarDays, TrendingUp, User, Clock,
  Users, ArrowUpRight, AlertTriangle, LayoutDashboard, History,
} from "lucide-react";

interface ControlPanelStats {
  month: number;
  year: number;
  monthLabel: string;
  stats: {
    newJoiners: number;
    totalEmployees: number;
    attendanceInputs: number;
    lopRecords: number;
    salaryRevisions: number;
    variableInputs: number;
    salaryAdvances: number;
    salaryProcessing: number;
  };
}

interface SalaryAdvance {
  id: string;
  employeeId: string;
  amount: string;
  reason: string | null;
  status: string;
  requestedAt: string | null;
}

interface PayrollAdjustment {
  id: string;
  employeeId: string;
  adjustmentType: string;
  amount: string;
  description: string | null;
  month: string | null;
  year: number | null;
  createdAt: string | null;
}

interface Employee {
  id: string;
  firstName: string;
  lastName: string;
  department: string | null;
}

const MONTH_NAMES = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December"
];

function buildStatusText(count: number, singular: string, plural: string, zeroText: string): string {
  if (count === 0) return zeroText;
  return count === 1 ? `${count} ${singular}` : `${count} ${plural}`;
}

interface TxnCardProps {
  label: string;
  statusText: string;
  color: string;
  bg: string;
  border: string;
  alert?: boolean;
  testId?: string;
}

function TxnCard({ label, statusText, color, bg, border, alert, testId }: TxnCardProps) {
  return (
    <div
      className={`rounded-xl border p-4 ${bg} ${border} flex flex-col gap-1.5`}
      data-testid={testId}
    >
      <p className="text-xs font-medium text-muted-foreground leading-none">{label}</p>
      <p className={`text-[17px] font-bold leading-snug ${alert ? "text-red-600 dark:text-red-400" : "text-foreground"}`}>
        {statusText}
      </p>
    </div>
  );
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function formatAmount(amount: string | number): string {
  return "₹" + Number(amount).toLocaleString("en-IN");
}

const ADJUSTMENT_TYPE_META: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  other_earnings: { label: "Other Earnings", icon: DollarSign, color: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-50 dark:bg-emerald-950/40" },
  salary_increment: { label: "Salary Increment", icon: TrendingUp, color: "text-amber-600 dark:text-amber-400", bg: "bg-amber-50 dark:bg-amber-950/40" },
};

export default function ControlPanelPage() {
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());

  const isCurrentMonth = selectedMonth === (now.getMonth() + 1) && selectedYear === now.getFullYear();

  const { data: statsData, isLoading: statsLoading } = useQuery<ControlPanelStats>({
    queryKey: ["/api/payroll/control-panel-stats", selectedMonth, selectedYear],
    queryFn: async () => {
      const res = await fetch(`/api/payroll/control-panel-stats?month=${selectedMonth}&year=${selectedYear}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch stats");
      return res.json();
    },
  });

  const { data: history, isLoading: historyLoading } = useQuery<{ advances: SalaryAdvance[]; adjustments: PayrollAdjustment[] }>({
    queryKey: ["/api/payroll-command/history"],
  });

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  const empMap = new Map(employees.map((e) => [e.id, e]));
  function empName(id: string) {
    const e = empMap.get(id);
    return e ? `${e.firstName} ${e.lastName}` : "Unknown";
  }

  const advances = history?.advances ?? [];
  const adjustments = history?.adjustments ?? [];
  const allTransactions = [
    ...advances.map((a) => ({ ...a, _kind: "advance" as const, _date: a.requestedAt })),
    ...adjustments.map((a) => ({ ...a, _kind: "adjustment" as const, _date: a.createdAt })),
  ].sort((a, b) => new Date(b._date ?? 0).getTime() - new Date(a._date ?? 0).getTime());

  const s = statsData?.stats;

  const monthOptions: Array<{ month: number; year: number; label: string }> = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthOptions.push({ month: d.getMonth() + 1, year: d.getFullYear(), label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}` });
  }

  const selectedLabel = monthOptions.find(o => o.month === selectedMonth && o.year === selectedYear)?.label ?? `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`;

  return (
    <div className="p-6 space-y-6" data-testid="page-control-panel">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Control Panel</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Real-time monitoring of payroll transactions.</p>
        </div>
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-muted-foreground" />
          <Select
            value={`${selectedMonth}-${selectedYear}`}
            onValueChange={(val) => {
              const [m, y] = val.split("-").map(Number);
              setSelectedMonth(m);
              setSelectedYear(y);
            }}
          >
            <SelectTrigger className="w-[180px]" data-testid="select-month">
              <SelectValue placeholder="Select month" />
            </SelectTrigger>
            <SelectContent>
              {monthOptions.map((o) => (
                <SelectItem key={`${o.month}-${o.year}`} value={`${o.month}-${o.year}`} data-testid={`month-option-${o.month}-${o.year}`}>
                  {o.label}{o.month === (now.getMonth() + 1) && o.year === now.getFullYear() ? " (Current)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3 flex flex-row items-center gap-2">
          <LayoutDashboard className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-base font-semibold">
            Active Payroll Transactions
            {!isCurrentMonth && (
              <Badge variant="secondary" className="ml-2 text-xs font-normal">Historical — {selectedLabel}</Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {statsLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-xl" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="grid-payroll-transactions">
              <TxnCard
                label="New Joinee Onboarding"
                statusText={buildStatusText(s?.newJoiners ?? 0, "record in queue", "records in queue", "No new joiners")}
                color="text-blue-700"
                bg="bg-blue-50 dark:bg-blue-950/30"
                border="border-blue-100 dark:border-blue-900"
                testId="txn-new-joiners"
              />
              <TxnCard
                label="Employee Self Service"
                statusText={buildStatusText(s?.totalEmployees ?? 0, "employee registered", "employees registered", "No employees yet")}
                color="text-green-700"
                bg="bg-green-50 dark:bg-green-950/30"
                border="border-green-100 dark:border-green-900"
                testId="txn-employee-self-service"
              />
              <TxnCard
                label="Salary Revisions"
                statusText={
                  (s?.salaryRevisions ?? 0) > 0
                    ? buildStatusText(s!.salaryRevisions, "revision processed", "revisions processed", "None")
                    : "No revisions this month"
                }
                color="text-purple-700"
                bg="bg-purple-50 dark:bg-purple-950/30"
                border="border-purple-100 dark:border-purple-900"
                testId="txn-salary-revisions"
              />
              <TxnCard
                label="Full and Final Settlements"
                statusText="None pending"
                color="text-amber-700"
                bg="bg-amber-50 dark:bg-amber-950/30"
                border="border-amber-100 dark:border-amber-900"
                testId="txn-full-final"
              />
              <TxnCard
                label="Attendance Inputs"
                statusText={
                  (s?.attendanceInputs ?? 0) > 0
                    ? `Processing ${s!.attendanceInputs} input${s!.attendanceInputs !== 1 ? "s" : ""}`
                    : "No inputs recorded"
                }
                color="text-sky-700"
                bg="bg-sky-50 dark:bg-sky-950/30"
                border="border-sky-100 dark:border-sky-900"
                testId="txn-attendance-inputs"
              />
              <TxnCard
                label="Loss of Pay Details"
                statusText={
                  (s?.lopRecords ?? 0) > 0
                    ? buildStatusText(s!.lopRecords, "record flagged", "records flagged", "None")
                    : "No records flagged"
                }
                color="text-red-700"
                bg="bg-red-50 dark:bg-red-950/30"
                border="border-red-100 dark:border-red-900"
                alert={(s?.lopRecords ?? 0) > 0}
                testId="txn-lop-details"
              />
              <TxnCard
                label="Variable Inputs"
                statusText={
                  (s?.variableInputs ?? 0) > 0
                    ? `Importing ${s!.variableInputs} record${s!.variableInputs !== 1 ? "s" : ""}`
                    : "No variable inputs"
                }
                color="text-teal-700"
                bg="bg-teal-50 dark:bg-teal-950/30"
                border="border-teal-100 dark:border-teal-900"
                testId="txn-variable-inputs"
              />
              <TxnCard
                label="Salary Processing"
                statusText={
                  (s?.salaryProcessing ?? 0) > 0
                    ? `Processing ${s!.salaryProcessing} ${s!.salaryProcessing === 1 ? "salary" : "salaries"}`
                    : "No salaries to process"
                }
                color="text-indigo-700"
                bg="bg-indigo-50 dark:bg-indigo-950/30"
                border="border-indigo-100 dark:border-indigo-900"
                testId="txn-salary-processing"
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">Recent Transactions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {historyLoading ? (
            <div className="p-6 space-y-4">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : allTransactions.length === 0 ? (
            <div className="py-14 text-center text-muted-foreground" data-testid="text-empty-transactions">
              <ArrowUpRight className="h-8 w-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">No transactions yet</p>
              <p className="text-xs mt-1">Use the Payroll Command Centre to add transactions</p>
            </div>
          ) : (
            <div className="divide-y divide-border" data-testid="list-transactions">
              {allTransactions.slice(0, 50).map((txn) => {
                if (txn._kind === "advance") {
                  const adv = txn as SalaryAdvance & { _kind: "advance"; _date: string | null };
                  return (
                    <div key={adv.id} className="flex items-center gap-3 px-5 py-3.5" data-testid={`row-advance-${adv.id}`}>
                      <div className="p-2 rounded-lg bg-violet-50 dark:bg-violet-950/40 shrink-0">
                        <CreditCard className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">Salary Advance</span>
                          <Badge variant="outline" className="text-[10px] bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400 border-violet-200 dark:border-violet-800">
                            {adv.status}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
                          <User className="h-3 w-3" />
                          <span>{empName(adv.employeeId)}</span>
                          {adv.reason && <span className="text-muted-foreground/60">· {adv.reason}</span>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold text-violet-600 dark:text-violet-400">{formatAmount(adv.amount)}</p>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground justify-end mt-0.5">
                          <Clock className="h-3 w-3" />
                          <span>{formatDate(adv.requestedAt)}</span>
                        </div>
                      </div>
                    </div>
                  );
                }

                const adj = txn as PayrollAdjustment & { _kind: "adjustment"; _date: string | null };
                const meta = ADJUSTMENT_TYPE_META[adj.adjustmentType] ?? {
                  label: adj.adjustmentType.replace(/_/g, " "),
                  icon: DollarSign,
                  color: "text-primary",
                  bg: "bg-primary/10",
                };
                const Icon = meta.icon;
                return (
                  <div key={adj.id} className="flex items-center gap-3 px-5 py-3.5" data-testid={`row-adjustment-${adj.id}`}>
                    <div className={`p-2 rounded-lg shrink-0 ${meta.bg}`}>
                      <Icon className={`h-4 w-4 ${meta.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium capitalize">{meta.label}</span>
                        {adj.month && adj.year && (
                          <span className="text-xs text-muted-foreground">{adj.month} {adj.year}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
                        <User className="h-3 w-3" />
                        <span>{empName(adj.employeeId)}</span>
                        {adj.description && <span className="text-muted-foreground/60">· {adj.description}</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-sm font-semibold ${meta.color}`}>{formatAmount(adj.amount)}</p>
                      <div className="flex items-center gap-1 text-xs text-muted-foreground justify-end mt-0.5">
                        <Clock className="h-3 w-3" />
                        <span>{formatDate(adj.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
