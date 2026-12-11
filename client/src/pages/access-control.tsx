import { useState, useEffect, Fragment } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  GitBranch, Bot, FileText, LayoutGrid, Users, ShieldCheck, Plus, Trash2, Search, Save, Lock, Info,
  Database, Sparkles, AppWindow,
} from "lucide-react";
import { CustomAppsAccess } from "@/components/custom-apps-access";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

// ── Module permission constants (no "manage" column) ──────────────────────────

const MODULE_GROUPS: { label: string; modules: string[] }[] = [
  { label: "Main", modules: ["employees", "recruitment", "leave", "attendance", "payroll"] },
  { label: "Administration", modules: ["companies", "sub-companies", "users", "roles", "access-control"] },
  { label: "Notifications", modules: ["announcements", "notifications"] },
  { label: "Finance", modules: ["country-payroll", "invoicing", "payment-methods", "account-statement"] },
  { label: "Support", modules: ["helpdesk", "email-service"] },
  { label: "Operations", modules: ["observability"] },
  { label: "Configuration", modules: ["ai-agents", "orchestrator", "pages", "sections", "execution-logs", "integrators", "templates"] },
  { label: "Compliance", modules: ["customer-profile", "data-handling"] },
  { label: "System", modules: ["reports", "settings"] },
];

const MODULES = MODULE_GROUPS.flatMap(g => g.modules);

const MODULE_LABELS: Record<string, string> = {
  employees: "Employees", recruitment: "Recruitment", leave: "Leave", attendance: "Attendance",
  payroll: "Payroll", companies: "Companies", "sub-companies": "Sub-Companies", users: "Platform Users",
  roles: "Roles", "access-control": "Access Control", announcements: "Announcements", notifications: "Notifications",
  "country-payroll": "Multi Country Payroll", invoicing: "Invoicing", "payment-methods": "Payment Methods",
  "account-statement": "Account Statement", helpdesk: "Helpdesk", "email-service": "Email Service",
  observability: "Observability", "ai-agents": "AI Agents", orchestrator: "Orchestrator",
  pages: "Pages", sections: "Sections", "execution-logs": "Execution Logs", integrators: "Integrators",
  "customer-profile": "Customer Profile", "data-handling": "Data Handling",
  reports: "Reports", settings: "Settings", templates: "Templates",
};

const ACTIONS = ["read", "write", "view", "delete"] as const;
type Action = typeof ACTIONS[number];

const PERMISSION_MATRIX: Record<string, Action[]> = {
  employees: ["read", "write", "delete"],
  recruitment: ["read", "write"],
  leave: ["read", "write"],
  attendance: ["read", "write"],
  payroll: ["read", "write"],
  companies: ["read", "write"],
  "sub-companies": ["read", "write", "delete"],
  users: ["read", "write", "delete"],
  roles: ["read", "write"],
  "access-control": ["read", "write"],
  announcements: ["read", "write", "delete"],
  notifications: ["read", "write"],
  "country-payroll": ["read", "write"],
  invoicing: ["read", "write", "delete"],
  "payment-methods": ["read", "write", "delete"],
  "account-statement": ["read", "view"],
  helpdesk: ["read", "write"],
  "email-service": ["read", "write"],
  observability: ["read", "view"],
  "ai-agents": ["read", "write", "delete"],
  orchestrator: ["read", "write", "delete"],
  pages: ["read", "write", "delete"],
  sections: ["read", "write", "delete"],
  "execution-logs": ["read", "view", "delete"],
  integrators: ["read", "write", "delete"],
  templates: ["read", "write", "delete"],
  "customer-profile": ["read", "write"],
  "data-handling": ["read", "view"],
  reports: ["view"],
  settings: ["write"],
};

const ALL_PERMISSIONS = MODULES.flatMap(mod =>
  (PERMISSION_MATRIX[mod] || []).map(action => `${mod}:${action}`)
);

// ── Types ──────────────────────────────────────────────────────────────────────

type ResourceType = "orchestrator" | "agent" | "page" | "section" | "data-analytics";

interface Mapping {
  id: string;
  resourceType: string;
  resourceId: string;
  targetType: string;
  targetId: string;
  companyId: string;
}

