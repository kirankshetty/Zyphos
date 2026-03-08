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
  TrendingUp,
  TrendingDown,
  Minus,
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

interface CreditNoteRecord {
  id: string;
  creditNoteNumber: string;
  companyId: string;
  amount: string;
  currency: string;
  reason: string;
  status: string;
  appliedToInvoice: string | null;
  appliedAt: string | null;
  issuedBy: string;
  createdAt: string;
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
  creditNotes: CreditNoteRecord[];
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

interface MonthlyData {
  month: string;
  label: string;
  total: number;
  platform: number;
  users: number;
  employees: number;
  workflows: number;
  aiAgents: number;
  storage: number;
  aiServices: number;
}

function parseCostDrivers(description: string): Record<string, number> {
  const drivers: Record<string, number> = {};
  const lines = description.split("; ");
  for (const line of lines) {
    const match = line.match(/(.+?):\s*\$([0-9.]+)/);
    if (!match) continue;
    const label = match[1].toLowerCase().trim();
    const val = parseFloat(match[2]);
    if (label.includes("platform fee")) drivers.platform = val;
    else if (label.includes("user")) drivers.users = val;
    else if (label.includes("employee")) drivers.employees = val;
    else if (label.includes("workflow")) drivers.workflows = val;
    else if (label.includes("ai agent")) drivers.aiAgents = val;
    else if (label.includes("storage")) drivers.storage = val;
  }
  return drivers;
}

function CostDetailsTab({ transactions, currency }: { transactions: TransactionRecord[]; currency: string }) {
  if (!transactions || transactions.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center py-8">
            <Wallet className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground" data-testid="text-no-cost-details">
              No cost data available yet. Costs are recorded as your organisation uses the platform.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const monthlyMap = new Map<string, MonthlyData>();

  for (const tx of transactions) {
    const d = new Date(tx.createdAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
    const amount = Math.abs(parseFloat(tx.amount || "0"));

    if (!monthlyMap.has(key)) {
      monthlyMap.set(key, { month: key, label, total: 0, platform: 0, users: 0, employees: 0, workflows: 0, aiAgents: 0, storage: 0, aiServices: 0 });
    }
    const entry = monthlyMap.get(key)!;
    entry.total += amount;

    const isDailyUsage = tx.referenceId?.startsWith("daily-usage-");
    if (isDailyUsage) {
      const drivers = parseCostDrivers(tx.description);
      entry.platform += drivers.platform || 0;
      entry.users += drivers.users || 0;
      entry.employees += drivers.employees || 0;
      entry.workflows += drivers.workflows || 0;
      entry.aiAgents += drivers.aiAgents || 0;
      entry.storage += drivers.storage || 0;
    } else {
      entry.aiServices += amount;
    }
  }

  const months = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  const maxTotal = Math.max(...months.map((m) => m.total), 1);

  const totalAll = months.reduce((s, m) => s + m.total, 0);
  const avgMonthly = months.length > 0 ? totalAll / months.length : 0;

  const costDriverTotals = [
    { label: "Platform Fee", value: months.reduce((s, m) => s + m.platform, 0), color: "bg-blue-500" },
    { label: "Active Users", value: months.reduce((s, m) => s + m.users, 0), color: "bg-indigo-500" },
    { label: "Employees", value: months.reduce((s, m) => s + m.employees, 0), color: "bg-cyan-500" },
    { label: "Workflows", value: months.reduce((s, m) => s + m.workflows, 0), color: "bg-emerald-500" },
    { label: "AI Agents", value: months.reduce((s, m) => s + m.aiAgents, 0), color: "bg-violet-500" },
    { label: "Storage", value: months.reduce((s, m) => s + m.storage, 0), color: "bg-amber-500" },
    { label: "AI Services", value: months.reduce((s, m) => s + m.aiServices, 0), color: "bg-rose-500" },
  ].filter((d) => d.value > 0);
  const maxDriver = Math.max(...costDriverTotals.map((d) => d.value), 1);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total Cost (All Time)</p>
            <p className="text-2xl font-bold mt-1" data-testid="text-total-cost">{formatCurrency(totalAll, currency)}</p>
            <p className="text-xs text-muted-foreground mt-1">{months.length} month(s) of data</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Average Monthly Cost</p>
            <p className="text-2xl font-bold mt-1" data-testid="text-avg-monthly">{formatCurrency(avgMonthly, currency)}</p>
            <p className="text-xs text-muted-foreground mt-1">across {months.length} month(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Current Month</p>
            <p className="text-2xl font-bold mt-1" data-testid="text-current-month-cost">
              {months.length > 0 ? formatCurrency(months[months.length - 1].total, currency) : formatCurrency(0, currency)}
            </p>
            {months.length >= 2 && (() => {
              const curr = months[months.length - 1].total;
              const prev = months[months.length - 2].total;
              const pct = prev > 0 ? ((curr - prev) / prev) * 100 : 0;
              return (
                <div className={`flex items-center gap-1 text-xs mt-1 ${pct > 0 ? "text-red-500" : pct < 0 ? "text-green-500" : "text-muted-foreground"}`}>
                  {pct > 0 ? <TrendingUp className="w-3 h-3" /> : pct < 0 ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                  {Math.abs(pct).toFixed(1)}% vs previous month
                </div>
              );
            })()}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <BarChart3 className="w-4 h-4" />
            Monthly Cost Trend
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {months.map((m, idx) => {
              const pct = (m.total / maxTotal) * 100;
              const prev = idx > 0 ? months[idx - 1].total : null;
              const change = prev !== null && prev > 0 ? ((m.total - prev) / prev) * 100 : null;
              return (
                <div key={m.month} data-testid={`row-month-trend-${m.month}`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium w-28">{m.label}</span>
                    <div className="flex items-center gap-2">
                      {change !== null && (
                        <span className={`text-xs ${change > 0 ? "text-red-500" : change < 0 ? "text-green-500" : "text-muted-foreground"}`}>
                          {change > 0 ? "+" : ""}{change.toFixed(1)}%
                        </span>
                      )}
                      <span className="text-sm font-semibold w-28 text-right">{formatCurrency(m.total, currency)}</span>
                    </div>
                  </div>
                  <div className="h-6 bg-muted rounded-full overflow-hidden">
                    <div className="h-full rounded-full flex" style={{ width: `${Math.max(pct, 2)}%` }}>
                      {m.platform > 0 && <div className="bg-blue-500 h-full" style={{ width: `${(m.platform / m.total) * 100}%` }} title="Platform" />}
                      {m.users > 0 && <div className="bg-indigo-500 h-full" style={{ width: `${(m.users / m.total) * 100}%` }} title="Users" />}
                      {m.employees > 0 && <div className="bg-cyan-500 h-full" style={{ width: `${(m.employees / m.total) * 100}%` }} title="Employees" />}
                      {m.workflows > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${(m.workflows / m.total) * 100}%` }} title="Workflows" />}
                      {m.aiAgents > 0 && <div className="bg-violet-500 h-full" style={{ width: `${(m.aiAgents / m.total) * 100}%` }} title="AI Agents" />}
                      {m.storage > 0 && <div className="bg-amber-500 h-full" style={{ width: `${(m.storage / m.total) * 100}%` }} title="Storage" />}
                      {m.aiServices > 0 && <div className="bg-rose-500 h-full" style={{ width: `${(m.aiServices / m.total) * 100}%` }} title="AI Services" />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-4 mt-4 pt-4 border-t">
            <div className="flex items-center gap-1.5 text-xs"><div className="w-3 h-3 rounded-sm bg-blue-500" /> Platform</div>
            <div className="flex items-center gap-1.5 text-xs"><div className="w-3 h-3 rounded-sm bg-indigo-500" /> Users</div>
            <div className="flex items-center gap-1.5 text-xs"><div className="w-3 h-3 rounded-sm bg-cyan-500" /> Employees</div>
            <div className="flex items-center gap-1.5 text-xs"><div className="w-3 h-3 rounded-sm bg-emerald-500" /> Workflows</div>
            <div className="flex items-center gap-1.5 text-xs"><div className="w-3 h-3 rounded-sm bg-violet-500" /> AI Agents</div>
            <div className="flex items-center gap-1.5 text-xs"><div className="w-3 h-3 rounded-sm bg-amber-500" /> Storage</div>
            <div className="flex items-center gap-1.5 text-xs"><div className="w-3 h-3 rounded-sm bg-rose-500" /> AI Services</div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Wallet className="w-4 h-4" />
            Cost Drivers (All Time)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {costDriverTotals.map((driver) => {
              const pct = (driver.value / maxDriver) * 100;
              const sharePct = totalAll > 0 ? (driver.value / totalAll) * 100 : 0;
              return (
                <div key={driver.label} data-testid={`row-driver-${driver.label.toLowerCase().replace(/\s/g, "-")}`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium">{driver.label}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground">{sharePct.toFixed(1)}%</span>
                      <span className="text-sm font-semibold w-28 text-right">{formatCurrency(driver.value, currency)}</span>
                    </div>
                  </div>
                  <div className="h-3 bg-muted rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${driver.color}`} style={{ width: `${Math.max(pct, 2)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Monthly Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Platform</TableHead>
                <TableHead className="text-right">Users</TableHead>
                <TableHead className="text-right">Employees</TableHead>
                <TableHead className="text-right">Workflows</TableHead>
                <TableHead className="text-right">AI Agents</TableHead>
                <TableHead className="text-right">Storage</TableHead>
                <TableHead className="text-right">AI Services</TableHead>
                <TableHead className="text-right font-semibold">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((m) => (
                <TableRow key={m.month} data-testid={`row-monthly-${m.month}`}>
                  <TableCell className="font-medium">{m.label}</TableCell>
                  <TableCell className="text-right">{m.platform > 0 ? formatCurrency(m.platform, currency) : "—"}</TableCell>
                  <TableCell className="text-right">{m.users > 0 ? formatCurrency(m.users, currency) : "—"}</TableCell>
                  <TableCell className="text-right">{m.employees > 0 ? formatCurrency(m.employees, currency) : "—"}</TableCell>
                  <TableCell className="text-right">{m.workflows > 0 ? formatCurrency(m.workflows, currency) : "—"}</TableCell>
                  <TableCell className="text-right">{m.aiAgents > 0 ? formatCurrency(m.aiAgents, currency) : "—"}</TableCell>
                  <TableCell className="text-right">{m.storage > 0 ? formatCurrency(m.storage, currency) : "—"}</TableCell>
                  <TableCell className="text-right">{m.aiServices > 0 ? formatCurrency(m.aiServices, currency) : "—"}</TableCell>
                  <TableCell className="text-right font-bold">{formatCurrency(m.total, currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function CreditNotesTab({ creditNotes, currency }: { creditNotes: CreditNoteRecord[]; currency: string }) {
  if (!creditNotes || creditNotes.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center py-8">
            <CreditCard className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground" data-testid="text-no-credit-notes">
              No credit notes have been issued to your account.
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Credit notes are issued by the platform when adjustments are made to your billing.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const totalIssued = creditNotes.reduce((s, cn) => s + parseFloat(cn.amount || "0"), 0);
  const applied = creditNotes.filter((cn) => cn.status === "applied");
  const totalApplied = applied.reduce((s, cn) => s + parseFloat(cn.amount || "0"), 0);
  const pending = creditNotes.filter((cn) => cn.status === "issued");
  const totalPending = pending.reduce((s, cn) => s + parseFloat(cn.amount || "0"), 0);

  const STATUS_STYLES: Record<string, string> = {
    issued: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400",
    applied: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
    expired: "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400",
    cancelled: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total Credit Notes</p>
            <p className="text-2xl font-bold mt-1 text-green-600" data-testid="text-total-cn-issued">
              {formatCurrency(totalIssued, currency)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">{creditNotes.length} note(s) issued</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Applied to Invoices</p>
            <p className="text-2xl font-bold mt-1" data-testid="text-total-cn-applied">
              {formatCurrency(totalApplied, currency)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">{applied.length} applied</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Pending Adjustment</p>
            <p className={`text-2xl font-bold mt-1 ${totalPending > 0 ? "text-amber-600" : ""}`} data-testid="text-total-cn-pending">
              {formatCurrency(totalPending, currency)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {pending.length} pending — will be adjusted in next billing cycle
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <CreditCard className="w-4 h-4" />
            Credit Notes ({creditNotes.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Credit Note #</TableHead>
                <TableHead>Date Issued</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Applied Date</TableHead>
                <TableHead>Issued By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {creditNotes.map((cn) => (
                <TableRow key={cn.id} data-testid={`row-credit-note-${cn.id}`}>
                  <TableCell className="font-medium" data-testid={`text-cn-number-${cn.id}`}>
                    {cn.creditNoteNumber}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatDate(cn.createdAt)}</TableCell>
                  <TableCell className="max-w-[250px] truncate" data-testid={`text-cn-reason-${cn.id}`}>
                    {cn.reason}
                  </TableCell>
                  <TableCell className="text-right font-medium text-green-600" data-testid={`text-cn-amount-${cn.id}`}>
                    +{formatCurrency(cn.amount, cn.currency || currency)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={STATUS_STYLES[cn.status] || STATUS_STYLES.issued}
                      variant="outline"
                      data-testid={`badge-cn-status-${cn.id}`}
                    >
                      {cn.status.charAt(0).toUpperCase() + cn.status.slice(1)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {cn.appliedAt ? formatDate(cn.appliedAt) : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">{cn.issuedBy || "—"}</TableCell>
                </TableRow>
              ))}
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
  const creditNoteRecords = data?.creditNotes ?? [];
  const usageTransactions = transactions.filter((t) => t.type === "debit");
  const costTransactions = transactions.filter((t) => t.type === "debit");
  const creditTransactions = transactions.filter((t) => t.type === "credit");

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
            Credit Details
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
          <CostDetailsTab transactions={costTransactions} currency={currency} />
        </TabsContent>

        <TabsContent value="infra-credit">
          <TransactionsTab transactions={creditTransactions} title="Credit Details" />
        </TabsContent>

        <TabsContent value="credit-notes">
          <CreditNotesTab creditNotes={creditNoteRecords} currency={currency} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
