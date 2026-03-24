import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AreaChart, Area, XAxis, YAxis, ResponsiveContainer, Tooltip,
} from "recharts";
import { TrendingUp, TrendingDown } from "lucide-react";

interface Stats {
  newJoiners: number;
  totalEmployees: number;
  attendanceInputs: number;
  lopRecords: number;
  salaryRevisions: number;
  variableInputs: number;
  salaryAdvances: number;
  salaryProcessing: number;
}
interface StatsData { month: number; year: number; monthLabel: string; stats: Stats; }
interface ChartData {
  departments: Array<{ department: string; count: number }>;
  monthlyAttendance: Array<{ label: string; count: number }>;
  monthlyAdjustments: Array<{ label: string; total: number }>;
  topSalaries: Array<{ salary: number; department: string }>;
}

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function CircleProgress({ pct, size = 80, stroke = 8, color = "#4ade80", label, sublabel }: {
  pct: number; size?: number; stroke?: number; color?: string; label: string; sublabel?: string;
}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.min(100, Math.max(0, pct));
  const dash = (clamped / 100) * circ;
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth={stroke} />
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
            strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-foreground font-bold" style={{ fontSize: size * 0.18 }}>{Math.round(clamped)}%</span>
        </div>
      </div>
      <p className="text-[10px] text-muted-foreground text-center leading-tight">{label}</p>
      {sublabel && <p className="text-[9px] text-muted-foreground/70 text-center">{sublabel}</p>}
    </div>
  );
}

function KpiMetric({ label, value, pct, up }: { label: string; value: string | number; pct?: string; up?: boolean }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[9px] uppercase tracking-widest text-muted-foreground font-semibold">{label}</p>
      <p className="text-xl font-bold text-foreground leading-none">{value}</p>
      {pct !== undefined && (
        <div className={`flex items-center gap-0.5 text-[10px] font-semibold ${up ? "text-emerald-500" : "text-red-500"}`}>
          {up ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
          {pct}
        </div>
      )}
    </div>
  );
}

