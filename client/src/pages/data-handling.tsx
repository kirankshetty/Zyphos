import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Shield, Lock, Eye, Server, Database, Ban,
  CheckCircle2, AlertTriangle, FileText
} from "lucide-react";

type DataStatement = {
  statement: {
    title: string;
    version: string;
    lastUpdated: string;
    principles: string[];
    dataProcessing: Record<string, string>;
    prohibitedActions: string[];
  };
};

export default function DataHandlingPage() {
  const { data, isLoading } = useQuery<DataStatement>({
    queryKey: ["/api/data-handling-statement"],
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i}><CardContent className="pt-5"><Skeleton className="h-24" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { statement } = data;

  const processingIcons: Record<string, any> = {
    analytics: Server,
    logging: Eye,
    storage: Database,
    aiIntegration: Shield,
    fileHandling: FileText,
  };

  const processingLabels: Record<string, string> = {
    analytics: "Analytics Processing",
    logging: "Logging Policy",
    storage: "Data Storage",
    aiIntegration: "AI Integration",
    fileHandling: "File Handling",
  };

  return (
    <div className="p-6 space-y-6 max-w-4xl" data-testid="data-handling-page">
      <div>
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center">
            <Shield className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight" data-testid="text-data-handling-title">{statement.title}</h1>
            <div className="flex items-center gap-2 mt-0.5">
              <Badge variant="secondary">v{statement.version}</Badge>
              <span className="text-xs text-muted-foreground">Updated {statement.lastUpdated}</span>
            </div>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-primary" />
            <h3 className="font-semibold text-sm">Core Principles</h3>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Our commitment to data security and privacy in the AgentHR platform.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {statement.principles.map((principle, i) => (
            <div key={i} className="flex items-start gap-3 p-3 rounded-md bg-muted/30" data-testid={`principle-${i}`}>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
              <p className="text-sm leading-relaxed">{principle}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-primary" />
            <h3 className="font-semibold text-sm">Data Processing Methods</h3>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {Object.entries(statement.dataProcessing).map(([key, value]) => {
            const Icon = processingIcons[key] || Server;
            return (
              <div key={key} className="flex items-start gap-3 p-3 rounded-md bg-muted/30" data-testid={`processing-${key}`}>
                <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <Icon className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium">{processingLabels[key] || key}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{value}</p>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Ban className="w-4 h-4 text-destructive" />
            <h3 className="font-semibold text-sm">Prohibited Actions</h3>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            The following actions are strictly prohibited on this platform.
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          {statement.prohibitedActions.map((action, i) => (
            <div key={i} className="flex items-start gap-3 p-3 rounded-md bg-destructive/5" data-testid={`prohibited-${i}`}>
              <AlertTriangle className="w-4 h-4 text-destructive flex-shrink-0 mt-0.5" />
              <p className="text-sm">{action}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="p-4 rounded-md bg-muted/50 text-center">
        <p className="text-xs text-muted-foreground leading-relaxed">
          This statement reflects our current data handling practices. For questions about data privacy
          and security, please contact the system administrator.
        </p>
      </div>
    </div>
  );
}
