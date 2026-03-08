import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Gift, ArrowUpCircle, ArrowDownCircle } from "lucide-react";

interface AccountStatementData {
  transactions: Array<{
    id: string;
    type: string;
    description: string;
    amount: string;
    currency: string;
    status: string;
    createdAt: string;
  }>;
  summary: {
    totalCredits: number;
  };
}

export default function BillingInfraCreditsPage() {
  const { data, isLoading } = useQuery<AccountStatementData>({
    queryKey: ["/api/account-statement"],
  });

  const transactions = data?.transactions || [];
  const creditTransactions = transactions.filter(t => t.type === "credit");
  const debitTransactions = transactions.filter(t => t.type === "debit");
  const totalCredited = creditTransactions.reduce((sum, t) => sum + Math.abs(parseFloat(t.amount || "0")), 0);
  const totalDebited = debitTransactions.reduce((sum, t) => sum + Math.abs(parseFloat(t.amount || "0")), 0);
  const availableCredits = data?.summary?.totalCredits ?? 0;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Infra Credit Details</h1>
        <p className="text-muted-foreground mt-1">View your infrastructure credits and their usage</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-sm text-muted-foreground">Available Credits</p>
            {isLoading ? (
              <Skeleton className="h-9 w-24 mx-auto mt-1" />
            ) : (
              <p className="text-3xl font-bold mt-1 text-green-600" data-testid="text-available-credits">
                ${availableCredits.toFixed(2)}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-sm text-muted-foreground">Total Credited</p>
            {isLoading ? (
              <Skeleton className="h-9 w-24 mx-auto mt-1" />
            ) : (
              <p className="text-3xl font-bold mt-1 text-emerald-600" data-testid="text-total-credited">
                ${totalCredited.toFixed(2)}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <p className="text-sm text-muted-foreground">Credits Used</p>
            {isLoading ? (
              <Skeleton className="h-9 w-24 mx-auto mt-1" />
            ) : (
              <p className="text-3xl font-bold mt-1 text-orange-600" data-testid="text-used-credits">
                ${totalDebited.toFixed(2)}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Gift className="w-5 h-5" />
            Credit History
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : transactions.length === 0 ? (
            <div className="rounded-lg border p-12 text-center">
              <Gift className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground" data-testid="text-no-credits">
                No credit transactions found
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.map((tx) => (
                  <TableRow key={tx.id} data-testid={`row-transaction-${tx.id}`}>
                    <TableCell className="text-sm">
                      {new Date(tx.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-sm font-medium">{tx.description}</TableCell>
                    <TableCell>
                      <Badge
                        variant={tx.type === "credit" ? "default" : "secondary"}
                        className="gap-1"
                      >
                        {tx.type === "credit" ? (
                          <ArrowUpCircle className="w-3 h-3" />
                        ) : (
                          <ArrowDownCircle className="w-3 h-3" />
                        )}
                        {tx.type}
                      </Badge>
                    </TableCell>
                    <TableCell className={`text-right font-semibold ${tx.type === "credit" ? "text-green-600" : "text-orange-600"}`}>
                      {tx.type === "credit" ? "+" : "-"}${Math.abs(parseFloat(tx.amount)).toFixed(2)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{tx.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}