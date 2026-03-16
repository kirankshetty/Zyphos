import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Pencil, Trash2, Check, X, ChevronUp, ChevronDown,
  Plus, FolderPlus, Folder, GripVertical, Loader2,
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
}

const UNGROUPED = "__ungrouped__";

function resolveValue(row: Record<string, any>, field: FieldDef): string {
  return String(
    row[field.id] ??
    row[field.label] ??
    row[field.label?.toLowerCase().replace(/\s+/g, "_")] ??
    row[field.label?.toLowerCase().replace(/[\s-]+/g, "_")] ??
    ""
  );
}

export function EditableSectionTable({ sectionId, pageId, fields, rows, onRowsChange, onSaveToDb, activityObserverAgentId }: Props) {
  const { toast } = useToast();
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [payGroups, setPayGroups] = useState<PayGroup[]>([]);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [addingToGroup, setAddingToGroup] = useState<string | null>(null);

  const startEdit = (idx: number) => {
    const row = rows[idx];
    const vals: Record<string, string> = {};
    for (const f of fields) {
      vals[f.id] = resolveValue(row, f);
    }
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
    onRowsChange(updated);
    setEditingIdx(null);
    setEditValues({});
    try {
      await onSaveToDb(updated);
      // Call ActivityObserver_Agent with changes
      if (activityObserverAgentId) {
        const changes = Object.entries(editValues)
          .filter(([k, v]) => String(before[k] ?? "") !== String(v))
          .map(([k, v]) => ({ field: k, from: before[k], to: v }));
        if (changes.length > 0) {
          await apiRequest("POST", `/api/ai-agents/${activityObserverAgentId}/observe-change`, {
            context: `Pay structure component edited on page ${pageId}`,
            rowBefore: before,
            rowAfter: updated[editingIdx - 1 >= 0 ? editingIdx : 0],
            changes,
          }).catch(() => {});
        }
      }
      toast({ title: "Changes saved" });
    } catch {
      toast({ title: "Failed to save changes", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const deleteRow = async (idx: number) => {
    const updated = rows.filter((_, i) => i !== idx);
    // Remove from any group
    setPayGroups(prev => prev.map(g => ({
      ...g,
      rowIndices: g.rowIndices.filter(i => i !== idx).map(i => i > idx ? i - 1 : i),
    })));
    onRowsChange(updated);
    try { await onSaveToDb(updated); toast({ title: "Component removed" }); }
    catch { toast({ title: "Failed to remove", variant: "destructive" }); }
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
    onRowsChange(updated);
    try { await onSaveToDb(updated); }
    catch { toast({ title: "Failed to reorder", variant: "destructive" }); }
  };

  const addEmptyRow = async () => {
    const empty: Record<string, string> = {};
    for (const f of fields) empty[f.id] = "";
    const updated = [...rows, empty];
    onRowsChange(updated);
    try { await onSaveToDb(updated); setEditingIdx(updated.length - 1); startEdit(updated.length - 1); }
    catch { toast({ title: "Failed to add row", variant: "destructive" }); }
  };

  const addPayGroup = () => {
    const id = `group-${Date.now()}`;
    setPayGroups(prev => [...prev, { id, name: "New Pay Group", rowIndices: [] }]);
    setEditingGroupId(id);
    setEditingGroupName("New Pay Group");
  };

  const saveGroupName = (gid: string) => {
    setPayGroups(prev => prev.map(g => g.id === gid ? { ...g, name: editingGroupName } : g));
    setEditingGroupId(null);
  };

  const deleteGroup = (gid: string) => {
    setPayGroups(prev => prev.filter(g => g.id !== gid));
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

  const removeRowFromGroup = (rowIdx: number) => {
    setPayGroups(prev => prev.map(g => ({ ...g, rowIndices: g.rowIndices.filter(i => i !== rowIdx) })));
  };

  const getRowGroup = (rowIdx: number): PayGroup | undefined =>
    payGroups.find(g => g.rowIndices.includes(rowIdx));

  const renderCell = (field: FieldDef, rowIdx: number, isEditing: boolean) => {
    if (!isEditing) {
      const row = rows[rowIdx];
      const raw = resolveValue(row, field);
      const display = field.type === "select"
        ? (field.options?.find(o => o.value === raw)?.label ?? raw)
        : raw;
      return (
        <div className="px-2 py-1.5 text-xs truncate" title={display}>{display || <span className="text-muted-foreground/40">—</span>}</div>
      );
    }
    const val = editValues[field.id] ?? "";
    if (field.type === "select" && field.options?.length) {
      return (
        <Select value={val} onValueChange={v => setEditValues(prev => ({ ...prev, [field.id]: v }))}>
          <SelectTrigger className="h-7 text-xs border-0 shadow-none bg-blue-50 dark:bg-blue-950/30 rounded-none focus:ring-1 focus:ring-blue-400">
            <SelectValue placeholder="Select..." />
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

  if (rows.length === 0) {
    return (
      <div>
        <div className="border rounded-md text-center py-10 text-sm text-muted-foreground bg-muted/10">
          No data available — import a paysheet to populate this listing.
        </div>
        <Button size="sm" variant="outline" className="mt-2 text-xs h-7" onClick={addEmptyRow} data-testid="button-add-component">
          <Plus className="h-3.5 w-3.5 mr-1" /> Add Component
        </Button>
      </div>
    );
  }

  // Group display: ungrouped rows + group blocks
  const ungroupedIndices = rows.map((_, i) => i).filter(i => !payGroups.some(g => g.rowIndices.includes(i)));

  const renderRow = (rowIdx: number) => {
    const isEditing = editingIdx === rowIdx;
    const rowGroup = getRowGroup(rowIdx);
    return (
      <div key={rowIdx} className={`flex border-t items-stretch ${isEditing ? "bg-blue-50/50 dark:bg-blue-950/10" : rowIdx % 2 === 0 ? "bg-background" : "bg-muted/10"}`}>
        {fields.map((field) => (
          <div key={field.id} className="flex-1 border-r last:border-r-0 min-w-0">
            {renderCell(field, rowIdx, isEditing)}
          </div>
        ))}
        {/* Actions column */}
        <div className="flex items-center gap-1 px-2 shrink-0 border-l">
          {isEditing ? (
            <>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-green-600 hover:text-green-700 hover:bg-green-50" onClick={saveEdit} disabled={saving} data-testid={`button-save-row-${rowIdx}`}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground" onClick={cancelEdit} data-testid={`button-cancel-row-${rowIdx}`}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-blue-600 hover:text-blue-700 hover:bg-blue-50" onClick={() => startEdit(rowIdx)} data-testid={`button-edit-row-${rowIdx}`} title="Edit">
                <Pencil className="h-3 w-3" />
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground hover:text-foreground" onClick={() => moveRow(rowIdx, -1)} disabled={rowIdx === 0} title="Move up">
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground hover:text-foreground" onClick={() => moveRow(rowIdx, 1)} disabled={rowIdx === rows.length - 1} title="Move down">
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
              {payGroups.length > 0 && (
                rowGroup ? (
                  <Button size="icon" variant="ghost" className="h-6 w-6 text-orange-500 hover:bg-orange-50" onClick={() => removeRowFromGroup(rowIdx)} title={`Remove from ${rowGroup.name}`}>
                    <Folder className="h-3 w-3" />
                  </Button>
                ) : (
                  <div className="relative">
                    <Button size="icon" variant="ghost" className="h-6 w-6 text-muted-foreground" onClick={() => setAddingToGroup(addingToGroup === String(rowIdx) ? null : String(rowIdx))} title="Add to group">
                      <FolderPlus className="h-3 w-3" />
                    </Button>
                    {addingToGroup === String(rowIdx) && (
                      <div className="absolute right-0 top-7 z-20 bg-background border rounded shadow-lg py-1 min-w-32">
                        {payGroups.map(g => (
                          <button key={g.id} className="w-full text-left px-3 py-1.5 text-xs hover:bg-muted truncate" onClick={() => assignRowToGroup(rowIdx, g.id)}>
                            {g.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              )}
              <Button size="icon" variant="ghost" className="h-6 w-6 text-red-400 hover:text-red-600 hover:bg-red-50" onClick={() => deleteRow(rowIdx)} title="Delete" data-testid={`button-delete-row-${rowIdx}`}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center gap-2 justify-between">
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="text-xs h-7" onClick={addEmptyRow} data-testid="button-add-component">
            <Plus className="h-3.5 w-3.5 mr-1" /> Add Component
          </Button>
          <Button size="sm" variant="outline" className="text-xs h-7" onClick={addPayGroup} data-testid="button-add-pay-group">
            <FolderPlus className="h-3.5 w-3.5 mr-1" /> Add Pay Group
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{rows.length} component{rows.length !== 1 ? "s" : ""}</p>
      </div>

      {/* Pay Groups */}
      {payGroups.length > 0 && (
        <div className="space-y-3">
          {payGroups.map(group => (
            <div key={group.id} className="border rounded-md overflow-hidden">
              {/* Group header */}
              <div className="flex items-center gap-2 px-3 py-2 bg-muted/40 border-b">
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
                    <Button size="icon" variant="ghost" className="h-6 w-6 text-blue-600" onClick={() => { setEditingGroupId(group.id); setEditingGroupName(group.name); }} data-testid={`button-edit-group-${group.id}`}><Pencil className="h-3 w-3" /></Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6 text-red-400 hover:text-red-600" onClick={() => deleteGroup(group.id)} data-testid={`button-delete-group-${group.id}`}><Trash2 className="h-3 w-3" /></Button>
                  </>
                )}
                <span className="text-xs text-muted-foreground ml-1">({group.rowIndices.length} components)</span>
              </div>
              {/* Group rows */}
              {group.rowIndices.length === 0 ? (
                <div className="text-center py-4 text-xs text-muted-foreground">No components in this group — use the folder icon on a row to add</div>
              ) : (
                <>
                  <div className="bg-muted/30 flex">
                    {fields.map(f => <div key={f.id} className="flex-1 px-2 py-1.5 text-[11px] font-medium text-muted-foreground border-r last:border-r-0">{f.label}</div>)}
                    <div className="w-32 px-2 py-1.5 text-[11px] font-medium text-muted-foreground shrink-0 border-l">Actions</div>
                  </div>
                  {group.rowIndices.map(ri => renderRow(ri))}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Main table (ungrouped rows) */}
      <div className="border rounded-md overflow-hidden">
        {/* Header */}
        <div className="bg-muted/50 flex">
          {fields.map(f => (
            <div key={f.id} className="flex-1 px-2 py-2 text-[11px] font-medium border-r last:border-r-0">{f.label}</div>
          ))}
          <div className="w-32 px-2 py-2 text-[11px] font-medium shrink-0 border-l">Actions</div>
        </div>

        {ungroupedIndices.length === 0 && rows.length > 0 ? (
          <div className="text-center py-6 text-xs text-muted-foreground">All components are in groups</div>
        ) : (
          ungroupedIndices.map(ri => renderRow(ri))
        )}
      </div>
    </div>
  );
}
