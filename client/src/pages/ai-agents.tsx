import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { AiAgent } from "@shared/schema";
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
import { Bot, Plus, MoreVertical, Pencil, Trash2, Play, Cpu, Settings, Sparkles, Loader2, CheckCircle2 } from "lucide-react";

const MODULES = [
  { value: "recruitment", label: "Recruitment" },
  { value: "onboarding", label: "Onboarding" },
  { value: "employee-lifecycle", label: "Employee Life Cycle Management" },
  { value: "payroll", label: "Payroll" },
  { value: "leave", label: "Leave" },
  { value: "attendance", label: "Attendance" },
  { value: "expenses-claims", label: "Expenses/Claims" },
  { value: "flexi-benefits", label: "Flexi-benefit Module" },
  { value: "timesheeting", label: "Timesheeting" },
  { value: "performance", label: "Performance Management" },
  { value: "asset-module", label: "Asset Module" },
  { value: "learning-management", label: "Learning Management" },
];

const DEFAULT_FORM = {
  name: "",
  description: "",
  model: "gpt-4o-mini",
  systemPrompt: "",
  temperature: "0.7",
  maxTokens: 2048,
  isActive: true,
};

export default function AIAgentsPage() {
  const [selectedModule, setSelectedModule] = useState("recruitment");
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
  const { toast } = useToast();

  const { data: agents = [], isLoading } = useQuery<AiAgent[]>({
    queryKey: ["/api/ai-agents/module", selectedModule],
    queryFn: async () => {
      const res = await fetch(`/api/ai-agents/module/${selectedModule}`);
      if (!res.ok) throw new Error("Failed to fetch agents");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/ai-agents", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", selectedModule] });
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
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", selectedModule] });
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
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", selectedModule] });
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
      queryClient.invalidateQueries({ queryKey: ["/api/ai-agents/module", selectedModule] });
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
    setFormData({
      name: agent.name,
      description: agent.description || "",
      model: agent.model,
      systemPrompt: agent.systemPrompt || "",
      temperature: agent.temperature,
      maxTokens: agent.maxTokens,
      isActive: agent.isActive,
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
    const payload = {
      name: formData.name,
      description: formData.description || null,
      model: formData.model,
      systemPrompt: formData.systemPrompt || null,
      temperature: String(formData.temperature || "0.7"),
      maxTokens: typeof formData.maxTokens === "string" ? parseInt(formData.maxTokens, 10) || 2048 : formData.maxTokens,
      tools: [],
      isActive: formData.isActive,
      module: selectedModule,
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

  const selectedModuleLabel = MODULES.find((m) => m.value === selectedModule)?.label || "";

  return (
    <div className="flex h-full" data-testid="page-ai-agents">
      <div className="w-64 border-r p-4 overflow-y-auto flex-shrink-0">
        <div className="flex items-center gap-2 mb-4">
          <Settings className="w-5 h-5 text-muted-foreground" />
          <h2 className="font-semibold text-sm" data-testid="text-modules-heading">Modules</h2>
        </div>
        <nav className="space-y-1">
          {MODULES.map((mod) => (
            <button
              key={mod.value}
              data-testid={`button-module-${mod.value}`}
              onClick={() => setSelectedModule(mod.value)}
              className={`w-full text-left px-3 py-2 rounded-md text-sm transition-colors ${
                selectedModule === mod.value
                  ? "bg-primary text-primary-foreground"
                  : "hover-elevate"
              }`}
            >
              {mod.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="flex-1 p-6 overflow-y-auto">
        <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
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
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {agents.map((agent) => (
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
                      {agent.model}
                    </Badge>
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
              <Select
                value={formData.model}
                onValueChange={(v) => setFormData({ ...formData, model: v })}
              >
                <SelectTrigger data-testid="select-agent-model">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gpt-4o-mini">gpt-4o-mini</SelectItem>
                  <SelectItem value="gpt-4o">gpt-4o</SelectItem>
                  <SelectItem value="gpt-4">gpt-4</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="agent-system-prompt">System Prompt</Label>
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
                onClick={() => generateMutation.mutate({ prompt: generatePrompt, module: selectedModule })}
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
                              <Badge variant="outline" className="text-[10px]">{agent.model}</Badge>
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
    </div>
  );
}
