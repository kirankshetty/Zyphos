import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Plug, Plus, Pencil, Trash2, Play, Send, ChevronRight, ChevronLeft, ChevronDown,
  LayoutDashboard, Workflow, FlaskConical, Link2, Clock, CheckCircle2,
  XCircle, Code2, Copy, Settings, Globe, Shield, AlertCircle, Layers,
  Folder, FolderOpen, FolderPlus, FolderInput, MoreHorizontal,
  PauseCircle, PlayCircle, Sparkles, Loader2, Search, LayoutGrid, List, ArrowUpDown, Check,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Integration, IntegrationFolder } from "@shared/schema";

type SubView = "dashboard" | "create" | "tester" | "embedding";

const METHOD_COLORS: Record<string, string> = {
  GET: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  POST: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  PUT: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  PATCH: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  DELETE: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
};

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function IntegratorsPage() {
  const [view, setView] = useState<SubView>("dashboard");
  const [editingIntegration, setEditingIntegration] = useState<Integration | null>(null);
  const [testerIntegration, setTesterIntegration] = useState<Integration | null>(null);
  const [aiSeed, setAiSeed] = useState<Record<string, any> | null>(null);

  const nav = [
    { id: "dashboard" as SubView, label: "Integration Dashboard", icon: LayoutDashboard },
    { id: "create" as SubView, label: "Create Integration Flow", icon: Workflow },
    { id: "tester" as SubView, label: "API Tester", icon: FlaskConical },
    { id: "embedding" as SubView, label: "Embedding Interface", icon: Link2 },
  ];

  function handleEdit(integration: Integration) {
    setEditingIntegration(integration);
    setAiSeed(null);
    setView("create");
  }

  function handleTest(integration: Integration) {
    setTesterIntegration(integration);
    setView("tester");
  }

  function handleGenerateWithAI(seed: Record<string, any>) {
    setEditingIntegration(null);
    setAiSeed(seed);
    setView("create");
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left sub-nav */}
      <aside className="w-56 border-r bg-muted/30 flex flex-col gap-1 p-3 shrink-0">
        <div className="flex items-center gap-2 px-2 py-3 mb-1">
          <Plug className="w-5 h-5 text-primary" />
          <span className="font-semibold text-sm">Integrators</span>
        </div>
        {nav.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            data-testid={`nav-${id}`}
            onClick={() => { setView(id); if (id !== "create") { setEditingIntegration(null); setAiSeed(null); } if (id !== "tester") setTesterIntegration(null); }}
            className={`flex items-center gap-2.5 w-full text-left rounded-md px-3 py-2 text-sm transition-colors ${
              view === id
                ? "bg-primary text-primary-foreground font-medium"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            {label}
          </button>
        ))}
      </aside>

      {/* Main content */}
      <div className="flex-1 overflow-y-auto">
        {view === "dashboard" && <DashboardView onEdit={handleEdit} onTest={handleTest} onCreateNew={() => { setEditingIntegration(null); setAiSeed(null); setView("create"); }} onGenerateWithAI={handleGenerateWithAI} />}
        {view === "create" && <CreateFlowView key={aiSeed ? JSON.stringify(aiSeed).slice(0, 40) : "edit"} editing={editingIntegration} aiSeed={aiSeed} onDone={() => { setEditingIntegration(null); setAiSeed(null); setView("dashboard"); }} />}
        {view === "tester" && <ApiTesterView preloaded={testerIntegration} />}
        {view === "embedding" && <EmbeddingView />}
      </div>
    </div>
  );
}

// ─── Folder Tree Helpers ─────────────────────────────────────────────────────

type FolderNode = IntegrationFolder & { children: FolderNode[]; directCount: number; totalCount: number };

function buildFolderTree(folders: IntegrationFolder[], integrations: Integration[], parentId: string | null = null): FolderNode[] {
  return folders
    .filter(f => (f.parentId ?? null) === parentId)
    .map(f => {
      const children = buildFolderTree(folders, integrations, f.id);
      const directCount = integrations.filter(i => i.folderId === f.id).length;
      const totalCount = directCount + children.reduce((s, c) => s + c.totalCount, 0);
      return { ...f, children, directCount, totalCount };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function FolderTreeItem({
  node, selectedId, onSelect, depth, onRename, onDelete, onNewChild,
}: {
  node: FolderNode; selectedId: string | null; onSelect: (id: string) => void;
  depth: number; onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void; onNewChild: (parentId: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.name);
  const isSelected = selectedId === node.id;

  function commitRename() {
    if (draft.trim() && draft.trim() !== node.name) onRename(node.id, draft.trim());
    else setDraft(node.name);
    setEditing(false);
  }

  return (
    <div>
      <div
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        className={`group flex items-center gap-1.5 py-1 pr-1 rounded-md cursor-pointer text-xs transition-colors ${
          isSelected ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted text-foreground"
        }`}
        onClick={() => !editing && onSelect(node.id)}
        data-testid={`folder-item-${node.id}`}
      >
        {node.children.length > 0 ? (
          <button className="shrink-0" onClick={e => { e.stopPropagation(); setExpanded(x => !x); }}>
            <ChevronRight className={`w-3 h-3 transition-transform ${expanded ? "rotate-90" : ""}`} />
          </button>
        ) : <span className="w-3 shrink-0" />}
        {isSelected
          ? <FolderOpen className="w-3.5 h-3.5 shrink-0 text-primary" />
          : <Folder className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />}
        {editing ? (
          <input
            className="flex-1 bg-transparent border-b border-primary outline-none text-xs"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={e => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") { setDraft(node.name); setEditing(false); } }}
            autoFocus
            onClick={e => e.stopPropagation()}
            data-testid={`input-folder-rename-${node.id}`}
          />
        ) : (
          <span className="flex-1 truncate">{node.name}</span>
        )}
        {node.totalCount > 0 && !editing && (
          <span className="ml-1 text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full shrink-0">{node.totalCount}</span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="shrink-0 opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-muted-foreground/20"
              onClick={e => e.stopPropagation()}
              data-testid={`button-folder-menu-${node.id}`}
            >
              <MoreHorizontal className="w-3 h-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onClick={e => { e.stopPropagation(); setDraft(node.name); setEditing(true); }} data-testid={`menu-rename-${node.id}`}>
              <Pencil className="w-3.5 h-3.5 mr-2" /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={e => { e.stopPropagation(); onNewChild(node.id); }} data-testid={`menu-subfolder-${node.id}`}>
              <FolderPlus className="w-3.5 h-3.5 mr-2" /> Add Subfolder
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={e => { e.stopPropagation(); onDelete(node.id); }} data-testid={`menu-delete-folder-${node.id}`}>
              <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {expanded && node.children.map(c => (
        <FolderTreeItem key={c.id} node={c} selectedId={selectedId} onSelect={onSelect}
          depth={depth + 1} onRename={onRename} onDelete={onDelete} onNewChild={onNewChild} />
      ))}
    </div>
  );
}

// ─── Dashboard View ──────────────────────────────────────────────────────────

function DashboardView({ onEdit, onTest, onCreateNew, onGenerateWithAI }: { onEdit: (i: Integration) => void; onTest: (i: Integration) => void; onCreateNew: () => void; onGenerateWithAI: (seed: Record<string, any>) => void }) {
  const { toast } = useToast();
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null); // null = All
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [movingIntg, setMovingIntg] = useState<Integration | null>(null);
  const [newFolderParentId, setNewFolderParentId] = useState<string | null | undefined>(undefined); // undefined = not creating
  const [newFolderName, setNewFolderName] = useState("");
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [deletingFolderId, setDeletingFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");

  const { data: integrations = [], isLoading } = useQuery<Integration[]>({ queryKey: ["/api/integrations"] });
  const { data: folders = [] } = useQuery<IntegrationFolder[]>({ queryKey: ["/api/integration-folders"] });

  const folderTree = buildFolderTree(folders, integrations);
  const unfiledCount = integrations.filter(i => !i.folderId).length;

  const visibleIntegrations = selectedFolderId === null
    ? integrations
    : selectedFolderId === "__unfiled__"
    ? integrations.filter(i => !i.folderId)
    : integrations.filter(i => i.folderId === selectedFolderId);

  const selectedFolderName = selectedFolderId === null ? "All Integrations"
    : selectedFolderId === "__unfiled__" ? "Unfiled"
    : folders.find(f => f.id === selectedFolderId)?.name || "Folder";

  const filteredIntegrations = useMemo(() => {
    let result = [...visibleIntegrations];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(i =>
        i.name.toLowerCase().includes(q) ||
        (i.description || "").toLowerCase().includes(q) ||
        (i.baseUrl || "").toLowerCase().includes(q) ||
        i.method.toLowerCase().includes(q)
      );
    }
    result.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "name-desc") return b.name.localeCompare(a.name);
      if (sortBy === "method") return a.method.localeCompare(b.method);
      if (sortBy === "status") return a.status.localeCompare(b.status);
      return 0;
    });
    return result;
  }, [visibleIntegrations, searchQuery, sortBy]);

  // ── Mutations ──
  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/integrations/${id}`),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/integrations"] }); toast({ title: "Integration deleted" }); setDeletingId(null); },
    onError: (err: any) => toast({ title: "Delete failed", description: err.message, variant: "destructive" }),
  });

  const moveMutation = useMutation({
    mutationFn: ({ id, folderId }: { id: string; folderId: string | null }) =>
      apiRequest("PATCH", `/api/integrations/${id}`, { folderId }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/integrations"] }); toast({ title: "Moved to folder" }); setMovingIntg(null); },
    onError: (err: any) => toast({ title: "Move failed", description: err.message, variant: "destructive" }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest("PATCH", `/api/integrations/${id}`, { status }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations"] });
      toast({ title: vars.status === "active" ? "Integration resumed" : "Integration paused" });
    },
    onError: (err: any) => toast({ title: "Failed to update status", description: err.message, variant: "destructive" }),
  });

  const createFolderMutation = useMutation({
    mutationFn: (data: { name: string; parentId: string | null }) =>
      apiRequest("POST", "/api/integration-folders", data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/integration-folders"] }); toast({ title: "Folder created" }); setNewFolderParentId(undefined); setNewFolderName(""); },
    onError: (err: any) => toast({ title: "Failed to create folder", description: err.message, variant: "destructive" }),
  });

  const renameFolderMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      apiRequest("PATCH", `/api/integration-folders/${id}`, { name }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/integration-folders"] }); },
    onError: (err: any) => toast({ title: "Rename failed", description: err.message, variant: "destructive" }),
  });

  const deleteFolderMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/integration-folders/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integration-folders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/integrations"] });
      toast({ title: "Folder deleted" });
      if (selectedFolderId === deletingFolderId) setSelectedFolderId(null);
      setDeletingFolderId(null);
    },
    onError: (err: any) => toast({ title: "Delete failed", description: err.message, variant: "destructive" }),
  });

  function handleNewFolder(parentId: string | null = null) {
    setNewFolderParentId(parentId);
    setNewFolderName("");
  }

  function submitNewFolder() {
    if (!newFolderName.trim()) return;
    createFolderMutation.mutate({ name: newFolderName.trim(), parentId: newFolderParentId ?? null });
  }

  async function handleAIGenerate() {
    if (!aiPrompt.trim()) return;
    setAiGenerating(true);
    try {
      const res = await fetch("/api/integrations/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: aiPrompt.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Generation failed");
      setAiDialogOpen(false);
      setAiPrompt("");
      onGenerateWithAI(data);
    } catch (err: any) {
      toast({ title: "Generation failed", description: err.message, variant: "destructive" });
    } finally {
      setAiGenerating(false);
    }
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* ── Folder Tree Pane ── */}
      <aside className="w-56 border-r bg-muted/20 flex flex-col overflow-y-auto shrink-0">
        <div className="p-3 pb-2 border-b">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Folders</span>
            <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => handleNewFolder(null)} data-testid="button-new-root-folder">
              <FolderPlus className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        <div className="p-2 space-y-0.5 flex-1">
          {/* All */}
          <button
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
              selectedFolderId === null ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted text-foreground"
            }`}
            onClick={() => setSelectedFolderId(null)}
            data-testid="folder-all"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="flex-1 text-left">All Integrations</span>
            {integrations.length > 0 && (
              <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">{integrations.length}</span>
            )}
          </button>

          {/* Unfiled */}
          {unfiledCount > 0 && (
            <button
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
                selectedFolderId === "__unfiled__" ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted text-muted-foreground"
              }`}
              onClick={() => setSelectedFolderId("__unfiled__")}
              data-testid="folder-unfiled"
            >
              <Folder className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 text-left">Unfiled</span>
              <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded-full">{unfiledCount}</span>
            </button>
          )}

          {/* Folder tree */}
          {folderTree.length > 0 && <div className="border-t my-1.5" />}
          {folderTree.map(node => (
            <FolderTreeItem
              key={node.id}
              node={node}
              selectedId={selectedFolderId}
              onSelect={setSelectedFolderId}
              depth={0}
              onRename={(id, name) => renameFolderMutation.mutate({ id, name })}
              onDelete={id => setDeletingFolderId(id)}
              onNewChild={pid => handleNewFolder(pid)}
            />
          ))}

          {/* Inline new folder input */}
          {newFolderParentId !== undefined && (
            <div className="flex items-center gap-1 mt-1 pl-1">
              <Folder className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <input
                autoFocus
                value={newFolderName}
                onChange={e => setNewFolderName(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") submitNewFolder(); if (e.key === "Escape") setNewFolderParentId(undefined); }}
                onBlur={() => { if (newFolderName.trim()) submitNewFolder(); else setNewFolderParentId(undefined); }}
                placeholder="Folder name"
                className="flex-1 text-xs bg-transparent border-b border-primary outline-none py-0.5"
                data-testid="input-new-folder-name"
              />
            </div>
          )}
        </div>
      </aside>

      {/* ── Main Content Pane ── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="p-5 pb-4 border-b shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h1 className="text-xl font-semibold flex items-center gap-2" data-testid="text-page-title">
                {selectedFolderId && selectedFolderId !== "__unfiled__"
                  ? <FolderOpen className="w-5 h-5 text-primary" />
                  : <Globe className="w-5 h-5 text-primary" />}
                {selectedFolderName}
                <Badge variant="secondary" className="text-xs ml-1">{filteredIntegrations.length}</Badge>
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {selectedFolderId === null ? "All API integrations across all folders" :
                 selectedFolderId === "__unfiled__" ? "Integrations not yet assigned to a folder" :
                 "Integrations in this folder"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" data-testid="button-generate-ai" onClick={() => setAiDialogOpen(true)}>
                <Sparkles className="w-4 h-4 mr-2 text-violet-500" /> Generate with AI
              </Button>
              <Button data-testid="button-create-integration" onClick={onCreateNew}>
                <Plus className="w-4 h-4 mr-2" /> New Integration
              </Button>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                placeholder="Search integrations…"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-sm border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                data-testid="input-search-integrations"
              />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" data-testid="select-sort-integrations" title="Sort">
                  <ArrowUpDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {[
                  { value: "name", label: "Name (A–Z)" },
                  { value: "name-desc", label: "Name (Z–A)" },
                  { value: "method", label: "Method" },
                  { value: "status", label: "Status" },
                ].map(opt => (
                  <DropdownMenuItem key={opt.value} onClick={() => setSortBy(opt.value)} className="gap-2">
                    <Check className={`h-3.5 w-3.5 ${sortBy === opt.value ? "opacity-100" : "opacity-0"}`} />
                    {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex items-center border rounded-md overflow-hidden">
              <Button variant={viewMode === "list" ? "default" : "ghost"} size="icon" className="h-8 w-8 rounded-none" onClick={() => setViewMode("list")} data-testid="button-view-list-integrations">
                <List className="h-4 w-4" />
              </Button>
              <Button variant={viewMode === "grid" ? "default" : "ghost"} size="icon" className="h-8 w-8 rounded-none" onClick={() => setViewMode("grid")} data-testid="button-view-grid-integrations">
                <LayoutGrid className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {isLoading ? (
            <div className="space-y-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-14 w-full" />)}</div>
          ) : visibleIntegrations.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <Folder className="w-12 h-12 mx-auto mb-4 opacity-30" />
              <p className="text-sm">No integrations here.</p>
              <Button className="mt-4" variant="outline" onClick={onCreateNew}>
                <Plus className="w-4 h-4 mr-2" /> Create Integration
              </Button>
            </div>
          ) : filteredIntegrations.length === 0 ? (
            <div className="text-center py-10 text-muted-foreground text-sm" data-testid="text-no-results-integrations">
              No integrations match your search.
            </div>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredIntegrations.map((intg) => (
                <div key={intg.id} className="border rounded-lg p-4 bg-card hover:bg-muted/30 transition-colors" data-testid={`row-integration-${intg.id}`}>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate" data-testid={`text-name-${intg.id}`}>{intg.name}</p>
                      {intg.description && <p className="text-xs text-muted-foreground truncate">{intg.description}</p>}
                    </div>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono shrink-0 ${METHOD_COLORS[intg.method] || "bg-muted"}`}>{intg.method}</span>
                  </div>
                  <p className="text-xs font-mono text-muted-foreground truncate mb-2">{intg.baseUrl}{intg.endpoint}</p>
                  <div className="flex items-center gap-1.5 mb-3">
                    {intg.status === "active"
                      ? <Badge className="bg-emerald-600 text-white text-xs">Active</Badge>
                      : <Badge variant="secondary" className="text-xs">Inactive</Badge>}
                    <Badge variant="outline" className="capitalize text-xs">{intg.authType}</Badge>
                  </div>
                  <div className="flex items-center gap-0.5 justify-end">
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0" data-testid={`button-execute-${intg.id}`} onClick={() => onTest(intg)} title="Execute" disabled={intg.status !== "active"}><Play className="w-3.5 h-3.5" /></Button>
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0" data-testid={`button-edit-${intg.id}`} onClick={() => onEdit(intg)} title="Edit"><Pencil className="w-3.5 h-3.5" /></Button>
                    <Button size="sm" variant="ghost" className={`h-7 w-7 p-0 ${intg.status === "active" ? "text-amber-500" : "text-emerald-600"}`} data-testid={`button-pause-${intg.id}`} disabled={statusMutation.isPending} onClick={() => statusMutation.mutate({ id: intg.id, status: intg.status === "active" ? "inactive" : "active" })}>
                      {intg.status === "active" ? <PauseCircle className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive" data-testid={`button-delete-${intg.id}`} onClick={() => setDeletingId(intg.id)} title="Delete"><Trash2 className="w-3.5 h-3.5" /></Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-md border overflow-x-auto">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[200px]">Name</TableHead>
                    <TableHead className="w-[80px]">Method</TableHead>
                    <TableHead>Base URL</TableHead>
                    <TableHead className="w-[80px]">Auth</TableHead>
                    <TableHead className="w-[110px]">Folder</TableHead>
                    <TableHead className="w-[80px]">Status</TableHead>
                    <TableHead className="w-[160px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredIntegrations.map((intg) => (
                    <TableRow key={intg.id} data-testid={`row-integration-${intg.id}`}>
                      <TableCell>
                        <div>
                          <p className="font-medium" data-testid={`text-name-${intg.id}`}>{intg.name}</p>
                          {intg.description && <p className="text-xs text-muted-foreground">{intg.description}</p>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${METHOD_COLORS[intg.method] || "bg-muted"}`}>
                          {intg.method}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="text-xs font-mono text-muted-foreground truncate max-w-[160px] block">{intg.baseUrl}{intg.endpoint}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="capitalize text-xs">{intg.authType}</Badge>
                      </TableCell>
                      <TableCell>
                        {intg.folderId
                          ? <span className="flex items-center gap-1 text-xs text-muted-foreground"><Folder className="w-3 h-3 shrink-0" /><span className="truncate max-w-[80px]">{folders.find(f => f.id === intg.folderId)?.name || "—"}</span></span>
                          : <span className="text-xs text-muted-foreground/50">—</span>}
                      </TableCell>
                      <TableCell>
                        {intg.status === "active"
                          ? <Badge className="bg-emerald-600 text-white text-xs">Active</Badge>
                          : <Badge variant="secondary" className="text-xs">Inactive</Badge>}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end items-center gap-0.5">
                          <Button
                            size="sm" variant="ghost" className="h-7 w-7 p-0"
                            data-testid={`button-execute-${intg.id}`}
                            onClick={() => onTest(intg)}
                            title="Execute"
                            disabled={intg.status !== "active"}
                          >
                            <Play className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm" variant="ghost" className="h-7 w-7 p-0"
                            data-testid={`button-edit-${intg.id}`}
                            onClick={() => onEdit(intg)}
                            title="Edit"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm" variant="ghost" className={`h-7 w-7 p-0 ${intg.status === "active" ? "text-amber-500 hover:text-amber-600" : "text-emerald-600 hover:text-emerald-700"}`}
                            data-testid={`button-pause-${intg.id}`}
                            title={intg.status === "active" ? "Pause" : "Resume"}
                            disabled={statusMutation.isPending}
                            onClick={() => statusMutation.mutate({ id: intg.id, status: intg.status === "active" ? "inactive" : "active" })}
                          >
                            {intg.status === "active" ? <PauseCircle className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
                          </Button>
                          <Button
                            size="sm" variant="ghost" className="h-7 w-7 p-0"
                            data-testid={`button-move-${intg.id}`}
                            onClick={() => setMovingIntg(intg)}
                            title="Move to folder"
                          >
                            <FolderInput className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                            data-testid={`button-delete-${intg.id}`}
                            onClick={() => setDeletingId(intg.id)}
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>

      {/* ── Delete Integration Dialog ── */}
      <Dialog open={!!deletingId} onOpenChange={(o) => !o && setDeletingId(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete Integration</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This will permanently delete the integration and cannot be undone.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingId(null)}>Cancel</Button>
            <Button variant="destructive" data-testid="button-confirm-delete" onClick={() => deletingId && deleteMutation.mutate(deletingId)} disabled={deleteMutation.isPending}>
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete Folder Confirmation ── */}
      <Dialog open={!!deletingFolderId} onOpenChange={(o) => !o && setDeletingFolderId(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete Folder</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This will delete the folder. Any integrations inside will be moved to Unfiled. This cannot be undone.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingFolderId(null)}>Cancel</Button>
            <Button variant="destructive" data-testid="button-confirm-delete-folder"
              onClick={() => deletingFolderId && deleteFolderMutation.mutate(deletingFolderId)}
              disabled={deleteFolderMutation.isPending}>
              {deleteFolderMutation.isPending ? "Deleting..." : "Delete Folder"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Move to Folder Dialog ── */}
      <Dialog open={!!movingIntg} onOpenChange={(o) => !o && setMovingIntg(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Move to Folder</DialogTitle></DialogHeader>
          <p className="text-sm font-medium mb-3">{movingIntg?.name}</p>
          <div className="space-y-1 max-h-64 overflow-y-auto">
            <button
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm hover:bg-muted transition-colors ${!movingIntg?.folderId ? "bg-primary/10 text-primary" : ""}`}
              onClick={() => movingIntg && moveMutation.mutate({ id: movingIntg.id, folderId: null })}
              data-testid="move-to-unfiled"
            >
              <Folder className="w-4 h-4 text-muted-foreground" /> Unfiled (no folder)
            </button>
            {folderTree.map(node => <MoveToFolderItem key={node.id} node={node} currentFolderId={movingIntg?.folderId ?? null} onMove={fid => movingIntg && moveMutation.mutate({ id: movingIntg.id, folderId: fid })} depth={0} />)}
          </div>
          {moveMutation.isPending && <p className="text-xs text-muted-foreground text-center">Moving...</p>}
        </DialogContent>
      </Dialog>

      {/* ── Generate with AI Dialog ── */}
      <Dialog open={aiDialogOpen} onOpenChange={(o) => { if (!aiGenerating) { setAiDialogOpen(o); if (!o) setAiPrompt(""); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-violet-500" />
              Generate Integration with AI
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Describe the integration you want to create. The AI will automatically configure the endpoint, authentication, payload schema, and field mappings.
            </p>
            <div className="space-y-2">
              <Label htmlFor="ai-prompt">What would you like to integrate?</Label>
              <Textarea
                id="ai-prompt"
                data-testid="input-ai-prompt"
                placeholder="e.g. Create a Slack integration to send messages to a channel, or Connect to Stripe to create payment intents, or GitHub to create issues..."
                value={aiPrompt}
                onChange={e => setAiPrompt(e.target.value)}
                rows={4}
                disabled={aiGenerating}
                className="resize-none"
                onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handleAIGenerate(); }}
              />
              <p className="text-xs text-muted-foreground">Press Ctrl+Enter to generate</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {["Slack — Send message", "Stripe — Create payment intent", "GitHub — Create issue", "SendGrid — Send email", "Jira — Create ticket", "HubSpot — Create contact"].map(example => (
                <button
                  key={example}
                  onClick={() => setAiPrompt(example)}
                  className="px-2.5 py-1 rounded-full border text-xs hover:bg-muted transition-colors text-muted-foreground"
                  data-testid={`example-${example.replace(/\s/g, "-").toLowerCase()}`}
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAiDialogOpen(false); setAiPrompt(""); }} disabled={aiGenerating}>
              Cancel
            </Button>
            <Button
              onClick={handleAIGenerate}
              disabled={!aiPrompt.trim() || aiGenerating}
              data-testid="button-ai-generate-submit"
              className="bg-violet-600 hover:bg-violet-700 text-white"
            >
              {aiGenerating ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Generating…</>
              ) : (
                <><Sparkles className="w-4 h-4 mr-2" /> Generate Integration</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MoveToFolderItem({ node, currentFolderId, onMove, depth }: { node: FolderNode; currentFolderId: string | null; onMove: (id: string) => void; depth: number }) {
  const isActive = currentFolderId === node.id;
  return (
    <>
      <button
        style={{ paddingLeft: `${depth * 16 + 12}px` }}
        className={`w-full flex items-center gap-2 py-2 pr-3 rounded-md text-sm hover:bg-muted transition-colors ${isActive ? "bg-primary/10 text-primary" : ""}`}
        onClick={() => !isActive && onMove(node.id)}
        data-testid={`move-to-${node.id}`}
      >
        <Folder className="w-4 h-4 shrink-0 text-muted-foreground" />
        {node.name}
        {isActive && <CheckCircle2 className="w-3.5 h-3.5 ml-auto text-primary" />}
      </button>
      {node.children.map(c => <MoveToFolderItem key={c.id} node={c} currentFolderId={currentFolderId} onMove={onMove} depth={depth + 1} />)}
    </>
  );
}

// ─── Create / Edit Flow ───────────────────────────────────────────────────────

type PayloadMode = "none" | "form-data" | "raw" | "auto-parse";
type FormDataRow = { enabled: boolean; key: string; value: string; description: string };
type PayloadField = { key: string; type: string; required: boolean; defaultValue: string; description: string };
type MappingRow = { internalField: string; apiField: string; transform: string };

function CreateFlowView({ editing, aiSeed, onDone }: { editing: Integration | null; aiSeed?: Record<string, any> | null; onDone: () => void }) {
  const { toast } = useToast();
  const [step, setStep] = useState(0);

  // Seed priority: aiSeed > editing > defaults
  const seed = aiSeed;

  // Step 1 — Basic Details
  const [name, setName] = useState(seed?.name || editing?.name || "");
  const [description, setDescription] = useState(seed?.description || editing?.description || "");
  const [baseUrl, setBaseUrl] = useState(seed?.baseUrl || editing?.baseUrl || "");
  const [endpoint, setEndpoint] = useState(seed?.endpoint || editing?.endpoint || "/");
  const [method, setMethod] = useState(seed?.method || editing?.method || "GET");
  const [wizardFolderId, setWizardFolderId] = useState<string>(editing?.folderId || "__none__");

  const { data: wizardFolders = [] } = useQuery<IntegrationFolder[]>({ queryKey: ["/api/integration-folders"] });

  // Step 2 — Auth
  const _seedAuth = seed?.authConfig;
  const _editAuth = editing?.authConfig as any;
  const [authType, setAuthType] = useState(seed?.authType || editing?.authType || "none");
  const [apiKeyName, setApiKeyName] = useState(_seedAuth?.keyName || _editAuth?.keyName || "X-API-Key");
  const [apiKeyValue, setApiKeyValue] = useState(_seedAuth?.keyValue || "");
  const [apiKeyIn, setApiKeyIn] = useState(_seedAuth?.keyIn || _editAuth?.keyIn || "header");
  const [bearerToken, setBearerToken] = useState(_seedAuth?.token || "");
  const [oauthClientId, setOauthClientId] = useState(_seedAuth?.clientId || _editAuth?.clientId || "");
  const [oauthTokenUrl, setOauthTokenUrl] = useState(_seedAuth?.tokenUrl || _editAuth?.tokenUrl || "");

  // Step 1 — Query Params
  const _seedParams: FormDataRow[] = Array.isArray(seed?.queryParams) && seed.queryParams.length > 0
    ? seed.queryParams
    : [];
  const [queryParams, setQueryParams] = useState<FormDataRow[]>(
    _seedParams.length > 0 ? _seedParams
    : editing?.queryParams || [{ enabled: true, key: "", value: "", description: "" }]
  );

  // Step 2 — Custom Headers
  const _seedHeaders = seed?.headers && typeof seed.headers === "object"
    ? Object.entries(seed.headers as Record<string, string>).map(([key, value]) => ({ key, value }))
    : [];
  const [customHeaders, setCustomHeaders] = useState<{ key: string; value: string }[]>(
    _seedHeaders.length > 0 ? _seedHeaders
    : editing?.headers ? Object.entries(editing.headers as Record<string, string>).map(([key, value]) => ({ key, value })) : []
  );

  // Step 3 — Payload
  // AI seed always uses auto-parse mode with provided payloadSchema
  const _aiPayloadFields: PayloadField[] = Array.isArray(seed?.payloadSchema) && seed.payloadSchema.length > 0
    ? seed.payloadSchema.filter((f: any) => f.key && !f._mode)
    : [];

  const _savedSchema = editing?.payloadSchema as any[] | null;
  const _savedMode: PayloadMode = _aiPayloadFields.length > 0 ? "auto-parse"
    : !_savedSchema ? "none"
    : _savedSchema[0]?._mode === "raw" ? "raw"
    : _savedSchema[0]?._mode === "form-data" ? "form-data"
    : _savedSchema[0]?._mode === "auto-parse" ? "auto-parse"
    : "auto-parse";

  const [payloadMode, setPayloadMode] = useState<PayloadMode>(_savedMode);
  const [rawJson, setRawJson] = useState(
    _savedMode === "raw" ? (_savedSchema?.[0]?.json || "{\n  \n}") : "{\n  \n}"
  );
  const [formDataRows, setFormDataRows] = useState<FormDataRow[]>(
    _savedMode === "form-data"
      ? (_savedSchema?.[0]?.rows || [{ enabled: true, key: "", value: "", description: "" }])
      : [{ enabled: true, key: "", value: "", description: "" }]
  );
  const [payloadFields, setPayloadFields] = useState<PayloadField[]>(
    _aiPayloadFields.length > 0 ? _aiPayloadFields
    : _savedMode === "auto-parse" ? (_savedSchema as PayloadField[] || []) : []
  );
  const [sampleJson, setSampleJson] = useState("");
  const [parseError, setParseError] = useState("");

  // Step 4 — Mapping
  const _seedMapping: MappingRow[] = Array.isArray(seed?.mappingConfig) ? seed.mappingConfig : [];
  const [mappingRows, setMappingRows] = useState<MappingRow[]>(
    _seedMapping.length > 0 ? _seedMapping
    : (editing?.mappingConfig as MappingRow[] | null) || []
  );

  const steps = ["Basic Details", "Authentication", "Payload Config", "Mapping"];

  const saveMutation = useMutation({
    mutationFn: (data: any) => editing
      ? apiRequest("PATCH", `/api/integrations/${editing.id}`, data)
      : apiRequest("POST", "/api/integrations", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations"] });
      toast({ title: editing ? "Integration updated" : "Integration created" });
      onDone();
    },
    onError: (err: any) => toast({ title: "Save failed", description: err.message, variant: "destructive" }),
  });

  function buildAuthConfig() {
    if (authType === "api_key") return { keyName: apiKeyName, keyValue: apiKeyValue, keyIn: apiKeyIn };
    if (authType === "bearer") return { token: bearerToken };
    if (authType === "oauth2") return { clientId: oauthClientId, tokenUrl: oauthTokenUrl };
    return null;
  }

  function buildPayloadSchema() {
    if (payloadMode === "none") return null;
    if (payloadMode === "raw") return [{ _mode: "raw", json: rawJson }];
    if (payloadMode === "form-data") return [{ _mode: "form-data", rows: formDataRows.filter(r => r.key) }];
    if (payloadMode === "auto-parse") return payloadFields.length ? payloadFields : null;
    return null;
  }

  function handleSave() {
    if (!name || !baseUrl) {
      toast({ title: "Name and Base URL are required", variant: "destructive" });
      return;
    }
    const headers: Record<string, string> = {};
    customHeaders.forEach(({ key, value }) => { if (key) headers[key] = value; });
    const activeParams = queryParams.filter(p => p.key);
    saveMutation.mutate({
      name, description, baseUrl, endpoint, method,
      authType, authConfig: buildAuthConfig(),
      headers: Object.keys(headers).length ? headers : null,
      queryParams: activeParams.length ? activeParams : null,
      payloadSchema: buildPayloadSchema(),
      mappingConfig: mappingRows.length ? mappingRows : null,
      folderId: wizardFolderId === "__none__" ? null : (wizardFolderId || null),
    });
  }

  function parseSampleJson() {
    setParseError("");
    try {
      const parsed = JSON.parse(sampleJson);
      const fields = flattenJsonToFields(parsed);
      setPayloadFields(fields);
      setSampleJson("");
    } catch {
      setParseError("Invalid JSON — please check your input");
    }
  }

  function flattenJsonToFields(obj: any, prefix = ""): PayloadField[] {
    const fields: PayloadField[] = [];
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        fields.push(...flattenJsonToFields(v, key));
      } else {
        fields.push({
          key,
          type: Array.isArray(v) ? "array" : typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : "string",
          required: false,
          defaultValue: Array.isArray(v) || typeof v === "object" ? "" : String(v),
          description: "",
        });
      }
    }
    return fields;
  }

  function addPayloadField() {
    setPayloadFields(prev => [...prev, { key: "", type: "string", required: false, defaultValue: "", description: "" }]);
  }

  function updatePayloadField(i: number, field: Partial<PayloadField>) {
    setPayloadFields(prev => prev.map((f, idx) => idx === i ? { ...f, ...field } : f));
  }

  function removePayloadField(i: number) {
    setPayloadFields(prev => prev.filter((_, idx) => idx !== i));
  }

  function addFormDataRow() {
    setFormDataRows(prev => [...prev, { enabled: true, key: "", value: "", description: "" }]);
  }

  function updateFormDataRow(i: number, patch: Partial<FormDataRow>) {
    setFormDataRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  }

  function removeFormDataRow(i: number) {
    setFormDataRows(prev => prev.filter((_, idx) => idx !== i));
  }

  function addQueryParam() {
    setQueryParams(prev => [...prev, { enabled: true, key: "", value: "", description: "" }]);
  }

  function updateQueryParam(i: number, patch: Partial<FormDataRow>) {
    setQueryParams(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  }

  function removeQueryParam(i: number) {
    setQueryParams(prev => prev.filter((_, idx) => idx !== i));
  }

  function addMappingRow() {
    setMappingRows(prev => [...prev, { internalField: "", apiField: "", transform: "none" }]);
  }

  function updateMappingRow(i: number, row: Partial<MappingRow>) {
    setMappingRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...row } : r));
  }

  function removeMappingRow(i: number) {
    setMappingRows(prev => prev.filter((_, idx) => idx !== i));
  }

  function addHeader() { setCustomHeaders(prev => [...prev, { key: "", value: "" }]); }
  function updateHeader(i: number, field: Partial<{ key: string; value: string }>) {
    setCustomHeaders(prev => prev.map((h, idx) => idx === i ? { ...h, ...field } : h));
  }
  function removeHeader(i: number) { setCustomHeaders(prev => prev.filter((_, idx) => idx !== i)); }

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-semibold flex items-center gap-2" data-testid="text-page-title">
          {editing ? "Edit Integration" : "Create Integration Flow"}
          {seed && !editing && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 text-xs font-medium">
              <Sparkles className="w-3 h-3" /> AI Generated
            </span>
          )}
        </h1>
        <p className="text-sm text-muted-foreground">
          {seed && !editing ? "Review and adjust the AI-generated configuration, then save." : `Configure a new API integration in ${steps.length} steps`}
        </p>
      </div>

      {/* Step indicator */}
      <div className="flex items-center gap-2">
        {steps.map((s, i) => (
          <div key={i} className="flex items-center gap-2">
            <button
              onClick={() => setStep(i)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                step === i ? "bg-primary text-primary-foreground" :
                i < step ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" :
                "bg-muted text-muted-foreground"
              }`}
              data-testid={`step-${i}`}
            >
              {i < step ? <CheckCircle2 className="w-3 h-3" /> : <span>{i + 1}</span>}
              {s}
            </button>
            {i < steps.length - 1 && <ChevronRight className="w-4 h-4 text-muted-foreground" />}
          </div>
        ))}
      </div>

      <Card>
        <CardContent className="pt-6 space-y-5">
          {/* Step 1 */}
          {step === 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5 col-span-2">
                  <Label>Integration Name *</Label>
                  <Input data-testid="input-name" placeholder="e.g., Slack Notifications" value={name} onChange={e => setName(e.target.value)} />
                </div>
                <div className="space-y-1.5 col-span-2">
                  <Label>Description</Label>
                  <Input data-testid="input-description" placeholder="What does this integration do?" value={description} onChange={e => setDescription(e.target.value)} />
                </div>
                <div className="space-y-1.5 col-span-2">
                  <Label>Base URL *</Label>
                  <Input data-testid="input-base-url" placeholder="https://api.example.com" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Folder <span className="text-muted-foreground text-xs">(optional)</span></Label>
                  <Select value={wizardFolderId} onValueChange={setWizardFolderId}>
                    <SelectTrigger data-testid="select-folder"><SelectValue placeholder="No folder" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No folder (Unfiled)</SelectItem>
                      {wizardFolders.map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>HTTP Method</Label>
                  <Select value={method} onValueChange={setMethod}>
                    <SelectTrigger data-testid="select-method"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["GET", "POST", "PUT", "PATCH", "DELETE"].map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Endpoint Path</Label>
                  <Input data-testid="input-endpoint" placeholder="/v1/messages" value={endpoint} onChange={e => setEndpoint(e.target.value)} />
                </div>
              </div>

              {/* URL Preview */}
              {(baseUrl || endpoint) && (() => {
                const activeQP = queryParams.filter(p => p.enabled && p.key);
                const separator = (baseUrl + endpoint).includes("?") ? "&" : "?";
                const qs = activeQP.length
                  ? separator + activeQP.map(p => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value || "")}`).join("&")
                  : "";
                return (
                  <div className="flex items-center gap-2 px-3 py-2 bg-muted/50 rounded-md border font-mono text-xs overflow-x-auto">
                    <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    <span className="text-muted-foreground">{method}</span>
                    <span className="text-foreground break-all">{baseUrl}{endpoint}{qs}</span>
                  </div>
                );
              })()}

              {/* Query Params */}
              <div className="space-y-1">
                <div className="flex items-center justify-between mb-1">
                  <Label>Query Parameters</Label>
                  <Badge variant="outline" className="text-xs">
                    {queryParams.filter(p => p.enabled && p.key).length} active
                  </Badge>
                </div>
                <div className="rounded-md border overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50 border-b">
                        <th className="w-8 px-3 py-2 text-left font-medium text-muted-foreground"></th>
                        <th className="px-3 py-2 text-left font-medium text-muted-foreground">Key</th>
                        <th className="px-3 py-2 text-left font-medium text-muted-foreground">Value</th>
                        <th className="px-3 py-2 text-left font-medium text-muted-foreground">Description</th>
                        <th className="w-8"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {queryParams.map((row, i) => (
                        <tr key={i} className="border-b last:border-0 hover:bg-muted/20">
                          <td className="px-3 py-1.5">
                            <input
                              type="checkbox"
                              checked={row.enabled}
                              onChange={e => updateQueryParam(i, { enabled: e.target.checked })}
                              className="accent-primary"
                              data-testid={`checkbox-qp-enabled-${i}`}
                            />
                          </td>
                          <td className="px-2 py-1">
                            <Input
                              value={row.key}
                              onChange={e => updateQueryParam(i, { key: e.target.value })}
                              placeholder="key"
                              className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1"
                              data-testid={`input-qp-key-${i}`}
                            />
                          </td>
                          <td className="px-2 py-1">
                            <Input
                              value={row.value}
                              onChange={e => updateQueryParam(i, { value: e.target.value })}
                              placeholder="value or {{variable}}"
                              className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1"
                              data-testid={`input-qp-value-${i}`}
                            />
                          </td>
                          <td className="px-2 py-1">
                            <Input
                              value={row.description}
                              onChange={e => updateQueryParam(i, { description: e.target.value })}
                              placeholder="optional description"
                              className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1 text-muted-foreground"
                              data-testid={`input-qp-desc-${i}`}
                            />
                          </td>
                          <td className="px-1 py-1">
                            <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => removeQueryParam(i)}>
                              <Trash2 className="w-3 h-3 text-destructive" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t bg-muted/10">
                        <td className="px-3 py-1.5">
                          <input type="checkbox" disabled className="opacity-30" />
                        </td>
                        <td colSpan={3} className="px-3 py-1.5">
                          <button
                            onClick={addQueryParam}
                            className="text-xs text-muted-foreground hover:text-foreground"
                            data-testid="button-add-qp-row"
                          >
                            + Add parameter
                          </button>
                        </td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Custom headers */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Custom Headers</Label>
                  <Button size="sm" variant="outline" onClick={addHeader} data-testid="button-add-header"><Plus className="w-3 h-3 mr-1" />Add Header</Button>
                </div>
                {customHeaders.map((h, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <Input placeholder="Header key" value={h.key} onChange={e => updateHeader(i, { key: e.target.value })} data-testid={`input-header-key-${i}`} />
                    <Input placeholder="Header value" value={h.value} onChange={e => updateHeader(i, { value: e.target.value })} data-testid={`input-header-value-${i}`} />
                    <Button size="sm" variant="ghost" onClick={() => removeHeader(i)}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Step 2 */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label>Authentication Type</Label>
                <Select value={authType} onValueChange={setAuthType}>
                  <SelectTrigger data-testid="select-auth-type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    <SelectItem value="api_key">API Key</SelectItem>
                    <SelectItem value="bearer">Bearer Token</SelectItem>
                    <SelectItem value="oauth2">OAuth2 (placeholder)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {authType === "api_key" && (
                <div className="space-y-3 p-4 bg-muted/40 rounded-lg border">
                  <div className="flex items-center gap-2 mb-1">
                    <Shield className="w-4 h-4 text-primary" />
                    <span className="text-sm font-medium">API Key Configuration</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Send In</Label>
                      <Select value={apiKeyIn} onValueChange={setApiKeyIn}>
                        <SelectTrigger data-testid="select-key-in"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="header">Header</SelectItem>
                          <SelectItem value="query">Query Param</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Key Name</Label>
                      <Input data-testid="input-api-key-name" value={apiKeyName} onChange={e => setApiKeyName(e.target.value)} placeholder="X-API-Key" />
                    </div>
                    <div className="space-y-1.5 col-span-2">
                      <Label>API Key Value</Label>
                      <Input data-testid="input-api-key-value" type="password" value={apiKeyValue} onChange={e => setApiKeyValue(e.target.value)} placeholder="Enter API key (stored encrypted)" />
                      <p className="text-xs text-muted-foreground">Stored securely. Value masked in logs and UI.</p>
                    </div>
                  </div>
                </div>
              )}

              {authType === "bearer" && (
                <div className="space-y-3 p-4 bg-muted/40 rounded-lg border">
                  <div className="flex items-center gap-2 mb-1">
                    <Shield className="w-4 h-4 text-primary" />
                    <span className="text-sm font-medium">Bearer Token</span>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Token</Label>
                    <Input data-testid="input-bearer-token" type="password" value={bearerToken} onChange={e => setBearerToken(e.target.value)} placeholder="Enter bearer token" />
                    <p className="text-xs text-muted-foreground">Will be sent as <code>Authorization: Bearer &lt;token&gt;</code></p>
                  </div>
                </div>
              )}

              {authType === "oauth2" && (
                <div className="space-y-3 p-4 bg-muted/40 rounded-lg border">
                  <div className="flex items-center gap-2 mb-1">
                    <Shield className="w-4 h-4 text-primary" />
                    <span className="text-sm font-medium">OAuth2 Configuration</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Client ID</Label>
                      <Input data-testid="input-oauth-client-id" value={oauthClientId} onChange={e => setOauthClientId(e.target.value)} placeholder="Client ID" />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Token URL</Label>
                      <Input data-testid="input-oauth-token-url" value={oauthTokenUrl} onChange={e => setOauthTokenUrl(e.target.value)} placeholder="https://auth.example.com/token" />
                    </div>
                  </div>
                  <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" /> OAuth2 full flow is a placeholder — token exchange handled externally.
                  </p>
                </div>
              )}

              {authType === "none" && (
                <div className="flex items-center gap-2 p-4 bg-muted/30 rounded-lg text-sm text-muted-foreground">
                  <Settings className="w-4 h-4" /> No authentication — requests sent without credentials.
                </div>
              )}
            </div>
          )}

          {/* Step 3 */}
          {step === 2 && (
            <div className="space-y-4">
              {/* Mode selector — Postman-style radio row */}
              <div className="flex items-center gap-5 pb-2 border-b">
                {(["none", "form-data", "raw", "auto-parse"] as PayloadMode[]).map(m => (
                  <label key={m} className="flex items-center gap-1.5 cursor-pointer select-none" data-testid={`radio-payload-${m}`}>
                    <input
                      type="radio"
                      name="payloadMode"
                      value={m}
                      checked={payloadMode === m}
                      onChange={() => setPayloadMode(m)}
                      className="accent-primary"
                    />
                    <span className={`text-sm ${payloadMode === m ? "font-medium text-foreground" : "text-muted-foreground"}`}>
                      {m === "auto-parse" ? "auto-parse" : m}
                    </span>
                  </label>
                ))}
              </div>

              {/* none */}
              {payloadMode === "none" && (
                <p className="text-sm text-muted-foreground py-6 text-center">No request body will be sent.</p>
              )}

              {/* form-data */}
              {payloadMode === "form-data" && (
                <div className="space-y-1">
                  <div className="rounded-md border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-muted/50 border-b">
                          <th className="w-8 px-3 py-2 text-left font-medium text-muted-foreground"></th>
                          <th className="px-3 py-2 text-left font-medium text-muted-foreground">Key</th>
                          <th className="px-3 py-2 text-left font-medium text-muted-foreground">Value</th>
                          <th className="px-3 py-2 text-left font-medium text-muted-foreground">Description</th>
                          <th className="w-8"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {formDataRows.map((row, i) => (
                          <tr key={i} className="border-b last:border-0 hover:bg-muted/20">
                            <td className="px-3 py-1.5">
                              <input
                                type="checkbox"
                                checked={row.enabled}
                                onChange={e => updateFormDataRow(i, { enabled: e.target.checked })}
                                className="accent-primary"
                                data-testid={`checkbox-fd-enabled-${i}`}
                              />
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                value={row.key}
                                onChange={e => updateFormDataRow(i, { key: e.target.value })}
                                placeholder="Key"
                                className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1"
                                data-testid={`input-fd-key-${i}`}
                              />
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                value={row.value}
                                onChange={e => updateFormDataRow(i, { value: e.target.value })}
                                placeholder="Value"
                                className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1"
                                data-testid={`input-fd-value-${i}`}
                              />
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                value={row.description}
                                onChange={e => updateFormDataRow(i, { description: e.target.value })}
                                placeholder="Description"
                                className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1 text-muted-foreground"
                                data-testid={`input-fd-desc-${i}`}
                              />
                            </td>
                            <td className="px-1 py-1">
                              <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => removeFormDataRow(i)}>
                                <Trash2 className="w-3 h-3 text-destructive" />
                              </Button>
                            </td>
                          </tr>
                        ))}
                        {/* Empty add row */}
                        <tr className="border-t bg-muted/10">
                          <td className="px-3 py-1.5">
                            <input type="checkbox" disabled className="opacity-30" />
                          </td>
                          <td colSpan={3} className="px-3 py-1.5">
                            <button
                              onClick={addFormDataRow}
                              className="text-xs text-muted-foreground hover:text-foreground"
                              data-testid="button-add-fd-row"
                            >
                              + Add row
                            </button>
                          </td>
                          <td />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-muted-foreground flex items-center gap-1 pt-1">
                    <Code2 className="w-3 h-3" /> Use <code className="font-mono bg-muted px-1 rounded">{"{{variable}}"}</code> in values for dynamic substitution.
                  </p>
                </div>
              )}

              {/* raw — JSON editor */}
              {payloadMode === "raw" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <Code2 className="w-3 h-3" /> Use <code className="font-mono bg-muted px-1 rounded">{"{{variable}}"}</code> for dynamic values.
                    </p>
                    <Badge variant="outline" className="text-xs font-mono">JSON</Badge>
                  </div>
                  <div className="border rounded-md overflow-hidden">
                    <div className="flex bg-muted/40 border-b px-3 py-1.5 text-xs text-muted-foreground font-mono gap-4">
                      <span className="text-primary font-medium">JSON</span>
                    </div>
                    <Textarea
                      data-testid="textarea-raw-json"
                      rows={14}
                      className="font-mono text-xs resize-none border-0 rounded-none focus-visible:ring-0 p-4 leading-relaxed"
                      value={rawJson}
                      onChange={e => setRawJson(e.target.value)}
                      placeholder={'{\n  "employee_id": "{{employee_id}}",\n  "amount": 5000,\n  "currency": "INR"\n}'}
                      spellCheck={false}
                    />
                  </div>
                </div>
              )}

              {/* auto-parse */}
              {payloadMode === "auto-parse" && (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <Label>Paste Sample JSON to Auto-parse</Label>
                    <Textarea
                      data-testid="textarea-sample-json"
                      placeholder={'{\n  "employee_id": "{{employee_id}}",\n  "amount": 5000\n}'}
                      rows={5}
                      value={sampleJson}
                      onChange={e => { setSampleJson(e.target.value); setParseError(""); }}
                      className="font-mono text-xs"
                    />
                    {parseError && <p className="text-xs text-destructive">{parseError}</p>}
                    <Button size="sm" variant="outline" onClick={parseSampleJson} data-testid="button-parse-json" disabled={!sampleJson.trim()}>
                      <Layers className="w-4 h-4 mr-1" /> Auto-parse Fields
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Parsed Fields ({payloadFields.length})</Label>
                      <Button size="sm" variant="outline" onClick={addPayloadField} data-testid="button-add-field">
                        <Plus className="w-3 h-3 mr-1" /> Add Field
                      </Button>
                    </div>
                    {payloadFields.length === 0 && (
                      <p className="text-xs text-muted-foreground py-4 text-center">No fields yet — paste a sample JSON above and click Auto-parse, or add manually.</p>
                    )}
                    <div className="space-y-2">
                      {payloadFields.map((f, i) => (
                        <div key={i} className="grid grid-cols-12 gap-2 items-center p-2 border rounded-md">
                          <Input className="col-span-3 text-xs" placeholder="field.key" value={f.key} onChange={e => updatePayloadField(i, { key: e.target.value })} data-testid={`input-field-key-${i}`} />
                          <Select value={f.type} onValueChange={v => updatePayloadField(i, { type: v })}>
                            <SelectTrigger className="col-span-2 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {["string", "number", "boolean", "array", "object"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <Input className="col-span-3 text-xs" placeholder="default value" value={f.defaultValue} onChange={e => updatePayloadField(i, { defaultValue: e.target.value })} data-testid={`input-field-default-${i}`} />
                          <Input className="col-span-2 text-xs" placeholder="description" value={f.description} onChange={e => updatePayloadField(i, { description: e.target.value })} />
                          <div className="col-span-1 flex items-center gap-1">
                            <input type="checkbox" checked={f.required} onChange={e => updatePayloadField(i, { required: e.target.checked })} className="rounded" title="Required" />
                            <span className="text-xs text-muted-foreground">Req</span>
                          </div>
                          <Button size="sm" variant="ghost" className="col-span-1" onClick={() => removePayloadField(i)}>
                            <Trash2 className="w-3 h-3 text-destructive" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 4 */}
          {step === 3 && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">Map internal system fields to API payload fields. Define transformations for type coercion or formatting.</p>

              <div className="flex items-center justify-between">
                <Label>Field Mappings ({mappingRows.length})</Label>
                <Button size="sm" variant="outline" onClick={addMappingRow} data-testid="button-add-mapping">
                  <Plus className="w-3 h-3 mr-1" /> Add Mapping
                </Button>
              </div>

              {mappingRows.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">No mappings defined. Click "Add Mapping" to start.</p>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-11 gap-2 px-2 text-xs font-medium text-muted-foreground">
                    <span className="col-span-4">Internal Field</span>
                    <span className="col-span-4">API Field</span>
                    <span className="col-span-2">Transform</span>
                    <span />
                  </div>
                  {mappingRows.map((r, i) => (
                    <div key={i} className="grid grid-cols-11 gap-2 items-center p-2 border rounded-md">
                      <Input className="col-span-4 text-xs" placeholder="employee.id" value={r.internalField} onChange={e => updateMappingRow(i, { internalField: e.target.value })} data-testid={`input-map-internal-${i}`} />
                      <Input className="col-span-4 text-xs" placeholder="employee_id" value={r.apiField} onChange={e => updateMappingRow(i, { apiField: e.target.value })} data-testid={`input-map-api-${i}`} />
                      <Select value={r.transform} onValueChange={v => updateMappingRow(i, { transform: v })}>
                        <SelectTrigger className="col-span-2 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          <SelectItem value="date_iso">Date → ISO</SelectItem>
                          <SelectItem value="date_epoch">Date → Epoch</SelectItem>
                          <SelectItem value="uppercase">Uppercase</SelectItem>
                          <SelectItem value="lowercase">Lowercase</SelectItem>
                          <SelectItem value="to_string">To String</SelectItem>
                          <SelectItem value="to_number">To Number</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button size="sm" variant="ghost" onClick={() => removeMappingRow(i)}>
                        <Trash2 className="w-3 h-3 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Navigation buttons */}
      <div className="flex justify-between">
        <Button variant="outline" onClick={() => step > 0 ? setStep(s => s - 1) : onDone()} data-testid="button-back">
          <ChevronLeft className="w-4 h-4 mr-1" /> {step === 0 ? "Cancel" : "Back"}
        </Button>
        <div className="flex gap-2">
          {step < steps.length - 1 ? (
            <Button onClick={() => setStep(s => s + 1)} data-testid="button-next">
              Next <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          ) : (
            <Button onClick={handleSave} disabled={saveMutation.isPending} data-testid="button-save-integration">
              {saveMutation.isPending ? "Saving..." : editing ? "Update Integration" : "Create Integration"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function derivePayloadText(schema: any[] | null | undefined): string {
  if (!schema || schema.length === 0) return "{}";
  const first = schema[0];
  if (first?._mode === "none") return "{}";
  if (first?._mode === "raw") return first.json || "{}";
  if (first?._mode === "form-data") {
    const rows: FormDataRow[] = first.rows || [];
    const obj: Record<string, string> = {};
    rows.filter(r => r.enabled && r.key).forEach(r => { obj[r.key] = r.value; });
    return JSON.stringify(obj, null, 2);
  }
  // auto-parse: schema is array of PayloadField
  const obj: Record<string, any> = {};
  schema.forEach((f: PayloadField) => {
    if (!f.key) return;
    if (f.defaultValue) {
      obj[f.key] = f.type === "number" ? Number(f.defaultValue) || f.defaultValue
        : f.type === "boolean" ? f.defaultValue === "true"
        : f.defaultValue;
    } else {
      obj[f.key] = `{{${f.key}}}`;
    }
  });
  return Object.keys(obj).length ? JSON.stringify(obj, null, 2) : "{}";
}

// ─── API Tester ───────────────────────────────────────────────────────────────

function ApiTesterView({ preloaded }: { preloaded: Integration | null }) {
  const { toast } = useToast();
  const { data: integrations = [] } = useQuery<Integration[]>({ queryKey: ["/api/integrations"] });

  const [selectedId, setSelectedId] = useState(preloaded?.id || "");
  const [baseUrl, setBaseUrl] = useState(preloaded?.baseUrl || "");
  const [endpoint, setEndpoint] = useState(preloaded?.endpoint || "/");
  const [method, setMethod] = useState(preloaded?.method || "GET");
  const [authType, setAuthType] = useState(preloaded?.authType || "none");
  const [bearerToken, setBearerToken] = useState("");
  const [headersText, setHeadersText] = useState(preloaded?.headers ? JSON.stringify(preloaded.headers, null, 2) : "{}");
  const [payloadText, setPayloadText] = useState(() => derivePayloadText(preloaded?.payloadSchema as any[] | null));
  const [testerParams, setTesterParams] = useState<FormDataRow[]>(
    preloaded?.queryParams || [{ enabled: true, key: "", value: "", description: "" }]
  );
  const [result, setResult] = useState<any>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [activeTab, setActiveTab] = useState<"params" | "payload" | "headers" | "response">("params");

  function loadIntegration(id: string) {
    setSelectedId(id);
    const intg = integrations.find(i => i.id === id);
    if (!intg) return;
    setBaseUrl(intg.baseUrl);
    setEndpoint(intg.endpoint);
    setMethod(intg.method);
    setAuthType(intg.authType);
    setHeadersText(intg.headers ? JSON.stringify(intg.headers, null, 2) : "{}");
    setPayloadText(derivePayloadText(intg.payloadSchema as any[] | null));
    setTesterParams(intg.queryParams || [{ enabled: true, key: "", value: "", description: "" }]);
  }

  function addTesterParam() {
    setTesterParams(prev => [...prev, { enabled: true, key: "", value: "", description: "" }]);
  }

  function updateTesterParam(i: number, patch: Partial<FormDataRow>) {
    setTesterParams(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  }

  function removeTesterParam(i: number) {
    setTesterParams(prev => prev.filter((_, idx) => idx !== i));
  }

  async function runTest() {
    if (!baseUrl) return toast({ title: "Base URL is required", variant: "destructive" });
    setIsRunning(true);
    setResult(null);
    setActiveTab("response");
    try {
      let parsedPayload: any = {};
      let parsedHeaders: any = {};
      try { parsedPayload = JSON.parse(payloadText); } catch {}
      try { parsedHeaders = JSON.parse(headersText); } catch {}
      if (authType === "bearer" && bearerToken) {
        parsedHeaders["Authorization"] = `Bearer ${bearerToken}`;
      }
      const activeParams = testerParams.filter(p => p.enabled && p.key);
      const res = await apiRequest("POST", "/api/integrations/test", {
        baseUrl, endpoint, method, authType,
        // A saved integration without a typed-in token is tested with its stored credentials.
        ...(preloaded?.id && !bearerToken ? { integrationId: preloaded.id } : {}),
        headers: parsedHeaders,
        payload: parsedPayload,
        queryParams: activeParams.length ? activeParams : undefined,
      });
      const data = await res.json();
      setResult(data);
    } catch (err: any) {
      setResult({ error: err.message });
    } finally {
      setIsRunning(false);
    }
  }

  const statusColor = result?.response?.status
    ? result.response.status < 300 ? "text-emerald-600 dark:text-emerald-400"
      : result.response.status < 500 ? "text-amber-600 dark:text-amber-400"
      : "text-red-600 dark:text-red-400"
    : "text-muted-foreground";

  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-semibold" data-testid="text-page-title">API Tester</h1>
        <p className="text-sm text-muted-foreground">Test integrations with a Postman-like interface</p>
      </div>

      {/* Integration selector */}
      {integrations.length > 0 && (
        <Card>
          <CardContent className="pt-4">
            <Label className="text-xs text-muted-foreground mb-2 block">Load existing integration</Label>
            <Select value={selectedId} onValueChange={loadIntegration}>
              <SelectTrigger data-testid="select-integration"><SelectValue placeholder="Select integration..." /></SelectTrigger>
              <SelectContent>
                {integrations.map(i => (
                  <SelectItem key={i.id} value={i.id}>
                    <span className={`mr-2 text-xs font-bold font-mono px-1.5 py-0.5 rounded ${METHOD_COLORS[i.method]}`}>{i.method}</span>
                    {i.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>
      )}

      {/* Request builder */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2"><Send className="w-4 h-4" /> Request</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* URL bar */}
          <div className="flex gap-2">
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger className="w-28" data-testid="select-test-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input placeholder="https://api.example.com" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} className="flex-1" data-testid="input-test-base-url" />
            <Input placeholder="/endpoint" value={endpoint} onChange={e => setEndpoint(e.target.value)} className="w-44" data-testid="input-test-endpoint" />
            <Button onClick={runTest} disabled={isRunning} data-testid="button-send-request">
              <Play className="w-4 h-4 mr-1" /> {isRunning ? "Sending..." : "Send"}
            </Button>
          </div>

          {/* Auth quick config */}
          <div className="flex items-center gap-2">
            <Select value={authType} onValueChange={setAuthType}>
              <SelectTrigger className="w-36 text-xs" data-testid="select-test-auth"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No Auth</SelectItem>
                <SelectItem value="bearer">Bearer Token</SelectItem>
                <SelectItem value="api_key">API Key</SelectItem>
              </SelectContent>
            </Select>
            {authType === "bearer" && (
              <Input type="password" placeholder="Bearer token" value={bearerToken} onChange={e => setBearerToken(e.target.value)} className="flex-1 text-xs" data-testid="input-test-bearer" />
            )}
          </div>

          {/* Live URL preview */}
          {(() => {
            const activeQP = testerParams.filter(p => p.enabled && p.key);
            const separator = (baseUrl + endpoint).includes("?") ? "&" : "?";
            const qs = activeQP.length
              ? separator + activeQP.map(p => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value || "")}`).join("&")
              : "";
            return (baseUrl || endpoint) ? (
              <div className="flex items-center gap-2 px-3 py-2 bg-muted/50 rounded-md border font-mono text-xs overflow-x-auto">
                <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <span className="text-muted-foreground">{method}</span>
                <span className="text-foreground break-all">{baseUrl}{endpoint}{qs}</span>
                {activeQP.length > 0 && (
                  <Badge variant="secondary" className="ml-auto shrink-0 text-xs">{activeQP.length} param{activeQP.length > 1 ? "s" : ""}</Badge>
                )}
              </div>
            ) : null;
          })()}

          {/* Tabs */}
          <div className="border rounded-lg overflow-hidden">
            <div className="flex border-b bg-muted/30">
              {(["params", "payload", "headers", "response"] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-4 py-2 text-xs font-medium capitalize transition-colors ${
                    activeTab === tab ? "bg-background border-b-2 border-primary text-primary" : "text-muted-foreground hover:text-foreground"
                  }`}
                  data-testid={`tab-${tab}`}
                >
                  {tab}
                  {tab === "params" && testerParams.filter(p => p.enabled && p.key).length > 0 && (
                    <span className="ml-1 text-xs bg-primary/15 text-primary rounded-full px-1.5 py-0.5">
                      {testerParams.filter(p => p.enabled && p.key).length}
                    </span>
                  )}
                  {tab === "response" && result && (
                    <span className={`ml-1.5 text-xs font-bold ${statusColor}`}>
                      {result.response?.status || "ERR"}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="p-3">
              {activeTab === "params" && (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b">
                      <th className="w-8 px-2 py-1.5 text-left font-medium text-muted-foreground"></th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Key</th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Value</th>
                      <th className="px-2 py-1.5 text-left font-medium text-muted-foreground">Description</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {testerParams.map((row, i) => (
                      <tr key={i} className="border-b last:border-0 hover:bg-muted/10">
                        <td className="px-2 py-1">
                          <input type="checkbox" checked={row.enabled} onChange={e => updateTesterParam(i, { enabled: e.target.checked })} className="accent-primary" data-testid={`checkbox-tp-enabled-${i}`} />
                        </td>
                        <td className="px-1 py-0.5">
                          <Input value={row.key} onChange={e => updateTesterParam(i, { key: e.target.value })} placeholder="key" className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1" data-testid={`input-tp-key-${i}`} />
                        </td>
                        <td className="px-1 py-0.5">
                          <Input value={row.value} onChange={e => updateTesterParam(i, { value: e.target.value })} placeholder="value" className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1" data-testid={`input-tp-value-${i}`} />
                        </td>
                        <td className="px-1 py-0.5">
                          <Input value={row.description} onChange={e => updateTesterParam(i, { description: e.target.value })} placeholder="description" className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 px-1 text-muted-foreground" data-testid={`input-tp-desc-${i}`} />
                        </td>
                        <td className="px-1 py-0.5">
                          <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => removeTesterParam(i)}><Trash2 className="w-3 h-3 text-destructive" /></Button>
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t">
                      <td className="px-2 py-1.5"><input type="checkbox" disabled className="opacity-30" /></td>
                      <td colSpan={3} className="px-2 py-1.5">
                        <button onClick={addTesterParam} className="text-xs text-muted-foreground hover:text-foreground" data-testid="button-add-tp-row">+ Add parameter</button>
                      </td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              )}
              {activeTab === "payload" && (
                <Textarea
                  data-testid="textarea-payload"
                  rows={10}
                  className="font-mono text-xs resize-none border-0 p-0 focus-visible:ring-0"
                  value={payloadText}
                  onChange={e => setPayloadText(e.target.value)}
                  placeholder={"{\n  \"key\": \"value\"\n}"}
                  disabled={["GET", "HEAD"].includes(method)}
                />
              )}
              {activeTab === "headers" && (
                <Textarea
                  data-testid="textarea-headers"
                  rows={10}
                  className="font-mono text-xs resize-none border-0 p-0 focus-visible:ring-0"
                  value={headersText}
                  onChange={e => setHeadersText(e.target.value)}
                  placeholder={"{\n  \"Content-Type\": \"application/json\"\n}"}
                />
              )}
              {activeTab === "response" && (
                <div className="space-y-3">
                  {isRunning && (
                    <div className="flex items-center gap-2 text-muted-foreground text-sm py-4">
                      <div className="w-4 h-4 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
                      Sending request...
                    </div>
                  )}
                  {!isRunning && !result && (
                    <p className="text-xs text-muted-foreground py-4 text-center">Press Send to see the response</p>
                  )}
                  {result && !isRunning && (
                    <div className="space-y-3">
                      {/* Status row */}
                      <div className="flex items-center gap-4 text-xs">
                        <div className="flex items-center gap-1.5">
                          {result.response?.status && result.response.status < 400
                            ? <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                            : <XCircle className="w-4 h-4 text-red-500" />}
                          <span className={`font-bold text-sm ${statusColor}`}>{result.response?.status || "Error"}</span>
                        </div>
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Clock className="w-3 h-3" /> {result.execution_time_ms}ms
                        </span>
                        <button
                          onClick={() => { navigator.clipboard.writeText(JSON.stringify(result, null, 2)); toast({ title: "Copied to clipboard" }); }}
                          className="ml-auto flex items-center gap-1 text-muted-foreground hover:text-foreground"
                          data-testid="button-copy-response"
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </button>
                      </div>
                      {result.response?.error && (
                        <div className="flex items-start gap-2 p-2 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          {result.response.error}
                        </div>
                      )}
                      <pre className="text-xs bg-muted/40 rounded p-3 overflow-x-auto max-h-64 overflow-y-auto font-mono" data-testid="pre-response">
                        {JSON.stringify(result.response?.body ?? result, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ─── Embedding Interface ──────────────────────────────────────────────────────

type TriggerType = "form_submit" | "field_change";
type EmbedField = { internalField: string; apiField: string };

function EmbeddingView() {
  const { toast } = useToast();
  const { data: integrations = [] } = useQuery<Integration[]>({ queryKey: ["/api/integrations"] });

  const [selectedId, setSelectedId] = useState("");
  const [trigger, setTrigger] = useState<TriggerType>("form_submit");
  const [triggerField, setTriggerField] = useState("");
  const [embedFields, setEmbedFields] = useState<EmbedField[]>([{ internalField: "", apiField: "" }]);
  const [generated, setGenerated] = useState("");

  const selected = integrations.find(i => i.id === selectedId);

  function addEmbedField() { setEmbedFields(prev => [...prev, { internalField: "", apiField: "" }]); }
  function updateEmbedField(i: number, f: Partial<EmbedField>) { setEmbedFields(prev => prev.map((r, idx) => idx === i ? { ...r, ...f } : r)); }
  function removeEmbedField(i: number) { setEmbedFields(prev => prev.filter((_, idx) => idx !== i)); }

  function generateSnippet() {
    if (!selected) return;
    const mapping = Object.fromEntries(embedFields.filter(f => f.internalField && f.apiField).map(f => [f.internalField, f.apiField]));
    const snippet = JSON.stringify({
      integrationId: selected.id,
      integrationName: selected.name,
      trigger: { type: trigger, field: trigger === "field_change" ? triggerField : undefined },
      fieldMapping: mapping,
      endpoint: `${selected.baseUrl}${selected.endpoint}`,
      method: selected.method,
    }, null, 2);
    setGenerated(snippet);
    toast({ title: "Embed configuration generated" });
  }

  return (
    <div className="p-6 space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-semibold" data-testid="text-page-title">Embedding Interface</h1>
        <p className="text-sm text-muted-foreground">Embed integrations into forms, fields, and workflows</p>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Configure Embed</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>Select Integration</Label>
            <Select value={selectedId} onValueChange={setSelectedId}>
              <SelectTrigger data-testid="select-embed-integration"><SelectValue placeholder="Choose an integration..." /></SelectTrigger>
              <SelectContent>
                {integrations.map(i => (
                  <SelectItem key={i.id} value={i.id}>
                    <span className={`mr-2 text-xs font-bold font-mono px-1.5 py-0.5 rounded ${METHOD_COLORS[i.method]}`}>{i.method}</span>
                    {i.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selected && (
            <div className="p-3 bg-muted/40 rounded-lg text-xs space-y-1">
              <p><span className="text-muted-foreground">URL:</span> <code className="font-mono">{selected.baseUrl}{selected.endpoint}</code></p>
              <p><span className="text-muted-foreground">Auth:</span> <Badge variant="outline" className="text-xs capitalize">{selected.authType}</Badge></p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Trigger</Label>
            <Select value={trigger} onValueChange={v => setTrigger(v as TriggerType)}>
              <SelectTrigger data-testid="select-embed-trigger"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="form_submit">Form Submit</SelectItem>
                <SelectItem value="field_change">Field Change</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {trigger === "field_change" && (
            <div className="space-y-1.5">
              <Label>Trigger Field Name</Label>
              <Input placeholder="e.g., employee_id" value={triggerField} onChange={e => setTriggerField(e.target.value)} data-testid="input-trigger-field" />
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Field Mapping</Label>
              <Button size="sm" variant="outline" onClick={addEmbedField} data-testid="button-add-embed-field">
                <Plus className="w-3 h-3 mr-1" /> Add
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground px-1 mb-1">
              <span>Form Field</span>
              <span>API Field</span>
            </div>
            {embedFields.map((f, i) => (
              <div key={i} className="flex gap-2 items-center">
                <Input placeholder="form.fieldName" value={f.internalField} onChange={e => updateEmbedField(i, { internalField: e.target.value })} className="text-xs" data-testid={`input-embed-internal-${i}`} />
                <Input placeholder="api_field" value={f.apiField} onChange={e => updateEmbedField(i, { apiField: e.target.value })} className="text-xs" data-testid={`input-embed-api-${i}`} />
                <Button size="sm" variant="ghost" onClick={() => removeEmbedField(i)}><Trash2 className="w-3 h-3 text-destructive" /></Button>
              </div>
            ))}
          </div>

          <Button onClick={generateSnippet} disabled={!selectedId} className="w-full" data-testid="button-generate-embed">
            <Code2 className="w-4 h-4 mr-2" /> Generate Embed Config
          </Button>
        </CardContent>
      </Card>

      {generated && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Generated Configuration</CardTitle>
              <Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(generated); toast({ title: "Copied!" }); }} data-testid="button-copy-embed">
                <Copy className="w-4 h-4 mr-1" /> Copy
              </Button>
            </div>
            <CardDescription>Use this config to embed the integration in your forms or workflows</CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="text-xs bg-muted/40 rounded p-4 overflow-x-auto font-mono" data-testid="pre-embed-config">{generated}</pre>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
