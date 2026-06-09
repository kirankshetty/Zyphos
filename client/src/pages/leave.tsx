import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { LeaveRequest, Employee } from "@shared/schema";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import {
  CalendarDays, Check, X, Clock, CalendarCheck, CalendarX, CalendarMinus
} from "lucide-react";

export default function LeavePage() {
  const { toast } = useToast();

  const { data: requests = [], isLoading: loadingRequests } = useQuery<LeaveRequest[]>({
    queryKey: ["/api/leave-requests"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await apiRequest("PATCH", `/api/leave-requests/${id}/status`, { status });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/leave-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
      toast({ title: "Leave request updated" });
    },
  });

  const getEmployeeName = (id: string) => {
    const emp = employees.find(e => e.id === id);
    return emp ? `${emp.firstName} ${emp.lastName}` : "Unknown";
  };

  const getEmployeeInfo = (id: string) => {
    return employees.find(e => e.id === id);
  };

  const pending = requests.filter(r => r.status === "pending");
  const approved = requests.filter(r => r.status === "approved");
  const rejected = requests.filter(r => r.status === "rejected");

  const leaveTypeIcon = (type: string) => {
    if (type === "sick") return CalendarX;
    if (type === "earned") return CalendarCheck;
    return CalendarMinus;
  };

  if (loadingRequests) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-16" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="leave-page">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="text-leave-title">Leave Management</h1>
        <p className="text-muted-foreground text-sm mt-1">Manage employee leave requests and approvals</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-emerald-500/10 flex items-center justify-center">
              <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{approved.length}</p>
              <p className="text-sm text-muted-foreground">Approved</p>
            </div>
          </CardContent>
        </Card>
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-rose-500/10 flex items-center justify-center">
              <X className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{rejected.length}</p>
              <p className="text-sm text-muted-foreground">Rejected</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {pending.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="font-semibold text-sm">Pending Approvals</h3>
              <Badge variant="secondary">{pending.length}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {pending.map(req => {
              const emp = getEmployeeInfo(req.employeeId);
              const LeaveIcon = leaveTypeIcon(req.leaveType);
              return (
                <div key={req.id} className="flex items-center justify-between gap-3 p-3 rounded-md bg-muted/30" data-testid={`leave-request-${req.id}`}>
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="w-9 h-9 rounded-md bg-amber-500/10 flex items-center justify-center flex-shrink-0">
                      <LeaveIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{getEmployeeName(req.employeeId)}</p>
                      <p className="text-xs text-muted-foreground">
                        <span className="capitalize">{req.leaveType}</span> &middot; {req.startDate} to {req.endDate}
                      </p>
                      {req.reason && <p className="text-xs text-muted-foreground/70 truncate mt-0.5">{req.reason}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Button
                      size="sm"
                      variant="default"
                      onClick={() => statusMutation.mutate({ id: req.id, status: "approved" })}
                      disabled={statusMutation.isPending}
                      data-testid={`button-approve-${req.id}`}
                    >
                      <Check className="w-3.5 h-3.5 mr-1" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => statusMutation.mutate({ id: req.id, status: "rejected" })}
                      disabled={statusMutation.isPending}
                      data-testid={`button-reject-${req.id}`}
                    >
                      <X className="w-3.5 h-3.5 mr-1" /> Reject
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-muted-foreground" />
            <h3 className="font-semibold text-sm">All Leave Requests</h3>
          </div>
        </CardHeader>
        <CardContent>
          {requests.length === 0 ? (
            <div className="py-12 text-center">
              <CalendarDays className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
              <h3 className="font-medium">No leave requests</h3>
              <p className="text-sm text-muted-foreground mt-1">Leave requests will appear here</p>
            </div>
          ) : (
            <div className="space-y-2">
              {requests.map(req => {
                const LeaveIcon = leaveTypeIcon(req.leaveType);
                return (
                  <div key={req.id} className="flex items-center justify-between gap-3 py-3 border-b last:border-0">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="w-8 h-8 rounded-md bg-muted flex items-center justify-center flex-shrink-0">
                        <LeaveIcon className="w-4 h-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{getEmployeeName(req.employeeId)}</p>
                        <p className="text-xs text-muted-foreground capitalize">{req.leaveType} &middot; {req.startDate} to {req.endDate}</p>
                      </div>
                    </div>
                    <Badge variant={req.status === "approved" ? "default" : req.status === "rejected" ? "destructive" : "secondary"}>
                      {req.status}
                    </Badge>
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
