import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Search, Cpu } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface ModelOption {
  value: string;
  label: string;
  desc?: string;
  tier?: "fast" | "smart" | "reasoning";
}

export interface ModelGroup {
  provider: string;
  icon: string;
  color: string;
  models: ModelOption[];
}

export const MODEL_GROUPS: ModelGroup[] = [
  {
    provider: "OpenAI",
    icon: "openai",
    color: "text-emerald-600 dark:text-emerald-400",
    models: [
      { value: "gpt-4.1",       label: "GPT-4.1",        desc: "Latest, most capable",      tier: "smart" },
      { value: "gpt-4.1-mini",  label: "GPT-4.1 mini",   desc: "Fast & efficient",           tier: "fast" },
      { value: "gpt-4.1-nano",  label: "GPT-4.1 nano",   desc: "Fastest, lowest cost",       tier: "fast" },
      { value: "gpt-4o",        label: "GPT-4o",          desc: "Multimodal, powerful",       tier: "smart" },
      { value: "gpt-4o-mini",   label: "GPT-4o mini",     desc: "Affordable & capable",       tier: "fast" },
      { value: "o4-mini",       label: "o4-mini",          desc: "Compact reasoning",          tier: "reasoning" },
      { value: "o3",            label: "o3",               desc: "Advanced reasoning",         tier: "reasoning" },
      { value: "o1",            label: "o1",               desc: "Original reasoning model",   tier: "reasoning" },
      { value: "o1-mini",       label: "o1-mini",          desc: "Compact, reasoning",         tier: "reasoning" },
      { value: "gpt-4-turbo",   label: "GPT-4 Turbo",     desc: "High capability",            tier: "smart" },
    ],
  },
  {
    provider: "Anthropic",
    icon: "anthropic",
    color: "text-orange-600 dark:text-orange-400",
    models: [
      { value: "claude-sonnet-4-5",    label: "Claude Sonnet 4.5",   desc: "Latest Sonnet",       tier: "smart" },
      { value: "claude-opus-4-5",      label: "Claude Opus 4.5",     desc: "Most powerful",       tier: "smart" },
      { value: "claude-3-5-sonnet-20241022", label: "Claude 3.5 Sonnet", desc: "Balanced",         tier: "smart" },
      { value: "claude-3-5-haiku-20241022",  label: "Claude 3.5 Haiku",  desc: "Fast & affordable", tier: "fast" },
      { value: "claude-3-opus-20240229",     label: "Claude 3 Opus",      desc: "High intelligence", tier: "smart" },
    ],
  },
  {
    provider: "Google",
    icon: "google",
    color: "text-blue-600 dark:text-blue-400",
    models: [
      { value: "gemini-2.0-flash",       label: "Gemini 2.0 Flash",    desc: "Fast multimodal",    tier: "fast" },
      { value: "gemini-2.0-flash-lite",  label: "Gemini 2.0 Flash Lite", desc: "Fastest Google",   tier: "fast" },
      { value: "gemini-1.5-pro",         label: "Gemini 1.5 Pro",      desc: "Long context",       tier: "smart" },
      { value: "gemini-1.5-flash",       label: "Gemini 1.5 Flash",    desc: "Balanced",           tier: "fast" },
    ],
  },
  {
    provider: "Groq",
    icon: "groq",
    color: "text-rose-600 dark:text-rose-400",
    models: [
      { value: "llama-3.3-70b-versatile",  label: "Llama 3.3 70B",      desc: "Versatile, fast",  tier: "smart" },
      { value: "llama-3.1-8b-instant",     label: "Llama 3.1 8B",       desc: "Ultra fast",       tier: "fast" },
      { value: "mixtral-8x7b-32768",       label: "Mixtral 8x7B",       desc: "Long context",     tier: "smart" },
    ],
  },
  {
    provider: "xAI",
    icon: "xai",
    color: "text-neutral-600 dark:text-neutral-400",
    models: [
      { value: "grok-3",       label: "Grok 3",       desc: "Most capable",   tier: "smart" },
      { value: "grok-3-mini",  label: "Grok 3 Mini",  desc: "Fast & efficient", tier: "fast" },
      { value: "grok-2",       label: "Grok 2",       desc: "Balanced",       tier: "smart" },
    ],
  },
];

