import { useQuery } from "@tanstack/react-query";
import type { Attendance, Employee } from "@shared/schema";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Clock, MapPin, UserCheck, UserX, Timer, CheckCircle2
} from "lucide-react";

export default function AttendancePage() {
  const { data: records = [], isLoading: loadingRecords } = useQuery<Attendance[]>({
    queryKey: ["/api/attendance"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: employees = [] } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const getEmployee = (id: string) => employees.find(e => e.id === id);

  const present = records.filter(r => r.status === "present");
  const absent = records.filter(r => r.status === "absent");
  const late = records.filter(r => r.status === "late");

  if (loadingRecords) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-16" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="attendance-page">
      <div>
        <h1 className="text-2xl font-bold tracking-tight" data-testid="text-attendance-title">Attendance</h1>
        <p className="text-muted-foreground text-sm mt-1">Today's attendance overview</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-emerald-500/10 flex items-center justify-center">
              <UserCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <p className="text-2xl font-bold" data-testid="stat-present">{present.length}</p>
              <p className="text-sm text-muted-foreground">Present</p>
            </div>
          </CardContent>
        </Card>
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-rose-500/10 flex items-center justify-center">
              <UserX className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <p className="text-2xl font-bold" data-testid="stat-absent">{absent.length}</p>
              <p className="text-sm text-muted-foreground">Absent</p>
            </div>
          </CardContent>
        </Card>
        <Card className="hover-elevate">
          <CardContent className="pt-5 pb-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-md bg-amber-500/10 flex items-center justify-center">
              <Timer className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <p className="text-2xl font-bold" data-testid="stat-late">{late.length}</p>
              <p className="text-sm text-muted-foreground">Late</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted-foreground" />
            <h3 className="font-semibold text-sm">Attendance Records</h3>
            <Badge variant="secondary">{records.length} entries</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {records.length === 0 ? (
            <div className="py-12 text-center">
              <Clock className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
              <h3 className="font-medium">No records today</h3>
              <p className="text-sm text-muted-foreground mt-1">Attendance records will appear here</p>
            </div>
          ) : (
            <div className="space-y-2">
              {records.map(rec => {
                const emp = getEmployee(rec.employeeId);
                return (
                  <div key={rec.id} className="flex items-center justify-between gap-3 p-3 rounded-md bg-muted/30" data-testid={`attendance-${rec.id}`}>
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
                        <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
                          {rec.checkIn && (
                            <span className="flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                              In: {rec.checkIn}
                            </span>
                          )}
                          {rec.checkOut && (
                            <span className="flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-blue-500" />
                              Out: {rec.checkOut}
                            </span>
                          )}
                          {rec.hoursWorked && (
                            <span>{rec.hoursWorked}h</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      {rec.location && (
                        <span className="hidden sm:flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="w-3 h-3" />
                          {rec.location}
                        </span>
                      )}
                      <Badge variant={rec.status === "present" ? "default" : rec.status === "absent" ? "destructive" : "secondary"}>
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
