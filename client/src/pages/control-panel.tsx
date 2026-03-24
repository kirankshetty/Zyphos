import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip } from "recharts";
import { RefreshCw, TrendingUp, UserPlus, UserMinus, DollarSign, CheckCircle2, TrendingDown, Minus } from "lucide-react";

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function fmt(n: number) {
  if (n >= 10_00_000) return `₹${(n / 10_00_000).toFixed(1)}L`;
  if (n >= 1_000) return `₹${(n / 1_000).toFixed(1)}K`;
  return `₹${n.toLocaleString("en-IN")}`;
}

function CardHeader({ title, period, icon: Icon, accent }: { title: string; period: string; icon: any; accent: string }) {
  return (
    <div className="flex items-start justify-between mb-4">
      <div className="flex items-center gap-2.5">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${accent}`}>
          <Icon className="h-4 w-4 text-white" />
        </div>
        <div>
          <p className="text-sm font-semibold text-foreground leading-tight">{title}</p>
          <p className="text-[10px] text-muted-foreground">{period}</p>
        </div>
      </div>
    </div>
  );
}

function StatRow({ label, value, sub, highlight }: { label: string; value: string | number; sub?: string; highlight?: "green" | "amber" | "red" }) {
  const colors = { green: "text-emerald-600 dark:text-emerald-400", amber: "text-amber-600 dark:text-amber-400", red: "text-red-600 dark:text-red-400" };
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-border/50 last:border-0">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="text-right">
        <span className={`text-sm font-semibold ${highlight ? colors[highlight] : "text-foreground"}`}>{value}</span>
        {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

function MiniPieChart({ pct, color }: { pct: number; color: string }) {
  const size = 90;
  const data = [{ v: pct }, { v: 100 - pct }];
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <PieChart width={size} height={size}>
        <Pie data={data} dataKey="v" cx={size/2} cy={size/2} innerRadius={28} outerRadius={40} startAngle={90} endAngle={-270} strokeWidth={0}>
          <Cell fill={color} />
          <Cell fill="hsl(var(--muted))" />
        </Pie>
      </PieChart>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-sm font-bold text-foreground">{pct}%</span>
      </div>
    </div>
  );
}

function ProgressBar({ value, max, color = "bg-emerald-500" }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-1.5 bg-muted rounded-full overflow-hidden mt-1">
      <div className={`h-full rounded-full transition-all duration-700 ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function KpiStat({
  label,
  value,
  badge,
  badgeVariant = "green",
  loading,
}: {
  label: string;
  value: string | number;
  badge: string;
  badgeVariant?: "green" | "red" | "muted";
  loading?: boolean;
}) {
  const badgeColors = {
    green: "text-emerald-600 dark:text-emerald-400",
    red: "text-red-500 dark:text-red-400",
    muted: "text-muted-foreground",
  };
  const ArrowIcon = badgeVariant === "green" ? TrendingUp : badgeVariant === "red" ? TrendingDown : Minus;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold text-foreground leading-tight">{loading ? "—" : value}</p>
      <div className={`flex items-center gap-1 text-[11px] font-medium ${badgeColors[badgeVariant]}`}>
        <ArrowIcon className="h-3 w-3" />
        <span>{badge}</span>
      </div>
    </div>
  );
}

const PANEL = "bg-card border border-border rounded-xl p-4 flex flex-col";

export default function ControlPanelPage() {
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());

  const { data, isLoading } = useQuery<any>({
    queryKey: ["/api/payroll/control-panel-v2", selectedMonth, selectedYear],
    queryFn: async () => {
      const res = await fetch(`/api/payroll/control-panel-v2?month=${selectedMonth}&year=${selectedYear}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return { month: d.getMonth() + 1, year: d.getFullYear(), label: `${MONTH_NAMES[d.getMonth()].slice(0,3)} ${d.getFullYear()}` };
  });

  const period = data?.monthLabel ?? `${MONTH_NAMES[selectedMonth-1]} ${selectedYear}`;
  const kpi  = data?.kpi ?? {};
  const att  = data?.attendance ?? {};
  const sal  = data?.salaryRevisions ?? {};
  const onb  = data?.onboarding ?? {};
  const res  = data?.resignations ?? {};
  const vari = data?.variableInputs ?? {};
  const proc = data?.salaryProcessed ?? {};

  const varBarData = [
    { name: "Received",  count: vari.receivedCount  ?? 0 },
    { name: "Processed", count: vari.processedCount ?? 0 },
  ];
  const procBarData = [
    { name: "Processed", count: proc.processedCount ?? 0 },
    { name: "Variance",  count: proc.varianceCount  ?? 0 },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground p-4 space-y-4" data-testid="page-control-panel">

      {/* Page header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-foreground tracking-tight">Control Panel</h1>
          <p className="text-[11px] text-muted-foreground">Real-time monitoring of payroll transactions.</p>
        </div>
        <select
          value={`${selectedMonth}-${selectedYear}`}
          onChange={e => { const [m,y] = e.target.value.split("-").map(Number); setSelectedMonth(m); setSelectedYear(y); }}
          className="bg-background border border-border text-foreground text-xs rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-ring"
          data-testid="select-month"
        >
          {monthOptions.map(o => (
            <option key={`${o.month}-${o.year}`} value={`${o.month}-${o.year}`}>
              {o.label}{o.month === (now.getMonth()+1) && o.year === now.getFullYear() ? " ✦" : ""}
            </option>
          ))}
        </select>
      </div>

      {/* Grid: KPI card (full-width) + 6 detail cards */}
      <div className="grid grid-cols-3 gap-4">

        {/* ── KPI Summary Card (spans all 3 cols) ── */}
        <div className={`${PANEL} col-span-3`} data-testid="panel-kpi">
          {/* KPI heading */}
          <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400 mb-4">
            KPI — {period.toUpperCase()}
          </p>

          {/* Top row: 3 primary KPIs */}
          <div className="grid grid-cols-3 gap-6 pb-4 border-b border-border/60">
            <KpiStat
              label="Total Employees"
              value={kpi.totalEmployees ?? 0}
              badge="Live"
              badgeVariant="green"
              loading={isLoading}
            />
            <KpiStat
              label="Avg Salary"
              value={fmt(kpi.avgSalary ?? 0)}
              badge="Base"
              badgeVariant="green"
              loading={isLoading}
            />
            <KpiStat
              label="Exits"
              value={kpi.exits ?? 0}
              badge={kpi.exits > 0 ? "Active" : "None"}
              badgeVariant={kpi.exits > 0 ? "red" : "muted"}
              loading={isLoading}
            />
          </div>

          {/* Bottom row: 3 secondary KPIs */}
          <div className="grid grid-cols-3 gap-6 pt-4">
            <KpiStat
              label="Attendance"
              value={kpi.attendance ?? 0}
              badge={`${kpi.attendancePct ?? 0}%`}
              badgeVariant={(kpi.attendancePct ?? 0) >= 80 ? "green" : "red"}
              loading={isLoading}
            />
            <KpiStat
              label="Salary Rev."
              value={kpi.salaryRevisions ?? 0}
              badge={kpi.salaryRevisions > 0 ? `${kpi.salaryRevisions} done` : "Nil"}
              badgeVariant={kpi.salaryRevisions > 0 ? "green" : "muted"}
              loading={isLoading}
            />
            <KpiStat
              label="New Joiners"
              value={kpi.newJoiners ?? 0}
              badge={kpi.newJoiners > 0 ? `This month` : "None"}
              badgeVariant={kpi.newJoiners > 0 ? "green" : "muted"}
              loading={isLoading}
            />
          </div>

          {/* Footer */}
          <div className="mt-4 pt-3 border-t border-border/50">
            <p className="text-[10px] text-muted-foreground">{period} · Payroll Period</p>
          </div>
        </div>

        {/* ── 1 — Attendance Sync ── */}
        <div className={PANEL} data-testid="panel-attendance-sync">
          <CardHeader title="Attendance Sync" period={period} icon={RefreshCw} accent="bg-blue-500" />
          <div className="flex items-start gap-4 flex-1">
            <div className="flex flex-col gap-2 flex-1">
              <StatRow
                label="Due in Hours"
                value={isLoading ? "—" : `${att.dueInHours ?? 0}h`}
                highlight={att.dueInHours < 48 ? "red" : att.dueInHours < 120 ? "amber" : "green"}
              />
              <StatRow
                label="Last Synced"
                value={isLoading ? "—" : att.lastSyncedAt ? new Date(att.lastSyncedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "Never"}
              />
              <StatRow label="Records Synced" value={isLoading ? "—" : att.syncedCount ?? 0} sub={`of ${att.totalEmployees ?? 0} employees`} />
            </div>
            <div className="shrink-0 pt-1">
              <MiniPieChart pct={att.syncedPct ?? 0} color="#3b82f6" />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-border/50">
            <div className="flex justify-between text-[10px] text-muted-foreground mb-1">
              <span>Sync coverage</span>
              <span>{att.syncedCount ?? 0} / {att.totalEmployees ?? 0}</span>
            </div>
            <ProgressBar value={att.syncedCount ?? 0} max={att.totalEmployees ?? 1} color="bg-blue-500" />
          </div>
        </div>

        {/* ── 2 — Appraisal / Salary Revisions ── */}
        <div className={PANEL} data-testid="panel-salary-revisions">
          <CardHeader title="Appraisal / Salary Revisions" period={period} icon={TrendingUp} accent="bg-violet-500" />
          <div className="flex-1 space-y-0">
            <StatRow label="Due This Month"      value={isLoading ? "—" : sal.dueThisMonth ?? 0}         sub="employees pending"  highlight={sal.dueThisMonth > 0 ? "amber" : "green"} />
            <StatRow label="Processed So Far"    value={isLoading ? "—" : sal.processedSoFar ?? 0}       sub="employees revised"  highlight={sal.processedSoFar > 0 ? "green" : undefined} />
            <StatRow label="Total CTC Increment" value={isLoading ? "—" : fmt(sal.totalIncrementalCTC ?? 0)}                       highlight={sal.totalIncrementalCTC > 0 ? "green" : undefined} />
            <StatRow label="Total Gross Incr."   value={isLoading ? "—" : fmt(sal.totalIncrementalGross ?? 0)} />
          </div>
          <div className="mt-3 pt-2 border-t border-border/50">
            <div className="flex justify-between text-[10px] text-muted-foreground mb-1">
              <span>Revision progress</span>
              <span>{sal.processedSoFar ?? 0} / {sal.totalEmployees ?? 0}</span>
            </div>
            <ProgressBar value={sal.processedSoFar ?? 0} max={sal.totalEmployees ?? 1} color="bg-violet-500" />
          </div>
        </div>

        {/* ── 3 — New Hires / Onboarding ── */}
        <div className={PANEL} data-testid="panel-onboarding">
          <CardHeader title="New Hires / Onboarding" period={period} icon={UserPlus} accent="bg-emerald-500" />
          <div className="flex items-start gap-4 flex-1">
            <div className="flex flex-col gap-0 flex-1">
              <StatRow label="To Be Onboarded"    value={isLoading ? "—" : onb.toBeOnboarded ?? 0}           highlight={onb.toBeOnboarded > 0 ? "amber" : "green"} />
              <StatRow label="Onboarded Till Date" value={isLoading ? "—" : onb.onboardedTillDate ?? 0}       highlight={onb.onboardedTillDate > 0 ? "green" : undefined} />
              <StatRow label="Docs Not Collected"  value={isLoading ? "—" : onb.documentsNotCollected ?? 0}  sub="employees" highlight={onb.documentsNotCollected > 0 ? "red" : "green"} />
            </div>
            <div className="shrink-0 pt-1">
              <MiniPieChart
                pct={onb.totalEmployees > 0 ? Math.round(((onb.totalEmployees - (onb.documentsNotCollected ?? 0)) / onb.totalEmployees) * 100) : 0}
                color="#10b981"
              />
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-border/50">
            <p className="text-[10px] text-muted-foreground">Doc collection rate</p>
            <ProgressBar
              value={(onb.totalEmployees ?? 0) - (onb.documentsNotCollected ?? 0)}
              max={onb.totalEmployees ?? 1}
              color="bg-emerald-500"
            />
          </div>
        </div>

        {/* ── 4 — Resignations / Exit ── */}
        <div className={PANEL} data-testid="panel-resignations">
          <CardHeader title="Resignations / Exit" period={period} icon={UserMinus} accent="bg-red-500" />
          <div className="flex-1 space-y-0">
            <StatRow label="Resigned Till Date"       value={isLoading ? "—" : res.resignedTillDate ?? 0}      highlight={res.resignedTillDate > 0 ? "red" : undefined} />
            <StatRow label="Resignation to Approve"   value={isLoading ? "—" : res.resignationToApprove ?? 0} highlight={res.resignationToApprove > 0 ? "amber" : "green"} />
            <StatRow label="FnF Completed"             value={isLoading ? "—" : res.fnfCompleted ?? 0}         highlight={res.fnfCompleted > 0 ? "green" : undefined} />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { label: "Resigned", value: res.resignedTillDate ?? 0,    color: "text-red-500",     bg: "bg-red-50 dark:bg-red-950/30" },
              { label: "Pending",  value: res.resignationToApprove ?? 0, color: "text-amber-500",   bg: "bg-amber-50 dark:bg-amber-950/30" },
              { label: "FnF Done", value: res.fnfCompleted ?? 0,          color: "text-emerald-500", bg: "bg-emerald-50 dark:bg-emerald-950/30" },
            ].map(({ label, value, color, bg }) => (
              <div key={label} className={`${bg} rounded-lg p-2 text-center`}>
                <p className={`text-lg font-bold ${color}`}>{isLoading ? "—" : value}</p>
                <p className="text-[9px] text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* ── 5 — Variable Inputs ── */}
        <div className={PANEL} data-testid="panel-variable-inputs">
          <CardHeader title="Variable Inputs" period={period} icon={DollarSign} accent="bg-amber-500" />
          <div className="flex-1 space-y-0">
            <StatRow label="Received Inputs"  value={isLoading ? "—" : vari.receivedCount ?? 0}   sub="employees"  highlight={vari.receivedCount > 0 ? "green" : undefined} />
            <StatRow label="Total Value"       value={isLoading ? "—" : fmt(vari.totalValue ?? 0)} />
            <StatRow label="Processed Count"  value={isLoading ? "—" : vari.processedCount ?? 0}  sub="employees"  highlight={vari.processedCount > 0 ? "green" : undefined} />
            <StatRow label="Processed Value"  value={isLoading ? "—" : fmt(vari.processedValue ?? 0)}               highlight={vari.processedValue > 0 ? "green" : undefined} />
          </div>
          <div className="mt-3 h-[70px]">
            {!isLoading && (
              <ResponsiveContainer width="100%" height={70}>
                <BarChart data={varBarData} margin={{ top: 5, right: 5, left: -30, bottom: 0 }} barSize={24}>
                  <XAxis dataKey="name" tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 10 }} />
                  <Bar dataKey="count" fill="#f59e0b" radius={[3,3,0,0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* ── 6 — Salary Processed ── */}
        <div className={PANEL} data-testid="panel-salary-processed">
          <CardHeader title="Salary Processed" period={period} icon={CheckCircle2} accent="bg-teal-500" />
          <div className="flex-1 space-y-0">
            <StatRow label="Processed Count"  value={isLoading ? "—" : proc.processedCount ?? 0}    sub="employees"  highlight={proc.processedCount > 0 ? "green" : undefined} />
            <StatRow label="Total Value"       value={isLoading ? "—" : fmt(proc.totalValue ?? 0)}                    highlight={proc.totalValue > 0 ? "green" : undefined} />
            <StatRow label="Variance Count"   value={isLoading ? "—" : proc.varianceCount ?? 0}     sub="employees"  highlight={proc.varianceCount > 0 ? "amber" : "green"} />
            <StatRow label="Variance Value"   value={isLoading ? "—" : fmt(proc.varianceValue ?? 0)}                  highlight={proc.varianceValue > 0 ? "amber" : undefined} />
          </div>
          <div className="mt-3 h-[70px]">
            {!isLoading && (
              <ResponsiveContainer width="100%" height={70}>
                <BarChart data={procBarData} margin={{ top: 5, right: 5, left: -30, bottom: 0 }} barSize={24}>
                  <XAxis dataKey="name" tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 10 }} />
                  <Bar dataKey="count" radius={[3,3,0,0]}>
                    <Cell fill="#14b8a6" />
                    <Cell fill="#f59e0b" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
