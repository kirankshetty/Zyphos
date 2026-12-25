// The Handbook panel beside a Custom App's pages (server/handbooks.ts, the GRADE engine).
// Guide: the handbook's steps and text, and a search. Track: a record's state, the next step,
// what blocks it and who does it, and a form to run the step. Works without AI; in handbook mode
// (switched on, or AI down in "auto") the button says so.
import { useEffect, useState } from "react";
import { BookOpen, X, Loader2, Search, CheckCircle2, XCircle, CircleDashed, ArrowLeft, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

type StepInfo = { id: string; name: string; who: string[]; mine: boolean; page?: string; from: string[]; to?: string; starts: boolean; next: string[]; ask: any[]; actions: number; text: string; ifFails?: string };
type Book = { key: string; title: string; version: number; status: string; record: string; states: string[]; summary?: string; steps: StepInfo[] };
type Unit = { id: string; name: string; code: string };
type Overview = { mode: "off" | "on" | "auto"; active: boolean; ai: { down: boolean }; handbooks: Book[]; units?: Unit[]; unit?: string | null };

async function http(method: string, url: string, body?: unknown) {
  const res = await fetch(url, { method, credentials: "include", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.message || `Request failed (${res.status})`), { data });
  return data;
}

/** Markdown, simply: headings, lists, bold and code, as text (never HTML). */
function Text({ md }: { md: string }) {
  if (!md) return null;
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
    p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p.startsWith("`") ? <code key={i} className="px-1 rounded bg-muted text-[11px]">{p.slice(1, -1)}</code> : p);
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed">
      {md.split(/\n{2,}/).map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s/.test(l))) return <ul key={i} className="list-disc pl-5 space-y-0.5">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*]|\d+\.)\s/, ""))}</li>)}</ul>;
        if (/^#{1,4}\s/.test(lines[0])) return <p key={i} className="font-semibold">{inline(lines[0].replace(/^#+\s/, ""))}</p>;
        if (lines[0].startsWith(">")) return <p key={i} className="border-l-2 pl-2 text-muted-foreground">{inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "))}</p>;
        if (lines[0].startsWith("```")) return <pre key={i} className="text-[11px] bg-muted rounded p-2 overflow-x-auto">{lines.filter((l) => !l.startsWith("```")).join("\n")}</pre>;
        return <p key={i}>{inline(lines.join(" "))}</p>;
      })}
    </div>
  );
}

