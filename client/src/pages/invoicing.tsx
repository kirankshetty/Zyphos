import { useState, useCallback } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Invoice, InvoiceTemplate } from "@shared/schema";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import {
  Plus, FileText, Trash2, Receipt, LayoutTemplate, Search, MoreVertical, Pencil
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";

interface LineItem {
  description: string;
  quantity: number;
  rate: number;
}

const defaultLineItem: LineItem = { description: "", quantity: 1, rate: 0 };

const statusColors: Record<string, string> = {
  draft: "secondary",
  sent: "default",
  paid: "default",
  overdue: "destructive",
  active: "default",
  inactive: "secondary",
};

function getStatusVariant(status: string) {
  return (statusColors[status] || "secondary") as "secondary" | "default" | "destructive" | "outline";
}

function InvoicesTab() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [search, setSearch] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const { toast } = useToast();

  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [lineItems, setLineItems] = useState<LineItem[]>([{ ...defaultLineItem }]);
  const [taxRate, setTaxRate] = useState("0");
  const [discount, setDiscount] = useState("0");
  const [currency, setCurrency] = useState("INR");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("draft");

  const { data: invoices = [], isLoading } = useQuery<Invoice[]>({
    queryKey: ["/api/invoices"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const resetForm = useCallback(() => {
    setInvoiceNumber("");
    setCompanyId("");
    setTemplateId("");
    setLineItems([{ ...defaultLineItem }]);
    setTaxRate("0");
    setDiscount("0");
    setCurrency("INR");
    setDueDate("");
    setNotes("");
    setStatus("draft");
    setEditingInvoice(null);
  }, []);

  const openCreate = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEdit = (inv: Invoice) => {
    setEditingInvoice(inv);
    setInvoiceNumber(inv.invoiceNumber);
    setCompanyId(inv.companyId || "");
    setTemplateId(inv.templateId || "");
    const items = Array.isArray(inv.items) ? (inv.items as LineItem[]) : [];
    setLineItems(items.length > 0 ? items : [{ ...defaultLineItem }]);
    setTaxRate(String(inv.taxRate || "0"));
    setDiscount(String(inv.discount || "0"));
    setCurrency(inv.currency);
    setDueDate(inv.dueDate);
    setNotes(inv.notes || "");
    setStatus(inv.status);
    setDialogOpen(true);
  };

  const subtotal = lineItems.reduce((sum, item) => sum + item.quantity * item.rate, 0);
  const taxAmount = subtotal * (parseFloat(taxRate) || 0) / 100;
  const totalAmount = subtotal + taxAmount - (parseFloat(discount) || 0);

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await apiRequest("POST", "/api/invoices", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/invoices"] });
      setDialogOpen(false);
      resetForm();
      toast({ title: "Invoice created successfully" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Record<string, unknown> }) => {
      const res = await apiRequest("PATCH", `/api/invoices/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/invoices"] });
      setDialogOpen(false);
      resetForm();
      toast({ title: "Invoice updated successfully" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/invoices/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/invoices"] });
      toast({ title: "Invoice deleted" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const handleSubmit = () => {
    const payload = {
      invoiceNumber,
      companyId: companyId || null,
      templateId: templateId || null,
      items: lineItems,
      subtotal: subtotal.toFixed(2),
      taxRate: (parseFloat(taxRate) || 0).toFixed(2),
      taxAmount: taxAmount.toFixed(2),
      discount: (parseFloat(discount) || 0).toFixed(2),
      totalAmount: totalAmount.toFixed(2),
      currency,
      dueDate,
      notes: notes || null,
      status,
    };
    if (editingInvoice) {
      updateMutation.mutate({ id: editingInvoice.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const updateLineItem = (index: number, field: keyof LineItem, value: string | number) => {
    setLineItems(prev => prev.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };

  const addLineItem = () => setLineItems(prev => [...prev, { ...defaultLineItem }]);

  const removeLineItem = (index: number) => {
    if (lineItems.length > 1) {
      setLineItems(prev => prev.filter((_, i) => i !== index));
    }
  };

  const filtered = invoices.filter(inv =>
    inv.invoiceNumber.toLowerCase().includes(search.toLowerCase()) ||
    (inv.companyId || "").toLowerCase().includes(search.toLowerCase())
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            data-testid="input-search-invoices"
            placeholder="Search invoices..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button data-testid="button-create-invoice" onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" />
          Create Invoice
        </Button>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Receipt className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-no-invoices">No invoices found</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map(inv => (
            <Card key={inv.id} data-testid={`card-invoice-${inv.id}`}>
              <CardContent className="flex items-center justify-between gap-4 flex-wrap py-4">
                <div className="flex items-center gap-4 flex-wrap min-w-0">
                  <div className="flex items-center justify-center h-10 w-10 rounded-md bg-muted">
                    <FileText className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium" data-testid={`text-invoice-number-${inv.id}`}>{inv.invoiceNumber}</p>
                    <p className="text-sm text-muted-foreground">
                      {inv.companyId ? `Company: ${inv.companyId}` : "No company"} | Due: {inv.dueDate}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-semibold" data-testid={`text-invoice-total-${inv.id}`}>
                    {inv.currency} {Number(inv.totalAmount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                  <Badge variant={getStatusVariant(inv.status)} data-testid={`badge-invoice-status-${inv.id}`}>
                    {inv.status}
                  </Badge>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" data-testid={`button-invoice-menu-${inv.id}`}>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEdit(inv)} data-testid={`button-edit-invoice-${inv.id}`}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setPendingDeleteId(inv.id)}
                        className="text-destructive"
                        data-testid={`button-delete-invoice-${inv.id}`}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-invoice-dialog-title">
              {editingInvoice ? "Edit Invoice" : "Create Invoice"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Invoice Number</Label>
                <Input
                  data-testid="input-invoice-number"
                  value={invoiceNumber}
                  onChange={e => setInvoiceNumber(e.target.value)}
                  placeholder="INV-001"
                />
              </div>
              <div>
                <Label>Company ID</Label>
                <Input
                  data-testid="input-invoice-company"
                  value={companyId}
                  onChange={e => setCompanyId(e.target.value)}
                  placeholder="Company ID"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Template ID</Label>
                <Input
                  data-testid="input-invoice-template"
                  value={templateId}
                  onChange={e => setTemplateId(e.target.value)}
                  placeholder="Template ID"
                />
              </div>
              <div>
                <Label>Status</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger data-testid="select-invoice-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="draft">Draft</SelectItem>
                    <SelectItem value="sent">Sent</SelectItem>
                    <SelectItem value="paid">Paid</SelectItem>
                    <SelectItem value="overdue">Overdue</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <Label>Line Items</Label>
                <Button size="sm" variant="outline" onClick={addLineItem} data-testid="button-add-line-item">
                  <Plus className="mr-1 h-3 w-3" /> Add Item
                </Button>
              </div>
              <div className="space-y-2">
                {lineItems.map((item, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      data-testid={`input-line-description-${i}`}
                      placeholder="Description"
                      value={item.description}
                      onChange={e => updateLineItem(i, "description", e.target.value)}
                      className="flex-1"
                    />
                    <Input
                      data-testid={`input-line-quantity-${i}`}
                      type="number"
                      placeholder="Qty"
                      value={item.quantity}
                      onChange={e => updateLineItem(i, "quantity", parseFloat(e.target.value) || 0)}
                      className="w-20"
                    />
                    <Input
                      data-testid={`input-line-rate-${i}`}
                      type="number"
                      placeholder="Rate"
                      value={item.rate}
                      onChange={e => updateLineItem(i, "rate", parseFloat(e.target.value) || 0)}
                      className="w-24"
                    />
                    <span className="w-24 text-right text-sm font-medium" data-testid={`text-line-total-${i}`}>
                      {(item.quantity * item.rate).toFixed(2)}
                    </span>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => removeLineItem(i)}
                      disabled={lineItems.length <= 1}
                      data-testid={`button-remove-line-${i}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label>Tax Rate (%)</Label>
                <Input
                  data-testid="input-invoice-tax-rate"
                  type="number"
                  value={taxRate}
                  onChange={e => setTaxRate(e.target.value)}
                />
              </div>
              <div>
                <Label>Discount</Label>
                <Input
                  data-testid="input-invoice-discount"
                  type="number"
                  value={discount}
                  onChange={e => setDiscount(e.target.value)}
                />
              </div>
              <div>
                <Label>Currency</Label>
                <Input
                  data-testid="input-invoice-currency"
                  value={currency}
                  onChange={e => setCurrency(e.target.value)}
                />
              </div>
            </div>

            <Card>
              <CardContent className="py-3">
                <div className="flex justify-between text-sm">
                  <span>Subtotal:</span>
                  <span data-testid="text-invoice-subtotal">{subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Tax ({taxRate}%):</span>
                  <span data-testid="text-invoice-tax">{taxAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Discount:</span>
                  <span data-testid="text-invoice-discount-display">-{(parseFloat(discount) || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-semibold border-t pt-2 mt-2">
                  <span>Total:</span>
                  <span data-testid="text-invoice-total">{totalAmount.toFixed(2)}</span>
                </div>
              </CardContent>
            </Card>

            <div>
              <Label>Due Date</Label>
              <Input
                data-testid="input-invoice-due-date"
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
              />
            </div>

            <div>
              <Label>Notes</Label>
              <Textarea
                data-testid="input-invoice-notes"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Additional notes..."
              />
            </div>

            <Button
              data-testid="button-submit-invoice"
              className="w-full"
              onClick={handleSubmit}
              disabled={createMutation.isPending || updateMutation.isPending || !invoiceNumber || !dueDate}
            >
              {(createMutation.isPending || updateMutation.isPending) ? "Saving..." : editingInvoice ? "Update Invoice" : "Create Invoice"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={!!pendingDeleteId}
        onOpenChange={(open) => { if (!open) setPendingDeleteId(null); }}
        title="Delete invoice?"
        description="This will permanently remove this invoice. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteId) { deleteMutation.mutate(pendingDeleteId); setPendingDeleteId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}

function TemplatesTab() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<InvoiceTemplate | null>(null);
  const [pendingDeleteTemplateId, setPendingDeleteTemplateId] = useState<string | null>(null);
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [headerText, setHeaderText] = useState("");
  const [footerText, setFooterText] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [status, setStatus] = useState("active");

  const { data: templates = [], isLoading } = useQuery<InvoiceTemplate[]>({
    queryKey: ["/api/invoice-templates"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const resetForm = useCallback(() => {
    setName("");
    setDescription("");
    setHeaderText("");
    setFooterText("");
    setIsDefault(false);
    setStatus("active");
    setEditingTemplate(null);
  }, []);

  const openCreate = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEdit = (tpl: InvoiceTemplate) => {
    setEditingTemplate(tpl);
    setName(tpl.name);
    setDescription(tpl.description || "");
    setHeaderText(tpl.headerText || "");
    setFooterText(tpl.footerText || "");
    setIsDefault(tpl.isDefault);
    setStatus(tpl.status);
    setDialogOpen(true);
  };

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const res = await apiRequest("POST", "/api/invoice-templates", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/invoice-templates"] });
      setDialogOpen(false);
      resetForm();
      toast({ title: "Template created successfully" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Record<string, unknown> }) => {
      const res = await apiRequest("PATCH", `/api/invoice-templates/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/invoice-templates"] });
      setDialogOpen(false);
      resetForm();
      toast({ title: "Template updated successfully" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/invoice-templates/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/invoice-templates"] });
      toast({ title: "Template deleted" });
    },
    onError: (err: Error) => toast({ title: err.message, variant: "destructive" }),
  });

  const handleSubmit = () => {
    const payload = {
      name,
      description: description || null,
      headerText: headerText || null,
      footerText: footerText || null,
      isDefault,
      status,
    };
    if (editingTemplate) {
      updateMutation.mutate({ id: editingTemplate.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-20 w-full" />)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end">
        <Button data-testid="button-create-template" onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" />
          Create Template
        </Button>
      </div>

      {templates.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <LayoutTemplate className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-no-templates">No templates found</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map(tpl => (
            <Card key={tpl.id} data-testid={`card-template-${tpl.id}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <p className="font-medium" data-testid={`text-template-name-${tpl.id}`}>{tpl.name}</p>
                  {tpl.description && (
                    <p className="text-sm text-muted-foreground mt-1">{tpl.description}</p>
                  )}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" variant="ghost" data-testid={`button-template-menu-${tpl.id}`}>
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openEdit(tpl)} data-testid={`button-edit-template-${tpl.id}`}>
                      <Pencil className="mr-2 h-4 w-4" />
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => setPendingDeleteTemplateId(tpl.id)}
                      className="text-destructive"
                      data-testid={`button-delete-template-${tpl.id}`}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={getStatusVariant(tpl.status)} data-testid={`badge-template-status-${tpl.id}`}>
                    {tpl.status}
                  </Badge>
                  {tpl.isDefault && (
                    <Badge variant="outline" data-testid={`badge-template-default-${tpl.id}`}>Default</Badge>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle data-testid="text-template-dialog-title">
              {editingTemplate ? "Edit Template" : "Create Template"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Name</Label>
              <Input
                data-testid="input-template-name"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Template name"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                data-testid="input-template-description"
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Template description"
              />
            </div>
            <div>
              <Label>Header Text</Label>
              <Textarea
                data-testid="input-template-header"
                value={headerText}
                onChange={e => setHeaderText(e.target.value)}
                placeholder="Invoice header text"
              />
            </div>
            <div>
              <Label>Footer Text</Label>
              <Textarea
                data-testid="input-template-footer"
                value={footerText}
                onChange={e => setFooterText(e.target.value)}
                placeholder="Invoice footer text"
              />
            </div>
            <div>
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger data-testid="select-template-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="isDefault"
                checked={isDefault}
                onCheckedChange={(checked) => setIsDefault(!!checked)}
                data-testid="checkbox-template-default"
              />
              <Label htmlFor="isDefault">Set as default template</Label>
            </div>
            <Button
              data-testid="button-submit-template"
              className="w-full"
              onClick={handleSubmit}
              disabled={createMutation.isPending || updateMutation.isPending || !name}
            >
              {(createMutation.isPending || updateMutation.isPending) ? "Saving..." : editingTemplate ? "Update Template" : "Create Template"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog
        open={!!pendingDeleteTemplateId}
        onOpenChange={(open) => { if (!open) setPendingDeleteTemplateId(null); }}
        title="Delete template?"
        description="This will permanently remove this invoice template. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteTemplateId) { deleteMutation.mutate(pendingDeleteTemplateId); setPendingDeleteTemplateId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}

export default function InvoicingPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Invoicing</h1>
        <p className="text-muted-foreground">Manage invoices and invoice templates</p>
      </div>

      <Tabs defaultValue="invoices">
        <TabsList data-testid="tabs-invoicing">
          <TabsTrigger value="invoices" data-testid="tab-invoices">
            <Receipt className="mr-2 h-4 w-4" />
            Invoices
          </TabsTrigger>
          <TabsTrigger value="templates" data-testid="tab-templates">
            <LayoutTemplate className="mr-2 h-4 w-4" />
            Templates
          </TabsTrigger>
        </TabsList>
        <TabsContent value="invoices" forceMount className="data-[state=inactive]:hidden mt-4">
          <InvoicesTab />
        </TabsContent>
        <TabsContent value="templates" forceMount className="data-[state=inactive]:hidden mt-4">
          <TemplatesTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
