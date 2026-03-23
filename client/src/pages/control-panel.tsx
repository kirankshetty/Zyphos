import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip,
} from "recharts";
import { TrendingUp, TrendingDown, Users, Calendar, DollarSign, Clock } from "lucide-react";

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
interface Employee { id: string; firstName: string; lastName: string; salary: string; department: string | null; }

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
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#2a2a2a" strokeWidth={stroke} />
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
            strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-white font-bold" style={{ fontSize: size * 0.18 }}>{Math.round(clamped)}%</span>
        </div>
      </div>
      <p className="text-[10px] text-gray-400 text-center leading-tight">{label}</p>
      {sublabel && <p className="text-[9px] text-gray-500 text-center">{sublabel}</p>}
    </div>
  );
}

function KpiMetric({ label, value, pct, up }: { label: string; value: string | number; pct?: string; up?: boolean }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[9px] uppercase tracking-widest text-gray-500 font-semibold">{label}</p>
      <p className="text-xl font-bold text-white leading-none">{value}</p>
      {pct !== undefined && (
        <div className={`flex items-center gap-0.5 text-[10px] font-semibold ${up ? "text-green-400" : "text-red-400"}`}>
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
        <span className="text-gray-400 truncate max-w-[120px]">{name}</span>
        <span className="text-gray-500 ml-1">{count}</span>
      </div>
      <div className="h-1.5 bg-[#2a2a2a] rounded-full overflow-hidden">
        <div className="h-full rounded-full bg-green-400 transition-all duration-700" style={{ width: `${pct}%` }} />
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
        <div key={l} className="bg-[#1a1a1a] rounded p-1.5">
          <p className="text-white font-bold text-sm">{v}</p>
          <p className="text-gray-600 text-[8px]">{l}</p>
        </div>
      ))}
    </div>
  );
}

