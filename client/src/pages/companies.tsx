import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import type { Company } from "@shared/schema";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import {
  Plus, Building2, Globe, Mail, Phone, MapPin, FileText,
  MoreVertical, CreditCard, Search, Link2, Copy
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";

export default function CompaniesPage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [search, setSearch] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const { toast } = useToast();

  const { data: companies = [], isLoading } = useQuery<Company[]>({
    queryKey: ["/api/companies"],
    select: (res: any) => Array.isArray(res) ? res : res?.data ?? [],
  });

  const createMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      const res = await fetch("/api/companies", {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to create company");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      setDialogOpen(false);
      setEditingCompany(null);
      toast({ title: "Company added successfully" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, formData }: { id: string; formData: FormData }) => {
      const res = await fetch(`/api/companies/${id}`, {
        method: "PATCH",
        body: formData,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Failed to update company");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      setDialogOpen(false);
      setEditingCompany(null);
      toast({ title: "Company updated successfully" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/companies/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      toast({ title: "Company removed" });
    },
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (editingCompany) {
      updateMutation.mutate({ id: editingCompany.id, formData: fd });
    } else {
      createMutation.mutate(fd);
    }
  };

  const filtered = companies.filter(c =>
    `${c.orgName} ${c.city} ${c.emailId}`.toLowerCase().includes(search.toLowerCase())
  );

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-32" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="companies-page">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-companies-title">Companies</h1>
          <p className="text-muted-foreground text-sm mt-1">Manage organisation details and billing</p>
        </div>
        <Button onClick={() => { setEditingCompany(null); setDialogOpen(true); }} data-testid="button-add-company">
          <Plus className="w-4 h-4 mr-2" /> Add Company
        </Button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Search companies..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
          data-testid="input-search-companies"
        />
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Building2 className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
            <h3 className="font-medium">No companies found</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {search ? "Try adjusting your search" : "Add your first company to get started"}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map(company => (
            <Card key={company.id} className="hover-elevate" data-testid={`card-company-${company.id}`}>
              <CardContent className="pt-5 pb-4">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-center gap-3">
                    <Avatar className="w-10 h-10 rounded-md">
                      {company.companyLogoUrl ? (
                        <AvatarImage src={company.companyLogoUrl} alt={company.orgName} />
                      ) : null}
                      <AvatarFallback className="rounded-md bg-primary/10 text-primary text-sm font-semibold">
                        {company.orgName.substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{company.orgName}</p>
                      <p className="text-xs text-muted-foreground capitalize">{company.orgType}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={company.status === "active" ? "default" : "secondary"}>
                      {company.status}
                    </Badge>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" data-testid={`button-menu-company-${company.id}`}>
                          <MoreVertical className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => { setEditingCompany(company); setDialogOpen(true); }}
                          data-testid={`button-edit-company-${company.id}`}
                        >
                          Edit Company
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => setPendingDeleteId(company.id)}
                          data-testid={`button-delete-company-${company.id}`}
                        >
                          Delete Company
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{company.city}, {company.state}, {company.country}</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Mail className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{company.emailId}</span>
                  </div>
                  {company.url && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Globe className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate">{company.url}</span>
                    </div>
                  )}
                  {company.contactNumber && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Phone className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{company.contactNumber}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary" className="capitalize">{company.customerType}</Badge>
                    <span className="text-muted-foreground">{company.currency}</span>
                  </div>
                  {company.gstNumber && (
                    <span className="text-muted-foreground flex items-center gap-1">
                      <FileText className="w-3 h-3" /> {company.gstNumber}
                    </span>
                  )}
                </div>

                {company.shortCode && (
                  <div className="mt-3 pt-3 border-t">
                    <div className="flex items-center gap-2 text-xs">
                      <Link2 className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                      <span className="text-muted-foreground truncate" data-testid={`text-login-url-${company.id}`}>
                        {window.location.origin}/{company.shortCode.toLowerCase()}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 flex-shrink-0"
                        onClick={() => {
                          navigator.clipboard.writeText(`${window.location.origin}/${company.shortCode!.toLowerCase()}`);
                          toast({ title: "Login URL copied to clipboard" });
                        }}
                        data-testid={`button-copy-url-${company.id}`}
                      >
                        <Copy className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) setEditingCompany(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-company-dialog-title">{editingCompany ? "Edit Company" : "Add New Company"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} key={editingCompany?.id || "create"} className="space-y-5">
            <Tabs defaultValue="basic">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="basic">Basic Info</TabsTrigger>
                <TabsTrigger value="contact">Contact</TabsTrigger>
                <TabsTrigger value="billing">Billing</TabsTrigger>
              </TabsList>

              <TabsContent value="basic" forceMount className="space-y-4 mt-4 data-[state=inactive]:hidden">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="orgName">Organisation Name *</Label>
                    <Input id="orgName" name="orgName" required defaultValue={editingCompany?.orgName || ""} data-testid="input-org-name" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="orgType">Organisation Type *</Label>
                    <select name="orgType" id="orgType" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" required defaultValue={editingCompany?.orgType || "private"} data-testid="select-org-type">
                      <option value="private">Private Limited</option>
                      <option value="public">Public Limited</option>
                      <option value="partnership">Partnership</option>
                      <option value="llp">LLP</option>
                      <option value="proprietorship">Proprietorship</option>
                      <option value="ngo">NGO</option>
                      <option value="government">Government</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="shortCode">Short Code</Label>
                  <Input id="shortCode" name="shortCode" placeholder="e.g. hfactor" defaultValue={editingCompany?.shortCode || ""} data-testid="input-short-code" />
                  <p className="text-xs text-muted-foreground">Used to generate a unique login URL for this company's users</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="companyProfile">Company Profile</Label>
                  <Textarea name="companyProfile" id="companyProfile" className="resize-none" rows={2} defaultValue={editingCompany?.companyProfile || ""} data-testid="input-company-profile" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="companyLogo">Company Logo</Label>
                  <Input name="companyLogo" id="companyLogo" type="file" accept="image/*" data-testid="input-company-logo" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="url">Website URL</Label>
                    <Input name="url" id="url" placeholder="https://example.com" defaultValue={editingCompany?.url || ""} data-testid="input-url" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="gstNumber">GST Number</Label>
                    <Input name="gstNumber" id="gstNumber" defaultValue={editingCompany?.gstNumber || ""} data-testid="input-gst" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="status">Status *</Label>
                  <select name="status" id="status" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" required defaultValue={editingCompany?.status || "active"} data-testid="select-status">
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </TabsContent>

              <TabsContent value="contact" forceMount className="space-y-4 mt-4 data-[state=inactive]:hidden">
                <div className="space-y-1.5">
                  <Label htmlFor="address">Address *</Label>
                  <Textarea name="address" id="address" className="resize-none" rows={2} defaultValue={editingCompany?.address || ""} data-testid="input-address" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="country">Country *</Label>
                    <Input name="country" id="country" defaultValue={editingCompany?.country || ""} data-testid="input-country" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="state">State *</Label>
                    <Input name="state" id="state" defaultValue={editingCompany?.state || ""} data-testid="input-state" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="city">City *</Label>
                    <Input name="city" id="city" defaultValue={editingCompany?.city || ""} data-testid="input-city" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="postalCode">Postal Code *</Label>
                    <Input name="postalCode" id="postalCode" defaultValue={editingCompany?.postalCode || ""} data-testid="input-postal" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="emailId">Email ID *</Label>
                    <Input name="emailId" id="emailId" type="email" defaultValue={editingCompany?.emailId || ""} data-testid="input-company-email" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="contactNumber">Contact Number</Label>
                    <Input name="contactNumber" id="contactNumber" defaultValue={editingCompany?.contactNumber || ""} data-testid="input-contact-number" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="clientContact">Client Contact Person</Label>
                  <Input name="clientContact" id="clientContact" defaultValue={editingCompany?.clientContact || ""} data-testid="input-client-contact" />
                </div>
              </TabsContent>

              <TabsContent value="billing" forceMount className="space-y-4 mt-4 data-[state=inactive]:hidden">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="customerType">Customer Type *</Label>
                    <select name="customerType" id="customerType" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" defaultValue={editingCompany?.customerType || "trial"} data-testid="select-customer-type">
                      <option value="trial">Trial</option>
                      <option value="paying">Paying Customer</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="currency">Currency *</Label>
                    <select name="currency" id="currency" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" defaultValue={editingCompany?.currency || "INR"} data-testid="select-currency">
                      <option value="INR">INR</option>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="billingSpoc">Billing SPOC</Label>
                  <Input name="billingSpoc" id="billingSpoc" defaultValue={editingCompany?.billingSpoc || ""} data-testid="input-billing-spoc" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="billingAddress">Billing Address</Label>
                  <Textarea name="billingAddress" id="billingAddress" className="resize-none" rows={2} defaultValue={editingCompany?.billingAddress || ""} data-testid="input-billing-address" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="shipToAddress">Ship To Address</Label>
                  <Textarea name="shipToAddress" id="shipToAddress" className="resize-none" rows={2} defaultValue={editingCompany?.shipToAddress || ""} data-testid="input-ship-address" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="creditLimit">Negative Credit Limit ($)</Label>
                  <Input name="creditLimit" id="creditLimit" type="number" step="0.01" defaultValue={editingCompany?.creditLimit || "-100.00"} data-testid="input-credit-limit" />
                  <p className="text-xs text-muted-foreground">Maximum negative credit balance allowed before access is restricted</p>
                </div>
                <div className="flex items-center gap-6">
                  <div className="flex items-center gap-2">
                    <input type="hidden" name="creditsBased" value="false" />
                    <input type="checkbox" name="creditsBased" value="true" id="creditsBased" className="h-4 w-4 rounded border-input" defaultChecked={editingCompany?.creditsBased || false} data-testid="check-credits" />
                    <Label htmlFor="creditsBased" className="text-sm">Credits Based</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="hidden" name="pauseBilling" value="false" />
                    <input type="checkbox" name="pauseBilling" value="true" id="pauseBilling" className="h-4 w-4 rounded border-input" defaultChecked={editingCompany?.pauseBilling || false} data-testid="check-pause" />
                    <Label htmlFor="pauseBilling" className="text-sm">Pause Billing</Label>
                  </div>
                </div>
              </TabsContent>
            </Tabs>

            <Button type="submit" className="w-full" disabled={createMutation.isPending || updateMutation.isPending} data-testid="button-submit-company">
              {(createMutation.isPending || updateMutation.isPending) ? "Saving..." : editingCompany ? "Update Company" : "Add Company"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={!!pendingDeleteId}
        onOpenChange={(open) => { if (!open) setPendingDeleteId(null); }}
        title="Delete company?"
        description="This will permanently remove the company and all its associated data. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteId) { deleteMutation.mutate(pendingDeleteId); setPendingDeleteId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
