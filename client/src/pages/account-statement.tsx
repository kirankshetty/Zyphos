import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Receipt,
  CreditCard,
  BarChart3,
  Wallet,
  Gift,
  FileText,
  ArrowUpDown,
} from "lucide-react";

interface TransactionRecord {
  id: string;
  type: string;
  description: string;
  amount: string;
  currency: string;
  status: string;
  createdAt: string;
  referenceId?: string;
}

interface AccountStatementData {
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    totalAmount: string;
    currency: string;
    status: string;
    dueDate: string;
    createdAt: string;
  }>;
  transactions: TransactionRecord[];
  recentTransactions: TransactionRecord[];
  summary: {
    totalBilled: number;
    totalPaid: number;
    outstanding: number;
    totalCredits: number;
  };
  company: {
    id: string;
    orgName: string;
    currency: string;
  };
}

function getStatusVariant(status: string) {
  switch (status.toLowerCase()) {
    case "paid":
    case "completed":
      return "default";
    case "pending":
    case "processing":
      return "secondary";
    case "overdue":
    case "failed":
      return "destructive";
    case "draft":
      return "outline";
    default:
      return "secondary";
  }
}

function formatCurrency(amount: number | string, currency = "INR") {
  const num = typeof amount === "string" ? parseFloat(amount) : amount;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(num);
}

