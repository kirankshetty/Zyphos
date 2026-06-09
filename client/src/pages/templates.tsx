import { useState, useRef, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FileSpreadsheet, FileText, FilePdf, Upload, RefreshCw, Pencil, Trash2, Download, CloudUpload, File, Search, LayoutGrid, List, ArrowUpDown, Check } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface DocumentTemplate {
  id: string;
  name: string;
  description: string | null;
  fileType: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  category: string | null;
  createdAt: string;
  updatedAt: string;
}

function formatBytes(bytes: number) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function FileIcon({ type }: { type: string }) {
  if (type === "excel") return <FileSpreadsheet className="h-8 w-8 text-green-600" />;
  if (type === "word") return <FileText className="h-8 w-8 text-blue-600" />;
  return <File className="h-8 w-8 text-red-500" />;
}

function typeBadge(type: string) {
  if (type === "excel") return <Badge className="bg-green-100 text-green-800 border-green-200 text-[10px]">Excel</Badge>;
  if (type === "word") return <Badge className="bg-blue-100 text-blue-800 border-blue-200 text-[10px]">Word</Badge>;
  return <Badge className="bg-red-100 text-red-800 border-red-200 text-[10px]">PDF</Badge>;
}

export default function TemplatesPage() {
  const { toast } = useToast();
  const uploadRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);

  const [dragOver, setDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [uploadName, setUploadName] = useState("");
  const [uploadDesc, setUploadDesc] = useState("");
  const [uploadCategory, setUploadCategory] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [editTemplate, setEditTemplate] = useState<DocumentTemplate | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editCategory, setEditCategory] = useState("");

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [replaceId, setReplaceId] = useState<string | null>(null);

  const { data: templates = [], isLoading } = useQuery<DocumentTemplate[]>({
    queryKey: ["/api/templates"],
    select: (res: any) => Array.isArray(res) ? res : (res?.data ?? []),
  });

  const filteredTemplates = useMemo(() => {
    let result = [...templates];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(t =>
        t.name.toLowerCase().includes(q) ||
        (t.description || "").toLowerCase().includes(q) ||
        (t.category || "").toLowerCase().includes(q)
      );
    }
    result.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "name-desc") return b.name.localeCompare(a.name);
      if (sortBy === "newest") return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sortBy === "oldest") return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (sortBy === "size") return (b.fileSize || 0) - (a.fileSize || 0);
      return 0;
    });
    return result;
  }, [templates, searchQuery, sortBy]);

  const uploadMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      const res = await fetch("/api/templates", { method: "POST", body: formData, credentials: "include" });
      if (!res.ok) { const e = await res.json(); throw new Error(e.message); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/templates"] });
      setUploadFile(null); setUploadName(""); setUploadDesc(""); setUploadCategory("");
      if (uploadRef.current) uploadRef.current.value = "";
      toast({ title: "Template uploaded", description: "The template has been saved." });
    },
    onError: (e: Error) => toast({ title: "Upload failed", description: e.message, variant: "destructive" }),
  });

  const editMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: object }) =>
      apiRequest("PATCH", `/api/templates/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/templates"] });
      setEditOpen(false);
      toast({ title: "Template updated" });
    },
    onError: (e: Error) => toast({ title: "Update failed", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/templates/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/templates"] });
      setDeleteId(null);
      toast({ title: "Template deleted" });
    },
    onError: (e: Error) => toast({ title: "Delete failed", description: e.message, variant: "destructive" }),
  });

  const replaceMutation = useMutation({
    mutationFn: async ({ id, formData }: { id: string; formData: FormData }) => {
      const res = await fetch(`/api/templates/${id}/replace`, { method: "POST", body: formData, credentials: "include" });
      if (!res.ok) { const e = await res.json(); throw new Error(e.message); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/templates"] });
      setReplaceId(null);
      if (replaceRef.current) replaceRef.current.value = "";
      toast({ title: "Template replaced", description: "The file has been updated." });
    },
    onError: (e: Error) => toast({ title: "Replace failed", description: e.message, variant: "destructive" }),
  });

  function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const f = files[0];
    setUploadFile(f);
    if (!uploadName) setUploadName(f.name.replace(/\.[^.]+$/, ""));
  }

  function handleUploadSubmit() {
    if (!uploadFile) return toast({ title: "Please select a file", variant: "destructive" });
    if (!uploadName.trim()) return toast({ title: "Please enter a template name", variant: "destructive" });
    const fd = new FormData();
    fd.append("file", uploadFile);
    fd.append("name", uploadName.trim());
    fd.append("description", uploadDesc.trim());
    fd.append("category", uploadCategory.trim());
    uploadMutation.mutate(fd);
  }

  function openEdit(t: DocumentTemplate) {
    setEditTemplate(t); setEditName(t.name); setEditDesc(t.description ?? ""); setEditCategory(t.category ?? "");
    setEditOpen(true);
  }

  function handleReplaceFile(e: React.ChangeEvent<HTMLInputElement>) {
    if (!replaceId || !e.target.files?.[0]) return;
    const fd = new FormData();
    fd.append("file", e.target.files[0]);
    replaceMutation.mutate({ id: replaceId, formData: fd });
  }

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-8" data-testid="page-templates">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Templates</h1>
        <p className="text-sm text-gray-500 mt-1">Upload and manage Excel and Word templates used for generating employee documents and letters.</p>
      </div>

      {/* Upload Zone */}
      <div className="border border-gray-200 rounded-xl p-6 bg-white shadow-sm space-y-4">
        <h2 className="text-sm font-semibold text-gray-700">Import New Template</h2>
        <div
          className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors ${dragOver ? "border-blue-400 bg-blue-50" : "border-gray-300 hover:border-gray-400 bg-gray-50"}`}
          onClick={() => uploadRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files); }}
          data-testid="upload-dropzone"
        >
          <CloudUpload className="h-10 w-10 text-gray-400 mx-auto mb-3" />
          {uploadFile ? (
            <div>
              <p className="text-sm font-medium text-gray-900">{uploadFile.name}</p>
              <p className="text-xs text-gray-500 mt-1">{formatBytes(uploadFile.size)}</p>
            </div>
          ) : (
            <div>
              <p className="text-sm font-medium text-gray-700">Drop your file here, or <span className="text-blue-600 underline">browse</span></p>
              <p className="text-xs text-gray-500 mt-1">Supports .xlsx, .xls, .docx, .doc, .csv, .pdf — up to 20 MB</p>
            </div>
          )}
          <input ref={uploadRef} type="file" className="hidden" accept=".xlsx,.xls,.docx,.doc,.csv,.pdf" onChange={e => handleFiles(e.target.files)} data-testid="input-file-upload" />
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="col-span-1 space-y-1">
            <label className="text-xs font-medium text-gray-600">Template Name *</label>
            <Input placeholder="e.g. Salary Slip Format" value={uploadName} onChange={e => setUploadName(e.target.value)} data-testid="input-template-name" />
          </div>
          <div className="col-span-1 space-y-1">
            <label className="text-xs font-medium text-gray-600">Category</label>
            <Input placeholder="e.g. Payroll, HR, Compliance" value={uploadCategory} onChange={e => setUploadCategory(e.target.value)} data-testid="input-template-category" />
          </div>
          <div className="col-span-1 space-y-1">
            <label className="text-xs font-medium text-gray-600">Description</label>
            <Input placeholder="Optional description" value={uploadDesc} onChange={e => setUploadDesc(e.target.value)} data-testid="input-template-description" />
          </div>
        </div>
        <div className="flex justify-end">
          <Button onClick={handleUploadSubmit} disabled={uploadMutation.isPending || !uploadFile} data-testid="button-upload-template">
            <Upload className="h-4 w-4 mr-2" />
            {uploadMutation.isPending ? "Uploading…" : "Upload Template"}
          </Button>
        </div>
      </div>

      {/* Template List */}
      <div>
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-sm font-semibold text-gray-700">
            Imported Templates <span className="text-gray-400 font-normal ml-1">({filteredTemplates.length}/{templates.length})</span>
          </h2>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
              <input
                placeholder="Search templates…"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-blue-400 w-52"
                data-testid="input-search-templates"
              />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" data-testid="select-sort-templates" title="Sort">
                  <ArrowUpDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {[
                  { value: "name", label: "Name (A–Z)" },
                  { value: "name-desc", label: "Name (Z–A)" },
                  { value: "newest", label: "Newest" },
                  { value: "oldest", label: "Oldest" },
                  { value: "size", label: "Largest" },
                ].map(opt => (
                  <DropdownMenuItem key={opt.value} onClick={() => setSortBy(opt.value)} className="gap-2">
                    <Check className={`h-3.5 w-3.5 ${sortBy === opt.value ? "opacity-100" : "opacity-0"}`} />
                    {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden">
              <button
                className={`h-9 w-9 flex items-center justify-center transition-colors ${viewMode === "grid" ? "bg-blue-600 text-white" : "bg-white text-gray-500 hover:bg-gray-50"}`}
                onClick={() => setViewMode("grid")}
                data-testid="button-view-grid-templates"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                className={`h-9 w-9 flex items-center justify-center transition-colors ${viewMode === "list" ? "bg-blue-600 text-white" : "bg-white text-gray-500 hover:bg-gray-50"}`}
                onClick={() => setViewMode("list")}
                data-testid="button-view-list-templates"
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-20 rounded-xl bg-gray-100 animate-pulse" />
            ))}
          </div>
        ) : templates.length === 0 ? (
          <div className="text-center py-16 border border-dashed border-gray-200 rounded-xl">
            <FileText className="h-10 w-10 text-gray-300 mx-auto mb-3" />
            <p className="text-sm text-gray-500">No templates imported yet</p>
            <p className="text-xs text-gray-400 mt-1">Upload your first Excel or Word template above</p>
          </div>
        ) : filteredTemplates.length === 0 ? (
          <div className="text-center py-10 text-gray-400 text-sm" data-testid="text-no-results-templates">
            No templates match your search.
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTemplates.map(t => (
              <div key={t.id} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm hover:shadow-md transition-shadow" data-testid={`card-template-${t.id}`}>
                <div className="flex items-start gap-3 mb-3">
                  <div className="shrink-0 mt-0.5"><FileIcon type={t.fileType} /></div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-900 text-sm truncate" data-testid={`text-template-name-${t.id}`}>{t.name}</p>
                    {t.category && <Badge variant="outline" className="text-[10px] text-gray-500 mt-1">{t.category}</Badge>}
                  </div>
                </div>
                {t.description && <p className="text-xs text-gray-500 mb-3 line-clamp-2">{t.description}</p>}
                <p className="text-[11px] text-gray-400 mb-3">{t.fileName} · {formatBytes(t.fileSize)}</p>
                <div className="flex items-center gap-1 justify-end">
                  <a href={t.fileUrl} download={t.fileName}>
                    <button className="h-8 w-8 flex items-center justify-center text-gray-500 hover:text-gray-900 rounded hover:bg-gray-100" data-testid={`button-download-${t.id}`}><Download className="h-4 w-4" /></button>
                  </a>
                  <button className="h-8 w-8 flex items-center justify-center text-gray-500 hover:text-blue-600 rounded hover:bg-gray-100" onClick={() => { setReplaceId(t.id); replaceRef.current?.click(); }} data-testid={`button-replace-${t.id}`}><RefreshCw className="h-4 w-4" /></button>
                  <button className="h-8 w-8 flex items-center justify-center text-gray-500 hover:text-yellow-600 rounded hover:bg-gray-100" onClick={() => openEdit(t)} data-testid={`button-edit-${t.id}`}><Pencil className="h-4 w-4" /></button>
                  <button className="h-8 w-8 flex items-center justify-center text-gray-500 hover:text-red-600 rounded hover:bg-gray-100" onClick={() => setDeleteId(t.id)} data-testid={`button-delete-${t.id}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTemplates.map(t => (
              <div key={t.id} className="bg-white border border-gray-200 rounded-xl p-4 flex items-start gap-4 shadow-sm hover:shadow-md transition-shadow" data-testid={`card-template-${t.id}`}>
                <div className="shrink-0 mt-0.5">
                  <FileIcon type={t.fileType} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold text-gray-900 text-sm" data-testid={`text-template-name-${t.id}`}>{t.name}</p>
                    {typeBadge(t.fileType)}
                    {t.category && (
                      <Badge variant="outline" className="text-[10px] text-gray-500">{t.category}</Badge>
                    )}
                  </div>
                  {t.description && (
                    <p className="text-xs text-gray-500 mt-0.5">{t.description}</p>
                  )}
                  <div className="flex items-center gap-3 mt-1.5 text-[11px] text-gray-400">
                    <span>{t.fileName}</span>
                    <span>·</span>
                    <span>{formatBytes(t.fileSize)}</span>
                    <span>·</span>
                    <span>Uploaded {new Date(t.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
                    {t.updatedAt !== t.createdAt && (
                      <>
                        <span>·</span>
                        <span className="text-blue-500">Updated {new Date(t.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <a href={t.fileUrl} download={t.fileName}>
                    <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-gray-500 hover:text-gray-900" data-testid={`button-download-${t.id}`}>
                      <Download className="h-4 w-4" />
                    </Button>
                  </a>
                  <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-gray-500 hover:text-blue-600"
                    onClick={() => { setReplaceId(t.id); replaceRef.current?.click(); }}
                    disabled={replaceMutation.isPending && replaceId === t.id}
                    data-testid={`button-replace-${t.id}`}>
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-gray-500 hover:text-yellow-600"
                    onClick={() => openEdit(t)} data-testid={`button-edit-${t.id}`}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-gray-500 hover:text-red-600"
                    onClick={() => setDeleteId(t.id)} data-testid={`button-delete-${t.id}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Hidden replace file input */}
      <input ref={replaceRef} type="file" className="hidden" accept=".xlsx,.xls,.docx,.doc,.csv,.pdf" onChange={handleReplaceFile} data-testid="input-file-replace" />

      {/* Edit Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Name *</label>
              <Input value={editName} onChange={e => setEditName(e.target.value)} data-testid="input-edit-name" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Category</label>
              <Input placeholder="e.g. Payroll, HR" value={editCategory} onChange={e => setEditCategory(e.target.value)} data-testid="input-edit-category" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700">Description</label>
              <Textarea value={editDesc} onChange={e => setEditDesc(e.target.value)} rows={3} data-testid="input-edit-description" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button disabled={editMutation.isPending || !editName.trim()} onClick={() => editTemplate && editMutation.mutate({ id: editTemplate.id, data: { name: editName.trim(), description: editDesc.trim(), category: editCategory.trim() } })} data-testid="button-save-edit">
              {editMutation.isPending ? "Saving…" : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <AlertDialog open={!!deleteId} onOpenChange={open => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Template</AlertDialogTitle>
            <AlertDialogDescription>
              This template will be permanently deleted. Any payroll documents generated from this template will remain unaffected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={() => deleteId && deleteMutation.mutate(deleteId)} data-testid="button-confirm-delete">
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
