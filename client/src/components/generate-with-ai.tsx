import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Wand2, Loader2, Send, Check } from "lucide-react";

type GenerateType = "system-prompt" | "step-prompt" | "page-description";

interface Message {
  role: "assistant" | "user";
  content: string;
}

const GREETINGS: Record<GenerateType, string> = {
  "system-prompt": "What kind of agent would you like to build? I can help you write the agent goal, role, and instructions!",
  "step-prompt": "What should this workflow step accomplish? Describe it briefly and I'll write a clear, actionable step prompt for you!",
  "page-description": "What page would you like to create? Tell me what it should do and I'll write a detailed description for the AI page builder!",
};

interface GenerateWithAIProps {
  onGenerate: (text: string) => void;
  type: GenerateType;
  context?: string;
  className?: string;
}

export function GenerateWithAI({ onGenerate, type, context, className }: GenerateWithAIProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [lastGenerated, setLastGenerated] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setMessages([{ role: "assistant", content: GREETINGS[type] }]);
      setLastGenerated(null);
      setInput("");
      setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [open, type]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function handleSend() {
    if (!input.trim() || loading) return;
    const userMsg = input.trim();
    setInput("");
    const updatedMessages: Message[] = [...messages, { role: "user", content: userMsg }];
    setMessages(updatedMessages);
    setLoading(true);
    try {
      // Skip the initial greeting (index 0) — it's UI-only, not a real AI response.
      // Send only actual user↔AI exchanges that preceded the current user message.
      const historyToSend = updatedMessages.slice(1, -1);
      const payload = JSON.stringify({
        type,
        instruction: userMsg,
        context: context || "",
        history: historyToSend,
      });
      console.log("[GenerateWithAI] sending request, payload size:", payload.length);
      const res = await fetch("/api/ai/generate-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      console.log("[GenerateWithAI] response status:", res.status);
      // Read as text first to avoid "string did not match" browser JSON parse errors
      const rawText = await res.text();
      console.log("[GenerateWithAI] raw response (first 200):", rawText.substring(0, 200));
      let data: any;
      try {
        data = JSON.parse(rawText);
      } catch (parseErr: any) {
        console.error("[GenerateWithAI] JSON parse failed:", parseErr.message, "| raw:", rawText.substring(0, 300));
        throw new Error(res.ok ? "Invalid response from server" : `Server error (${res.status})`);
      }
      if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
      setMessages(prev => [...prev, { role: "assistant", content: data.text }]);
      setLastGenerated(data.text);
    } catch (err: any) {
      console.error("[GenerateWithAI] error:", err.name, err.message);
      setMessages(prev => [...prev, { role: "assistant", content: `Sorry, something went wrong: ${err.message}` }]);
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }

  function handleUse() {
    if (!lastGenerated) return;
    // Call parent callback FIRST, then close — no async gap, no timeout
    onGenerate(lastGenerated);
    setOpen(false);
  }

  return (
    <div className={className}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-2.5 text-xs text-violet-600 dark:text-violet-400 hover:text-violet-700 dark:hover:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40 gap-1.5"
        onClick={() => setOpen(true)}
        data-testid="button-generate-with-ai"
      >
        <Wand2 className="h-3 w-3" />
        Generate with AI
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[560px] p-0 gap-0 flex flex-col overflow-hidden" style={{ height: "540px" }}>
          <DialogHeader className="px-6 py-4 border-b shrink-0">
            <DialogTitle className="text-base font-semibold">Prompt Builder</DialogTitle>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 bg-muted/20 min-h-0">
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === "assistant"
                      ? "bg-card border border-border/60 text-foreground shadow-sm"
                      : "bg-primary text-primary-foreground"
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}

            {loading && (
              <div className="flex justify-start">
                <div className="bg-card border border-border/60 rounded-2xl px-4 py-3 shadow-sm flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Writing…</span>
                </div>
              </div>
            )}

            {lastGenerated && !loading && (
              <div className="flex justify-center pt-1 pb-1">
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5 text-white bg-violet-600 hover:bg-violet-700"
                  onClick={handleUse}
                  data-testid="button-use-generated-prompt"
                >
                  <Check className="h-3.5 w-3.5" />
                  Use this prompt
                </Button>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <div className="shrink-0 px-4 py-3 border-t bg-background">
            <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/50 transition-all shadow-sm">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                placeholder="Type your query here..."
                className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground min-w-0"
                onKeyDown={e => { if (e.key === "Enter" && !loading) handleSend(); }}
                data-testid="input-generate-with-ai-instruction"
              />
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="h-8 w-8 shrink-0 rounded-lg"
                onClick={handleSend}
                disabled={!input.trim() || loading}
                data-testid="button-generate-with-ai-submit"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