function formatDate(dateStr: string) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function SummaryCards({ summary, currency }: { summary: AccountStatementData["summary"]; currency: string }) {
  const cards = [
    { label: "Total Billed", value: summary.totalBilled, icon: Receipt },
    { label: "Total Paid", value: summary.totalPaid, icon: CreditCard },
    { label: "Outstanding", value: summary.outstanding, icon: Wallet },
    { label: "Total Credits", value: summary.totalCredits, icon: Gift },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => (
        <Card key={card.label}>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground" data-testid={`text-summary-label-${card.label.toLowerCase().replace(/\s/g, "-")}`}>
              {card.label}
            </CardTitle>
            <card.icon className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid={`text-summary-value-${card.label.toLowerCase().replace(/\s/g, "-")}`}>
              {formatCurrency(card.value, currency)}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function InvoicesTab({ invoices }: { invoices: AccountStatementData["invoices"] }) {
  if (!invoices || invoices.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <p className="text-center text-muted-foreground" data-testid="text-no-invoices">No invoices found.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice #</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Currency</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead>Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((invoice) => (
              <TableRow key={invoice.id} data-testid={`row-invoice-${invoice.id}`}>
                <TableCell className="font-medium" data-testid={`text-invoice-number-${invoice.id}`}>
                  {invoice.invoiceNumber}
                </TableCell>
                <TableCell data-testid={`text-invoice-amount-${invoice.id}`}>
                  {formatCurrency(invoice.totalAmount, invoice.currency)}
                </TableCell>
                <TableCell>{invoice.currency}</TableCell>
                <TableCell>
                  <Badge variant={getStatusVariant(invoice.status)} data-testid={`badge-invoice-status-${invoice.id}`}>
                    {invoice.status}
                  </Badge>
                </TableCell>
                <TableCell>{formatDate(invoice.dueDate)}</TableCell>
                <TableCell>{formatDate(invoice.createdAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function RecentTransactionsTab({ transactions }: { transactions: TransactionRecord[] }) {
  if (!transactions || transactions.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center py-8">
            <ArrowUpDown className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground" data-testid="text-no-recent-transactions">
              No recent invoice or payment transactions found.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          Showing latest {transactions.length} invoice & payment transaction{transactions.length !== 1 ? "s" : ""}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transactions.map((tx) => {
              const isCredit = tx.type === "credit";
              const amount = parseFloat(tx.amount || "0");
              return (
                <TableRow key={tx.id} data-testid={`row-recent-tx-${tx.id}`}>
                  <TableCell>
                    <Badge
                      className={isCredit
                        ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                        : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"}
                      variant="outline"
                      data-testid={`badge-recent-tx-type-${tx.id}`}
                    >
                      {isCredit ? "Payment" : "Invoice"}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[300px] truncate" data-testid={`text-recent-tx-desc-${tx.id}`}>
                    {tx.description}
                  </TableCell>
                  <TableCell className={`text-right font-medium ${isCredit ? "text-green-600" : "text-red-600"}`} data-testid={`text-recent-tx-amount-${tx.id}`}>
                    {isCredit ? "+" : "-"}{formatCurrency(Math.abs(amount), tx.currency || "USD")}
                  </TableCell>
                  <TableCell>
                    <Badge variant={getStatusVariant(tx.status)} data-testid={`badge-recent-tx-status-${tx.id}`}>
                      {tx.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatDate(tx.createdAt)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function UsageDetailsTab({ transactions, currency }: { transactions: TransactionRecord[]; currency: string }) {
  const dailyUsage = transactions.filter((t) => t.referenceId?.startsWith("daily-usage-"));
  const aiUsage = transactions.filter((t) => !t.referenceId?.startsWith("daily-usage-"));
  const totalUsage = transactions.reduce((s, t) => s + Math.abs(parseFloat(t.amount || "0")), 0);
  const dailyTotal = dailyUsage.reduce((s, t) => s + Math.abs(parseFloat(t.amount || "0")), 0);
  const aiTotal = aiUsage.reduce((s, t) => s + Math.abs(parseFloat(t.amount || "0")), 0);

  if (!transactions || transactions.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center py-8">
            <BarChart3 className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground" data-testid="text-no-usage-details">
              No usage data found for this organisation yet.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total Usage Charges</p>
            <p className="text-2xl font-bold mt-1 text-red-600" data-testid="text-total-usage">{formatCurrency(totalUsage, currency)}</p>
            <p className="text-xs text-muted-foreground mt-1">{transactions.length} transaction(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Platform Daily Usage</p>
            <p className="text-2xl font-bold mt-1" data-testid="text-daily-total">{formatCurrency(dailyTotal, currency)}</p>
            <p className="text-xs text-muted-foreground mt-1">{dailyUsage.length} day(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">AI & Workflow Charges</p>
            <p className="text-2xl font-bold mt-1" data-testid="text-ai-total">{formatCurrency(aiTotal, currency)}</p>
            <p className="text-xs text-muted-foreground mt-1">{aiUsage.length} transaction(s)</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <BarChart3 className="w-4 h-4" />
            Usage Breakdown ({transactions.length} entries)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.map((tx) => {
                const isDailyUsage = tx.referenceId?.startsWith("daily-usage-");
                const amount = Math.abs(parseFloat(tx.amount || "0"));
                return (
                  <TableRow key={tx.id} data-testid={`row-usage-${tx.id}`}>
                    <TableCell className="text-muted-foreground">{formatDate(tx.createdAt)}</TableCell>
                    <TableCell>
                      <Badge
                        className={isDailyUsage
                          ? "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400"
                          : "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400"}
                        variant="outline"
                        data-testid={`badge-usage-category-${tx.id}`}
                      >
                        {isDailyUsage ? "Daily Platform" : "AI / Workflow"}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[350px]">
                      <p className="text-sm truncate" data-testid={`text-usage-desc-${tx.id}`}>{tx.description}</p>
                    </TableCell>
                    <TableCell className="text-right font-medium text-red-600" data-testid={`text-usage-amount-${tx.id}`}>
                      -{formatCurrency(amount, tx.currency || currency)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function TransactionsTab({ transactions, title }: { transactions: TransactionRecord[]; title: string }) {
  if (!transactions || transactions.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <p className="text-center text-muted-foreground" data-testid={`text-no-${title.toLowerCase().replace(/\s/g, "-")}`}>
            No {title.toLowerCase()} found.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Currency</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Date</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transactions.map((tx) => (
              <TableRow key={tx.id} data-testid={`row-transaction-${tx.id}`}>
                <TableCell>
                  <Badge variant="outline" data-testid={`badge-transaction-type-${tx.id}`}>
                    {tx.type}
                  </Badge>
                </TableCell>
                <TableCell data-testid={`text-transaction-desc-${tx.id}`}>
                  {tx.description}
                </TableCell>
                <TableCell data-testid={`text-transaction-amount-${tx.id}`}>
                  {formatCurrency(tx.amount, tx.currency)}
                </TableCell>
                <TableCell>{tx.currency}</TableCell>
                <TableCell>
                  <Badge variant={getStatusVariant(tx.status)} data-testid={`badge-transaction-status-${tx.id}`}>
                    {tx.status}
                  </Badge>
                </TableCell>
                <TableCell>{formatDate(tx.createdAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export default function AccountStatementPage() {
  const { toast } = useToast();

  const { data, isLoading, error } = useQuery<AccountStatementData>({
    queryKey: ["/api/account-statement"],
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="p-6">
            <p className="text-center text-destructive" data-testid="text-error">
              Failed to load account statement. Please try again.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const invoices = data?.invoices ?? [];
  const transactions = data?.transactions ?? [];
  const summary = data?.summary ?? { totalBilled: 0, totalPaid: 0, outstanding: 0, totalCredits: 0 };
  const currency = data?.company?.currency ?? "INR";

  const recentTransactions = data?.recentTransactions ?? [];
  const usageTransactions = transactions.filter((t) => t.type === "debit");
  const costTransactions = transactions.filter((t) => t.type === "debit");
  const creditTransactions = transactions.filter((t) => t.type === "credit");
  const creditNoteTransactions = transactions.filter((t) => t.type === "credit");

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center gap-3 flex-wrap">
        <FileText className="h-6 w-6" />
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Account Statement</h1>
        {data?.company?.orgName && (
          <Badge variant="outline" data-testid="text-company-name">{data.company.orgName}</Badge>
        )}
      </div>

      <SummaryCards summary={summary} currency={currency} />

      <Tabs defaultValue="invoices" data-testid="tabs-account-statement">
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="invoices" data-testid="tab-invoices">
            <Receipt className="h-4 w-4 mr-1" />
            Invoices
          </TabsTrigger>
          <TabsTrigger value="recent" data-testid="tab-recent-transactions">
            <ArrowUpDown className="h-4 w-4 mr-1" />
            Recent Transactions
          </TabsTrigger>
          <TabsTrigger value="usage" data-testid="tab-usage-details">
            <BarChart3 className="h-4 w-4 mr-1" />
            Usage Details
          </TabsTrigger>
          <TabsTrigger value="cost" data-testid="tab-cost-details">
            <Wallet className="h-4 w-4 mr-1" />
            Cost Details
          </TabsTrigger>
          <TabsTrigger value="infra-credit" data-testid="tab-infra-credit">
            <Gift className="h-4 w-4 mr-1" />
            Infra Credit Details
          </TabsTrigger>
          <TabsTrigger value="credit-notes" data-testid="tab-credit-notes">
            <CreditCard className="h-4 w-4 mr-1" />
            Credit Notes
          </TabsTrigger>
        </TabsList>

        <TabsContent value="invoices">
          <InvoicesTab invoices={invoices} />
        </TabsContent>

        <TabsContent value="recent">
          <RecentTransactionsTab transactions={recentTransactions} />
        </TabsContent>

        <TabsContent value="usage">
          <UsageDetailsTab transactions={usageTransactions} currency={currency} />
        </TabsContent>

        <TabsContent value="cost">
          <TransactionsTab transactions={costTransactions} title="Cost Details" />
        </TabsContent>

        <TabsContent value="infra-credit">
          <TransactionsTab transactions={creditTransactions} title="Infra Credit Details" />
        </TabsContent>

        <TabsContent value="credit-notes">
          <TransactionsTab transactions={creditNoteTransactions} title="Credit Notes" />
        </TabsContent>
      </Tabs>
    </div>
  );
}
