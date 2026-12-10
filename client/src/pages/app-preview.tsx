import { useQuery } from "@tanstack/react-query";
import { useSearch } from "wouter";
import PageRenderer from "@/pages/page-renderer";
import type { CustomPage } from "@shared/schema";

type PreviewPage = CustomPage & { key: string };

// Full-screen render of one page of an App Studio checkpoint, without the app's
// sidebar. Loaded inside the studio's preview frame: /app-preview/<appId>?checkpoint=<n>&page=<key>
export default function AppPreviewPage({ id }: { id: string }) {
  const params = new URLSearchParams(useSearch());
  const checkpoint = params.get("checkpoint");
  const pageKey = params.get("page");

  const { data, isLoading, error } = useQuery<{ checkpoint: number; pages: PreviewPage[] }>({
    queryKey: [`/api/app-studio/apps/${id}/preview${checkpoint ? `?checkpoint=${checkpoint}` : ""}`],
  });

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
  return (
    <div className="min-h-screen bg-background" data-testid="app-preview">
      <PageRenderer key={`${data.checkpoint}-${page.key}`} slug={page.slug} previewPage={page} />
    </div>
  );
}
