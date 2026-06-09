import { useQuery } from "@tanstack/react-query";
import type { PayrollRecord, Employee } from "@shared/schema";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DollarSign, TrendingUp, Clock, CheckCircle2
} from "lucide-react";

export default function PayrollPage() {
  const { data: records = [], isLoading } = useQuery<PayrollRecord[]>({
    queryKey: ["/api/payroll"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const getEmployee = (id: string) => employees.find(e => e.id === id);

  const totalNet = records.reduce((s, r) => s + parseFloat(r.netSalary || "0"), 0);
  const totalDeductions = records.reduce((s, r) => s + parseFloat(r.deductions || "0"), 0);
  const paid = records.filter(r => r.status === "paid");
  const pending = records.filter(r => r.status === "pending");

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-16" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="payroll-page">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="text-payroll-title">Payroll</h1>
        <p className="text-muted-foreground text-sm mt-1">Manage salary disbursements and compensation</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center">
              <DollarSign className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-2xl font-bold">${(totalNet / 1000).toFixed(0)}K</p>
              <p className="text-sm text-muted-foreground">Total Payout</p>
            </div>
          </CardContent>
        </Card>
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-rose-500/10 flex items-center justify-center">
              <TrendingUp className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">${(totalDeductions / 1000).toFixed(0)}K</p>
              <p className="text-sm text-muted-foreground">Deductions</p>
            </div>
          </CardContent>
        </Card>
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-emerald-500/10 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{paid.length}</p>
              <p className="text-sm text-muted-foreground">Processed</p>
            </div>
          </CardContent>
        </Card>
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-amber-500/10 flex items-center justify-center">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{pending.length}</p>
              <p className="text-sm text-muted-foreground">Pending</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-muted-foreground" />
            <h3 className="font-semibold text-sm">Payroll Records</h3>
            <Badge variant="secondary">{records.length} entries</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {records.length === 0 ? (
            <div className="py-12 text-center">
              <DollarSign className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
              <h3 className="font-medium">No payroll records</h3>
              <p className="text-sm text-muted-foreground mt-1">Payroll data will appear here once processed</p>
            </div>
          ) : (
            <div className="space-y-2">
              {records.map(rec => {
                const emp = getEmployee(rec.employeeId);
                return (
                  <div key={rec.id} className="flex items-center justify-between gap-3 p-3 rounded-md bg-muted/30" data-testid={`payroll-${rec.id}`}>
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <Avatar className="w-9 h-9">
                        <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                          {emp ? `${emp.firstName[0]}${emp.lastName[0]}` : "??"}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {emp ? `${emp.firstName} ${emp.lastName}` : "Unknown"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {rec.month} {rec.year} &middot; {emp?.department}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 flex-shrink-0">
                      <div className="text-right hidden sm:block">
                        <p className="text-sm font-semibold">${Number(rec.netSalary).toLocaleString()}</p>
                        <p className="text-xs text-muted-foreground">
                          Base: ${Number(rec.basicSalary).toLocaleString()}
                          {Number(rec.bonus) > 0 && ` + $${Number(rec.bonus).toLocaleString()} bonus`}
                        </p>
                      </div>
                      <Badge variant={rec.status === "paid" ? "default" : "secondary"}>
                        {rec.status}
                      </Badge>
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
