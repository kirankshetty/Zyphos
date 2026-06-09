import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { PaymentMethod } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  Plus,
  CreditCard,
  Building2,
  Smartphone,
  Globe,
  Send,
  FileText,
  Pencil,
  Trash2,
  Star,
  Package,
  Users,
  DollarSign,
  ExternalLink,
  Link2,
  Wallet,
  ArrowUpRight,
  RefreshCw,
  Copy,
  Check,
} from "lucide-react";

const PAYMENT_TYPES = [
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "credit_card", label: "Credit Card" },
  { value: "upi", label: "UPI" },
  { value: "paypal", label: "PayPal" },
  { value: "wire_transfer", label: "Wire Transfer" },
  { value: "cheque", label: "Cheque" },
] as const;

function getTypeIcon(type: string) {
  switch (type) {
    case "bank_transfer":
      return <Building2 className="h-5 w-5" />;
    case "credit_card":
      return <CreditCard className="h-5 w-5" />;
    case "upi":
      return <Smartphone className="h-5 w-5" />;
    case "paypal":
      return <Globe className="h-5 w-5" />;
    case "wire_transfer":
      return <Send className="h-5 w-5" />;
    case "cheque":
      return <FileText className="h-5 w-5" />;
    default:
      return <CreditCard className="h-5 w-5" />;
  }
}

function getTypeLabel(type: string) {
  return PAYMENT_TYPES.find((t) => t.value === type)?.label ?? type;
}

interface FormState {
  name: string;
  type: string;
  provider: string;
  accountDetails: string;
  isDefault: boolean;
  supportedCurrencies: string;
  status: string;
}

const emptyForm: FormState = {
  name: "",
  type: "bank_transfer",
  provider: "",
  accountDetails: "{}",
  isDefault: false,
  supportedCurrencies: "",
  status: "active",
};

function formatCurrency(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
  }).format(amount / 100);
}

