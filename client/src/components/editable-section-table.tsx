import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Pencil, Trash2, Check, X, ChevronUp, ChevronDown,
  Plus, FolderPlus, Folder, Loader2, Brain, ArrowRight, Calculator,
  Lightbulb, Clock, RefreshCw, Save, Sparkles, Send, ChevronDown as Collapse, CalendarDays,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

interface FieldDef {
  id: string;
  label: string;
  type: "text" | "number" | "select" | string;
  options?: { label: string; value: string }[];
  required?: boolean;
}

interface PayGroup {
  id: string;
  name: string;
  rowIndices: number[];
}

interface Props {
  sectionId: string;
  pageId: string;
  fields: FieldDef[];
  rows: Record<string, any>[];
  onRowsChange: (rows: Record<string, any>[]) => void;
  onSaveToDb: (rows: Record<string, any>[]) => Promise<void>;
  activityObserverAgentId?: string;
  showPayrollToolbar?: boolean;
  onViewMonthly?: (row: Record<string, any>) => void;
}

// ── helpers ──────────────────────────────────────────────────────────────────
function normalize(s: string): string {
  return s.toLowerCase().replace(/[\s_\-\.]+/g, "");
}

function resolveValue(row: Record<string, any>, field: FieldDef): string {
  const exact = row[field.id] ?? row[field.label] ??
    row[field.label?.toLowerCase().replace(/\s+/g, "_")] ??
    row[field.label?.toLowerCase().replace(/[\s-]+/g, "_")];
  if (exact !== undefined && exact !== null && exact !== "") return String(exact);
  const normId = normalize(field.id);
  const normLabel = normalize(field.label || "");
  for (const key of Object.keys(row)) {
    const normKey = normalize(key);
    if (normKey === normId || normKey === normLabel) {
      const v = row[key];
      if (v !== undefined && v !== null) return String(v);
    }
  }
  return "";
}

function formatRelativeTime(date: string | Date | null | undefined): string {
  if (!date) return "—";
  const d = new Date(date);
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return d.toLocaleDateString();
}

