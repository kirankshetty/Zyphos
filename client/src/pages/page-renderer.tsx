import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { CustomPage, AiAgent, AiOrchestratorWorkflow } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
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
import { useToast } from "@/hooks/use-toast";
import {
  Loader2,
  PieChart,
  AlertCircle,
  Layout,
  FormInput,
  Table,
  Type,
  MousePointerClick,
} from "lucide-react";

const colorMap: Record<string, string> = {
  blue: "bg-blue-50 dark:bg-blue-950/30",
  green: "bg-green-50 dark:bg-green-950/30",
  amber: "bg-amber-50 dark:bg-amber-950/30",
  red: "bg-red-50 dark:bg-red-950/30",
  purple: "bg-purple-50 dark:bg-purple-950/30",
  indigo: "bg-indigo-50 dark:bg-indigo-950/30",
  emerald: "bg-emerald-50 dark:bg-emerald-950/30",
  orange: "bg-orange-50 dark:bg-orange-950/30",
  cyan: "bg-cyan-50 dark:bg-cyan-950/30",
  pink: "bg-pink-50 dark:bg-pink-950/30",
};

function SectionIcon({ type }: { type: string }) {
  switch (type) {
    case "form": return <FormInput className="h-3.5 w-3.5" />;
    case "table": return <Table className="h-3.5 w-3.5" />;
    case "cards": case "stats": return <Layout className="h-3.5 w-3.5" />;
    case "chart": return <PieChart className="h-3.5 w-3.5" />;
    case "text": return <Type className="h-3.5 w-3.5" />;
    case "actions": return <MousePointerClick className="h-3.5 w-3.5" />;
    default: return <Layout className="h-3.5 w-3.5" />;
  }
}

export default function PageRenderer({ slug }: { slug: string }) {
  const { toast } = useToast();

  const { data: pages = [], isLoading } = useQuery<CustomPage[]>({
    queryKey: ["/api/custom-pages/published"],
  });

  const page = pages.find(p => p.slug === slug);

  const executeMutation = useMutation({
    mutationFn: async ({ binding }: { binding: any }) => {
      if (binding.targetType === "agent") {
        const res = await apiRequest("POST", "/api/ai-execution-logs", {
          agentId: binding.targetId,
          status: "running",
          input: { source: "page-event", elementId: binding.elementId, eventType: binding.eventType },
        });
        return res.json();
      } else {
        const res = await apiRequest("POST", "/api/ai-execution-logs", {
          workflowId: binding.targetId,
          status: "running",
          input: { source: "page-event", elementId: binding.elementId, eventType: binding.eventType },
        });
        return res.json();
      }
    },
    onSuccess: () => {
      toast({ title: "Event triggered successfully" });
    },
    onError: () => {
      toast({ title: "Failed to trigger event", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  if (!page) {
    return (
      <div className="p-6 flex flex-col items-center justify-center min-h-[50vh]">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-lg font-semibold">Page not found</h2>
        <p className="text-sm text-muted-foreground">The page "{slug}" doesn't exist or hasn't been published yet.</p>
      </div>
    );
  }

  const content = page.content as any;
  const eventBindings = (page.eventBindings as any[]) || [];

  function handleAction(actionId: string) {
    const binding = eventBindings.find(b => b.elementId === actionId);
    if (binding) {
      executeMutation.mutate({ binding });
    } else {
      toast({ title: "No action bound to this button", description: "Configure event bindings in the page editor." });
    }
  }

  if (!content || !content.sections) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-semibold mb-2">{page.name}</h1>
        <p className="text-muted-foreground">This page has no content configured.</p>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6" data-testid={`rendered-page-${slug}`}>
      <div className="mb-4">
        <h1 className="text-2xl font-semibold" data-testid="text-rendered-page-title">{content.title || page.name}</h1>
        {content.subtitle && <p className="text-sm text-muted-foreground mt-1">{content.subtitle}</p>}
      </div>

      <div className={`space-y-4 ${content.layout === "two-column" ? "grid grid-cols-2 gap-4 space-y-0" : content.layout === "dashboard-grid" ? "grid grid-cols-2 lg:grid-cols-4 gap-4 space-y-0" : ""}`}>
        {(content.sections || []).map((section: any, idx: number) => (
          <Card key={section.id || idx} className={content.layout === "dashboard-grid" && section.type === "table" ? "col-span-full" : ""}>
            <CardContent className="p-4">
              {section.title && (
                <div className="flex items-center gap-2 mb-3">
                  <SectionIcon type={section.type} />
                  <h3 className="text-sm font-semibold">{section.title}</h3>
                </div>
              )}

              {section.type === "form" && section.fields && (
                <div className="grid grid-cols-2 gap-3">
                  {section.fields.map((field: any) => (
                    <div key={field.id} className="space-y-1">
                      <Label className="text-xs">{field.label} {field.required && <span className="text-red-500">*</span>}</Label>
                      {field.type === "textarea" ? (
                        <Textarea placeholder={field.placeholder} className="text-sm h-16" data-testid={`input-${field.id}`} />
                      ) : field.type === "select" ? (
                        <Select>
                          <SelectTrigger className="text-sm" data-testid={`select-${field.id}`}><SelectValue placeholder={field.placeholder || "Select..."} /></SelectTrigger>
                          <SelectContent>
                            {(field.options || []).map((opt: any) => (
                              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : field.type === "checkbox" ? (
                        <div className="flex items-center gap-2">
                          <input type="checkbox" className="h-4 w-4" data-testid={`checkbox-${field.id}`} />
                          <span className="text-xs text-muted-foreground">{field.placeholder}</span>
                        </div>
                      ) : (
                        <Input type={field.type || "text"} placeholder={field.placeholder} className="text-sm" data-testid={`input-${field.id}`} />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {section.type === "table" && section.fields && (
                <div className="border rounded-md overflow-hidden">
                  <div className="bg-muted/50 flex">
                    {section.fields.map((col: any) => (
                      <div key={col.id} className="flex-1 px-3 py-2 text-xs font-medium border-r last:border-r-0">{col.label}</div>
                    ))}
                  </div>
                  <div className="text-center py-8 text-sm text-muted-foreground">No data available</div>
                </div>
              )}

              {(section.type === "cards" || section.type === "stats") && section.items && (
                <div className={`grid gap-3 ${section.columns === 4 ? "grid-cols-4" : section.columns === 3 ? "grid-cols-3" : section.columns === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                  {section.items.map((item: any) => {
                    const bg = colorMap[item.color] || colorMap.blue;
                    return (
                      <div key={item.id} className={`p-3 rounded-lg border ${bg}`} data-testid={`stat-${item.id}`}>
                        <p className="text-xs text-muted-foreground">{item.title}</p>
                        <p className="text-lg font-bold mt-1">{item.value || "—"}</p>
                      </div>
                    );
                  })}
                </div>
              )}

              {section.type === "actions" && section.actions && (
                <div className="flex gap-2 flex-wrap">
                  {section.actions.map((action: any) => (
                    <Button
                      key={action.id}
                      variant={action.variant || "default"}
                      size="sm"
                      onClick={() => handleAction(action.id)}
                      disabled={executeMutation.isPending}
                      data-testid={`action-${action.id}`}
                    >
                      {executeMutation.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                      {action.label}
                    </Button>
                  ))}
                </div>
              )}

              {section.type === "chart" && (
                <div className="h-32 bg-muted/30 rounded-md flex items-center justify-center">
                  <PieChart className="h-8 w-8 text-muted-foreground/30" />
                </div>
              )}

              {section.type === "text" && (
                <p className="text-sm text-muted-foreground">{section.title || "Text content"}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
