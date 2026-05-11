import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Wand2, Loader2, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

type GenerateType = "system-prompt" | "step-prompt" | "page-description";

interface GenerateWithAIProps {
  onGenerate: (text: string) => void;
  type: GenerateType;
  context?: string;
  className?: string;
}

const PLACEHOLDERS: Record<GenerateType, string> = {
  "system-prompt": "e.g. An HR specialist that screens resumes, checks candidate qualifications and shortlists top 5 candidates based on job requirements...",
  "step-prompt": "e.g. Fetch all pending leave requests for the current month, validate against policy rules, and flag any exceptions...",
  "page-description": "e.g. An employee onboarding form with personal details, emergency contact, bank information, and document upload sections...",
};

const LABELS: Record<GenerateType, string> = {
  "system-prompt": "Describe what this agent should do",
  "step-prompt": "Describe what this step should accomplish",
  "page-description": "Describe the page you want to generate",
};

export function GenerateWithAI({ onGenerate, type, context, className }: GenerateWithAIProps) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) setTimeout(() => textareaRef.current?.focus(), 80);
  }, [open]);

  async function handleGenerate() {
    if (!instruction.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest("POST", "/api/ai/generate-prompt", {
        type,
        instruction: instruction.trim(),
        context: context || "",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Generation failed");
      onGenerate(data.text);
      setOpen(false);
      setInstruction("");
    } catch (err: any) {
      setError(err.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={className}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-2.5 text-xs text-violet-600 dark:text-violet-400 hover:text-violet-700 dark:hover:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 gap-1.5"
        onClick={() => { setOpen(v => !v); setError(null); }}
        data-testid="button-generate-with-ai"
      >
        <Wand2 className="h-3 w-3" />
        Generate with AI
        {open ? <ChevronUp className="h-3 w-3 opacity-60" /> : <ChevronDown className="h-3 w-3 opacity-60" />}
      </Button>

      {open && (
        <div className="mt-2 rounded-lg border border-violet-200 dark:border-violet-800 bg-violet-50/60 dark:bg-violet-950/20 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-violet-700 dark:text-violet-300">
            <Sparkles className="h-3.5 w-3.5" />
            {LABELS[type]}
          </div>
          <Textarea
            ref={textareaRef}
            value={instruction}
            onChange={e => setInstruction(e.target.value)}
            placeholder={PLACEHOLDERS[type]}
            rows={3}
            className="text-sm resize-none bg-white dark:bg-background border-violet-200 dark:border-violet-800 focus-visible:ring-violet-400"
            onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !loading) handleGenerate(); }}
            data-testid="input-generate-with-ai-instruction"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex items-center justify-between">
            <p className="text-[10px] text-muted-foreground">⌘ Enter to generate</p>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setOpen(false); setInstruction(""); setError(null); }}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 text-xs bg-violet-600 hover:bg-violet-700 text-white gap-1.5"
                onClick={handleGenerate}
                disabled={!instruction.trim() || loading}
                data-testid="button-generate-with-ai-submit"
              >
                {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
                {loading ? "Generating…" : "Generate"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
