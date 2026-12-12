import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import PageRenderer from "@/pages/page-renderer";
import { AppFrame, useAppAccess } from "@/components/app-frame";
import type { CustomPage } from "@shared/schema";

type PreviewPage = CustomPage & { key: string };

// Full-screen render of one page of an App Studio checkpoint, without the Zyphos sidebar.
// Loaded inside the studio's preview frame:
//   /app-preview/<appId>?checkpoint=<n | wip>&page=<key>&params=<json>
// It tells the studio (its parent window) which page is showing and about script errors.
export default function AppPreviewPage({ id }: { id: string }) {
  const params = new URLSearchParams(useSearch());
  const [, setLocation] = useLocation();
  const checkpoint = params.get("checkpoint");
  const pageKey = params.get("page");
  const viewAs = params.get("as");
  const access = useAppAccess(id, "draft", viewAs);
  let pageParams: Record<string, string> = {};
  try { pageParams = JSON.parse(params.get("params") || "{}"); } catch { /* ignore */ }

  const { data, isLoading, error } = useQuery<{ checkpoint: number | "wip"; pages: PreviewPage[] }>({
    queryKey: [`/api/app-studio/apps/${id}/preview${checkpoint ? `?checkpoint=${checkpoint}` : ""}`],
    staleTime: 0,
  });

  const tellStudio = (msg: object) => {
    if (window.parent !== window) window.parent.postMessage({ source: "zyphos-preview", ...msg }, window.location.origin);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }
  if (error || !data) {
    return <div className="p-8 text-sm text-destructive">Could not load the preview: {(error as Error)?.message ?? "unknown error"}</div>;
  }
  const page = data.pages.find((p) => p.key === pageKey) ?? data.pages[0];
  if (!page) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-8 text-center text-sm text-muted-foreground" data-testid="text-preview-empty">
        This app has no pages yet. Ask Claude in the chat to build one.
      </div>
    );
  }
  const html = page.content as any;
  if (html?.kind === "html" && viewAs && access.data && !access.data.full && !access.data.pages.includes(page.key)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-8 text-center text-sm text-muted-foreground" data-testid="text-preview-no-access">
        The role "{access.data.roles.map((r) => r.name).join(", ") || viewAs}" can't open the {page.name} page.
      </div>
    );
  }
  if (html?.kind === "html") {
    return (
      <div className="h-screen w-full" data-testid="app-preview">
        <AppFrame
          key={`${data.checkpoint}-${page.key}-${params.get("params") ?? ""}`}
          appId={id}
          env="draft"
          viewAs={viewAs}
          document={html.document}
          params={pageParams}
          title={page.name}
          onNavigate={(key, p) => {
            const qs = new URLSearchParams();
            if (checkpoint) qs.set("checkpoint", checkpoint);
            qs.set("page", key);
            if (Object.keys(p).length) qs.set("params", JSON.stringify(p));
            if (viewAs) qs.set("as", viewAs);
            setLocation(`/app-preview/${id}?${qs}`);
            tellStudio({ type: "page", page: key });
          }}
          onError={(message) => tellStudio({ type: "error", page: page.key, pageName: page.name, message })}
        />
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-background" data-testid="app-preview">
      <PageRenderer key={`${data.checkpoint}-${page.key}`} slug={page.slug} previewPage={page} />
    </div>
  );
}
