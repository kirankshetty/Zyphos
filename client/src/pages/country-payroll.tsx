import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { CountryPayrollConfig } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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

export default function CountryPayrollPage() {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState(defaultFormData);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const { data: configs, isLoading } = useQuery<CountryPayrollConfig[]>({
    queryKey: ["/api/country-payroll"],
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

  function closeDialog() {
    setDialogOpen(false);
    setEditingId(null);
    setFormData(defaultFormData);
  }

  function openCreate() {
    setFormData(defaultFormData);
    setEditingId(null);
    setDialogOpen(true);
  }

  function openEdit(config: CountryPayrollConfig) {
    setEditingId(config.id);
    setFormData({
      countryCode: config.countryCode,
      countryName: config.countryName,
      currency: config.currency,
      taxStructure: JSON.stringify(config.taxStructure, null, 2),
      salaryComponents: JSON.stringify(config.salaryComponents, null, 2),
      deductions: JSON.stringify(config.deductions, null, 2),
      statutoryRequirements: JSON.stringify(config.statutoryRequirements, null, 2),
      fiscalYearStart: config.fiscalYearStart,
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

  return (
    <div className="p-6 space-y-6 overflow-auto h-full">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            Country Payroll Setup
          </h1>
          <p className="text-sm text-muted-foreground" data-testid="text-page-description">
            Manage payroll configurations for different countries
          </p>
        </div>
        <Button onClick={openCreate} data-testid="button-create-config">
          <Plus className="mr-2 h-4 w-4" />
          Add Country
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-6 w-3/4" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-4 w-1/2 mb-2" />
                <Skeleton className="h-4 w-2/3" />
              </CardContent>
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
              <Plus className="mr-2 h-4 w-4" />
              Add Country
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
                    {config.countryName}
                  </CardTitle>
                </div>
                <Badge
                  variant={config.status === "active" ? "default" : "secondary"}
                  data-testid={`badge-status-${config.id}`}
                >
                  {config.status}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="font-medium" data-testid={`text-country-code-${config.id}`}>
                    {config.countryCode}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" data-testid={`badge-currency-${config.id}`}>
                    <Banknote className="mr-1 h-3 w-3" />
                    {config.currency}
                  </Badge>
                  <Badge variant="outline" data-testid={`badge-frequency-${config.id}`}>
                    <Clock className="mr-1 h-3 w-3" />
                    {config.payFrequency}
                  </Badge>
                  <Badge variant="outline" data-testid={`badge-fiscal-${config.id}`}>
                    <CalendarDays className="mr-1 h-3 w-3" />
                    {config.fiscalYearStart}
                  </Badge>
                </div>
                <div className="flex items-center gap-1 pt-2">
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
              {editingId ? "Edit Country Payroll Config" : "Add Country Payroll Config"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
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
                <Label htmlFor="status">Status</Label>
                <Select
                  value={formData.status}
                  onValueChange={(v) => setFormData({ ...formData, status: v })}
                >
                  <SelectTrigger data-testid="select-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="fiscalYearStart">Fiscal Year Start</Label>
                <Select
                  value={formData.fiscalYearStart}
                  onValueChange={(v) => setFormData({ ...formData, fiscalYearStart: v })}
                >
                  <SelectTrigger data-testid="select-fiscal-year">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTHS.map((month) => (
                      <SelectItem key={month} value={month}>
                        {month}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="payFrequency">Pay Frequency</Label>
                <Select
                  value={formData.payFrequency}
                  onValueChange={(v) => setFormData({ ...formData, payFrequency: v })}
                >
                  <SelectTrigger data-testid="select-pay-frequency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAY_FREQUENCIES.map((freq) => (
                      <SelectItem key={freq.value} value={freq.value}>
                        {freq.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={closeDialog} data-testid="button-cancel">
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={isPending} data-testid="button-submit">
              {isPending ? "Saving..." : editingId ? "Update" : "Create"}
            </Button>
          </DialogFooter>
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
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmId(null)}
              data-testid="button-cancel-delete"
            >
              Cancel
            </Button>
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
    </div>
  );
}
