import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { PaymentMethod } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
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

export default function PaymentMethodsPage() {
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);

  const { data: methods, isLoading } = useQuery<PaymentMethod[]>({
    queryKey: ["/api/payment-methods"],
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
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            Payment Methods
          </h1>
          <p className="text-sm text-muted-foreground" data-testid="text-page-description">
            Manage payment methods for invoicing and billing
          </p>
        </div>
        <Button onClick={openCreate} data-testid="button-create-payment-method">
          <Plus className="h-4 w-4 mr-2" />
          Add Payment Method
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-5 w-40" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-4 w-full mb-2" />
                <Skeleton className="h-4 w-3/4" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : !methods?.length ? (
        <Card>
          <CardContent className="py-12 text-center">
            <CreditCard className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground" data-testid="text-empty-state">
              No payment methods configured yet
            </p>
            <Button className="mt-4" onClick={openCreate} data-testid="button-create-first">
              <Plus className="h-4 w-4 mr-2" />
              Add First Payment Method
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
                  <CardTitle className="text-base truncate" data-testid={`text-method-name-${method.id}`}>
                    {method.name}
                  </CardTitle>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  {method.isDefault && (
                    <Star className="h-4 w-4 text-amber-500 fill-amber-500" data-testid={`icon-default-${method.id}`} />
                  )}
                  <Badge
                    variant={method.status === "active" ? "default" : "secondary"}
                    data-testid={`badge-status-${method.id}`}
                  >
                    {method.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" data-testid={`badge-type-${method.id}`}>
                    {getTypeLabel(method.type)}
                  </Badge>
                  {method.provider && (
                    <span className="text-sm text-muted-foreground" data-testid={`text-provider-${method.id}`}>
                      {method.provider}
                    </span>
                  )}
                </div>

                {method.supportedCurrencies && method.supportedCurrencies.length > 0 && (
                  <div className="flex items-center gap-1 flex-wrap" data-testid={`currencies-${method.id}`}>
                    {method.supportedCurrencies.map((currency) => (
                      <Badge key={currency} variant="secondary" data-testid={`badge-currency-${method.id}-${currency}`}>
                        {currency}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1 pt-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEdit(method)}
                    data-testid={`button-edit-${method.id}`}
                  >
                    <Pencil className="h-4 w-4 mr-1" />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openDelete(method.id)}
                    data-testid={`button-delete-${method.id}`}
                  >
                    <Trash2 className="h-4 w-4 mr-1" />
                    Delete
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
            <DialogTitle data-testid="text-dialog-title">
              {editingId ? "Edit Payment Method" : "Add Payment Method"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pm-name">Name</Label>
              <Input
                id="pm-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Company Bank Account"
                data-testid="input-name"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pm-type">Type</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger data-testid="select-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value} data-testid={`option-type-${t.value}`}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="pm-provider">Provider</Label>
              <Input
                id="pm-provider"
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
                placeholder="e.g. Stripe, Razorpay"
                data-testid="input-provider"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pm-account-details">Account Details (JSON)</Label>
              <Textarea
                id="pm-account-details"
                value={form.accountDetails}
                onChange={(e) => setForm({ ...form, accountDetails: e.target.value })}
                rows={4}
                className="font-mono text-sm"
                data-testid="input-account-details"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pm-currencies">Supported Currencies (comma-separated)</Label>
              <Input
                id="pm-currencies"
                value={form.supportedCurrencies}
                onChange={(e) => setForm({ ...form, supportedCurrencies: e.target.value })}
                placeholder="e.g. USD, EUR, INR"
                data-testid="input-currencies"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pm-status">Status</Label>
              <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger data-testid="select-status">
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
                id="pm-default"
                checked={form.isDefault}
                onCheckedChange={(checked) => setForm({ ...form, isDefault: !!checked })}
                data-testid="checkbox-default"
              />
              <Label htmlFor="pm-default" className="cursor-pointer">
                Set as default payment method
              </Label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} data-testid="button-cancel">
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={!form.name || isSaving}
              data-testid="button-save"
            >
              {isSaving ? "Saving..." : editingId ? "Update" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle data-testid="text-delete-title">Delete Payment Method</AlertDialogTitle>
            <AlertDialogDescription data-testid="text-delete-description">
              Are you sure you want to delete this payment method? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => { setDeleteDialogOpen(false); setDeletingId(null); }}
              data-testid="button-cancel-delete"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingId && deleteMutation.mutate(deletingId)}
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
