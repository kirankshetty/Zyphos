import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { BarChart3, Users, UserCheck, Workflow, Bot, HardDrive, DollarSign } from "lucide-react";

interface UsageStats {
  activeUsers: number;
  employees: number;
  activeWorkflows: number;
  aiAgents: number;
  dailyCosts: {
    platformBaseFee: number;
    perActiveUser: number;
    perEmployee: number;
    perActiveWorkflow: number;
    perAiAgent: number;
    storageBase: number;
  };
  estimatedDailyCost: number;
  monthlyUsageTotal: number;
  dailyDeductions: Array<{
    date: string;
    amount: string;
    description: string;
  }>;
}

export default function BillingUsageDetailsPage() {
  const { data, isLoading } = useQuery<UsageStats>({
    queryKey: ["/api/usage-stats"],
  });

  const costItems = data
    ? [
        {
          label: "Platform Base Fee",
          icon: DollarSign,
          quantity: 1,
          unitCost: data.dailyCosts.platformBaseFee,
          total: data.dailyCosts.platformBaseFee,
        },
        {
          label: "Active Users",
          icon: UserCheck,
          quantity: data.activeUsers,
          unitCost: data.dailyCosts.perActiveUser,
          total: data.activeUsers * data.dailyCosts.perActiveUser,
        },
        {
          label: "Employees",
          icon: Users,
          quantity: data.employees,
          unitCost: data.dailyCosts.perEmployee,
          total: data.employees * data.dailyCosts.perEmployee,
        },
        {
          label: "Active Workflows",
          icon: Workflow,
          quantity: data.activeWorkflows,
          unitCost: data.dailyCosts.perActiveWorkflow,
          total: data.activeWorkflows * data.dailyCosts.perActiveWorkflow,
        },
        {
          label: "AI Agents",
          icon: Bot,
          quantity: data.aiAgents,
          unitCost: data.dailyCosts.perAiAgent,
          total: data.aiAgents * data.dailyCosts.perAiAgent,
        },
        {
          label: "Storage",
          icon: HardDrive,
          quantity: 1,
          unitCost: data.dailyCosts.storageBase,
          total: data.dailyCosts.storageBase,
        },
      ]
    : [];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Usage Details</h1>
        <p className="text-muted-foreground mt-1">Monitor your platform usage and daily consumption metrics</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-6 text-center">
            <UserCheck className="w-5 h-5 mx-auto text-blue-500 mb-1" />
            <p className="text-sm text-muted-foreground">Active Users</p>
            {isLoading ? (
              <Skeleton className="h-9 w-16 mx-auto mt-1" />
            ) : (
              <p className="text-3xl font-bold mt-1" data-testid="text-active-users">{data?.activeUsers || 0}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <Users className="w-5 h-5 mx-auto text-indigo-500 mb-1" />
            <p className="text-sm text-muted-foreground">Employees</p>
            {isLoading ? (
              <Skeleton className="h-9 w-16 mx-auto mt-1" />
            ) : (
              <p className="text-3xl font-bold mt-1" data-testid="text-employees">{data?.employees || 0}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <DollarSign className="w-5 h-5 mx-auto text-green-500 mb-1" />
            <p className="text-sm text-muted-foreground">Est. Daily Cost</p>
            {isLoading ? (
              <Skeleton className="h-9 w-20 mx-auto mt-1" />
            ) : (
              <p className="text-3xl font-bold mt-1 text-orange-600" data-testid="text-daily-cost">
                ${data?.estimatedDailyCost?.toFixed(2) || "0.00"}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <BarChart3 className="w-5 h-5 mx-auto text-purple-500 mb-1" />
            <p className="text-sm text-muted-foreground">This Month</p>
            {isLoading ? (
              <Skeleton className="h-9 w-20 mx-auto mt-1" />
            ) : (
              <p className="text-3xl font-bold mt-1 text-red-600" data-testid="text-monthly-total">
                ${data?.monthlyUsageTotal?.toFixed(2) || "0.00"}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            Daily Cost Breakdown
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Resource</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">Unit Cost / Day</TableHead>
                  <TableHead className="text-right">Daily Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {costItems.map((item) => (
                  <TableRow key={item.label} data-testid={`row-cost-${item.label.toLowerCase().replace(/\s+/g, "-")}`}>
                    <TableCell className="font-medium flex items-center gap-2">
                      <item.icon className="w-4 h-4 text-muted-foreground" />
                      {item.label}
                    </TableCell>
                    <TableCell className="text-right">{item.quantity}</TableCell>
                    <TableCell className="text-right">${item.unitCost.toFixed(2)}</TableCell>
                    <TableCell className="text-right font-semibold">${item.total.toFixed(2)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="border-t-2 font-bold">
                  <TableCell colSpan={3} className="text-right">Estimated Daily Total</TableCell>
                  <TableCell className="text-right text-orange-600" data-testid="text-breakdown-total">
                    ${data?.estimatedDailyCost?.toFixed(2) || "0.00"}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="w-5 h-5" />
            Daily Deduction History
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : !data?.dailyDeductions?.length ? (
            <div className="rounded-lg border p-12 text-center">
              <BarChart3 className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground" data-testid="text-no-usage-data">
                No daily deductions recorded yet
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.dailyDeductions.map((d) => (
                  <TableRow key={d.date} data-testid={`row-deduction-${d.date}`}>
                    <TableCell className="font-medium">{d.date}</TableCell>
                    <TableCell className="text-sm text-muted-foreground max-w-md truncate">{d.description}</TableCell>
                    <TableCell className="text-right font-semibold text-orange-600">
                      -${Math.abs(parseFloat(d.amount)).toFixed(2)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}