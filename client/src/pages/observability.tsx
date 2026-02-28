import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  Activity, Server, Users, Building2, Globe, AlertTriangle,
  CheckCircle, XCircle, Clock, Shield, DollarSign, FileText,
  Zap, Database, UserPlus, TrendingUp, MonitorCheck
} from "lucide-react";

type ObservabilityStats = {
  uptime: {
    status: string;
    uptimePercentage: number;
    lastIncident: string | null;
  };
  activeSessions: number;
  totalCompanies: number;
  activeCompanies: number;
  newCompanies: number;
  totalPlatformUsers: number;
  activeUsers: number;
  newUsers: number;
  totalEmployees: number;
  negativeCreditsCompanies: number;
  activePaymentMethods: number;
  totalRevenue: number;
  pendingInvoices: number;
  overdueInvoices: number;
  unresolvedAlerts: number;
  alerts: Array<{
    id: string;
    type: string;
    severity: string;
    title: string;
    module: string | null;
    region: string | null;
    createdAt: string;
  }>;
  moduleStatus: Array<{
    name: string;
    status: "operational" | "degraded" | "down";
    alert: { id: string; title: string; severity: string } | null;
  }>;
  regionDistribution: Record<string, number>;
  platformUsageByCountry: Record<string, { companies: number; users: number }>;
};

type PlatformAlert = {
  id: string;
  type: string;
  severity: string;
  title: string;
  message: string;
  module: string | null;
  region: string | null;
  isResolved: boolean;
  createdAt: string;
  resolvedAt: string | null;
};

const countryPositions: Record<string, { x: number; y: number }> = {
  US: { x: 130, y: 180 },
  CA: { x: 140, y: 130 },
  MX: { x: 120, y: 220 },
  BR: { x: 220, y: 310 },
  AR: { x: 200, y: 370 },
  GB: { x: 370, y: 140 },
  FR: { x: 380, y: 165 },
  DE: { x: 395, y: 150 },
  ES: { x: 365, y: 180 },
  IT: { x: 400, y: 175 },
  NL: { x: 385, y: 145 },
  SE: { x: 405, y: 110 },
  NO: { x: 390, y: 105 },
  CH: { x: 390, y: 160 },
  IN: { x: 540, y: 230 },
  CN: { x: 600, y: 190 },
  JP: { x: 660, y: 185 },
  KR: { x: 640, y: 185 },
  SG: { x: 590, y: 280 },
  AU: { x: 660, y: 360 },
  NZ: { x: 720, y: 380 },
  ZA: { x: 420, y: 350 },
  NG: { x: 385, y: 265 },
  EG: { x: 430, y: 215 },
  KE: { x: 450, y: 285 },
  AE: { x: 480, y: 225 },
  SA: { x: 460, y: 230 },
  IL: { x: 440, y: 205 },
  TR: { x: 440, y: 180 },
  RU: { x: 500, y: 120 },
  PL: { x: 410, y: 145 },
  UA: { x: 430, y: 150 },
  TH: { x: 585, y: 255 },
  VN: { x: 600, y: 250 },
  ID: { x: 610, y: 290 },
  PH: { x: 630, y: 255 },
  MY: { x: 590, y: 275 },
  CL: { x: 185, y: 370 },
  CO: { x: 175, y: 265 },
  PE: { x: 170, y: 295 },
};

function getCountryPosition(code: string): { x: number; y: number } {
  return countryPositions[code] || { x: 400, y: 250 };
}

function getHeatColor(value: number, max: number): string {
  const ratio = max > 0 ? value / max : 0;
  if (ratio > 0.7) return "hsl(0, 80%, 55%)";
  if (ratio > 0.4) return "hsl(30, 80%, 55%)";
  if (ratio > 0.2) return "hsl(50, 80%, 55%)";
  return "hsl(120, 60%, 50%)";
}

function getModuleStatusIcon(status: string) {
  if (status === "operational") return <CheckCircle className="w-4 h-4 text-emerald-500" />;
  if (status === "degraded") return <AlertTriangle className="w-4 h-4 text-amber-500" />;
  return <XCircle className="w-4 h-4 text-red-500" />;
}

function getModuleStatusBadge(status: string) {
  if (status === "operational") return <Badge variant="secondary" data-testid="badge-status-operational">Operational</Badge>;
  if (status === "degraded") return <Badge variant="secondary" className="bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400" data-testid="badge-status-degraded">Degraded</Badge>;
  return <Badge variant="destructive" data-testid="badge-status-down">Down</Badge>;
}

function getSeverityBadge(severity: string) {
  const variants: Record<string, string> = {
    critical: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
    warning: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
    info: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  };
  return (
    <Badge variant="secondary" className={variants[severity] || ""} data-testid={`badge-severity-${severity}`}>
      {severity}
    </Badge>
  );
}