function DeptBar({ name, count, max }: { name: string; count: number; max: number }) {
  const pct = max > 0 ? (count / max) * 100 : 0;
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between text-[10px]">
        <span className="text-muted-foreground truncate max-w-[120px]">{name}</span>
        <span className="text-muted-foreground/70 ml-1">{count}</span>
      </div>
      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
        <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function DaysRemaining() {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const diff = end.getDate() - now.getDate();
  const hours = 23 - now.getHours();
  const mins = 59 - now.getMinutes();
  return (
    <div className="grid grid-cols-4 gap-1 text-center">
      {[{ v: diff, l: "DAYS" }, { v: hours, l: "HRS" }, { v: mins, l: "MINS" }, { v: "—", l: "SECS" }].map(({ v, l }) => (
        <div key={l} className="bg-muted rounded p-1.5">
          <p className="text-foreground font-bold text-sm">{v}</p>
          <p className="text-muted-foreground text-[8px]">{l}</p>
        </div>
      ))}
    </div>
  );
}

const PANEL = "bg-card border border-border rounded-xl p-4 flex flex-col";

export default function ControlPanelPage() {
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());

  const { data: statsData } = useQuery<StatsData>({
    queryKey: ["/api/payroll/control-panel-stats", selectedMonth, selectedYear],
    queryFn: async () => {
      const res = await fetch(`/api/payroll/control-panel-stats?month=${selectedMonth}&year=${selectedYear}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });
  const { data: chartData } = useQuery<ChartData>({
    queryKey: ["/api/payroll/dashboard-chart-data"],
  });

  const s = statsData?.stats;
  const depts = chartData?.departments ?? [];
  const maxDept = depts[0]?.count ?? 1;
  const monthlyAdj = chartData?.monthlyAdjustments ?? [];
  const monthlyAtt = chartData?.monthlyAttendance ?? [];

  const attPct = s ? Math.round((s.attendanceInputs / Math.max(s.totalEmployees, 1)) * 100) : 0;
  const varPct = s ? Math.round((s.variableInputs / Math.max(s.totalEmployees, 1)) * 100) : 0;
  const advPct = s ? Math.round((s.salaryAdvances / Math.max(s.totalEmployees, 1)) * 100) : 0;

  const totalAdj = monthlyAdj.reduce((a, b) => a + (b.total ?? 0), 0);

  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return { month: d.getMonth() + 1, year: d.getFullYear(), label: `${MONTH_NAMES[d.getMonth()].slice(0,3)} ${d.getFullYear()}` };
  });

  const topDepts = depts.slice(0, 5);

  return (
    <div className="min-h-screen bg-background text-foreground p-4 space-y-3" data-testid="page-control-panel">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-foreground tracking-tight">Control Panel</h1>
          <p className="text-[11px] text-muted-foreground">Real-time monitoring of payroll transactions.</p>
        </div>
        <div className="flex items-center gap-2">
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
      </div>

      <div className="grid grid-cols-12 gap-3" style={{ gridAutoRows: "auto" }}>

        {/* Panel 1 — KPI 6-metric block */}
        <div className={`${PANEL} col-span-4`} data-testid="panel-kpi-main">
          <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold mb-3">KPI — {statsData?.monthLabel ?? "Current Month"}</p>
          <div className="grid grid-cols-3 gap-x-4 gap-y-4 flex-1">
            <KpiMetric label="Total Employees" value={s?.totalEmployees ?? "—"} pct="Live" up />
            <KpiMetric label="Avg Salary" value={s?.totalEmployees ? "₹97.5K" : "—"} pct="Base" up />
            <KpiMetric label="Departments" value={depts.length || "—"} pct="Active" up />
            <KpiMetric label="Attendance" value={s?.attendanceInputs ?? 0} pct={`${attPct}%`} up={attPct > 0} />
            <KpiMetric label="Salary Rev." value={s?.salaryRevisions ?? 0} pct={s?.salaryRevisions ? "Done" : "Nil"} up={!!s?.salaryRevisions} />
            <KpiMetric label="New Joiners" value={s?.newJoiners ?? 0} pct={s?.newJoiners ? "This Month" : "None"} up={!!s?.newJoiners} />
          </div>
          <p className="text-[9px] text-muted-foreground mt-3 border-t border-border pt-2">
            {statsData?.monthLabel ?? "Loading..."} · Payroll Period
          </p>
        </div>

        {/* Panel 2 — Payroll Cycle donut */}
        <div className={`${PANEL} col-span-4 items-center justify-between`} data-testid="panel-payroll-cycle">
          <div className="w-full flex items-center justify-between">
            <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold">TARGET</p>
            <p className="text-[10px] text-muted-foreground">Payroll Processing</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-foreground">{s?.salaryProcessing ?? 0} <span className="text-muted-foreground text-sm">/ {s?.totalEmployees ?? 0}</span></p>
            <p className="text-[10px] text-muted-foreground">Salaries to Process</p>
          </div>
          <CircleProgress pct={s?.totalEmployees ? 100 : 0} size={100} label="Target Achieved" sublabel={`${s?.totalEmployees ?? 0} Employees`} color="#10b981" />
          <p className="text-[9px] text-muted-foreground mt-2 border-t border-border pt-2 w-full text-center">
            {statsData?.monthLabel} · Monthly Run
          </p>
        </div>

        {/* Panel 3 — Attendance donut */}
        <div className={`${PANEL} col-span-4 items-center justify-between`} data-testid="panel-attendance-target">
          <div className="w-full flex items-center justify-between">
            <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold">TARGET</p>
            <p className="text-[10px] text-muted-foreground">Attendance Capture</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-foreground">{s?.attendanceInputs ?? 0} <span className="text-muted-foreground text-sm">/ {s?.totalEmployees ?? 0}</span></p>
            <p className="text-[10px] text-muted-foreground">Inputs Recorded</p>
          </div>
          <CircleProgress pct={attPct} size={100} label="Captured" sublabel={`${s?.attendanceInputs ?? 0} Records`} color={attPct > 50 ? "#10b981" : attPct > 20 ? "#f59e0b" : "#ef4444"} />
          <p className="text-[9px] text-muted-foreground mt-2 border-t border-border pt-2 w-full text-center">
            {statsData?.monthLabel} · Daily Attendance
          </p>
        </div>

        {/* Panel 4 — Large salary/adjustment trend chart */}
        <div className={`${PANEL} col-span-8`} data-testid="panel-salary-trend">
          <div className="flex items-start justify-between mb-3">
            <div>
              <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold">KPI</p>
              <p className="text-sm font-semibold text-foreground mt-0.5">Payroll Adjustments Trend</p>
              <p className="text-2xl font-bold text-foreground mt-1">
                ₹{(totalAdj).toLocaleString("en-IN")}
              </p>
              <div className="flex items-center gap-1 text-[10px] text-emerald-500 mt-0.5">
                <TrendingUp className="h-3 w-3" />
                <span>All adjustments</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
              Adjustments
            </div>
          </div>
          <div className="flex-1 min-h-[100px]">
            {monthlyAdj.length > 0 ? (
              <ResponsiveContainer width="100%" height={120}>
                <AreaChart data={monthlyAdj} margin={{ top: 5, right: 5, bottom: 0, left: -30 }}>
                  <defs>
                    <linearGradient id="adjGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="label" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 10 }} labelStyle={{ color: "hsl(var(--muted-foreground))" }} itemStyle={{ color: "#10b981" }} />
                  <Area type="monotone" dataKey="total" stroke="#10b981" strokeWidth={2} fill="url(#adjGrad)" dot={{ fill: "#10b981", r: 3 }} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-[120px]">
                {monthlyAtt.length > 0 ? (
                  <ResponsiveContainer width="100%" height={120}>
                    <AreaChart data={monthlyAtt} margin={{ top: 5, right: 5, bottom: 0, left: -30 }}>
                      <defs>
                        <linearGradient id="attGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="label" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 10 }} labelStyle={{ color: "hsl(var(--muted-foreground))" }} itemStyle={{ color: "#10b981" }} />
                      <Area type="monotone" dataKey="count" stroke="#10b981" strokeWidth={2} fill="url(#attGrad)" dot={{ fill: "#10b981", r: 3 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-muted-foreground text-xs">No trend data yet</p>
                )}
              </div>
            )}
          </div>
          <p className="text-[9px] text-muted-foreground mt-2 border-t border-border pt-2">
            Last 6 Months · Payroll Adjustments
          </p>
        </div>

        {/* Panel 5 — Variable Inputs donut */}
        <div className={`${PANEL} col-span-4 items-center justify-between`} data-testid="panel-variable-inputs">
          <div className="w-full flex items-center justify-between">
            <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold">TARGET</p>
            <p className="text-[10px] text-muted-foreground">Variable Inputs</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-foreground">{s?.variableInputs ?? 0} <span className="text-muted-foreground text-sm">/ {s?.totalEmployees ?? 0}</span></p>
            <p className="text-[10px] text-muted-foreground">Inputs This Month</p>
          </div>
          <CircleProgress pct={varPct} size={100} label="Coverage" sublabel={`${s?.variableInputs ?? 0} Records`} color={varPct > 50 ? "#10b981" : "#f59e0b"} />
          <p className="text-[9px] text-muted-foreground mt-2 border-t border-border pt-2 w-full text-center">
            {statsData?.monthLabel} · Other Earnings
          </p>
        </div>

        {/* Panel 6 — Department leaderboard */}
        <div className={`${PANEL} col-span-4`} data-testid="panel-dept-leaderboard">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold">COMPANY LEADERBOARD</p>
            <p className="text-[10px] text-muted-foreground">By Headcount</p>
          </div>
          <div className="flex-1 space-y-3">
            {topDepts.length > 0 ? topDepts.map((d) => (
              <DeptBar key={d.department} name={d.department} count={d.count} max={maxDept} />
            )) : (
              <p className="text-muted-foreground text-xs">No department data</p>
            )}
          </div>
          <p className="text-[9px] text-muted-foreground mt-3 border-t border-border pt-2">
            {depts.length} Departments · All Time
          </p>
        </div>

        {/* Panel 7 — This month KPI grid */}
        <div className={`${PANEL} col-span-4`} data-testid="panel-month-kpi">
          <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold mb-3">KPI — This Month Details</p>
          <div className="grid grid-cols-3 gap-x-4 gap-y-4 flex-1">
            <KpiMetric label="Att. Inputs" value={s?.attendanceInputs ?? 0} pct={`${attPct}%`} up={attPct > 0} />
            <KpiMetric label="Variable" value={s?.variableInputs ?? 0} pct={varPct > 0 ? `${varPct}%` : "0%"} up={varPct > 0} />
            <KpiMetric label="Sal. Adv." value={s?.salaryAdvances ?? 0} pct={advPct > 0 ? `${advPct}%` : "None"} up={advPct > 0} />
            <KpiMetric label="LOP Flagged" value={s?.lopRecords ?? 0} pct={s?.lopRecords ? "Review" : "Clear"} up={!s?.lopRecords} />
            <KpiMetric label="Sal. Rev." value={s?.salaryRevisions ?? 0} pct={s?.salaryRevisions ? "Done" : "None"} up={!!s?.salaryRevisions} />
            <KpiMetric label="New Joiners" value={s?.newJoiners ?? 0} pct={s?.newJoiners ? "Active" : "None"} up={!!s?.newJoiners} />
          </div>
          <p className="text-[9px] text-muted-foreground mt-3 border-t border-border pt-2">
            {statsData?.monthLabel ?? "Current Period"}
          </p>
        </div>

        {/* Panel 8 — Time remaining + dept ranking */}
        <div className={`${PANEL} col-span-4`} data-testid="panel-calendar">
          <div className="space-y-3">
            <div>
              <p className="text-[9px] uppercase tracking-widest text-muted-foreground font-bold mb-1.5">TIME REMAINING</p>
              <DaysRemaining />
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-widest text-muted-foreground font-bold mb-2">LEADERBOARD</p>
              <div className="space-y-1.5">
                {topDepts.slice(0, 4).map((d, i) => (
                  <div key={d.department} className="flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-muted border border-border flex items-center justify-center">
                      <span className="text-[9px] text-muted-foreground">{i + 1}</span>
                    </div>
                    <span className="text-[11px] text-foreground flex-1 truncate">{d.department}</span>
                    <span className="text-[11px] text-muted-foreground">{d.count}</span>
                    <span className="text-[9px] text-muted-foreground/60 w-6">
                      {i === 0 ? "1st" : i === 1 ? "2nd" : i === 2 ? "3rd" : `${i+1}th`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Panel 9 — Salary Advances donut */}
        <div className={`${PANEL} col-span-4 items-center justify-between`} data-testid="panel-salary-advances">
          <div className="w-full flex items-center justify-between">
            <p className="text-[9px] uppercase tracking-widest text-emerald-500 font-bold">CONTEST</p>
            <p className="text-[10px] text-muted-foreground">Salary Advances</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-foreground">{s?.salaryAdvances ?? 0}</p>
            <p className="text-[10px] text-muted-foreground">Advances This Month</p>
          </div>
          <CircleProgress pct={advPct} size={100} label="Utilization" sublabel="of total workforce" color={advPct > 0 ? "#f59e0b" : "#10b981"} />
          <p className="text-[9px] text-muted-foreground mt-2 border-t border-border pt-2 w-full text-center">
            {statsData?.monthLabel} · Advances
          </p>
        </div>

      </div>
    </div>
  );
}
