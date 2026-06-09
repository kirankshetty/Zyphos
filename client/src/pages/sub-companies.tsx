import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Company } from "@shared/schema";
import { Building2, Plus, Pencil, Trash2, Globe, Mail, Phone, MapPin } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface FormData {
  orgName: string;
  address: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  shortCode: string;
  companyProfile: string;
  clientContact: string;
  emailId: string;
  contactNumber: string;
  gstNumber: string;
  url: string;
  billingSpoc: string;
  billingAddress: string;
  shipToAddress: string;
  currency: string;
  creditsBased: boolean;
  pauseBilling: boolean;
  status: string;
  parentCompanyId: string;
}

const defaultFormData: FormData = {
  orgName: "",
  address: "",
  country: "",
  state: "",
  city: "",
  postalCode: "",
  shortCode: "",
  companyProfile: "",
  clientContact: "",
  emailId: "",
  contactNumber: "",
  gstNumber: "",
  url: "",
  billingSpoc: "",
  billingAddress: "",
  shipToAddress: "",
  currency: "INR",
  creditsBased: false,
  pauseBilling: false,
  status: "active",
  parentCompanyId: "",
};

export default function SubCompanies() {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [deletingCompanyId, setDeletingCompanyId] = useState<string | null>(null);
  const [formData, setFormData] = useState<FormData>(defaultFormData);
  const [logoFile, setLogoFile] = useState<File | null>(null);

  const { data: subCompanies, isLoading } = useQuery<Company[]>({
    queryKey: ["/api/sub-companies"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: parentCompany } = useQuery<Company>({
    queryKey: ["/api/customer-profile"],
  });

  const parentCompanyOptions = [
    ...(parentCompany ? [parentCompany] : []),
    ...(subCompanies || []),
  ];

  const createMutation = useMutation({
    mutationFn: async (fd: globalThis.FormData) => {
      const res = await fetch("/api/sub-companies/with-logo", {
        method: "POST",
        body: fd,
        credentials: "include",
      });
      if (!res.ok) {
        const text = (await res.text()) || res.statusText;
        throw new Error(`${res.status}: ${text}`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sub-companies"] });
      toast({ title: "Sub-company created successfully" });
      closeDialog();
    },
    onError: (error: Error) => {
      toast({ title: "Failed to create sub-company", description: error.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, fd }: { id: string; fd: globalThis.FormData }) => {
      const res = await fetch(`/api/sub-companies/${id}`, {
        method: "PATCH",
        body: fd,
        credentials: "include",
      });
      if (!res.ok) {
        const text = (await res.text()) || res.statusText;
        throw new Error(`${res.status}: ${text}`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sub-companies"] });
      toast({ title: "Sub-company updated successfully" });
      closeDialog();
    },
    onError: (error: Error) => {
      toast({ title: "Failed to update sub-company", description: error.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/sub-companies/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sub-companies"] });
      toast({ title: "Sub-company deleted successfully" });
      setDeleteDialogOpen(false);
      setDeletingCompanyId(null);
    },
    onError: (error: Error) => {
      toast({ title: "Failed to delete sub-company", description: error.message, variant: "destructive" });
    },
  });

  function closeDialog() {
    setDialogOpen(false);
    setEditingCompany(null);
    setFormData(defaultFormData);
    setLogoFile(null);
  }

  function openCreateDialog() {
    setEditingCompany(null);
    setFormData({ ...defaultFormData, parentCompanyId: parentCompany?.id || "" });
    setLogoFile(null);
    setDialogOpen(true);
  }

  function openEditDialog(company: Company) {
    setEditingCompany(company);
    setFormData({
      orgName: company.orgName || "",
      address: company.address || "",
      country: company.country || "",
      state: company.state || "",
      city: company.city || "",
      postalCode: company.postalCode || "",
      shortCode: company.shortCode || "",
      companyProfile: company.companyProfile || "",
      clientContact: company.clientContact || "",
      emailId: company.emailId || "",
      contactNumber: company.contactNumber || "",
      gstNumber: company.gstNumber || "",
      url: company.url || "",
      billingSpoc: company.billingSpoc || "",
      billingAddress: company.billingAddress || "",
      shipToAddress: company.shipToAddress || "",
      currency: company.currency || "INR",
      creditsBased: company.creditsBased || false,
      pauseBilling: company.pauseBilling || false,
      status: company.status || "active",
      parentCompanyId: company.parentCompanyId || "",
    });
    setLogoFile(null);
    setDialogOpen(true);
  }

  function handleSubmit(e: { preventDefault: () => void }) {
    e.preventDefault();
    const fd = new globalThis.FormData();
    fd.append("orgType", "subsidiary");
    Object.entries(formData).forEach(([key, value]) => {
      fd.append(key, String(value));
    });
    if (logoFile) {
      fd.append("companyLogo", logoFile);
    }
    if (editingCompany) {
      updateMutation.mutate({ id: editingCompany.id, fd });
    } else {
      createMutation.mutate(fd);
    }
  }

  function updateField(field: keyof FormData, value: string | boolean) {
    setFormData((prev) => ({ ...prev, [field]: value }));
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  if (isLoading) {
    return (
      <div className="p-6 space-y-4" data-testid="loading-sub-companies">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-9 w-40" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-48 w-full" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-4" data-testid="page-sub-companies">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <Building2 className="h-6 w-6" />
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">Sub-Companies</h1>
        </div>
        <Button onClick={openCreateDialog} data-testid="button-create-sub-company">
          <Plus className="h-4 w-4 mr-1" />
          Add Sub-Company
        </Button>
      </div>

      {(!subCompanies || subCompanies.length === 0) ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Building2 className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-empty-state">No sub-companies found. Create one to get started.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {subCompanies.map((company) => (
            <Card key={company.id} data-testid={`card-sub-company-${company.id}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  {company.companyLogoUrl ? (
                    <img
                      src={company.companyLogoUrl}
                      alt={company.orgName}
                      className="h-8 w-8 rounded-md object-cover"
                      data-testid={`img-logo-${company.id}`}
                    />
                  ) : (
                    <Building2 className="h-8 w-8 text-muted-foreground flex-shrink-0" />
                  )}
                  <CardTitle className="text-base truncate" data-testid={`text-company-name-${company.id}`}>
                    {company.orgName}
                  </CardTitle>
                </div>
                <Badge
                  variant={company.status === "active" ? "default" : "secondary"}
                  data-testid={`badge-status-${company.id}`}
                >
                  {company.status}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-2">
                {company.parentCompanyId && (
                  <p className="text-sm text-muted-foreground" data-testid={`text-parent-${company.id}`}>
                    Mapped to: {parentCompanyOptions.find(c => c.id === company.parentCompanyId)?.orgName || "Unknown"}
                  </p>
                )}
                {company.shortCode && (
                  <p className="text-sm text-muted-foreground" data-testid={`text-shortcode-${company.id}`}>
                    Code: {company.shortCode}
                  </p>
                )}
                <div className="flex items-center gap-1 text-sm text-muted-foreground">
                  <Mail className="h-3.5 w-3.5 flex-shrink-0" />
                  <span className="truncate" data-testid={`text-email-${company.id}`}>{company.emailId}</span>
                </div>
                {(company.country || company.city) && (
                  <div className="flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 flex-shrink-0" />
                    <span data-testid={`text-location-${company.id}`}>
                      {[company.city, company.country].filter(Boolean).join(", ")}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2 pt-2 flex-wrap">
                  <Button variant="outline" size="sm" onClick={() => openEditDialog(company)} data-testid={`button-edit-${company.id}`}>
                    <Pencil className="h-3.5 w-3.5 mr-1" />
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDeletingCompanyId(company.id);
                      setDeleteDialogOpen(true);
                    }}
                    data-testid={`button-delete-${company.id}`}
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-dialog-title">
              {editingCompany ? "Edit Sub-Company" : "Create Sub-Company"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" data-testid="form-sub-company">
            <div className="space-y-1.5">
              <Label htmlFor="parentCompanyId">Parent Company *</Label>
              <Select
                value={formData.parentCompanyId}
                onValueChange={(val) => updateField("parentCompanyId", val)}
              >
                <SelectTrigger data-testid="select-parent-company">
                  <SelectValue placeholder="Select parent company" />
                </SelectTrigger>
                <SelectContent>
                  {parentCompanyOptions.map((c) => (
                    <SelectItem key={c.id} value={c.id} data-testid={`option-parent-${c.id}`}>
                      {c.orgName}{c.id === parentCompany?.id ? " (Primary)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="orgName">Company Name *</Label>
                <Input
                  id="orgName"
                  value={formData.orgName}
                  onChange={(e) => updateField("orgName", e.target.value)}
                  required
                  data-testid="input-org-name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shortCode">Short Code</Label>
                <Input
                  id="shortCode"
                  value={formData.shortCode}
                  onChange={(e) => updateField("shortCode", e.target.value)}
                  data-testid="input-short-code"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emailId">Email ID *</Label>
                <Input
                  id="emailId"
                  type="email"
                  value={formData.emailId}
                  onChange={(e) => updateField("emailId", e.target.value)}
                  required
                  data-testid="input-email-id"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contactNumber">Contact Number</Label>
                <Input
                  id="contactNumber"
                  value={formData.contactNumber}
                  onChange={(e) => updateField("contactNumber", e.target.value)}
                  data-testid="input-contact-number"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="clientContact">Client Contact</Label>
                <Input
                  id="clientContact"
                  value={formData.clientContact}
                  onChange={(e) => updateField("clientContact", e.target.value)}
                  data-testid="input-client-contact"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gstNumber">GST Number</Label>
                <Input
                  id="gstNumber"
                  value={formData.gstNumber}
                  onChange={(e) => updateField("gstNumber", e.target.value)}
                  data-testid="input-gst-number"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="address">Address *</Label>
                <Input
                  id="address"
                  value={formData.address}
                  onChange={(e) => updateField("address", e.target.value)}
                  required
                  data-testid="input-address"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="country">Country *</Label>
                <Input
                  id="country"
                  value={formData.country}
                  onChange={(e) => updateField("country", e.target.value)}
                  required
                  data-testid="input-country"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="state">State *</Label>
                <Input
                  id="state"
                  value={formData.state}
                  onChange={(e) => updateField("state", e.target.value)}
                  required
                  data-testid="input-state"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="city">City *</Label>
                <Input
                  id="city"
                  value={formData.city}
                  onChange={(e) => updateField("city", e.target.value)}
                  required
                  data-testid="input-city"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="postalCode">Postal Code *</Label>
                <Input
                  id="postalCode"
                  value={formData.postalCode}
                  onChange={(e) => updateField("postalCode", e.target.value)}
                  required
                  data-testid="input-postal-code"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="companyProfile">Company Profile</Label>
                <Textarea
                  id="companyProfile"
                  value={formData.companyProfile}
                  onChange={(e) => updateField("companyProfile", e.target.value)}
                  data-testid="input-company-profile"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="url">URL</Label>
                <Input
                  id="url"
                  value={formData.url}
                  onChange={(e) => updateField("url", e.target.value)}
                  data-testid="input-url"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="logo">Company Logo</Label>
                <Input
                  id="logo"
                  type="file"
                  accept="image/*"
                  onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                  data-testid="input-logo"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="billingSpoc">Billing SPOC</Label>
                <Input
                  id="billingSpoc"
                  value={formData.billingSpoc}
                  onChange={(e) => updateField("billingSpoc", e.target.value)}
                  data-testid="input-billing-spoc"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="currency">Currency</Label>
                <Select value={formData.currency} onValueChange={(v) => updateField("currency", v)}>
                  <SelectTrigger data-testid="select-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INR">INR</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="EUR">EUR</SelectItem>
                    <SelectItem value="GBP">GBP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="billingAddress">Billing Address</Label>
                <Input
                  id="billingAddress"
                  value={formData.billingAddress}
                  onChange={(e) => updateField("billingAddress", e.target.value)}
                  data-testid="input-billing-address"
                />
              </div>
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="shipToAddress">Ship To Address</Label>
                <Input
                  id="shipToAddress"
                  value={formData.shipToAddress}
                  onChange={(e) => updateField("shipToAddress", e.target.value)}
                  data-testid="input-ship-to-address"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="status">Status</Label>
                <Select value={formData.status} onValueChange={(v) => updateField("status", v)}>
                  <SelectTrigger data-testid="select-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="creditsBased"
                    checked={formData.creditsBased}
                    onCheckedChange={(checked) => updateField("creditsBased", !!checked)}
                    data-testid="checkbox-credits-based"
                  />
                  <Label htmlFor="creditsBased" className="cursor-pointer">Credits Based</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="pauseBilling"
                    checked={formData.pauseBilling}
                    onCheckedChange={(checked) => updateField("pauseBilling", !!checked)}
                    data-testid="checkbox-pause-billing"
                  />
                  <Label htmlFor="pauseBilling" className="cursor-pointer">Pause Customer Billing</Label>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 flex-wrap">
              <Button type="button" variant="outline" onClick={closeDialog} data-testid="button-cancel">
                Cancel
              </Button>
              <Button type="submit" disabled={isPending} data-testid="button-submit">
                {isPending ? "Saving..." : editingCompany ? "Update" : "Create"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle data-testid="text-delete-dialog-title">Delete Sub-Company</AlertDialogTitle>
            <AlertDialogDescription data-testid="text-delete-dialog-description">
              Are you sure you want to delete this sub-company? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => { setDeletingCompanyId(null); }}
              data-testid="button-cancel-delete"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deletingCompanyId) deleteMutation.mutate(deletingCompanyId);
              }}
              disabled={deleteMutation.isPending}
              data-testid="button-confirm-delete"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