export function HandbookPanel({ appId, env, viewAs, unit, onUnit }: { appId: string; env: "draft" | "live"; viewAs?: string; unit?: string | null; onUnit?: (id: string | null) => void }) {
  const base = `/api/app-runtime/${encodeURIComponent(appId)}/${env}`;
  // ?as= (preview role) and ?unit= (the sub-company whose handbooks apply).
  const as = (url: string) => {
    const qs = [viewAs ? `as=${encodeURIComponent(viewAs)}` : "", unit ? `unit=${encodeURIComponent(unit)}` : ""].filter(Boolean).join("&");
    return qs ? `${url}${url.includes("?") ? "&" : "?"}${qs}` : url;
  };
  const { toast } = useToast();
  const [ov, setOv] = useState<Overview | null>(null);
  const [open, setOpen] = useState(false);
  const [bookKey, setBookKey] = useState<string>("");
  const [tab, setTab] = useState<"guide" | "track">("track");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<any[] | null>(null);
  const [records, setRecords] = useState<any[] | null>(null);
  const [recordId, setRecordId] = useState("");
  const [track, setTrack] = useState<any>(null);
  const [runStep, setRunStep] = useState<any>(null);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    http("GET", as(`${base}/handbook`))
      .then((d) => { setOv(d); setBookKey((k) => (d.handbooks.some((b: Book) => b.key === k) ? k : d.handbooks[0]?.key ?? "")); setRecordId(""); setTrack(null); setRunStep(null); })
      .catch(() => { setOv(null); if (unit) onUnit?.(null); });
  }, [base, viewAs, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const book = ov?.handbooks.find((b) => b.key === bookKey);
  useEffect(() => {
    if (!open || !book || tab !== "track") return;
    setRecords(null);
    http("GET", as(`${base}/handbook/${book.key}/track`)).then((d) => setRecords(d.records)).catch((e) => { setRecords([]); toast({ title: e.message, variant: "destructive" }); });
  }, [open, bookKey, tab, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadTrack = async (id: string) => {
    setRecordId(id); setTrack(null); setRunStep(null);
    try { setTrack(await http("GET", as(`${base}/handbook/${bookKey}/track?recordId=${encodeURIComponent(id)}`))); }
    catch (e: any) { toast({ title: e.message, variant: "destructive" }); setRecordId(""); }
  };
  const startRun = (s: any) => { setRunStep(s); setInputs(Object.fromEntries((s.ask ?? []).map((a: any) => [a.field, a.default ?? ""]))); };
  const run = async () => {
    setBusy(true);
    try {
      const r = await http("POST", as(`${base}/handbook/${bookKey}/steps/${runStep.id}/run`), { recordId, inputs });
      toast({ title: `${runStep.name}: done`, description: r.notes?.length ? r.notes.join(" ") : undefined });
      await loadTrack(recordId);
    } catch (e: any) {
      toast({ title: e.message, description: e.data?.ifFails, variant: "destructive" });
    } finally { setBusy(false); }
  };
  const search = async () => {
    if (!q.trim()) return setHits(null);
    try { setHits(await http("GET", as(`${base}/handbook/search?q=${encodeURIComponent(q)}`))); } catch { setHits([]); }
  };

  if (!ov || !ov.handbooks.length) return null;
  return (
    <>
      <button onClick={() => setOpen(!open)}
        className={`fixed bottom-3 right-3 z-50 h-9 px-3 rounded-full shadow-md flex items-center gap-1.5 text-xs font-medium transition ${ov.active ? "bg-amber-500 text-white" : "bg-black/60 hover:bg-black/80 text-white opacity-80 hover:opacity-100"}`}
        title={ov.active ? "Handbook mode: AI is off, follow the handbook" : "Handbook: how this process works, and what's next"}
        data-testid="button-handbook">
        <BookOpen className="h-4 w-4" />{ov.active ? "Handbook mode" : "Handbook"}
      </button>
      {open && (
        <div className="fixed top-0 right-0 bottom-0 z-50 w-full sm:w-[420px] bg-background border-l shadow-xl flex flex-col" data-testid="panel-handbook">
          <div className="p-3 border-b flex items-center gap-2">
            <BookOpen className="h-4 w-4" />
            <select className="flex-1 bg-transparent text-sm font-semibold outline-none" value={bookKey} onChange={(e) => { setBookKey(e.target.value); setRecordId(""); setTrack(null); }} data-testid="select-handbook">
              {ov.handbooks.map((b) => <option key={b.key} value={b.key}>{b.title} handbook (v{b.version}{b.status === "draft" ? ", draft" : ""})</option>)}
            </select>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setOpen(false)} aria-label="Close"><X className="h-4 w-4" /></Button>
          </div>
          {!!ov.units?.length && (
            <div className="px-3 py-2 border-b flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Company</span>
              <select className="flex-1 bg-transparent font-medium outline-none" value={unit ?? ""} onChange={(e) => onUnit?.(e.target.value || null)} data-testid="select-handbook-unit">
                <option value="">The company (all sub-companies without their own)</option>
                {ov.units.map((u) => <option key={u.id} value={u.id}>{u.name}{u.code ? ` (${u.code})` : ""}</option>)}
              </select>
            </div>
          )}
          {ov.active && <p className="px-3 py-2 text-xs bg-amber-50 text-amber-800 border-b">Handbook mode is on{ov.ai.down ? " because AI isn't responding" : ""}: the app's assistants answer from the handbook, and every step below works without AI.</p>}
          <div className="px-3 pt-2 flex gap-1 border-b">
            {(["track", "guide"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`px-3 py-1.5 text-xs font-medium border-b-2 -mb-px ${tab === t ? "border-primary" : "border-transparent text-muted-foreground"}`} data-testid={`tab-handbook-${t}`}>
                {t === "track" ? "What's next" : "Guide"}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {tab === "guide" && book && (
              <>
                <div className="flex gap-2">
                  <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="How do I …" className="h-8 text-sm" data-testid="input-handbook-search" />
                  <Button size="sm" variant="outline" className="h-8" onClick={search}><Search className="h-3.5 w-3.5" /></Button>
                </div>
                {hits && (hits.length ? hits.map((h, i) => (
                  <div key={i} className="rounded-md border p-2 space-y-1"><p className="text-xs font-semibold">{h.title} → {h.heading}</p><Text md={h.text} /></div>
                )) : <p className="text-xs text-muted-foreground">Nothing in the handbooks matches that.</p>)}
                {!hits && (
                  <>
                    {book.summary && <p className="text-sm">{book.summary}</p>}
                    {book.states.length > 0 && <p className="text-xs text-muted-foreground">States: {book.states.join(" → ")}</p>}
                    <ol className="space-y-3">
                      {book.steps.map((s, i) => (
                        <li key={s.id} className="rounded-md border p-2.5 space-y-1.5" data-testid={`handbook-step-${s.id}`}>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold">{i + 1}. {s.name}</span>
                            {s.who.length > 0 && <Badge variant={s.mine ? "default" : "secondary"} className="text-[10px]">{s.who.join(" / ")}</Badge>}
                            {(s.from.length > 0 || s.to) && <span className="text-[11px] text-muted-foreground">{s.from.join("/") || "start"} → {s.to ?? "same"}</span>}
                          </div>
                          <Text md={s.text} />
                          {s.ifFails && <p className="text-[11px] text-muted-foreground"><b>If it can't be done:</b> {s.ifFails}</p>}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </>
            )}
            {tab === "track" && book && !recordId && (
              records === null ? <Loader2 className="h-4 w-4 animate-spin" /> : records.length === 0 ? <p className="text-xs text-muted-foreground">No {book.record} records you can see yet.</p> : (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Choose a record to see where it stands and what comes next.</p>
                  {records.map((r) => (
                    <button key={r.id} onClick={() => loadTrack(r.id)} className="w-full flex items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-sm hover:bg-muted" data-testid={`handbook-record-${r.id}`}>
                      <span className="truncate">{r.label}</span><Badge variant="outline" className="text-[10px] shrink-0">{r.state ?? "—"}</Badge>
                    </button>
                  ))}
                </div>
              )
            )}
            {tab === "track" && recordId && (
              !track ? <Loader2 className="h-4 w-4 animate-spin" /> : (
                <div className="space-y-3">
                  <button onClick={() => { setRecordId(""); setTrack(null); }} className="text-xs text-muted-foreground flex items-center gap-1"><ArrowLeft className="h-3 w-3" />All records</button>
                  <div>
                    <p className="font-semibold text-sm">{track.record.label}</p>
                    <div className="flex flex-wrap gap-1 mt-1">{track.states.map((s: string) => <Badge key={s} variant={s === track.record.state ? "default" : "outline"} className="text-[10px]">{s}</Badge>)}</div>
                  </div>
                  <p className={`text-sm rounded-md p-2 ${track.decision.status === "ready" ? "bg-emerald-50 text-emerald-900" : track.decision.status === "blocked" ? "bg-amber-50 text-amber-900" : "bg-muted"}`} data-testid="text-handbook-decision">{track.decision.message}</p>
                  {track.steps.filter((s: any) => s.applies).map((s: any) => (
                    <div key={s.id} className="rounded-md border p-2.5 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium flex-1">{s.name}</span>
                        {s.who.length > 0 && <Badge variant={s.mine ? "default" : "secondary"} className="text-[10px]">{s.who.join(" / ")}</Badge>}
                      </div>
                      {s.checks.length > 0 && (
                        <ul className="space-y-0.5">{s.checks.map((c: any, i: number) => (
                          <li key={i} className="flex items-start gap-1.5 text-[11px]">
                            {c.ok === true ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> : c.ok === false ? <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" /> : <CircleDashed className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                            <span><code>{c.condition}</code> — {c.detail}</span>
                          </li>))}
                        </ul>
                      )}
                      {s.ready && s.mine && (s.actions > 0 || s.to) && runStep?.id !== s.id && <Button size="sm" className="h-7" onClick={() => startRun(s)} data-testid={`button-handbook-start-${s.id}`}><Play className="h-3 w-3 mr-1" />Do this step</Button>}
                      {s.ready && s.mine && !s.actions && !s.to && s.page && <p className="text-[11px] text-muted-foreground">Done on the {s.page} page.</p>}
                      {runStep?.id === s.id && (
                        <div className="space-y-2 rounded bg-muted/50 p-2">
                          {s.ask.map((a: any) => (
                            <label key={a.field} className="block space-y-0.5">
                              <span className="text-[11px] font-medium">{a.label}{a.required ? " *" : ""}</span>
                              {a.choices ? (
                                <select className="w-full h-8 rounded-md border bg-background px-2 text-sm" value={inputs[a.field] ?? ""} onChange={(e) => setInputs({ ...inputs, [a.field]: e.target.value })} data-testid={`input-handbook-${a.field}`}>
                                  <option value="">Choose…</option>
                                  {a.choices.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                </select>
                              ) : a.type === "textarea" ? (
                                <textarea className="w-full rounded-md border bg-background p-2 text-sm" rows={3} value={inputs[a.field] ?? ""} onChange={(e) => setInputs({ ...inputs, [a.field]: e.target.value })} data-testid={`input-handbook-${a.field}`} />
                              ) : (
                                <Input type={a.type === "number" ? "number" : a.type === "date" ? "date" : a.type === "email" ? "email" : "text"} className="h-8 text-sm" value={inputs[a.field] ?? ""} onChange={(e) => setInputs({ ...inputs, [a.field]: e.target.value })} data-testid={`input-handbook-${a.field}`} />
                              )}
                              {a.help && <span className="text-[10px] text-muted-foreground">{a.help}</span>}
                            </label>
                          ))}
                          <div className="flex gap-2 justify-end">
                            <Button size="sm" variant="ghost" className="h-7" onClick={() => setRunStep(null)}>Cancel</Button>
                            <Button size="sm" className="h-7" disabled={busy} onClick={run} data-testid={`button-handbook-run-${s.id}`}>{busy && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}{s.name}</Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {track.history.length > 0 && (
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold">Done through the handbook</p>
                      {track.history.map((h: any, i: number) => <p key={i} className="text-[11px] text-muted-foreground">{new Date(h.at).toLocaleString()} · {h.step} · {h.ok ? "done" : `failed: ${h.result?.error ?? ""}`}</p>)}
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </>
  );
}