const PANEL = "bg-[#111111] border border-[#222222] rounded-xl p-4 flex flex-col";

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
  const monthlyAtt = chartData?.monthlyAttendance ?? [];
  const monthlyAdj = chartData?.monthlyAdjustments ?? [];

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
    <div className="min-h-screen bg-[#0a0a0a] text-white p-4 space-y-3" data-testid="page-control-panel">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">Payroll Command Centre</h1>
          <p className="text-[11px] text-gray-500">Real-time monitoring of payroll transactions.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={`${selectedMonth}-${selectedYear}`}
            onChange={e => { const [m,y] = e.target.value.split("-").map(Number); setSelectedMonth(m); setSelectedYear(y); }}
            className="bg-[#1a1a1a] border border-[#333] text-gray-300 text-xs rounded-lg px-3 py-1.5 focus:outline-none focus:border-green-500"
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
          <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold mb-3">KPI — {statsData?.monthLabel ?? "Current Month"}</p>
          <div className="grid grid-cols-3 gap-x-4 gap-y-4 flex-1">
            <KpiMetric label="Total Employees" value={s?.totalEmployees ?? "—"} pct="Live" up />
            <KpiMetric label="Avg Salary" value={s?.totalEmployees ? "₹97.5K" : "—"} pct="Base" up />
            <KpiMetric label="Departments" value={depts.length || "—"} pct="Active" up />
            <KpiMetric label="Attendance" value={s?.attendanceInputs ?? 0} pct={`${attPct}%`} up={attPct > 0} />
            <KpiMetric label="Salary Rev." value={s?.salaryRevisions ?? 0} pct={s?.salaryRevisions ? "Done" : "Nil"} up={!!s?.salaryRevisions} />
            <KpiMetric label="New Joiners" value={s?.newJoiners ?? 0} pct={s?.newJoiners ? "This Month" : "None"} up={!!s?.newJoiners} />
          </div>
          <p className="text-[9px] text-gray-600 mt-3 border-t border-[#222] pt-2">
            {statsData?.monthLabel ?? "Loading..."} · Payroll Period
          </p>
        </div>

        {/* Panel 2 — Payroll Cycle donut */}
        <div className={`${PANEL} col-span-4 items-center justify-between`} data-testid="panel-payroll-cycle">
          <div className="w-full flex items-center justify-between">
            <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold">TARGET</p>
            <p className="text-[10px] text-gray-500">Payroll Processing</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-white">{s?.salaryProcessing ?? 0} <span className="text-gray-600 text-sm">/ {s?.totalEmployees ?? 0}</span></p>
            <p className="text-[10px] text-gray-500">Salaries to Process</p>
          </div>
          <CircleProgress pct={s?.totalEmployees ? 100 : 0} size={100} label="Target Achieved" sublabel={`${s?.totalEmployees ?? 0} Employees`} color="#4ade80" />
          <p className="text-[9px] text-gray-600 mt-2 border-t border-[#222] pt-2 w-full text-center">
            {statsData?.monthLabel} · Monthly Run
          </p>
        </div>

        {/* Panel 3 — Attendance donut */}
        <div className={`${PANEL} col-span-4 items-center justify-between`} data-testid="panel-attendance-target">
          <div className="w-full flex items-center justify-between">
            <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold">TARGET</p>
            <p className="text-[10px] text-gray-500">Attendance Capture</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-white">{s?.attendanceInputs ?? 0} <span className="text-gray-600 text-sm">/ {s?.totalEmployees ?? 0}</span></p>
            <p className="text-[10px] text-gray-500">Inputs Recorded</p>
          </div>
          <CircleProgress pct={attPct} size={100} label="Captured" sublabel={`${s?.attendanceInputs ?? 0} Records`} color={attPct > 50 ? "#4ade80" : attPct > 20 ? "#facc15" : "#f87171"} />
          <p className="text-[9px] text-gray-600 mt-2 border-t border-[#222] pt-2 w-full text-center">
            {statsData?.monthLabel} · Daily Attendance
          </p>
        </div>

        {/* Panel 4 — Large salary/adjustment trend chart */}
        <div className={`${PANEL} col-span-8`} data-testid="panel-salary-trend">
          <div className="flex items-start justify-between mb-3">
            <div>
              <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold">KPI</p>
              <p className="text-sm font-semibold text-gray-300 mt-0.5">Payroll Adjustments Trend</p>
              <p className="text-2xl font-bold text-white mt-1">
                ₹{(totalAdj).toLocaleString("en-IN")}
              </p>
              <div className="flex items-center gap-1 text-[10px] text-green-400 mt-0.5">
                <TrendingUp className="h-3 w-3" />
                <span>All adjustments</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-gray-500">
              <span className="w-2 h-2 rounded-full bg-green-400 inline-block" />
              Adjustments
            </div>
          </div>
          <div className="flex-1 min-h-[100px]">
            {monthlyAdj.length > 0 ? (
              <ResponsiveContainer width="100%" height={120}>
                <AreaChart data={monthlyAdj} margin={{ top: 5, right: 5, bottom: 0, left: -30 }}>
                  <defs>
                    <linearGradient id="adjGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4ade80" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#4ade80" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="label" tick={{ fill: "#555", fontSize: 9 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: "#555", fontSize: 9 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "#1a1a1a", border: "1px solid #333", borderRadius: 8, fontSize: 10 }} labelStyle={{ color: "#aaa" }} itemStyle={{ color: "#4ade80" }} />
                  <Area type="monotone" dataKey="total" stroke="#4ade80" strokeWidth={2} fill="url(#adjGrad)" dot={{ fill: "#4ade80", r: 3 }} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-[120px]">
                {monthlyAtt.length > 0 ? (
                  <ResponsiveContainer width="100%" height={120}>
                    <AreaChart data={monthlyAtt} margin={{ top: 5, right: 5, bottom: 0, left: -30 }}>
                      <defs>
                        <linearGradient id="attGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#4ade80" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#4ade80" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis dataKey="label" tick={{ fill: "#555", fontSize: 9 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: "#555", fontSize: 9 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: "#1a1a1a", border: "1px solid #333", borderRadius: 8, fontSize: 10 }} labelStyle={{ color: "#aaa" }} itemStyle={{ color: "#4ade80" }} />
                      <Area type="monotone" dataKey="count" stroke="#4ade80" strokeWidth={2} fill="url(#attGrad)" dot={{ fill: "#4ade80", r: 3 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-gray-600 text-xs">No trend data yet</p>
                )}
              </div>
            )}
          </div>
          <p className="text-[9px] text-gray-600 mt-2 border-t border-[#222] pt-2">
            Last 6 Months · Payroll Adjustments
          </p>
        </div>

        {/* Panel 5 — Variable Inputs donut */}
        <div className={`${PANEL} col-span-4 items-center justify-between`} data-testid="panel-variable-inputs">
          <div className="w-full flex items-center justify-between">
            <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold">TARGET</p>
            <p className="text-[10px] text-gray-500">Variable Inputs</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-white">{s?.variableInputs ?? 0} <span className="text-gray-600 text-sm">/ {s?.totalEmployees ?? 0}</span></p>
            <p className="text-[10px] text-gray-500">Inputs This Month</p>
          </div>
          <CircleProgress pct={varPct} size={100} label="Coverage" sublabel={`${s?.variableInputs ?? 0} Records`} color={varPct > 50 ? "#4ade80" : "#facc15"} />
          <p className="text-[9px] text-gray-600 mt-2 border-t border-[#222] pt-2 w-full text-center">
            {statsData?.monthLabel} · Other Earnings
          </p>
        </div>

        {/* Panel 6 — Department leaderboard */}
        <div className={`${PANEL} col-span-4`} data-testid="panel-dept-leaderboard">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold">COMPANY LEADERBOARD</p>
            <p className="text-[10px] text-gray-500">By Headcount</p>
          </div>
          <div className="flex-1 space-y-3">
            {topDepts.length > 0 ? topDepts.map((d, i) => (
              <DeptBar key={d.department} name={d.department} count={d.count} max={maxDept} />
            )) : (
              <p className="text-gray-600 text-xs">No department data</p>
            )}
          </div>
          <p className="text-[9px] text-gray-600 mt-3 border-t border-[#222] pt-2">
            {depts.length} Departments · All Time
          </p>
        </div>

        {/* Panel 7 — This month KPI grid */}
        <div className={`${PANEL} col-span-4`} data-testid="panel-month-kpi">
          <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold mb-3">KPI — This Month Details</p>
          <div className="grid grid-cols-3 gap-x-4 gap-y-4 flex-1">
            <KpiMetric label="Att. Inputs" value={s?.attendanceInputs ?? 0} pct={`${attPct}%`} up={attPct > 0} />
            <KpiMetric label="Variable" value={s?.variableInputs ?? 0} pct={varPct > 0 ? `${varPct}%` : "0%"} up={varPct > 0} />
            <KpiMetric label="Sal. Adv." value={s?.salaryAdvances ?? 0} pct={advPct > 0 ? `${advPct}%` : "None"} up={advPct > 0} />
            <KpiMetric label="LOP Flagged" value={s?.lopRecords ?? 0} pct={s?.lopRecords ? "Review" : "Clear"} up={!s?.lopRecords} />
            <KpiMetric label="Sal. Rev." value={s?.salaryRevisions ?? 0} pct={s?.salaryRevisions ? "Done" : "None"} up={!!s?.salaryRevisions} />
            <KpiMetric label="New Joiners" value={s?.newJoiners ?? 0} pct={s?.newJoiners ? "Active" : "None"} up={!!s?.newJoiners} />
          </div>
          <p className="text-[9px] text-gray-600 mt-3 border-t border-[#222] pt-2">
            {statsData?.monthLabel ?? "Current Period"}
          </p>
        </div>

        {/* Panel 8 — Time remaining + dept ranking */}
        <div className={`${PANEL} col-span-4`} data-testid="panel-calendar">
          <div className="space-y-3">
            <div>
              <p className="text-[9px] uppercase tracking-widest text-gray-500 font-bold mb-1.5">TIME REMAINING</p>
              <DaysRemaining />
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-widest text-gray-500 font-bold mb-2">LEADERBOARD</p>
              <div className="space-y-1.5">
                {topDepts.slice(0, 4).map((d, i) => (
                  <div key={d.department} className="flex items-center gap-2">
                    <div className="w-5 h-5 rounded-full bg-[#1a1a1a] border border-[#333] flex items-center justify-center">
                      <span className="text-[9px] text-gray-400">{i + 1}</span>
                    </div>
                    <span className="text-[11px] text-gray-300 flex-1 truncate">{d.department}</span>
                    <span className="text-[11px] text-gray-400">{d.count}</span>
                    <span className="text-[9px] text-gray-600 w-6">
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
            <p className="text-[9px] uppercase tracking-widest text-green-500 font-bold">CONTEST</p>
            <p className="text-[10px] text-gray-500">Salary Advances</p>
          </div>
          <div className="text-center mt-1 mb-1">
            <p className="text-2xl font-bold text-white">{s?.salaryAdvances ?? 0}</p>
            <p className="text-[10px] text-gray-500">Advances This Month</p>
          </div>
          <CircleProgress pct={advPct} size={100} label="Utilization" sublabel="of total workforce" color={advPct > 0 ? "#facc15" : "#4ade80"} />
          <p className="text-[9px] text-gray-600 mt-2 border-t border-[#222] pt-2 w-full text-center">
            {statsData?.monthLabel} · Advances
          </p>
        </div>

      </div>
    </div>
  );
}
