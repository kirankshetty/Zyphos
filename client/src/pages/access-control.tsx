import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  GitBranch, Bot, FileText, LayoutGrid, Users, ShieldCheck, Plus, Trash2, Search,
} from "lucide-react";
import { Input } from "@/components/ui/input";

type ResourceType = "orchestrator" | "agent" | "page" | "section";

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
  return useQuery<ResourceItem[]>({
    queryKey: [endpointMap[resourceType]],
  });
}

export default function AccessControlPage() {
  const [activeTab, setActiveTab] = useState<ResourceType>("orchestrator");
  const [editResource, setEditResource] = useState<ResourceItem | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const { toast } = useToast();

  const { data: mappings = [], isLoading: mappingsLoading } = useQuery<Mapping[]>({
    queryKey: ["/api/resource-access-mappings"],
  });

  const { data: roles = [] } = useQuery<RoleItem[]>({
    queryKey: ["/api/roles"],
  });

  const { data: users = [] } = useQuery<UserItem[]>({
    queryKey: ["/api/platform-users"],
  });

  const resourceQuery = useResourceData(activeTab);
  const resources: ResourceItem[] = (resourceQuery.data || []).map((r: any) => ({
    id: r.id,
    name: r.name || r.title || r.slug || "Unnamed",
    description: r.description,
  }));

  const filteredResources = resources.filter(r =>
    r.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const getMappingsForResource = (resourceType: string, resourceId: string) =>
    mappings.filter(m => m.resourceType === resourceType && m.resourceId === resourceId);

  const getTargetName = (targetType: string, targetId: string): string => {
    if (targetType === "role") {
      return roles.find(r => r.id === targetId)?.name || "Unknown Role";
    }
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

  const getResourceIcon = (type: ResourceType) => {
    const tab = RESOURCE_TABS.find(t => t.type === type);
    return tab ? tab.icon : GitBranch;
  };

  const Icon = getResourceIcon(activeTab);

  return (
    <div className="p-6 space-y-6" data-testid="access-control-page">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="text-page-title">Access Control</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Manage who can access Orchestrators, AI Agents, Pages and Sections by mapping them to roles or individual users.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={v => { setActiveTab(v as ResourceType); setSearchQuery(""); }}>
        <TabsList className="grid grid-cols-4 w-full max-w-xl">
          {RESOURCE_TABS.map(tab => (
            <TabsTrigger key={tab.type} value={tab.type} data-testid={`tab-${tab.type}`} className="flex items-center gap-1.5">
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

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
                {[1, 2, 3].map(i => (
                  <Skeleton key={i} className="h-48 rounded-lg" />
                ))}
              </div>
            ) : filteredResources.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center text-muted-foreground">
                  <Icon className="w-10 h-10 mx-auto mb-3 opacity-40" />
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
                            onClick={() => setEditResource(resource)}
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
      </Tabs>

      {editResource && (
        <ManageAccessDialog
          resource={editResource}
          resourceType={activeTab}
          roles={roles}
          users={users}
          existingMappings={getMappingsForResource(activeTab, editResource.id)}
          onClose={() => setEditResource(null)}
        />
      )}
    </div>
  );
}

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
      for (const roleId of selectedRoles) {
        targets.push({ targetType: "role", targetId: roleId });
      }
      for (const userId of selectedUsers) {
        targets.push({ targetType: "user", targetId: userId });
      }
      await apiRequest("POST", "/api/resource-access-mappings/bulk", {
        resourceType,
        resourceId: resource.id,
        targets,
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
    setSelectedRoles(prev => {
      const next = new Set(prev);
      if (next.has(roleId)) next.delete(roleId);
      else next.add(roleId);
      return next;
    });
  };

  const toggleUser = (userId: string) => {
    setSelectedUsers(prev => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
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
                    <label
                      key={role.id}
                      className="flex items-center gap-3 py-2 px-3 rounded-md hover:bg-accent cursor-pointer"
                      data-testid={`checkbox-role-${role.id}`}
                    >
                      <Checkbox
                        checked={selectedRoles.has(role.id)}
                        onCheckedChange={() => toggleRole(role.id)}
                      />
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
                    <label
                      key={user.id}
                      className="flex items-center gap-3 py-2 px-3 rounded-md hover:bg-accent cursor-pointer"
                      data-testid={`checkbox-user-${user.id}`}
                    >
                      <Checkbox
                        checked={selectedUsers.has(user.id)}
                        onCheckedChange={() => toggleUser(user.id)}
                      />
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
          <Button variant="outline" onClick={onClose} data-testid="button-cancel-dialog">
            Cancel
          </Button>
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
