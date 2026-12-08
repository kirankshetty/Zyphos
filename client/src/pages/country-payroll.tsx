import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import type { CountryPayrollConfig } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Globe,
  Plus,
  Pencil,
  Trash2,
  Banknote,
  CalendarDays,
  Clock,
  Sparkles,
  Calculator,
  Loader2,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Minus,
  Building2,
  FileText,
  Eye,
  Pause,
} from "lucide-react";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const PAY_FREQUENCIES = [
  { value: "monthly", label: "Monthly" },
  { value: "bi-weekly", label: "Bi-Weekly" },
  { value: "weekly", label: "Weekly" },
];

const defaultFormData = {
  countryCode: "",
  countryName: "",
  currency: "",
  taxStructure: "{}",
  salaryComponents: "[]",
  deductions: "[]",
  statutoryRequirements: "[]",
  fiscalYearStart: "January",
  payFrequency: "monthly",
  status: "active",
};

function formatAmount(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function SalaryCalculatorDialog({
  open,
  onOpenChange,
  configs,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  configs: CountryPayrollConfig[];
}) {
  const { toast } = useToast();
  const [selectedCountryId, setSelectedCountryId] = useState("");
  const [grossSalary, setGrossSalary] = useState("");
  const [payFrequency, setPayFrequency] = useState("monthly");
  const [result, setResult] = useState<any>(null);

  const selectedConfig = configs.find((c) => c.id === selectedCountryId);

  const calculateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/country-payroll/calculate-salary", {
        countryId: selectedCountryId,
        grossSalary: parseFloat(grossSalary),
        payFrequency,
      });
      return await res.json();
    },
    onSuccess: (data: any) => {
      setResult(data);
    },
    onError: (err: Error) => {
      const desc = err.message && err.message.length > 200
        ? err.message.slice(0, 200) + "…"
        : (err.message || "Please try again.");
      toast({ title: "Calculation failed", description: desc, variant: "destructive" });
    },
  });

  function handleReset() {
    setResult(null);
    setSelectedCountryId("");
    setGrossSalary("");
    setPayFrequency("monthly");
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { handleReset(); } onOpenChange(o); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2" data-testid="text-calculator-title">
            <Calculator className="h-5 w-5" />
            Salary Calculator
          </DialogTitle>
        </DialogHeader>

        {!result ? (
          <div className="space-y-5">
            <p className="text-sm text-muted-foreground">
              Select a country and enter a gross salary to compute the full salary breakdown including taxes, deductions, and net pay using AI-powered calculations.
            </p>

            <div className="space-y-2">
              <Label>Country</Label>
              <Select value={selectedCountryId} onValueChange={(v) => { setSelectedCountryId(v); const c = configs.find(cfg => cfg.id === v); if (c) setPayFrequency(c.payFrequency); }}>
                <SelectTrigger data-testid="select-calc-country">
                  <SelectValue placeholder="Select a country..." />
                </SelectTrigger>
                <SelectContent>
                  {configs.filter((c) => c.status === "active").map((c) => (
                    <SelectItem key={c.id} value={c.id} data-testid={`option-calc-country-${c.id}`}>
                      {c.countryName} ({c.countryCode}) — {c.currency}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Gross Salary {selectedConfig ? `(${selectedConfig.currency})` : ""}</Label>
                <Input
                  type="number"
                  min="0"
                  step="100"
                  value={grossSalary}
                  onChange={(e) => setGrossSalary(e.target.value)}
                  placeholder="e.g. 50000"
                  data-testid="input-calc-gross-salary"
                />
              </div>
              <div className="space-y-2">
                <Label>Pay Frequency</Label>
                <Select value={payFrequency} onValueChange={setPayFrequency}>
                  <SelectTrigger data-testid="select-calc-frequency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAY_FREQUENCIES.map((f) => (
                      <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button
              className="w-full"
              onClick={() => calculateMutation.mutate()}
              disabled={!selectedCountryId || !grossSalary || calculateMutation.isPending}
              data-testid="button-calculate-salary"
            >
              {calculateMutation.isPending ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Calculating with AI...</>
              ) : (
                <><Calculator className="h-4 w-4 mr-2" />Calculate Salary</>
              )}
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">
                  {selectedConfig?.countryName} ({selectedConfig?.countryCode}) • {payFrequency} pay
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={handleReset} data-testid="button-new-calculation">
                New Calculation
              </Button>
            </div>

            {result.summary && (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <Card>
                  <CardContent className="py-3 px-4">
                    <p className="text-xs text-muted-foreground">Gross Salary</p>
                    <p className="text-lg font-bold" data-testid="text-result-gross">
                      {formatAmount(result.summary.grossSalary, result.summary.currency)}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="py-3 px-4">
                    <p className="text-xs text-muted-foreground">Total Deductions</p>
                    <p className="text-lg font-bold text-red-600" data-testid="text-result-deductions">
                      {formatAmount(result.summary.totalDeductions, result.summary.currency)}
                    </p>
                  </CardContent>
                </Card>
                <Card className="border-primary">
                  <CardContent className="py-3 px-4">
                    <p className="text-xs text-muted-foreground">Net Salary</p>
                    <p className="text-lg font-bold text-primary" data-testid="text-result-net">
                      {formatAmount(result.summary.netSalary, result.summary.currency)}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="py-3 px-4">
                    <p className="text-xs text-muted-foreground">Total Tax</p>
                    <p className="text-lg font-bold" data-testid="text-result-tax">
                      {formatAmount(result.summary.totalTax, result.summary.currency)}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="py-3 px-4">
                    <p className="text-xs text-muted-foreground">Employer Cost</p>
                    <p className="text-lg font-bold" data-testid="text-result-employer-cost">
                      {formatAmount(result.summary.employerCost, result.summary.currency)}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="py-3 px-4">
                    <p className="text-xs text-muted-foreground">Total Earnings</p>
                    <p className="text-lg font-bold" data-testid="text-result-earnings">
                      {formatAmount(result.summary.totalEarnings, result.summary.currency)}
                    </p>
                  </CardContent>
                </Card>
              </div>
            )}

            {result.earnings && result.earnings.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-green-600" />Earnings Breakdown
                </h4>
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Component</th>
                        <th className="px-3 py-2 text-left font-medium">Type</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                        <th className="px-3 py-2 text-center font-medium">Taxable</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.earnings.map((e: any, i: number) => (
                        <tr key={i} className="border-t" data-testid={`row-earning-${i}`}>
                          <td className="px-3 py-2">{e.name}</td>
                          <td className="px-3 py-2"><Badge variant="outline" className="text-xs">{e.type}</Badge></td>
                          <td className="px-3 py-2 text-right font-mono">{formatAmount(e.amount, result.summary.currency)}</td>
                          <td className="px-3 py-2 text-center">{e.taxable ? "Yes" : "No"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {result.employeeDeductions && result.employeeDeductions.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-red-600" />Employee Deductions
                </h4>
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Deduction</th>
                        <th className="px-3 py-2 text-left font-medium">Type</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.employeeDeductions.map((d: any, i: number) => (
                        <tr key={i} className="border-t" data-testid={`row-deduction-${i}`}>
                          <td className="px-3 py-2">{d.name}</td>
                          <td className="px-3 py-2"><Badge variant={d.type === "statutory" ? "default" : "secondary"} className="text-xs">{d.type}</Badge></td>
                          <td className="px-3 py-2 text-right font-mono text-red-600">{formatAmount(d.amount, result.summary.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {result.taxBreakdown && result.taxBreakdown.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                  <FileText className="h-4 w-4" />Tax Breakdown
                </h4>
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Description</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.taxBreakdown.map((t: any, i: number) => (
                        <tr key={i} className="border-t" data-testid={`row-tax-${i}`}>
                          <td className="px-3 py-2">{t.description}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatAmount(t.amount, result.summary.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {result.employerContributions && result.employerContributions.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                  <Building2 className="h-4 w-4" />Employer Contributions
                </h4>
                <div className="border rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Contribution</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.employerContributions.map((c: any, i: number) => (
                        <tr key={i} className="border-t" data-testid={`row-employer-${i}`}>
                          <td className="px-3 py-2">{c.name}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatAmount(c.amount, result.summary.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {result.annualProjection && (
              <div>
                <h4 className="text-sm font-semibold mb-2">Annual Projection</h4>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg border bg-muted/30">
                    <p className="text-xs text-muted-foreground">Gross Annual</p>
                    <p className="font-semibold" data-testid="text-annual-gross">{formatAmount(result.annualProjection.grossAnnual, result.summary.currency)}</p>
                  </div>
                  <div className="p-3 rounded-lg border bg-muted/30">
                    <p className="text-xs text-muted-foreground">Net Annual</p>
                    <p className="font-semibold text-primary" data-testid="text-annual-net">{formatAmount(result.annualProjection.netAnnual, result.summary.currency)}</p>
                  </div>
                  <div className="p-3 rounded-lg border bg-muted/30">
                    <p className="text-xs text-muted-foreground">Tax Annual</p>
                    <p className="font-semibold" data-testid="text-annual-tax">{formatAmount(result.annualProjection.totalTaxAnnual, result.summary.currency)}</p>
                  </div>
                  <div className="p-3 rounded-lg border bg-muted/30">
                    <p className="text-xs text-muted-foreground">Deductions Annual</p>
                    <p className="font-semibold" data-testid="text-annual-deductions">{formatAmount(result.annualProjection.totalDeductionsAnnual, result.summary.currency)}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type PayrollSubscription = {
  id: string;
  configId: string;
  companyId: string;
  subscribedAt: string;
};

export default function CountryPayrollPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isPlatformUser = !!(user as any)?._isPlatformUser;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState(defaultFormData);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [generatingFor, setGeneratingFor] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<"prompt" | "manual">("prompt");
  const [aiPrompt, setAiPrompt] = useState("");
  const [documentContent, setDocumentContent] = useState("");
  const [showDocumentInput, setShowDocumentInput] = useState(false);
  const [aiGeneratedPreview, setAiGeneratedPreview] = useState<any>(null);

  const { data: configs, isLoading } = useQuery<CountryPayrollConfig[]>({
    queryKey: [isPlatformUser ? "/api/country-payroll/published" : "/api/country-payroll"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: mySubscriptions = [] } = useQuery<PayrollSubscription[]>({
    queryKey: ["/api/payroll-config-subscriptions/my"],
    enabled: isPlatformUser,
  });

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      await apiRequest("POST", "/api/country-payroll", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll"] });
      toast({ title: "Country payroll config created" });
      closeDialog();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Record<string, unknown> }) => {
      await apiRequest("PATCH", `/api/country-payroll/${id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll"] });
      toast({ title: "Country payroll config updated" });
      closeDialog();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/country-payroll/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll"] });
      toast({ title: "Country payroll config deleted" });
      setDeleteConfirmId(null);
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const subscribeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/country-payroll/${id}/subscribe`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll-config-subscriptions/my"] });
      toast({ title: "Subscribed to payroll config" });
    },
    onError: (err: Error) =>
      toast({ title: err.message || "Failed to subscribe", variant: "destructive" }),
  });

  const unsubscribeMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/country-payroll/${id}/subscribe`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payroll-config-subscriptions/my"] });
      toast({ title: "Unsubscribed from payroll config" });
    },
    onError: () =>
      toast({ title: "Failed to unsubscribe", variant: "destructive" }),
  });

  const copyMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/country-payroll/${id}/copy`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll/published"] });
      toast({ title: "Payroll config copied as local copy" });
    },
    onError: (err: Error) =>
      toast({ title: err.message || "Failed to copy", variant: "destructive" }),
  });

  const publishMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/country-payroll/${id}/publish`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll"] });
      toast({ title: "Payroll config published" });
    },
    onError: (err: Error) =>
      toast({ title: err.message || "Failed to publish", variant: "destructive" }),
  });

  const pauseMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/country-payroll/${id}/pause`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll"] });
      toast({ title: "Payroll config paused" });
    },
    onError: (err: Error) =>
      toast({ title: err.message || "Failed to pause", variant: "destructive" }),
  });

  const generateEngineMutation = useMutation({
    mutationFn: async (config: CountryPayrollConfig) => {
      setGeneratingFor(config.id);
      const res = await apiRequest("POST", "/api/country-payroll/generate-engine", {
        countryCode: config.countryCode,
        countryName: config.countryName,
        currency: config.currency,
        payFrequency: config.payFrequency,
      });
      const engine = await res.json();
      await apiRequest("PATCH", `/api/country-payroll/${config.id}`, {
        taxStructure: engine.taxStructure,
        salaryComponents: engine.salaryComponents,
        deductions: engine.deductions,
        statutoryRequirements: engine.statutoryRequirements,
      });
      return config.id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/country-payroll"] });
      toast({ title: "Pay calculation engine generated", description: "Tax structure, salary components, deductions, and statutory requirements have been updated with AI-generated data." });
      setGeneratingFor(null);
    },
    onError: (err: Error) => {
      toast({ title: "Generation failed", description: err.message, variant: "destructive" });
      setGeneratingFor(null);
    },
  });

  const generateFromPromptMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/country-payroll/generate-from-prompt", {
        prompt: aiPrompt,
        documentContent: documentContent || undefined,
      });
      return await res.json();
    },
    onSuccess: (result: any) => {
      setAiGeneratedPreview(result);
      setFormData({
        countryCode: result.countryCode || "",
        countryName: result.countryName || "",
        currency: result.currency || "",
        taxStructure: JSON.stringify(result.taxStructure || {}, null, 2),
        salaryComponents: JSON.stringify(result.salaryComponents || [], null, 2),
        deductions: JSON.stringify(result.deductions || [], null, 2),
        statutoryRequirements: JSON.stringify(result.statutoryRequirements || [], null, 2),
        fiscalYearStart: result.fiscalYearStart || "January",
        payFrequency: result.payFrequency || "monthly",
        status: "active",
      });
      setCreateMode("manual");
      toast({ title: "Configuration generated", description: "Review the generated configuration below and save when ready." });
    },
    onError: (err: Error) => {
      toast({ title: "Generation failed", description: err.message, variant: "destructive" });
    },
  });

  const generateForFormMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/country-payroll/generate-engine", {
        countryCode: formData.countryCode,
        countryName: formData.countryName,
        currency: formData.currency,
        payFrequency: formData.payFrequency,
      });
      return await res.json();
    },
    onSuccess: (engine: any) => {
      setFormData({
        ...formData,
        taxStructure: JSON.stringify(engine.taxStructure, null, 2),
        salaryComponents: JSON.stringify(engine.salaryComponents, null, 2),
        deductions: JSON.stringify(engine.deductions, null, 2),
        statutoryRequirements: JSON.stringify(engine.statutoryRequirements, null, 2),
      });
      toast({ title: "Engine generated", description: "Review the generated configuration below before saving." });
    },
    onError: (err: Error) => {
      toast({ title: "Generation failed", description: err.message, variant: "destructive" });
    },
  });

  function closeDialog() {
    setDialogOpen(false);
    setEditingId(null);
    setFormData(defaultFormData);
    setCreateMode("prompt");
    setAiPrompt("");
    setDocumentContent("");
    setShowDocumentInput(false);
    setAiGeneratedPreview(null);
  }

  function openCreate() {
    setFormData(defaultFormData);
    setEditingId(null);
    setCreateMode("prompt");
    setAiPrompt("");
    setDocumentContent("");
    setShowDocumentInput(false);
    setAiGeneratedPreview(null);
    setDialogOpen(true);
  }

  function openEdit(config: CountryPayrollConfig) {
    setEditingId(config.id);
    setCreateMode("manual");
    setFormData({
      countryCode: config.countryCode,
      countryName: config.countryName,
      currency: config.currency || "",
      taxStructure: JSON.stringify(config.taxStructure, null, 2),
      salaryComponents: JSON.stringify(config.salaryComponents, null, 2),
      deductions: JSON.stringify(config.deductions, null, 2),
      statutoryRequirements: JSON.stringify(config.statutoryRequirements, null, 2),
      fiscalYearStart: config.fiscalYearStart || "January",
      payFrequency: config.payFrequency,
      status: config.status,
    });
    setDialogOpen(true);
  }

  function handleSubmit() {
    let taxStructure, salaryComponents, deductions, statutoryRequirements;
    try {
      taxStructure = JSON.parse(formData.taxStructure);
      salaryComponents = JSON.parse(formData.salaryComponents);
      deductions = JSON.parse(formData.deductions);
      statutoryRequirements = JSON.parse(formData.statutoryRequirements);
    } catch {
      toast({ title: "Invalid JSON", description: "Please check your JSON fields", variant: "destructive" });
      return;
    }

    const payload = {
      countryCode: formData.countryCode,
      countryName: formData.countryName,
      currency: formData.currency,
      taxStructure,
      salaryComponents,
      deductions,
      statutoryRequirements,
      fiscalYearStart: formData.fiscalYearStart,
      payFrequency: formData.payFrequency,
      status: formData.status,
    };

    if (editingId) {
      updateMutation.mutate({ id: editingId, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  function hasEngineData(config: CountryPayrollConfig) {
    const tax = config.taxStructure as any;
    const comps = config.salaryComponents as any;
    return (tax && Object.keys(tax).length > 0 && JSON.stringify(tax) !== "{}") ||
           (Array.isArray(comps) && comps.length > 0);
  }

  return (
    <div className="p-6 space-y-6 overflow-auto h-full">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            Multi Country Payroll Setup
          </h1>
          <p className="text-sm text-muted-foreground" data-testid="text-page-description">
            Manage payroll configurations for different countries with AI-powered calculation engines
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setCalculatorOpen(true)} disabled={!configs?.length} data-testid="button-salary-calculator">
            <Calculator className="mr-2 h-4 w-4" />
            Salary Calculator
          </Button>
          <Button onClick={openCreate} data-testid="button-create-config">
            <Plus className="mr-2 h-4 w-4" />
            Add Country
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardHeader><Skeleton className="h-6 w-3/4" /></CardHeader>
              <CardContent><Skeleton className="h-4 w-1/2 mb-2" /><Skeleton className="h-4 w-2/3" /></CardContent>
            </Card>
          ))}
        </div>
      ) : !configs?.length ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Globe className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-empty-state">
              No country payroll configurations yet
            </p>
            <Button className="mt-4" onClick={openCreate} data-testid="button-empty-create">
              <Plus className="mr-2 h-4 w-4" />Add Country
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {configs.map((config) => (
            <Card key={config.id} data-testid={`card-country-${config.id}`}>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Globe className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  <CardTitle className="text-base truncate" data-testid={`text-country-name-${config.id}`}>
                    {config.countryName.replace(" (Local Copy)", "")}
                  </CardTitle>
                  {isPlatformUser && (config as any).companyId && (
                    <Badge variant="outline" className="text-xs shrink-0 border-blue-500 text-blue-600" data-testid={`badge-local-copy-${config.id}`}>
                      Local Copy
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {!isPlatformUser && (
                    <Badge
                      variant={(config as any).publishStatus === "published" ? "default" : "outline"}
                      className={(config as any).publishStatus === "published" ? "bg-green-600" : ""}
                      data-testid={`badge-publish-${config.id}`}
                    >
                      {(config as any).publishStatus === "published" ? "Published" : (config as any).publishStatus === "paused" ? "Paused" : "Draft"}
                    </Badge>
                  )}
                  <Badge
                    variant={config.status === "active" ? "default" : "secondary"}
                    data-testid={`badge-status-${config.id}`}
                  >
                    {config.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="font-medium" data-testid={`text-country-code-${config.id}`}>
                    {config.countryCode}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {config.currency && (
                    <Badge variant="outline" data-testid={`badge-currency-${config.id}`}>
                      <Banknote className="mr-1 h-3 w-3" />{config.currency}
                    </Badge>
                  )}
                  <Badge variant="outline" data-testid={`badge-frequency-${config.id}`}>
                    <Clock className="mr-1 h-3 w-3" />{config.payFrequency}
                  </Badge>
                  {config.fiscalYearStart && (
                    <Badge variant="outline" data-testid={`badge-fiscal-${config.id}`}>
                      <CalendarDays className="mr-1 h-3 w-3" />{config.fiscalYearStart}
                    </Badge>
                  )}
                </div>

                {hasEngineData(config) && (
                  <Badge variant="secondary" className="text-xs" data-testid={`badge-engine-${config.id}`}>
                    <Sparkles className="mr-1 h-3 w-3" />Engine configured
                  </Badge>
                )}

                <div className="flex items-center gap-1 pt-2 flex-wrap">
                  {isPlatformUser ? (
                    (config as any).companyId ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => generateEngineMutation.mutate(config)}
                          disabled={generatingFor === config.id || generateEngineMutation.isPending}
                          data-testid={`button-generate-engine-local-${config.id}`}
                        >
                          {generatingFor === config.id ? (
                            <><Loader2 className="h-3 w-3 mr-1 animate-spin" />Generating...</>
                          ) : (
                            <><Sparkles className="h-3 w-3 mr-1" />AI Engine</>
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(config)}
                          data-testid={`button-edit-local-${config.id}`}
                        >
                          <Pencil className="h-3 w-3 mr-1" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteConfirmId(config.id)}
                          data-testid={`button-delete-local-${config.id}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </>
                    ) : (
                      <>
                        {mySubscriptions.some(s => s.configId === config.id) ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => unsubscribeMutation.mutate(config.id)}
                            disabled={unsubscribeMutation.isPending}
                            data-testid={`button-unsubscribe-${config.id}`}
                          >
                            {unsubscribeMutation.isPending ? "Unsubscribing..." : "Unsubscribe"}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => subscribeMutation.mutate(config.id)}
                            disabled={subscribeMutation.isPending}
                            data-testid={`button-subscribe-${config.id}`}
                          >
                            {subscribeMutation.isPending ? "Subscribing..." : "Subscribe"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => copyMutation.mutate(config.id)}
                          disabled={copyMutation.isPending}
                          data-testid={`button-copy-${config.id}`}
                        >
                          {copyMutation.isPending ? "Copying..." : "Copy"}
                        </Button>
                      </>
                    )
                  ) : (
                    <>
                      {(config as any).publishStatus === "published" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => pauseMutation.mutate(config.id)}
                          disabled={pauseMutation.isPending}
                          data-testid={`button-pause-${config.id}`}
                        >
                          <Pause className="h-3 w-3 mr-1" />
                          {pauseMutation.isPending ? "Pausing..." : "Pause"}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => publishMutation.mutate(config.id)}
                          disabled={publishMutation.isPending}
                          data-testid={`button-publish-${config.id}`}
                        >
                          <Eye className="h-3 w-3 mr-1" />
                          {publishMutation.isPending ? "Publishing..." : "Publish"}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => generateEngineMutation.mutate(config)}
                        disabled={generatingFor === config.id || generateEngineMutation.isPending}
                        data-testid={`button-generate-engine-${config.id}`}
                      >
                        {generatingFor === config.id ? (
                          <><Loader2 className="h-3 w-3 mr-1 animate-spin" />Generating...</>
                        ) : (
                          <><Sparkles className="h-3 w-3 mr-1" />AI Engine</>
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => openEdit(config)}
                        data-testid={`button-edit-${config.id}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setDeleteConfirmId(config.id)}
                        data-testid={`button-delete-${config.id}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-dialog-title">
              {editingId ? "Edit Multi Country Payroll Config" : "Add Multi Country Payroll Config"}
            </DialogTitle>
          </DialogHeader>

          {!editingId && createMode === "prompt" ? (
            <div className="space-y-4">
              <div className="rounded-lg border bg-primary/5 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-primary" />
                  <p className="font-medium text-sm">AI-Powered Configuration</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  Describe the country payroll you want to set up. The AI will generate tax structures, salary components, deductions, and statutory requirements.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="aiPrompt">Describe your payroll configuration</Label>
                <Textarea
                  id="aiPrompt"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  rows={4}
                  placeholder="e.g. Create a payroll configuration for India with all statutory deductions like PF, ESI, Professional Tax, and income tax slabs under the new tax regime. Include HRA, DA, and other standard allowances."
                  data-testid="textarea-ai-prompt"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-sm">Reference Document (optional)</Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowDocumentInput(!showDocumentInput)}
                      data-testid="button-toggle-document"
                    >
                      <FileText className="h-3.5 w-3.5 mr-1" />
                      {showDocumentInput ? "Hide" : "Import / Paste Document"}
                    </Button>
                  </div>
                </div>
                {showDocumentInput && (
                  <Textarea
                    value={documentContent}
                    onChange={(e) => setDocumentContent(e.target.value)}
                    rows={6}
                    placeholder="Paste your payroll specifications, government gazette content, tax rules document, or any reference material here..."
                    className="font-mono text-sm"
                    data-testid="textarea-document-content"
                  />
                )}
              </div>

              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => { setCreateMode("manual"); }} data-testid="button-switch-manual">
                  Manual Entry
                </Button>
                <Button variant="outline" onClick={closeDialog} data-testid="button-cancel">Cancel</Button>
                <Button
                  onClick={() => generateFromPromptMutation.mutate()}
                  disabled={(!aiPrompt.trim() && !documentContent.trim()) || generateFromPromptMutation.isPending}
                  data-testid="button-generate-config"
                >
                  {generateFromPromptMutation.isPending ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Generating...</>
                  ) : (
                    <><Sparkles className="h-4 w-4 mr-2" />Generate Configuration</>
                  )}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-4">
              {aiGeneratedPreview && !editingId && (
                <div className="rounded-lg border border-green-200 bg-green-50 dark:bg-green-950/20 dark:border-green-800 p-3 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-green-600 flex-shrink-0" />
                  <p className="text-sm text-green-700 dark:text-green-400">AI-generated configuration — review and edit before saving.</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="countryCode">Country Code</Label>
                  <Input
                    id="countryCode"
                    value={formData.countryCode}
                    onChange={(e) => setFormData({ ...formData, countryCode: e.target.value })}
                    placeholder="e.g. US, IN, GB"
                    data-testid="input-country-code"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="countryName">Country Name</Label>
                  <Input
                    id="countryName"
                    value={formData.countryName}
                    onChange={(e) => setFormData({ ...formData, countryName: e.target.value })}
                    placeholder="e.g. United States"
                    data-testid="input-country-name"
                  />
                </div>
              </div>

              {editingId && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="currency">Currency</Label>
                    <Input
                      id="currency"
                      value={formData.currency}
                      onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                      placeholder="e.g. USD, INR, GBP"
                      data-testid="input-currency"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="fiscalYearStart">Fiscal Year Start</Label>
                    <Select
                      value={formData.fiscalYearStart}
                      onValueChange={(v) => setFormData({ ...formData, fiscalYearStart: v })}
                    >
                      <SelectTrigger data-testid="select-fiscal-year"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MONTHS.map((month) => (
                          <SelectItem key={month} value={month}>{month}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="payFrequency">Pay Frequency</Label>
                  <Select
                    value={formData.payFrequency}
                    onValueChange={(v) => setFormData({ ...formData, payFrequency: v })}
                  >
                    <SelectTrigger data-testid="select-pay-frequency"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PAY_FREQUENCIES.map((freq) => (
                        <SelectItem key={freq.value} value={freq.value}>{freq.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="status">Status</Label>
                  <Select
                    value={formData.status}
                    onValueChange={(v) => setFormData({ ...formData, status: v })}
                  >
                    <SelectTrigger data-testid="select-status"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <Separator />

              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Payroll Engine Configuration</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => generateForFormMutation.mutate()}
                  disabled={!formData.countryCode || !formData.countryName || generateForFormMutation.isPending}
                  data-testid="button-generate-in-form"
                >
                  {generateForFormMutation.isPending ? (
                    <><Loader2 className="h-3 w-3 mr-1 animate-spin" />Generating...</>
                  ) : (
                    <><Sparkles className="h-3 w-3 mr-1" />Generate with AI</>
                  )}
                </Button>
              </div>

              <div className="space-y-2">
                <Label htmlFor="taxStructure">Tax Structure (JSON)</Label>
                <Textarea
                  id="taxStructure"
                  value={formData.taxStructure}
                  onChange={(e) => setFormData({ ...formData, taxStructure: e.target.value })}
                  rows={4}
                  className="font-mono text-sm"
                  data-testid="textarea-tax-structure"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="salaryComponents">Salary Components (JSON)</Label>
                <Textarea
                  id="salaryComponents"
                  value={formData.salaryComponents}
                  onChange={(e) => setFormData({ ...formData, salaryComponents: e.target.value })}
                  rows={4}
                  className="font-mono text-sm"
                  data-testid="textarea-salary-components"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="deductions">Deductions (JSON)</Label>
                <Textarea
                  id="deductions"
                  value={formData.deductions}
                  onChange={(e) => setFormData({ ...formData, deductions: e.target.value })}
                  rows={4}
                  className="font-mono text-sm"
                  data-testid="textarea-deductions"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="statutoryRequirements">Statutory Requirements (JSON)</Label>
                <Textarea
                  id="statutoryRequirements"
                  value={formData.statutoryRequirements}
                  onChange={(e) => setFormData({ ...formData, statutoryRequirements: e.target.value })}
                  rows={4}
                  className="font-mono text-sm"
                  data-testid="textarea-statutory-requirements"
                />
              </div>

              <DialogFooter className="gap-2">
                {!editingId && (
                  <Button variant="ghost" onClick={() => { setCreateMode("prompt"); setAiGeneratedPreview(null); }} data-testid="button-back-to-prompt">
                    Back to AI Prompt
                  </Button>
                )}
                <Button variant="outline" onClick={closeDialog} data-testid="button-cancel">Cancel</Button>
                <Button onClick={handleSubmit} disabled={isPending} data-testid="button-submit">
                  {isPending ? "Saving..." : editingId ? "Update" : "Create"}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteConfirmId} onOpenChange={(open) => { if (!open) setDeleteConfirmId(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle data-testid="text-delete-title">Delete Configuration</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground" data-testid="text-delete-message">
            Are you sure you want to delete this country payroll configuration? This action cannot be undone.
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)} data-testid="button-cancel-delete">Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmId && deleteMutation.mutate(deleteConfirmId)}
              disabled={deleteMutation.isPending}
              data-testid="button-confirm-delete"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {configs && (
        <SalaryCalculatorDialog
          open={calculatorOpen}
          onOpenChange={setCalculatorOpen}
          configs={configs}
        />
      )}
    </div>
  );
}