export function getModelLabel(value: string): string {
  for (const group of MODEL_GROUPS) {
    const m = group.models.find(m => m.value === value);
    if (m) return `${group.provider} / ${m.label}`;
  }
  return value;
}

export function getModelProvider(value: string): string {
  for (const group of MODEL_GROUPS) {
    if (group.models.some(m => m.value === value)) return group.provider;
  }
  return "OpenAI";
}

function ProviderIcon({ provider, className }: { provider: string; className?: string }) {
  const cls = cn("h-4 w-4 shrink-0", className);
  if (provider === "OpenAI") return (
    <svg className={cls} viewBox="0 0 24 24" fill="currentColor">
      <path d="M22.28 9.98a5.97 5.97 0 0 0-.52-4.91 6.07 6.07 0 0 0-6.53-2.91A6.04 6.04 0 0 0 10.68 0a6.07 6.07 0 0 0-5.78 4.2 6.04 6.04 0 0 0-4.03 2.93 6.07 6.07 0 0 0 .75 7.12 6.01 6.01 0 0 0 .52 4.91 6.07 6.07 0 0 0 6.53 2.91A6.03 6.03 0 0 0 13.32 24a6.07 6.07 0 0 0 5.79-4.2 6.03 6.03 0 0 0 4.02-2.93 6.07 6.07 0 0 0-.75-7.12zM13.32 22.5a4.53 4.53 0 0 1-2.91-1.05l.14-.08 4.83-2.79a.79.79 0 0 0 .4-.69v-6.82l2.04 1.18a.07.07 0 0 1 .04.06v5.64a4.56 4.56 0 0 1-4.54 4.55zm-9.76-4.18a4.53 4.53 0 0 1-.54-3.05l.14.08 4.83 2.79a.79.79 0 0 0 .8 0l5.9-3.4v2.36a.08.08 0 0 1-.03.06L9.8 20.01a4.56 4.56 0 0 1-6.24-1.69zm-1.27-10.5a4.52 4.52 0 0 1 2.37-1.99v5.74a.79.79 0 0 0 .4.68l5.88 3.4-2.04 1.18a.08.08 0 0 1-.07 0L4.4 13.9a4.56 4.56 0 0 1-.1-6.08zm16.75 3.91-5.9-3.4 2.04-1.18a.08.08 0 0 1 .07 0l4.64 2.68a4.55 4.55 0 0 1-.7 8.21V12.4a.79.79 0 0 0-.4-.68zm2.03-3.07-.14-.08-4.82-2.8a.79.79 0 0 0-.8 0L9.42 9.98V7.62a.08.08 0 0 1 .03-.06l4.64-2.68a4.55 4.55 0 0 1 6.77 4.72zM8.41 12.97l-2.04-1.18a.08.08 0 0 1-.04-.06V6.09a4.55 4.55 0 0 1 7.46-3.49l-.14.08-4.83 2.79a.79.79 0 0 0-.4.69v.01l-.01 6.8zm1.1-2.39 2.62-1.51 2.62 1.51v3.02l-2.62 1.51-2.62-1.51v-3.02z"/>
    </svg>
  );
  if (provider === "Anthropic") return (
    <svg className={cls} viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.3 1.7h-3.6L8.2 14l2.2 6.3L17.3 1.7zM6.7 1.7H3.1L9.6 20.3h3.6L6.7 1.7zM13.7 20.3h3.6l-6.5-18.6h-3.6l6.5 18.6z"/>
    </svg>
  );
  if (provider === "Google") return (
    <svg className={cls} viewBox="0 0 24 24" fill="currentColor">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
    </svg>
  );
  if (provider === "Groq") return (
    <svg className={cls} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-1-13h2v6h-2zm0 8h2v2h-2z"/>
    </svg>
  );
  return <Cpu className={cls} />;
}

