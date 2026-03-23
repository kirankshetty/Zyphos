import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DollarSign, CreditCard, CalendarDays, TrendingUp, User, Clock, ArrowUpRight,
} from "lucide-react";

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

const ADJUSTMENT_TYPE_META: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  other_earnings: { label: "Other Earnings", icon: DollarSign, color: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-50 dark:bg-emerald-950/40" },
  salary_increment: { label: "Salary Increment", icon: TrendingUp, color: "text-amber-600 dark:text-amber-400", bg: "bg-amber-50 dark:bg-amber-950/40" },
};

function StatCard({ title, value, subtitle, icon: Icon, color, bg }: {
  title: string; value: string | number; subtitle?: string;
  icon: any; color: string; bg: string;
}) {
  return (
    <Card data-testid={`stat-${title.toLowerCase().replace(/\s+/g, "-")}`}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{title}</p>
            <p className="text-2xl font-bold">{value}</p>
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          <div className={`p-2.5 rounded-xl ${bg}`}>
            <Icon className={`w-5 h-5 ${color}`} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function formatAmount(amount: string | number): string {
  return "₹" + Number(amount).toLocaleString("en-IN");
}

export default function ControlPanelPage() {
  const { data: history, isLoading } = useQuery<{ advances: SalaryAdvance[]; adjustments: PayrollAdjustment[] }>({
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

  const otherEarnings = adjustments.filter((a) => a.adjustmentType === "other_earnings");
  const increments = adjustments.filter((a) => a.adjustmentType === "salary_increment");

  const totalAdvancesAmt = advances.reduce((s, a) => s + Number(a.amount), 0);
  const totalEarningsAmt = otherEarnings.reduce((s, a) => s + Number(a.amount), 0);

  const allTransactions = [
    ...advances.map((a) => ({ ...a, _kind: "advance" as const, _date: a.requestedAt })),
    ...adjustments.map((a) => ({ ...a, _kind: "adjustment" as const, _date: a.createdAt })),
  ].sort((a, b) => new Date(b._date ?? 0).getTime() - new Date(a._date ?? 0).getTime());

  return (
    <div className="p-6 space-y-6" data-testid="page-control-panel">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Control Panel</h1>
        <p className="text-sm text-muted-foreground mt-1">Overview of payroll transactions and recent activity</p>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i}><CardContent className="p-5"><Skeleton className="h-16 w-full" /></CardContent></Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Salary Advances"
            value={advances.length}
            subtitle={formatAmount(totalAdvancesAmt) + " total"}
            icon={CreditCard}
            color="text-violet-600 dark:text-violet-400"
            bg="bg-violet-50 dark:bg-violet-950/40"
          />
          <StatCard
            title="Other Earnings"
            value={otherEarnings.length}
            subtitle={formatAmount(totalEarningsAmt) + " total"}
            icon={DollarSign}
            color="text-emerald-600 dark:text-emerald-400"
            bg="bg-emerald-50 dark:bg-emerald-950/40"
          />
          <StatCard
            title="Attendance Added"
            value={adjustments.filter((a) => a.adjustmentType === "attendance").length}
            subtitle="manual entries"
            icon={CalendarDays}
            color="text-blue-600 dark:text-blue-400"
            bg="bg-blue-50 dark:bg-blue-950/40"
          />
          <StatCard
            title="Salary Increments"
            value={increments.length}
            subtitle="processed"
            icon={TrendingUp}
            color="text-amber-600 dark:text-amber-400"
            bg="bg-amber-50 dark:bg-amber-950/40"
          />
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">Recent Transactions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-4">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : allTransactions.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground" data-testid="text-empty-transactions">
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
