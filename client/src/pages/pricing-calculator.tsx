import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Calculator, Users, ArrowRightLeft, FileText, HardDrive, Brain,
  DollarSign, ChevronDown, ChevronRight, Save, RotateCcw, TrendingUp,
  Settings, Sparkles, Layers,
} from "lucide-react";
import type { PricingConfig } from "@shared/schema";

// ── Helpers ──────────────────────────────────────────────────────────────────

function n(s: string | number | null | undefined): number {
  const v = parseFloat(String(s ?? "0"));
  return isNaN(v) ? 0 : v;
}

function fmt(v: number, digits = 2): string {
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function usd(v: number): string {
  return `$${fmt(v)}`;
}

// ── Rate Config Form ─────────────────────────────────────────────────────────

const DEFAULT_CONFIG: Omit<PricingConfig, "id" | "updatedAt"> = {
  costPerUser:             "5.0000",
  costPerTransaction:      "0.1000",
  costPerDocument:         "0.0500",
  costPerGb:               "0.2500",
  costPer1kInputBasic:     "0.001000",
  costPer1kOutputBasic:    "0.002000",
  costPer1kInputAdvanced:  "0.010000",
  costPer1kOutputAdvanced: "0.030000",
};

type RateField = {
  key: keyof typeof DEFAULT_CONFIG;
  label: string;
  unit: string;
  icon: React.FC<{ className?: string }>;
  decimals: number;
};

const RATE_FIELDS: RateField[] = [
  { key: "costPerUser",            label: "Cost per User",                   unit: "/ user / month",  icon: Users,         decimals: 4 },
  { key: "costPerTransaction",     label: "Cost per Transaction",            unit: "/ transaction",   icon: ArrowRightLeft, decimals: 4 },
  { key: "costPerDocument",        label: "Cost per Document",               unit: "/ document",      icon: FileText,       decimals: 4 },
  { key: "costPerGb",              label: "Cost per GB Storage",             unit: "/ GB / month",    icon: HardDrive,      decimals: 4 },
  { key: "costPer1kInputBasic",    label: "Input Tokens – Basic Model",      unit: "/ 1K tokens",     icon: Brain,          decimals: 6 },
  { key: "costPer1kOutputBasic",   label: "Output Tokens – Basic Model",     unit: "/ 1K tokens",     icon: Brain,          decimals: 6 },
  { key: "costPer1kInputAdvanced", label: "Input Tokens – Advanced Model",   unit: "/ 1K tokens",     icon: Sparkles,       decimals: 6 },
  { key: "costPer1kOutputAdvanced",label: "Output Tokens – Advanced Model",  unit: "/ 1K tokens",     icon: Sparkles,       decimals: 6 },
];

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function PricingCalculatorPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isSuperAdmin = !(user as any)?._isPlatformUser;
  const [configOpen, setConfigOpen] = useState(false);

  // ── Server State ──
  const { data: serverCfg, isLoading } = useQuery<PricingConfig | null>({
    queryKey: ["/api/pricing-config"],
  });

  // ── Local rate state (mirrors server) ──
  const [rates, setRates] = useState<typeof DEFAULT_CONFIG>(DEFAULT_CONFIG);

  useEffect(() => {
    if (serverCfg) {
      setRates({
        costPerUser:             serverCfg.costPerUser,
        costPerTransaction:      serverCfg.costPerTransaction,
        costPerDocument:         serverCfg.costPerDocument,
        costPerGb:               serverCfg.costPerGb,
        costPer1kInputBasic:     serverCfg.costPer1kInputBasic,
        costPer1kOutputBasic:    serverCfg.costPer1kOutputBasic,
        costPer1kInputAdvanced:  serverCfg.costPer1kInputAdvanced,
        costPer1kOutputAdvanced: serverCfg.costPer1kOutputAdvanced,
      });
    }
  }, [serverCfg]);

  const saveMutation = useMutation({
    mutationFn: (data: typeof DEFAULT_CONFIG) => apiRequest("PUT", "/api/pricing-config", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/pricing-config"] });
      toast({ title: "Pricing rates saved" });
      setConfigOpen(false);
    },
    onError: (err: any) => toast({ title: "Save failed", description: err.message, variant: "destructive" }),
  });

  function resetRates() {
    setRates(DEFAULT_CONFIG);
  }

  // ── Calculator State ──
  const [numUsers,         setNumUsers]         = useState("100");
  const [numTransactions,  setNumTransactions]  = useState("5000");
  const [numDocuments,     setNumDocuments]     = useState("500");
  const [storageGb,        setStorageGb]        = useState("50");
  const [numAiRequests,    setNumAiRequests]    = useState("1000");
  const [inputTokens,      setInputTokens]      = useState("500000");
  const [outputTokens,     setOutputTokens]     = useState("200000");
  const [modelType,        setModelType]        = useState<"basic" | "advanced">("basic");

  // ── Computed Costs ──
  const costs = useMemo(() => {
    const rUsers        = n(rates.costPerUser) * n(numUsers);
    const rTransactions = n(rates.costPerTransaction) * n(numTransactions);
    const rDocuments    = n(rates.costPerDocument) * n(numDocuments);
    const rStorage      = n(rates.costPerGb) * n(storageGb);

    const inputRate  = modelType === "advanced" ? n(rates.costPer1kInputAdvanced)  : n(rates.costPer1kInputBasic);
    const outputRate = modelType === "advanced" ? n(rates.costPer1kOutputAdvanced) : n(rates.costPer1kOutputBasic);
    const rAiInput   = inputRate  * (n(inputTokens)  / 1000);
    const rAiOutput  = outputRate * (n(outputTokens) / 1000);
    const rAi        = rAiInput + rAiOutput;

    const total  = rUsers + rTransactions + rDocuments + rStorage + rAi;
    const annual = total * 12;

    return { rUsers, rTransactions, rDocuments, rStorage, rAiInput, rAiOutput, rAi, total, annual };
  }, [rates, numUsers, numTransactions, numDocuments, storageGb, inputTokens, outputTokens, modelType]);

  // ── Breakdown rows ──
  type BreakdownRow = { label: string; value: number; icon: React.FC<{ className?: string }>; pct: number; color: string };
  const breakdown: BreakdownRow[] = costs.total > 0 ? [
    { label: "Users",        value: costs.rUsers,        icon: Users,          pct: (costs.rUsers        / costs.total) * 100, color: "bg-blue-500"   },
    { label: "Transactions", value: costs.rTransactions, icon: ArrowRightLeft, pct: (costs.rTransactions / costs.total) * 100, color: "bg-violet-500" },
    { label: "Documents",    value: costs.rDocuments,    icon: FileText,       pct: (costs.rDocuments    / costs.total) * 100, color: "bg-amber-500"  },
    { label: "Storage",      value: costs.rStorage,      icon: HardDrive,      pct: (costs.rStorage      / costs.total) * 100, color: "bg-emerald-500"},
    { label: "AI / LLM",     value: costs.rAi,           icon: Brain,          pct: (costs.rAi           / costs.total) * 100, color: "bg-rose-500"   },
  ] : [];

  if (isLoading) {
    return (
      <div className="p-8 space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2" data-testid="text-page-title">
            <Calculator className="w-6 h-6 text-primary" />
            Pricing Calculator
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Estimate monthly costs based on usage of users, transactions, documents, storage, and AI/LLM consumption.
          </p>
        </div>
        {isSuperAdmin && (
          <Button
            variant="outline"
            onClick={() => setConfigOpen(o => !o)}
            data-testid="button-toggle-config"
          >
            <Settings className="w-4 h-4 mr-2" />
            {configOpen ? "Hide" : "Configure"} Pricing Rates
            {configOpen ? <ChevronDown className="w-4 h-4 ml-2" /> : <ChevronRight className="w-4 h-4 ml-2" />}
          </Button>
        )}
      </div>

      {/* ── Pricing Rate Configuration Panel (Super Admin only) ── */}
      {isSuperAdmin && configOpen && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Settings className="w-4 h-4" /> Pricing Rate Configuration
            </CardTitle>
            <CardDescription>Set the unit rates used to compute cost estimates. Changes are saved to the database.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {RATE_FIELDS.map(({ key, label, unit, icon: Icon, decimals }) => (
                <div key={key} className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 text-muted-foreground" />
                    {label}
                    <span className="text-muted-foreground/70 font-normal">{unit}</span>
                  </Label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                    <Input
                      type="number"
                      min="0"
                      step={10 ** -decimals}
                      className="pl-6 font-mono text-sm"
                      value={rates[key]}
                      onChange={e => setRates(prev => ({ ...prev, [key]: e.target.value }))}
                      data-testid={`input-rate-${key}`}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-3 mt-5 pt-4 border-t">
              <Button
                onClick={() => saveMutation.mutate(rates)}
                disabled={saveMutation.isPending}
                data-testid="button-save-rates"
              >
                <Save className="w-4 h-4 mr-2" />
                {saveMutation.isPending ? "Saving..." : "Save Rates"}
              </Button>
              <Button variant="ghost" onClick={resetRates} data-testid="button-reset-rates">
                <RotateCcw className="w-4 h-4 mr-2" /> Reset to Defaults
              </Button>
              {serverCfg?.updatedAt && (
                <span className="ml-auto text-xs text-muted-foreground self-center">
                  Last saved: {new Date(serverCfg.updatedAt).toLocaleString()}
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Two-column layout ── */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left: Input Parameters */}
        <div className="lg:col-span-3 space-y-5">

          {/* Users, Transactions, Documents */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" /> Usage Parameters
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-muted-foreground" /> Number of Users
                </Label>
                <Input
                  type="number" min="0"
                  value={numUsers}
                  onChange={e => setNumUsers(e.target.value)}
                  placeholder="100"
                  data-testid="input-num-users"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-muted-foreground" /> Transactions / Month
                </Label>
                <Input
                  type="number" min="0"
                  value={numTransactions}
                  onChange={e => setNumTransactions(e.target.value)}
                  placeholder="5000"
                  data-testid="input-num-transactions"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-muted-foreground" /> Number of Documents
                </Label>
                <Input
                  type="number" min="0"
                  value={numDocuments}
                  onChange={e => setNumDocuments(e.target.value)}
                  placeholder="500"
                  data-testid="input-num-documents"
                />
              </div>
            </CardContent>
          </Card>

          {/* Storage */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-primary" /> Storage
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-1.5 max-w-xs">
                <Label className="text-xs">Storage Required (GB)</Label>
                <Input
                  type="number" min="0"
                  value={storageGb}
                  onChange={e => setStorageGb(e.target.value)}
                  placeholder="50"
                  data-testid="input-storage-gb"
                />
              </div>
            </CardContent>
          </Card>

          {/* AI / LLM */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Brain className="w-4 h-4 text-primary" /> AI / LLM Usage
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">AI Requests (monthly)</Label>
                  <Input
                    type="number" min="0"
                    value={numAiRequests}
                    onChange={e => setNumAiRequests(e.target.value)}
                    placeholder="1000"
                    data-testid="input-num-ai-requests"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Model Type</Label>
                  <Select value={modelType} onValueChange={v => setModelType(v as "basic" | "advanced")}>
                    <SelectTrigger data-testid="select-model-type"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="basic">Basic Model</SelectItem>
                      <SelectItem value="advanced">Advanced Model</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">Input Token Consumption</Label>
                  <Input
                    type="number" min="0"
                    value={inputTokens}
                    onChange={e => setInputTokens(e.target.value)}
                    placeholder="500000"
                    data-testid="input-input-tokens"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    = {fmt(n(inputTokens) / 1000, 1)}K tokens
                    &nbsp;@&nbsp;{usd(modelType === "advanced" ? n(rates.costPer1kInputAdvanced) : n(rates.costPer1kInputBasic))}/1K
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Output Token Consumption</Label>
                  <Input
                    type="number" min="0"
                    value={outputTokens}
                    onChange={e => setOutputTokens(e.target.value)}
                    placeholder="200000"
                    data-testid="input-output-tokens"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    = {fmt(n(outputTokens) / 1000, 1)}K tokens
                    &nbsp;@&nbsp;{usd(modelType === "advanced" ? n(rates.costPer1kOutputAdvanced) : n(rates.costPer1kOutputBasic))}/1K
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Results */}
        <div className="lg:col-span-2 space-y-5">

          {/* Total cost hero */}
          <Card className="border-primary/40 bg-gradient-to-br from-primary/5 to-primary/10">
            <CardContent className="pt-6 pb-5 text-center space-y-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">Estimated Monthly Cost</p>
              <p className="text-4xl font-bold text-primary" data-testid="text-monthly-total">
                {usd(costs.total)}
              </p>
              <p className="text-xs text-muted-foreground">Estimated Annual Cost</p>
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/15 mt-1">
                <TrendingUp className="w-3.5 h-3.5 text-primary" />
                <span className="text-base font-semibold text-primary" data-testid="text-annual-total">
                  {usd(costs.annual)}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Cost Breakdown */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-primary" /> Cost Breakdown
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {breakdown.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">Enter usage values to see the breakdown.</p>
              ) : (
                <>
                  {/* Stacked bar */}
                  <div className="flex h-3 rounded-full overflow-hidden gap-0.5">
                    {breakdown.filter(b => b.pct > 0).map(b => (
                      <div key={b.label} className={`${b.color} transition-all`} style={{ width: `${b.pct}%` }} title={`${b.label}: ${fmt(b.pct)}%`} />
                    ))}
                  </div>

                  <div className="space-y-2 pt-1">
                    {breakdown.map(({ label, value, icon: Icon, pct, color }) => (
                      <div key={label} className="flex items-center gap-2" data-testid={`breakdown-${label.toLowerCase().replace(/\s/g, "-")}`}>
                        <div className={`w-2.5 h-2.5 rounded-full ${color} shrink-0`} />
                        <Icon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="text-xs text-muted-foreground flex-1">{label}</span>
                        <span className="text-xs text-muted-foreground">{fmt(pct)}%</span>
                        <span className="text-xs font-medium font-mono w-20 text-right">{usd(value)}</span>
                      </div>
                    ))}
                  </div>

                  <Separator />

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-medium">Total / Month</span>
                    <span className="text-sm font-bold font-mono">{usd(costs.total)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Total / Year (×12)</span>
                    <span className="text-xs font-semibold font-mono text-primary">{usd(costs.annual)}</span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* AI Detail sub-card */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Brain className="w-4 h-4 text-rose-500" /> AI Detail
                <Badge variant="outline" className="text-xs ml-auto capitalize">{modelType}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Input tokens cost</span>
                <span className="font-mono font-medium">{usd(costs.rAiInput)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Output tokens cost</span>
                <span className="font-mono font-medium">{usd(costs.rAiOutput)}</span>
              </div>
              <Separator />
              <div className="flex justify-between font-medium">
                <span>Total AI cost</span>
                <span className="font-mono">{usd(costs.rAi)}</span>
              </div>
              <p className="text-muted-foreground/70 text-[10px] pt-1">
                Based on {fmt(n(inputTokens) / 1000, 1)}K input + {fmt(n(outputTokens) / 1000, 1)}K output tokens
                using {modelType} model rates.
              </p>
            </CardContent>
          </Card>

          {/* Rate reference card (collapsed by default) */}
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="w-full justify-between text-xs text-muted-foreground" data-testid="button-view-rates">
                <span className="flex items-center gap-1.5"><Settings className="w-3.5 h-3.5" /> Current Rate Reference</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <Card className="mt-2">
                <CardContent className="pt-4 pb-3">
                  <div className="space-y-1.5">
                    {RATE_FIELDS.map(({ key, label, unit }) => (
                      <div key={key} className="flex justify-between text-[11px]">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-mono">${rates[key]} {unit}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
    </div>
  );
}
