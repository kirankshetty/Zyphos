import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import type { Role, Company } from "@shared/schema";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import {
  Plus, Search, MoreVertical, Mail, Phone, MapPin, Building2,
  ShieldCheck, Key, Hash, UserCog, Pencil, Users, ClipboardList,
  CheckCircle2, XCircle, Clock, Trash2, Ban, RotateCcw, KeyRound
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";

type RegistrationRequest = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  mobile: string | null;
  designation: string | null;
  message: string | null;
  status: string;
  createdAt: string | null;
};

type SafePlatformUser = {
  id: string;
  code: string;
  name: string;
  designation: string;
  emailId: string;
  mobileNumber: string | null;
  location: string | null;
  status: string;
  companyId: string | null;
  subCompanyId: string | null;
  createdAt: string | null;
};

type UserRoleAssignment = {
  id: string;
  userId: string;
  roleId: string;
  roleName?: string;
  roleDescription?: string;
};

type UserHashcode = {
  id: string;
  userId: string;
  payPeriod: string;
  year: number;
  hashcode: string;
  createdAt: string | null;
};

export default function PlatformUsersPage() {
  const { user } = useAuth();
  const isPlatformUser = !!(user as any)?._isPlatformUser;
  const [activeTab, setActiveTab] = useState<"users" | "registrations">("users");
  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<SafePlatformUser | null>(null);
  const [editRoleIds, setEditRoleIds] = useState<string[]>([]);
  const [editCompanyId, setEditCompanyId] = useState<string>("");
  const [editSubCompanyId, setEditSubCompanyId] = useState<string>("");
  const [detailUser, setDetailUser] = useState<SafePlatformUser | null>(null);
  const [passwordDialogUser, setPasswordDialogUser] = useState<SafePlatformUser | null>(null);
  const [search, setSearch] = useState("");
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [pendingDeleteUserId, setPendingDeleteUserId] = useState<string | null>(null);
  const { toast } = useToast();

  const { data: users = [], isLoading } = useQuery<SafePlatformUser[]>({
    queryKey: ["/api/platform-users"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: roles = [] } = useQuery<Role[]>({
    queryKey: ["/api/roles"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: companies = [] } = useQuery<Company[]>({
    queryKey: ["/api/companies"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: ownSubCompanies = [] } = useQuery<Company[]>({
    queryKey: ["/api/sub-companies"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
    enabled: isPlatformUser, // super-admins have no company of their own
  });
  // Super-admins get every company from /api/companies, sub-companies included.
  const subCompanies = isPlatformUser ? ownSubCompanies : companies.filter(c => c.parentCompanyId);

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/platform-users", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-users"] });
      setCreateOpen(false);
      setSelectedRoleIds([]);
      toast({ title: "User created successfully" });
    },
    onError: () => toast({ title: "Failed to create user", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/platform-users/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-users"] });
      toast({ title: "User deleted" });
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: async ({ id, newPassword }: { id: string; newPassword: string }) => {
      const res = await apiRequest("PATCH", `/api/platform-users/${id}/change-password`, { newPassword });
      return res.json();
    },
    onSuccess: () => {
      setPasswordDialogUser(null);
      toast({ title: "Password changed" });
    },
    onError: () => toast({ title: "Failed to change password", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/platform-users/${id}`, data);
      return res.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/platform-users", variables.id, "roles"] });
      setEditUser(null);
      setEditRoleIds([]);
      toast({ title: "User updated successfully" });
    },
    onError: (err: Error) => toast({ title: "Failed to update user", description: err.message, variant: "destructive" }),
  });

  const [editRolesLoading, setEditRolesLoading] = useState(false);

  const openEditDialog = async (user: SafePlatformUser) => {
    setEditUser(user);
    setEditCompanyId(user.companyId || "");
    setEditSubCompanyId(user.subCompanyId || "");
    setEditRolesLoading(true);
    try {
      const userRolesData = await queryClient.fetchQuery<UserRoleAssignment[]>({
        queryKey: ["/api/platform-users", user.id, "roles"],
      });
      setEditRoleIds(userRolesData ? userRolesData.map(ur => ur.roleId) : []);
    } catch {
      setEditRoleIds([]);
    } finally {
      setEditRolesLoading(false);
    }
  };

  const handleEdit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editUser) return;
    const fd = new FormData(e.currentTarget);
    const newPassword = fd.get("editPassword") as string;
    const data: any = {
      name: fd.get("editName"),
      designation: fd.get("editDesignation"),
      emailId: fd.get("editEmailId"),
      mobileNumber: fd.get("editMobileNumber") || null,
      location: fd.get("editLocation") || null,
      status: fd.get("editStatus"),
      companyId: editCompanyId || null,
      subCompanyId: editSubCompanyId || null,
      roleIds: editRoleIds,
    };
    if (newPassword && newPassword.length >= 6) {
      data.password = newPassword;
    }
    updateMutation.mutate({ id: editUser.id, data });
  };

  const toggleEditRole = (roleId: string) => {
    setEditRoleIds(prev =>
      prev.includes(roleId) ? prev.filter(r => r !== roleId) : [...prev, roleId]
    );
  };

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data: any = {
      code: fd.get("code"),
      name: fd.get("name"),
      designation: fd.get("designation"),
      emailId: fd.get("emailId"),
      mobileNumber: fd.get("mobileNumber") || null,
      location: fd.get("location") || null,
      password: fd.get("password"),
      status: fd.get("status"),
      companyId: fd.get("companyId") || null,
      subCompanyId: fd.get("subCompanyId") || null,
      roleIds: selectedRoleIds,
    };
    createMutation.mutate(data);
  };

  const handleChangePassword = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const newPassword = fd.get("newPassword") as string;
    if (passwordDialogUser) {
      changePasswordMutation.mutate({ id: passwordDialogUser.id, newPassword });
    }
  };

  const toggleRole = (roleId: string) => {
    setSelectedRoleIds(prev =>
      prev.includes(roleId) ? prev.filter(r => r !== roleId) : [...prev, roleId]
    );
  };

  const filtered = users.filter(u =>
    `${u.name} ${u.code} ${u.emailId}`.toLowerCase().includes(search.toLowerCase())
  );

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-32" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="platform-users-page">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-users-title">Platform Users</h1>
          <p className="text-muted-foreground text-sm mt-1">Manage access and review registration requests</p>
        </div>
        {activeTab === "users" && (
          <Button onClick={() => { setCreateOpen(true); setSelectedRoleIds([]); }} data-testid="button-add-user">
            <Plus className="w-4 h-4 mr-2" /> Add User
          </Button>
        )}
      </div>

      <div className="flex gap-1 border-b border-border pb-0">
        <button
          onClick={() => setActiveTab("users")}
          className={`flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${activeTab === "users" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          data-testid="tab-users"
        >
          <Users className="w-4 h-4" /> Users
        </button>
        <button
          onClick={() => setActiveTab("registrations")}
          className={`flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${activeTab === "registrations" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          data-testid="tab-registrations"
        >
          <ClipboardList className="w-4 h-4" /> Registrations
        </button>
      </div>

      {/* Dialogs – always mounted so state is preserved */}
      <div className="relative max-w-md" style={{ display: activeTab === "users" ? undefined : "none" }}>
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Search users..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
          data-testid="input-search-users"
        />
      </div>

      {/* Create User Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add New User</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="code">User Code *</Label>
                <Input id="code" name="code" required placeholder="USR001" data-testid="input-user-code" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="name">Full Name *</Label>
                <Input id="name" name="name" required data-testid="input-user-name" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="designation">Designation *</Label>
                <Input id="designation" name="designation" required data-testid="input-user-designation" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emailId">Email ID *</Label>
                <Input id="emailId" name="emailId" type="email" required data-testid="input-user-email" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mobileNumber">Mobile Number</Label>
                <Input id="mobileNumber" name="mobileNumber" data-testid="input-user-mobile" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="location">Location</Label>
                <Input id="location" name="location" data-testid="input-user-location" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="password">Password *</Label>
                <Input id="password" name="password" type="password" required minLength={6} data-testid="input-user-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="status">Status</Label>
                <select name="status" id="status" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" data-testid="select-user-status">
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="companyId">Company</Label>
                <select
                  name="companyId"
                  id="companyId"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  data-testid="select-user-company"
                >
                  <option value="">-- No Company --</option>
                  {companies.map(c => (
                    <option key={c.id} value={c.id}>{c.orgName}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="subCompanyId">Sub-Company</Label>
                <select
                  name="subCompanyId"
                  id="subCompanyId"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  data-testid="select-user-sub-company"
                >
                  <option value="">-- None --</option>
                  {subCompanies.map(c => (
                    <option key={c.id} value={c.id}>{c.orgName}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Assign Roles</Label>
              {roles.length === 0 ? (
                <p className="text-xs text-muted-foreground">No roles created yet. Create roles first.</p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 p-2 rounded-md border max-h-36 overflow-y-auto">
                  {roles.map(role => (
                    <label key={role.id} className="flex items-center gap-2 p-1.5 rounded-md cursor-pointer text-xs hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={selectedRoleIds.includes(role.id)}
                        onChange={() => toggleRole(role.id)}
                        className="h-3.5 w-3.5 rounded border-input"
                      />
                      <span>{role.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={createMutation.isPending} data-testid="button-submit-user">
              {createMutation.isPending ? "Creating..." : "Create User"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Change Password Dialog */}
      <Dialog open={!!passwordDialogUser} onOpenChange={(o) => { if (!o) setPasswordDialogUser(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground mb-2">
            Changing password for <span className="font-medium">{passwordDialogUser?.name}</span>
          </p>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="newPassword">New Password *</Label>
              <Input id="newPassword" name="newPassword" type="password" required minLength={6} data-testid="input-new-password" />
            </div>
            <Button type="submit" className="w-full" disabled={changePasswordMutation.isPending} data-testid="button-submit-password">
              {changePasswordMutation.isPending ? "Changing..." : "Change Password"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog open={!!editUser} onOpenChange={(o) => { if (!o) { setEditUser(null); setEditRoleIds([]); setEditCompanyId(""); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
          </DialogHeader>
          {editUser && (
            <form key={editUser.id} onSubmit={handleEdit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="editCode">User Code</Label>
                  <Input id="editCode" value={editUser.code} disabled className="bg-muted/50" data-testid="input-edit-user-code" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="editName">Full Name *</Label>
                  <Input id="editName" name="editName" required defaultValue={editUser.name} data-testid="input-edit-user-name" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="editDesignation">Designation *</Label>
                  <Input id="editDesignation" name="editDesignation" required defaultValue={editUser.designation} data-testid="input-edit-user-designation" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="editEmailId">Email ID *</Label>
                  <Input id="editEmailId" name="editEmailId" type="email" required defaultValue={editUser.emailId} data-testid="input-edit-user-email" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="editMobileNumber">Mobile Number</Label>
                  <Input id="editMobileNumber" name="editMobileNumber" defaultValue={editUser.mobileNumber || ""} data-testid="input-edit-user-mobile" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="editLocation">Location</Label>
                  <Input id="editLocation" name="editLocation" defaultValue={editUser.location || ""} data-testid="input-edit-user-location" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="editPassword">New Password</Label>
                <Input id="editPassword" name="editPassword" type="password" minLength={6} placeholder="Leave blank to keep current" data-testid="input-edit-user-password" />
                <p className="text-xs text-muted-foreground">Minimum 6 characters. Leave empty to keep the existing password.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="editStatus">Status</Label>
                <select name="editStatus" id="editStatus" defaultValue={editUser.status} className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" data-testid="select-edit-user-status">
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="editCompanyId">Company</Label>
                  <select
                    id="editCompanyId"
                    value={editCompanyId}
                    onChange={(e) => setEditCompanyId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    data-testid="select-edit-user-company"
                  >
                    <option value="">-- No Company --</option>
                    {companies.map(c => (
                      <option key={c.id} value={c.id}>{c.orgName}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="editSubCompanyId">Sub-Company</Label>
                  <select
                    id="editSubCompanyId"
                    value={editSubCompanyId}
                    onChange={(e) => setEditSubCompanyId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    data-testid="select-edit-user-sub-company"
                  >
                    <option value="">-- None --</option>
                    {subCompanies.filter(c => isPlatformUser || !editCompanyId || c.parentCompanyId === editCompanyId).map(c => (
                      <option key={c.id} value={c.id}>{c.orgName}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Assign Roles</Label>
                {editRolesLoading ? (
                  <div className="p-3 rounded-md border"><Skeleton className="h-8" /></div>
                ) : roles.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No roles created yet.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 p-2 rounded-md border max-h-36 overflow-y-auto">
                    {roles.map(role => (
                      <label key={role.id} className="flex items-center gap-2 p-1.5 rounded-md cursor-pointer text-xs hover:bg-muted/50">
                        <input
                          type="checkbox"
                          checked={editRoleIds.includes(role.id)}
                          onChange={() => toggleEditRole(role.id)}
                          className="h-3.5 w-3.5 rounded border-input"
                          data-testid={`checkbox-edit-role-${role.id}`}
                        />
                        <span>{role.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={updateMutation.isPending || editRolesLoading} data-testid="button-submit-edit-user">
                {updateMutation.isPending ? "Updating..." : "Update User"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* User Detail Dialog */}
      <Dialog open={!!detailUser} onOpenChange={(o) => { if (!o) setDetailUser(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>User Details</DialogTitle>
          </DialogHeader>
          {detailUser && <UserDetail user={detailUser} />}
        </DialogContent>
      </Dialog>

      {activeTab === "registrations" && <RegistrationsTab />}

      {activeTab === "users" && (filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <UserCog className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
            <h3 className="font-medium">No users found</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {search ? "Try adjusting your search" : "Add your first platform user to get started"}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(user => (
            <Card key={user.id} className="hover-elevate" data-testid={`card-user-${user.id}`}>
              <CardContent className="pt-5 pb-4">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-center gap-3">
                    <Avatar>
                      <AvatarFallback className="bg-primary/10 text-primary text-sm font-semibold">
                        {user.name.split(" ").map(n => n[0]).join("").substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{user.name}</p>
                      <p className="text-xs text-muted-foreground truncate">{user.designation}</p>
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost">
                        <MoreVertical className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEditDialog(user)} data-testid={`button-edit-user-${user.id}`}>
                        <Pencil className="w-3.5 h-3.5 mr-2" /> Edit User
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setDetailUser(user)}>
                        <Hash className="w-3.5 h-3.5 mr-2" /> View Details & Hashcodes
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setPasswordDialogUser(user)}>
                        <Key className="w-3.5 h-3.5 mr-2" /> Change Password
                      </DropdownMenuItem>
                      <DropdownMenuItem className="text-destructive" onClick={() => setPendingDeleteUserId(user.id)} data-testid={`button-delete-user-${user.id}`}>
                        Delete User
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Mail className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate">{user.emailId}</span>
                  </div>
                  {user.mobileNumber && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Phone className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{user.mobileNumber}</span>
                    </div>
                  )}
                  {user.location && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{user.location}</span>
                    </div>
                  )}
                  {user.subCompanyId && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Building2 className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate" data-testid={`text-sub-company-${user.id}`}>
                        {subCompanies.find(c => c.id === user.subCompanyId)?.orgName || "Sub-Company"}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t">
                  <span className="text-xs text-muted-foreground font-mono">{user.code}</span>
                  <Badge variant={user.status === "active" ? "default" : "secondary"}>
                    {user.status}
                  </Badge>
                </div>

                <UserRolesBadges userId={user.id} />
              </CardContent>
            </Card>
          ))}
        </div>
      ))}

      <ConfirmDeleteDialog
        open={!!pendingDeleteUserId}
        onOpenChange={(open) => { if (!open) setPendingDeleteUserId(null); }}
        title="Delete platform user?"
        description="This will permanently remove this user's account and all associated data. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteUserId) { deleteMutation.mutate(pendingDeleteUserId); setPendingDeleteUserId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}

function RegistrationsTab() {
  const { toast } = useToast();
  const [editReg, setEditReg] = useState<RegistrationRequest | null>(null);
  const [editForm, setEditForm] = useState({ name: "", email: "", company: "", mobile: "", designation: "", message: "" });
  const [pwdReg, setPwdReg] = useState<RegistrationRequest | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [pendingDeleteRegId, setPendingDeleteRegId] = useState<string | null>(null);

  const { data: registrations = [], isLoading, refetch } = useQuery<RegistrationRequest[]>({
    queryKey: ["/api/registrations"],
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const patchMutation = useMutation({
    mutationFn: async ({ id, ...body }: { id: string; [k: string]: any }) => {
      const res = await apiRequest("PATCH", `/api/registrations/${id}`, body);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/registrations"] });
      toast({ title: "Registration updated" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/registrations/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/registrations"] });
      toast({ title: "Registration deleted" });
    },
  });

  const changePwdMutation = useMutation({
    mutationFn: async ({ id, newPassword }: { id: string; newPassword: string }) => {
      const res = await apiRequest("POST", `/api/registrations/${id}/change-password`, { newPassword });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/registrations"] });
      toast({ title: "Password changed successfully" });
      setPwdReg(null);
      setNewPassword("");
    },
    onError: (err: any) => {
      toast({ title: "Failed to change password", description: err?.message || "Make sure a platform user account exists for this email.", variant: "destructive" });
    },
  });

  const openEdit = (reg: RegistrationRequest) => {
    setEditForm({ name: reg.name, email: reg.email, company: reg.company || "", mobile: reg.mobile || "", designation: reg.designation || "", message: reg.message || "" });
    setEditReg(reg);
  };

  const handleEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editReg) return;
    patchMutation.mutate({ id: editReg.id, ...editForm }, { onSuccess: () => setEditReg(null) });
  };

  const statusIcon = (status: string) => {
    if (status === "approved") return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
    if (status === "rejected") return <XCircle className="w-4 h-4 text-destructive" />;
    if (status === "suspended") return <Ban className="w-4 h-4 text-orange-500" />;
    return <Clock className="w-4 h-4 text-amber-500" />;
  };

  const statusBadge = (status: string) => {
    if (status === "approved") return <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">Approved</Badge>;
    if (status === "rejected") return <Badge variant="destructive">Rejected</Badge>;
    if (status === "suspended") return <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-400">Suspended</Badge>;
    return <Badge variant="secondary" className="text-amber-600 bg-amber-50 dark:bg-amber-950/30">Pending</Badge>;
  };

  if (isLoading) {
    return <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  }

  if (registrations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center gap-3">
        <ClipboardList className="w-10 h-10 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">No registration requests yet</p>
        <Button variant="outline" size="sm" onClick={() => refetch()} data-testid="button-refresh-registrations">
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Refresh
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center justify-between mb-1">
        <p className="text-xs text-muted-foreground">{registrations.length} request{registrations.length !== 1 ? "s" : ""}</p>
        <Button variant="ghost" size="sm" onClick={() => refetch()} className="h-7 text-xs gap-1.5" data-testid="button-refresh-registrations">
          <RotateCcw className="w-3 h-3" /> Refresh
        </Button>
      </div>
      <div className="space-y-3" data-testid="registrations-list">
        {registrations.map((reg) => (
          <Card key={reg.id} data-testid={`card-registration-${reg.id}`}>
            <CardContent className="pt-4 pb-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5">{statusIcon(reg.status)}</div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{reg.name}</span>
                      {statusBadge(reg.status)}
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 mt-0.5">
                      <span className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground/60">Email: </span>{reg.email}
                      </span>
                      {reg.company && (
                        <span className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/60">Company: </span>{reg.company}
                        </span>
                      )}
                      {(reg as any).shortCode && (
                        <span className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/60">URL: </span>/{(reg as any).shortCode}
                        </span>
                      )}
                      {reg.designation && (
                        <span className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/60">Role: </span>{reg.designation}
                        </span>
                      )}
                      {reg.mobile && (
                        <span className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/60">Mobile: </span>{reg.mobile}
                        </span>
                      )}
                    </div>
                    {reg.message && (
                      <p className="text-xs text-muted-foreground italic mt-1 line-clamp-2">
                        <span className="font-medium not-italic text-foreground/60">Message: </span>&ldquo;{reg.message}&rdquo;
                      </p>
                    )}
                    {reg.createdAt && (
                      <p className="text-[10px] text-muted-foreground">
                        {new Date(reg.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </p>
                    )}
                  </div>
                </div>

                {/* Action controls */}
                <div className="flex items-center gap-2 shrink-0">
                  {reg.status === "pending" && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-emerald-600 border-emerald-200 hover:bg-emerald-50 dark:border-emerald-800 dark:hover:bg-emerald-950/30"
                        onClick={() => patchMutation.mutate({ id: reg.id, status: "approved" })}
                        disabled={patchMutation.isPending}
                        data-testid={`button-approve-${reg.id}`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive border-destructive/30 hover:bg-destructive/5"
                        onClick={() => patchMutation.mutate({ id: reg.id, status: "rejected" })}
                        disabled={patchMutation.isPending}
                        data-testid={`button-reject-${reg.id}`}
                      >
                        <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                      </Button>
                    </>
                  )}

                  {/* Management dropdown */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" data-testid={`button-reg-menu-${reg.id}`}>
                        <MoreVertical className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onClick={() => openEdit(reg)} data-testid={`menu-edit-${reg.id}`}>
                        <Pencil className="w-3.5 h-3.5 mr-2" /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { setPwdReg(reg); setNewPassword(""); }} data-testid={`menu-pwd-${reg.id}`}>
                        <KeyRound className="w-3.5 h-3.5 mr-2" /> Change Password
                      </DropdownMenuItem>
                      {reg.status !== "suspended" ? (
                        <DropdownMenuItem
                          className="text-orange-600 focus:text-orange-600"
                          onClick={() => patchMutation.mutate({ id: reg.id, status: "suspended" })}
                          data-testid={`menu-suspend-${reg.id}`}
                        >
                          <Ban className="w-3.5 h-3.5 mr-2" /> Suspend
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onClick={() => patchMutation.mutate({ id: reg.id, status: "pending" })}
                          data-testid={`menu-reactivate-${reg.id}`}
                        >
                          <RotateCcw className="w-3.5 h-3.5 mr-2" /> Reactivate
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => setPendingDeleteRegId(reg.id)}
                        data-testid={`menu-delete-${reg.id}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Edit Registration Dialog */}
      <Dialog open={!!editReg} onOpenChange={(o) => { if (!o) setEditReg(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Registration</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4 pt-1">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-reg-name">Full Name *</Label>
                <Input
                  id="edit-reg-name"
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  required
                  data-testid="input-edit-reg-name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-reg-email">Email *</Label>
                <Input
                  id="edit-reg-email"
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                  required
                  data-testid="input-edit-reg-email"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-reg-company">Company</Label>
                <Input
                  id="edit-reg-company"
                  value={editForm.company}
                  onChange={(e) => setEditForm((f) => ({ ...f, company: e.target.value }))}
                  data-testid="input-edit-reg-company"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-reg-mobile">Mobile</Label>
                <Input
                  id="edit-reg-mobile"
                  value={editForm.mobile}
                  onChange={(e) => setEditForm((f) => ({ ...f, mobile: e.target.value }))}
                  data-testid="input-edit-reg-mobile"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-reg-designation">Role / Designation</Label>
              <Input
                id="edit-reg-designation"
                value={editForm.designation}
                onChange={(e) => setEditForm((f) => ({ ...f, designation: e.target.value }))}
                data-testid="input-edit-reg-designation"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-reg-message">Message</Label>
              <Textarea
                id="edit-reg-message"
                value={editForm.message}
                onChange={(e) => setEditForm((f) => ({ ...f, message: e.target.value }))}
                rows={3}
                data-testid="input-edit-reg-message"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setEditReg(null)}>Cancel</Button>
              <Button type="submit" disabled={patchMutation.isPending} data-testid="button-save-edit-reg">
                {patchMutation.isPending ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Change Password Dialog */}
      <Dialog open={!!pwdReg} onOpenChange={(o) => { if (!o) { setPwdReg(null); setNewPassword(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Change Password</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Sets a new password for the platform user account linked to{" "}
            <strong>{pwdReg?.email}</strong>. The account must already exist.
          </p>
          <div className="space-y-3 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="reg-new-pwd">New Password</Label>
              <Input
                id="reg-new-pwd"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 6 characters"
                minLength={6}
                data-testid="input-reg-new-password"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setPwdReg(null); setNewPassword(""); }}>Cancel</Button>
              <Button
                onClick={() => pwdReg && changePwdMutation.mutate({ id: pwdReg.id, newPassword })}
                disabled={changePwdMutation.isPending || newPassword.length < 6}
                data-testid="button-submit-reg-password"
              >
                {changePwdMutation.isPending ? "Changing…" : "Change Password"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function UserRolesBadges({ userId }: { userId: string }) {
  const { data: userRoles = [] } = useQuery<UserRoleAssignment[]>({
    queryKey: ["/api/platform-users", userId, "roles"],
  });

  if (userRoles.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1 mt-2">
      {userRoles.map(ur => (
        <Badge key={ur.id} variant="secondary" className="text-[10px]">
          <ShieldCheck className="w-2.5 h-2.5 mr-1" />
          {ur.roleName}
        </Badge>
      ))}
    </div>
  );
}

function UserDetail({ user }: { user: SafePlatformUser }) {
  const { data: hashcodes = [], isLoading } = useQuery<UserHashcode[]>({
    queryKey: ["/api/platform-users", user.id, "hashcodes"],
  });

  const { data: userRoles = [] } = useQuery<UserRoleAssignment[]>({
    queryKey: ["/api/platform-users", user.id, "roles"],
  });

  const generateMutation = useMutation({
    mutationFn: async (data: { payPeriod: string; year: number }) => {
      const res = await apiRequest("POST", `/api/platform-users/${user.id}/hashcodes/generate`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/platform-users", user.id, "hashcodes"] });
    },
  });

  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const currentMonth = months[new Date().getMonth()];
  const currentYear = new Date().getFullYear();

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar className="w-12 h-12">
          <AvatarFallback className="bg-primary/10 text-primary font-semibold">
            {user.name.split(" ").map(n => n[0]).join("").substring(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div>
          <p className="font-semibold">{user.name}</p>
          <p className="text-sm text-muted-foreground">{user.designation} &middot; {user.code}</p>
        </div>
      </div>

      <div className="space-y-1 text-sm">
        <p><span className="text-muted-foreground">Email:</span> {user.emailId}</p>
        {user.mobileNumber && <p><span className="text-muted-foreground">Mobile:</span> {user.mobileNumber}</p>}
        {user.location && <p><span className="text-muted-foreground">Location:</span> {user.location}</p>}
      </div>

      {userRoles.length > 0 && (
        <div>
          <p className="text-sm font-medium mb-1.5">Assigned Roles</p>
          <div className="flex flex-wrap gap-1">
            {userRoles.map(ur => (
              <Badge key={ur.id} variant="secondary">
                <ShieldCheck className="w-3 h-3 mr-1" /> {ur.roleName}
              </Badge>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <p className="text-sm font-medium">Pay Period Hashcodes</p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => generateMutation.mutate({ payPeriod: currentMonth, year: currentYear })}
            disabled={generateMutation.isPending}
            data-testid="button-generate-hashcode"
          >
            <Hash className="w-3.5 h-3.5 mr-1" />
            Generate {currentMonth} {currentYear}
          </Button>
        </div>
        {isLoading ? (
          <Skeleton className="h-16" />
        ) : hashcodes.length === 0 ? (
          <p className="text-xs text-muted-foreground">No hashcodes generated yet</p>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {hashcodes.map(h => (
              <div key={h.id} className="flex items-center justify-between gap-2 p-2 rounded-md bg-muted/30 text-xs">
                <span className="font-medium">{h.payPeriod} {h.year}</span>
                <code className="font-mono text-muted-foreground truncate max-w-48" title={h.hashcode}>
                  {h.hashcode}
                </code>
              </div>
            ))}
          </div>
        )}
        <p className="text-[10px] text-muted-foreground mt-2">
          Hashcodes are used as identifiers during data exchange and integrations. Raw user IDs are never shared externally.
        </p>
      </div>

      <ConfirmDeleteDialog
        open={!!pendingDeleteRegId}
        onOpenChange={(open) => { if (!open) setPendingDeleteRegId(null); }}
        title="Delete registration?"
        description="This will permanently remove this registration request. This action cannot be undone."
        onConfirm={() => { if (pendingDeleteRegId) { deleteMutation.mutate(pendingDeleteRegId); setPendingDeleteRegId(null); } }}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
