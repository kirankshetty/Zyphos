import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { FileText, Eye, Download, Loader2 } from "lucide-react";

interface InvoiceItem {
  description: string;
  quantity: number;
  rate: string;
  amount: string;
}

interface Invoice {
  id: string;
  invoiceNumber: string;
  companyId: string;
  items: InvoiceItem[];
  subtotal: string;
  taxRate: string;
  taxAmount: string;
  discount: string;
  totalAmount: string;
  currency: string;
  dueDate: string;
  notes: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
}

const STATUS_COLORS: Record<string, string> = {
  paid: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
  sent: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
  draft: "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400",
  overdue: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
};

function getCurrencySymbol(currency: string) {
  const map: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };
  return map[currency] || currency + " ";
}

function formatCurrency(amount: string | number, currency: string) {
  const num = typeof amount === "string" ? parseFloat(amount) : amount;
  return `${getCurrencySymbol(currency)}${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function InvoiceDetailDialog({ invoice, open, onClose }: { invoice: Invoice | null; open: boolean; onClose: () => void }) {
  if (!invoice) return null;
  const cs = getCurrencySymbol(invoice.currency);
  const periodMatch = invoice.notes?.match(/Billing period: (.+?)\./);
  const billingPeriod = periodMatch ? periodMatch[1] : null;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg">Tax Invoice</DialogTitle>
        </DialogHeader>

        <div className="space-y-6 text-sm" data-testid="invoice-detail">
          <div className="flex justify-between items-start">
            <div>
              <h3 className="text-base font-bold text-primary">Zyphos Platform</h3>
              <p className="text-muted-foreground text-xs mt-1">AI-Powered Business Apps Solution</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Invoice#</p>
              <p className="font-semibold">{invoice.invoiceNumber}</p>
            </div>
          </div>

          <Separator />

          <div className="grid grid-cols-2 gap-6">
            <div>
              <p className="text-xs text-muted-foreground mb-1">Bill To</p>
              <p className="font-medium">Company ID: {invoice.companyId}</p>
              {billingPeriod && (
                <p className="text-xs text-muted-foreground mt-1">Period: {billingPeriod}</p>
              )}
            </div>
            <div className="text-right">
              <div className="flex justify-end gap-6">
                <div>
                  <p className="text-xs text-muted-foreground">Invoice Date</p>
                  <p className="font-medium">{formatDate(invoice.createdAt)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Due Date</p>
                  <p className="font-medium">{formatDate(invoice.dueDate)}</p>
                </div>
              </div>
              <div className="mt-2">
                <p className="text-xs text-muted-foreground">Terms</p>
                <p className="font-medium">Due on Receipt</p>
              </div>
            </div>
          </div>

          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-10">#</TableHead>
                <TableHead>Item & Description</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Rate ({cs})</TableHead>
                <TableHead className="text-right">Amount ({cs})</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(invoice.items || []).map((item: InvoiceItem, idx: number) => (
                <TableRow key={idx}>
                  <TableCell>{idx + 1}</TableCell>
                  <TableCell className="font-medium">{item.description}</TableCell>
                  <TableCell className="text-right">{item.quantity}</TableCell>
                  <TableCell className="text-right">{parseFloat(item.rate).toFixed(2)}</TableCell>
                  <TableCell className="text-right">{parseFloat(item.amount).toFixed(2)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex justify-end">
            <div className="w-64 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Sub Total</span>
                <span>{formatCurrency(invoice.subtotal, invoice.currency)}</span>
              </div>
              {parseFloat(invoice.discount) > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Discount</span>
                  <span>-{formatCurrency(invoice.discount, invoice.currency)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Tax ({invoice.taxRate}%)</span>
                <span>{formatCurrency(invoice.taxAmount, invoice.currency)}</span>
              </div>
              <Separator />
              <div className="flex justify-between font-bold text-base">
                <span>Total</span>
                <span>{formatCurrency(invoice.totalAmount, invoice.currency)}</span>
              </div>
            </div>
          </div>

          {invoice.notes && (
            <div className="bg-muted/30 rounded-lg p-4">
              <p className="text-xs font-medium mb-1">Notes</p>
              <p className="text-xs text-muted-foreground">{invoice.notes}</p>
            </div>
          )}

          <div className="bg-muted/30 rounded-lg p-4">
            <p className="text-xs font-medium mb-2">Terms & Conditions</p>
            <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside">
              <li>This is a system-generated invoice for platform usage charges.</li>
              <li>Payment is due on receipt of this invoice.</li>
              <li>Credits purchased are non-refundable.</li>
              <li>Usage charges are calculated based on active resources during the billing period.</li>
              <li>For billing queries, contact support through the helpdesk.</li>
            </ol>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function BillingInvoicesPage() {
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);

  const { data: invoices = [], isLoading } = useQuery<Invoice[]>({
    queryKey: ["/api/invoices"],
    select: (res: any) => Array.isArray(res) ? res : res?.data ?? [],
  });

  const totalBilled = invoices.reduce((s, inv) => s + parseFloat(inv.totalAmount || "0"), 0);
  const paidInvoices = invoices.filter((inv) => inv.status === "paid");
  const totalPaid = paidInvoices.reduce((s, inv) => s + parseFloat(inv.totalAmount || "0"), 0);
  const outstanding = totalBilled - totalPaid;
  const currency = invoices[0]?.currency || "USD";

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Invoices</h1>
        <p className="text-muted-foreground mt-1">View and download all your billing invoices</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total Billed</p>
            <p className="text-2xl font-bold mt-1" data-testid="text-total-billed">
              {formatCurrency(totalBilled, currency)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">{invoices.length} invoice(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total Paid</p>
            <p className="text-2xl font-bold mt-1 text-green-600" data-testid="text-total-paid">
              {formatCurrency(totalPaid, currency)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">{paidInvoices.length} paid</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Outstanding</p>
            <p className={`text-2xl font-bold mt-1 ${outstanding > 0 ? "text-orange-600" : "text-green-600"}`} data-testid="text-outstanding">
              {formatCurrency(outstanding, currency)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {invoices.length - paidInvoices.length} unpaid
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5" />
            Invoice History
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : invoices.length === 0 ? (
            <div className="text-center py-12">
              <FileText className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground" data-testid="text-no-invoices">
                No invoices generated yet. Invoices are automatically generated every 30 days from your registration date.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead className="text-right">Subtotal</TableHead>
                  <TableHead className="text-right">Tax</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((inv) => (
                  <TableRow key={inv.id} data-testid={`row-invoice-${inv.id}`}>
                    <TableCell className="font-medium">{inv.invoiceNumber}</TableCell>
                    <TableCell>{formatDate(inv.createdAt)}</TableCell>
                    <TableCell>{formatDate(inv.dueDate)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(inv.subtotal, inv.currency)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(inv.taxAmount, inv.currency)}</TableCell>
                    <TableCell className="text-right font-semibold">{formatCurrency(inv.totalAmount, inv.currency)}</TableCell>
                    <TableCell>
                      <Badge className={STATUS_COLORS[inv.status] || STATUS_COLORS.draft} variant="outline">
                        {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => setSelectedInvoice(inv)}
                          data-testid={`button-view-invoice-${inv.id}`}
                        >
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => {
                            setSelectedInvoice(inv);
                            setTimeout(() => window.print(), 500);
                          }}
                          data-testid={`button-download-invoice-${inv.id}`}
                        >
                          <Download className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <InvoiceDetailDialog
        invoice={selectedInvoice}
        open={!!selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
      />
    </div>
  );
}