function formatDate(ts: number) {
  return new Date(ts * 1000).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getStatusColor(status: string) {
  switch (status) {
    case "active": case "paid": case "succeeded": return "default";
    case "trialing": return "secondary";
    case "past_due": case "requires_payment_method": return "destructive";
    case "canceled": case "incomplete_expired": return "outline";
    default: return "secondary";
  }
}

function MethodsTab() {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);

  const { data: methods, isLoading } = useQuery<PaymentMethod[]>({
    queryKey: ["/api/payment-methods"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      await apiRequest("POST", "/api/payment-methods", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payment-methods"] });
      toast({ title: "Payment method created" });
      closeDialog();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Record<string, unknown> }) => {
      await apiRequest("PATCH", `/api/payment-methods/${id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payment-methods"] });
      toast({ title: "Payment method updated" });
      closeDialog();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/payment-methods/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/payment-methods"] });
      toast({ title: "Payment method deleted" });
      setDeleteDialogOpen(false);
      setDeletingId(null);
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  function closeDialog() {
    setDialogOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  }

  function openCreate() {
    setForm(emptyForm);
    setEditingId(null);
    setDialogOpen(true);
  }

  function openEdit(method: PaymentMethod) {
    setForm({
      name: method.name,
      type: method.type,
      provider: method.provider ?? "",
      accountDetails: JSON.stringify(method.accountDetails, null, 2),
      isDefault: method.isDefault,
      supportedCurrencies: method.supportedCurrencies?.join(", ") ?? "",
      status: method.status,
    });
    setEditingId(method.id);
    setDialogOpen(true);
  }

  function openDelete(id: string) {
    setDeletingId(id);
    setDeleteDialogOpen(true);
  }

  function handleSubmit() {
    let accountDetails: unknown;
    try {
      accountDetails = JSON.parse(form.accountDetails);
    } catch {
      toast({ title: "Invalid JSON in account details", variant: "destructive" });
      return;
    }

    const currencies = form.supportedCurrencies
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    const payload = {
      name: form.name,
      type: form.type,
      provider: form.provider || null,
      accountDetails,
      isDefault: form.isDefault,
      supportedCurrencies: currencies.length > 0 ? currencies : null,
      status: form.status,
    };

    if (editingId) {
      updateMutation.mutate({ id: editingId, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Manage accepted payment methods for billing</p>
        <Button onClick={openCreate} data-testid="button-create-payment-method">
          <Plus className="h-4 w-4 mr-2" />
          Add Payment Method
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardHeader><Skeleton className="h-5 w-40" /></CardHeader>
              <CardContent><Skeleton className="h-4 w-full mb-2" /><Skeleton className="h-4 w-3/4" /></CardContent>
            </Card>
          ))}
        </div>
      ) : !methods?.length ? (
        <Card>
          <CardContent className="py-12 text-center">
            <CreditCard className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-empty-state">No payment methods configured yet</p>
            <Button className="mt-4" onClick={openCreate} data-testid="button-create-first">
              <Plus className="h-4 w-4 mr-2" />Add First Payment Method
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {methods.map((method) => (
            <Card key={method.id} data-testid={`card-payment-method-${method.id}`}>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="text-muted-foreground">{getTypeIcon(method.type)}</div>
                  <CardTitle className="text-base truncate" data-testid={`text-method-name-${method.id}`}>{method.name}</CardTitle>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {method.isDefault && <Star className="h-4 w-4 text-amber-500 fill-amber-500" data-testid={`icon-default-${method.id}`} />}
                  <Badge variant={method.status === "active" ? "default" : "secondary"} data-testid={`badge-status-${method.id}`}>{method.status}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" data-testid={`badge-type-${method.id}`}>{getTypeLabel(method.type)}</Badge>
                  {method.provider && <span className="text-sm text-muted-foreground" data-testid={`text-provider-${method.id}`}>{method.provider}</span>}
                </div>
                {method.supportedCurrencies && method.supportedCurrencies.length > 0 && (
                  <div className="flex items-center gap-1 flex-wrap" data-testid={`currencies-${method.id}`}>
                    {method.supportedCurrencies.map((currency) => (
                      <Badge key={currency} variant="secondary" data-testid={`badge-currency-${method.id}-${currency}`}>{currency}</Badge>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-1 pt-2">
                  <Button size="sm" variant="ghost" onClick={() => openEdit(method)} data-testid={`button-edit-${method.id}`}>
                    <Pencil className="h-4 w-4 mr-1" />Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openDelete(method.id)} data-testid={`button-delete-${method.id}`}>
                    <Trash2 className="h-4 w-4 mr-1" />Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-dialog-title">{editingId ? "Edit Payment Method" : "Add Payment Method"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pm-name">Name</Label>
              <Input id="pm-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Company Bank Account" data-testid="input-name" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pm-type">Type</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger data-testid="select-type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYMENT_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value} data-testid={`option-type-${t.value}`}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pm-provider">Provider</Label>
              <Input id="pm-provider" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} placeholder="e.g. Stripe, Razorpay" data-testid="input-provider" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pm-account-details">Account Details (JSON)</Label>
              <Textarea id="pm-account-details" value={form.accountDetails} onChange={(e) => setForm({ ...form, accountDetails: e.target.value })} rows={4} className="font-mono text-sm" data-testid="input-account-details" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pm-currencies">Supported Currencies (comma-separated)</Label>
              <Input id="pm-currencies" value={form.supportedCurrencies} onChange={(e) => setForm({ ...form, supportedCurrencies: e.target.value })} placeholder="e.g. USD, EUR, INR" data-testid="input-currencies" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pm-status">Status</Label>
              <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger data-testid="select-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="pm-default" checked={form.isDefault} onCheckedChange={(checked) => setForm({ ...form, isDefault: !!checked })} data-testid="checkbox-default" />
              <Label htmlFor="pm-default" className="cursor-pointer">Set as default payment method</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} data-testid="button-cancel">Cancel</Button>
            <Button onClick={handleSubmit} disabled={!form.name || isSaving} data-testid="button-save">{isSaving ? "Saving..." : editingId ? "Update" : "Create"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle data-testid="text-delete-title">Delete Payment Method</AlertDialogTitle>
            <AlertDialogDescription data-testid="text-delete-description">Are you sure you want to delete this payment method? This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setDeleteDialogOpen(false); setDeletingId(null); }} data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deletingId && deleteMutation.mutate(deletingId)} disabled={deleteMutation.isPending} data-testid="button-confirm-delete">{deleteMutation.isPending ? "Deleting..." : "Delete"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ProductsTab() {
  const { toast } = useToast();
  const [createProductOpen, setCreateProductOpen] = useState(false);
  const [createPriceOpen, setCreatePriceOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [productForm, setProductForm] = useState({ name: "", description: "" });
  const [priceForm, setPriceForm] = useState({ unit_amount: "", currency: "usd", recurring_interval: "" });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { data: products, isLoading } = useQuery<any[]>({
    queryKey: ["/api/stripe/products"],
  });

  const createProductMutation = useMutation({
    mutationFn: async (data: { name: string; description: string }) => {
      const res = await apiRequest("POST", "/api/stripe/products", data);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stripe/products"] });
      toast({ title: "Product created in Stripe" });
      setCreateProductOpen(false);
      setProductForm({ name: "", description: "" });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const createPriceMutation = useMutation({
    mutationFn: async (data: { productId: string; unit_amount: string; currency: string; recurring_interval: string }) => {
      const res = await apiRequest("POST", `/api/stripe/products/${data.productId}/prices`, {
        unit_amount: Math.round(parseFloat(data.unit_amount) * 100),
        currency: data.currency,
        recurring_interval: data.recurring_interval || undefined,
      });
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stripe/products"] });
      toast({ title: "Price created in Stripe" });
      setCreatePriceOpen(false);
      setPriceForm({ unit_amount: "", currency: "usd", recurring_interval: "" });
      setSelectedProductId(null);
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const generateLinkMutation = useMutation({
    mutationFn: async (priceId: string) => {
      const res = await apiRequest("POST", "/api/stripe/payment-link", { priceId });
      return await res.json();
    },
    onSuccess: (data: any) => {
      if (data.url) {
        navigator.clipboard.writeText(data.url);
        toast({ title: "Payment link copied to clipboard", description: data.url });
      }
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(text);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Manage subscription plans and one-time products via Stripe</p>
        <Button onClick={() => setCreateProductOpen(true)} data-testid="button-create-product">
          <Plus className="h-4 w-4 mr-2" />Create Product
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => <Card key={i}><CardHeader><Skeleton className="h-5 w-48" /></CardHeader><CardContent><Skeleton className="h-4 w-full" /></CardContent></Card>)}
        </div>
      ) : !products?.length ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-no-products">No Stripe products created yet</p>
            <p className="text-xs text-muted-foreground mt-1">Create products and pricing plans to start accepting payments</p>
            <Button className="mt-4" onClick={() => setCreateProductOpen(true)} data-testid="button-create-first-product">
              <Plus className="h-4 w-4 mr-2" />Create First Product
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {products.map((product: any) => (
            <Card key={product.id} data-testid={`card-product-${product.id}`}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-lg" data-testid={`text-product-name-${product.id}`}>{product.name}</CardTitle>
                    {product.description && <CardDescription>{product.description}</CardDescription>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 font-mono"
                      onClick={() => copyToClipboard(product.id)}
                      data-testid={`button-copy-product-id-${product.id}`}
                    >
                      {copiedId === product.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {product.id.slice(0, 20)}...
                    </button>
                    <Badge variant={product.active ? "default" : "secondary"}>{product.active ? "Active" : "Inactive"}</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-muted-foreground">Prices</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => { setSelectedProductId(product.id); setCreatePriceOpen(true); }}
                      data-testid={`button-add-price-${product.id}`}
                    >
                      <Plus className="h-3 w-3 mr-1" />Add Price
                    </Button>
                  </div>
                  {product.prices && product.prices.length > 0 ? (
                    <div className="grid gap-2">
                      {product.prices.map((price: any) => (
                        <div key={price.id} className="flex items-center justify-between p-3 rounded-lg border bg-muted/30" data-testid={`price-row-${price.id}`}>
                          <div className="flex items-center gap-3">
                            <DollarSign className="h-4 w-4 text-muted-foreground" />
                            <div>
                              <span className="font-semibold" data-testid={`text-price-amount-${price.id}`}>
                                {formatCurrency(price.unit_amount, price.currency)}
                              </span>
                              {price.recurring && (
                                <span className="text-sm text-muted-foreground ml-1">
                                  / {price.recurring.interval}
                                </span>
                              )}
                              {!price.recurring && <Badge variant="outline" className="ml-2 text-xs">One-time</Badge>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 font-mono"
                              onClick={() => copyToClipboard(price.id)}
                              data-testid={`button-copy-price-id-${price.id}`}
                            >
                              {copiedId === price.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              {price.id.slice(0, 18)}...
                            </button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => generateLinkMutation.mutate(price.id)}
                              disabled={generateLinkMutation.isPending}
                              data-testid={`button-payment-link-${price.id}`}
                            >
                              <Link2 className="h-3 w-3 mr-1" />Link
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">No prices set</p>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createProductOpen} onOpenChange={setCreateProductOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle data-testid="text-create-product-title">Create Stripe Product</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="product-name">Product Name</Label>
              <Input id="product-name" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} placeholder="e.g. Zyphos Pro Plan" data-testid="input-product-name" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="product-desc">Description</Label>
              <Textarea id="product-desc" value={productForm.description} onChange={(e) => setProductForm({ ...productForm, description: e.target.value })} placeholder="Plan description..." rows={3} data-testid="input-product-description" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateProductOpen(false)} data-testid="button-cancel-product">Cancel</Button>
            <Button onClick={() => createProductMutation.mutate(productForm)} disabled={!productForm.name || createProductMutation.isPending} data-testid="button-save-product">
              {createProductMutation.isPending ? "Creating..." : "Create Product"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createPriceOpen} onOpenChange={(open) => { if (!open) { setCreatePriceOpen(false); setSelectedProductId(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle data-testid="text-create-price-title">Add Price</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="price-amount">Amount</Label>
              <Input id="price-amount" type="number" step="0.01" min="0" value={priceForm.unit_amount} onChange={(e) => setPriceForm({ ...priceForm, unit_amount: e.target.value })} placeholder="29.99" data-testid="input-price-amount" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="price-currency">Currency</Label>
              <Select value={priceForm.currency} onValueChange={(v) => setPriceForm({ ...priceForm, currency: v })}>
                <SelectTrigger data-testid="select-price-currency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="usd">USD</SelectItem>
                  <SelectItem value="eur">EUR</SelectItem>
                  <SelectItem value="gbp">GBP</SelectItem>
                  <SelectItem value="inr">INR</SelectItem>
                  <SelectItem value="aud">AUD</SelectItem>
                  <SelectItem value="cad">CAD</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="price-recurring">Billing Interval (leave empty for one-time)</Label>
              <Select value={priceForm.recurring_interval} onValueChange={(v) => setPriceForm({ ...priceForm, recurring_interval: v })}>
                <SelectTrigger data-testid="select-price-interval"><SelectValue placeholder="One-time payment" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">One-time payment</SelectItem>
                  <SelectItem value="month">Monthly</SelectItem>
                  <SelectItem value="year">Yearly</SelectItem>
                  <SelectItem value="week">Weekly</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setCreatePriceOpen(false); setSelectedProductId(null); }} data-testid="button-cancel-price">Cancel</Button>
            <Button
              onClick={() => selectedProductId && createPriceMutation.mutate({ productId: selectedProductId, ...priceForm, recurring_interval: priceForm.recurring_interval === "none" ? "" : priceForm.recurring_interval })}
              disabled={!priceForm.unit_amount || createPriceMutation.isPending}
              data-testid="button-save-price"
            >
              {createPriceMutation.isPending ? "Creating..." : "Add Price"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CustomersTab() {
  const { toast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [customerForm, setCustomerForm] = useState({ email: "", name: "", companyId: "" });

  const { data: customers, isLoading } = useQuery<any[]>({
    queryKey: ["/api/stripe/customers"],
  });

  const createCustomerMutation = useMutation({
    mutationFn: async (data: { email: string; name: string; companyId: string }) => {
      const res = await apiRequest("POST", "/api/stripe/customers", data);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stripe/customers"] });
      toast({ title: "Customer created in Stripe" });
      setCreateOpen(false);
      setCustomerForm({ email: "", name: "", companyId: "" });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Stripe customers linked to registered companies</p>
        <Button onClick={() => setCreateOpen(true)} data-testid="button-create-customer">
          <Plus className="h-4 w-4 mr-2" />Add Customer
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      ) : !customers?.length ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Users className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-no-customers">No Stripe customers yet</p>
            <p className="text-xs text-muted-foreground mt-1">Create a customer record to associate with a company</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {customers.map((customer: any) => (
            <Card key={customer.id} data-testid={`card-customer-${customer.id}`}>
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                      <Users className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                      <p className="font-medium" data-testid={`text-customer-name-${customer.id}`}>{customer.name || "Unnamed"}</p>
                      <p className="text-sm text-muted-foreground">{customer.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {customer.org_name && (
                      <Badge variant="outline" data-testid={`badge-company-${customer.id}`}>
                        <Building2 className="h-3 w-3 mr-1" />{customer.org_name}
                      </Badge>
                    )}
                    <span className="text-xs text-muted-foreground font-mono">{customer.id.slice(0, 20)}...</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle data-testid="text-create-customer-title">Create Stripe Customer</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cust-name">Customer Name</Label>
              <Input id="cust-name" value={customerForm.name} onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })} placeholder="Company Name" data-testid="input-customer-name" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cust-email">Email</Label>
              <Input id="cust-email" type="email" value={customerForm.email} onChange={(e) => setCustomerForm({ ...customerForm, email: e.target.value })} placeholder="billing@company.com" data-testid="input-customer-email" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cust-company">Company ID (optional, links to platform company)</Label>
              <Input id="cust-company" value={customerForm.companyId} onChange={(e) => setCustomerForm({ ...customerForm, companyId: e.target.value })} placeholder="Company UUID" data-testid="input-customer-company-id" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} data-testid="button-cancel-customer">Cancel</Button>
            <Button onClick={() => createCustomerMutation.mutate(customerForm)} disabled={!customerForm.name || !customerForm.email || createCustomerMutation.isPending} data-testid="button-save-customer">
              {createCustomerMutation.isPending ? "Creating..." : "Create Customer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SubscriptionsTab() {
  const { data: subscriptions, isLoading } = useQuery<any[]>({
    queryKey: ["/api/stripe/subscriptions"],
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Active subscriptions and billing status for all customers</p>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : !subscriptions?.length ? (
        <Card>
          <CardContent className="py-12 text-center">
            <RefreshCw className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-no-subscriptions">No active subscriptions</p>
            <p className="text-xs text-muted-foreground mt-1">Subscriptions will appear here when customers subscribe to plans</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {subscriptions.map((sub: any) => (
            <Card key={sub.id} data-testid={`card-subscription-${sub.id}`}>
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`h-3 w-3 rounded-full ${sub.status === "active" ? "bg-green-500" : sub.status === "past_due" ? "bg-yellow-500" : "bg-gray-400"}`} />
                    <div>
                      <p className="font-medium" data-testid={`text-sub-customer-${sub.id}`}>{sub.customer_name || sub.customer_email || sub.customer}</p>
                      <p className="text-xs text-muted-foreground">
                        {sub.current_period_start && sub.current_period_end && (
                          <>Period: {formatDate(sub.current_period_start)} — {formatDate(sub.current_period_end)}</>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={getStatusColor(sub.status) as any} data-testid={`badge-sub-status-${sub.id}`}>{sub.status}</Badge>
                    {sub.cancel_at_period_end && <Badge variant="destructive">Canceling</Badge>}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function PaymentsTab() {
  const { data: payments, isLoading } = useQuery<any[]>({
    queryKey: ["/api/stripe/payment-intents"],
  });

  const { data: balance } = useQuery<any>({
    queryKey: ["/api/stripe/balance"],
  });

  return (
    <div className="space-y-4">
      {balance && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {balance.available?.map((b: any, i: number) => (
            <Card key={i}>
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Available ({b.currency.toUpperCase()})</p>
                    <p className="text-2xl font-bold" data-testid={`text-balance-available-${b.currency}`}>
                      {formatCurrency(b.amount, b.currency)}
                    </p>
                  </div>
                  <Wallet className="h-8 w-8 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
          ))}
          {balance.pending?.map((b: any, i: number) => (
            <Card key={`pending-${i}`}>
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">Pending ({b.currency.toUpperCase()})</p>
                    <p className="text-2xl font-bold text-muted-foreground" data-testid={`text-balance-pending-${b.currency}`}>
                      {formatCurrency(b.amount, b.currency)}
                    </p>
                  </div>
                  <ArrowUpRight className="h-8 w-8 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div>
        <h3 className="text-sm font-medium text-muted-foreground mb-3">Recent Payment Intents</h3>
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : !payments?.length ? (
          <Card>
            <CardContent className="py-8 text-center">
              <DollarSign className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
              <p className="text-muted-foreground" data-testid="text-no-payments">No payment intents yet</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {payments.map((pi: any) => (
              <Card key={pi.id} data-testid={`card-payment-${pi.id}`}>
                <CardContent className="py-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <DollarSign className="h-4 w-4 text-muted-foreground" />
                      <div>
                        <p className="font-medium" data-testid={`text-payment-amount-${pi.id}`}>
                          {formatCurrency(pi.amount, pi.currency)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {pi.customer_name || pi.customer_email || pi.customer || "Guest"} • {pi.created && formatDate(pi.created)}
                        </p>
                      </div>
                    </div>
                    <Badge variant={getStatusColor(pi.status) as any} data-testid={`badge-payment-status-${pi.id}`}>{pi.status}</Badge>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PaymentGatewayPlaceholder() {
  return (
    <Card>
      <CardContent className="py-16 text-center">
        <Wallet className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
        <h3 className="text-lg font-medium mb-2" data-testid="text-no-gateway-title">No Payment Gateway Configured</h3>
        <p className="text-sm text-muted-foreground max-w-sm mx-auto">
          Connect a payment provider (such as Stripe, PayPal, or Razorpay) to manage products, customers, subscriptions, and transactions here.
        </p>
      </CardContent>
    </Card>
  );
}

export default function PaymentMethodsPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold" data-testid="text-page-title">Payment Methods</h1>
        <p className="text-sm text-muted-foreground" data-testid="text-page-description">Manage payment methods and configure a payment gateway to accept payments</p>
      </div>

      <Tabs defaultValue="methods">
        <TabsList className="grid w-full grid-cols-5" data-testid="tabs-payment-methods">
          <TabsTrigger value="methods" data-testid="tab-methods">
            <CreditCard className="h-4 w-4 mr-2" />Methods
          </TabsTrigger>
          <TabsTrigger value="products" data-testid="tab-products">
            <Package className="h-4 w-4 mr-2" />Products
          </TabsTrigger>
          <TabsTrigger value="customers" data-testid="tab-customers">
            <Users className="h-4 w-4 mr-2" />Customers
          </TabsTrigger>
          <TabsTrigger value="subscriptions" data-testid="tab-subscriptions">
            <RefreshCw className="h-4 w-4 mr-2" />Subscriptions
          </TabsTrigger>
          <TabsTrigger value="payments" data-testid="tab-payments">
            <DollarSign className="h-4 w-4 mr-2" />Payments
          </TabsTrigger>
        </TabsList>

        <TabsContent value="methods" forceMount className="data-[state=inactive]:hidden mt-6">
          <MethodsTab />
        </TabsContent>
        <TabsContent value="products" forceMount className="data-[state=inactive]:hidden mt-6">
          <PaymentGatewayPlaceholder />
        </TabsContent>
        <TabsContent value="customers" forceMount className="data-[state=inactive]:hidden mt-6">
          <PaymentGatewayPlaceholder />
        </TabsContent>
        <TabsContent value="subscriptions" forceMount className="data-[state=inactive]:hidden mt-6">
          <PaymentGatewayPlaceholder />
        </TabsContent>
        <TabsContent value="payments" forceMount className="data-[state=inactive]:hidden mt-6">
          <PaymentGatewayPlaceholder />
        </TabsContent>
      </Tabs>
    </div>
  );
}
