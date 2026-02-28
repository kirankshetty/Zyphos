import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Users, UserCheck, Clock, Briefcase, DollarSign, CalendarDays,
  TrendingUp, ArrowUpRight, Building2
} from "lucide-react";

type DashboardStats = {
  totalEmployees: number;
  activeEmployees: number;
  pendingLeaves: number;
  presentToday: number;
  totalPresent: number;
  openPositions: number;
  totalApplicants: number;
  pendingPayroll: number;
  totalPayroll: number;
  departmentStats: Record<string, number>;
  recentLeaves: any[];
};

function StatCard({ icon: Icon, label, value, subtitle, trend, color }: {
  icon: any; label: string; value: string | number; subtitle?: string; trend?: string; color: string;
}) {
  return (
    <Card className="hover-elevate">
      <CardContent className="pt-5 pb-4 px-5">
        <div className="flex items-start justify-between gap-1 mb-3">
          <div className={`w-10 h-10 rounded-md flex items-center justify-center ${color}`}>
            <Icon className="w-5 h-5" />
          </div>
          {trend && (
            <div className="flex items-center gap-0.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              <ArrowUpRight className="w-3 h-3" />
              {trend}
            </div>
          )}
        </div>
        <div className="text-2xl font-bold tracking-tight" data-testid={`stat-${label.toLowerCase().replace(/\s+/g, '-')}`}>{value}</div>
        <p className="text-sm text-muted-foreground mt-0.5">{label}</p>
        {subtitle && <p className="text-xs text-muted-foreground/70 mt-1">{subtitle}</p>}
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { data: stats, isLoading } = useQuery<DashboardStats>({
    queryKey: ["/api/dashboard/stats"],
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div>
          <Skeleton className="h-8 w-48 mb-2" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5 pb-4"><Skeleton className="h-24 w-full" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  if (!stats) return null;

  const departments = Object.entries(stats.departmentStats);
  const maxDeptCount = Math.max(...departments.map(([, v]) => v));

  return (
    <div className="p-6 space-y-6" data-testid="dashboard-page">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="text-dashboard-title">Dashboard</h1>
        <p className="text-muted-foreground text-sm mt-1">Welcome back. Here's an overview of your organization.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        <StatCard
          icon={Users}
          label="Total Employees"
          value={stats.totalEmployees}
          subtitle={`${stats.activeEmployees} active`}
          trend="+2.5%"
          color="bg-primary/10 text-primary"
        />
        <StatCard
          icon={UserCheck}
          label="Present Today"
          value={stats.presentToday}
          subtitle={`of ${stats.totalEmployees} employees`}
          color="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        />
        <StatCard
          icon={CalendarDays}
          label="Pending Leaves"
          value={stats.pendingLeaves}
          subtitle="Awaiting approval"
          color="bg-amber-500/10 text-amber-600 dark:text-amber-400"
        />
        <StatCard
          icon={Briefcase}
          label="Open Positions"
          value={stats.openPositions}
          subtitle={`${stats.totalApplicants} applicants`}
          trend="+12%"
          color="bg-violet-500/10 text-violet-600 dark:text-violet-400"
        />
        <StatCard
          icon={DollarSign}
          label="Total Payroll"
          value={`$${(stats.totalPayroll / 1000).toFixed(0)}K`}
          subtitle={`${stats.pendingPayroll} pending`}
          color="bg-cyan-500/10 text-cyan-600 dark:text-cyan-400"
        />
        <StatCard
          icon={Clock}
          label="Attendance Rate"
          value={stats.totalEmployees > 0 ? `${Math.round((stats.presentToday / stats.totalEmployees) * 100)}%` : "0%"}
          subtitle="Today's rate"
          trend="+1.2%"
          color="bg-rose-500/10 text-rose-600 dark:text-rose-400"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-muted-foreground" />
              <h3 className="font-semibold text-sm">Department Distribution</h3>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {departments.map(([dept, count]) => (
              <div key={dept} className="space-y-1.5" data-testid={`dept-${dept.toLowerCase()}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-sm font-medium">{dept}</span>
                  <span className="text-sm text-muted-foreground">{count}</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-500"
                    style={{ width: `${(count / maxDeptCount) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-muted-foreground" />
                <h3 className="font-semibold text-sm">Recent Leave Requests</h3>
              </div>
              <Badge variant="secondary">{stats.pendingLeaves} pending</Badge>
            </div>
          </CardHeader>
          <CardContent>
            {stats.recentLeaves.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No recent leave requests</p>
            ) : (
              <div className="space-y-3">
                {stats.recentLeaves.map((leave: any) => (
                  <div key={leave.id} className="flex items-center justify-between gap-2 py-2 border-b last:border-0">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate capitalize">{leave.leaveType} Leave</p>
                      <p className="text-xs text-muted-foreground">{leave.startDate} - {leave.endDate}</p>
                    </div>
                    <Badge
                      variant={leave.status === "approved" ? "default" : leave.status === "rejected" ? "destructive" : "secondary"}
                    >
                      {leave.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-muted-foreground" />
            <h3 className="font-semibold text-sm">Quick Insights</h3>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-md bg-muted/50 space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Avg. Salary</p>
              <p className="text-lg font-bold">${stats.totalEmployees > 0 ? (stats.totalPayroll / stats.totalEmployees / 1000).toFixed(0) : 0}K</p>
            </div>
            <div className="p-4 rounded-md bg-muted/50 space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Departments</p>
              <p className="text-lg font-bold">{departments.length}</p>
            </div>
            <div className="p-4 rounded-md bg-muted/50 space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Hiring Pipeline</p>
              <p className="text-lg font-bold">{stats.totalApplicants} candidates</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
