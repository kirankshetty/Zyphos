import { useState, Fragment } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Role } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Plus, ShieldCheck, MoreVertical, Pencil, FileText, LayoutGrid,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";

const MODULE_GROUPS: { label: string; modules: string[] }[] = [
  { label: "Main", modules: ["employees", "recruitment", "leave", "attendance", "payroll"] },
  { label: "Administration", modules: ["companies", "sub-companies", "users", "roles"] },
  { label: "Notifications", modules: ["announcements", "notifications"] },
  { label: "Finance", modules: ["country-payroll", "invoicing", "payment-methods", "account-statement"] },
  { label: "Support", modules: ["helpdesk", "email-service"] },
  { label: "Operations", modules: ["observability"] },
  { label: "Configuration", modules: ["ai-agents", "orchestrator", "pages", "sections", "execution-logs"] },
  { label: "Compliance", modules: ["customer-profile", "data-handling"] },
  { label: "System", modules: ["reports", "settings"] },
];

const MODULES = MODULE_GROUPS.flatMap(g => g.modules);

const MODULE_LABELS: Record<string, string> = {
  "employees": "Employees",
  "recruitment": "Recruitment",
  "leave": "Leave",
  "attendance": "Attendance",
  "payroll": "Payroll",
  "companies": "Companies",
  "sub-companies": "Sub-Companies",
  "users": "Platform Users",
  "roles": "Roles",
  "announcements": "Announcements",
  "notifications": "Notifications",
  "country-payroll": "Country Payroll",
  "invoicing": "Invoicing",
  "payment-methods": "Payment Methods",
  "account-statement": "Account Statement",
  "helpdesk": "Helpdesk",
  "email-service": "Email Service",
  "observability": "Observability",
  "ai-agents": "AI Agents",
  "orchestrator": "Orchestrator",
  "pages": "Pages",
  "sections": "Sections",
  "execution-logs": "Execution Logs",
  "customer-profile": "Customer Profile",
  "data-handling": "Data Handling",
  "reports": "Reports",
  "settings": "Settings",
};

const ACTIONS = ["read", "write", "view", "delete", "manage"];

const PERMISSION_MATRIX: Record<string, string[]> = {
  employees: ["read", "write", "delete"],
  recruitment: ["read", "write"],
  leave: ["read", "manage"],
  attendance: ["read", "write"],
  payroll: ["read", "manage"],
  companies: ["read", "write"],
  "sub-companies": ["read", "write", "delete"],
  users: ["read", "write", "delete"],
  roles: ["manage"],
  announcements: ["read", "write", "delete"],
  notifications: ["read", "manage"],
  "country-payroll": ["read", "write", "manage"],
  invoicing: ["read", "write", "delete"],
  "payment-methods": ["read", "write", "delete"],
  "account-statement": ["read", "view"],
  helpdesk: ["read", "write", "manage"],
  "email-service": ["read", "write", "manage"],
  observability: ["read", "view"],
  "ai-agents": ["read", "write", "delete", "manage"],
  orchestrator: ["read", "write", "delete", "manage"],
  pages: ["read", "write", "delete", "manage"],
  sections: ["read", "write", "delete", "manage"],
  "execution-logs": ["read", "view", "delete"],
  "customer-profile": ["read", "write"],
  "data-handling": ["read", "view"],
  reports: ["view"],
  settings: ["manage"],
};

const ALL_PERMISSIONS = MODULES.flatMap(mod =>
  (PERMISSION_MATRIX[mod] || []).map(action => `${mod}:${action}`)
);

interface Mapping {
  id: string;
  resourceType: string;
  resourceId: string;
  targetType: string;
  targetId: string;
  companyId: string;
}

interface CustomPage {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
}

interface PageSection {
  id: string;
  name: string;
  description?: string | null;
}

