import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { AiAgent, AiAgentModule, Integration } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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
import { useToast } from "@/hooks/use-toast";
import { Bot, Plus, MoreVertical, Pencil, Trash2, Play, Cpu, Settings, Sparkles, Loader2, CheckCircle2, FolderPlus, ChevronDown, ChevronRight, X, Cable, Search, LayoutGrid, List, ArrowUpDown, Check } from "lucide-react";
import { ModelSelector, getModelLabel } from "@/components/model-selector";
import { GenerateWithAI } from "@/components/generate-with-ai";

const DEFAULT_FORM = {
  name: "",
  description: "",
  model: "platform:standard",
  systemPrompt: "",
  temperature: "0.7",
  maxTokens: 2048,
  isActive: true,
  integrationIds: [] as string[],
};

export default function AIAgentsPage() {
  const [selectedModule, setSelectedModule] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<AiAgent | null>(null);
  const [formData, setFormData] = useState(DEFAULT_FORM);
  const [executeDialogOpen, setExecuteDialogOpen] = useState(false);
  const [executingAgent, setExecutingAgent] = useState<AiAgent | null>(null);
  const [executeInput, setExecuteInput] = useState("");
  const [executeResult, setExecuteResult] = useState<string | null>(null);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [generatePrompt, setGeneratePrompt] = useState("");
  const [generatedResult, setGeneratedResult] = useState<{ count: number; agents: AiAgent[] } | null>(null);
  const [addModuleDialogOpen, setAddModuleDialogOpen] = useState(false);
  const [newModuleName, setNewModuleName] = useState("");
  const [newModuleCategory, setNewModuleCategory] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{ type: "module" | "category"; id: string; name: string } | null>(null);
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const { data: modules = [] } = useQuery<AiAgentModule[]>({
    queryKey: ["/api/ai-agent-modules"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: allIntegrations = [] } = useQuery<Integration[]>({
    queryKey: ["/api/integrations"],
  });

  const categorizedModules = useMemo(() => {
    const map: Record<string, AiAgentModule[]> = {};
    for (const mod of modules) {
      if (!map[mod.category]) map[mod.category] = [];
      map[mod.category].push(mod);
    }
    return map;
  }, [modules]);

  const categories = useMemo(() => Object.keys(categorizedModules).sort(), [categorizedModules]);

  const effectiveModule = selectedModule || (modules.length > 0 ? modules[0].value : "");

  const { data: agents = [], isLoading } = useQuery<AiAgent[]>({
    queryKey: ["/api/ai-agents/module", effectiveModule],
    queryFn: async () => {
      if (!effectiveModule) return [];
      const res = await fetch(`/api/ai-agents/module/${effectiveModule}`);
      if (!res.ok) throw new Error("Failed to fetch agents");
      return res.json();
    },
    enabled: !!effectiveModule,
  });

  const filteredAgents = useMemo(() => {
    let result = [...agents];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(a =>
        a.name.toLowerCase().includes(q) || (a.description || "").toLowerCase().includes(q)
      );
    }
    result.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "name-desc") return b.name.localeCompare(a.name);
      if (sortBy === "active") return (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0);
      if (sortBy === "model") return a.model.localeCompare(b.model);
      return 0;
    });
    return result;
  }, [agents, searchQuery, sortBy]);

  const createModuleMutation = useMutation({
    mutationFn: async (data: { name: string; value: string; category: string; sortOrder: number }) => {
      const res = await apiRequest("POST", "/api/ai-agent-modules", data);
      return res.json();
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agent-modules"] });
      setAddModuleDialogOpen(false);
      setNewModuleName("");
      setNewModuleCategory("");
      setNewCategoryName("");
      setSelectedModule(created.value);
      toast({ title: "Module created successfully" });
    },
    onError: (err: Error) => toast({ title: err.message || "Failed to create module", variant: "destructive" }),
  });

  const deleteModuleMutation = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/ai-agent-modules/${id}`); },
    onSuccess: () => {
      const deletedMod = modules.find(m => m.id === deleteConfirmTarget?.id);
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agent-modules"] });
      setDeleteConfirmTarget(null);
      if (deletedMod && effectiveModule === deletedMod.value) {
        const remaining = modules.filter(m => m.id !== deletedMod.id);
        setSelectedModule(remaining.length > 0 ? remaining[0].value : "");
      }
      toast({ title: "Module deleted" });
    },
    onError: () => toast({ title: "Failed to delete module", variant: "destructive" }),
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: async (category: string) => { await apiRequest("DELETE", `/api/ai-agent-modules/category/${encodeURIComponent(category)}`); },
    onSuccess: () => {
      const deletedCat = deleteConfirmTarget?.id;
      const deletedValues = new Set(modules.filter(m => m.category === deletedCat).map(m => m.value));
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agent-modules"] });
      setDeleteConfirmTarget(null);
      if (deletedValues.has(effectiveModule)) {
        const remaining = modules.filter(m => !deletedValues.has(m.value));
        setSelectedModule(remaining.length > 0 ? remaining[0].value : "");
      }
      toast({ title: "Category and all its modules deleted" });
    },
    onError: () => toast({ title: "Failed to delete category", variant: "destructive" }),
  });

  function toggleCategory(category: string) {
    setCollapsedCategories(prev => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category); else next.add(category);
      return next;
    });
  }

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/ai-agents", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", effectiveModule] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents"] });
      closeDialog();
      toast({ title: "Agent created successfully" });
    },
    onError: () => toast({ title: "Failed to create agent", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/ai-agents/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", effectiveModule] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents"] });
      closeDialog();
      toast({ title: "Agent updated successfully" });
    },
    onError: () => toast({ title: "Failed to update agent", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/ai-agents/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", effectiveModule] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents"] });
      toast({ title: "Agent deleted successfully" });
    },
    onError: () => toast({ title: "Failed to delete agent", variant: "destructive" }),
  });

  const executeMutation = useMutation({
    mutationFn: async ({ id, input }: { id: string; input: any }) => {
      const res = await apiRequest("POST", `/api/ai-agents/${id}/execute`, input);
      return res.json();
    },
    onSuccess: (data) => {
      setExecuteResult(JSON.stringify(data, null, 2));
      toast({ title: "Agent executed successfully" });
    },
    onError: (err) => {
      setExecuteResult(`Error: ${err.message}`);
      toast({ title: "Agent execution failed", variant: "destructive" });
    },
  });

  const generateMutation = useMutation({
    mutationFn: async (data: { prompt: string; module: string }) => {
      const res = await apiRequest("POST", "/api/ai-agents/generate", data);
      const json = await res.json();
      if (!json.agents || json.agents.length === 0) {
        throw new Error("No agents were generated. Try rephrasing your prompt with more detail.");
      }
      return json;
    },
    onSuccess: (data) => {
      setGeneratedResult(data);
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", effectiveModule] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents"] });
      toast({ title: `${data.count} agent${data.count !== 1 ? "s" : ""} created successfully` });
    },
    onError: (err) => {
      toast({ title: err.message || "Failed to generate agents. Please try again.", variant: "destructive" });
    },
  });

  function closeDialog() {
    setDialogOpen(false);
    setEditingAgent(null);
    setFormData(DEFAULT_FORM);
  }

  function openCreateDialog() {
    setEditingAgent(null);
    setFormData(DEFAULT_FORM);
    setDialogOpen(true);
  }

  function openEditDialog(agent: AiAgent) {
    setEditingAgent(agent);
    const toolsArr: any[] = Array.isArray(agent.tools) ? agent.tools : [];
    const existingIntegrationIds = toolsArr
      .filter((t: any) => t?.type === "integration")
      .map((t: any) => t.id);
    setFormData({
      name: agent.name,
      description: agent.description || "",
      model: agent.model,
      systemPrompt: agent.systemPrompt || "",
      temperature: agent.temperature,
      maxTokens: agent.maxTokens,
      isActive: agent.isActive,
      integrationIds: existingIntegrationIds,
    });
    setDialogOpen(true);
  }

  function openExecuteDialog(agent: AiAgent) {
    setExecutingAgent(agent);
    setExecuteInput("");
    setExecuteResult(null);
    setExecuteDialogOpen(true);
  }

  function handleSubmit() {
    const integrationTools = formData.integrationIds.map(id => {
      const intg = allIntegrations.find(i => i.id === id);
      return { type: "integration", id, name: intg?.name || id };
    });
    const payload = {
      name: formData.name,
      description: formData.description || null,
      model: formData.model,
      systemPrompt: formData.systemPrompt || null,
      temperature: String(formData.temperature || "0.7"),
      maxTokens: typeof formData.maxTokens === "string" ? parseInt(formData.maxTokens, 10) || 2048 : formData.maxTokens,
      tools: integrationTools,
      isActive: formData.isActive,
      module: effectiveModule,
    };

    if (editingAgent) {
      updateMutation.mutate({ id: editingAgent.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  function handleExecute() {
    if (!executingAgent) return;
    if (!executeInput.trim()) {
      toast({ title: "Please enter a prompt", variant: "destructive" });
      return;
    }
    executeMutation.mutate({ id: executingAgent.id, input: { prompt: executeInput.trim() } });
  }

  const selectedModuleLabel = modules.find((m) => m.value === effectiveModule)?.name || effectiveModule;

  return (
    <div className="flex h-full" data-testid="page-ai-agents">
      <div className="w-64 border-r p-4 overflow-y-auto flex-shrink-0">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-muted-foreground" />
            <h2 className="font-semibold text-sm" data-testid="text-modules-heading">Modules</h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => { setAddModuleDialogOpen(true); setNewModuleName(""); setNewModuleCategory(categories[0] || ""); setNewCategoryName(""); }}
            data-testid="button-add-module"
          >
            <FolderPlus className="w-4 h-4" />
          </Button>
        </div>
        <nav className="space-y-2">
          {categories.length === 0 && (
            <p className="text-xs text-muted-foreground px-3 py-2">No modules yet. Add one to get started.</p>
          )}
          {categories.map((category) => (
            <div key={category} data-testid={`category-${category}`}>
              <div className="flex items-center justify-between group">
                <button
                  onClick={() => toggleCategory(category)}
                  className="flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider flex-1 text-left"
                  data-testid={`button-toggle-category-${category}`}
                >
                  {collapsedCategories.has(category)
                    ? <ChevronRight className="w-3.5 h-3.5" />
                    : <ChevronDown className="w-3.5 h-3.5" />
                  }
                  {category}
                  <Badge variant="secondary" className="text-[10px] ml-1 h-4 px-1">{categorizedModules[category]?.length || 0}</Badge>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => setDeleteConfirmTarget({ type: "category", id: category, name: category })}
                  data-testid={`button-delete-category-${category}`}
                >
                  <X className="w-3 h-3 text-muted-foreground" />
                </Button>
              </div>
              {!collapsedCategories.has(category) && (
                <div className="space-y-0.5 mt-0.5">
                  {(categorizedModules[category] || []).map((mod) => (
                    <div key={mod.id} className="flex items-center group/mod">
                      <button
                        data-testid={`button-module-${mod.value}`}
                        onClick={() => setSelectedModule(mod.value)}
                        className={`flex-1 text-left px-3 py-1.5 rounded-md text-sm transition-colors ${
                          effectiveModule === mod.value
                            ? "bg-primary text-primary-foreground"
                            : "hover-elevate"
                        }`}
                      >
                        {mod.name}
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 opacity-0 group-hover/mod:opacity-100 transition-opacity flex-shrink-0"
                        onClick={(e) => { e.stopPropagation(); setDeleteConfirmTarget({ type: "module", id: mod.id, name: mod.name }); }}
                        data-testid={`button-delete-module-${mod.value}`}
                      >
                        <Trash2 className="w-3 h-3 text-muted-foreground" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
      </div>

      <div className="flex-1 p-6 overflow-y-auto">
        <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-2">
            <Bot className="w-6 h-6 text-primary" />
            <h1 className="text-xl font-semibold" data-testid="text-module-title">
              {selectedModuleLabel} - AI Agents
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => { setGeneratePrompt(""); setGeneratedResult(null); setGenerateDialogOpen(true); }}
              data-testid="button-generate-agents"
            >
              <Sparkles className="w-4 h-4 mr-1" />
              Generate with AI
            </Button>
            <Button onClick={openCreateDialog} data-testid="button-create-agent">
              <Plus className="w-4 h-4 mr-1" />
              Create Agent
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2 mb-5 flex-wrap">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              placeholder="Search agents…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-ring"
              data-testid="input-search-agents"
            />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" data-testid="select-sort-agents" title="Sort">
                <ArrowUpDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {[
                { value: "name", label: "Name (A–Z)" },
                { value: "name-desc", label: "Name (Z–A)" },
                { value: "active", label: "Active first" },
                { value: "model", label: "Model" },
              ].map(opt => (
                <DropdownMenuItem key={opt.value} onClick={() => setSortBy(opt.value)} className="gap-2">
                  <Check className={`h-3.5 w-3.5 ${sortBy === opt.value ? "opacity-100" : "opacity-0"}`} />
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="flex items-center border rounded-md overflow-hidden">
            <Button
              variant={viewMode === "grid" ? "default" : "ghost"}
              size="icon"
              className="h-9 w-9 rounded-none"
              onClick={() => setViewMode("grid")}
              data-testid="button-view-grid-agents"
            >
              <LayoutGrid className="h-4 w-4" />
            </Button>
            <Button
              variant={viewMode === "list" ? "default" : "ghost"}
              size="icon"
              className="h-9 w-9 rounded-none"
              onClick={() => setViewMode("list")}
              data-testid="button-view-list-agents"
            >
              <List className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <Card key={i}>
                <CardContent className="p-4 space-y-3">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-1/2" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : agents.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center text-muted-foreground">
              <Cpu className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p data-testid="text-no-agents">No agents configured for {selectedModuleLabel}.</p>
              <p className="text-sm mt-1">Create one to get started.</p>
            </CardContent>
          </Card>
        ) : filteredAgents.length === 0 ? (
          <div className="text-center py-10 text-muted-foreground text-sm" data-testid="text-no-results-agents">
            No agents match your search.
          </div>
        ) : viewMode === "list" ? (
          <div className="space-y-2" data-testid="agents-list-view">
            {filteredAgents.map((agent) => (
              <div key={agent.id} className="flex items-center gap-3 p-3 border rounded-lg bg-card hover:bg-muted/30 transition-colors" data-testid={`card-agent-${agent.id}`}>
                <Bot className="w-5 h-5 text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate" data-testid={`text-agent-name-${agent.id}`}>{agent.name}</p>
                  {agent.description && <p className="text-xs text-muted-foreground truncate">{agent.description}</p>}
                </div>
                <Badge variant={agent.isActive ? "default" : "secondary"} className="shrink-0" data-testid={`badge-agent-status-${agent.id}`}>
                  {agent.isActive ? "Active" : "Inactive"}
                </Badge>
                <Badge variant="outline" className="shrink-0 hidden sm:inline-flex" data-testid={`badge-agent-model-${agent.id}`}>{getModelLabel(agent.model)}</Badge>
                <div className="flex items-center gap-1 shrink-0">
                  {agent.isActive && (
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => openExecuteDialog(agent)} data-testid={`button-execute-agent-${agent.id}`}>
                      <Play className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" className="h-7 w-7" data-testid={`button-agent-menu-${agent.id}`}>
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEditDialog(agent)} data-testid={`button-edit-agent-${agent.id}`}>
                        <Pencil className="h-4 w-4 mr-2" /> Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setDeletingAgentId(agent.id)} className="text-destructive" data-testid={`button-delete-agent-${agent.id}`}>
                        <Trash2 className="h-4 w-4 mr-2" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredAgents.map((agent) => (
              <Card key={agent.id} data-testid={`card-agent-${agent.id}`}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Bot className="w-5 h-5 text-primary flex-shrink-0" />
                      <h3
                        className="font-medium text-sm truncate"
                        data-testid={`text-agent-name-${agent.id}`}
                      >
                        {agent.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <Badge
                        variant={agent.isActive ? "default" : "secondary"}
                        data-testid={`badge-agent-status-${agent.id}`}
                      >
                        {agent.isActive ? "Active" : "Inactive"}
                      </Badge>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            data-testid={`button-agent-menu-${agent.id}`}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => openEditDialog(agent)}
                            data-testid={`button-edit-agent-${agent.id}`}
                          >
                            <Pencil className="w-4 h-4 mr-2" />
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => deleteMutation.mutate(agent.id)}
                            className="text-destructive"
                            data-testid={`button-delete-agent-${agent.id}`}
                          >
                            <Trash2 className="w-4 h-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {agent.description && (
                    <p
                      className="text-sm text-muted-foreground mb-2 line-clamp-2"
                      data-testid={`text-agent-desc-${agent.id}`}
                    >
                      {agent.description}
                    </p>
                  )}

                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <Badge variant="outline" data-testid={`badge-agent-model-${agent.id}`}>
                      {getModelLabel(agent.model)}
                    </Badge>
                    {(() => {
                      const tools: any[] = Array.isArray(agent.tools) ? agent.tools : [];
                      const integCount = tools.filter(t => t?.type === "integration").length;
                      return integCount > 0 ? (
                        <Badge variant="secondary" className="flex items-center gap-1 text-xs" data-testid={`badge-agent-tools-${agent.id}`}>
                          <Cable className="h-3 w-3" />
                          {integCount} tool{integCount !== 1 ? "s" : ""}
                        </Badge>
                      ) : null;
                    })()}
                  </div>

                  {agent.systemPrompt && (
                    <p
                      className="text-xs text-muted-foreground bg-muted/50 p-2 rounded-md line-clamp-3 mb-3"
                      data-testid={`text-agent-prompt-${agent.id}`}
                    >
                      {agent.systemPrompt}
                    </p>
                  )}

                  {agent.isActive && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openExecuteDialog(agent)}
                      data-testid={`button-execute-agent-${agent.id}`}
                    >
                      <Play className="w-3 h-3 mr-1" />
                      Execute
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-dialog-title">
              {editingAgent ? "Edit Agent" : "Create Agent"}
            </DialogTitle>
          </DialogHeader>
          <div key={editingAgent?.id || "create"} className="space-y-4">
            <div>
              <Label htmlFor="agent-name">Name</Label>
              <Input
                id="agent-name"
                data-testid="input-agent-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Agent name"
              />
            </div>
            <div>
              <Label htmlFor="agent-description">Description</Label>
              <Textarea
                id="agent-description"
                data-testid="input-agent-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="What does this agent do?"
              />
            </div>
            <div>
              <Label htmlFor="agent-model">Model</Label>
              <ModelSelector
                value={formData.model}
                onValueChange={(v) => setFormData({ ...formData, model: v })}
                data-testid="select-agent-model"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <Label htmlFor="agent-system-prompt">System Prompt</Label>
                <GenerateWithAI
                  type="system-prompt"
                  context={formData.name ? `Agent name: ${formData.name}. Description: ${formData.description}` : ""}
                  onGenerate={(text) => setFormData({ ...formData, systemPrompt: text })}
                />
              </div>
              <Textarea
                id="agent-system-prompt"
                data-testid="input-agent-system-prompt"
                value={formData.systemPrompt}
                onChange={(e) => setFormData({ ...formData, systemPrompt: e.target.value })}
                placeholder="System prompt for the agent"
                rows={4}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="agent-temperature">Temperature</Label>
                <Input
                  id="agent-temperature"
                  data-testid="input-agent-temperature"
                  type="number"
                  step={0.1}
                  min={0}
                  max={1}
                  value={formData.temperature}
                  onChange={(e) => setFormData({ ...formData, temperature: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="agent-max-tokens">Max Tokens</Label>
                <Input
                  id="agent-max-tokens"
                  data-testid="input-agent-max-tokens"
                  type="number"
                  value={formData.maxTokens}
                  onChange={(e) =>
                    setFormData({ ...formData, maxTokens: parseInt(e.target.value) || 0 })
                  }
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="agent-active"
                data-testid="checkbox-agent-active"
                checked={formData.isActive}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, isActive: checked === true })
                }
              />
              <Label htmlFor="agent-active">Active</Label>
            </div>

            {allIntegrations.length > 0 && (
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5">
                  <Cable className="h-3.5 w-3.5" />
                  API Integration Tools
                  <span className="text-muted-foreground text-xs font-normal">(optional)</span>
                </Label>
                <p className="text-xs text-muted-foreground -mt-1">Select integrations this agent can call as tools</p>
                <div className="border rounded-md divide-y max-h-40 overflow-y-auto" data-testid="list-agent-integrations">
                  {allIntegrations.map(intg => (
                    <label key={intg.id} className="flex items-center gap-3 px-3 py-2 hover:bg-muted/40 cursor-pointer">
                      <Checkbox
                        checked={formData.integrationIds.includes(intg.id)}
                        onCheckedChange={(checked) => {
                          setFormData(prev => ({
                            ...prev,
                            integrationIds: checked
                              ? [...prev.integrationIds, intg.id]
                              : prev.integrationIds.filter(id => id !== intg.id),
                          }));
                        }}
                        data-testid={`checkbox-integration-${intg.id}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{intg.name}</p>
                        <p className="text-xs text-muted-foreground">{intg.method} {intg.baseUrl}</p>
                      </div>
                      <Badge variant={intg.status === "active" ? "default" : "secondary"} className="text-[10px] shrink-0">
                        {intg.status}
                      </Badge>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closeDialog} data-testid="button-cancel-agent">
                Cancel
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={createMutation.isPending || updateMutation.isPending || !formData.name}
                data-testid="button-save-agent"
              >
                {createMutation.isPending || updateMutation.isPending ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={executeDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setExecuteDialogOpen(false);
            setExecutingAgent(null);
            setExecuteResult(null);
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-execute-dialog-title">
              Execute: {executingAgent?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="execute-input">Prompt</Label>
              <Textarea
                id="execute-input"
                data-testid="input-execute-prompt"
                value={executeInput}
                onChange={(e) => setExecuteInput(e.target.value)}
                placeholder="Type your request here..."
                rows={4}
              />
            </div>
            <Button
              onClick={handleExecute}
              disabled={executeMutation.isPending || !executeInput.trim()}
              data-testid="button-run-execute"
            >
              <Play className="w-4 h-4 mr-1" />
              {executeMutation.isPending ? "Running..." : "Run"}
            </Button>
            {executeResult && (
              <div>
                <Label>Response</Label>
                <div
                  className="text-sm bg-muted/50 p-4 rounded-md overflow-auto max-h-64 whitespace-pre-wrap"
                  data-testid="text-execute-result"
                >
                  {executeResult}
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={generateDialogOpen}
        onOpenChange={(open) => {
          if (!open && !generateMutation.isPending) {
            setGenerateDialogOpen(false);
            setGeneratePrompt("");
            setGeneratedResult(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-generate-dialog-title">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-purple-500" />
                Generate AI Agents for {selectedModuleLabel}
              </div>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="bg-muted/50 p-3 rounded-md text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground text-sm">Describe the agents you need</p>
              <p>Write a natural language prompt describing all the AI agents you want to create. You can describe multiple agents in a single prompt. The AI will generate complete agent configurations with names, descriptions, system prompts, and optimal settings.</p>
              <p className="italic mt-2">Example: "Build me the list of agents required for creating jobs, importing/parsing/adding a candidate, conduct applicant tracking stages (from Applied, Screened, Shortlisted, Interviewed, Selected, Offered, Rejected) with each stage providing required options to process multiple candidates, provide options to recommend candidates showing fitment type with fitment percentage, Recruitment Analytics module"</p>
            </div>
            <div>
              <Label htmlFor="generate-prompt">Your Prompt</Label>
              <Textarea
                id="generate-prompt"
                data-testid="input-generate-prompt"
                value={generatePrompt}
                onChange={(e) => setGeneratePrompt(e.target.value)}
                placeholder={`Describe the AI agents you need for the ${selectedModuleLabel} module...`}
                rows={5}
                disabled={generateMutation.isPending}
              />
            </div>
            {!generatedResult && (
              <Button
                onClick={() => generateMutation.mutate({ prompt: generatePrompt, module: effectiveModule })}
                disabled={generateMutation.isPending || !generatePrompt.trim()}
                className="w-full"
                data-testid="button-run-generate"
              >
                {generateMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Generating agents... This may take a moment
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 mr-2" />
                    Generate Agents
                  </>
                )}
              </Button>
            )}
            {generatedResult && (
              <div className="space-y-3" data-testid="generate-results">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-5 h-5" />
                  <span className="font-medium" data-testid="text-generate-count">
                    {generatedResult.count} agent{generatedResult.count !== 1 ? "s" : ""} created successfully
                  </span>
                </div>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {generatedResult.agents.map((agent, idx) => (
                    <Card key={agent.id} data-testid={`card-generated-agent-${idx}`}>
                      <CardContent className="p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <Bot className="w-4 h-4 text-primary flex-shrink-0" />
                              <span className="font-medium text-sm truncate">{agent.name}</span>
                            </div>
                            {agent.description && (
                              <p className="text-xs text-muted-foreground line-clamp-2 mb-1">{agent.description}</p>
                            )}
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className="text-[10px]">{getModelLabel(agent.model)}</Badge>
                              <Badge variant="default" className="text-[10px]">Active</Badge>
                            </div>
                          </div>
                          <div className="flex gap-1 flex-shrink-0">
                            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setGenerateDialogOpen(false); setTimeout(() => openEditDialog(agent), 200); }} data-testid={`button-edit-generated-${idx}`}>
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="icon" variant="ghost" className="h-7 w-7 text-destructive"
                              onClick={() => {
                                deleteMutation.mutate(agent.id);
                                setGeneratedResult(prev => prev ? { ...prev, count: prev.count - 1, agents: prev.agents.filter(a => a.id !== agent.id) } : null);
                              }}
                              data-testid={`button-delete-generated-${idx}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t">
                  <Button
                    variant="outline"
                    onClick={() => { setGeneratedResult(null); setGeneratePrompt(""); }}
                    data-testid="button-generate-more"
                  >
                    <Sparkles className="w-4 h-4 mr-1" />
                    Generate More
                  </Button>
                  <Button
                    onClick={() => { setGenerateDialogOpen(false); setGeneratedResult(null); setGeneratePrompt(""); }}
                    data-testid="button-close-generate"
                  >
                    Done
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={addModuleDialogOpen} onOpenChange={setAddModuleDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle data-testid="text-add-module-title">Add Module</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Module Name</Label>
              <Input
                value={newModuleName}
                onChange={(e) => setNewModuleName(e.target.value)}
                placeholder="e.g., Recruitment, Payroll"
                data-testid="input-module-name"
              />
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              {categories.length > 0 ? (
                <Select
                  value={newModuleCategory}
                  onValueChange={(val) => {
                    if (val === "__new__") {
                      setNewModuleCategory("");
                    } else {
                      setNewModuleCategory(val);
                      setNewCategoryName("");
                    }
                  }}
                >
                  <SelectTrigger data-testid="select-module-category">
                    <SelectValue placeholder="Select a category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((cat) => (
                      <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                    ))}
                    <SelectItem value="__new__">+ Create New Category</SelectItem>
                  </SelectContent>
                </Select>
              ) : null}
              {(categories.length === 0 || !newModuleCategory) && (
                <Input
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="e.g., HRMS, Finance, Operations"
                  data-testid="input-new-category"
                />
              )}
            </div>
            <Button
              className="w-full"
              disabled={!newModuleName.trim() || (!newModuleCategory && !newCategoryName.trim()) || createModuleMutation.isPending}
              onClick={() => {
                const category = newModuleCategory || newCategoryName.trim();
                const value = newModuleName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
                createModuleMutation.mutate({
                  name: newModuleName.trim(),
                  value,
                  category,
                  sortOrder: (categorizedModules[category]?.length || 0) + 1,
                });
              }}
              data-testid="button-submit-module"
            >
              {createModuleMutation.isPending ? "Creating..." : "Create Module"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteConfirmTarget} onOpenChange={(open) => !open && setDeleteConfirmTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle data-testid="text-delete-confirm-title">
              Delete {deleteConfirmTarget?.type === "category" ? "Category" : "Module"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground" data-testid="text-delete-confirm-message">
              {deleteConfirmTarget?.type === "category"
                ? `Are you sure you want to delete the "${deleteConfirmTarget?.name}" category and all its modules? This action cannot be undone.`
                : `Are you sure you want to delete the "${deleteConfirmTarget?.name}" module? This action cannot be undone.`
              }
            </p>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setDeleteConfirmTarget(null)} data-testid="button-cancel-delete">
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (deleteConfirmTarget?.type === "category") {
                    deleteCategoryMutation.mutate(deleteConfirmTarget.id);
                  } else if (deleteConfirmTarget) {
                    deleteModuleMutation.mutate(deleteConfirmTarget.id);
                  }
                }}
                disabled={deleteModuleMutation.isPending || deleteCategoryMutation.isPending}
                data-testid="button-confirm-delete"
              >
                {deleteModuleMutation.isPending || deleteCategoryMutation.isPending ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
