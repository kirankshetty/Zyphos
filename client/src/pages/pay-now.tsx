import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { PaymentMethod } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import {
  CreditCard,
  DollarSign,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  ArrowUpCircle,
  ArrowDownCircle,
  Clock,
  Wallet,
} from "lucide-react";

interface CreditStatus {
  currentBalance: number;
  creditLimit: number;
  isOverLimit: boolean;
  lastTopUp: { amount: string; date: string } | null;
  recentTransactions: Array<{
    id: string;
    type: string;
    description: string;
    amount: string;
    status: string;
    createdAt: string;
    referenceId: string;
  }>;
}

export default function PayNowPage() {
  const [topUpAmount, setTopUpAmount] = useState("");
  const [selectedMethodId, setSelectedMethodId] = useState("");
  const { toast } = useToast();

  const { data: creditStatus, isLoading } = useQuery<CreditStatus>({
    queryKey: ["/api/credit-status"],
  });

  const { data: paymentMethods } = useQuery<PaymentMethod[]>({
    queryKey: ["/api/payment-methods"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const topUpMutation = useMutation({
    mutationFn: async (data: { amount: string; paymentMethodId: string }) => {
      const res = await apiRequest("POST", "/api/credits/top-up", data);
      return res.json();
    },
    onSuccess: (data) => {
      toast({ title: data.message || "Credits added successfully" });
      setTopUpAmount("");
      setSelectedMethodId("");
      queryClient.invalidateQueries({ queryKey: ["/api/credit-status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/account-statement"] });
    },
    onError: (err: Error) => {
      toast({ title: err.message || "Failed to process payment", variant: "destructive" });
    },
  });

  const balance = creditStatus?.currentBalance ?? 0;
  const creditLimit = creditStatus?.creditLimit ?? -100;
  const isNegative = balance < 0;
  const isOverLimit = creditStatus?.isOverLimit ?? false;
  const amountNeeded = isNegative ? Math.abs(balance) : 0;
  const parsedAmount = parseFloat(topUpAmount) || 0;

  const activeMethods = (paymentMethods || []).filter((pm: any) => pm.isActive);

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Pay Now</h1>
        <p className="text-muted-foreground mt-1">Top up your credits to keep your account active</p>
      </div>

      {isOverLimit && (
        <Alert variant="destructive" data-testid="alert-over-limit">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Credit Limit Exceeded</AlertTitle>
          <AlertDescription>
            Your balance (${balance.toFixed(2)}) has exceeded the allowed limit of ${creditLimit.toFixed(2)}.
            Please top up immediately to restore full access to platform features.
          </AlertDescription>
        </Alert>
      )}

      {isNegative && !isOverLimit && (
        <Alert data-testid="alert-negative-balance">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Negative Balance</AlertTitle>
          <AlertDescription>
            Your current balance is ${balance.toFixed(2)}. Consider topping up to avoid service interruptions.
            Credit limit: ${creditLimit.toFixed(2)}.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-lg ${isNegative ? "bg-red-500/10" : "bg-green-500/10"}`}>
                <Wallet className={`w-5 h-5 ${isNegative ? "text-red-600" : "text-green-600"}`} />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Current Balance</p>
                {isLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <p className={`text-2xl font-bold ${isNegative ? "text-red-600" : "text-green-600"}`} data-testid="text-current-balance">
                    ${balance.toFixed(2)}
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-500/10">
                <CreditCard className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Last Top-Up</p>
                {isLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <p className="text-2xl font-bold" data-testid="text-last-topup">
                    {creditStatus?.lastTopUp ? `$${parseFloat(creditStatus.lastTopUp.amount).toFixed(2)}` : "--"}
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-lg ${isOverLimit ? "bg-red-500/10" : "bg-orange-500/10"}`}>
                <AlertCircle className={`w-5 h-5 ${isOverLimit ? "text-red-600" : "text-orange-600"}`} />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Credit Limit</p>
                {isLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <p className="text-2xl font-bold" data-testid="text-credit-limit">
                    ${creditLimit.toFixed(2)}
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="w-5 h-5" />
              Add Credits
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {isNegative && (
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="text-sm text-muted-foreground">Minimum top-up to clear negative balance:</p>
                <p className="text-lg font-bold text-orange-600" data-testid="text-amount-needed">${amountNeeded.toFixed(2)}</p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="topup-amount">Credit Amount</Label>
              <div className="relative">
                <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  id="topup-amount"
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="Enter amount"
                  className="pl-9"
                  value={topUpAmount}
                  onChange={(e) => setTopUpAmount(e.target.value)}
                  data-testid="input-topup-amount"
                />
              </div>
            </div>

            {parsedAmount > 0 && (
              <div className="rounded-lg border p-4 space-y-2" data-testid="summary-card">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Credit Amount</span>
                  <span className="font-medium">${parsedAmount.toFixed(2)}</span>
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">Net Payable Amount</span>
                  <span className="text-lg font-bold text-green-600">${parsedAmount.toFixed(2)}</span>
                </div>
                {isNegative && (
                  <>
                    <Separator />
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Balance After Top-Up</span>
                      <span className={`font-medium ${(balance + parsedAmount) >= 0 ? "text-green-600" : "text-orange-600"}`}>
                        ${(balance + parsedAmount).toFixed(2)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label>Payment Method</Label>
              {activeMethods.length === 0 ? (
                <div className="rounded-lg border border-dashed p-4 text-center">
                  <CreditCard className="w-6 h-6 mx-auto text-muted-foreground/40 mb-2" />
                  <p className="text-sm text-muted-foreground">No payment methods configured</p>
                  <p className="text-xs text-muted-foreground mt-1">Add one from the Payment Methods page</p>
                </div>
              ) : (
                <Select value={selectedMethodId} onValueChange={setSelectedMethodId}>
                  <SelectTrigger data-testid="select-payment-method">
                    <SelectValue placeholder="Select payment method" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeMethods.map((pm: any) => (
                      <SelectItem key={pm.id} value={pm.id} data-testid={`option-method-${pm.id}`}>
                        {pm.methodType} — {pm.accountName || pm.bankName || pm.providerName || "Account"}
                        {pm.isDefault && " (Default)"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <Button
              className="w-full"
              size="lg"
              disabled={!parsedAmount || parsedAmount <= 0 || topUpMutation.isPending}
              onClick={() => topUpMutation.mutate({ amount: topUpAmount, paymentMethodId: selectedMethodId })}
              data-testid="button-submit-payment"
            >
              {topUpMutation.isPending ? (
                <Clock className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <CreditCard className="w-4 h-4 mr-2" />
              )}
              {topUpMutation.isPending ? "Processing..." : `Pay $${parsedAmount > 0 ? parsedAmount.toFixed(2) : "0.00"}`}
            </Button>
            <p className="text-xs text-center text-muted-foreground">
              Payments are processed securely
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5" />
              Recent Transactions
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : !creditStatus?.recentTransactions?.length ? (
              <div className="rounded-lg border p-8 text-center">
                <DollarSign className="w-8 h-8 mx-auto text-muted-foreground/40 mb-2" />
                <p className="text-sm text-muted-foreground">No transactions yet</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {creditStatus.recentTransactions.map((tx) => (
                    <TableRow key={tx.id} data-testid={`row-transaction-${tx.id}`}>
                      <TableCell className="text-xs whitespace-nowrap">
                        {new Date(tx.createdAt).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-xs max-w-[200px] truncate">{tx.description}</TableCell>
                      <TableCell className={`text-right text-xs font-semibold ${tx.type === "credit" ? "text-green-600" : "text-orange-600"}`}>
                        {tx.type === "credit" ? "+" : "-"}${Math.abs(parseFloat(tx.amount)).toFixed(2)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={tx.status === "completed" ? "default" : "secondary"} className="text-xs">
                          {tx.status === "completed" ? (
                            <CheckCircle className="w-3 h-3 mr-1" />
                          ) : (
                            <Clock className="w-3 h-3 mr-1" />
                          )}
                          {tx.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}