interface RoleItem {
  id: string;
  name: string;
  status: string;
  permissions?: string[];
}

interface UserItem {
  id: string;
  name: string;
  emailId: string;
  status: string;
}

interface ResourceItem {
  id: string;
  name: string;
  description?: string | null;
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

// ── Resource tabs (custom-resource access) ────────────────────────────────────

const RESOURCE_TABS: { type: ResourceType; label: string; icon: typeof GitBranch }[] = [
  { type: "orchestrator", label: "Orchestrators", icon: GitBranch },
  { type: "agent", label: "AI Agents", icon: Bot },
  { type: "page", label: "Pages", icon: FileText },
  { type: "section", label: "Sections", icon: LayoutGrid },
];

function useResourceData(resourceType: ResourceType) {
  const endpointMap: Record<ResourceType, string> = {
    orchestrator: "/api/ai-workflows",
    agent: "/api/ai-agents",
    page: "/api/custom-pages/published",
    section: "/api/page-sections",
  };
  return useQuery<ResourceItem[]>({ queryKey: [endpointMap[resourceType]], select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []) });
}

// ── PermissionMatrix component ────────────────────────────────────────────────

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
    setSelectedPerms(allSelected ? [] : [...ALL_PERMISSIONS]);
  };

  const toggleRow = (mod: string) => {
    const modPerms = (PERMISSION_MATRIX[mod] || []).map(a => `${mod}:${a}`);
    const allRowSelected = modPerms.every(p => selectedPerms.includes(p));
    if (allRowSelected) {
      setSelectedPerms(selectedPerms.filter(p => !modPerms.includes(p)));
    } else {
      setSelectedPerms([...new Set([...selectedPerms, ...modPerms])]);
    }
  };

  const toggleColumn = (action: string) => {
    const colPerms = MODULES
      .filter(mod => (PERMISSION_MATRIX[mod] || []).includes(action as Action))
      .map(mod => `${mod}:${action}`);
    const allColSelected = colPerms.every(p => selectedPerms.includes(p));
    if (allColSelected) {
      setSelectedPerms(selectedPerms.filter(p => !colPerms.includes(p)));
    } else {
      setSelectedPerms([...new Set([...selectedPerms, ...colPerms])]);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold">Module Permissions</Label>
        <div className="flex items-center gap-2 text-xs" data-testid="checkbox-select-all">
          <Checkbox
            checked={allSelected ? true : someSelected ? "indeterminate" : false}
            onCheckedChange={toggleSelectAll}
          />
          <span className="font-medium cursor-pointer select-none" onClick={toggleSelectAll}>Select All</span>
        </div>
      </div>
      <div className="rounded-md border overflow-x-auto">
        <table className="w-full text-xs" data-testid="table-permissions">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground uppercase tracking-wider text-[11px] min-w-[140px]">
                Module
              </th>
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
                      <div className="flex items-center gap-2" data-testid={`checkbox-group-${group.label.toLowerCase()}`}>
                        <Checkbox
                          checked={allGroupSelected ? true : someGroupSelected ? "indeterminate" : false}
                          onCheckedChange={() => {
                            if (allGroupSelected) {
                              setSelectedPerms(selectedPerms.filter(p => !groupPerms.includes(p)));
                            } else {
                              setSelectedPerms([...new Set([...selectedPerms, ...groupPerms])]);
                            }
                          }}
                          className="h-3 w-3"
                        />
                        <span className="cursor-pointer select-none" onClick={() => {
                          if (allGroupSelected) {
                            setSelectedPerms(selectedPerms.filter(p => !groupPerms.includes(p)));
                          } else {
                            setSelectedPerms([...new Set([...selectedPerms, ...groupPerms])]);
                          }
                        }}>{group.label}</span>
                      </div>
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
                        <td className="px-3 py-2 font-medium pl-6">
                          <div className="flex items-center gap-2" data-testid={`checkbox-row-${mod}`}>
                            <Checkbox
                              checked={allRowSelected ? true : someRowSelected ? "indeterminate" : false}
                              onCheckedChange={() => toggleRow(mod)}
                              className="h-3.5 w-3.5"
                            />
                            <span className="cursor-pointer select-none" onClick={() => toggleRow(mod)}>{displayName}</span>
                          </div>
                        </td>
                        {ACTIONS.map(action => {
                          const perm = `${mod}:${action}`;
                          const available = modActions.includes(action);
                          return (
                            <td key={action} className="text-center px-2 py-2">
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

// ── Custom Resource (Pages & Sections) toggles ────────────────────────────────

function CustomResourcePanel({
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

  if (customPages.length === 0 && pageSections.length === 0) {
    return (
      <div className="text-xs text-muted-foreground italic border rounded-md px-3 py-4 text-center">
        No custom pages or sections have been created yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Label className="text-sm font-semibold">Custom Resource Access</Label>
      <p className="text-xs text-muted-foreground">
        Grant this role access to specific pages and sections. System pages (marked below) also
        control sidebar sections — e.g. enabling Control Panel or Payroll Command Centre shows the
        <strong> Control Room</strong> section for this role.
      </p>

      {customPages.length > 0 && (
        <div className="rounded-md border">
          <div className="flex items-center justify-between px-3 py-2 bg-muted/40 border-b">
            <div className="flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pages</span>
            </div>
            <label className="flex items-center gap-1.5 cursor-pointer text-xs text-muted-foreground" data-testid="checkbox-all-pages">
              <Checkbox
                checked={customPages.length > 0 && selectedPageIds.size === customPages.length ? true : selectedPageIds.size > 0 ? "indeterminate" : false}
                onCheckedChange={() => {
                  if (selectedPageIds.size === customPages.length) setSelectedPageIds(new Set());
                  else setSelectedPageIds(new Set(customPages.map(p => p.id)));
                }}
                className="h-3.5 w-3.5"
              />
              <span>All</span>
            </label>
          </div>
          <div className="divide-y">
            {customPages.map((page, idx) => {
              const isNative = (page as any).sourceType === "native";
              return (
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
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-medium truncate">{page.name}</p>
                      {isNative && (
                        <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 border-blue-400 text-blue-500 dark:text-blue-400 shrink-0">
                          System
                        </Badge>
                      )}
                    </div>
                    {page.description && (
                      <p className="text-[10px] text-muted-foreground truncate">{page.description}</p>
                    )}
                  </div>
                </label>
              );
            })}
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
                checked={pageSections.length > 0 && selectedSectionIds.size === pageSections.length ? true : selectedSectionIds.size > 0 ? "indeterminate" : false}
                onCheckedChange={() => {
                  if (selectedSectionIds.size === pageSections.length) setSelectedSectionIds(new Set());
                  else setSelectedSectionIds(new Set(pageSections.map(s => s.id)));
                }}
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

// ── Main AccessControlPage ────────────────────────────────────────────────────

export default function AccessControlPage() {
  const [activeTab, setActiveTab] = useState<string>("module-permissions");
  const [editResource, setEditResource] = useState<ResourceItem | null>(null);
  const [resourceTab, setResourceTab] = useState<ResourceType>("orchestrator");
  const [searchQuery, setSearchQuery] = useState("");
  const { toast } = useToast();
  const { user } = useAuth();
  const isSuperAdmin = user && !(user as any)._isPlatformUser;

  // Super-admin company selector
  const [adminCompanyId, setAdminCompanyId] = useState<string>("");
  const { data: companies = [] } = useQuery<{ id: string; orgName: string }[]>({
    queryKey: ["/api/companies"],
    enabled: !!isSuperAdmin,
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  // Module permissions state
  const [selectedRoleId, setSelectedRoleId] = useState<string>("");
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [selectedSectionIds, setSelectedSectionIds] = useState<Set<string>>(new Set());
  const [permsDirty, setPermsDirty] = useState(false);

  const { data: mappings = [], isLoading: mappingsLoading } = useQuery<Mapping[]>({
    queryKey: ["/api/resource-access-mappings"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: roles = [] } = useQuery<RoleItem[]>({
    queryKey: ["/api/roles"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: users = [] } = useQuery<UserItem[]>({
    queryKey: ["/api/platform-users"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: customPages = [] } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages/published"],
  });

  const { data: pageSections = [] } = useQuery<PageSection[]>({
    queryKey: ["/api/page-sections"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const resourceQuery = useResourceData(resourceTab);
  const resources: ResourceItem[] = (resourceQuery.data || [])
    .filter((r: any) => !(resourceTab === "page" && r.slug === "native-templates"))
    .map((r: any) => ({
      id: r.id,
      name: r.name || r.title || r.slug || "Unnamed",
      description: r.description,
    }));

  const filteredResources = resources.filter(r =>
    r.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Load role permissions + mappings when selected role changes.
  // Guard: skip reset when the user has unsaved edits — background refetches
  // of `roles` (e.g. TanStack Query window-focus refetch) must NOT wipe
  // in-progress changes.
  useEffect(() => {
    if (!selectedRoleId) {
      setSelectedPerms([]);
      setSelectedPageIds(new Set());
      setSelectedSectionIds(new Set());
      setPermsDirty(false);
      return;
    }
    // If the user has made changes, only reinitialise when the role selection
    // itself changes (permsDirty will be false at that point).
    if (permsDirty) return;

    const role = roles.find(r => r.id === selectedRoleId);
    setSelectedPerms(role?.permissions || []);

    const rolePageIds = new Set(
      mappings
        .filter(m => m.resourceType === "page" && m.targetType === "role" && m.targetId === selectedRoleId)
        .map(m => m.resourceId)
    );
    const roleSectionIds = new Set(
      mappings
        .filter(m => m.resourceType === "section" && m.targetType === "role" && m.targetId === selectedRoleId)
        .map(m => m.resourceId)
    );
    setSelectedPageIds(rolePageIds);
    setSelectedSectionIds(roleSectionIds);
    setPermsDirty(false);
  }, [selectedRoleId, roles, mappings, permsDirty]);

  const updateRoleMutation = useMutation({
    mutationFn: async ({ id, permissions }: { id: string; permissions: string[] }) => {
      await apiRequest("PATCH", `/api/roles/${id}`, { permissions });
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

  const savePermissions = async () => {
    if (!selectedRoleId) return;
    try {
      await updateRoleMutation.mutateAsync({ id: selectedRoleId, permissions: selectedPerms });

      // Sync page mappings
      const existingPageMappings = mappings.filter(
        m => m.resourceType === "page" && m.targetType === "role" && m.targetId === selectedRoleId
      );
      const existingSectionMappings = mappings.filter(
        m => m.resourceType === "section" && m.targetType === "role" && m.targetId === selectedRoleId
      );
      const pagesToAdd = [...selectedPageIds].filter(id => !existingPageMappings.some(m => m.resourceId === id));
      const pagesToRemove = existingPageMappings.filter(m => !selectedPageIds.has(m.resourceId));
      const sectionsToAdd = [...selectedSectionIds].filter(id => !existingSectionMappings.some(m => m.resourceId === id));
      const sectionsToRemove = existingSectionMappings.filter(m => !selectedSectionIds.has(m.resourceId));

      // For super-admins, pass the selected company ID explicitly so the
      // backend can scope the mapping correctly (super-admins have no
      // implicit company context).
      const extraPayload = isSuperAdmin && adminCompanyId ? { companyId: adminCompanyId } : {};

      await Promise.all([
        ...pagesToAdd.map(resourceId =>
          createMappingMutation.mutateAsync({ resourceType: "page", resourceId, targetType: "role", targetId: selectedRoleId, ...extraPayload })
        ),
        ...pagesToRemove.map(m => deleteMappingMutation.mutateAsync(m.id)),
        ...sectionsToAdd.map(resourceId =>
          createMappingMutation.mutateAsync({ resourceType: "section", resourceId, targetType: "role", targetId: selectedRoleId, ...extraPayload })
        ),
        ...sectionsToRemove.map(m => deleteMappingMutation.mutateAsync(m.id)),
      ]);

      queryClient.invalidateQueries({ queryKey: ["/api/roles"] });
      queryClient.invalidateQueries({ queryKey: ["/api/resource-access-mappings"] });
      setPermsDirty(false);
      toast({ title: "Access rules saved" });
    } catch {
      toast({ title: "Failed to save access rules", variant: "destructive" });
    }
  };

  const isSavingPerms = updateRoleMutation.isPending || createMappingMutation.isPending || deleteMappingMutation.isPending;

  const getMappingsForResource = (resourceType: string, resourceId: string) =>
    mappings.filter(m => m.resourceType === resourceType && m.resourceId === resourceId);

  const getTargetName = (targetType: string, targetId: string): string => {
    if (targetType === "role") return roles.find(r => r.id === targetId)?.name || "Unknown Role";
    return users.find(u => u.id === targetId)?.name || "Unknown User";
  };

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/resource-access-mappings/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/resource-access-mappings"] });
      toast({ title: "Access removed" });
    },
  });

  const activeRoles = roles.filter(r => r.status === "active");
  const selectedRole = roles.find(r => r.id === selectedRoleId);

  return (
    <div className="p-6 space-y-6" data-testid="access-control-page">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="text-page-title">Access Control</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Define module permissions per role and manage who can access Orchestrators, AI Agents, Pages and Sections.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={v => { setActiveTab(v); setSearchQuery(""); }}>
        <TabsList className="flex w-full max-w-3xl h-auto flex-wrap gap-1">
          <TabsTrigger value="module-permissions" data-testid="tab-module-permissions" className="flex items-center gap-1.5">
            <Lock className="w-4 h-4" />
            Module Permissions
          </TabsTrigger>
          {RESOURCE_TABS.map(tab => (
            <TabsTrigger
              key={tab.type}
              value={tab.type}
              data-testid={`tab-${tab.type}`}
              className="flex items-center gap-1.5"
              onClick={() => setResourceTab(tab.type)}
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </TabsTrigger>
          ))}
          <TabsTrigger
            value="data-analytics"
            data-testid="tab-data-analytics"
            className="flex items-center gap-1.5"
            onClick={() => setResourceTab("data-analytics")}
          >
            <Database className="w-4 h-4" />
            Data Analytics
          </TabsTrigger>
          <TabsTrigger value="custom-apps" data-testid="tab-custom-apps" className="flex items-center gap-1.5">
            <AppWindow className="w-4 h-4" />
            Custom Apps
          </TabsTrigger>
        </TabsList>

        {/* ── Module Permissions tab ─────────────────────────────────────── */}
        <TabsContent value="module-permissions" className="mt-6 space-y-6">
          <Card>
            <CardHeader className="pb-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    Role Permissions
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Select a role and configure its read, write, view, and delete access per module.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-3 shrink-0 flex-wrap">
                  {isSuperAdmin && (
                    <Select value={adminCompanyId} onValueChange={setAdminCompanyId}>
                      <SelectTrigger className="w-44" data-testid="select-admin-company">
                        <SelectValue placeholder="Select company…" />
                      </SelectTrigger>
                      <SelectContent>
                        {companies.map(c => (
                          <SelectItem key={c.id} value={c.id} data-testid={`option-company-${c.id}`}>
                            {c.orgName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Select value={selectedRoleId} onValueChange={v => { setSelectedRoleId(v); setPermsDirty(false); }}>
                    <SelectTrigger className="w-52" data-testid="select-role">
                      <SelectValue placeholder="Select a role…" />
                    </SelectTrigger>
                    <SelectContent>
                      {activeRoles.map(r => (
                        <SelectItem key={r.id} value={r.id} data-testid={`option-role-${r.id}`}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={savePermissions}
                    disabled={!selectedRoleId || isSavingPerms || (isSuperAdmin && !adminCompanyId)}
                    data-testid="button-save-permissions"
                    title={isSuperAdmin && !adminCompanyId ? "Select a company first" : undefined}
                  >
                    <Save className="w-4 h-4 mr-2" />
                    {isSavingPerms ? "Saving…" : "Save"}
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-6">
              {!selectedRoleId ? (
                <div className="text-center py-10 text-muted-foreground">
                  <ShieldCheck className="w-10 h-10 mx-auto mb-3 opacity-30" />
                  <p className="font-medium">Select a role to configure its permissions</p>
                  <p className="text-sm mt-1">Choose a role from the dropdown above to get started.</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground border-b pb-3">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    Configuring: <span className="text-foreground font-semibold">{selectedRole?.name}</span>
                  </div>
                  <PermissionMatrix
                    selectedPerms={selectedPerms}
                    setSelectedPerms={perms => { setSelectedPerms(perms); setPermsDirty(true); }}
                  />
                  <CustomResourcePanel
                    customPages={customPages.filter(p => (p as any).slug !== "native-templates")}
                    pageSections={pageSections}
                    selectedPageIds={selectedPageIds}
                    setSelectedPageIds={ids => { setSelectedPageIds(ids); setPermsDirty(true); }}
                    selectedSectionIds={selectedSectionIds}
                    setSelectedSectionIds={ids => { setSelectedSectionIds(ids); setPermsDirty(true); }}
                  />
                  {permsDirty && (
                    <div className="flex justify-end pt-2 border-t">
                      <Button
                        onClick={savePermissions}
                        disabled={isSavingPerms}
                        data-testid="button-save-permissions-bottom"
                      >
                        <Save className="w-4 h-4 mr-2" />
                        {isSavingPerms ? "Saving…" : "Save Changes"}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Custom Resource Access tabs (existing) ──────────────────────── */}
        {RESOURCE_TABS.map(tab => (
          <TabsContent key={tab.type} value={tab.type} className="mt-4">
            <div className="flex items-center gap-3 mb-4">
              <div className="relative flex-1 max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder={`Search ${tab.label.toLowerCase()}...`}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="pl-10"
                  data-testid={`input-search-${tab.type}`}
                />
              </div>
            </div>

            {resourceQuery.isLoading || mappingsLoading ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map(i => <Skeleton key={i} className="h-48 rounded-lg" />)}
              </div>
            ) : filteredResources.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center text-muted-foreground">
                  <tab.icon className="w-10 h-10 mx-auto mb-3 opacity-40" />
                  <p className="font-medium">No {tab.label.toLowerCase()} found</p>
                  <p className="text-sm mt-1">Create {tab.label.toLowerCase()} first to configure access.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredResources.map(resource => {
                  const resourceMappings = getMappingsForResource(tab.type, resource.id);
                  const roleMappings = resourceMappings.filter(m => m.targetType === "role");
                  const userMappings = resourceMappings.filter(m => m.targetType === "user");

                  return (
                    <Card key={resource.id} className="relative" data-testid={`card-resource-${resource.id}`}>
                      <CardHeader className="pb-3">
                        <div className="flex items-start justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center">
                              <tab.icon className="w-4 h-4 text-primary" />
                            </div>
                            <div>
                              <CardTitle className="text-sm font-semibold">{resource.name}</CardTitle>
                              {resource.description && (
                                <CardDescription className="text-xs mt-0.5 line-clamp-1">{resource.description}</CardDescription>
                              )}
                            </div>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => { setEditResource(resource); setActiveTab(tab.type); }}
                            data-testid={`button-edit-access-${resource.id}`}
                          >
                            <Plus className="w-3.5 h-3.5 mr-1" />
                            Manage
                          </Button>
                        </div>
                      </CardHeader>
                      <CardContent className="pt-0 space-y-3">
                        {roleMappings.length > 0 && (
                          <div>
                            <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" /> Roles
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {roleMappings.map(m => (
                                <Badge key={m.id} variant="secondary" className="text-xs gap-1" data-testid={`badge-role-${m.id}`}>
                                  {getTargetName("role", m.targetId)}
                                  <button
                                    onClick={() => deleteMutation.mutate(m.id)}
                                    className="ml-0.5 hover:text-destructive"
                                    data-testid={`button-remove-mapping-${m.id}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                        {userMappings.length > 0 && (
                          <div>
                            <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                              <Users className="w-3.5 h-3.5" /> Users
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {userMappings.map(m => (
                                <Badge key={m.id} variant="outline" className="text-xs gap-1" data-testid={`badge-user-${m.id}`}>
                                  {getTargetName("user", m.targetId)}
                                  <button
                                    onClick={() => deleteMutation.mutate(m.id)}
                                    className="ml-0.5 hover:text-destructive"
                                    data-testid={`button-remove-mapping-${m.id}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                        {roleMappings.length === 0 && userMappings.length === 0 && (
                          <p className="text-xs text-muted-foreground italic">No access rules configured — accessible to all.</p>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>
        ))}
        {/* ── Data Analytics tab ──────────────────────────────────────────── */}
        <TabsContent value="data-analytics" className="mt-4">
          <div className="mb-5">
            <p className="text-sm text-muted-foreground">
              Control which roles and users have access to the Data Analytics features — Data Repositories (connecting and managing database sources) and Data Insights (AI-powered analytics interface).
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {[
              {
                id: "data-repositories",
                name: "Data Repositories",
                description: "Connect and manage external database sources, scan schemas, build data lakes, and configure sync schedules.",
                icon: Database,
              },
              {
                id: "data-insights",
                name: "Data Insights",
                description: "Access the AI-powered analytics prompt interface to query HR and repository data and generate insights.",
                icon: Sparkles,
              },
            ].map(resource => {
              const resourceMappings = getMappingsForResource("data-analytics", resource.id);
              const roleMappings = resourceMappings.filter(m => m.targetType === "role");
              const userMappings = resourceMappings.filter(m => m.targetType === "user");
              const ResourceIcon = resource.icon;
              return (
                <Card key={resource.id} className="relative" data-testid={`card-resource-${resource.id}`}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center">
                          <ResourceIcon className="w-4 h-4 text-primary" />
                        </div>
                        <div>
                          <CardTitle className="text-sm font-semibold">{resource.name}</CardTitle>
                          <CardDescription className="text-xs mt-0.5 line-clamp-2">{resource.description}</CardDescription>
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => { setEditResource({ id: resource.id, name: resource.name, description: resource.description }); setActiveTab("data-analytics"); setResourceTab("data-analytics"); }}
                        data-testid={`button-edit-access-${resource.id}`}
                      >
                        <Plus className="w-3.5 h-3.5 mr-1" />
                        Manage
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-3">
                    {roleMappings.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" /> Roles
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {roleMappings.map(m => (
                            <Badge key={m.id} variant="secondary" className="text-xs gap-1" data-testid={`badge-role-${m.id}`}>
                              {getTargetName("role", m.targetId)}
                              <button
                                onClick={() => deleteMutation.mutate(m.id)}
                                className="ml-0.5 hover:text-destructive"
                                data-testid={`button-remove-mapping-${m.id}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                    {userMappings.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" /> Users
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {userMappings.map(m => (
                            <Badge key={m.id} variant="outline" className="text-xs gap-1" data-testid={`badge-user-${m.id}`}>
                              {getTargetName("user", m.targetId)}
                              <button
                                onClick={() => deleteMutation.mutate(m.id)}
                                className="ml-0.5 hover:text-destructive"
                                data-testid={`button-remove-mapping-${m.id}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                    {roleMappings.length === 0 && userMappings.length === 0 && (
                      <p className="text-xs text-muted-foreground italic">No access rules configured — accessible to all.</p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* ── Custom Apps tab ───────────────────────────────────────────── */}
        <TabsContent value="custom-apps" className="mt-6">
          <CustomAppsAccess isSuperAdmin={!!isSuperAdmin} />
        </TabsContent>
      </Tabs>

      {editResource && (
        <ManageAccessDialog
          resource={editResource}
          resourceType={resourceTab}
          roles={roles}
          users={users}
          existingMappings={getMappingsForResource(resourceTab, editResource.id)}
          onClose={() => setEditResource(null)}
        />
      )}
    </div>
  );
}

// ── ManageAccessDialog (existing, unchanged) ──────────────────────────────────

function ManageAccessDialog({
  resource, resourceType, roles, users, existingMappings, onClose,
}: {
  resource: ResourceItem;
  resourceType: ResourceType;
  roles: RoleItem[];
  users: UserItem[];
  existingMappings: Mapping[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [assignTab, setAssignTab] = useState<"roles" | "users">("roles");
  const [searchQuery, setSearchQuery] = useState("");

  const existingRoleIds = new Set(existingMappings.filter(m => m.targetType === "role").map(m => m.targetId));
  const existingUserIds = new Set(existingMappings.filter(m => m.targetType === "user").map(m => m.targetId));
  const [selectedRoles, setSelectedRoles] = useState<Set<string>>(new Set(existingRoleIds));
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set(existingUserIds));

  const activeRoles = roles.filter(r => r.status === "active");
  const activeUsers = users.filter(u => u.status === "active");
  const filteredRoles = activeRoles.filter(r => r.name.toLowerCase().includes(searchQuery.toLowerCase()));
  const filteredUsers = activeUsers.filter(u =>
    u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.emailId.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      const targets: { targetType: string; targetId: string }[] = [];
      for (const roleId of selectedRoles) targets.push({ targetType: "role", targetId: roleId });
      for (const userId of selectedUsers) targets.push({ targetType: "user", targetId: userId });
      await apiRequest("POST", "/api/resource-access-mappings/bulk", {
        resourceType, resourceId: resource.id, targets,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/resource-access-mappings"] });
      toast({ title: "Access rules updated" });
      onClose();
    },
    onError: () => {
      toast({ title: "Failed to update access rules", variant: "destructive" });
    },
  });

  const toggleRole = (roleId: string) => {
    setSelectedRoles(prev => { const next = new Set(prev); if (next.has(roleId)) next.delete(roleId); else next.add(roleId); return next; });
  };
  const toggleUser = (userId: string) => {
    setSelectedUsers(prev => { const next = new Set(prev); if (next.has(userId)) next.delete(userId); else next.add(userId); return next; });
  };

  const tab = RESOURCE_TABS.find(t => t.type === resourceType);
  const ResourceIcon = tab?.icon || GitBranch;

  const hasChanges = (() => {
    if (selectedRoles.size !== existingRoleIds.size || selectedUsers.size !== existingUserIds.size) return true;
    for (const id of selectedRoles) if (!existingRoleIds.has(id)) return true;
    for (const id of selectedUsers) if (!existingUserIds.has(id)) return true;
    return false;
  })();

  return (
    <Dialog open onOpenChange={() => onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ResourceIcon className="w-5 h-5 text-primary" />
            Manage Access — {resource.name}
          </DialogTitle>
          <DialogDescription>
            Select which roles and users should have access to this {resourceType}.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={assignTab} onValueChange={v => { setAssignTab(v as "roles" | "users"); setSearchQuery(""); }}>
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="roles" data-testid="dialog-tab-roles" className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              Roles ({selectedRoles.size})
            </TabsTrigger>
            <TabsTrigger value="users" data-testid="dialog-tab-users" className="flex items-center gap-1.5">
              <Users className="w-4 h-4" />
              Users ({selectedUsers.size})
            </TabsTrigger>
          </TabsList>

          <div className="mt-3">
            <div className="relative mb-3">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder={assignTab === "roles" ? "Search roles..." : "Search users..."}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="pl-10"
                data-testid="input-search-dialog"
              />
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1 border rounded-md p-2">
              <TabsContent value="roles" className="mt-0">
                {filteredRoles.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">No roles found</p>
                ) : (
                  filteredRoles.map(role => (
                    <label key={role.id} className="flex items-center gap-3 py-2 px-3 rounded-md hover:bg-accent cursor-pointer" data-testid={`checkbox-role-${role.id}`}>
                      <Checkbox checked={selectedRoles.has(role.id)} onCheckedChange={() => toggleRole(role.id)} />
                      <div className="flex items-center gap-2 flex-1">
                        <ShieldCheck className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm font-medium">{role.name}</span>
                      </div>
                    </label>
                  ))
                )}
              </TabsContent>
              <TabsContent value="users" className="mt-0">
                {filteredUsers.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-4">No users found</p>
                ) : (
                  filteredUsers.map(user => (
                    <label key={user.id} className="flex items-center gap-3 py-2 px-3 rounded-md hover:bg-accent cursor-pointer" data-testid={`checkbox-user-${user.id}`}>
                      <Checkbox checked={selectedUsers.has(user.id)} onCheckedChange={() => toggleUser(user.id)} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{user.name}</p>
                        <p className="text-xs text-muted-foreground truncate">{user.emailId}</p>
                      </div>
                    </label>
                  ))
                )}
              </TabsContent>
            </div>
          </div>
        </Tabs>

        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose} data-testid="button-cancel-dialog">Cancel</Button>
          <Button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || !hasChanges}
            data-testid="button-save-access"
          >
            {saveMutation.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