// ── AI Insights Dialog ───────────────────────────────────────────────────────
function InsightsDialog({ agentId, open, onClose }: { agentId: string; open: boolean; onClose: () => void }) {
  const { data: observations = [], isLoading, refetch, isFetching } = useQuery<any[]>({
    queryKey: ["/api/ai-agents", agentId, "observations"],
    queryFn: async () => {
      const res = await fetch(`/api/ai-agents/${agentId}/observations`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: open && !!agentId,
    refetchOnWindowFocus: false,
  });

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Brain className="h-5 w-5 text-purple-600" />
              ActivityObserver — AI Insights
            </DialogTitle>
            <Button variant="ghost" size="sm" className="h-7 text-xs gap-1.5" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            What the AI has observed and learned from your edits to pay components.
          </p>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : observations.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <Brain className="h-10 w-10 text-muted-foreground/30 mx-auto" />
              <p className="text-sm text-muted-foreground">No observations yet.</p>
              <p className="text-xs text-muted-foreground/60">Edit and save pay components — the AI will log its learnings here.</p>
            </div>
          ) : (
            observations.map((obs, i) => {
              const learned: string = (obs.output as any)?.learned || "";
              const changes: any[] = (obs.output as any)?.changes || (obs.input as any)?.changes || [];
              const context: string = (obs.input as any)?.context || "Pay structure edit";
              return (
                <div key={obs.id || i} className="rounded-lg border bg-card p-4 space-y-3">
                  <div className="flex items-center gap-2 justify-between">
                    <div className="flex items-center gap-2">
                      <div className="h-7 w-7 rounded-full bg-purple-100 dark:bg-purple-950/40 flex items-center justify-center shrink-0">
                        <Brain className="h-3.5 w-3.5 text-purple-600" />
                      </div>
                      <span className="text-xs font-medium text-muted-foreground truncate max-w-xs">{context}</span>
                    </div>
                    <span className="text-[11px] text-muted-foreground/60 shrink-0 flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatRelativeTime(obs.startedAt)}
                    </span>
                  </div>
                  {changes.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">Changes observed</p>
                      <div className="space-y-1">
                        {changes.map((c: any, ci: number) => (
                          <div key={ci} className="flex items-center gap-1.5 text-xs">
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 font-normal bg-muted/30">{c.field}</Badge>
                            <span className="text-muted-foreground line-through text-[11px]">{String(c.from ?? "—")}</span>
                            <ArrowRight className="h-3 w-3 text-muted-foreground/50 shrink-0" />
                            <span className="font-medium text-[11px]">{String(c.to ?? "—")}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {learned && (
                    <div className="rounded-md bg-purple-50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900 p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <Lightbulb className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                        <span className="text-[11px] font-semibold text-purple-700 dark:text-purple-300">What the AI understood</span>
                      </div>
                      <p className="text-xs leading-relaxed text-purple-900 dark:text-purple-200 whitespace-pre-wrap">{learned}</p>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
        {observations.length > 0 && (
          <div className="pt-2 border-t">
            <p className="text-[11px] text-muted-foreground text-center">
              {observations.length} observation{observations.length !== 1 ? "s" : ""} recorded
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── AI Assistant Panel ───────────────────────────────────────────────────────
function AiAssistPanel({
  pageId, sectionId, fields, rows, groups, onApply,
}: {
  pageId: string;
  sectionId: string;
  fields: FieldDef[];
  rows: Record<string, any>[];
  groups: PayGroup[];
  onApply: (rows: Record<string, any>[], groups: PayGroup[], summary: string) => void;
}) {
  const { toast } = useToast();
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const run = async () => {
    if (!prompt.trim() || running) return;
    setRunning(true);
    try {
      const res = await fetch(`/api/custom-pages/${pageId}/ai-table-assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ prompt: prompt.trim(), rows, fields, groups, sectionId }),
      });
      const text = await res.text();
      let data: any;
      try { data = JSON.parse(text); } catch {
        throw new Error("Server returned an unexpected response. Please try again.");
      }
      if (!res.ok) throw new Error(data.message || "AI assistant failed");
      onApply(data.rows, data.groups, data.summary);
      toast({ title: "AI applied changes", description: data.summary });
      setPrompt("");
    } catch (err: any) {
      toast({ title: "AI assistant failed", description: err.message, variant: "destructive" });
    } finally {
      setRunning(false);
    }
  };

  const examples = [
    "Set LOP Applicable to Yes for all Earnings",
    "Move Basic Salary to Order of Execution 1",
    "Set HRA formula to 40% of Basic",
    "Delete all rows with blank Component Type",
    "Rename all 'Fixed' Calculation Types to 'Flat Amount'",
  ];

  return (
    <div className="border rounded-lg bg-gradient-to-br from-violet-50/60 to-indigo-50/40 dark:from-violet-950/20 dark:to-indigo-950/10 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-violet-600 shrink-0" />
        <span className="text-xs font-semibold text-violet-800 dark:text-violet-300">AI Assistant</span>
        <span className="text-[11px] text-muted-foreground ml-1">— describe a change and let AI do it</span>
      </div>
      <div className="flex gap-2">
        <Textarea
          ref={textareaRef}
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          placeholder="e.g. Set all Earnings components to LOP Applicable = Yes, or move Basic Salary to position 1"
          className="text-xs min-h-[56px] resize-none flex-1 bg-white/80 dark:bg-background/60 border-violet-200 dark:border-violet-800 focus-visible:ring-violet-400"
          onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run(); }}
          data-testid="input-ai-assist-prompt"
        />
        <Button
          size="sm"
          className="h-auto self-stretch bg-violet-600 hover:bg-violet-700 text-white px-3"
          onClick={run}
          disabled={!prompt.trim() || running}
          data-testid="button-ai-assist-run"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {examples.map((ex, i) => (
          <button
            key={i}
            onClick={() => { setPrompt(ex); textareaRef.current?.focus(); }}
            className="text-[10px] px-2 py-0.5 rounded-full border border-violet-200 dark:border-violet-800 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/30 transition-colors"
          >
            {ex}
          </button>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground">Tip: Press Ctrl+Enter to run. Changes are auto-saved.</p>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export function EditableSectionTable({ sectionId, pageId, fields, rows: rowsProp, onRowsChange, onSaveToDb, activityObserverAgentId, showPayrollToolbar = false, onViewMonthly }: Props) {
  const { toast } = useToast();
  const groupsSectionId = `${sectionId}__groups`;

  // Local rows state — AI and edits update this directly for instant display;
  // synced from parent prop whenever parent changes (e.g. on initial load / re-populate).
  const [rows, setRows] = useState<Record<string, any>[]>(rowsProp);

  // Sync from parent when prop genuinely changes (e.g. initial DB load)
  const prevRowsPropRef = useRef(rowsProp);
  useEffect(() => {
    if (rowsProp !== prevRowsPropRef.current) {
      prevRowsPropRef.current = rowsProp;
      setRows(rowsProp);
    }
  }, [rowsProp]);

  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [payGroups, setPayGroups] = useState<PayGroup[]>([]);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [addingToGroup, setAddingToGroup] = useState<string | null>(null);
  const [savingGroupId, setSavingGroupId] = useState<string | null>(null);
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [formulaModal, setFormulaModal] = useState<{ rowIdx: number; componentName: string } | null>(null);
  const [formulaModalValue, setFormulaModalValue] = useState("");

  const saveFormula = async () => {
    if (formulaModal === null) return;
    const { rowIdx, componentName } = formulaModal;
    const updated = [...rows];
    updated[rowIdx] = { ...updated[rowIdx], Formula: formulaModalValue };
    updateRows(updated);
    setFormulaModal(null);
    try {
      await onSaveToDb(updated);
      toast({ title: "Formula saved", description: formulaModalValue ? `Formula set for ${componentName}` : "Formula cleared" });
    } catch {
      toast({ title: "Failed to save formula", variant: "destructive" });
    }
  };

  // Load saved groups from DB on mount
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/custom-pages/${pageId}/section-data`, { credentials: "include" });
        if (!res.ok) return;
        const all: any[] = await res.json();
        const groupRec = all.find((r: any) => r.sectionId === groupsSectionId);
        if (groupRec && Array.isArray(groupRec.data) && groupRec.data.length > 0) {
          setPayGroups(groupRec.data as PayGroup[]);
        }
      } catch {}
    })();
  }, [pageId, groupsSectionId]);

  const persistGroups = async (groups: PayGroup[]) => {
    await fetch(`/api/custom-pages/${pageId}/section-data`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ sectionId: groupsSectionId, data: groups }),
    });
  };

  const saveGroup = async (gid: string) => {
    setSavingGroupId(gid);
    try {
      await persistGroups(payGroups);
      toast({ title: "Pay Group saved" });
    } catch {
      toast({ title: "Failed to save Pay Group", variant: "destructive" });
    } finally {
      setSavingGroupId(null);
    }
  };

  const startEdit = (idx: number) => {
    const row = rows[idx];
    const vals: Record<string, string> = {};
    for (const f of fields) vals[f.id] = resolveValue(row, f);
    setEditingIdx(idx);
    setEditValues(vals);
  };

  const cancelEdit = () => { setEditingIdx(null); setEditValues({}); };

  const saveEdit = async () => {
    if (editingIdx === null) return;
    for (const f of fields) {
      if (f.required && !editValues[f.id]?.trim()) {
        toast({ title: `${f.label} is required`, variant: "destructive" });
        return;
      }
    }
    setSaving(true);
    const before = { ...rows[editingIdx] };
    const updated = [...rows];
    updated[editingIdx] = { ...updated[editingIdx], ...editValues };
    const savedIdx = editingIdx;
    updateRows(updated);
    setEditingIdx(null);
    setEditValues({});
    try {
      await onSaveToDb(updated);
      if (activityObserverAgentId) {
        const changes = Object.entries(editValues)
          .filter(([k, v]) => String(before[k] ?? resolveValue(before, fields.find(f => f.id === k)!)) !== String(v))
          .map(([k, v]) => ({ field: k, from: before[k], to: v }));
        if (changes.length > 0) {
          await apiRequest("POST", `/api/ai-agents/${activityObserverAgentId}/observe-change`, {
            context: `Pay structure component edited on page ${pageId}`,
            rowBefore: before,
            rowAfter: updated[savedIdx],
            changes,
          }).catch(() => {});
        }
      }
      toast({ title: "Changes saved", description: activityObserverAgentId ? "ActivityObserver has recorded this change." : undefined });
    } catch {
      toast({ title: "Failed to save changes", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const deleteRow = async (idx: number) => {
    const updated = rows.filter((_, i) => i !== idx);
    const newGroups = payGroups.map(g => ({
      ...g,
      rowIndices: g.rowIndices.filter(i => i !== idx).map(i => i > idx ? i - 1 : i),
    }));
    setPayGroups(newGroups);
    updateRows(updated);
    try {
      await onSaveToDb(updated);
      toast({ title: "Component removed" });
    } catch { toast({ title: "Failed to remove", variant: "destructive" }); }
  };

  const moveRow = async (idx: number, dir: -1 | 1) => {
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= rows.length) return;
    const updated = [...rows];
    [updated[idx], updated[newIdx]] = [updated[newIdx], updated[idx]];
    setPayGroups(prev => prev.map(g => ({
      ...g,
      rowIndices: g.rowIndices.map(i => i === idx ? newIdx : i === newIdx ? idx : i),
    })));
    updateRows(updated);
    try { await onSaveToDb(updated); }
    catch { toast({ title: "Failed to reorder", variant: "destructive" }); }
  };

  const addEmptyRow = async () => {
    const empty: Record<string, string> = {};
    for (const f of fields) empty[f.id] = "";
    const updated = [...rows, empty];
    const newIdx = updated.length - 1;
    updateRows(updated);
    // Set edit state directly — don't call startEdit which reads from stale `rows` state
    setEditingIdx(newIdx);
    setEditValues({ ...empty });
    try {
      await onSaveToDb(updated);
    } catch { toast({ title: "Failed to add row", variant: "destructive" }); }
  };

  const addPayGroup = () => {
    const id = `group-${Date.now()}`;
    const newGroups = [...payGroups, { id, name: "New Pay Group", rowIndices: [] }];
    setPayGroups(newGroups);
    setEditingGroupId(id);
    setEditingGroupName("New Pay Group");
  };

  const saveGroupName = (gid: string) => {
    setPayGroups(prev => prev.map(g => g.id === gid ? { ...g, name: editingGroupName } : g));
    setEditingGroupId(null);
  };

  const deleteGroup = async (gid: string) => {
    const newGroups = payGroups.filter(g => g.id !== gid);
    setPayGroups(newGroups);
    try { await persistGroups(newGroups); }
    catch {}
  };

  const assignRowToGroup = (rowIdx: number, gid: string) => {
    setPayGroups(prev => prev.map(g => ({
      ...g,
      rowIndices: g.id === gid
        ? g.rowIndices.includes(rowIdx) ? g.rowIndices : [...g.rowIndices, rowIdx]
        : g.rowIndices.filter(i => i !== rowIdx),
    })));
    setAddingToGroup(null);
  };

  const removeRowFromGroup = (rowIdx: number) =>
    setPayGroups(prev => prev.map(g => ({ ...g, rowIndices: g.rowIndices.filter(i => i !== rowIdx) })));

  const getRowGroup = (rowIdx: number) => payGroups.find(g => g.rowIndices.includes(rowIdx));

  // Central helper — always update local state AND propagate to parent
  const updateRows = (updated: Record<string, any>[]) => {
    setRows(updated);
    onRowsChange(updated);
  };

  const handleAiApply = (newRows: Record<string, any>[], newGroups: PayGroup[], summary: string) => {
    setRows(newRows);
    onRowsChange(newRows);
    setPayGroups(newGroups);
    onSaveToDb(newRows).catch(() => {});
    if (newGroups.length > 0) persistGroups(newGroups).catch(() => {});
  };

  const renderCell = (field: FieldDef, rowIdx: number, isEditing: boolean) => {
    // Formula columns: special rendering regardless of edit state
    if (field.type === "formula") {
      const calcTypeField = fields.find(f => f.label.toLowerCase().replace(/\s+/g, "") === "calculationtype");
      const calcTypeRaw = calcTypeField ? resolveValue(rows[rowIdx], calcTypeField).toLowerCase() : "";
      const isFormulated = calcTypeRaw.includes("formula");

      if (!isFormulated) {
        return <div className="px-2 py-1.5 text-xs text-center text-muted-foreground/30">—</div>;
      }

      const formulaValue = resolveValue(rows[rowIdx], field) || rows[rowIdx]["formula"] || rows[rowIdx]["Formula"] || "";
      const compNameField = fields.find(f => f.label.toLowerCase().replace(/\s+/g, "").includes("componentname") || f.label.toLowerCase().replace(/\s+/g, "").includes("paycomponent"));
      const componentName = compNameField ? resolveValue(rows[rowIdx], compNameField) : `Row ${rowIdx + 1}`;

      return (
        <div className="px-1.5 py-1 flex items-center w-full min-w-0">
          <button
            onClick={() => {
              setFormulaModal({ rowIdx, componentName });
              setFormulaModalValue(formulaValue);
            }}
            title={formulaValue ? `Formula: ${formulaValue}` : "Click to define formula"}
            data-testid={`button-formula-${rowIdx}`}
            className="w-full min-w-0"
          >
            {formulaValue ? (
              <div className="flex items-center gap-1.5 w-full min-w-0 bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-700/40 rounded px-2 py-1 hover:bg-violet-100 dark:hover:bg-violet-900/30 transition-colors cursor-pointer">
                <Calculator className="h-3 w-3 shrink-0 text-violet-500 dark:text-violet-400" />
                <span className="font-mono text-[10px] text-violet-700 dark:text-violet-300 truncate text-left leading-tight">
                  {formulaValue}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-1 w-full border border-dashed border-muted-foreground/20 rounded px-2 py-1 text-[10px] text-muted-foreground/40 hover:border-violet-400 hover:text-violet-500 transition-colors cursor-pointer">
                <Calculator className="h-3 w-3" />
                <span>add formula</span>
              </div>
            )}
          </button>
        </div>
      );
    }

    if (!isEditing) {
      const raw = resolveValue(rows[rowIdx], field);
      const display = field.type === "select"
        ? (field.options?.find(o => o.value === raw || o.label.toLowerCase() === raw.toLowerCase())?.label ?? raw)
        : raw;
      return (
        <div className="px-2 py-1.5 text-xs truncate" title={display}>
          {display || <span className="text-muted-foreground/30 italic">—</span>}
        </div>
      );
    }
    const val = editValues[field.id] ?? "";
    if (field.type === "select" && field.options?.length) {
      return (
        <Select value={val} onValueChange={v => setEditValues(prev => ({ ...prev, [field.id]: v }))}>
          <SelectTrigger className="h-7 text-xs border-0 shadow-none bg-blue-50 dark:bg-blue-950/30 rounded-none focus:ring-1 focus:ring-blue-400">
            <SelectValue placeholder="Select…" />
          </SelectTrigger>
          <SelectContent>
            {field.options.map(o => (
              <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    return (
      <Input
        type={field.type === "number" ? "number" : "text"}
        value={val}
        onChange={e => setEditValues(prev => ({ ...prev, [field.id]: e.target.value }))}
        className="h-7 text-xs border-0 shadow-none bg-blue-50 dark:bg-blue-950/30 rounded-none focus-visible:ring-1 focus-visible:ring-blue-400"
        data-testid={`edit-input-${field.id}`}
      />
    );
  };

  const renderRow = (rowIdx: number) => {
    const isEditing = editingIdx === rowIdx;
    const rowGroup = getRowGroup(rowIdx);
    return (
      <div key={rowIdx} className={`flex border-t items-stretch ${isEditing ? "bg-blue-50/60 dark:bg-blue-950/10" : rowIdx % 2 === 0 ? "bg-background" : "bg-muted/10"}`}>
        {fields.map(field => (
          <div key={field.id} className="flex-1 border-r last:border-r-0 min-w-[90px]">
            {renderCell(field, rowIdx, isEditing)}
          </div>
        ))}
        <div className="flex items-center gap-0.5 px-1.5 shrink-0 border-l w-28">
          {isEditing ? (
            <>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-green-600 hover:bg-green-50" onClick={saveEdit} disabled={saving} data-testid={`button-save-row-${rowIdx}`}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground" onClick={cancelEdit}><X className="h-3.5 w-3.5" /></Button>
            </>
          ) : (
            <>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-blue-600 hover:bg-blue-50" onClick={() => startEdit(rowIdx)} data-testid={`button-edit-row-${rowIdx}`} title="Edit"><Pencil className="h-3 w-3" /></Button>
              {onViewMonthly && (
                <Button size="icon" variant="ghost" className="h-6 w-6 text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/30" onClick={() => onViewMonthly(rows[rowIdx])} data-testid={`button-monthly-${rowIdx}`} title="View Monthly Attendance"><CalendarDays className="h-3.5 w-3.5" /></Button>
              )}
              <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground" onClick={() => moveRow(rowIdx, -1)} disabled={rowIdx === 0} title="Move up"><ChevronUp className="h-3.5 w-3.5" /></Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground" onClick={() => moveRow(rowIdx, 1)} disabled={rowIdx === rows.length - 1} title="Move down"><ChevronDown className="h-3.5 w-3.5" /></Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30" onClick={() => deleteRow(rowIdx)} title="Delete component" data-testid={`button-delete-row-${rowIdx}`}><Trash2 className="h-3 w-3" /></Button>
              {payGroups.length > 0 && (
                rowGroup ? (
                  <Button size="icon" variant="ghost" className="h-6 w-6 text-amber-500 hover:bg-amber-50" onClick={() => removeRowFromGroup(rowIdx)} title={`In: ${rowGroup.name}`}><Folder className="h-3 w-3" /></Button>
                ) : (
                  <div className="relative">
                    <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground" onClick={() => setAddingToGroup(addingToGroup === String(rowIdx) ? null : String(rowIdx))} title="Add to group"><FolderPlus className="h-3 w-3" /></Button>
                    {addingToGroup === String(rowIdx) && (
                      <div className="absolute right-0 top-7 z-20 bg-background border rounded shadow-lg py-1 min-w-36">
                        {payGroups.map(g => (
                          <button key={g.id} className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted truncate" onClick={() => assignRowToGroup(rowIdx, g.id)}>{g.name}</button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const ungroupedIndices = rows.map((_, i) => i).filter(i => !payGroups.some(g => g.rowIndices.includes(i)));

  if (rows.length === 0) {
    return (
      <div className="space-y-3">
        <div className="border rounded-md text-center py-10 text-sm text-muted-foreground bg-muted/10">
          {showPayrollToolbar ? "No data available — import a paysheet or add components manually." : "No records found."}
        </div>
        {showPayrollToolbar && (
          <Button size="sm" variant="outline" className="text-xs h-7" onClick={addEmptyRow} data-testid="button-add-component">
            <Plus className="h-3.5 w-3.5 mr-1" /> Add Component
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {showPayrollToolbar && (
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="outline" className="text-xs h-7" onClick={addEmptyRow} data-testid="button-add-component">
            <Plus className="h-3.5 w-3.5 mr-1" /> Add Component
          </Button>
          <Button size="sm" variant="outline" className="text-xs h-7" onClick={addPayGroup} data-testid="button-add-pay-group">
            <FolderPlus className="h-3.5 w-3.5 mr-1" /> Add Pay Group
          </Button>
          <Button
            size="sm"
            variant={showAiPanel ? "default" : "outline"}
            className={`text-xs h-7 ${showAiPanel ? "bg-violet-600 hover:bg-violet-700 text-white border-violet-600" : "border-violet-300 text-violet-700 hover:bg-violet-50 dark:border-violet-700 dark:text-violet-300"}`}
            onClick={() => setShowAiPanel(p => !p)}
            data-testid="button-toggle-ai-assist"
          >
            <Sparkles className="h-3.5 w-3.5 mr-1" /> AI Assist
          </Button>
          {activityObserverAgentId && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-7 border-purple-300 text-purple-700 hover:bg-purple-50 dark:border-purple-700 dark:text-purple-300"
              onClick={() => setInsightsOpen(true)}
              data-testid="button-open-insights"
            >
              <Lightbulb className="h-3.5 w-3.5 mr-1" /> AI Insights
            </Button>
          )}
        </div>
      )}
      {showPayrollToolbar && showAiPanel && (
        <AiAssistPanel
          pageId={pageId}
          sectionId={sectionId}
          fields={fields}
          rows={rows}
          groups={payGroups}
          onApply={(newRows, newGroups, summary) => {
            updateRows(newRows);
            setPayGroups(newGroups);
            onSaveToDb(newRows).catch(() => {});
          }}
        />
      )}

      {/* Pay Groups */}
      {payGroups.map(group => (
        <div key={group.id} className="border rounded-md overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 bg-amber-50/60 dark:bg-amber-950/20 border-b">
            <Folder className="h-4 w-4 text-amber-500 shrink-0" />
            {editingGroupId === group.id ? (
              <>
                <Input
                  autoFocus
                  value={editingGroupName}
                  onChange={e => setEditingGroupName(e.target.value)}
                  className="h-6 text-xs flex-1"
                  onKeyDown={e => { if (e.key === "Enter") saveGroupName(group.id); if (e.key === "Escape") setEditingGroupId(null); }}
                  data-testid={`input-group-name-${group.id}`}
                />
                <Button size="icon" variant="ghost" className="h-6 w-6 text-green-600" onClick={() => saveGroupName(group.id)}><Check className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setEditingGroupId(null)}><X className="h-3.5 w-3.5" /></Button>
              </>
            ) : (
              <>
                <span className="text-sm font-medium flex-1">{group.name}</span>
                <span className="text-xs text-muted-foreground mr-1">({group.rowIndices.length} components)</span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-blue-600 hover:bg-blue-50"
                  onClick={() => { setEditingGroupId(group.id); setEditingGroupName(group.name); }}
                  title="Edit group name"
                >
                  <Pencil className="h-3 w-3" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs gap-1 border-green-300 text-green-700 hover:bg-green-50 dark:border-green-800 dark:text-green-400"
                  onClick={() => saveGroup(group.id)}
                  disabled={savingGroupId === group.id}
                  data-testid={`button-save-group-${group.id}`}
                  title="Save Pay Group"
                >
                  {savingGroupId === group.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                  Save
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-red-400 hover:text-red-600 hover:bg-red-50"
                  onClick={() => deleteGroup(group.id)}
                  title="Delete group"
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </>
            )}
          </div>

          {group.rowIndices.length === 0 ? (
            <div className="text-center py-4 text-xs text-muted-foreground">
              No components assigned — use the <Folder className="h-3 w-3 inline" /> icon on a row to assign it here
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex flex-col min-w-max">
                <div className="bg-muted/30 flex border-b">
                  {fields.map(f => <div key={f.id} className="flex-1 px-2 py-1.5 text-[11px] font-medium text-muted-foreground border-r last:border-r-0 min-w-[90px] whitespace-nowrap">{f.label}</div>)}
                  <div className="w-28 shrink-0 border-l px-2 py-1.5 text-[11px] font-medium text-muted-foreground">Actions</div>
                </div>
                {group.rowIndices.map(ri => renderRow(ri))}
              </div>
            </div>
          )}
        </div>
      ))}

      {/* Main ungrouped table — hidden when every row is already assigned to a group */}
      {(ungroupedIndices.length > 0 || payGroups.length === 0) && (
        <div className="border rounded-md overflow-x-auto">
          <div className="flex flex-col min-w-max">
            <div className="bg-muted/50 flex">
              {fields.map(f => <div key={f.id} className="flex-1 px-2 py-2 text-[11px] font-semibold border-r last:border-r-0 whitespace-nowrap min-w-[90px]">{f.label}</div>)}
              <div className="w-28 px-2 py-2 text-[11px] font-semibold shrink-0 border-l">Actions</div>
            </div>
            {ungroupedIndices.map(ri => renderRow(ri))}
          </div>
        </div>
      )}

      {/* Formula Editor Modal */}
      {formulaModal && (
        <Dialog open={true} onOpenChange={() => setFormulaModal(null)}>
          <DialogContent className="sm:max-w-[560px]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Calculator className="h-5 w-5 text-violet-600" />
                {formulaModal.componentName} — Formula
              </DialogTitle>
              <DialogDescription>
                Write the calculation formula for this pay component. You can reference other component names as variables.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-1">
              <Textarea
                value={formulaModalValue}
                onChange={e => setFormulaModalValue(e.target.value)}
                placeholder="e.g.  Basic * 0.40   or   (Basic + DA) * 0.12"
                className="font-mono text-sm min-h-[120px] resize-none border-violet-200 focus-visible:ring-violet-400"
                data-testid="input-formula-editor"
              />
              <div className="bg-muted/40 rounded-md p-3 space-y-2">
                <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                  Formula examples
                </p>
                <ul className="space-y-1.5 text-[11px] text-muted-foreground font-mono">
                  <li>• <span className="text-foreground">Basic * 0.40</span> <span className="text-muted-foreground/60 ml-1">→ 40% of Basic</span></li>
                  <li>• <span className="text-foreground">(Basic + DA) * 0.12</span> <span className="text-muted-foreground/60 ml-1">→ 12% of Basic + DA</span></li>
                  <li>• <span className="text-foreground">Basic * 0.0833</span> <span className="text-muted-foreground/60 ml-1">→ monthly portion of annual</span></li>
                </ul>
              </div>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setFormulaModal(null)} data-testid="button-cancel-formula">
                Cancel
              </Button>
              <Button
                onClick={saveFormula}
                className="bg-violet-600 hover:bg-violet-700 text-white"
                data-testid="button-save-formula"
              >
                Save Formula
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* AI Insights Dialog */}
      {activityObserverAgentId && (
        <InsightsDialog
          agentId={activityObserverAgentId}
          open={insightsOpen}
          onClose={() => setInsightsOpen(false)}
        />
      )}
    </div>
  );
}
