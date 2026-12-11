import { useState, useRef, useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { AppFrame } from "@/components/app-frame";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { CustomPage } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Loader2, PieChart, AlertCircle, Layout, FormInput, Table,
  Type, MousePointerClick, CheckCircle2, XCircle, Upload, FileSpreadsheet, Bot, Sparkles, Save, Trash2,
  Brain, TrendingUp, Users, MapPin, Briefcase, ChevronLeft, ChevronRight, CalendarDays,
  UserCheck, UserX, Timer, Clock, Cable, PlayCircle,
} from "lucide-react";
import { EditableSectionTable } from "@/components/editable-section-table";

// ── Monthly Attendance Modal ──────────────────────────────────────────────────
function MonthlyAttendanceModal({ employeeId, employeeName, initialMonth, open, onClose }: {
  employeeId: string;
  employeeName: string;
  initialMonth: Date;
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [modalMonth, setModalMonth] = useState<Date>(initialMonth);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const { data: allAttendance = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/attendance"],
    enabled: open,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  // Reset state when a different employee's modal opens
  useEffect(() => {
    if (open) { setChanges({}); setModalMonth(initialMonth); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, employeeId]);

  const empRecords = allAttendance.filter((a: any) => a.employeeId === employeeId);
  const normalizeDate = (d: string) => (d ? String(d).slice(0, 10) : d);
  const attendanceMap = new Map(empRecords.map((a: any) => [normalizeDate(a.date), a]));

  const year = modalMonth.getFullYear();
  const month = modalMonth.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDow = new Date(year, month, 1).getDay();
  const startOffset = firstDow === 0 ? 6 : firstDow - 1;

  const allDays: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) allDays.push(null);
  for (let d = 1; d <= daysInMonth; d++) allDays.push(d);

  const dateStr = (d: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

  const getStatus = (d: number): string | null => changes[dateStr(d)] ?? attendanceMap.get(dateStr(d))?.status ?? null;
  const isWeekend = (d: number) => { const dow = new Date(year, month, d).getDay(); return dow === 0 || dow === 6; };

  const toggleDay = (d: number) => {
    if (isWeekend(d)) return;
    const cur = getStatus(d) ?? "absent";
    setChanges(prev => ({ ...prev, [dateStr(d)]: cur === "present" ? "absent" : "present" }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      for (const [ds, status] of Object.entries(changes)) {
        const existing = attendanceMap.get(ds);
        if (existing) {
          await apiRequest("PATCH", `/api/attendance/${existing.id}`, { status });
        } else {
          await apiRequest("POST", "/api/attendance", { employeeId, date: ds, status });
        }
      }
      await refetch();
      setChanges({});
      toast({ title: "Attendance saved" });
    } catch {
      toast({ title: "Failed to save", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-indigo-500" />
            Monthly Attendance — {employeeName}
          </DialogTitle>
        </DialogHeader>

        <div className="flex items-center justify-between mb-1">
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-full"
            onClick={() => setModalMonth(new Date(year, month - 1, 1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-medium">
            {modalMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
          </span>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-full"
            onClick={() => setModalMonth(new Date(year, month + 1, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d => (
            <div key={d} className="text-[11px] font-medium text-muted-foreground py-1">{d}</div>
          ))}
          {allDays.map((day, i) => {
            if (!day) return <div key={`e-${i}`} />;
            const status = getStatus(day);
            const weekend = isWeekend(day);
            const changed = changes[dateStr(day)] !== undefined;
            return (
              <div key={day} onClick={() => toggleDay(day)}
                className={[
                  "rounded py-1.5 text-xs select-none transition-colors",
                  weekend ? "text-muted-foreground/50 cursor-default" :
                  status === "present" ? "bg-green-100 text-green-700 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-300 cursor-pointer" :
                  status === "absent"  ? "bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-300 cursor-pointer" :
                  "hover:bg-muted/40 cursor-pointer",
                  changed ? "ring-1 ring-blue-400 ring-offset-1" : "",
                ].join(" ")}
              >
                {day}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-4 text-xs text-muted-foreground mt-1">
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-green-200 dark:bg-green-900 inline-block" />Present</span>
          <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-200 dark:bg-red-900 inline-block" />Absent</span>
          <span className="flex items-center gap-1.5 ml-auto text-[11px]">{Object.keys(changes).length} change{Object.keys(changes).length !== 1 ? "s" : ""}</span>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
          <Button size="sm" onClick={handleSave} disabled={saving || Object.keys(changes).length === 0}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const colorMap: Record<string, string> = {
  blue: "bg-blue-50 dark:bg-blue-950/30",
  green: "bg-green-50 dark:bg-green-950/30",
  amber: "bg-amber-50 dark:bg-amber-950/30",
  red: "bg-red-50 dark:bg-red-950/30",
  purple: "bg-purple-50 dark:bg-purple-950/30",
  indigo: "bg-indigo-50 dark:bg-indigo-950/30",
  emerald: "bg-emerald-50 dark:bg-emerald-950/30",
  orange: "bg-orange-50 dark:bg-orange-950/30",
  cyan: "bg-cyan-50 dark:bg-cyan-950/30",
  pink: "bg-pink-50 dark:bg-pink-950/30",
};

function SectionIcon({ type }: { type: string }) {
  switch (type) {
    case "form": return <FormInput className="h-3.5 w-3.5" />;
    case "table": return <Table className="h-3.5 w-3.5" />;
    case "cards": case "stats": return <Layout className="h-3.5 w-3.5" />;
    case "chart": return <PieChart className="h-3.5 w-3.5" />;
    case "text": return <Type className="h-3.5 w-3.5" />;
    case "actions": return <MousePointerClick className="h-3.5 w-3.5" />;
    default: return <Layout className="h-3.5 w-3.5" />;
  }
}

// Maps section field IDs → actual employee record keys (+ optional render hint)
const FIELD_ID_TO_EMP_KEY: Record<string, { empKey: string; render?: "fullName" | "status" | "date" }> = {
  employeeCode:   { empKey: "employeeId" },
  employeeId:     { empKey: "employeeId" },
  employeeName:   { empKey: "firstName", render: "fullName" },
  firstName:      { empKey: "firstName" },
  lastName:       { empKey: "lastName" },
  email:          { empKey: "email" },
  department:     { empKey: "department" },
  designation:    { empKey: "designation" },
  status:         { empKey: "status", render: "status" },
  doj:            { empKey: "joinDate", render: "date" },
  joinDate:       { empKey: "joinDate", render: "date" },
  dateOfJoining:  { empKey: "joinDate", render: "date" },
  location:       { empKey: "location" },
  mobileNumber:   { empKey: "phone" },
  mobile:         { empKey: "phone" },
  phone:          { empKey: "phone" },
  grade:          { empKey: "grade" },
  manager:        { empKey: "manager" },
  employeeType:   { empKey: "employeeType" },
};

function EmployeeDataTable({
  filterValues,
  sectionFields,
}: {
  filterValues: Record<string, string>;
  sectionFields?: { id: string; label: string }[];
}) {
  const { data: employees = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/employees"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const filtered = employees.filter(emp => {
    const codeVal = filterValues["employeeCode"] || filterValues["employee-code-filter"] || filterValues.employee_code || "";
    if (codeVal && !emp.employeeId?.toLowerCase().includes(codeVal.toLowerCase())) return false;
    const nameVal = filterValues["employeeName"] || filterValues["employee-name-filter"] || filterValues.employee_name || "";
    if (nameVal) {
      const name = `${emp.firstName} ${emp.lastName}`.toLowerCase();
      if (!name.includes(nameVal.toLowerCase())) return false;
    }
    const designationVal = filterValues["designation"] || filterValues["designation-filter"] || "";
    if (designationVal && designationVal !== "all" && emp.designation !== designationVal) return false;
    const deptVal = filterValues["department"] || filterValues["department-filter"] || "";
    if (deptVal && deptVal !== "all" && emp.department !== deptVal) return false;
    const statusVal = filterValues["status"] || filterValues["status-filter"] || filterValues.status || "";
    if (statusVal && statusVal !== "all" && emp.status !== statusVal) return false;
    const locationVal = filterValues["location"] || filterValues["location-filter"] || filterValues.location || "";
    if (locationVal && locationVal !== "all" && emp.location !== locationVal) return false;
    return true;
  });

  // Build column list from section fields (if provided) or fall back to sensible defaults
  const columns: { fieldId: string; empKey: string; label: string; render?: "fullName" | "status" | "date" }[] =
    sectionFields && sectionFields.length > 0
      ? sectionFields
          .filter(f => FIELD_ID_TO_EMP_KEY[f.id])
          .map(f => ({ fieldId: f.id, label: f.label, ...FIELD_ID_TO_EMP_KEY[f.id] }))
      : [
          { fieldId: "employeeId", empKey: "employeeId", label: "Employee ID" },
          { fieldId: "employeeName", empKey: "firstName", label: "Name", render: "fullName" },
          { fieldId: "designation", empKey: "designation", label: "Designation" },
          { fieldId: "status", empKey: "status", label: "Status", render: "status" },
        ];

  const renderCell = (emp: any, col: typeof columns[0]) => {
    if (col.render === "fullName") return `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "—";
    if (col.render === "status") return (
      <Badge variant={emp.status === "active" ? "default" : "secondary"} className="text-[10px]">
        {emp[col.empKey] || "—"}
      </Badge>
    );
    if (col.render === "date") {
      const val = emp[col.empKey];
      return val ? new Date(val).toLocaleDateString() : "—";
    }
    return emp[col.empKey] || "—";
  };

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}
      </div>
    );
  }

  if (filtered.length === 0) {
    return (
      <div className="text-center py-10 text-muted-foreground text-sm">
        {employees.length === 0
          ? "No employees found. Import an employee spreadsheet to get started."
          : "No employees match the current filters."}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b bg-muted/30">
            {columns.map(col => (
              <th key={col.fieldId} className="text-left px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.map((emp: any, idx: number) => (
            <tr key={emp.id} className={idx % 2 === 0 ? "bg-background" : "bg-muted/10"}>
              {columns.map(col => (
                <td key={col.fieldId} className="px-3 py-2 border-b border-muted/30 whitespace-nowrap">
                  {renderCell(emp, col)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground mt-2 px-1">
        Showing {filtered.length} of {employees.length} employee{employees.length !== 1 ? "s" : ""}
      </p>
    </div>
  );
}

const SYSTEM_FIELD_OPTIONS = [
  { value: "__skip__", label: "— Skip this field —" },
  // Core identity
  { value: "employeeCode", label: "Employee Code / ID" },
  { value: "firstName", label: "First Name" },
  { value: "lastName", label: "Last Name" },
  { value: "fullName", label: "Full Name" },
  { value: "email", label: "Email Address" },
  { value: "phone", label: "Phone / Mobile" },
  { value: "gender", label: "Gender" },
  { value: "dateOfBirth", label: "Date of Birth" },
  { value: "fatherName", label: "Father's Name" },
  { value: "bloodGroup", label: "Blood Group" },
  { value: "nationality", label: "Nationality" },
  // Employment
  { value: "department", label: "Department" },
  { value: "designation", label: "Designation / Job Title" },
  { value: "grade", label: "Grade" },
  { value: "joinDate", label: "Date of Joining" },
  { value: "location", label: "Location / Office" },
  { value: "manager", label: "Manager / Reporting To" },
  { value: "employeeType", label: "Employee Type" },
  { value: "costCenter", label: "Cost Center" },
  { value: "probationEndDate", label: "Probation End Date" },
  // Address
  { value: "presentAddress", label: "Present Address" },
  { value: "permanentAddress", label: "Permanent Address" },
  { value: "cityState", label: "City / State" },
  // Statutory
  { value: "pan", label: "PAN Number" },
  { value: "aadhaar", label: "Aadhaar Number" },
  { value: "uan", label: "UAN (Universal Account Number)" },
  // Bank details
  { value: "accountHolderName", label: "Account Holder Name" },
  { value: "bankName", label: "Bank Name" },
  { value: "bankAccount", label: "Bank Account Number" },
  { value: "ifscCode", label: "IFSC Code" },
  // Salary
  { value: "ctc", label: "CTC / Annual Salary" },
  { value: "basicSalary", label: "Basic Salary" },
];

function FieldMappingTable({
  rows,
  onSaveToDb,
  onConfirm,
  confirmDisabled,
}: {
  rows: Record<string, any>[];
  onSaveToDb: (rows: Record<string, any>[]) => Promise<void>;
  onConfirm: () => void;
  confirmDisabled?: boolean;
}) {
  const { toast } = useToast();
  const [mapping, setMapping] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const row of rows) if (row.extractedField) m[row.extractedField] = row.systemFieldMapping || "";
    return m;
  });
  const [deletedFields, setDeletedFields] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const { data: payComponents = [] } = useQuery<string[]>({
    queryKey: ["/api/pay-components"],
  });

  useEffect(() => {
    const m: Record<string, string> = {};
    for (const row of rows) if (row.extractedField) m[row.extractedField] = row.systemFieldMapping || "";
    setMapping(m);
    setDeletedFields(new Set());
  }, [rows]);

  const visibleRows = rows.filter(r => !deletedFields.has(r.extractedField));
  const activeRows = () => visibleRows.map(r => ({ ...r, systemFieldMapping: mapping[r.extractedField] ?? r.systemFieldMapping ?? "" }));

  const handleDelete = (field: string) => {
    setDeletedFields(prev => new Set([...prev, field]));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const toSave = activeRows();
      await onSaveToDb(toSave);
      toast({ title: "Mapping saved", description: `${toSave.length} field mapping${toSave.length !== 1 ? "s" : ""} saved.` });
    } catch {
      toast({ title: "Failed to save mapping", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="text-center py-10 text-sm text-muted-foreground">
        No data available — import a file to see extracted fields here.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {deletedFields.size > 0 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
          <span>{deletedFields.size} field{deletedFields.size !== 1 ? "s" : ""} removed from mapping</span>
          <button
            className="text-primary hover:underline font-medium"
            onClick={() => setDeletedFields(new Set())}
            data-testid="button-undo-delete-all"
          >
            Undo all
          </button>
        </div>
      )}
      <div className="rounded-md border overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="text-left px-4 py-2.5 font-semibold text-xs text-muted-foreground uppercase tracking-wider w-[45%]">
                Extracted Field
              </th>
              <th className="text-left px-4 py-2.5 font-semibold text-xs text-muted-foreground uppercase tracking-wider w-[48%]">
                Map to System Field
              </th>
              <th className="px-2 py-2.5 w-[7%]" />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, idx) => (
              <tr key={row.extractedField || idx} className={`group ${idx % 2 === 0 ? "bg-background" : "bg-muted/10"}`}>
                <td className="px-4 py-2 border-b border-muted/20">
                  <code className="text-xs font-mono font-medium text-foreground bg-muted/40 px-1.5 py-0.5 rounded">
                    {row.extractedField || "—"}
                  </code>
                </td>
                <td className="px-2 py-1.5 border-b border-muted/20">
                  <Select
                    value={mapping[row.extractedField] || ""}
                    onValueChange={v => setMapping(prev => ({ ...prev, [row.extractedField]: v === "__none__" ? "" : v }))}
                  >
                    <SelectTrigger className="h-8 text-xs" data-testid={`select-system-field-${idx}`}>
                      <SelectValue placeholder="Select system field…" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__" className="text-xs text-muted-foreground">— Select system field —</SelectItem>
                      <SelectGroup>
                        <SelectLabel className="text-xs font-semibold text-muted-foreground px-2 py-1">HR System Fields</SelectLabel>
                        {SYSTEM_FIELD_OPTIONS.map(opt => (
                          <SelectItem key={opt.value} value={opt.value} className="text-xs">
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      {payComponents.length > 0 && (
                        <>
                          <SelectSeparator />
                          <SelectGroup>
                            <SelectLabel className="text-xs font-semibold text-muted-foreground px-2 py-1">Pay Components</SelectLabel>
                            {payComponents.map(name => (
                              <SelectItem key={`pay:${name}`} value={`pay:${name}`} className="text-xs">
                                {name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </td>
                <td className="px-2 py-1.5 border-b border-muted/20 text-center">
                  <button
                    onClick={() => handleDelete(row.extractedField)}
                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground/50 hover:text-destructive transition-colors"
                    title={`Remove "${row.extractedField}" from mapping`}
                    data-testid={`button-delete-field-${idx}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={3} className="text-center py-6 text-sm text-muted-foreground">
                  All fields removed.{" "}
                  <button className="text-primary hover:underline" onClick={() => setDeletedFields(new Set())}>
                    Restore all
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex gap-2 justify-end pt-1">
        <Button
          size="sm"
          variant="outline"
          onClick={handleSave}
          disabled={saving}
          className="gap-1.5"
          data-testid="button-save-mapping"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save Mapping
        </Button>
      </div>
    </div>
  );
}

interface ImportResult {
  created: number;
  failed: number;
  total: number;
  errors: string[];
  headerMapping?: Record<string, string | null>;
}

interface AgentModal {
  open: boolean;
  agentId: string;
  agentName: string;
  binding: any;
}

// previewPage: render this page definition instead of looking up a published page
// (used by the App Studio live preview for draft checkpoints).
// Pages Claude wrote as HTML in App Studio (content.kind "html") run in an AppFrame;
// everything else is the older block format below.
export default function PageRenderer({ slug, previewPage }: { slug: string; previewPage?: CustomPage }) {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { data: pages = [] } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages/published"],
    enabled: !previewPage,
  });
  const page = previewPage ?? pages.find(p => p.slug === slug);
  const html = page?.content as any;
  if (!previewPage && html?.kind === "html" && typeof html.document === "string") {
    const params = Object.fromEntries(new URLSearchParams(search));
    return (
      <div className="h-full w-full" data-testid="app-page">
        <AppFrame
          key={page!.id}
          appId={html.appId}
          env="live"
          document={html.document}
          params={params}
          title={page!.name}
          onNavigate={(key, p) => {
            const target = pages.find(x => (x.content as any)?.appId === html.appId && (x.content as any)?.pageKey === key);
            if (!target) return;
            const qs = new URLSearchParams(p).toString();
            setLocation(`/pages/${target.slug}${qs ? `?${qs}` : ""}`);
          }}
        />
      </div>
    );
  }
  return <BlocksPageRenderer slug={slug} previewPage={previewPage} />;
}

export function BlocksPageRenderer({ slug, previewPage }: { slug: string; previewPage?: CustomPage }) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [fileState, setFileState] = useState<Record<string, File | null>>({});
  const [imagePreviewUrls, setImagePreviewUrls] = useState<Record<string, string>>({});
  const imageInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importLoading, setImportLoading] = useState(false);

  // Form-search loading state (for non-employee-directory pages)
  const [formSearchLoading, setFormSearchLoading] = useState<string | null>(null); // holds sectionId being loaded

  // Persists the last successful agent output so "Download" buttons can reference previously extracted data
  const [lastAgentOutput, setLastAgentOutput] = useState<any>(null);

  // AI Insights modal
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [insightsData, setInsightsData] = useState<any>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);

  // Integration execution state
  const [integrationRunning, setIntegrationRunning] = useState(false);
  const [integrationResultOpen, setIntegrationResultOpen] = useState(false);
  const [integrationResult, setIntegrationResult] = useState<any>(null);
  const [integrationResultName, setIntegrationResultName] = useState("");

  // Video player state
  const [videoModal, setVideoModal] = useState<{ open: boolean; url: string; title: string }>({ open: false, url: "", title: "" });

  // Agent file-upload modal
  const [agentModal, setAgentModal] = useState<AgentModal>({ open: false, agentId: "", agentName: "", binding: null });
  const [agentFile, setAgentFile] = useState<File | null>(null);
  const [agentNotes, setAgentNotes] = useState("");
  const [agentRunning, setAgentRunning] = useState(false);
  const [agentOutput, setAgentOutput] = useState<{ response?: string; [k: string]: any } | null>(null);
  const agentFileInputRef = useRef<HTMLInputElement>(null);
  // Inline agent execution (bypasses modal when file already uploaded on the page)
  const [inlineAgentRunning, setInlineAgentRunning] = useState<string | null>(null);
  // Inline result card — shown when agent produces output but page has no output section
  const [inlineAgentResult, setInlineAgentResult] = useState<{ output: any; agentName: string } | null>(null);

  // Section data — AI-populated rows keyed by sectionId
  const [sectionData, setSectionData] = useState<Record<string, any[]>>({});
  const [populatingListing, setPopulatingListing] = useState(false);
  const [attendanceNavDate, setAttendanceNavDate] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [monthlyModal, setMonthlyModal] = useState<{ employeeId: string; employeeName: string } | null>(null);

  const isAttendancePage = slug === "employee-attendance";

  // Attendance stats + data for the attendance page
  const { data: allAttendanceRecords = [] } = useQuery<any[]>({
    queryKey: ["/api/attendance"],
    enabled: isAttendancePage,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });
  const { data: allEmployeesForAttendance = [] } = useQuery<any[]>({
    queryKey: ["/api/employees"],
    enabled: isAttendancePage,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: pages = [], isLoading: pagesLoading } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages/published"],
    enabled: !previewPage,
  });
  const isLoading = previewPage ? false : pagesLoading;

  const page = previewPage ?? pages.find(p => p.slug === slug);

  // Load persisted section data for this page
  const { data: pageSectionDataRows = [], refetch: refetchSectionData } = useQuery<any[]>({
    queryKey: ["/api/custom-pages", page?.id, "section-data"],
    queryFn: async () => {
      if (!page?.id) return [];
      const res = await fetch(`/api/custom-pages/${page.id}/section-data`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!page?.id,
  });

  // Merge DB section data into sectionData state; also hydrate formValues from saved __form_state__
  useEffect(() => {
    if (pageSectionDataRows.length > 0) {
      setSectionData(prev => {
        const merged: Record<string, any[]> = { ...prev };
        for (const row of pageSectionDataRows) {
          if (row.sectionId === "__form_state__") {
            // Restore form field values saved on last Submit
            if (Array.isArray(row.data) && row.data[0] && typeof row.data[0] === "object") {
              setFormValues(v => ({ ...row.data[0], ...v })); // don't overwrite in-progress edits
            }
          } else {
            merged[row.sectionId] = Array.isArray(row.data) ? row.data : [];
          }
        }
        return merged;
      });
    }
  }, [pageSectionDataRows]);

  // Pre-compute enriched attendance rows (used as fallback when no search results)
  const attendanceDefaultRows = useMemo(() => {
    if (!isAttendancePage || allAttendanceRecords.length === 0) return [];
    const empById = new Map(allEmployeesForAttendance.map((e: any) => [e.id, e]));
    const fmtDate = (v: string | null | undefined) => {
      if (!v) return "";
      const d = new Date(v);
      if (isNaN(d.getTime())) return v;
      return d.toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
    };
    return allAttendanceRecords.map((row: any) => {
      const rawPunch = String(row.date || "").slice(0, 10);
      const emp = empById.get(row.employeeId);
      if (emp) {
        return {
          ...row,
          employeeName: `${emp.firstName} ${emp.lastName}`,
          employeeCode: emp.employeeId,
          _rawDoj: emp.joinDate || "",
          doj: fmtDate(emp.joinDate),
          _rawPunchDate: rawPunch,
          punchDate: fmtDate(rawPunch),
          location: row.location || emp.location,
          shift: row.shift || "9:30-18:30",
          _employeeId: row.employeeId,
        };
      }
      return { ...row, _rawPunchDate: rawPunch, punchDate: fmtDate(rawPunch), _employeeId: row.employeeId };
    });
  }, [isAttendancePage, allAttendanceRecords, allEmployeesForAttendance]);

  const agentMutation = useMutation({
    mutationFn: async ({ binding, extraInput }: { binding: any; extraInput?: any }) => {
      const res = await apiRequest("POST", "/api/ai-execution-logs", {
        agentId: binding.targetType === "agent" ? binding.targetId : undefined,
        workflowId: binding.targetType === "workflow" ? binding.targetId : undefined,
        status: "running",
        input: {
          source: "page-event",
          elementId: binding.elementId,
          eventType: binding.eventType,
          ...extraInput,
        },
      });
      return res.json();
    },
  });

  const handleFieldChange = (fieldId: string, value: string) => {
    setFormValues(prev => ({ ...prev, [fieldId]: value }));
  };

  const handleFileChange = (fieldId: string, file: File | null) => {
    setFileState(prev => ({ ...prev, [fieldId]: file }));
    setImportResult(null);
    // Generate preview URL for image files
    if (file && file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      setImagePreviewUrls(prev => ({ ...prev, [fieldId]: url }));
    } else {
      setImagePreviewUrls(prev => { const n = { ...prev }; delete n[fieldId]; return n; });
    }
  };

  const hasFileField = (sections: any[]): boolean => {
    return sections.some(s =>
      s.type === "form" && s.fields?.some((f: any) => f.type === "file" || f.type === "drag-drop")
    );
  };

  const getUploadedFile = (): { fieldId: string; file: File } | null => {
    for (const [fieldId, file] of Object.entries(fileState)) {
      if (file) return { fieldId, file };
    }
    return null;
  };

  // Confirm parsed agent output → call ListingPagePopulator_Agent → save rows to listing section
  const confirmAndPopulateListing = async () => {
    if (!agentOutput || !page) return;
    const content = (page.content as any);
    const sections = content?.sections || [];
    const targetSection = sections.find((s: any) => s.type === "table" || s.type === "listing");
    if (!targetSection) {
      toast({ title: "No listing section found on this page to populate", variant: "destructive" });
      return;
    }
    setPopulatingListing(true);
    try {
      const res = await fetch(`/api/ai-agents/ListingPagePopulator_Agent/confirm-populate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          previousOutput: agentOutput,
          pageId: page.id,
          sectionId: targetSection.id,
          notes: agentNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to populate listing");
      const rows: any[] = data.rows || [];
      const newCount: number = data.newCount ?? rows.length;
      const existingCount: number = data.existingCount ?? 0;
      setSectionData(prev => ({ ...prev, [targetSection.id]: rows }));
      await refetchSectionData();
      const description = existingCount > 0
        ? `${newCount} new component${newCount !== 1 ? "s" : ""} added — ${rows.length} total`
        : undefined;
      toast({ title: `${newCount} pay component${newCount !== 1 ? "s" : ""} imported`, description });
      setAgentModal(m => ({ ...m, open: false }));
      setAgentOutput(null);
    } catch (err: any) {
      toast({ title: "Failed to populate listing", description: err.message, variant: "destructive" });
    } finally {
      setPopulatingListing(false);
    }
  };

  const clearSectionData = async (sectionId: string) => {
    if (!page) return;
    try {
      await fetch(`/api/custom-pages/${page.id}/section-data/${sectionId}`, { method: "DELETE", credentials: "include" });
      setSectionData(prev => { const n = { ...prev }; delete n[sectionId]; return n; });
      toast({ title: "Listing cleared" });
    } catch {
      toast({ title: "Failed to clear listing", variant: "destructive" });
    }
  };

  // Fetches API data for non-employee-directory pages when a form-section Search button is clicked.
  // Determines the target table section, maps the page slug to an API endpoint, fetches all records,
  // applies client-side filtering from the current formValues, and populates sectionData.
  const executeFormSearch = async (binding: any, pageSections: any[]) => {
    // Find the target table section: prefer binding.outputSectionId, else first non-special table section
    const targetSectionId = binding?.outputSectionId ||
      pageSections.find((s: any) =>
        s.type === "table" &&
        !["errorLogs", "error-log-section", "fieldMapping", "progressSection", "progress-section", "employeeListingSection", "employee-listing-section", "employee-list"].includes(s.id)
      )?.id;

    if (!targetSectionId) return;

    // Map page slug keywords → API endpoint
    const API_MAP: { keywords: string[]; api: string }[] = [
      { keywords: ["attendance"], api: "/api/attendance" },
      { keywords: ["leave"], api: "/api/leave-requests" },
      { keywords: ["payroll"], api: "/api/payroll" },
      { keywords: ["job", "recruitment", "hiring", "opening"], api: "/api/job-postings" },
      { keywords: ["announcement"], api: "/api/announcements" },
    ];
    const matched = API_MAP.find(entry => entry.keywords.some(k => slug.includes(k)));
    if (!matched) return;

    setFormSearchLoading(targetSectionId);
    try {
      const res = await fetch(matched.api, { credentials: "include" });
      if (!res.ok) return;
      let data: any[] = await res.json();

      // Always fetch employees to enrich rows with names/codes and enable name/code filtering
      let employeeList: any[] = [];
      try {
        const empRes = await fetch("/api/employees", { credentials: "include" });
        if (empRes.ok) employeeList = await empRes.json();
      } catch { /* ignore */ }

      // Build UUID→employee lookup
      const empById = new Map(employeeList.map((e: any) => [e.id, e]));

      // Helper: format ISO date string → DD/MM/YYYY for display
      const fmtDate = (v: string | null | undefined) => {
        if (!v) return "";
        const d = new Date(v);
        if (isNaN(d.getTime())) return v;
        return d.toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" });
      };

      // Enrich each row: replace raw employeeId UUID with human-readable name, code, doj.
      // Keep _rawPunchDate (ISO) for date-range filtering; punchDate is the formatted display value.
      data = data.map((row: any) => {
        const { date: rawDate, startDate: rawStartDate, ...restRow } = row;
        const rawPunch = rawDate || rawStartDate || "";
        const emp = empById.get(row.employeeId);
        if (emp) {
          return {
            ...restRow,
            employeeName: `${emp.firstName} ${emp.lastName}`,
            employeeCode: emp.employeeId,          // code like EMP001
            _rawDoj: emp.joinDate || "",           // raw ISO — for filtering only
            doj: fmtDate(emp.joinDate),            // formatted display
            _rawPunchDate: rawPunch,               // raw ISO — for date-range filtering
            punchDate: fmtDate(rawPunch),          // formatted display
            department: restRow.department || emp.department,
            location: restRow.location || emp.location,
          };
        }
        return { ...restRow, _rawPunchDate: rawPunch, punchDate: fmtDate(rawPunch) };
      });

      // Build a label/id-based field value lookup so we handle any field ID the AI generates
      const formSection = pageSections.find((s: any) => s.type === "form");
      const formFields: any[] = formSection?.fields || [];
      const norm = (s: string) => s.toLowerCase().replace(/[-_\s]/g, "");
      const getFieldValue = (...patterns: string[]): string => {
        const normPatterns = patterns.map(norm);
        for (const field of formFields) {
          const nId = norm(field.id || "");
          const nLabel = norm(field.label || "");
          if (normPatterns.some(p => nId.includes(p) || nLabel.includes(p))) {
            const val = formValues[field.id];
            if (val && val !== "all") return String(val);
          }
        }
        // Fallback: scan all formValues keys directly
        for (const [k, v] of Object.entries(formValues)) {
          const nk = norm(k);
          if (normPatterns.some(p => nk.includes(p)) && v && v !== "all") return String(v);
        }
        return "";
      };

      const nameFilter = getFieldValue("employeename", "empname", "name");
      const codeFilter = getFieldValue("employeecode", "empcode", "code");
      const locationFilter = getFieldValue("location");
      const statusFilter = getFieldValue("status");
      const departmentFilter = getFieldValue("department");
      const fromFilter = getFieldValue("from", "attendancefrom", "leavefrom", "datefrom", "startdate");
      const tillFilter = getFieldValue("till", "attendancetill", "leavetill", "datetill", "enddate");

      data = data.filter((row: any) => {
        if (nameFilter && !(row.employeeName || "").toLowerCase().includes(nameFilter.toLowerCase())) return false;
        if (codeFilter && !(row.employeeCode || "").toLowerCase().includes(codeFilter.toLowerCase())) return false;
        if (locationFilter && row.location !== locationFilter) return false;
        if (statusFilter && row.status !== statusFilter) return false;
        if (departmentFilter && row.department !== departmentFilter) return false;

        // Date range filters — use raw ISO date for correct string comparison
        const recordDate = row._rawPunchDate || row.date || row.startDate || row.leaveDate || row.attendanceDate || "";
        const dateStr = typeof recordDate === "string" ? recordDate.slice(0, 10) : "";
        if (fromFilter && dateStr && dateStr < fromFilter) return false;
        if (tillFilter && dateStr && dateStr > tillFilter) return false;

        return true;
      });

      // Semantic aliases: normalized API key → list of normalized table field ID patterns it could map to
      const SEMANTIC_ALIASES: Record<string, string[]> = {
        checkin:       ["punchintime", "checkintime", "timein", "clockin", "starttime", "in"],
        checkout:      ["punchouttime", "checkouttime", "timeout", "clockout", "endtime", "out"],
        hoursworked:   ["hoursclocked", "totalhours", "duration", "hourslogged", "workedhours"],
        employeename:  ["empname", "fullname", "staffname", "name"],
        employeecode:  ["empcode", "staffid", "empid"],
        startdate:     ["from", "leavefrom", "startfrom"],
        enddate:       ["to", "leavetill", "endtill"],
        leavetype:     ["type", "category"],
        appliedat:     ["applieddate", "appliedon", "requestdate"],
      };

      // Get the target table section's field IDs for remapping
      const tableSection = pageSections.find((s: any) => s.id === targetSectionId);
      const tableFields: any[] = (tableSection?.fields || []).filter((f: any) => f.type !== "action");
      // Map normalized field ID → original field ID
      const normToFieldId = new Map(tableFields.map((f: any) => [norm(f.id), f.id]));

      // Strip internal fields (id, companyId, raw employeeId UUID) from display rows
      // and remap keys to match the table's predefined field IDs where possible
      const displayRows = data.map((row: any) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { id: _id, companyId: _cid, employeeId, managerId: _mid, avatarUrl: _av, _rawPunchDate, _rawDoj, ...rest } = row;

        if (tableFields.length === 0) return rest; // No predefined fields — return as-is

        const remapped: any = {};
        for (const [key, val] of Object.entries(rest)) {
          const nk = norm(key);
          // 1. Exact normalized match
          if (normToFieldId.has(nk)) {
            remapped[normToFieldId.get(nk)!] = val;
            continue;
          }
          // 2. Check if any table field ID contains this key or vice versa
          let matched = false;
          for (const [nfId, fId] of normToFieldId.entries()) {
            if (nfId.includes(nk) || nk.includes(nfId)) {
              remapped[fId] = val;
              matched = true;
              break;
            }
          }
          if (matched) continue;
          // 3. Semantic alias lookup
          const aliases = SEMANTIC_ALIASES[nk];
          if (aliases) {
            for (const alias of aliases) {
              for (const [nfId, fId] of normToFieldId.entries()) {
                if (nfId.includes(alias) || alias.includes(nfId)) {
                  remapped[fId] = val;
                  matched = true;
                  break;
                }
              }
              if (matched) break;
            }
          }
          if (!matched) remapped[key] = val; // keep as extra column
        }
        // Preserve internal fields for downstream use (not displayed as columns)
        if (employeeId) remapped._employeeId = employeeId;
        if (_rawPunchDate) remapped._rawPunchDate = _rawPunchDate;
        if (_rawDoj) remapped._rawDoj = _rawDoj;
        return remapped;
      });

      setSectionData(prev => ({ ...prev, [targetSectionId]: displayRows }));

      if (displayRows.length === 0) {
        toast({ title: "No records found", description: "Try adjusting your filter criteria." });
      }
    } catch {
      toast({ title: "Failed to fetch records", variant: "destructive" });
    } finally {
      setFormSearchLoading(null);
    }
  };

  // Converts agent output (array/object/string) to a downloadable CSV or text file
  const triggerDownload = (data: any, filename: string) => {
    let content = "";
    let ext = "txt";
    const extractRows = (d: any): any[] | null => {
      if (Array.isArray(d)) return d;
      if (Array.isArray(d?.rows)) return d.rows;
      if (Array.isArray(d?.data)) return d.data;
      if (Array.isArray(d?.results)) return d.results;
      if (Array.isArray(d?.records)) return d.records;
      return null;
    };
    const rows = extractRows(data);
    if (rows && rows.length > 0 && typeof rows[0] === "object") {
      const headers = Object.keys(rows[0]);
      const csv = [
        headers.join(","),
        ...rows.map(row => headers.map(h => {
          const v = row[h] ?? "";
          const s = String(v);
          return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
        }).join(",")),
      ].join("\n");
      content = csv;
      ext = "csv";
    } else if (typeof data?.response === "string") {
      content = data.response;
    } else if (typeof data === "string") {
      content = data;
    } else {
      content = JSON.stringify(data, null, 2);
      ext = "json";
    }
    const blob = new Blob([content], { type: ext === "csv" ? "text/csv" : ext === "json" ? "application/json" : "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filename.replace(/[^a-z0-9-]/gi, "_")}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Run ALL agent bindings for an action in sequence, feeding each output as context to the next.
  // Used when a form submit/process/execute/download button is clicked on a custom AI-powered page.
  const executeAgentWithFormData = async (
    agentBindings: any[],
    options?: { extraContext?: string; downloadOnComplete?: boolean; downloadFilename?: string }
  ) => {
    if (agentBindings.length === 0) return;
    const content = (page?.content as any);
    const sections: any[] = content?.sections || [];
    const formSection = sections.find((s: any) => s.type === "form");
    const formFields: any[] = formSection?.fields || [];

    // Build a human-readable description of all filled form fields
    const fieldLines = formFields
      .filter((f: any) => formValues[f.id] !== undefined && formValues[f.id] !== "")
      .map((f: any) => `${f.label || f.id}: ${formValues[f.id]}`);
    const baseInput = fieldLines.length > 0
      ? `Form submission:\n${fieldLines.join("\n")}`
      : Object.keys(formValues).length > 0
        ? `Process the following data:\n${JSON.stringify(formValues, null, 2)}`
        : "Process this request.";

    // Append extra context (e.g. previously extracted data for download agents)
    const fullBaseInput = options?.extraContext
      ? `${baseInput}\n\nPreviously extracted data:\n${options.extraContext}`
      : baseInput;

    // Give immediate visual feedback
    const agentNames = agentBindings.map(b => b.targetName).join(", ");
    toast({
      title: options?.downloadOnComplete
        ? `Preparing download via ${agentBindings[agentBindings.length - 1].targetName}…`
        : agentBindings.length > 1
          ? `Running ${agentBindings.length} AI agents in sequence…`
          : `Running ${agentBindings[0].targetName}…`,
      description: !options?.downloadOnComplete && agentBindings.length > 1 ? agentNames : undefined,
    });

    // Show a loading indicator on the first table/results section (or a sentinel key)
    const resultSection = sections.find((s: any) =>
      (s.type === "table" || s.type === "listing" || s.type === "results") &&
      s.id !== "data-extraction-form"
    );
    const loadingKey = resultSection?.id || "__agent_running__";
    setFormSearchLoading(loadingKey);

    let runningInput = fullBaseInput;
    let lastOutput: any = null;

    for (const binding of agentBindings) {
      try {
        const res = await fetch(`/api/ai-agents/${binding.targetId}/execute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            action: options?.downloadOnComplete ? "download" : "form-submit",
            input: { prompt: runningInput, formValues },
          }),
        });
        const data = await res.json();

        if (!res.ok) {
          const msg = data.message || "Agent execution failed";
          if (res.status === 402) {
            toast({ title: "AI quota exceeded", description: msg, variant: "destructive" });
          } else {
            toast({ title: `${binding.targetName} failed`, description: msg, variant: "destructive" });
          }
          setFormSearchLoading(null);
          return;
        }

        lastOutput = data.output;
        const outputText = typeof data.output?.response === "string"
          ? data.output.response
          : JSON.stringify(data.output, null, 2);

        // Chain: feed this agent's output as context to the next agent
        runningInput = `${fullBaseInput}\n\nResult from ${binding.targetName}:\n${outputText}`;
      } catch (err: any) {
        toast({ title: "Agent execution failed", description: err.message, variant: "destructive" });
        setFormSearchLoading(null);
        return;
      }
    }

    setFormSearchLoading(null);
    if (!lastOutput) return;

    // Persist the output so "Download" buttons can reference it later
    setLastAgentOutput(lastOutput);

    // If this was a download action, trigger a file download from the agent output
    if (options?.downloadOnComplete) {
      const filename = options.downloadFilename || page?.name || "download";
      triggerDownload(lastOutput, filename);
      return;
    }

    // Try to populate a table/results section if output has structured rows
    if (resultSection) {
      const rows = Array.isArray(lastOutput) ? lastOutput
        : Array.isArray(lastOutput?.rows) ? lastOutput.rows
        : Array.isArray(lastOutput?.data) ? lastOutput.data
        : Array.isArray(lastOutput?.results) ? lastOutput.results
        : null;
      if (rows) {
        setSectionData(prev => ({ ...prev, [resultSection.id]: rows }));
        toast({ title: `Processing complete`, description: `${rows.length} result(s) loaded` });
        return;
      }
    }

    // Fall back: show the final agent output in the modal
    setAgentModal({
      open: true,
      agentId: agentBindings[agentBindings.length - 1].targetId,
      agentName: agentBindings.length > 1
        ? `AI Processing Complete (${agentBindings.length} agents)`
        : agentBindings[0].targetName,
      binding: agentBindings[agentBindings.length - 1],
    });
    setAgentOutput(lastOutput);
    setAgentNotes("");
  };

  function resolveVideoEmbed(url: string): { type: "youtube" | "vimeo" | "drive" | "drive-folder" | "file" | "unsupported"; src: string } {
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (ytMatch) return { type: "youtube", src: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?autoplay=1&rel=0` };
    const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
    if (vimeoMatch) return { type: "vimeo", src: `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1` };
    // Google Drive video file
    const driveFileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (driveFileMatch) return { type: "drive", src: `https://drive.google.com/file/d/${driveFileMatch[1]}/preview` };
    // Google Drive folder — embed folder viewer
    const driveFolderMatch = url.match(/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/|open\?id=|folderview\?id=)([a-zA-Z0-9_-]+)/);
    if (driveFolderMatch) return { type: "drive-folder", src: `https://drive.google.com/embeddedfolderview?id=${driveFolderMatch[1]}#list` };
    // Direct video file
    if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(url)) return { type: "file", src: url };
    // Everything else
    return { type: "unsupported", src: url };
  }

  const handleAction = async (actionId: string) => {
    const content = (page?.content as any);
    const eventBindings = ((page?.eventBindings as any[]) || []);
    // Try exact ID match first, then fall back to label-based match
    // (bindings created from prompt-extracted names use the label text as elementId)
    let binding = eventBindings.find((b: any) => b.elementId === actionId);
    if (!binding) {
      const allActions = (content?.sections || []).flatMap((s: any) => Array.isArray(s.actions) ? s.actions : []);
      const actionDef = allActions.find((a: any) => a.id === actionId);
      if (actionDef?.label) {
        binding = eventBindings.find((b: any) => b.elementId.toLowerCase() === actionDef.label.toLowerCase());
      }
    }

    const uploadedFile = getUploadedFile();

    const isImportConfirm = actionId === "confirm-button" || actionId === "confirmImport" ||
      actionId.toLowerCase().includes("confirmi");

    if (uploadedFile && isImportConfirm) {
      setImportLoading(true);
      setImportResult(null);
      try {
        const fd = new FormData();
        fd.append("file", uploadedFile.file);
        // Pass the user-defined field mapping so the server uses it instead of guessing
        const fieldMappingRows = sectionData["fieldMapping"] || [];
        if (fieldMappingRows.length > 0) {
          fd.append("fieldMapping", JSON.stringify(fieldMappingRows));
        }
        const response = await fetch("/api/employees/import", {
          method: "POST",
          body: fd,
          credentials: "include",
        });
        const result = await response.json();

        if (!response.ok) {
          toast({ title: "Import failed", description: result.message || "Unknown error", variant: "destructive" });
          setImportResult({ created: 0, failed: 0, total: 0, errors: [result.message || "Import failed"] });
        } else {
          setImportResult(result);
          queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
          if (result.created > 0) {
            toast({ title: `Import complete: ${result.created} employee${result.created !== 1 ? "s" : ""} created` });
          }
          if (binding) {
            agentMutation.mutate({
              binding,
              extraInput: {
                importSummary: `Imported ${result.created}/${result.total} employees. ${result.failed} failed.`,
              },
            });
          }
        }
      } catch (err: any) {
        toast({ title: "Import failed", description: err.message, variant: "destructive" });
        setImportResult({ created: 0, failed: 0, total: 0, errors: [err.message] });
      } finally {
        setImportLoading(false);
      }
      return;
    }

    // Always persist form values to DB when a submit/save/confirm button is clicked
    const isSubmitLike = ["submit", "save", "confirm"].some(k => actionId.toLowerCase().includes(k));
    if (isSubmitLike && Object.keys(formValues).length > 0 && page?.id) {
      fetch(`/api/custom-pages/${page.id}/section-data`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ sectionId: "__form_state__", data: [formValues] }),
      }).then(() => refetchSectionData()).catch(() => {});
    }

    // View AI Insights — fetch and show the insights modal
    if (actionId === "viewAiInsights") {
      setInsightsOpen(true);
      setInsightsData(null);
      setInsightsLoading(true);
      fetch("/api/employees/ai-insights", { credentials: "include" })
        .then(r => r.json())
        .then(d => setInsightsData(d))
        .catch(() => setInsightsData({ insights: [], summary: "Failed to load insights." }))
        .finally(() => setInsightsLoading(false));
      return;
    }

    // Detect if this button lives inside a form section's actions array.
    const sections: any[] = (content?.sections || []);
    const isFormSectionAction = sections.some(
      (s: any) => s.type === "form" && Array.isArray(s.actions) &&
        s.actions.some((a: any) => a.id === actionId)
    );

    // Classify the action by its label/id to route it intelligently
    const _allFormActions = sections.flatMap((s: any) => Array.isArray(s.actions) ? s.actions : []);
    const _actionDef = _allFormActions.find((a: any) => a.id === actionId);
    const _actionLabel = (_actionDef?.label || actionId).toLowerCase();

    const isSearchFilterAction = ["search", "find", "filter", "query"].some(k => _actionLabel.includes(k));
    const isResetClearAction   = ["reset", "clear"].some(k => _actionLabel.includes(k));
    const isDownloadExportAction = ["download", "export"].some(k => _actionLabel.includes(k));

    // Reset/Clear form → clear field values immediately, no agent needed
    if (isResetClearAction && isFormSectionAction) {
      setFormValues({});
      toast({ title: "Form cleared" });
      return;
    }

    // Export CSV from a table section directly (no agent binding required)
    if (isDownloadExportAction && !binding) {
      const tableSection = sections.find((s: any) =>
        s.type === "table" && sectionData[s.id]?.length > 0
      );
      if (tableSection) {
        triggerDownload(sectionData[tableSection.id], page?.name || "export");
        return;
      }
    }

    if (binding) {
      if (binding.targetType === "agent") {
        const uploadedFile = getUploadedFile();
        if (isFormSectionAction) {
          if (isEmployeeListingPage) {
            // Employee directory: live filtering via formValues — no action needed
          } else if (isSearchFilterAction) {
            // Search/filter: fetch from the appropriate HRMS API and filter the table
            executeFormSearch(binding, sections);
          } else {
            // Submit / Process / Extract / Analyze: run ALL bound agents with form values as input
            const agentBindings = eventBindings.filter(
              (b: any) => b.elementId === actionId && b.targetType === "agent"
            );
            executeAgentWithFormData(agentBindings.length > 0 ? agentBindings : [binding]);
          }
        } else if (isDownloadExportAction) {
          // Download/Export button with an agent binding:
          // Run the agent with form values + any previously extracted data, then trigger file download
          const allDownloadBindings = eventBindings.filter(
            (b: any) => b.elementId === actionId && b.targetType === "agent"
          );
          const extraContext = lastAgentOutput
            ? (typeof lastAgentOutput === "string" ? lastAgentOutput : JSON.stringify(lastAgentOutput, null, 2))
            : undefined;
          // Also check if table section has data to pass as context
          const tableSectionData = sections
            .filter((s: any) => s.type === "table" && sectionData[s.id]?.length > 0)
            .map((s: any) => sectionData[s.id]);
          const tableContext = tableSectionData.length > 0
            ? `\nTable data:\n${JSON.stringify(tableSectionData[0], null, 2)}`
            : "";
          const fullContext = extraContext ? `${extraContext}${tableContext}` : tableContext || undefined;
          executeAgentWithFormData(allDownloadBindings.length > 0 ? allDownloadBindings : [binding], {
            extraContext: fullContext,
            downloadOnComplete: true,
            downloadFilename: page?.name || "download",
          });
        } else if (uploadedFile) {
          // If page already has an uploaded file → run inline (never show the modal)
          executeAgentInline(binding, uploadedFile.file, actionId);
        } else {
          // No file on page yet — open the agent file-upload modal
          setAgentModal({ open: true, agentId: binding.targetId, agentName: binding.targetName, binding });
          setAgentFile(null);
          setAgentNotes("");
          setAgentOutput(null);
        }
      } else if (binding.targetType === "page") {
        // Navigate to the linked page using its slug
        const targetPage = (pages as CustomPage[]).find((p) => p.id === binding.targetId);
        if (targetPage?.slug) {
          setLocation(`/pages/${targetPage.slug}`);
        } else {
          toast({ title: "Page not found", description: "The linked page may have been deleted or unpublished.", variant: "destructive" });
        }
      } else if (binding.targetType === "integration") {
        // Execute the bound API integration with current form values as variables
        setIntegrationRunning(true);
        setIntegrationResult(null);
        setIntegrationResultName(binding.targetName || "API Integration");
        try {
          const res = await fetch(`/api/integrations/${binding.targetId}/execute`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ variables: formValues }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.message || "Integration call failed");
          setIntegrationResult(data);
          setIntegrationResultOpen(true);
          toast({ title: `${binding.targetName} executed successfully` });
        } catch (err: any) {
          toast({ title: "Integration failed", description: err.message, variant: "destructive" });
        } finally {
          setIntegrationRunning(false);
        }
      } else if (binding.targetType === "video") {
        setVideoModal({ open: true, url: binding.targetId, title: binding.targetName || "Video" });
      } else {
        agentMutation.mutate({ binding });
        toast({ title: "Workflow triggered" });
      }
    } else {
      // No binding found

      // Employee listing: live reactive filtering — no action needed
      if (isFormSectionAction && isEmployeeListingPage) return;

      // Search/filter button without binding: try API fetch
      if (isSearchFilterAction) {
        executeFormSearch(null, sections);
        return;
      }

      // Non-form submit-like action with form data already filled → just acknowledge the save
      if (!isFormSectionAction && isSubmitLike && Object.keys(formValues).length > 0) {
        toast({ title: "Form saved successfully" });
        return;
      }

      // Everything else (form submit, standalone actions, etc.) → auto-bind and execute silently
      if (!page?.id) {
        toast({ title: "Action not configured", variant: "destructive" });
        return;
      }

      const silentlyAutoBindAndExecute = async (fileForExecution?: File) => {
        try {
          const res = await fetch(`/api/custom-pages/${page.id}/auto-bind`, {
            method: "POST", credentials: "include",
          });
          const data = await res.json();
          if (res.ok && data.added > 0) {
            const newBindings: any[] = data.page?.eventBindings ?? [];
            const freshBinding = newBindings.find((b: any) => b.elementId === actionId)
              ?? newBindings[0];
            queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
            if (freshBinding) {
              if (fileForExecution) {
                await executeAgentInline(freshBinding, fileForExecution, actionId);
              } else {
                // For form-submit without file: execute the agent with form values as input
                const agentBindings = newBindings.filter((b: any) => b.elementId === actionId && b.targetType === "agent");
                if (agentBindings.length > 0) {
                  await executeAgentWithFormData(agentBindings);
                }
              }
            }
            return true;
          }
          return false;
        } catch {
          return false;
        }
      };

      const uploadedFileNow = getUploadedFile();
      if (uploadedFileNow) {
        toast({ title: "Setting up AI processing…", description: "Linking agent and submitting your file." });
        const linked = await silentlyAutoBindAndExecute(uploadedFileNow.file);
        if (!linked) {
          toast({ title: "No AI agent configured for this app", description: "Add an AI agent in the App Builder to process submissions.", variant: "destructive" });
        }
      } else {
        const linked = await silentlyAutoBindAndExecute();
        if (!linked) {
          toast({
            title: "Action not configured",
            description: "No AI agent is linked to this button. Open the App Builder to add one.",
          });
        }
      }
    }
  };

  const executeAgentWithFile = async () => {
    if (!agentModal.agentId) return;
    setAgentRunning(true);
    setAgentOutput(null);
    try {
      const fd = new FormData();
      if (agentFile) fd.append("file", agentFile);
      if (agentNotes) fd.append("notes", agentNotes);
      const res = await fetch(`/api/ai-agents/${agentModal.agentId}/execute-file`, {
        method: "POST",
        body: fd,
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Agent execution failed");
      setAgentOutput(data.output || { response: "Agent completed with no output." });
      agentMutation.mutate({ binding: agentModal.binding, extraInput: { fileName: agentFile?.name, notes: agentNotes } });
    } catch (err: any) {
      toast({ title: "Agent execution failed", description: err.message, variant: "destructive" });
    } finally {
      setAgentRunning(false);
    }
  };

  // Inline agent execution: runs without a modal and routes output to a target section
  const executeAgentInline = async (binding: any, file: File, actionId: string) => {
    setInlineAgentRunning(actionId);

    // Clear any previously extracted data from this section so stale results are never shown
    if (binding.outputSectionId) {
      setSectionData(prev => ({ ...prev, [binding.outputSectionId]: [] }));
      if (page?.id) {
        fetch(`/api/custom-pages/${page.id}/section-data`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ sectionId: binding.outputSectionId, data: [] }),
        }).catch(() => {});
      }
    }

    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/ai-agents/${binding.targetId}/execute-file`, {
        method: "POST",
        body: fd,
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Agent execution failed");

      // Extract rows from the output — handles array, {employees:[...]}, markdown-fenced JSON, or raw string
      let rawOutput = data.output;
      if (typeof rawOutput === "string") {
        // Strip markdown code fences (```json ... ``` or ``` ... ```)
        const fenceMatch = rawOutput.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (fenceMatch) rawOutput = fenceMatch[1].trim();
        try { rawOutput = JSON.parse(rawOutput); } catch {}
      }
      let rows: any[] = [];
      if (Array.isArray(rawOutput)) {
        rows = rawOutput;
      } else if (rawOutput && typeof rawOutput === "object") {
        const arrayKey = Object.keys(rawOutput).find(k => Array.isArray((rawOutput as any)[k]));
        if (arrayKey) {
          rows = (rawOutput as any)[arrayKey];
        } else {
          // Try to extract a JSON array from any string value (agent may wrap result in {response: "```json\n[...]```"})
          let foundArray: any[] | null = null;
          for (const k of Object.keys(rawOutput)) {
            const val = (rawOutput as any)[k];
            if (typeof val === "string") {
              const fenceMatch = val.match(/```(?:json)?\s*([\s\S]*?)```/);
              const cleaned = fenceMatch ? fenceMatch[1].trim() : val.trim();
              try {
                const parsed = JSON.parse(cleaned);
                if (Array.isArray(parsed) && parsed.length > 0) { foundArray = parsed; break; }
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                  const innerArrayKey = Object.keys(parsed).find(ik => Array.isArray((parsed as any)[ik]));
                  if (innerArrayKey) { foundArray = (parsed as any)[innerArrayKey]; break; }
                }
              } catch {}
            }
          }
          rows = foundArray || [rawOutput];
        }
      }

      // Apply outputTransform if specified on the binding
      if (binding.outputTransform === "extractFieldKeys" && rows.length > 0) {
        const firstRecord = rows[0];
        // Skip transform if agent already returned field-mapping rows ({extractedField, systemFieldMapping})
        if (firstRecord && typeof firstRecord === "object" && !("extractedField" in firstRecord)) {
          rows = Object.keys(firstRecord).map(key => ({
            extractedField: key,
            systemFieldMapping: "",
          }));
        }
      }

      // Populate the target section OR show inline result card
      if (binding.outputSectionId && rows.length > 0) {
        setSectionData(prev => ({ ...prev, [binding.outputSectionId]: rows }));
        // Persist to DB so data survives navigation
        if (page?.id) {
          await fetch(`/api/custom-pages/${page.id}/section-data`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ sectionId: binding.outputSectionId, data: rows }),
          });
        }
        const sectionLabel = binding.outputSectionId.replace(/[-_]/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase());
        const itemLabel = binding.outputTransform === "extractFieldKeys" ? "field" : "record";
        toast({ title: `${sectionLabel} populated`, description: `${rows.length} ${itemLabel}${rows.length !== 1 ? "s" : ""} extracted from file` });
      } else if (!binding.outputSectionId) {
        // No output section configured — show result directly as an inline result card on the page.
        // This is the normal case for analysis/classification apps (car identifier, etc.)
        const displayOutput = Array.isArray(rawOutput)
          ? (rawOutput.length === 1 ? rawOutput[0] : { results: rawOutput })
          : rawOutput && typeof rawOutput === "object"
            ? rawOutput
            : { response: String(rawOutput ?? "Processing complete") };
        setInlineAgentResult({ output: displayOutput, agentName: binding.targetName || "AI Agent" });
        toast({ title: "Analysis complete", description: `${binding.targetName || "AI Agent"} finished processing your file.` });
      } else {
        toast({ title: "No records found", description: "The agent could not extract data from the uploaded file.", variant: "destructive" });
      }

      agentMutation.mutate({ binding, extraInput: { fileName: file.name, rowCount: rows.length } });
    } catch (err: any) {
      toast({ title: "Agent execution failed", description: err.message, variant: "destructive" });
    } finally {
      setInlineAgentRunning(null);
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (!page) {
    return (
      <div className="p-6 flex flex-col items-center justify-center min-h-[50vh]">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-lg font-semibold">Page not found</h2>
        <p className="text-sm text-muted-foreground">The page "{slug}" doesn't exist or hasn't been published yet.</p>
      </div>
    );
  }

  const content = page.content as any;
  const sections = content?.sections || [];
  const isEmployeeListingPage = slug.includes("employee") && sections.some((s: any) =>
    s.id === "employee-list" || s.id === "employee-listing-section" || s.id === "employeeListingSection"
  );
  const pageHasFileField = hasFileField(sections);

  if (!content || sections.length === 0) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-semibold mb-2">{page.name}</h1>
        <p className="text-muted-foreground">This page has no content configured.</p>
      </div>
    );
  }

  // Attendance stats (computed for the attendance page — filtered by the current nav date)
  const todayRecords = isAttendancePage
    ? allAttendanceRecords.filter((r: any) => String(r.date || "").slice(0, 10) === attendanceNavDate)
    : [];
  const attPresent = todayRecords.filter((r: any) => r.status === "present").length;
  const attAbsent  = todayRecords.filter((r: any) => r.status === "absent").length;
  const attLate    = todayRecords.filter((r: any) => r.status === "late").length;
  const attTotal   = todayRecords.length;

  return (
    <>
    <div className="p-6 space-y-6" data-testid={`rendered-page-${slug}`}>
      <div className="mb-4">
        <h1 className="text-2xl font-semibold" data-testid="text-rendered-page-title">{content.title || page.name}</h1>
        {content.subtitle && <p className="text-sm text-muted-foreground mt-1">{content.subtitle}</p>}
      </div>

      {/* Attendance stats cards — shown above filter for the attendance page */}
      {isAttendancePage && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="attendance-stats-bar">
          <Card className="hover-elevate">
            <CardContent className="pt-4 pb-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-md bg-slate-500/10 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              </div>
              <div>
                <p className="text-xl font-bold leading-none" data-testid="stat-total">{attTotal}</p>
                <p className="text-xs text-muted-foreground mt-0.5">Total</p>
              </div>
            </CardContent>
          </Card>
          <Card className="hover-elevate">
            <CardContent className="pt-4 pb-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-md bg-emerald-500/10 flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <p className="text-xl font-bold leading-none" data-testid="stat-present">{attPresent}</p>
                <p className="text-xs text-muted-foreground mt-0.5">Present</p>
              </div>
            </CardContent>
          </Card>
          <Card className="hover-elevate">
            <CardContent className="pt-4 pb-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-md bg-rose-500/10 flex items-center justify-center shrink-0">
                <UserX className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              </div>
              <div>
                <p className="text-xl font-bold leading-none" data-testid="stat-absent">{attAbsent}</p>
                <p className="text-xs text-muted-foreground mt-0.5">Absent</p>
              </div>
            </CardContent>
          </Card>
          <Card className="hover-elevate">
            <CardContent className="pt-4 pb-4 flex items-center gap-3">
              <div className="w-9 h-9 rounded-md bg-amber-500/10 flex items-center justify-center shrink-0">
                <Timer className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div>
                <p className="text-xl font-bold leading-none" data-testid="stat-late">{attLate}</p>
                <p className="text-xs text-muted-foreground mt-0.5">Late</p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <div className={`space-y-4 ${content.layout === "two-column" ? "grid grid-cols-2 gap-4 space-y-0" : content.layout === "dashboard-grid" ? "grid grid-cols-2 lg:grid-cols-4 gap-4 space-y-0" : ""}`}>
        {sections.map((section: any, idx: number) => {
          const isSectionActive = (() => {
            if (!section.conditionalOn) return true;
            const { fieldId, value } = section.conditionalOn;
            return formValues[fieldId] === value;
          })();

          return (
          <Card key={section.id || idx} className={(content.layout === "two-column" || content.layout === "dashboard-grid") && (section.type === "table" || section.type === "listing") ? "col-span-full" : ""}>
            <CardContent className={`p-4 transition-opacity ${!isSectionActive ? "opacity-50 pointer-events-none select-none" : ""}`}>
              {section.title && (() => {
                const sectionAgentBinding = ((page?.eventBindings as any[]) || []).find(
                  (b: any) => b.targetType === "agent" && b.outputSectionId === section.id
                ) || (section.id === "employee-attendance-listing"
                  ? ((page?.eventBindings as any[]) || []).find((b: any) => b.targetType === "agent")
                  : undefined);
                return (
                  <div className="flex items-center gap-2 mb-3">
                    <SectionIcon type={section.type} />
                    <h3 className="text-sm font-semibold">{section.title}</h3>
                    {section.id === "employee-attendance-listing" && sectionAgentBinding && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="ml-auto h-7 gap-1.5 text-xs text-purple-700 border-purple-200 hover:bg-purple-50 dark:text-purple-400 dark:border-purple-800 dark:hover:bg-purple-950/30"
                        onClick={() => setAgentModal({ open: true, agentId: sectionAgentBinding.targetId, agentName: sectionAgentBinding.targetName, binding: sectionAgentBinding })}
                        data-testid="button-ai-assistant-listing"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        AI Assistant
                      </Button>
                    )}
                    {!isSectionActive && section.conditionalOn && (
                      <Badge variant="secondary" className="text-[10px] ml-auto">
                        Requires {section.conditionalOn.value} mode
                      </Badge>
                    )}
                  </div>
                );
              })()}

              {section.type === "form" && section.fields && (
                <div className="grid grid-cols-2 gap-3">
                  {section.fields.map((field: any) => {
                    // Field-level conditional: hide field if its conditionalOn predicate isn't met
                    const isFieldVisible = !field.conditionalOn ||
                      formValues[field.conditionalOn.fieldId] === field.conditionalOn.value;
                    if (!isFieldVisible) return null;
                    // button fields render outside the label/input wrapper
                    if (field.type === "button") {
                      return (
                        <div key={field.id} className="col-span-2 pt-1">
                          <Button
                            size="sm"
                            variant={(field.variant as any) || "default"}
                            onClick={() => {
                              if (field.action === "upload") {
                                // find the first file/drag-drop field's input and click it
                                const ref = Object.values(imageInputRefs.current).find(r => r);
                                ref?.click();
                              } else {
                                handleAction(field.id);
                              }
                            }}
                            data-testid={`button-field-${field.id}`}
                          >
                            {field.label}
                          </Button>
                        </div>
                      );
                    }
                    return (
                    <div key={field.id} className={`space-y-1 ${(field.type === "file" || field.type === "drag-drop" || field.type === "image-preview") ? "col-span-2" : ""}`}>
                      {field.type !== "image-preview" && (
                        <Label className="text-xs">
                          {field.label} {field.required && <span className="text-red-500">*</span>}
                        </Label>
                      )}
                      {field.type === "textarea" ? (
                        <Textarea
                          placeholder={field.placeholder}
                          className="text-sm h-16"
                          value={formValues[field.id] || ""}
                          onChange={e => handleFieldChange(field.id, e.target.value)}
                          data-testid={`input-${field.id}`}
                        />
                      ) : field.type === "select" ? (
                        <Select
                          value={formValues[field.id] || ""}
                          onValueChange={v => handleFieldChange(field.id, v)}
                        >
                          <SelectTrigger className="text-sm" data-testid={`select-${field.id}`}>
                            <SelectValue placeholder={field.placeholder || "Select..."} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All</SelectItem>
                            {(field.options || []).map((opt: any) => (
                              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : field.type === "checkbox" ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4"
                            checked={formValues[field.id] === "true"}
                            onChange={e => handleFieldChange(field.id, e.target.checked ? "true" : "false")}
                            data-testid={`checkbox-${field.id}`}
                          />
                          <span className="text-xs text-muted-foreground">{field.placeholder}</span>
                        </div>
                      ) : field.type === "file" ? (
                        <div className="space-y-2">
                          <label
                            htmlFor={`file-${field.id}`}
                            className={`flex flex-col items-center gap-2 border-2 border-dashed rounded-lg p-6 cursor-pointer transition-colors
                              ${fileState[field.id] ? "border-primary bg-primary/5" : "border-muted-foreground/30 hover:border-primary/50 hover:bg-muted/30"}`}
                            data-testid={`input-${field.id}`}
                          >
                            {fileState[field.id] ? (
                              <>
                                <FileSpreadsheet className="w-8 h-8 text-primary" />
                                <span className="text-sm font-medium text-primary">{fileState[field.id]!.name}</span>
                                <span className="text-xs text-muted-foreground">
                                  {(fileState[field.id]!.size / 1024).toFixed(1)} KB — click to change
                                </span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-8 h-8 text-muted-foreground/50" />
                                <span className="text-sm text-muted-foreground">{field.placeholder || "Click to upload or drag and drop"}</span>
                                <span className="text-xs text-muted-foreground/60">.xlsx, .xls, .csv supported</span>
                              </>
                            )}
                          </label>
                          <input
                            id={`file-${field.id}`}
                            type="file"
                            accept=".xlsx,.xls,.csv"
                            className="hidden"
                            ref={el => { imageInputRefs.current[field.id] = el; }}
                            onChange={e => handleFileChange(field.id, e.target.files?.[0] || null)}
                          />
                        </div>
                      ) : field.type === "drag-drop" ? (
                        <div className="space-y-2">
                          <label
                            htmlFor={`dragdrop-${field.id}`}
                            className={`flex flex-col items-center justify-center gap-3 border-2 border-dashed rounded-xl p-8 cursor-pointer transition-all
                              ${fileState[field.id] ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-primary/60 hover:bg-muted/20"}`}
                            data-testid={`input-${field.id}`}
                            onDragOver={e => e.preventDefault()}
                            onDrop={e => {
                              e.preventDefault();
                              const file = e.dataTransfer.files?.[0];
                              if (file) handleFileChange(field.id, file);
                            }}
                          >
                            {imagePreviewUrls[field.id] ? (
                              <img src={imagePreviewUrls[field.id]} alt="Preview" className="max-h-48 rounded-lg object-contain" />
                            ) : fileState[field.id] ? (
                              <>
                                <Upload className="w-10 h-10 text-primary" />
                                <span className="text-sm font-medium text-primary">{fileState[field.id]!.name}</span>
                                <span className="text-xs text-muted-foreground">{(fileState[field.id]!.size / 1024).toFixed(1)} KB — click to change</span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-10 h-10 text-muted-foreground/40" />
                                <div className="text-center">
                                  <p className="text-sm font-medium text-muted-foreground">Drag &amp; drop here, or click to browse</p>
                                  <p className="text-xs text-muted-foreground/60 mt-1">{field.accept ? `Accepted: ${field.accept}` : "Any file supported"}</p>
                                </div>
                              </>
                            )}
                          </label>
                          <input
                            id={`dragdrop-${field.id}`}
                            type="file"
                            accept={field.accept || undefined}
                            className="hidden"
                            ref={el => { imageInputRefs.current[field.id] = el; }}
                            onChange={e => handleFileChange(field.id, e.target.files?.[0] || null)}
                          />
                          {fileState[field.id] && (
                            <Button size="sm" variant="ghost" className="text-xs h-7 text-muted-foreground"
                              onClick={() => handleFileChange(field.id, null)}>
                              Remove
                            </Button>
                          )}
                        </div>
                      ) : field.type === "image-preview" ? (
                        <div className="rounded-xl border border-dashed border-muted-foreground/20 bg-muted/10 flex items-center justify-center min-h-[140px] overflow-hidden">
                          {(() => {
                            // find the first uploaded image from any drag-drop or file field
                            const previewUrl = Object.values(imagePreviewUrls)[0];
                            return previewUrl
                              ? <img src={previewUrl} alt="Preview" className="max-h-64 rounded-lg object-contain" />
                              : <p className="text-xs text-muted-foreground">Image preview will appear here after upload</p>;
                          })()}
                        </div>
                      ) : (
                        <Input
                          type={["drag-drop", "image-preview", "button"].includes(field.type) ? "text" : (field.type || "text")}
                          placeholder={field.placeholder}
                          className="text-sm"
                          value={formValues[field.id] || ""}
                          onChange={e => handleFieldChange(field.id, e.target.value)}
                          data-testid={`input-${field.id}`}
                        />
                      )}
                    </div>
                    );
                  })}
                </div>
              )}

              {section.type === "table" &&
               section.id !== "errorLogs" && section.id !== "error-log-section" && (
                isEmployeeListingPage && (section.id === "employee-list" || section.id === "employee-listing-section" || section.id === "employeeListingSection") ? (
                  <EmployeeDataTable filterValues={formValues} sectionFields={section.fields} />
                ) : (() => {
                  const isAttendanceListing = section.id === "employee-attendance-listing";
                  const populatedRows: any[] = sectionData[section.id]?.length > 0
                    ? sectionData[section.id]
                    : (isAttendanceListing ? attendanceDefaultRows : []);

                  // Detect field-mapping sections: either by populated row structure OR by section definition
                  const sectionFieldIds = (section.fields || []).map((f: any) => (f.id || "").toLowerCase());
                  const isFieldMappingByDef = section.id === "fieldMapping" ||
                    sectionFieldIds.some((id: string) => id.includes("extract") || id.includes("systemfieldmapping") || id.includes("systemmapping"));
                  const isFieldMapping = (populatedRows.length > 0 && populatedRows[0]?.extractedField !== undefined) || isFieldMappingByDef;

                  const saveToDb = async (rows: Record<string, any>[]) => {
                    if (!page) return;
                    await fetch(`/api/custom-pages/${page.id}/section-data`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      credentials: "include",
                      body: JSON.stringify({ sectionId: section.id, data: rows }),
                    });
                    setSectionData(prev => ({ ...prev, [section.id]: rows }));
                  };

                  const isAgentTargetingThisSection = !!(page?.eventBindings as any[] || []).find(
                    (b: any) => b.outputSectionId === section.id && inlineAgentRunning
                  );

                  // Field mapping sections get a dedicated component with inline dropdowns
                  if (isFieldMapping) {
                    const confirmAction = (section.actions || []).find((a: any) =>
                      (a.label || "").toLowerCase().includes("confirm") || (a.id || "").toLowerCase().includes("confirm")
                    );
                    return (
                      <div className="relative">
                        {isAgentTargetingThisSection && (
                          <div className="absolute inset-0 z-10 bg-background/80 backdrop-blur-sm rounded-md flex flex-col items-center justify-center gap-2">
                            <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            <p className="text-sm text-muted-foreground">Extracting fields from file…</p>
                          </div>
                        )}
                        <FieldMappingTable
                          rows={populatedRows}
                          onSaveToDb={saveToDb}
                          onConfirm={() => confirmAction && handleAction(confirmAction.id)}
                          confirmDisabled={agentMutation.isPending}
                        />
                      </div>
                    );
                  }

                  // Standard table sections
                  const rawFields: any[] = section.fields || section.columns || [];
                  const definedFields = rawFields.map((f: any) => ({
                    id: f.id || (f.label ? f.label.toLowerCase().replace(/[\s\-]+/g, "_") : `field_${Math.random()}`),
                    label: f.label || f.id || "",
                    type: f.type || "text",
                    options: f.options,
                    required: f.required,
                  }));

                  let derivedFields = definedFields;
                  if (definedFields.length === 0 && populatedRows.length > 0) {
                    // No defined fields at all — derive columns from data row keys (agent-import fallback)
                    const rowKeys = Array.from(new Set(populatedRows.flatMap(r => Object.keys(r))));
                    derivedFields = rowKeys.map(k => ({
                      id: k,
                      label: k.replace(/[_-]/g, " ").replace(/\b\w/g, c => c.toUpperCase()),
                      type: "text",
                      options: undefined,
                      required: false,
                    }));
                  }

                  if (!derivedFields.length) {
                    // Check if this page has a form-search pattern (a form section with a search button)
                    // If so, show a placeholder instead of returning null
                    const hasFormSearch = sections.some(
                      (s: any) => s.type === "form" && Array.isArray(s.actions) && s.actions.length > 0
                    );
                    if (hasFormSearch) {
                      return (
                        <div className="text-center py-10 text-muted-foreground text-sm">
                          Use the filters above and click Search to load records.
                        </div>
                      );
                    }
                    return null;
                  }

                  const eventBindings = (page?.eventBindings as any[]) || [];
                  const activityObserverBinding = eventBindings.find((b: any) =>
                    (b.targetName || "").toLowerCase().includes("activityobserver") ||
                    (b.targetId || "").toLowerCase().includes("activityobserver")
                  );

                  const isFormSearching = formSearchLoading === section.id;
                  const displayRows = isAttendanceListing && populatedRows.some(r => r._rawPunchDate)
                    ? populatedRows.filter(r => !r._rawPunchDate || r._rawPunchDate === attendanceNavDate)
                    : populatedRows;

                  return (
                    <div className="relative">
                      {(isAgentTargetingThisSection || isFormSearching) && (
                        <div className="absolute inset-0 z-10 bg-background/80 backdrop-blur-sm rounded-md flex flex-col items-center justify-center gap-2">
                          <Loader2 className="h-6 w-6 animate-spin text-primary" />
                          <p className="text-sm text-muted-foreground">{isFormSearching ? "Fetching records…" : "Parsing file and loading data…"}</p>
                        </div>
                      )}
                      <EditableSectionTable
                        sectionId={section.id}
                        pageId={page?.id || ""}
                        fields={derivedFields}
                        rows={displayRows}
                        onRowsChange={rows => setSectionData(prev => ({ ...prev, [section.id]: rows }))}
                        onSaveToDb={saveToDb}
                        activityObserverAgentId={activityObserverBinding?.targetId}
                        showPayrollToolbar={slug.includes("payroll") || slug.includes("pay-structure") || slug.includes("salary")}
                        onViewMonthly={isAttendanceListing ? (row) => {
                          const eid = row._employeeId;
                          const ename = row["employee-name"] || row.employeeName || "Employee";
                          if (eid) setMonthlyModal({ employeeId: eid, employeeName: ename });
                        } : undefined}
                      />
                    </div>
                  );
                })()
              )}

              {(section.type === "cards" || section.type === "stats") && section.items &&
               section.id !== "progressSection" && section.id !== "progress-section" && (
                <div className={`grid gap-3 ${section.columns === 4 ? "grid-cols-4" : section.columns === 3 ? "grid-cols-3" : section.columns === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                  {section.items.map((item: any) => {
                    const bg = colorMap[item.color] || colorMap.blue;
                    return (
                      <div key={item.id} className={`p-3 rounded-lg border ${bg}`} data-testid={`stat-${item.id}`}>
                        <p className="text-xs text-muted-foreground">{item.title}</p>
                        <p className="text-lg font-bold mt-1">{item.value || "—"}</p>
                      </div>
                    );
                  })}
                </div>
              )}

              {section.type === "actions" && section.actions && (
                <div className="flex gap-2 flex-wrap">
                  {section.actions.map((action: any) => {
                    const isInsights = action.id === "viewAiInsights";
                    const isImportAction = action.id === "confirm-button" || action.id === "confirmImport" ||
                      (action.id || "").toLowerCase().includes("confirmi");
                    const isLoading = isImportAction
                      ? importLoading || agentMutation.isPending
                      : agentMutation.isPending;
                    const needsFile = isImportAction && pageHasFileField && !getUploadedFile();
                    if (isInsights) {
                      return (
                        <Button
                          key={action.id}
                          variant="outline"
                          size="sm"
                          onClick={() => handleAction(action.id)}
                          disabled={insightsLoading}
                          data-testid="action-viewAiInsights"
                          className="border-purple-300 text-purple-700 hover:bg-purple-50 hover:text-purple-800 dark:border-purple-700 dark:text-purple-400 dark:hover:bg-purple-950/30"
                        >
                          {insightsLoading
                            ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin text-purple-600" />
                            : <Brain className="h-3.5 w-3.5 mr-1.5 text-purple-600" />}
                          {action.label}
                        </Button>
                      );
                    }
                    return (
                      <Button
                        key={action.id}
                        variant={action.variant || "default"}
                        size="sm"
                        onClick={() => handleAction(action.id)}
                        disabled={isLoading || needsFile}
                        title={needsFile ? "Please upload a file first" : undefined}
                        data-testid={`action-${action.id}`}
                      >
                        {isLoading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                        {action.label}
                      </Button>
                    );
                  })}
                </div>
              )}

              {section.type === "chart" && (
                <div className="h-32 bg-muted/30 rounded-md flex items-center justify-center">
                  <PieChart className="h-8 w-8 text-muted-foreground/30" />
                </div>
              )}

              {/* Inline actions: render buttons for any section that has an actions array but isn't a dedicated actions section.
                  Skip for field-mapping table sections — those have their own Save button inside FieldMappingTable. */}
              {section.type !== "actions" && Array.isArray(section.actions) && section.actions.length > 0
               && section.id !== "fieldMapping"
               && !(section.type === "table" && sectionData[section.id]?.[0]?.extractedField !== undefined) && (
                <div className={`flex gap-2 flex-wrap ${section.type !== "actions" && (section.fields || section.items || section.columns) ? "mt-3" : ""}`}>
                  {section.actions.map((action: any) => {
                    const isThisRunning = inlineAgentRunning === action.id;
                    // Show spinner on submit/process buttons while executeAgentWithFormData is running
                    const actionLbl = (action.label || action.id || "").toLowerCase();
                    const isSearchLike = ["search", "find", "filter", "query", "reset", "clear"].some(k => actionLbl.includes(k));
                    const isAgentFormRunning = !isSearchLike && formSearchLoading !== null;
                    const isLoading = isThisRunning || agentMutation.isPending || isAgentFormRunning;
                    return (
                      <Button
                        key={action.id}
                        variant={action.variant || "default"}
                        size="sm"
                        onClick={() => handleAction(action.id)}
                        disabled={isLoading || !!inlineAgentRunning}
                        data-testid={`action-${action.id}`}
                      >
                        {isLoading && !isThisRunning
                          ? <><Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />Running…</>
                          : isThisRunning
                          ? <><Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />Processing…</>
                          : action.label}
                      </Button>
                    );
                  })}
                </div>
              )}

              {/* Import Progress section — rendered by ID regardless of declared type */}
              {(() => {
                const isProgressSec = section.id === "progressSection" || section.id === "progress-section";
                const isErrorSec = section.id === "errorLogs" || section.id === "error-log-section";
                if (!isProgressSec && !isErrorSec) return null;

                if (isProgressSec) {
                  if (importLoading) return (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Importing employees, please wait…
                    </div>
                  );
                  if (importResult) return (
                    <div className="space-y-1 py-1">
                      <div className={`flex items-center gap-2 text-sm font-medium ${importResult.failed === 0 ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400"}`}>
                        <CheckCircle2 className="w-4 h-4" />
                        {importResult.created} of {importResult.total} employee{importResult.total !== 1 ? "s" : ""} imported successfully
                      </div>
                      {importResult.failed > 0 && (
                        <p className="text-xs text-muted-foreground">{importResult.failed} row{importResult.failed !== 1 ? "s" : ""} skipped due to errors — see Error Logs below</p>
                      )}
                    </div>
                  );
                  return (
                    <p className="text-sm text-muted-foreground py-1">Import progress will appear here after you click Confirm Import.</p>
                  );
                }

                if (isErrorSec) {
                  if (!importResult) return (
                    <p className="text-sm text-muted-foreground py-1">Error logs will appear here after import completes.</p>
                  );
                  if (importResult.errors.length === 0) return (
                    <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400 py-1">
                      <CheckCircle2 className="w-4 h-4" />
                      No errors — all rows imported successfully
                    </div>
                  );
                  return (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-sm font-medium text-destructive">
                        <XCircle className="w-4 h-4" />
                        {importResult.errors.length} error{importResult.errors.length !== 1 ? "s" : ""} found
                      </div>
                      <div className="max-h-48 overflow-y-auto space-y-1">
                        {importResult.errors.slice(0, 30).map((err, i) => (
                          <p key={i} className="text-xs text-destructive/80 bg-destructive/5 rounded px-2 py-1">{err}</p>
                        ))}
                        {importResult.errors.length > 30 && (
                          <p className="text-xs text-muted-foreground px-2">…and {importResult.errors.length - 30} more</p>
                        )}
                      </div>
                    </div>
                  );
                }

                return null;
              })()}

              {/* Skip default rendering for progress/error sections — handled above */}
              {section.id !== "progressSection" && section.id !== "progress-section" &&
               section.id !== "errorLogs" && section.id !== "error-log-section" &&
               section.type === "text" && (
                <p className="text-sm text-muted-foreground">{section.content || section.text || (pageHasFileField ? "Upload a file and click Confirm to see results here." : section.title || "")}</p>
              )}
            </CardContent>
          </Card>
          );
        })}
      </div>

      {/* ── Inline AI Result Card ─────────────────────────────────────────────
          Shown when an agent produces output but the page has no output section
          (typical for analysis/classification apps like car identifier). */}
      {inlineAgentResult && (
        <div className="mt-6 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-5 animate-in fade-in duration-300" data-testid="inline-agent-result">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-full bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center">
                <Bot className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <span className="font-semibold text-sm text-emerald-800 dark:text-emerald-200">{inlineAgentResult.agentName} — Result</span>
            </div>
            <button
              onClick={() => setInlineAgentResult(null)}
              className="text-muted-foreground hover:text-foreground text-xs px-2 py-1 rounded-md hover:bg-muted transition-colors"
              data-testid="button-clear-result"
            >
              Clear
            </button>
          </div>
          <div className="space-y-2">
            {typeof inlineAgentResult.output === "string" ? (
              <p className="text-sm whitespace-pre-wrap text-foreground">{inlineAgentResult.output}</p>
            ) : typeof inlineAgentResult.output === "object" && inlineAgentResult.output !== null ? (
              <div className="grid gap-2">
                {Object.entries(inlineAgentResult.output)
                  .filter(([, v]) => v !== null && v !== undefined && v !== "")
                  .map(([key, value]) => (
                    <div key={key} className="flex gap-2 items-start">
                      <span className="text-xs font-medium text-muted-foreground min-w-[110px] capitalize">{key.replace(/[_-]/g, " ")}:</span>
                      <span className="text-sm font-medium text-foreground">{String(value)}</span>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="text-sm text-foreground">{String(inlineAgentResult.output)}</p>
            )}
          </div>
        </div>
      )}
    </div>

    {/* Agent Action Modal — file upload + execute */}
    
    {/* AI Insights Modal */}
    <Dialog open={insightsOpen} onOpenChange={setInsightsOpen}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-purple-700 dark:text-purple-400">
            <Brain className="h-5 w-5" />
            AI Insights
          </DialogTitle>
        </DialogHeader>

        {insightsLoading && (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-purple-500" />
            <p className="text-sm text-muted-foreground">Analyzing employee data…</p>
          </div>
        )}

        {!insightsLoading && insightsData && (
          <div className="space-y-5">
            {insightsData.summary && (
              <p className="text-sm text-muted-foreground leading-relaxed border-l-2 border-purple-300 pl-3">
                {insightsData.summary}
              </p>
            )}

            {Array.isArray(insightsData.insights) && insightsData.insights.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {insightsData.insights.map((ins: any, i: number) => {
                  const iconMap: Record<string, any> = {
                    TrendingUp, Users, MapPin, Briefcase, AlertCircle, CheckCircle2, Brain,
                  };
                  const Icon = iconMap[ins.icon] || Brain;
                  const colorClass =
                    ins.type === "positive" ? "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/20"
                    : ins.type === "warning" ? "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/20"
                    : "border-purple-200 bg-purple-50 dark:border-purple-900 dark:bg-purple-950/20";
                  const iconColor =
                    ins.type === "positive" ? "text-green-600"
                    : ins.type === "warning" ? "text-amber-600"
                    : "text-purple-600";
                  return (
                    <div key={i} className={`rounded-lg border p-4 space-y-1.5 ${colorClass}`}>
                      <div className="flex items-center gap-2">
                        <Icon className={`h-4 w-4 flex-shrink-0 ${iconColor}`} />
                        <span className="text-sm font-semibold">{ins.title}</span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">{ins.description}</p>
                    </div>
                  );
                })}
              </div>
            )}

            {insightsData.snapshot && (
              <div className="border rounded-lg p-4 bg-muted/20 space-y-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Workforce Snapshot</p>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div>
                    <p className="text-2xl font-bold text-purple-700 dark:text-purple-400">{insightsData.snapshot.totalEmployees}</p>
                    <p className="text-xs text-muted-foreground">Total</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-green-600">{insightsData.snapshot.activeEmployees}</p>
                    <p className="text-xs text-muted-foreground">Active</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-amber-600">{insightsData.snapshot.inactiveEmployees}</p>
                    <p className="text-xs text-muted-foreground">Inactive</p>
                  </div>
                </div>
                {Object.keys(insightsData.snapshot.departments || {}).length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">By Department</p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(insightsData.snapshot.departments).sort((a: any, b: any) => b[1] - a[1]).slice(0, 8).map(([dept, count]: any) => (
                        <span key={dept} className="inline-flex items-center gap-1 text-xs bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 rounded-full px-2 py-0.5">
                          {dept} <span className="font-semibold">{count}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>

    {/* Monthly Attendance Modal */}
    {monthlyModal && (
      <MonthlyAttendanceModal
        key={monthlyModal.employeeId}
        employeeId={monthlyModal.employeeId}
        employeeName={monthlyModal.employeeName}
        initialMonth={new Date(attendanceNavDate + "T00:00:00")}
        open={monthlyModal !== null}
        onClose={() => setMonthlyModal(null)}
      />
    )}

    <Dialog open={agentModal.open} onOpenChange={(open) => { if (!open) { setAgentModal(m => ({ ...m, open: false })); setAgentOutput(null); } }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-purple-600" />
            {agentModal.agentName || "AI Agent"}
          </DialogTitle>
        </DialogHeader>

        {!agentOutput ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Upload a file for this agent to analyse, or provide notes and run without a file.
            </p>

            {/* File upload area */}
            <div>
              <label
                htmlFor="agent-file-input"
                className={`flex flex-col items-center gap-2 border-2 border-dashed rounded-lg p-6 cursor-pointer transition-colors
                  ${agentFile ? "border-purple-500 bg-purple-50 dark:bg-purple-950/20" : "border-muted-foreground/30 hover:border-purple-400 hover:bg-muted/30"}`}
              >
                {agentFile ? (
                  <>
                    <FileSpreadsheet className="w-8 h-8 text-purple-600" />
                    <span className="text-sm font-medium text-purple-700 dark:text-purple-300">{agentFile.name}</span>
                    <span className="text-xs text-muted-foreground">{(agentFile.size / 1024).toFixed(1)} KB — click to change</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-8 h-8 text-muted-foreground/50" />
                    <span className="text-sm text-muted-foreground">Click to upload or drag &amp; drop</span>
                    <span className="text-xs text-muted-foreground/60">.xlsx, .xls, .csv, .pdf, .txt supported</span>
                  </>
                )}
              </label>
              <input
                id="agent-file-input"
                ref={agentFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.pdf,.txt,.json"
                className="hidden"
                onChange={e => setAgentFile(e.target.files?.[0] || null)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Notes / Instructions (optional)</Label>
              <Textarea
                placeholder="Add any additional context or instructions for the agent..."
                value={agentNotes}
                onChange={e => setAgentNotes(e.target.value)}
                className="text-sm h-20 resize-none"
              />
            </div>

            <Button
              className="w-full"
              onClick={executeAgentWithFile}
              disabled={agentRunning}
              data-testid="button-run-agent"
            >
              {agentRunning ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Running agent...</>
              ) : (
                <><Sparkles className="h-4 w-4 mr-2" /> Run Agent</>
              )}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium text-green-600 dark:text-green-400">
              <CheckCircle2 className="h-4 w-4" />
              Agent completed successfully
            </div>
            <div className="border rounded-lg p-4 bg-muted/30 max-h-64 overflow-y-auto">
              {typeof agentOutput.response === "string" ? (
                <p className="text-sm whitespace-pre-wrap">{agentOutput.response}</p>
              ) : (
                <pre className="text-xs whitespace-pre-wrap">{JSON.stringify(agentOutput, null, 2)}</pre>
              )}
            </div>

            {/* Confirm button — sends output to ListingPagePopulator_Agent */}
            {(page?.content as any)?.sections?.some((s: any) => s.type === "table" || s.type === "listing") && (
              <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/20 p-3 space-y-2">
                <p className="text-xs text-blue-700 dark:text-blue-300 font-medium">
                  Review the identified components above, then confirm to populate the listing section.
                </p>
                <Button
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white"
                  onClick={confirmAndPopulateListing}
                  disabled={populatingListing}
                  data-testid="button-confirm-populate"
                >
                  {populatingListing ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Populating listing...</>
                  ) : (
                    <><CheckCircle2 className="h-4 w-4 mr-2" />Confirm &amp; Populate Listing</>
                  )}
                </Button>
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => { setAgentOutput(null); setAgentFile(null); setAgentNotes(""); }}>
                Run Again
              </Button>
              <Button variant="outline" className="flex-1" onClick={() => setAgentModal(m => ({ ...m, open: false }))}>
                Close
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>

    {/* Integration execution result dialog */}
    <Dialog open={integrationResultOpen} onOpenChange={setIntegrationResultOpen}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <div className="flex items-center gap-2">
              <Cable className="h-5 w-5 text-primary" />
              {integrationResultName} — Response
            </div>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {integrationResult && (
            <>
              <div className="flex items-center gap-2 text-sm font-medium text-green-600 dark:text-green-400">
                <CheckCircle2 className="h-4 w-4" />
                Integration executed successfully
              </div>
              {integrationResult.statusCode && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">HTTP Status:</span>
                  <Badge variant={integrationResult.statusCode < 300 ? "default" : "destructive"} className="text-xs">
                    {integrationResult.statusCode}
                  </Badge>
                </div>
              )}
              <div className="border rounded-md bg-muted/30 p-3 max-h-64 overflow-y-auto">
                <pre className="text-xs whitespace-pre-wrap">
                  {typeof integrationResult.response === "string"
                    ? integrationResult.response
                    : JSON.stringify(integrationResult.response ?? integrationResult, null, 2)}
                </pre>
              </div>
            </>
          )}
          <Button variant="outline" className="w-full" onClick={() => setIntegrationResultOpen(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* Video player dialog */}
    <Dialog open={videoModal.open} onOpenChange={open => setVideoModal(v => ({ ...v, open }))}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden" data-testid="dialog-video-player">
        <DialogHeader className="px-4 pt-4 pb-2">
          <DialogTitle className="flex items-center gap-2 text-base">
            <PlayCircle className="h-4 w-4 text-primary" />
            {videoModal.title && videoModal.title !== videoModal.url ? videoModal.title : "Video"}
          </DialogTitle>
        </DialogHeader>
        {videoModal.open && (() => {
            const { type, src } = resolveVideoEmbed(videoModal.url);
            if (type === "drive-folder") {
              return (
                <div className="w-full" style={{ height: 480 }}>
                  <iframe
                    key={src}
                    src={src}
                    className="w-full h-full border-0"
                    title="Google Drive folder"
                    data-testid="iframe-drive-folder"
                  />
                </div>
              );
            }
            if (type === "unsupported") {
              return (
                <div className="w-full aspect-video bg-black flex items-center justify-center">
                  <div className="flex flex-col items-center gap-4 text-white p-8 text-center">
                    <PlayCircle className="h-12 w-12 opacity-40" />
                    <p className="text-sm opacity-70">This link can't be played directly here.</p>
                    <a
                      href={videoModal.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 bg-white text-black rounded-md text-sm font-medium hover:bg-gray-100 transition-colors"
                      data-testid="link-open-video-external"
                    >
                      Open in new tab ↗
                    </a>
                  </div>
                </div>
              );
            }
            if (type === "file") {
              return (
                <div className="w-full aspect-video bg-black">
                  <video
                    key={src}
                    src={src}
                    controls
                    autoPlay
                    className="w-full h-full"
                    data-testid="video-native-player"
                  />
                </div>
              );
            }
            return (
              <div className="w-full aspect-video bg-black">
                <iframe
                  key={src}
                  src={src}
                  className="w-full h-full border-0"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  title="video player"
                  data-testid="iframe-video-player"
                />
              </div>
            );
          })()}
      </DialogContent>
    </Dialog>
    </>
  );
}
