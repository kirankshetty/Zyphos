import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  RefreshCw,
  CreditCard,
  Plus,
  Landmark,
  ChevronDown,
  Star,
  Trash2,
  CheckCircle,
  AlertTriangle,
} from "lucide-react";

interface AutopaySettings {
  autopayEnabled: boolean;
  smartTopupEnabled: boolean;
  topupThreshold: string;
  lowCreditNotification: boolean;
  primaryCardId: string | null;
}

interface AutopayCard {
  id: string;
  companyId: string;
  cardType: string;
  cardBrand: string;
  cardHolderName: string;
  cardLastFour: string;
  cardExpiryMonth: number;
  cardExpiryYear: number;
  paymentGateway: string;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
}

const CARD_BRANDS: Record<string, string> = {
  visa: "VISA",
  mastercard: "Mastercard",
  amex: "American Express",
  discover: "Discover",
  rupay: "RuPay",
  diners: "Diners Club",
};

export default function AutoPayPage() {
  const { toast } = useToast();
  const [addCardOpen, setAddCardOpen] = useState(false);
  const [deleteCardId, setDeleteCardId] = useState<string | null>(null);

  const [cardType, setCardType] = useState("credit");
  const [cardBrand, setCardBrand] = useState("visa");
  const [cardHolderName, setCardHolderName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiryMonth, setExpiryMonth] = useState("");
  const [expiryYear, setExpiryYear] = useState("");
  const [makePrimary, setMakePrimary] = useState(false);

  const { data: settings, isLoading: settingsLoading } = useQuery<AutopaySettings>({
    queryKey: ["/api/autopay/settings"],
  });

  const { data: cards = [], isLoading: cardsLoading } = useQuery<AutopayCard[]>({
    queryKey: ["/api/autopay/cards"],
  });

  const [autopayEnabled, setAutopayEnabled] = useState(false);
  const [smartTopupEnabled, setSmartTopupEnabled] = useState(false);
  const [topupThreshold, setTopupThreshold] = useState("100");
  const [lowCreditNotification, setLowCreditNotification] = useState(false);
  const [settingsSynced, setSettingsSynced] = useState(false);

  useEffect(() => {
    if (settings && !settingsSynced) {
      setAutopayEnabled(settings.autopayEnabled);
      setSmartTopupEnabled(settings.smartTopupEnabled);
      setTopupThreshold(settings.topupThreshold || "100");
      setLowCreditNotification(settings.lowCreditNotification);
      setSettingsSynced(true);
    }
  }, [settings, settingsSynced]);

  const saveSettingsMutation = useMutation({
    mutationFn: async (data: Partial<AutopaySettings>) => {
      const res = await apiRequest("PUT", "/api/autopay/settings", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/autopay/settings"] });
      toast({ title: "AutoPay settings saved" });
    },
    onError: () => toast({ title: "Failed to save settings", variant: "destructive" }),
  });

  const addCardMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/autopay/cards", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/autopay/cards"] });
      setAddCardOpen(false);
      resetCardForm();
      toast({ title: "Card added successfully" });
    },
    onError: () => toast({ title: "Failed to add card", variant: "destructive" }),
  });

  const setPrimaryMutation = useMutation({
    mutationFn: async (cardId: string) => {
      const res = await apiRequest("PATCH", `/api/autopay/cards/${cardId}`, { isPrimary: true });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/autopay/cards"] });
      toast({ title: "Primary card updated" });
    },
  });

  const deleteCardMutation = useMutation({
    mutationFn: async (cardId: string) => {
      const res = await apiRequest("DELETE", `/api/autopay/cards/${cardId}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/autopay/cards"] });
      setDeleteCardId(null);
      toast({ title: "Card removed" });
    },
  });

  function resetCardForm() {
    setCardType("credit");
    setCardBrand("visa");
    setCardHolderName("");
    setCardNumber("");
    setExpiryMonth("");
    setExpiryYear("");
    setMakePrimary(false);
  }

  function handleSaveSettings() {
    saveSettingsMutation.mutate({
      autopayEnabled,
      smartTopupEnabled,
      topupThreshold,
      lowCreditNotification,
    });
  }

  function handleAddCard() {
    const last4 = cardNumber.replace(/\s/g, "").slice(-4);
    if (!cardHolderName || !last4 || last4.length < 4 || !expiryMonth || !expiryYear) {
      toast({ title: "Please fill all card details", variant: "destructive" });
      return;
    }
    addCardMutation.mutate({
      cardType,
      cardBrand,
      cardHolderName,
      cardLastFour: last4,
      cardExpiryMonth: parseInt(expiryMonth),
      cardExpiryYear: parseInt(expiryYear),
      paymentGateway: "stripe",
      isPrimary: makePrimary || cards.length === 0,
    });
  }

  const isConfigured = settings?.autopayEnabled && cards.some(c => c.isPrimary);

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="text-page-title">Manage AutoPay</h1>
          <p className="text-muted-foreground mt-1">Configure automatic credit top-ups for your account</p>
        </div>
        <Badge
          variant={isConfigured ? "default" : "secondary"}
          className="gap-1.5"
          data-testid="badge-autopay-status"
        >
          {isConfigured ? <CheckCircle className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
          {isConfigured ? "Active" : "Not Configured"}
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <RefreshCw className="w-5 h-5" />
            AutoPay Settings
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {settingsLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-8 w-full" />)}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Checkbox
                  id="autopay-enable"
                  checked={autopayEnabled}
                  onCheckedChange={(v) => setAutopayEnabled(!!v)}
                  data-testid="check-autopay-enable"
                />
                <Label htmlFor="autopay-enable" className="text-sm font-medium cursor-pointer">
                  Enable AutoPay to automatically buy Infra credits for MyAccount
                </Label>
              </div>

              {autopayEnabled && (
                <div className="ml-6 space-y-4">
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id="smart-topup"
                      checked={smartTopupEnabled}
                      onCheckedChange={(v) => setSmartTopupEnabled(!!v)}
                      data-testid="check-smart-topup"
                    />
                    <Label htmlFor="smart-topup" className="text-sm cursor-pointer">
                      Enable SmartTopup
                    </Label>
                  </div>

                  {smartTopupEnabled && (
                    <div className="ml-6 rounded-lg bg-muted/50 p-4 space-y-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm">When the account Infra credits balance reaches</span>
                        <Input
                          type="number"
                          className="w-28 inline-block"
                          value={topupThreshold}
                          onChange={(e) => setTopupThreshold(e.target.value)}
                          data-testid="input-topup-threshold"
                        />
                        <span className="text-sm">the account will be recharged automatically.</span>
                      </div>
                      <ul className="text-xs text-muted-foreground space-y-1 list-disc ml-4">
                        <li className="text-orange-600 dark:text-orange-400">SmartTopup analyzes your current usage trend.</li>
                        <li className="text-orange-600 dark:text-orange-400">Sufficient infra credits will be added by making an attempt to charge on your authorized payment method to keep your account active.</li>
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <Button
                onClick={handleSaveSettings}
                disabled={saveSettingsMutation.isPending}
                data-testid="button-save-settings"
              >
                {saveSettingsMutation.isPending ? "Saving..." : "Save"}
              </Button>

              <Separator />

              <div className="flex items-center gap-3">
                <Checkbox
                  id="low-credit-notify"
                  checked={lowCreditNotification}
                  onCheckedChange={(v) => {
                    setLowCreditNotification(!!v);
                  }}
                  data-testid="check-low-credit-notification"
                />
                <Label htmlFor="low-credit-notify" className="text-sm cursor-pointer">
                  Enable low Infra credits notification.
                </Label>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="w-5 h-5" />
              Payment Cards
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled data-testid="button-add-emandate">
                <Landmark className="w-4 h-4 mr-1" />
                Add Bank E-Mandates
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" data-testid="button-add-card-dropdown">
                    <Plus className="w-4 h-4 mr-1" />
                    Add Credit/Debit Cards
                    <ChevronDown className="w-3 h-3 ml-1" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => { setCardType("credit"); setAddCardOpen(true); }} data-testid="menu-add-credit-card">
                    Add Credit Card
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setCardType("debit"); setAddCardOpen(true); }} data-testid="menu-add-debit-card">
                    Add Debit Card
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {cardsLoading ? (
            <div className="space-y-3">
              {[1, 2].map(i => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : cards.length === 0 ? (
            <div className="rounded-lg border border-dashed p-12 text-center">
              <CreditCard className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground" data-testid="text-no-cards">
                No payment cards added yet
              </p>
              <p className="text-xs text-muted-foreground mt-1">Add a credit or debit card to enable AutoPay</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>AutoPay Type</TableHead>
                  <TableHead>Payment Gateway</TableHead>
                  <TableHead>Card Number</TableHead>
                  <TableHead>Expiry</TableHead>
                  <TableHead>Primary Status</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cards.map((card) => (
                  <TableRow key={card.id} data-testid={`row-card-${card.id}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-xs font-medium">
                          {CARD_BRANDS[card.cardBrand] || card.cardBrand}
                        </Badge>
                        <span className="text-sm capitalize">{card.cardType} Card</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium">STRIPE</span>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-sm">
                      xxxx-xxxx-xxxx-{card.cardLastFour}
                    </TableCell>
                    <TableCell className="text-sm">
                      {String(card.cardExpiryMonth).padStart(2, "0")}/{card.cardExpiryYear}
                    </TableCell>
                    <TableCell>
                      {card.isPrimary ? (
                        <Badge className="gap-1" data-testid={`badge-primary-${card.id}`}>
                          <Star className="w-3 h-3" />
                          Primary
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="default" size="sm" data-testid={`button-actions-${card.id}`}>
                            Actions <ChevronDown className="w-3 h-3 ml-1" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                          {!card.isPrimary && (
                            <DropdownMenuItem
                              onClick={() => setPrimaryMutation.mutate(card.id)}
                              data-testid={`action-set-primary-${card.id}`}
                            >
                              <Star className="w-4 h-4 mr-2" /> Set as Primary
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onClick={() => setDeleteCardId(card.id)}
                            className="text-destructive focus:text-destructive"
                            data-testid={`action-delete-${card.id}`}
                          >
                            <Trash2 className="w-4 h-4 mr-2" /> Remove Card
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={addCardOpen} onOpenChange={(v) => { if (!v) resetCardForm(); setAddCardOpen(v); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="w-5 h-5" />
              Add {cardType === "credit" ? "Credit" : "Debit"} Card
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Card Brand</Label>
              <Select value={cardBrand} onValueChange={setCardBrand}>
                <SelectTrigger data-testid="select-card-brand">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="visa">Visa</SelectItem>
                  <SelectItem value="mastercard">Mastercard</SelectItem>
                  <SelectItem value="amex">American Express</SelectItem>
                  <SelectItem value="discover">Discover</SelectItem>
                  <SelectItem value="rupay">RuPay</SelectItem>
                  <SelectItem value="diners">Diners Club</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="card-holder">Cardholder Name</Label>
              <Input
                id="card-holder"
                placeholder="Name on card"
                value={cardHolderName}
                onChange={(e) => setCardHolderName(e.target.value)}
                data-testid="input-card-holder"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="card-number">Card Number</Label>
              <Input
                id="card-number"
                placeholder="1234 5678 9012 3456"
                maxLength={19}
                value={cardNumber}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "").replace(/(.{4})/g, "$1 ").trim();
                  setCardNumber(val);
                }}
                data-testid="input-card-number"
              />
              <p className="text-xs text-muted-foreground">Only the last 4 digits are stored securely. Payments processed via Stripe.</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Expiry Month</Label>
                <Select value={expiryMonth} onValueChange={setExpiryMonth}>
                  <SelectTrigger data-testid="select-expiry-month">
                    <SelectValue placeholder="Month" />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <SelectItem key={m} value={String(m)}>{String(m).padStart(2, "0")}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Expiry Year</Label>
                <Select value={expiryYear} onValueChange={setExpiryYear}>
                  <SelectTrigger data-testid="select-expiry-year">
                    <SelectValue placeholder="Year" />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 10 }, (_, i) => new Date().getFullYear() + i).map((y) => (
                      <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Checkbox
                id="make-primary"
                checked={makePrimary}
                onCheckedChange={(v) => setMakePrimary(!!v)}
                data-testid="check-make-primary"
              />
              <Label htmlFor="make-primary" className="text-sm cursor-pointer">Set as primary card</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddCardOpen(false)} data-testid="button-cancel-card">
              Cancel
            </Button>
            <Button onClick={handleAddCard} disabled={addCardMutation.isPending} data-testid="button-save-card">
              {addCardMutation.isPending ? "Adding..." : "Add Card"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteCardId} onOpenChange={(v) => !v && setDeleteCardId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Card</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove this card? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteCardId && deleteCardMutation.mutate(deleteCardId)}
              data-testid="button-confirm-delete"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}