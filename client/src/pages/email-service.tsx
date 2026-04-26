import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Plus, Mail, MoreVertical, Pencil, Trash2, Send,
  Server, Shield, CheckCircle2, XCircle, Star, Cloud, Globe, Inbox
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator
} from "@/components/ui/dropdown-menu";

type EmailConfig = {
  id: string;
  name: string;
  provider: string;
  host: string;
  port: number;
  username: string;
  password: string;
  encryption: string;
  fromName: string;
  fromEmail: string;
  replyToEmail: string | null;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

const PROVIDERS = [
  { value: "smtp", label: "Custom SMTP" },
  { value: "gmail", label: "Gmail SMTP" },
  { value: "outlook", label: "Outlook / Office 365" },
  { value: "ses", label: "Amazon SES" },
  { value: "sendgrid", label: "SendGrid" },
  { value: "mailgun", label: "Mailgun" },
];

const PROVIDER_PRESETS: Record<string, { host: string; port: number; encryption: string }> = {
  gmail: { host: "smtp.gmail.com", port: 587, encryption: "tls" },
  outlook: { host: "smtp.office365.com", port: 587, encryption: "tls" },
  ses: { host: "email-smtp.us-east-1.amazonaws.com", port: 587, encryption: "tls" },
  sendgrid: { host: "smtp.sendgrid.net", port: 587, encryption: "tls" },
  mailgun: { host: "smtp.mailgun.org", port: 587, encryption: "tls" },
};

const ENCRYPTION_OPTIONS = [
  { value: "none", label: "None" },
  { value: "tls", label: "TLS (STARTTLS)" },
  { value: "ssl", label: "SSL" },
];

function ProviderIcon({ provider }: { provider: string }) {
  const iconClass = "w-5 h-5 text-primary";
  switch (provider) {
    case "gmail": return <Mail className={iconClass} />;
    case "outlook": return <Inbox className={iconClass} />;
    case "ses": return <Cloud className={iconClass} />;
    case "sendgrid": return <Send className={iconClass} />;
    case "mailgun": return <Globe className={iconClass} />;
    default: return <Server className={iconClass} />;
  }
}

export default function EmailServicePage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingConfig, setEditingConfig] = useState<EmailConfig | null>(null);
  const [testDialogConfig, setTestDialogConfig] = useState<EmailConfig | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [selectedProvider, setSelectedProvider] = useState("smtp");
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const { toast } = useToast();

  const { data: configs = [], isLoading } = useQuery<EmailConfig[]>({
    queryKey: ["/api/email-configs"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/email-configs", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/email-configs"] });
      closeDialog();
      toast({ title: "Email configuration created" });
    },
    onError: (err: Error) => toast({ title: "Failed to create config", description: err.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/email-configs/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/email-configs"] });
      closeDialog();
      toast({ title: "Email configuration updated" });
    },
    onError: (err: Error) => toast({ title: "Failed to update config", description: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/email-configs/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/email-configs"] });
      toast({ title: "Email configuration deleted" });
    },
  });

  const testMutation = useMutation({
    mutationFn: async ({ id, testEmail }: { id: string; testEmail: string }) => {
      const res = await apiRequest("POST", `/api/email-configs/${id}/test`, { testEmail });
      return res.json();
    },
    onSuccess: (data) => {
      setTestDialogConfig(null);
      toast({ title: data.success ? "Test email sent" : "Test failed", description: data.message, variant: data.success ? "default" : "destructive" });
    },
    onError: (err: Error) => toast({ title: "Test failed", description: err.message, variant: "destructive" }),
  });

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingConfig(null);
    setSelectedProvider("smtp");
    setIsDefault(false);
    setIsActive(true);
  };

  const openCreate = () => {
    setEditingConfig(null);
    setSelectedProvider("smtp");
    setIsDefault(false);
    setIsActive(true);
    setDialogOpen(true);
  };

  const openEdit = (config: EmailConfig) => {
    setEditingConfig(config);
    setSelectedProvider(config.provider);
    setIsDefault(config.isDefault);
    setIsActive(config.isActive);
    setDialogOpen(true);
  };

  const handleProviderChange = (provider: string, form: HTMLFormElement | null) => {
    setSelectedProvider(provider);
    const preset = PROVIDER_PRESETS[provider];
    if (preset && form) {
      const hostInput = form.querySelector<HTMLInputElement>('[name="host"]');
      const portInput = form.querySelector<HTMLInputElement>('[name="port"]');
      const encSelect = form.querySelector<HTMLSelectElement>('[name="encryption"]');
      if (hostInput) hostInput.value = preset.host;
      if (portInput) portInput.value = String(preset.port);
      if (encSelect) encSelect.value = preset.encryption;
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data = {
      name: fd.get("name") as string,
      provider: selectedProvider,
      host: fd.get("host") as string,
      port: Number(fd.get("port")),
      username: fd.get("username") as string,
      password: fd.get("password") as string,
      encryption: fd.get("encryption") as string,
      fromName: fd.get("fromName") as string,
      fromEmail: fd.get("fromEmail") as string,
      replyToEmail: (fd.get("replyToEmail") as string) || null,
      isDefault,
      isActive,
    };
    if (editingConfig) {
      updateMutation.mutate({ id: editingConfig.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const handleTest = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const testEmail = fd.get("testEmail") as string;
    if (testDialogConfig) {
      testMutation.mutate({ id: testDialogConfig.id, testEmail });
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-32" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="email-service-page">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-email-title">Email Service</h1>
          <p className="text-muted-foreground text-sm mt-1">Configure SMTP and email provider settings for platform notifications</p>
        </div>
        <Button onClick={openCreate} data-testid="button-add-email-config">
          <Plus className="w-4 h-4 mr-2" /> Add Configuration
        </Button>
      </div>

      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) closeDialog(); else setDialogOpen(true); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingConfig ? "Edit Email Configuration" : "Add Email Configuration"}</DialogTitle>
          </DialogHeader>
          <form key={editingConfig?.id || "create"} onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Configuration Name *</Label>
              <Input id="name" name="name" required defaultValue={editingConfig?.name || ""} placeholder="e.g., Primary Notifications" data-testid="input-email-name" />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="provider">Provider</Label>
              <select
                id="provider"
                value={selectedProvider}
                onChange={(e) => {
                  const form = e.target.closest("form");
                  handleProviderChange(e.target.value, form);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                data-testid="select-email-provider"
              >
                {PROVIDERS.map(p => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1.5">
                <Label htmlFor="host">SMTP Host *</Label>
                <Input id="host" name="host" required defaultValue={editingConfig?.host || ""} placeholder="smtp.example.com" data-testid="input-email-host" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="port">Port *</Label>
                <Input id="port" name="port" type="number" required defaultValue={editingConfig?.port || 587} data-testid="input-email-port" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="encryption">Encryption</Label>
              <select name="encryption" id="encryption" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" defaultValue={editingConfig?.encryption || "tls"} data-testid="select-email-encryption">
                {ENCRYPTION_OPTIONS.map(e => (
                  <option key={e.value} value={e.value}>{e.label}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="username">Username *</Label>
                <Input id="username" name="username" required defaultValue={editingConfig?.username || ""} placeholder="user@example.com" data-testid="input-email-username" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password *</Label>
                <Input id="password" name="password" type="password" required defaultValue={editingConfig ? "••••••••" : ""} data-testid="input-email-password" />
              </div>
            </div>

            <div className="border-t pt-4">
              <p className="text-sm font-medium mb-3">Sender Information</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="fromName">From Name *</Label>
                  <Input id="fromName" name="fromName" required defaultValue={editingConfig?.fromName || ""} placeholder="Zyphos" data-testid="input-email-from-name" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fromEmail">From Email *</Label>
                  <Input id="fromEmail" name="fromEmail" type="email" required defaultValue={editingConfig?.fromEmail || ""} placeholder="noreply@example.com" data-testid="input-email-from-email" />
                </div>
              </div>
              <div className="space-y-1.5 mt-3">
                <Label htmlFor="replyToEmail">Reply-To Email</Label>
                <Input id="replyToEmail" name="replyToEmail" type="email" defaultValue={editingConfig?.replyToEmail || ""} placeholder="support@example.com" data-testid="input-email-reply-to" />
              </div>
            </div>

            <div className="flex items-center gap-6 border-t pt-4">
              <label className="flex items-center gap-2 cursor-pointer text-sm" data-testid="checkbox-email-default">
                <Checkbox checked={isDefault} onCheckedChange={(c) => setIsDefault(!!c)} />
                <span>Set as default</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm" data-testid="checkbox-email-active">
                <Checkbox checked={isActive} onCheckedChange={(c) => setIsActive(!!c)} />
                <span>Active</span>
              </label>
            </div>

            <Button type="submit" className="w-full" disabled={createMutation.isPending || updateMutation.isPending} data-testid="button-submit-email-config">
              {createMutation.isPending || updateMutation.isPending ? "Saving..." : editingConfig ? "Update Configuration" : "Create Configuration"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!testDialogConfig} onOpenChange={(o) => { if (!o) setTestDialogConfig(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Send Test Email</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground mb-2">
            Testing configuration: <span className="font-medium">{testDialogConfig?.name}</span>
          </p>
          <form onSubmit={handleTest} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="testEmail">Recipient Email *</Label>
              <Input id="testEmail" name="testEmail" type="email" required placeholder="test@example.com" data-testid="input-test-email" />
            </div>
            <Button type="submit" className="w-full" disabled={testMutation.isPending} data-testid="button-send-test">
              <Send className="w-4 h-4 mr-2" />
              {testMutation.isPending ? "Sending..." : "Send Test Email"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {configs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Mail className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
            <h3 className="font-medium">No email configurations</h3>
            <p className="text-sm text-muted-foreground mt-1">Add your first SMTP or email provider configuration to enable platform notifications</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {configs.map(config => (
            <Card key={config.id} className="hover-elevate" data-testid={`card-email-config-${config.id}`}>
              <CardContent className="pt-5 pb-4">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <ProviderIcon provider={config.provider} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-sm truncate">{config.name}</p>
                        {config.isDefault && (
                          <Badge variant="default" className="text-[10px] gap-0.5">
                            <Star className="w-2.5 h-2.5" /> Default
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {PROVIDERS.find(p => p.value === config.provider)?.label || config.provider}
                      </p>
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost">
                        <MoreVertical className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEdit(config)} data-testid={`button-edit-email-${config.id}`}>
                        <Pencil className="w-3.5 h-3.5 mr-2" /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setTestDialogConfig(config)} data-testid={`button-test-email-${config.id}`}>
                        <Send className="w-3.5 h-3.5 mr-2" /> Send Test Email
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive" onClick={() => setPendingDeleteId(config.id)} data-testid={`button-delete-email-${config.id}`}>
                        <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Server className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="font-mono truncate">{config.host}:{config.port}</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Shield className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{ENCRYPTION_OPTIONS.find(e => e.value === config.encryption)?.label || config.encryption}</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Mail className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{config.fromName} &lt;{config.fromEmail}&gt;</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t">
                  <div className="flex items-center gap-1.5">
                    {config.isActive ? (
                      <Badge variant="default" className="gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Active
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="gap-1">
                        <XCircle className="w-3 h-3" /> Inactive
                      </Badge>
                    )}
                  </div>
                  <span className="text-[10px] text-muted-foreground font-mono truncate">
                    {config.username}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDeleteDialog
        open={!!pendingDeleteId}
        onOpenChange={(open) => { if (!open) setPendingDeleteId(null); }}
        title="Delete email configuration?"
        description="This will permanently remove this email service configuration. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteId) { deleteMutation.mutate(pendingDeleteId); setPendingDeleteId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
