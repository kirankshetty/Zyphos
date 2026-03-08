import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BarChart3 } from "lucide-react";

export default function BillingUsageDetailsPage() {
  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Usage Details</h1>
        <p className="text-muted-foreground mt-1">Monitor your platform usage and consumption metrics</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-sm text-muted-foreground">Active Users</p>
            <p className="text-3xl font-bold mt-1" data-testid="text-active-users">0</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-sm text-muted-foreground">API Calls (This Month)</p>
            <p className="text-3xl font-bold mt-1" data-testid="text-api-calls">0</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-sm text-muted-foreground">Storage Used</p>
            <p className="text-3xl font-bold mt-1" data-testid="text-storage-used">0 MB</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            Usage Breakdown
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border p-12 text-center">
            <BarChart3 className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground" data-testid="text-no-usage-data">
              No usage data available for the current billing period
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}