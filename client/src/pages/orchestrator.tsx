import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import type { AiOrchestratorWorkflow, AiAgent } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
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
import {
  GitBranch,
  Plus,
  MoreVertical,
  Pencil,
  Trash2,
  Play,
  ArrowDown,
  Settings,
  Globe,
  Pause,
  Bell,
  BellOff,
} from "lucide-react";

interface WorkflowStep {
  name: string;
  agentId: string;
  action: string;
  input: string;
  stopOnError: boolean;
}

type WorkflowSubscription = {
  id: string;
  workflowId: string;
  companyId: string;
  subscribedAt: string;
};

function getPublishBadge(status: string) {
  switch (status) {
    case "published":
      return <Badge className="bg-emerald-600 dark:bg-emerald-500">Published</Badge>;
    case "paused":
      return <Badge variant="secondary" className="text-amber-600 dark:text-amber-400">Paused</Badge>;
    default:
      return <Badge variant="outline">Draft</Badge>;
  }
}

export default function OrchestratorPage() {
  const { user } = useAuth();
  const isPlatformUser = !!(user as any)?._isPlatformUser;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingWorkflow, setEditingWorkflow] =
    useState<AiOrchestratorWorkflow | null>(null);
  const [executeDialogOpen, setExecuteDialogOpen] = useState(false);
  const [executingWorkflowId, setExecutingWorkflowId] = useState<string | null>(
    null,
  );
  const [executeResult, setExecuteResult] = useState<string | null>(null);
  const [resultsDialogOpen, setResultsDialogOpen] = useState(false);

  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formTriggerType, setFormTriggerType] = useState("manual");
  const [formIsActive, setFormIsActive] = useState(true);
  const [formSteps, setFormSteps] = useState<WorkflowStep[]>([]);

  const { toast } = useToast();

  const { data: workflows = [], isLoading } = useQuery<
    AiOrchestratorWorkflow[]
  >({
    queryKey: [isPlatformUser ? "/api/ai-workflows/published" : "/api/ai-workflows"],
  });

  const { data: agents = [] } = useQuery<AiAgent[]>({
    queryKey: ["/api/ai-agents"],
  });

  const { data: mySubscriptions = [] } = useQuery<WorkflowSubscription[]>({
    queryKey: ["/api/workflow-subscriptions/my"],
    enabled: isPlatformUser,
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/ai-workflows", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      setDialogOpen(false);
      resetForm();
      toast({ title: "Workflow created successfully" });
    },
    onError: () =>
      toast({ title: "Failed to create workflow", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/ai-workflows/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      setDialogOpen(false);
      setEditingWorkflow(null);
      resetForm();
      toast({ title: "Workflow updated successfully" });
    },
    onError: () =>
      toast({ title: "Failed to update workflow", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/ai-workflows/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      toast({ title: "Workflow deleted successfully" });
    },
    onError: () =>
      toast({ title: "Failed to delete workflow", variant: "destructive" }),
  });

  const publishMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/publish`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows/published"] });
      toast({ title: "Workflow published" });
    },
    onError: () =>
      toast({ title: "Failed to publish workflow", variant: "destructive" }),
  });

  const pauseMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/pause`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows/published"] });
      toast({ title: "Workflow paused" });
    },
    onError: () =>
      toast({ title: "Failed to pause workflow", variant: "destructive" }),
  });

  const subscribeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/subscribe`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflow-subscriptions/my"] });
      toast({ title: "Subscribed to workflow" });
    },
    onError: (err: Error) =>
      toast({ title: err.message || "Failed to subscribe", variant: "destructive" }),
  });

  const unsubscribeMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/ai-workflows/${id}/subscribe`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/workflow-subscriptions/my"] });
      toast({ title: "Unsubscribed from workflow" });
    },
    onError: () =>
      toast({ title: "Failed to unsubscribe", variant: "destructive" }),
  });

  const copyMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/ai-workflows/${id}/copy`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows/published"] });
      toast({ title: "Workflow copied as local copy" });
    },
    onError: (err: Error) =>
      toast({ title: err.message || "Failed to copy workflow", variant: "destructive" }),
  });

  const executeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest(
        "POST",
        `/api/ai-workflows/${id}/execute`,
        {},
      );
      return res.json();
    },
    onSuccess: (data) => {
      setExecuteResult(JSON.stringify(data, null, 2));
      setExecuteDialogOpen(false);
      setResultsDialogOpen(true);
      queryClient.invalidateQueries({ queryKey: ["/api/ai-workflows"] });
      toast({ title: "Workflow executed successfully" });
    },
    onError: () =>
      toast({ title: "Failed to execute workflow", variant: "destructive" }),
  });

  function resetForm() {
    setFormName("");
    setFormDescription("");
    setFormTriggerType("manual");
    setFormIsActive(true);
    setFormSteps([]);
  }

  function openCreateDialog() {
    setEditingWorkflow(null);
    resetForm();
    setDialogOpen(true);
  }

  function openEditDialog(workflow: AiOrchestratorWorkflow) {
    setEditingWorkflow(workflow);
    setFormName(workflow.name);
    setFormDescription(workflow.description || "");
    setFormTriggerType(workflow.triggerType);
    setFormIsActive(workflow.isActive);
    const steps = (workflow.steps as any[]) || [];
    setFormSteps(
      steps.map((s: any) => ({
        name: s.name || "",
        agentId: s.agentId || "",
        action: s.action || "",
        input: typeof s.input === "object" && s.input?.prompt ? s.input.prompt : (typeof s.input === "string" ? s.input : ""),
        stopOnError: s.stopOnError || false,
      })),
    );
    setDialogOpen(true);
  }

  function handleSubmit() {
    const parsedSteps = formSteps.map((step) => ({
      name: step.name,
      agentId: step.agentId,
      action: step.action,
      input: step.input.trim() ? { prompt: step.input.trim() } : {},
      stopOnError: step.stopOnError,
    }));

    const payload = {
      name: formName,
      description: formDescription,
      triggerType: formTriggerType,
      isActive: formIsActive,
      steps: parsedSteps,
    };

    if (editingWorkflow) {
      updateMutation.mutate({ id: editingWorkflow.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  function addStep() {
    setFormSteps([
      ...formSteps,
      { name: "", agentId: "", action: "", input: "{}", stopOnError: false },
    ]);
  }

  function removeStep(index: number) {
    setFormSteps(formSteps.filter((_, i) => i !== index));
  }

  function updateStep(index: number, field: keyof WorkflowStep, value: any) {
    const updated = [...formSteps];
    (updated[index] as any)[field] = value;
    setFormSteps(updated);
  }

  function getAgentName(agentId: string) {
    const agent = agents.find((a) => a.id === agentId);
    return agent?.name || agentId;
  }

  function isSubscribed(workflowId: string) {
    return mySubscriptions.some((s) => s.workflowId === workflowId);
  }

  if (isLoading) {
    return (
      <div className="p-6 space-y-4" data-testid="loading-orchestrator">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid="orchestrator-page">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <GitBranch className="h-6 w-6 text-muted-foreground" />
          <h1 className="text-2xl font-semibold" data-testid="text-page-title">
            Orchestrator
          </h1>
          {isPlatformUser && (
            <Badge variant="outline" className="ml-2">Subscription View</Badge>
          )}
        </div>
        {!isPlatformUser && (
          <Button onClick={openCreateDialog} data-testid="button-create-workflow">
            <Plus className="h-4 w-4 mr-2" />
            Create Workflow
          </Button>
        )}
      </div>

      {workflows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Settings className="h-12 w-12 text-muted-foreground mb-4" />
            <p
              className="text-muted-foreground"
              data-testid="text-empty-state"
            >
              {isPlatformUser
                ? "No published workflows available for subscription."
                : "No workflows yet. Create one to get started."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {workflows.map((workflow) => {
            const steps = (workflow.steps as any[]) || [];
            const subscribed = isPlatformUser && isSubscribed(workflow.id);
            return (
              <Card
                key={workflow.id}
                data-testid={`card-workflow-${workflow.id}`}
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3
                          className="font-medium truncate"
                          data-testid={`text-workflow-name-${workflow.id}`}
                        >
                          {workflow.name.replace(" (Local Copy)", "")}
                        </h3>
                        {workflow.name.includes("(Local Copy)") && (
                          <Badge variant="outline" className="text-xs shrink-0 border-blue-500 text-blue-600" data-testid={`badge-local-copy-${workflow.id}`}>
                            Local Copy
                          </Badge>
                        )}
                      </div>
                      {workflow.description && (
                        <p
                          className="text-sm text-muted-foreground mt-1 line-clamp-2"
                          data-testid={`text-workflow-desc-${workflow.id}`}
                        >
                          {workflow.description}
                        </p>
                      )}
                    </div>
                    {!isPlatformUser && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            data-testid={`button-workflow-menu-${workflow.id}`}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => openEditDialog(workflow)}
                            data-testid={`button-edit-workflow-${workflow.id}`}
                          >
                            <Pencil className="h-4 w-4 mr-2" />
                            Edit
                          </DropdownMenuItem>
                          {workflow.publishStatus !== "published" && (
                            <DropdownMenuItem
                              onClick={() => publishMutation.mutate(workflow.id)}
                              data-testid={`button-publish-workflow-${workflow.id}`}
                            >
                              <Globe className="h-4 w-4 mr-2" />
                              Publish
                            </DropdownMenuItem>
                          )}
                          {workflow.publishStatus === "published" && (
                            <DropdownMenuItem
                              onClick={() => pauseMutation.mutate(workflow.id)}
                              data-testid={`button-pause-workflow-${workflow.id}`}
                            >
                              <Pause className="h-4 w-4 mr-2" />
                              Pause
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onClick={() => deleteMutation.mutate(workflow.id)}
                            className="text-destructive"
                            data-testid={`button-delete-workflow-${workflow.id}`}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant={workflow.isActive ? "default" : "secondary"}
                      data-testid={`badge-workflow-status-${workflow.id}`}
                    >
                      {workflow.isActive ? "Active" : "Inactive"}
                    </Badge>
                    <Badge
                      variant="outline"
                      data-testid={`badge-workflow-trigger-${workflow.id}`}
                    >
                      {workflow.triggerType}
                    </Badge>
                    <Badge
                      variant="outline"
                      data-testid={`badge-workflow-steps-${workflow.id}`}
                    >
                      {steps.length} step{steps.length !== 1 ? "s" : ""}
                    </Badge>
                    <span data-testid={`badge-workflow-publish-${workflow.id}`}>
                      {getPublishBadge(workflow.publishStatus)}
                    </span>
                  </div>

                  {steps.length > 0 && (
                    <div
                      className="space-y-1 pt-2"
                      data-testid={`pipeline-${workflow.id}`}
                    >
                      {steps.map((step: any, idx: number) => (
                        <div key={idx} className="flex flex-col items-center">
                          <div className="flex items-center gap-2 w-full rounded-md border p-2 text-xs">
                            <GitBranch className="h-3 w-3 text-muted-foreground shrink-0" />
                            <span className="truncate font-medium">
                              {step.name || `Step ${idx + 1}`}
                            </span>
                            <span className="text-muted-foreground truncate">
                              {getAgentName(step.agentId)}
                            </span>
                          </div>
                          {idx < steps.length - 1 && (
                            <ArrowDown className="h-3 w-3 text-muted-foreground my-0.5" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2 mt-2">
                    {isPlatformUser ? (
                      workflow.name.includes("(Local Copy)") ? (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={() => openEditDialog(workflow)}
                            data-testid={`button-edit-local-${workflow.id}`}
                          >
                            <Pencil className="h-4 w-4 mr-2" />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteMutation.mutate(workflow.id)}
                            disabled={deleteMutation.isPending}
                            data-testid={`button-delete-local-${workflow.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      ) : (
                        <>
                          {subscribed ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="flex-1"
                              onClick={() => unsubscribeMutation.mutate(workflow.id)}
                              disabled={unsubscribeMutation.isPending}
                              data-testid={`button-unsubscribe-workflow-${workflow.id}`}
                            >
                              <BellOff className="h-4 w-4 mr-2" />
                              {unsubscribeMutation.isPending ? "Unsubscribing..." : "Unsubscribe"}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              className="flex-1"
                              onClick={() => subscribeMutation.mutate(workflow.id)}
                              disabled={subscribeMutation.isPending}
                              data-testid={`button-subscribe-workflow-${workflow.id}`}
                            >
                              <Bell className="h-4 w-4 mr-2" />
                              {subscribeMutation.isPending ? "Subscribing..." : "Subscribe"}
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => copyMutation.mutate(workflow.id)}
                            disabled={copyMutation.isPending}
                            data-testid={`button-copy-workflow-${workflow.id}`}
                          >
                            {copyMutation.isPending ? "Copying..." : "Copy"}
                          </Button>
                        </>
                      )
                    ) : (
                      workflow.isActive && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={() => {
                            setExecutingWorkflowId(workflow.id);
                            setExecuteDialogOpen(true);
                          }}
                          data-testid={`button-execute-workflow-${workflow.id}`}
                        >
                          <Play className="h-4 w-4 mr-2" />
                          Execute
                        </Button>
                      )
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setEditingWorkflow(null);
            resetForm();
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-dialog-title">
              {editingWorkflow ? "Edit Workflow" : "Create Workflow"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="wf-name">Name</Label>
              <Input
                id="wf-name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Workflow name"
                data-testid="input-workflow-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wf-desc">Description</Label>
              <Textarea
                id="wf-desc"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Describe what this workflow does"
                data-testid="input-workflow-description"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wf-trigger">Trigger Type</Label>
              <Select
                value={formTriggerType}
                onValueChange={setFormTriggerType}
              >
                <SelectTrigger data-testid="select-trigger-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">Manual</SelectItem>
                  <SelectItem value="scheduled">Scheduled</SelectItem>
                  <SelectItem value="event-driven">Event-driven</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="wf-active"
                checked={formIsActive}
                onCheckedChange={(checked) =>
                  setFormIsActive(checked as boolean)
                }
                data-testid="checkbox-workflow-active"
              />
              <Label htmlFor="wf-active">Active</Label>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-base font-medium">Steps</Label>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={addStep}
                  data-testid="button-add-step"
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add Step
                </Button>
              </div>

              {formSteps.map((step, idx) => (
                <Card key={idx} data-testid={`card-step-${idx}`}>
                  <CardContent className="p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-muted-foreground">
                        Step {idx + 1}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => removeStep(idx)}
                        data-testid={`button-remove-step-${idx}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label>Name</Label>
                        <Input
                          value={step.name}
                          onChange={(e) =>
                            updateStep(idx, "name", e.target.value)
                          }
                          placeholder="Step name"
                          data-testid={`input-step-name-${idx}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Agent</Label>
                        <Select
                          value={step.agentId}
                          onValueChange={(val) =>
                            updateStep(idx, "agentId", val)
                          }
                        >
                          <SelectTrigger
                            data-testid={`select-step-agent-${idx}`}
                          >
                            <SelectValue placeholder="Select agent" />
                          </SelectTrigger>
                          <SelectContent>
                            {agents.map((agent) => (
                              <SelectItem key={agent.id} value={agent.id}>
                                {agent.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label>Action</Label>
                      <Input
                        value={step.action}
                        onChange={(e) =>
                          updateStep(idx, "action", e.target.value)
                        }
                        placeholder="Action to perform"
                        data-testid={`input-step-action-${idx}`}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Prompt</Label>
                      <Textarea
                        value={step.input}
                        onChange={(e) =>
                          updateStep(idx, "input", e.target.value)
                        }
                        placeholder="Describe what this step should do..."
                        className="text-sm"
                        data-testid={`input-step-prompt-${idx}`}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={step.stopOnError}
                        onCheckedChange={(checked) =>
                          updateStep(idx, "stopOnError", checked as boolean)
                        }
                        data-testid={`checkbox-step-stop-on-error-${idx}`}
                      />
                      <Label className="text-sm">Stop on error</Label>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Button
              onClick={handleSubmit}
              disabled={
                !formName ||
                createMutation.isPending ||
                updateMutation.isPending
              }
              className="w-full"
              data-testid="button-submit-workflow"
            >
              {createMutation.isPending || updateMutation.isPending
                ? "Saving..."
                : editingWorkflow
                  ? "Update Workflow"
                  : "Create Workflow"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={executeDialogOpen} onOpenChange={setExecuteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle data-testid="text-execute-dialog-title">
              Execute Workflow
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to execute this workflow?
          </p>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setExecuteDialogOpen(false)}
              data-testid="button-cancel-execute"
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (executingWorkflowId)
                  executeMutation.mutate(executingWorkflowId);
              }}
              disabled={executeMutation.isPending}
              data-testid="button-confirm-execute"
            >
              <Play className="h-4 w-4 mr-2" />
              {executeMutation.isPending ? "Executing..." : "Execute"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={resultsDialogOpen} onOpenChange={setResultsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle data-testid="text-results-dialog-title">
              Execution Results
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4" data-testid="text-execution-result">
            {(() => {
              try {
                const parsed = JSON.parse(executeResult || "{}");
                const stepResults = parsed.results || [];
                return stepResults.map((r: any, idx: number) => (
                  <div key={idx} className="border rounded-lg p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="font-medium text-sm">{r.step}</h4>
                      <Badge variant={r.status === "completed" ? "default" : r.status === "failed" ? "destructive" : "secondary"}>
                        {r.status}
                      </Badge>
                    </div>
                    {r.durationMs && (
                      <p className="text-xs text-muted-foreground">{(r.durationMs / 1000).toFixed(1)}s</p>
                    )}
                    {r.output && (
                      <div className="bg-muted/50 p-3 rounded-md overflow-auto max-h-60">
                        <pre className="text-xs whitespace-pre-wrap">
                          {typeof r.output === "object" && r.output.response
                            ? r.output.response
                            : JSON.stringify(r.output, null, 2)}
                        </pre>
                      </div>
                    )}
                    {r.error && (
                      <p className="text-xs text-destructive">{r.error}</p>
                    )}
                    {r.reason && (
                      <p className="text-xs text-muted-foreground">{r.reason}</p>
                    )}
                  </div>
                ));
              } catch {
                return (
                  <pre className="text-xs font-mono bg-muted p-3 rounded-md overflow-auto max-h-96">
                    {executeResult}
                  </pre>
                );
              }
            })()}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
