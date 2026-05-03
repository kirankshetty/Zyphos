import { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import type { Company } from "@shared/schema";
import { Building2, Pencil, Save, X, Upload, Camera } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";

export default function CustomerProfile() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isAdmin = !!(user as any)?._isAdmin;
  const isPlatformUser = !!(user as any)?._isPlatformUser;
  const userPermissions: string[] = (user as any)?.permissions || [];
  const canManageLogo = isAdmin || userPermissions.some((p: string) => p.startsWith("customer-profile:"));
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const quickUploadRef = useRef<HTMLInputElement>(null);

  const { data: profile, isLoading } = useQuery<Company>({
    queryKey: ["/api/customer-profile"],
  });

  useEffect(() => {
    if (profile) {
      setFormData({
        orgName: profile.orgName || "",
        address: profile.address || "",
        country: profile.country || "",
        state: profile.state || "",
        city: profile.city || "",
        postalCode: profile.postalCode || "",
        companyProfile: profile.companyProfile || "",
        clientContact: profile.clientContact || "",
        emailId: profile.emailId || "",
        contactNumber: profile.contactNumber || "",
        gstNumber: profile.gstNumber || "",
        url: profile.url || "",
        billingSpoc: profile.billingSpoc || "",
        billingAddress: profile.billingAddress || "",
        shipToAddress: profile.shipToAddress || "",
        currency: profile.currency || "INR",
        creditsBased: profile.creditsBased || false,
        pauseBilling: profile.pauseBilling || false,
        status: profile.status || "active",
      });
      setLogoPreview(profile.companyLogoUrl || null);
    }
  }, [profile]);

  const handleChange = (field: string, value: string | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setLogoFile(file);
      const reader = new FileReader();
      reader.onloadend = () => setLogoPreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleQuickLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.append("companyLogo", file);
      const res = await fetch("/api/customer-profile", {
        method: "PATCH",
        body: fd,
        credentials: "include",
      });
      if (!res.ok) throw new Error(await res.text());
      const updated = await res.json();
      setLogoPreview(updated.companyLogoUrl || null);
      await queryClient.invalidateQueries({ queryKey: ["/api/customer-profile"] });
      toast({ title: "Logo updated successfully" });
    } catch (error: any) {
      toast({ title: "Error uploading logo", description: error.message, variant: "destructive" });
    } finally {
      setIsUploadingLogo(false);
      if (quickUploadRef.current) quickUploadRef.current.value = "";
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const fd = new FormData();
      Object.entries(formData).forEach(([key, value]) => {
        fd.append(key, String(value));
      });
      if (logoFile) {
        fd.append("companyLogo", logoFile);
      }

      const res = await fetch("/api/customer-profile", {
        method: "PATCH",
        body: fd,
        credentials: "include",
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || res.statusText);
      }

      await queryClient.invalidateQueries({ queryKey: ["/api/customer-profile"] });
      setIsEditing(false);
      setLogoFile(null);
      toast({ title: "Profile updated successfully" });
    } catch (error: any) {
      toast({ title: "Error updating profile", description: error.message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setIsEditing(false);
    setLogoFile(null);
    if (profile) {
      setFormData({
        orgName: profile.orgName || "",
        address: profile.address || "",
        country: profile.country || "",
        state: profile.state || "",
        city: profile.city || "",
        postalCode: profile.postalCode || "",
        companyProfile: profile.companyProfile || "",
        clientContact: profile.clientContact || "",
        emailId: profile.emailId || "",
        contactNumber: profile.contactNumber || "",
        gstNumber: profile.gstNumber || "",
        url: profile.url || "",
        billingSpoc: profile.billingSpoc || "",
        billingAddress: profile.billingAddress || "",
        shipToAddress: profile.shipToAddress || "",
        currency: profile.currency || "INR",
        creditsBased: profile.creditsBased || false,
        pauseBilling: profile.pauseBilling || false,
        status: profile.status || "active",
      });
      setLogoPreview(profile.companyLogoUrl || null);
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-6" data-testid="loading-customer-profile">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="p-6" data-testid="no-profile">
        <p className="text-muted-foreground">No company profile found.</p>
      </div>
    );
  }

  const renderField = (label: string, field: string, type: "input" | "textarea" = "input") => (
    <div className="space-y-1.5" key={field}>
      <Label data-testid={`label-${field}`}>{label}</Label>
      {isEditing ? (
        type === "textarea" ? (
          <Textarea
            data-testid={`input-${field}`}
            value={formData[field] || ""}
            onChange={(e) => handleChange(field, e.target.value)}
          />
        ) : (
          <Input
            data-testid={`input-${field}`}
            value={formData[field] || ""}
            onChange={(e) => handleChange(field, e.target.value)}
          />
        )
      ) : (
        <p className="text-sm text-muted-foreground min-h-[1.25rem]" data-testid={`text-${field}`}>
          {formData[field] || "—"}
        </p>
      )}
    </div>
  );

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto" data-testid="customer-profile-page">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Building2 className="h-6 w-6 text-muted-foreground" />
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">Customer Profile</h1>
          <Badge variant={profile.status === "active" ? "default" : "secondary"} data-testid="badge-status">
            {profile.status}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          {isEditing ? (
            <>
              <Button variant="outline" onClick={handleCancel} data-testid="button-cancel">
                <X className="h-4 w-4 mr-1" />
                Cancel
              </Button>
              <Button onClick={handleSave} disabled={isSaving} data-testid="button-save">
                <Save className="h-4 w-4 mr-1" />
                {isSaving ? "Saving..." : "Save"}
              </Button>
            </>
          ) : (
            <Button onClick={() => setIsEditing(true)} data-testid="button-edit">
              <Pencil className="h-4 w-4 mr-1" />
              Edit
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        <input
          ref={quickUploadRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleQuickLogoUpload}
          data-testid="input-quick-logo-file"
        />
        {canManageLogo && !isEditing ? (
          <button
            type="button"
            className="relative group w-20 h-20 rounded-lg border-2 border-dashed border-muted-foreground/30 hover:border-primary/50 flex items-center justify-center overflow-hidden transition-all"
            onClick={() => quickUploadRef.current?.click()}
            disabled={isUploadingLogo}
            data-testid="button-logo-upload-area"
            title="Click to upload company logo"
          >
            {logoPreview ? (
              <>
                <img
                  src={logoPreview}
                  alt="Company Logo"
                  className="w-full h-full object-contain"
                  data-testid="img-company-logo"
                />
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1">
                  <Camera className="w-5 h-5 text-white" />
                  <span className="text-white text-[10px] font-medium">Change</span>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center gap-1 text-muted-foreground">
                <Upload className="w-6 h-6" />
                <span className="text-[10px] font-medium leading-tight text-center">Upload Logo</span>
              </div>
            )}
            {isUploadingLogo && (
              <div className="absolute inset-0 bg-white/70 flex items-center justify-center">
                <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              </div>
            )}
          </button>
        ) : (
          logoPreview && (
            <img
              src={logoPreview}
              alt="Company Logo"
              className="h-16 w-16 rounded-md object-contain border"
              data-testid="img-company-logo"
            />
          )
        )}
        {isEditing && (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
              data-testid="input-logo-file"
            />
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              data-testid="button-upload-logo"
            >
              <Upload className="h-4 w-4 mr-1" />
              {logoPreview ? "Change Logo" : "Upload Logo"}
            </Button>
          </div>
        )}
        {canManageLogo && !isEditing && (
          <p className="text-xs text-muted-foreground">Click the logo area to upload or change your company logo</p>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle data-testid="text-section-company">Company Information</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderField("Company Name", "orgName")}
            {renderField("Email ID", "emailId")}
            {renderField("Contact Number", "contactNumber")}
            {renderField("Client Contact", "clientContact")}
            {renderField("Address", "address")}
            {renderField("Country", "country")}
            {renderField("State", "state")}
            {renderField("City", "city")}
            {renderField("Postal Code", "postalCode")}
            {renderField("GST Number", "gstNumber")}
            {renderField("URL", "url")}

            <div className="space-y-1.5 md:col-span-2">
              <Label data-testid="label-companyProfile">Company Profile</Label>
              {isEditing ? (
                <Textarea
                  data-testid="input-companyProfile"
                  value={formData.companyProfile || ""}
                  onChange={(e) => handleChange("companyProfile", e.target.value)}
                />
              ) : (
                <p className="text-sm text-muted-foreground min-h-[1.25rem]" data-testid="text-companyProfile">
                  {formData.companyProfile || "—"}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label data-testid="label-status">Status</Label>
              {isEditing ? (
                <Select value={formData.status} onValueChange={(v) => handleChange("status", v)}>
                  <SelectTrigger data-testid="select-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-sm text-muted-foreground" data-testid="text-status">
                  {formData.status || "—"}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle data-testid="text-section-billing">Billing Details</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {renderField("Billing SPOC", "billingSpoc")}

            <div className="space-y-1.5">
              <Label data-testid="label-currency">Currency</Label>
              {isEditing ? (
                <Select value={formData.currency} onValueChange={(v) => handleChange("currency", v)}>
                  <SelectTrigger data-testid="select-currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INR">INR</SelectItem>
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="EUR">EUR</SelectItem>
                    <SelectItem value="GBP">GBP</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-sm text-muted-foreground" data-testid="text-currency">
                  {formData.currency || "—"}
                </p>
              )}
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <Label data-testid="label-billingAddress">Billing Address</Label>
              {isEditing ? (
                <Textarea
                  data-testid="input-billingAddress"
                  value={formData.billingAddress || ""}
                  onChange={(e) => handleChange("billingAddress", e.target.value)}
                />
              ) : (
                <p className="text-sm text-muted-foreground min-h-[1.25rem]" data-testid="text-billingAddress">
                  {formData.billingAddress || "—"}
                </p>
              )}
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <Label data-testid="label-shipToAddress">Ship To Address</Label>
              {isEditing ? (
                <Textarea
                  data-testid="input-shipToAddress"
                  value={formData.shipToAddress || ""}
                  onChange={(e) => handleChange("shipToAddress", e.target.value)}
                />
              ) : (
                <p className="text-sm text-muted-foreground min-h-[1.25rem]" data-testid="text-shipToAddress">
                  {formData.shipToAddress || "—"}
                </p>
              )}
            </div>

            <div className="flex items-center gap-3">
              <Checkbox
                id="creditsBased"
                checked={!!formData.creditsBased}
                onCheckedChange={(v) => handleChange("creditsBased", !!v)}
                disabled={!isEditing || isPlatformUser}
                data-testid="checkbox-creditsBased"
              />
              <Label htmlFor="creditsBased" data-testid="label-creditsBased">
                Credits Based
                {isPlatformUser && <span className="ml-1 text-xs text-muted-foreground">(read-only)</span>}
              </Label>
            </div>

            {!isPlatformUser && (
              <div className="flex items-center gap-3">
                <Checkbox
                  id="pauseBilling"
                  checked={!!formData.pauseBilling}
                  onCheckedChange={(v) => handleChange("pauseBilling", !!v)}
                  disabled={!isEditing}
                  data-testid="checkbox-pauseBilling"
                />
                <Label htmlFor="pauseBilling" data-testid="label-pauseBilling">Pause Customer Billing</Label>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