const TIER_BADGE: Record<string, string> = {
  fast:      "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300",
  smart:     "bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300",
  reasoning: "bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300",
};

interface ModelSelectorProps {
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  "data-testid"?: string;
}

export function ModelSelector({ value, onValueChange, disabled, className, "data-testid": testId }: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [expandedProvider, setExpandedProvider] = useState<string | null>(null);

  const filtered = MODEL_GROUPS.map(g => ({
    ...g,
    models: search.trim()
      ? g.models.filter(m =>
          m.value.toLowerCase().includes(search.toLowerCase()) ||
          m.label.toLowerCase().includes(search.toLowerCase()) ||
          g.provider.toLowerCase().includes(search.toLowerCase())
        )
      : g.models,
  })).filter(g => g.models.length > 0);

  const displayLabel = getModelLabel(value);
  const providerForValue = getModelProvider(value);
  const groupForValue = MODEL_GROUPS.find(g => g.provider === providerForValue);

  return (
    <Popover open={open} onOpenChange={o => { setOpen(o); if (!o) setSearch(""); }}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          data-testid={testId}
          className={cn("w-full justify-between font-normal h-9 text-sm px-3", className)}
        >
          <span className="flex items-center gap-2 min-w-0">
            {groupForValue && (
              <ProviderIcon provider={groupForValue.provider} className={cn("h-3.5 w-3.5", groupForValue.color)} />
            )}
            <span className="truncate">{displayLabel}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground ml-1" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[340px] p-0 shadow-lg" align="start">
        <div className="p-2 border-b">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Search models…"
              value={search}
              onChange={e => { setSearch(e.target.value); setExpandedProvider(null); }}
              className="pl-8 h-8 text-xs"
              data-testid="input-model-search"
            />
          </div>
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          {filtered.map(group => {
            const isExpanded = search.trim() || expandedProvider === group.provider;
            return (
              <div key={group.provider}>
                <button
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold hover:bg-muted/60 transition-colors"
                  onClick={() => setExpandedProvider(isExpanded && !search.trim() ? null : group.provider)}
                >
                  <ProviderIcon provider={group.provider} className={cn("h-3.5 w-3.5", group.color)} />
                  <span className={group.color}>{group.provider}</span>
                  <span className="ml-auto text-muted-foreground text-[10px]">{group.models.length} models</span>
                  {!search.trim() && (
                    <ChevronRight className={cn("h-3 w-3 text-muted-foreground transition-transform", isExpanded && "rotate-90")} />
                  )}
                </button>
                {isExpanded && group.models.map(model => (
                  <button
                    key={model.value}
                    className={cn(
                      "w-full flex items-center gap-2 px-4 py-2 text-xs hover:bg-muted/60 transition-colors text-left",
                      value === model.value && "bg-primary/5"
                    )}
                    onClick={() => { onValueChange(model.value); setOpen(false); setSearch(""); setExpandedProvider(null); }}
                    data-testid={`model-option-${model.value}`}
                  >
                    <span className="flex-1 min-w-0">
                      <span className="font-medium block truncate">{model.label}</span>
                      {model.desc && <span className="text-muted-foreground text-[10px]">{model.desc}</span>}
                    </span>
                    {model.tier && (
                      <span className={cn("text-[9px] font-semibold px-1.5 py-0.5 rounded-full shrink-0", TIER_BADGE[model.tier])}>
                        {model.tier}
                      </span>
                    )}
                    {value === model.value && <Check className="h-3 w-3 text-primary shrink-0" />}
                  </button>
                ))}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-6">No models found</p>
          )}
        </div>
        <div className="border-t px-3 py-2 text-[10px] text-muted-foreground">
          Non-OpenAI models require additional API key configuration
        </div>
      </PopoverContent>
    </Popover>
  );
}
