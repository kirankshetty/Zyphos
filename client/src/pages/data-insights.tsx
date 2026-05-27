import { LineChart, TrendingUp, BarChart2, PieChart, Filter, Download } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default function DataInsightsPage() {
  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Data Insights</h1>
          <p className="text-muted-foreground mt-1">
            AI-powered analytics and visualizations from your connected data repositories.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" data-testid="button-filter-insights">
            <Filter className="w-4 h-4 mr-2" />
            Filter
          </Button>
          <Button variant="outline" size="sm" data-testid="button-export-insights">
            <Download className="w-4 h-4 mr-2" />
            Export
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Connected Repositories</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">—</div>
            <p className="text-xs text-muted-foreground mt-1">No repositories connected yet</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Active Data Lakes</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">—</div>
            <p className="text-xs text-muted-foreground mt-1">No data lakes configured</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Last Sync</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">—</div>
            <p className="text-xs text-muted-foreground mt-1">No syncs run yet</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-dashed">
        <CardContent className="py-16 flex flex-col items-center justify-center gap-4 text-center">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center">
            <LineChart className="w-8 h-8 text-muted-foreground" />
          </div>
          <div>
            <h3 className="font-semibold text-lg">No insights available yet</h3>
            <p className="text-muted-foreground text-sm mt-1 max-w-md">
              Connect a data source in <strong>Data Repositories</strong>, run an AI schema scan, build a data lake, and configure a sync schedule. Insights will appear here automatically.
            </p>
          </div>
          <div className="flex items-center gap-3 mt-2">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <BarChart2 className="w-3.5 h-3.5" />
              <span>Trend analysis</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <PieChart className="w-3.5 h-3.5" />
              <span>Distribution charts</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>KPI tracking</span>
            </div>
          </div>
          <Badge variant="outline" className="mt-2">Coming soon: AI-generated dashboards</Badge>
        </CardContent>
      </Card>
    </div>
  );
}