function StatCard({ icon: Icon, label, value, subtitle, color }: {
  icon: any; label: string; value: string | number; subtitle?: string; color: string;
}) {
  return (
    <Card className="hover-elevate">
      <CardContent className="pt-5 pb-4 px-5">
        <div className="flex items-start justify-between gap-1 mb-3">
          <div className={`w-10 h-10 rounded-md flex items-center justify-center ${color}`}>
            <Icon className="w-5 h-5" />
          </div>
        </div>
        <div className="text-2xl font-bold tracking-tight" data-testid={`stat-${label.toLowerCase().replace(/\s+/g, '-')}`}>{value}</div>
        <p className="text-sm text-muted-foreground mt-0.5">{label}</p>
        {subtitle && <p className="text-xs text-muted-foreground/70 mt-1">{subtitle}</p>}
      </CardContent>
    </Card>
  );
}

function WorldHeatMap({ data }: { data: Array<{ country: string; countryCode: string; companies: number; users: number }> }) {
  const maxUsers = Math.max(...data.map(d => d.users), 1);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
        <CardTitle className="text-base font-semibold">Platform Usage by Country</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="relative" data-testid="world-heat-map">
          <svg viewBox="0 0 800 450" className="w-full h-auto" style={{ minHeight: 250 }}>
            <rect x="0" y="0" width="800" height="450" className="fill-muted/30" rx="6" />
            <line x1="0" y1="225" x2="800" y2="225" className="stroke-muted-foreground/10" strokeWidth="0.5" />
            <line x1="400" y1="0" x2="400" y2="450" className="stroke-muted-foreground/10" strokeWidth="0.5" />

            {[100, 200, 300, 500, 600, 700].map(x => (
              <line key={`v-${x}`} x1={x} y1="0" x2={x} y2="450" className="stroke-muted-foreground/5" strokeWidth="0.5" />
            ))}
            {[75, 150, 300, 375].map(y => (
              <line key={`h-${y}`} x1="0" y1={y} x2="800" y2={y} className="stroke-muted-foreground/5" strokeWidth="0.5" />
            ))}

            {data.map((item) => {
              const pos = getCountryPosition(item.countryCode);
              const radius = Math.max(6, Math.min(20, (item.users / maxUsers) * 20));
              const color = getHeatColor(item.users, maxUsers);
              return (
                <g key={item.countryCode} data-testid={`map-marker-${item.countryCode}`}>
                  <circle cx={pos.x} cy={pos.y} r={radius + 4} fill={color} opacity="0.2" />
                  <circle cx={pos.x} cy={pos.y} r={radius} fill={color} opacity="0.7" />
                  <title>{`${item.country}: ${item.companies} companies, ${item.users} users`}</title>
                </g>
              );
            })}
          </svg>
        </div>
        <div className="flex flex-wrap gap-3 mt-3">
          {data.slice(0, 8).map((item) => (
            <div key={item.countryCode} className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid={`country-label-${item.countryCode}`}>
              <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: getHeatColor(item.users, maxUsers) }} />
              <span>{item.country}</span>
              <span className="font-medium text-foreground">{item.users}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export default function Observability() {
  const { toast } = useToast();

  const { data: stats, isLoading: statsLoading } = useQuery<ObservabilityStats>({
    queryKey: ["/api/observability/stats"],
  });

  const { data: alerts, isLoading: alertsLoading } = useQuery<PlatformAlert[]>({
    queryKey: ["/api/observability/alerts"],
  });

  const resolveAlertMutation = useMutation({
    mutationFn: async (alertId: string) => {
      await apiRequest("POST", `/api/observability/alerts/${alertId}/resolve`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/observability/alerts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/observability/stats"] });
      toast({ title: "Alert resolved" });
    },
    onError: (error: Error) => {
      toast({ title: "Failed to resolve alert", description: error.message, variant: "destructive" });
    },
  });

  const unresolvedAlerts = alerts?.filter(a => !a.isResolved) || [];

  if (statsLoading) {
    return (
      <div className="p-6 space-y-6">
        <div>
          <Skeleton className="h-8 w-48 mb-2" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5 pb-4"><Skeleton className="h-24 w-full" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  if (!stats) return null;

  const regionData = Object.entries(stats.platformUsageByCountry || {}).map(([country, data]) => ({
    country,
    countryCode: country,
    companies: data.companies,
    users: data.users,
  }));
  const maxCompanies = Math.max(...regionData.map(r => r.companies), 1);

  return (
    <div className="p-6 space-y-6" data-testid="observability-page">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="text-observability-title">Observability</h1>
        <p className="text-muted-foreground text-sm mt-1">Platform health, usage metrics, and system monitoring.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="stats-grid">
        <StatCard
          icon={MonitorCheck}
          label="Uptime"
          value={`${stats.uptime.uptimePercentage}%`}
          subtitle={stats.uptime.status === "operational" ? "All systems operational" : "Degraded performance"}
          color="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
        />
        <StatCard
          icon={Activity}
          label="Active Sessions"
          value={stats.activeSessions}
          color="bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
        />
        <StatCard
          icon={Building2}
          label="Total Companies"
          value={stats.totalCompanies}
          subtitle={`${stats.activeCompanies} active`}
          color="bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400"
        />
        <StatCard
          icon={Users}
          label="Active Users"
          value={stats.activeUsers}
          subtitle={`${stats.totalPlatformUsers} total`}
          color="bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400"
        />
        <StatCard
          icon={UserPlus}
          label="New Companies (30d)"
          value={stats.newCompanies}
          color="bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400"
        />
        <StatCard
          icon={TrendingUp}
          label="New Users (30d)"
          value={stats.newUsers}
          color="bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400"
        />
        <StatCard
          icon={FileText}
          label="Pending Invoices"
          value={stats.pendingInvoices}
          color="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
        />
        <StatCard
          icon={DollarSign}
          label="Overdue Invoices"
          value={stats.overdueInvoices}
          color="bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card data-testid="module-status-card">
          <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
            <CardTitle className="text-base font-semibold">Module Health Status</CardTitle>
            <Server className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {stats.moduleStatus.map((mod) => (
                <div
                  key={mod.name}
                  className="flex items-center justify-between gap-2 py-2 border-b last:border-b-0"
                  data-testid={`module-row-${mod.name.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  <div className="flex items-center gap-2">
                    {getModuleStatusIcon(mod.status)}
                    <span className="text-sm font-medium">{mod.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {mod.latency !== undefined && (
                      <span className="text-xs text-muted-foreground">{mod.latency}ms</span>
                    )}
                    {getModuleStatusBadge(mod.status)}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card data-testid="revenue-stats-card">
          <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
            <CardTitle className="text-base font-semibold">Revenue & Credits</CardTitle>
            <DollarSign className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 py-2 border-b">
                <span className="text-sm text-muted-foreground">Total Revenue</span>
                <span className="text-lg font-bold" data-testid="stat-total-revenue">
                  ${stats.totalRevenue.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-2 border-b">
                <span className="text-sm text-muted-foreground">Total Employees</span>
                <span className="text-lg font-bold" data-testid="stat-total-employees">
                  {stats.totalEmployees}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-2 border-b">
                <span className="text-sm text-muted-foreground">Active Payment Methods</span>
                <span className="text-lg font-bold" data-testid="stat-active-payment-methods">
                  {stats.activePaymentMethods}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-2">
                <span className="text-sm text-muted-foreground">Negative Credits Companies</span>
                <Badge variant="destructive" data-testid="stat-negative-credits">{stats.negativeCreditsCompanies}</Badge>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <WorldHeatMap data={regionData} />

      <Card data-testid="region-distribution-card">
        <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
          <CardTitle className="text-base font-semibold">Region Distribution</CardTitle>
          <Globe className="w-4 h-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {regionData.map((region) => (
              <div key={region.countryCode} className="space-y-1" data-testid={`region-bar-${region.countryCode}`}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{region.country}</span>
                  <span className="text-muted-foreground">{region.companies} companies</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${(region.companies / maxCompanies) * 100}%` }}
                  />
                </div>
              </div>
            ))}
            {regionData.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No region data available</p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card data-testid="alerts-card">
        <CardHeader className="flex flex-row items-center justify-between gap-1 space-y-0 pb-2">
          <CardTitle className="text-base font-semibold">
            Platform Alerts
            {unresolvedAlerts.length > 0 && (
              <Badge variant="destructive" className="ml-2" data-testid="badge-unresolved-count">{unresolvedAlerts.length}</Badge>
            )}
          </CardTitle>
          <AlertTriangle className="w-4 h-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          {alertsLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : unresolvedAlerts.length === 0 ? (
            <div className="text-center py-8">
              <Shield className="w-10 h-10 mx-auto text-emerald-500 mb-2" />
              <p className="text-sm text-muted-foreground" data-testid="text-no-alerts">No unresolved alerts</p>
            </div>
          ) : (
            <div className="space-y-3">
              {unresolvedAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-md border"
                  data-testid={`alert-row-${alert.id}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-sm font-medium" data-testid={`alert-title-${alert.id}`}>{alert.title}</span>
                      {getSeverityBadge(alert.severity)}
                      {alert.module && <Badge variant="outline" data-testid={`alert-module-${alert.id}`}>{alert.module}</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground" data-testid={`alert-message-${alert.id}`}>{alert.message}</p>
                    <div className="flex items-center gap-2 flex-wrap mt-1.5 text-xs text-muted-foreground/70">
                      <Clock className="w-3 h-3" />
                      <span>{new Date(alert.createdAt).toLocaleString()}</span>
                      {alert.region && <span>Region: {alert.region}</span>}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => resolveAlertMutation.mutate(alert.id)}
                    disabled={resolveAlertMutation.isPending}
                    data-testid={`button-resolve-${alert.id}`}
                  >
                    Resolve
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}