function PermissionMatrix({
  selectedPerms,
  setSelectedPerms,
}: {
  selectedPerms: string[];
  setSelectedPerms: (perms: string[]) => void;
}) {
  const allSelected = ALL_PERMISSIONS.every(p => selectedPerms.includes(p));
  const someSelected = ALL_PERMISSIONS.some(p => selectedPerms.includes(p));

  const togglePerm = (perm: string) => {
    setSelectedPerms(
      selectedPerms.includes(perm)
        ? selectedPerms.filter(p => p !== perm)
        : [...selectedPerms, perm]
    );
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedPerms([]);
    } else {
      setSelectedPerms([...ALL_PERMISSIONS]);
    }
  };

  const toggleRow = (mod: string) => {
    const modPerms = (PERMISSION_MATRIX[mod] || []).map(a => `${mod}:${a}`);
    const allRowSelected = modPerms.every(p => selectedPerms.includes(p));
    if (allRowSelected) {
      setSelectedPerms(selectedPerms.filter(p => !modPerms.includes(p)));
    } else {
      const newPerms = new Set([...selectedPerms, ...modPerms]);
      setSelectedPerms([...newPerms]);
    }
  };

  const toggleColumn = (action: string) => {
    const colPerms = MODULES
      .filter(mod => (PERMISSION_MATRIX[mod] || []).includes(action))
      .map(mod => `${mod}:${action}`);
    const allColSelected = colPerms.every(p => selectedPerms.includes(p));
    if (allColSelected) {
      setSelectedPerms(selectedPerms.filter(p => !colPerms.includes(p)));
    } else {
      const newPerms = new Set([...selectedPerms, ...colPerms]);
      setSelectedPerms([...newPerms]);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Permissions</Label>
        <label className="flex items-center gap-2 cursor-pointer text-xs" data-testid="checkbox-select-all">
          <Checkbox
            checked={allSelected ? true : someSelected ? "indeterminate" : false}
            onCheckedChange={toggleSelectAll}
          />
          <span className="font-medium">Select All</span>
        </label>
      </div>
      <div className="rounded-md border overflow-x-auto">
        <table className="w-full text-xs" data-testid="table-permissions">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wider text-[11px] min-w-[120px]">Module</th>
              {ACTIONS.map(action => {
                const colPerms = MODULES
                  .filter(mod => (PERMISSION_MATRIX[mod] || []).includes(action))
                  .map(mod => `${mod}:${action}`);
                const hasAnyInCol = colPerms.length > 0;
                const allColSelected = hasAnyInCol && colPerms.every(p => selectedPerms.includes(p));
                const someColSelected = hasAnyInCol && colPerms.some(p => selectedPerms.includes(p));
                return (
                  <th key={action} className="text-center px-2 py-2.5 font-semibold text-muted-foreground uppercase tracking-wider text-[11px] min-w-[70px]">
                    <div className="flex flex-col items-center gap-1">
                      <span>{action}</span>
                      {hasAnyInCol && (
                        <Checkbox
                          checked={allColSelected ? true : someColSelected ? "indeterminate" : false}
                          onCheckedChange={() => toggleColumn(action)}
                          className="h-3.5 w-3.5"
                          data-testid={`checkbox-col-${action}`}
                        />
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {MODULE_GROUPS.map((group) => {
              const groupPerms = group.modules.flatMap(m => (PERMISSION_MATRIX[m] || []).map(a => `${m}:${a}`));
              const allGroupSelected = groupPerms.length > 0 && groupPerms.every(p => selectedPerms.includes(p));
              const someGroupSelected = groupPerms.some(p => selectedPerms.includes(p));
              return (
                <Fragment key={`group-${group.label}`}>
                  <tr className="bg-muted/50 border-t">
                    <td className="px-3 py-1.5 font-semibold text-[10px] uppercase tracking-wider text-muted-foreground" colSpan={ACTIONS.length + 1}>
                      <label className="flex items-center gap-2 cursor-pointer" data-testid={`checkbox-group-${group.label.toLowerCase()}`}>
                        <Checkbox
                          checked={allGroupSelected ? true : someGroupSelected ? "indeterminate" : false}
                          onCheckedChange={() => {
                            if (allGroupSelected) {
                              setSelectedPerms(selectedPerms.filter(p => !groupPerms.includes(p)));
                            } else {
                              const newPerms = new Set([...selectedPerms, ...groupPerms]);
                              setSelectedPerms([...newPerms]);
                            }
                          }}
                          className="h-3 w-3"
                        />
                        <span>{group.label}</span>
                      </label>
                    </td>
                  </tr>
                  {group.modules.map((mod, idx) => {
                    const modActions = PERMISSION_MATRIX[mod] || [];
                    const modPerms = modActions.map(a => `${mod}:${a}`);
                    const allRowSelected = modPerms.every(p => selectedPerms.includes(p));
                    const someRowSelected = modPerms.some(p => selectedPerms.includes(p));
                    const displayName = MODULE_LABELS[mod] || mod.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
                    return (
                      <tr key={mod} className={idx % 2 === 0 ? "bg-background" : "bg-muted/20"}>
                        <td className="px-3 py-2.5 font-medium pl-6">
                          <label className="flex items-center gap-2 cursor-pointer" data-testid={`checkbox-row-${mod}`}>
                            <Checkbox
                              checked={allRowSelected ? true : someRowSelected ? "indeterminate" : false}
                              onCheckedChange={() => toggleRow(mod)}
                              className="h-3.5 w-3.5"
                            />
                            <span>{displayName}</span>
                          </label>
                        </td>
                        {ACTIONS.map(action => {
                          const perm = `${mod}:${action}`;
                          const available = modActions.includes(action);
                          return (
                            <td key={action} className="text-center px-2 py-2.5">
                              {available ? (
                                <div className="flex justify-center">
                                  <Checkbox
                                    checked={selectedPerms.includes(perm)}
                                    onCheckedChange={() => togglePerm(perm)}
                                    className="h-3.5 w-3.5"
                                    data-testid={`checkbox-perm-${perm}`}
                                  />
                                </div>
                              ) : (
                                <span className="text-muted-foreground/30">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="text-perm-count">{selectedPerms.length} permissions selected</p>
    </div>
  );
}

function CustomResourceAccess({
  customPages,
  pageSections,
  selectedPageIds,
  setSelectedPageIds,
  selectedSectionIds,
  setSelectedSectionIds,
}: {
  customPages: CustomPage[];
  pageSections: PageSection[];
  selectedPageIds: Set<string>;
  setSelectedPageIds: (ids: Set<string>) => void;
  selectedSectionIds: Set<string>;
  setSelectedSectionIds: (ids: Set<string>) => void;
}) {
  const togglePage = (id: string) => {
    const next = new Set(selectedPageIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedPageIds(next);
  };

  const toggleSection = (id: string) => {
    const next = new Set(selectedSectionIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedSectionIds(next);
  };

  const toggleAllPages = () => {
    if (selectedPageIds.size === customPages.length) {
      setSelectedPageIds(new Set());
    } else {
      setSelectedPageIds(new Set(customPages.map(p => p.id)));
    }
  };

  const toggleAllSections = () => {
    if (selectedSectionIds.size === pageSections.length) {
      setSelectedSectionIds(new Set());
    } else {
      setSelectedSectionIds(new Set(pageSections.map(s => s.id)));
    }
  };

  if (customPages.length === 0 && pageSections.length === 0) {
    return (
      <div className="space-y-2">
        <Label>Custom Resource Access</Label>
        <p className="text-xs text-muted-foreground italic border rounded-md px-3 py-4 text-center">
          No custom pages or sections have been created yet.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Label>Custom Resource Access</Label>
      <p className="text-xs text-muted-foreground">
        Grant this role access to specific custom pages and sections.
      </p>

      {customPages.length > 0 && (
        <div className="rounded-md border">
          <div className="flex items-center justify-between px-3 py-2 bg-muted/40 border-b">
            <div className="flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Custom Pages</span>
            </div>
            <label className="flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground" data-testid="checkbox-all-pages">
              <Checkbox
                checked={
                  customPages.length > 0 && selectedPageIds.size === customPages.length
                    ? true
                    : selectedPageIds.size > 0
                    ? "indeterminate"
                    : false
                }
                onCheckedChange={toggleAllPages}
                className="h-3.5 w-3.5"
              />
              <span>All</span>
            </label>
          </div>
          <div className="divide-y">
            {customPages.map((page, idx) => (
              <label
                key={page.id}
                className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-muted/30 transition-colors ${idx % 2 === 0 ? "" : "bg-muted/10"}`}
                data-testid={`checkbox-page-${page.id}`}
              >
                <Checkbox
                  checked={selectedPageIds.has(page.id)}
                  onCheckedChange={() => togglePage(page.id)}
                  className="h-3.5 w-3.5"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium truncate">{page.name}</p>
                  {page.description && (
                    <p className="text-[10px] text-muted-foreground truncate">{page.description}</p>
                  )}
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      {pageSections.length > 0 && (
        <div className="rounded-md border">
          <div className="flex items-center justify-between px-3 py-2 bg-muted/40 border-b">
            <div className="flex items-center gap-2">
              <LayoutGrid className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Custom Sections</span>
            </div>
            <label className="flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground" data-testid="checkbox-all-sections">
              <Checkbox
                checked={
                  pageSections.length > 0 && selectedSectionIds.size === pageSections.length
                    ? true
                    : selectedSectionIds.size > 0
                    ? "indeterminate"
                    : false
                }
                onCheckedChange={toggleAllSections}
                className="h-3.5 w-3.5"
              />
              <span>All</span>
            </label>
          </div>
          <div className="divide-y">
            {pageSections.map((section, idx) => (
              <label
                key={section.id}
                className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-muted/30 transition-colors ${idx % 2 === 0 ? "" : "bg-muted/10"}`}
                data-testid={`checkbox-section-${section.id}`}
              >
                <Checkbox
                  checked={selectedSectionIds.has(section.id)}
                  onCheckedChange={() => toggleSection(section.id)}
                  className="h-3.5 w-3.5"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium truncate">{section.name}</p>
                  {section.description && (
                    <p className="text-[10px] text-muted-foreground truncate">{section.description}</p>
                  )}
                </div>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function RolesPage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [selectedSectionIds, setSelectedSectionIds] = useState<Set<string>>(new Set());
  const { toast } = useToast();

  const { data: roles = [], isLoading } = useQuery<Role[]>({
    queryKey: ["/api/roles"],
  });

  const { data: customPages = [] } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages/published"],
  });

  const { data: pageSections = [] } = useQuery<PageSection[]>({
    queryKey: ["/api/page-sections"],
  });

  const { data: mappings = [] } = useQuery<Mapping[]>({
    queryKey: ["/api/resource-access-mappings"],
  });

  const createRoleMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/roles", data);
      return res.json();
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/roles/${id}`, data);
      return res.json();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/roles/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/roles"] });
      toast({ title: "Role deleted" });
    },
  });

  const createMappingMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/resource-access-mappings", data);
      return res.json();
    },
  });

  const deleteMappingMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/resource-access-mappings/${id}`);
    },
  });

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingRole(null);
    setSelectedPerms([]);
    setSelectedPageIds(new Set());
    setSelectedSectionIds(new Set());
  };

  const syncMappings = async (roleId: string) => {
    const existingPageMappings = mappings.filter(
      m => m.resourceType === "page" && m.targetType === "role" && m.targetId === roleId
    );
    const existingSectionMappings = mappings.filter(
      m => m.resourceType === "section" && m.targetType === "role" && m.targetId === roleId
    );

    const pagesToAdd = [...selectedPageIds].filter(id => !existingPageMappings.some(m => m.resourceId === id));
    const pagesToRemove = existingPageMappings.filter(m => !selectedPageIds.has(m.resourceId));
    const sectionsToAdd = [...selectedSectionIds].filter(id => !existingSectionMappings.some(m => m.resourceId === id));
    const sectionsToRemove = existingSectionMappings.filter(m => !selectedSectionIds.has(m.resourceId));

    await Promise.all([
      ...pagesToAdd.map(resourceId =>
        createMappingMutation.mutateAsync({ resourceType: "page", resourceId, targetType: "role", targetId: roleId })
      ),
      ...pagesToRemove.map(m => deleteMappingMutation.mutateAsync(m.id)),
      ...sectionsToAdd.map(resourceId =>
        createMappingMutation.mutateAsync({ resourceType: "section", resourceId, targetType: "role", targetId: roleId })
      ),
      ...sectionsToRemove.map(m => deleteMappingMutation.mutateAsync(m.id)),
    ]);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const data = {
      name: fd.get("name") as string,
      description: fd.get("description") as string,
      permissions: selectedPerms,
      status: fd.get("status") as string,
    };

    try {
      let roleId: string;
      if (editingRole) {
        await updateRoleMutation.mutateAsync({ id: editingRole.id, data });
        roleId = editingRole.id;
      } else {
        const created = await createRoleMutation.mutateAsync(data);
        roleId = created.id;
      }

      await syncMappings(roleId);

      queryClient.invalidateQueries({ queryKey: ["/api/roles"] });
      queryClient.invalidateQueries({ queryKey: ["/api/resource-access-mappings"] });

      closeDialog();
      toast({ title: editingRole ? "Role updated" : "Role created successfully" });
    } catch {
      toast({ title: "Failed to save role", variant: "destructive" });
    }
  };

  const openEdit = (role: Role) => {
    setEditingRole(role);
    setSelectedPerms(role.permissions || []);

    const rolePageIds = new Set(
      mappings
        .filter(m => m.resourceType === "page" && m.targetType === "role" && m.targetId === role.id)
        .map(m => m.resourceId)
    );
    const roleSectionIds = new Set(
      mappings
        .filter(m => m.resourceType === "section" && m.targetType === "role" && m.targetId === role.id)
        .map(m => m.resourceId)
    );
    setSelectedPageIds(rolePageIds);
    setSelectedSectionIds(roleSectionIds);
    setDialogOpen(true);
  };

  const openCreate = () => {
    setEditingRole(null);
    setSelectedPerms([]);
    setSelectedPageIds(new Set());
    setSelectedSectionIds(new Set());
    setDialogOpen(true);
  };

  const isSaving = createRoleMutation.isPending || updateRoleMutation.isPending
    || createMappingMutation.isPending || deleteMappingMutation.isPending;

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-24" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="roles-page">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-roles-title">Roles</h1>
          <p className="text-muted-foreground text-sm mt-1">Define roles and permissions for platform users</p>
        </div>
        <Button onClick={openCreate} data-testid="button-create-role">
          <Plus className="w-4 h-4 mr-2" /> Create Role
        </Button>
      </div>

      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) closeDialog(); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRole ? "Edit Role" : "Create Role"}</DialogTitle>
          </DialogHeader>
          <form key={editingRole?.id || "create"} onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Role Name *</Label>
              <Input id="name" name="name" required defaultValue={editingRole?.name || ""} data-testid="input-role-name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" name="description" className="resize-none" rows={2} defaultValue={editingRole?.description || ""} data-testid="input-role-desc" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status">Status</Label>
              <select name="status" id="status" className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm" defaultValue={editingRole?.status || "active"} data-testid="select-role-status">
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <PermissionMatrix selectedPerms={selectedPerms} setSelectedPerms={setSelectedPerms} />
            <CustomResourceAccess
              customPages={customPages}
              pageSections={pageSections}
              selectedPageIds={selectedPageIds}
              setSelectedPageIds={setSelectedPageIds}
              selectedSectionIds={selectedSectionIds}
              setSelectedSectionIds={setSelectedSectionIds}
            />
            <Button type="submit" className="w-full" disabled={isSaving} data-testid="button-submit-role">
              {editingRole ? "Update Role" : "Create Role"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {roles.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <ShieldCheck className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
            <h3 className="font-medium">No roles defined</h3>
            <p className="text-sm text-muted-foreground mt-1">Create your first role to start assigning permissions</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {roles.map(role => {
            const rolePageMappings = mappings.filter(
              m => m.resourceType === "page" && m.targetType === "role" && m.targetId === role.id
            );
            const roleSectionMappings = mappings.filter(
              m => m.resourceType === "section" && m.targetType === "role" && m.targetId === role.id
            );
            const totalResourceAccess = rolePageMappings.length + roleSectionMappings.length;

            return (
              <Card key={role.id} className="hover-elevate" data-testid={`card-role-${role.id}`}>
                <CardContent className="pt-5 pb-4">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0">
                        <ShieldCheck className="w-5 h-5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">{role.name}</p>
                        {role.description && (
                          <p className="text-xs text-muted-foreground truncate">{role.description}</p>
                        )}
                      </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost">
                          <MoreVertical className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEdit(role)} data-testid={`button-edit-role-${role.id}`}>
                          <Pencil className="w-3.5 h-3.5 mr-2" /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive" onClick={() => deleteMutation.mutate(role.id)} data-testid={`button-delete-role-${role.id}`}>
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div className="flex items-center justify-between gap-2 mb-2">
                    <Badge variant={role.status === "active" ? "default" : "secondary"}>
                      {role.status}
                    </Badge>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {role.permissions?.length || 0} permissions
                      </span>
                      {totalResourceAccess > 0 && (
                        <span className="text-xs text-muted-foreground">
                          · {totalResourceAccess} resource{totalResourceAccess !== 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                  </div>

                  {role.permissions && role.permissions.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {role.permissions.slice(0, 4).map(p => (
                        <Badge key={p} variant="secondary" className="text-[10px] font-mono">{p}</Badge>
                      ))}
                      {role.permissions.length > 4 && (
                        <Badge variant="secondary" className="text-[10px]">+{role.permissions.length - 4} more</Badge>
                      )}
                    </div>
                  )}

                  {totalResourceAccess > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {rolePageMappings.slice(0, 2).map(m => {
                        const page = customPages.find(p => p.id === m.resourceId);
                        return page ? (
                          <Badge key={m.id} variant="outline" className="text-[10px] gap-1">
                            <FileText className="w-2.5 h-2.5" />
                            {page.name}
                          </Badge>
                        ) : null;
                      })}
                      {roleSectionMappings.slice(0, 2).map(m => {
                        const section = pageSections.find(s => s.id === m.resourceId);
                        return section ? (
                          <Badge key={m.id} variant="outline" className="text-[10px] gap-1">
                            <LayoutGrid className="w-2.5 h-2.5" />
                            {section.name}
                          </Badge>
                        ) : null;
                      })}
                      {totalResourceAccess > 4 && (
                        <Badge variant="outline" className="text-[10px]">+{totalResourceAccess - 4} more</Badge>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
