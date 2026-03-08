import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { RefreshCw, CreditCard, CheckCircle2, AlertTriangle } from "lucide-react";

export default function AutoPayPage() {
  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="text-page-title">Auto Pay</h1>
          <p className="text-muted-foreground mt-1">Manage automatic payment settings for your subscription</p>
        </div>
        <Badge variant="secondary" className="gap-1.5" data-testid="badge-autopay-status">
          <AlertTriangle className="w-3 h-3" />
          Not Configured
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <RefreshCw className="w-5 h-5" />
            Auto Pay Settings
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <Label className="text-base font-medium">Enable Auto Pay</Label>
              <p className="text-sm text-muted-foreground">
                Automatically pay invoices when they are due
              </p>
            </div>
            <Switch data-testid="switch-autopay-enable" />
          </div>

          <Separator />

          <div className="space-y-3">
            <Label className="text-base font-medium">Payment Method</Label>
            <Card className="border-dashed">
              <CardContent className="pt-6 flex items-center justify-center gap-3 text-muted-foreground">
                <CreditCard className="w-5 h-5" />
                <span className="text-sm">No payment method configured for auto pay</span>
              </CardContent>
            </Card>
            <p className="text-xs text-muted-foreground">
              Configure a default payment method in Payment Methods to enable auto pay
            </p>
          </div>

          <Separator />

          <div className="space-y-3">
            <Label className="text-base font-medium">Auto Pay History</Label>
            <div className="rounded-lg border p-8 text-center">
              <CheckCircle2 className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground" data-testid="text-no-autopay-history">
                No auto pay transactions yet
              </p>
            </div>
          </div>

          <div className="flex justify-end">
            <Button disabled data-testid="button-save-autopay">
              Save Settings
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}