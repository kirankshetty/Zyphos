import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { PageSection } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Folder,
  Plus,
  MoreVertical,
  Pencil,
  Trash2,
  GripVertical,
  LayoutGrid,
  FileText,
  Search,
  List,
  ArrowUpDown,
  Check,
} from "lucide-react";

const ICON_OPTIONS = [
  "Folder", "LayoutGrid", "FileText", "Users", "BarChart3", "ClipboardList",
  "Settings", "Activity", "Calendar", "DollarSign", "Shield", "Briefcase",
  "Heart", "Star", "Layers", "Package", "Globe", "Zap", "BookOpen", "Target",
];

export default function PageSectionsPage() {
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<PageSection | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const [formName, setFormName] = useState("");
  const [formSlug, setFormSlug] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formIcon, setFormIcon] = useState("Folder");
  const [formSortOrder, setFormSortOrder] = useState("0");
  const [formStatus, setFormStatus] = useState("active");
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const [pageSearchQuery, setPageSearchQuery] = useState("");

  const { data: sections = [], isLoading } = useQuery<PageSection[]>({
    queryKey: ["/api/page-sections"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const { data: pages = [] } = useQuery<any[]>({
    queryKey: ["/api/custom-pages"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const filteredSections = useMemo(() => {
    let result = [...sections];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(s =>
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        (s.description || "").toLowerCase().includes(q)
      );
    }
    result.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "name-desc") return b.name.localeCompare(a.name);
      if (sortBy === "order") return (a.sortOrder || 0) - (b.sortOrder || 0);
      if (sortBy === "status") return a.status.localeCompare(b.status);
      return 0;
    });
    return result;
  }, [sections, searchQuery, sortBy]);

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/page-sections", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/page-sections"] });
      toast({ title: "Section created" });
      closeDialog();
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const res = await apiRequest("PATCH", `/api/page-sections/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/page-sections"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      toast({ title: "Section updated" });
      closeDialog();
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const assignPagesMutation = useMutation({
    mutationFn: async ({ sectionId, pageIds }: { sectionId: string; pageIds: string[] }) => {
      const res = await apiRequest("POST", `/api/page-sections/${sectionId}/assign-pages`, { pageIds });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/page-sections/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/page-sections"] });
      queryClient.invalidateQueries({ queryKey: ["/api/custom-pages/published"] });
      toast({ title: "Section deleted" });
      setDeleteConfirmId(null);
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  function openCreate() {
    setEditingSection(null);
    setFormName("");
    setFormSlug("");
    setFormDescription("");
    setFormIcon("Folder");
    setFormSortOrder("0");
    setFormStatus("active");
    setSelectedPageIds([]);
    setPageSearchQuery("");
    setDialogOpen(true);
  }

  function openEdit(section: PageSection) {
    setEditingSection(section);
    setFormName(section.name);
    setFormSlug(section.slug);
    setFormDescription(section.description || "");
    setFormIcon(section.icon || "Folder");
    setFormSortOrder(String(section.sortOrder));
    setFormStatus(section.status);
    setSelectedPageIds(pages.filter((p: any) => p.sectionId === section.id).map((p: any) => p.id));
    setPageSearchQuery("");
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditingSection(null);
  }

  function generateSlug(name: string) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function handleNameChange(name: string) {
    setFormName(name);
    if (!editingSection) {
      setFormSlug(generateSlug(name));
    }
  }

  async function handleSubmit() {
    if (!formName.trim() || !formSlug.trim()) {
      toast({ title: "Name and slug are required", variant: "destructive" });
      return;
    }
    const data = {
      name: formName.trim(),
      slug: formSlug.trim(),
      description: formDescription.trim() || null,
      icon: formIcon,
      sortOrder: parseInt(formSortOrder) || 0,
      status: formStatus,
    };
    if (editingSection) {
      updateMutation.mutate({ id: editingSection.id, data }, {
        onSuccess: () => {
          assignPagesMutation.mutate({ sectionId: editingSection.id, pageIds: selectedPageIds });
        },
      });
    } else {
      createMutation.mutate(data, {
        onSuccess: (newSection: any) => {
          if (selectedPageIds.length > 0) {
            assignPagesMutation.mutate({ sectionId: newSection.id, pageIds: selectedPageIds });
          }
        },
      });
    }
  }

  function togglePageSelection(pageId: string) {
    setSelectedPageIds(prev =>
      prev.includes(pageId) ? prev.filter(id => id !== pageId) : [...prev, pageId]
    );
  }

  const availablePages = pages.filter((p: any) => {
    const matchesSearch = !pageSearchQuery || p.name.toLowerCase().includes(pageSearchQuery.toLowerCase());
    return matchesSearch;
  });

  function getPageCount(sectionId: string) {
    return pages.filter((p: any) => p.sectionId === sectionId).length;
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="text-page-title">
            <LayoutGrid className="w-6 h-6" />
            Sections
          </h1>
          <p className="text-muted-foreground mt-1">Organise your published pages into sidebar sections</p>
        </div>
        <Button onClick={openCreate} data-testid="button-create-section">
          <Plus className="w-4 h-4 mr-2" />
          Create Section
        </Button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            placeholder="Search sections…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-ring"
            data-testid="input-search-sections"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" data-testid="select-sort-sections" title="Sort">
              <ArrowUpDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {[
              { value: "name", label: "Name (A–Z)" },
              { value: "name-desc", label: "Name (Z–A)" },
              { value: "order", label: "Sort order" },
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
          <Button variant={viewMode === "grid" ? "default" : "ghost"} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode("grid")} data-testid="button-view-grid-sections">
            <LayoutGrid className="h-4 w-4" />
          </Button>
          <Button variant={viewMode === "list" ? "default" : "ghost"} size="icon" className="h-9 w-9 rounded-none" onClick={() => setViewMode("list")} data-testid="button-view-list-sections">
            <List className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map(i => (
            <Card key={i}><CardContent className="p-5"><Skeleton className="h-20" /></CardContent></Card>
          ))}
        </div>
      ) : sections.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <Folder className="w-12 h-12 mx-auto text-muted-foreground/40 mb-3" />
            <h3 className="font-semibold text-lg mb-1">No sections yet</h3>
            <p className="text-muted-foreground text-sm mb-4">
              Create sections to organise your custom pages in the sidebar
            </p>
            <Button onClick={openCreate} data-testid="button-create-section-empty">
              <Plus className="w-4 h-4 mr-2" />
              Create First Section
            </Button>
          </CardContent>
        </Card>
      ) : filteredSections.length === 0 ? (
        <div className="text-center py-10 text-muted-foreground text-sm" data-testid="text-no-results-sections">
          No sections match your search.
        </div>
      ) : viewMode === "list" ? (
        <div className="space-y-2" data-testid="sections-list-view">
          {filteredSections.map((section) => {
            const pageCount = getPageCount(section.id);
            return (
              <div key={section.id} className="flex items-center gap-3 p-3 border rounded-lg bg-card hover:bg-muted/30 transition-colors" data-testid={`card-section-${section.id}`}>
                <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                  <Folder className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm truncate" data-testid={`text-section-name-${section.id}`}>{section.name}</p>
                  <p className="text-xs text-muted-foreground">/{section.slug}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge variant={section.status === "active" ? "default" : "secondary"}>{section.status}</Badge>
                  <Badge variant="outline" className="gap-1 hidden sm:inline-flex">
                    <FileText className="w-3 h-3" />{pageCount}
                  </Badge>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" data-testid={`button-section-menu-${section.id}`}>
                      <MoreVertical className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openEdit(section)} data-testid={`button-edit-section-${section.id}`}><Pencil className="w-4 h-4 mr-2" /> Edit</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setDeleteConfirmId(section.id)} className="text-destructive" data-testid={`button-delete-section-${section.id}`}><Trash2 className="w-4 h-4 mr-2" /> Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredSections.map((section) => {
            const pageCount = getPageCount(section.id);
            return (
              <Card key={section.id} data-testid={`card-section-${section.id}`}>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                        <Folder className="w-5 h-5 text-primary" />
                      </div>
                      <div>
                        <h3 className="font-semibold" data-testid={`text-section-name-${section.id}`}>{section.name}</h3>
                        <p className="text-xs text-muted-foreground">/{section.slug}</p>
                      </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" data-testid={`button-section-menu-${section.id}`}>
                          <MoreVertical className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEdit(section)} data-testid={`button-edit-section-${section.id}`}>
                          <Pencil className="w-4 h-4 mr-2" />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setDeleteConfirmId(section.id)}
                          className="text-destructive"
                          data-testid={`button-delete-section-${section.id}`}
                        >
                          <Trash2 className="w-4 h-4 mr-2" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  {section.description && (
                    <p className="text-sm text-muted-foreground mt-3 line-clamp-2">{section.description}</p>
                  )}
                  <div className="flex items-center gap-2 mt-3">
                    <Badge variant={section.status === "active" ? "default" : "secondary"}>
                      {section.status}
                    </Badge>
                    <Badge variant="outline" className="gap-1">
                      <FileText className="w-3 h-3" />
                      {pageCount} {pageCount === 1 ? "page" : "pages"}
                    </Badge>
                    <Badge variant="outline" className="gap-1">
                      <GripVertical className="w-3 h-3" />
                      Order: {section.sortOrder}
                    </Badge>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingSection ? "Edit Section" : "Create Section"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={formName}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. HR Reports"
                data-testid="input-section-name"
              />
            </div>
            <div className="space-y-2">
              <Label>Slug</Label>
              <Input
                value={formSlug}
                onChange={(e) => setFormSlug(e.target.value)}
                placeholder="e.g. hr-reports"
                data-testid="input-section-slug"
              />
              <p className="text-xs text-muted-foreground">Used as a unique identifier</p>
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Describe this section..."
                rows={2}
                data-testid="input-section-description"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Icon</Label>
                <Select value={formIcon} onValueChange={setFormIcon}>
                  <SelectTrigger data-testid="select-section-icon">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map(icon => (
                      <SelectItem key={icon} value={icon}>{icon}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Sort Order</Label>
                <Input
                  type="number"
                  value={formSortOrder}
                  onChange={(e) => setFormSortOrder(e.target.value)}
                  data-testid="input-section-sort-order"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={formStatus} onValueChange={setFormStatus}>
                <SelectTrigger data-testid="select-section-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-base font-semibold">Map Pages</Label>
                <Badge variant="outline" data-testid="badge-selected-count">
                  {selectedPageIds.length} selected
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Select the custom pages that should appear under this section in the sidebar
              </p>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  value={pageSearchQuery}
                  onChange={(e) => setPageSearchQuery(e.target.value)}
                  placeholder="Search pages..."
                  className="pl-9"
                  data-testid="input-search-pages"
                />
              </div>
              <ScrollArea className="h-[200px] rounded-md border">
                <div className="p-2 space-y-1">
                  {pages.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-6">No custom pages created yet</p>
                  ) : availablePages.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-6">No matching pages found</p>
                  ) : (
                    availablePages.map((page: any) => {
                      const isSelected = selectedPageIds.includes(page.id);
                      const isAssignedElsewhere = page.sectionId && page.sectionId !== editingSection?.id;
                      const assignedSection = isAssignedElsewhere ? sections.find(s => s.id === page.sectionId) : null;
                      return (
                        <label
                          key={page.id}
                          className={`flex items-center gap-3 p-2.5 rounded-md cursor-pointer transition-colors ${isSelected ? "bg-primary/5 border border-primary/20" : "hover:bg-muted/50"}`}
                          data-testid={`checkbox-page-${page.id}`}
                        >
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => togglePageSelection(page.id)}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <FileText className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                              <span className="text-sm font-medium truncate">{page.name}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs text-muted-foreground">/{page.slug}</span>
                              <Badge variant={page.publishStatus === "published" ? "default" : "secondary"} className="text-[10px] px-1.5 py-0 h-4">
                                {page.publishStatus}
                              </Badge>
                              {assignedSection && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4">
                                  in: {assignedSection.name}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </ScrollArea>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={closeDialog} data-testid="button-cancel-section">
                Cancel
              </Button>
              <Button onClick={handleSubmit} disabled={isPending} data-testid="button-save-section">
                {isPending ? "Saving..." : editingSection ? "Update" : "Create"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteConfirmId} onOpenChange={() => setDeleteConfirmId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Section</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to delete this section? Pages assigned to this section will become unassigned.
          </p>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)} data-testid="button-cancel-delete">
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmId && deleteMutation.mutate(deleteConfirmId)}
              disabled={deleteMutation.isPending}
              data-testid="button-confirm-delete"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
