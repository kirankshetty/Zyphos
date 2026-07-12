import { useState, useRef, useEffect, useCallback } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  Bot,
  GitFork,
  Cable,
  LayoutTemplate,
  ArrowRight,
  Zap,
  Shield,
  Layers,
  CheckCircle2,
  ChevronRight,
  Sparkles,
  Lock,
  Database,
  Activity,
  Globe,
  FileCheck,
  ShieldCheck,
  SendHorizonal,
  MessageSquare,
  AlertCircle,
  Loader2,
  ChevronDown,
  X,
  Users,
  Workflow,
  Plug,
  Monitor,
  BarChart3,
  HardDrive,
  Building2,
  KeyRound,
  Wand2,
  CircleDot,
  RefreshCw,
  CreditCard,
  Calculator,
  BookOpen,
  HelpCircle,
  Mail,
  Calendar,
  Clock,
  Briefcase,
  Search,
  TrendingUp,
  FolderOpen,
} from "lucide-react";

const FEATURES = [
  {
    icon: Bot,
    title: "AI Agents",
    description:
      "Deploy intelligent agents that reason, plan, and execute tasks autonomously. Connect to any data source and automate complex workflows.",
    color: "text-violet-500",
    bg: "bg-violet-50 dark:bg-violet-950/30",
  },
  {
    icon: GitFork,
    title: "Orchestrator",
    description:
      "Design multi-step workflows with conditional logic, parallel execution, and error handling. Build pipelines that span services and systems.",
    color: "text-blue-500",
    bg: "bg-blue-50 dark:bg-blue-950/30",
  },
  {
    icon: Cable,
    title: "API Integrators",
    description:
      "Connect to any REST or GraphQL API with a Postman-like interface. Manage credentials, test requests, and bind APIs to your app events.",
    color: "text-emerald-500",
    bg: "bg-emerald-50 dark:bg-emerald-950/30",
  },
  {
    icon: LayoutTemplate,
    title: "Page Builder",
    description:
      "Build dynamic pages and dashboards without writing frontend code. Compose sections, bind data, and publish — all within the platform.",
    color: "text-amber-500",
    bg: "bg-amber-50 dark:bg-amber-950/30",
  },
];

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Connect your data & APIs",
    description:
      "Use the Integrators module to link any external service or internal API in minutes.",
  },
  {
    step: "02",
    title: "Build workflows & agents",
    description:
      "Orchestrate multi-step pipelines and deploy AI agents that act on your behalf.",
  },
  {
    step: "03",
    title: "Publish your app",
    description:
      "Use the Page Builder to compose pages and ship a fully functional app to your users.",
  },
];

const MAX_QUESTIONS = 5;

const SUGGESTED_QUESTIONS = [
  "What modules does Zyphos offer?",
  "How do I get access to Zyphos?",
  "What is the Orchestrator module?",
  "Is Zyphos GDPR compliant?",
  "How do AI Agents work in Zyphos?",
];

interface QAItem {
  question: string;
  answer: string;
  offTopic: boolean;
}

function FaqAssistant() {
  const [question, setQuestion] = useState("");
  const [qaList, setQaList] = useState<QAItem[]>([]);
  const [used, setUsed] = useState(0);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const remaining = MAX_QUESTIONS - used;
  const exhausted = used >= MAX_QUESTIONS;

  const ask = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading || exhausted) return;
    setLoading(true);
    setQuestion("");
    try {
      const res = await fetch("/api/faq-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = await res.json();
      setQaList((prev) => [
        ...prev,
        {
          question: trimmed,
          answer: res.ok ? data.answer : (data.message || "Something went wrong. Please try again."),
          offTopic: res.ok ? data.offTopic : false,
        },
      ]);
      setUsed((u) => u + 1);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
    } catch {
      setQaList((prev) => [...prev, { question: trimmed, answer: "Network error. Please try again.", offTopic: false }]);
      setUsed((u) => u + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="py-24 px-6 bg-[#09090b]" id="faq-assistant">
      <div className="max-w-3xl mx-auto">
        {/* Heading */}
        <div className="text-center mb-10 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-medium mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            AI-Powered
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
            Have questions? Ask our assistant
          </h2>
          <p className="text-white/50 text-sm">
            Get instant answers about Zyphos — modules, access, security, and more.
          </p>
        </div>

        {/* Assistant card */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur overflow-hidden">
          {/* Q&A list */}
          {qaList.length > 0 && (
            <div className="divide-y divide-white/5 max-h-[480px] overflow-y-auto">
              {qaList.map((item, i) => (
                <div key={i} className="px-6 py-5 space-y-3">
                  {/* Question */}
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                      <MessageSquare className="w-3 h-3 text-primary" />
                    </div>
                    <p className="text-sm font-medium text-white/90">{item.question}</p>
                  </div>
                  {/* Answer */}
                  <div className="flex items-start gap-3">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${item.offTopic ? "bg-amber-500/20" : "bg-emerald-500/10"}`}>
                      {item.offTopic
                        ? <AlertCircle className="w-3 h-3 text-amber-400" />
                        : <Sparkles className="w-3 h-3 text-emerald-400" />
                      }
                    </div>
                    <p className={`text-sm leading-relaxed ${item.offTopic ? "text-amber-300/80" : "text-white/70"}`}>
                      {item.answer}
                    </p>
                  </div>
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
          )}

          {/* Empty state / suggestions */}
          {qaList.length === 0 && (
            <div className="px-6 pt-8 pb-4">
              <p className="text-xs font-medium text-white/30 uppercase tracking-widest mb-3">Suggested questions</p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_QUESTIONS.map((sq) => (
                  <button
                    key={sq}
                    onClick={() => ask(sq)}
                    disabled={loading}
                    className="text-xs px-3 py-1.5 rounded-full border border-white/10 text-white/50 hover:text-white/80 hover:border-white/20 transition-colors"
                    data-testid={`button-suggested-${sq.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "")}`}
                  >
                    {sq}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Divider */}
          <div className="border-t border-white/5" />

          {/* Input area */}
          <div className="px-6 py-4">
            {exhausted ? (
              <div className="flex items-center gap-2.5 text-sm text-white/40">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  You've used all {MAX_QUESTIONS} questions for this session.{" "}
                  <button
                    onClick={() => { setQaList([]); setUsed(0); }}
                    className="text-primary hover:underline"
                    data-testid="button-reset-faq"
                  >
                    Start a new session
                  </button>
                </span>
              </div>
            ) : (
              <form
                onSubmit={(e) => { e.preventDefault(); ask(question); }}
                className="flex items-center gap-3"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask anything about Zyphos…"
                  maxLength={500}
                  disabled={loading}
                  className="flex-1 bg-transparent border-none outline-none text-sm text-white/80 placeholder:text-white/25 disabled:opacity-50"
                  data-testid="input-faq-question"
                />
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-[11px] text-white/20 tabular-nums">
                    {remaining}/{MAX_QUESTIONS}
                  </span>
                  <button
                    type="submit"
                    disabled={loading || !question.trim()}
                    className="w-8 h-8 rounded-full bg-primary/80 hover:bg-primary flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    data-testid="button-faq-send"
                  >
                    {loading
                      ? <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                      : <SendHorizonal className="w-3.5 h-3.5 text-white" />
                    }
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Disclaimer */}
        <p className="text-center text-xs text-white/20 mt-4">
          Responses are AI-generated and limited to Zyphos topics.
        </p>
      </div>
    </section>
  );
}

function toSlug(val: string) {
  return val.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
}

function RegisterDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { toast } = useToast();
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [shortCodeEdited, setShortCodeEdited] = useState(false);
  const [codeStatus, setCodeStatus] = useState<"idle" | "checking" | "available" | "taken">("idle");
  const checkRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [form, setForm] = useState({
    name: "",
    email: "",
    company: "",
    shortCode: "",
    mobile: "",
    designation: "",
    message: "",
  });

  const checkCode = useCallback((code: string) => {
    if (!code) { setCodeStatus("idle"); return; }
    setCodeStatus("checking");
    if (checkRef.current) clearTimeout(checkRef.current);
    checkRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-shortcode/${encodeURIComponent(code)}`);
        const data = await res.json();
        setCodeStatus(data.available ? "available" : "taken");
      } catch {
        setCodeStatus("idle");
      }
    }, 500);
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === "shortCode") {
      const slug = toSlug(value);
      setShortCodeEdited(true);
      setForm((f) => ({ ...f, shortCode: slug }));
      checkCode(slug);
    } else if (name === "company" && !shortCodeEdited) {
      const slug = toSlug(value);
      setForm((f) => ({ ...f, company: value, shortCode: slug }));
      checkCode(slug);
    } else {
      setForm((f) => ({ ...f, [name]: value }));
    }
  };

  useEffect(() => {
    if (!open) {
      setTimeout(() => {
        setSubmitted(false);
        setShortCodeEdited(false);
        setCodeStatus("idle");
        setForm({ name: "", email: "", company: "", shortCode: "", mobile: "", designation: "", message: "" });
      }, 300);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim() || !form.company.trim() || !form.shortCode.trim()) return;
    if (codeStatus === "taken") return;
    setLoading(true);
    try {
      await apiRequest("POST", "/api/register", form);
      setSubmitted(true);
    } catch (err: any) {
      const msg = err?.message || "";
      if (msg.startsWith("409:") || msg.includes("already registered")) {
        setCodeStatus("taken");
        toast({
          title: "Company URL already taken",
          description: "This company URL is already registered. Please choose a different one.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Something went wrong",
          description: "Please try again or contact support.",
          variant: "destructive",
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleClose = (v: boolean) => {
    onOpenChange(v);
  };

  const canSubmit = !loading && form.name.trim() && form.email.trim() && form.company.trim() && form.shortCode.trim() && codeStatus !== "taken" && codeStatus !== "checking";

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-register">
        {submitted ? (
          <div className="py-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/40 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7 text-emerald-600" />
            </div>
            <DialogTitle className="text-xl">Request received</DialogTitle>
            <p className="text-sm text-muted-foreground">
              Thanks, <strong>{form.name}</strong>! A super administrator will
              review your request and reach out to{" "}
              <strong>{form.email}</strong> shortly.
            </p>
            <Button
              className="w-full mt-2"
              onClick={() => handleClose(false)}
              data-testid="button-close-success"
            >
              Done
            </Button>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle data-testid="text-register-title">
                Request access
              </DialogTitle>
              <DialogDescription>
                Tell us about yourself and your company. A super admin will review your request and create your account.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 pt-1">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="reg-name">
                    Full name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="reg-name"
                    name="name"
                    value={form.name}
                    onChange={handleChange}
                    placeholder="Jane Smith"
                    required
                    data-testid="input-reg-name"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reg-email">
                    Email <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="reg-email"
                    name="email"
                    type="email"
                    value={form.email}
                    onChange={handleChange}
                    placeholder="jane@company.com"
                    required
                    data-testid="input-reg-email"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reg-company">
                  Company / Organisation <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="reg-company"
                  name="company"
                  value={form.company}
                  onChange={handleChange}
                  placeholder="Acme Corp"
                  required
                  data-testid="input-reg-company"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reg-shortcode">
                  Company URL <span className="text-destructive">*</span>
                </Label>
                <div className="flex items-center gap-0">
                  <span className="inline-flex items-center px-3 h-9 rounded-l-md border border-r-0 border-input bg-muted text-muted-foreground text-sm select-none shrink-0">
                    {window.location.host}/
                  </span>
                  <div className="relative flex-1">
                    <Input
                      id="reg-shortcode"
                      name="shortCode"
                      value={form.shortCode}
                      onChange={handleChange}
                      placeholder="acme-corp"
                      required
                      className="rounded-l-none pr-8"
                      data-testid="input-reg-shortcode"
                    />
                    {codeStatus === "checking" && (
                      <Loader2 className="absolute right-2 top-2.5 h-4 w-4 animate-spin text-muted-foreground" />
                    )}
                    {codeStatus === "available" && (
                      <CheckCircle2 className="absolute right-2 top-2.5 h-4 w-4 text-emerald-500" />
                    )}
                    {codeStatus === "taken" && (
                      <AlertCircle className="absolute right-2 top-2.5 h-4 w-4 text-destructive" />
                    )}
                  </div>
                </div>
                {codeStatus === "taken" && (
                  <p className="text-xs text-destructive" data-testid="text-shortcode-taken">
                    This URL is already taken. Please choose a different one.
                  </p>
                )}
                {codeStatus === "available" && (
                  <p className="text-xs text-emerald-600" data-testid="text-shortcode-available">
                    Available — this will be your login URL
                  </p>
                )}
                {codeStatus === "idle" && form.shortCode && (
                  <p className="text-xs text-muted-foreground">
                    Your team will log in at <strong>{window.location.host}/{form.shortCode}</strong>
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="reg-mobile">Mobile</Label>
                  <Input
                    id="reg-mobile"
                    name="mobile"
                    value={form.mobile}
                    onChange={handleChange}
                    placeholder="+1 555 000 0000"
                    data-testid="input-reg-mobile"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reg-designation">Role / Designation</Label>
                  <Input
                    id="reg-designation"
                    name="designation"
                    value={form.designation}
                    onChange={handleChange}
                    placeholder="e.g. Product Manager"
                    data-testid="input-reg-designation"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reg-message">What do you want to build?</Label>
                <Textarea
                  id="reg-message"
                  name="message"
                  value={form.message}
                  onChange={handleChange}
                  placeholder="Brief description of your use case..."
                  rows={3}
                  data-testid="input-reg-message"
                />
              </div>
              <Button
                type="submit"
                className="w-full"
                disabled={!canSubmit}
                data-testid="button-submit-register"
              >
                {loading ? "Submitting…" : "Request access"}
                {!loading && <ArrowRight className="ml-2 h-4 w-4" />}
              </Button>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const SOLUTIONS_ITEMS = [
  {
    label: "People & HR",
    icon: Users,
    desc: "Employee lifecycle, payroll, leave, attendance, recruitment",
    href: "#features",
  },
  {
    label: "Operations",
    icon: Workflow,
    desc: "Orchestration, workflows, process automation, execution logs",
    href: "#features",
  },
  {
    label: "Finance",
    icon: CreditCard,
    desc: "Billing, invoicing, cost tracking, credit management",
    href: "#features",
  },
  {
    label: "Sales & CRM",
    icon: TrendingUp,
    desc: "Pipeline management, deals, customer engagement",
    href: "#features",
  },
  {
    label: "Projects",
    icon: FolderOpen,
    desc: "Project tracking, resource allocation, timelines",
    href: "#features",
  },
  {
    label: "Communications",
    icon: Mail,
    desc: "Email service, notifications, helpdesk, announcements",
    href: "#features",
  },
];

const INDUSTRY_ITEMS = [
  { label: "Technology", icon: Monitor, desc: "Built for SaaS and tech teams" },
  { label: "Professional Services", icon: Briefcase, desc: "Consulting, legal, agency workflows" },
  { label: "Healthcare", icon: Activity, desc: "Compliance-first operations" },
  { label: "Retail & Commerce", icon: Building2, desc: "Store operations and workforce" },
];

const PLATFORM_CORE = [
  {
    label: "AI Agents",
    icon: Bot,
    desc: "Intelligent agents that reason, plan, and execute",
    href: "#features",
  },
  {
    label: "Orchestrator",
    icon: GitFork,
    desc: "Multi-step workflow engine with conditional logic",
    href: "#features",
  },
  {
    label: "Integrators",
    icon: Plug,
    desc: "Connect any REST, GraphQL, or database source",
    href: "#features",
  },
  {
    label: "Page Builder",
    icon: LayoutTemplate,
    desc: "Build pages and dashboards without frontend code",
    href: "#features",
  },
  {
    label: "App Builder",
    icon: Monitor,
    desc: "Generate full applications from natural language",
    href: "#features",
  },
  {
    label: "Data Repositories",
    icon: HardDrive,
    desc: "Connect lakes, run analytics, build semantic layers",
    href: "#features",
  },
];

const PLATFORM_ENTERPRISE = [
  { label: "RBAC & Security", icon: Shield, desc: "Granular role-based access control" },
  { label: "Multi-tenancy", icon: Layers, desc: "Company and sub-company isolation" },
  { label: "Observability", icon: BarChart3, desc: "Logs, metrics, and health monitoring" },
  { label: "Self-healing", icon: RefreshCw, desc: "Auto-recovery and anomaly detection" },
];

function MegaMenu({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    if (open) {
      document.addEventListener("mousedown", onClick);
      return () => document.removeEventListener("mousedown", onClick);
    }
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      className="absolute top-full left-0 mt-2 w-[640px] rounded-xl border border-white/10 bg-[#0f0f12] shadow-2xl shadow-black/50 overflow-hidden z-50"
    >
      {children}
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  desc,
  href,
  onClick,
}: {
  icon: React.ElementType;
  label: string;
  desc: string;
  href?: string;
  onClick?: () => void;
}) {
  const content = (
    <div className="flex items-start gap-3 p-3 rounded-lg hover:bg-white/5 transition-colors cursor-pointer group">
      <div className="w-8 h-8 rounded-md bg-white/5 flex items-center justify-center shrink-0 group-hover:bg-primary/15 transition-colors">
        <Icon className="w-4 h-4 text-white/60 group-hover:text-primary transition-colors" />
      </div>
      <div>
        <div className="text-sm font-medium text-white/90 group-hover:text-white">{label}</div>
        <div className="text-xs text-white/40 mt-0.5 leading-relaxed">{desc}</div>
      </div>
    </div>
  );
  if (href) {
    return (
      <a href={href} onClick={onClick}>
        {content}
      </a>
    );
  }
  return <div onClick={onClick}>{content}</div>;
}

function MobileMenuSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [tab, setTab] = useState<"solutions" | "platform">("solutions");
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex">
      <div className="absolute inset-0 bg-black/60" onClick={() => onOpenChange(false)} />
      <div className="relative ml-auto w-full max-w-sm h-full bg-[#0f0f12] border-l border-white/10 overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <span className="text-white font-semibold">Menu</span>
          <button onClick={() => onOpenChange(false)} className="text-white/50 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 space-y-2">
          <div className="flex gap-2 mb-4">
            <button
              onClick={() => setTab("solutions")}
              className={`flex-1 text-xs font-medium px-3 py-2 rounded-lg ${
                tab === "solutions" ? "bg-primary/15 text-primary" : "bg-white/5 text-white/50"
              }`}
            >
              Solutions
            </button>
            <button
              onClick={() => setTab("platform")}
              className={`flex-1 text-xs font-medium px-3 py-2 rounded-lg ${
                tab === "platform" ? "bg-primary/15 text-primary" : "bg-white/5 text-white/50"
              }`}
            >
              Platform
            </button>
          </div>
          {tab === "solutions" && (
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 px-3 pt-2">Business Functions</p>
              {SOLUTIONS_ITEMS.map((item) => (
                <MenuItem key={item.label} {...item} onClick={() => onOpenChange(false)} />
              ))}
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 px-3 pt-4">By Industry</p>
              {INDUSTRY_ITEMS.map((item) => (
                <MenuItem key={item.label} {...item} onClick={() => onOpenChange(false)} />
              ))}
            </div>
          )}
          {tab === "platform" && (
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 px-3 pt-2">Core Platform</p>
              {PLATFORM_CORE.map((item) => (
                <MenuItem key={item.label} {...item} onClick={() => onOpenChange(false)} />
              ))}
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 px-3 pt-4">Enterprise</p>
              {PLATFORM_ENTERPRISE.map((item) => (
                <MenuItem key={item.label} {...item} onClick={() => onOpenChange(false)} />
              ))}
            </div>
          )}
          <div className="pt-4 border-t border-white/10 space-y-2">
            <a href="#pricing" onClick={() => onOpenChange(false)}>
              <div className="px-3 py-2 text-sm text-white/70 hover:text-white rounded-lg hover:bg-white/5 transition-colors">
                Pricing
              </div>
            </a>
            <Link href="/super-admin">
              <div className="px-3 py-2 text-sm text-white/70 hover:text-white rounded-lg hover:bg-white/5 transition-colors">
                Login
              </div>
            </Link>
            <Button className="w-full mt-2" onClick={() => onOpenChange(false)}>
              Register
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Navbar({ onRegister }: { onRegister: () => void }) {
  const [menu, setMenu] = useState<"solutions" | "platform" | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeAll = () => setMenu(null);

  return (
    <>
      <header className="fixed top-0 inset-x-0 z-50 border-b border-white/10 bg-[#09090b]/95 backdrop-blur supports-[backdrop-filter]:bg-[#09090b]/80">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          {/* Logo */}
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-primary flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <span className="text-white font-semibold text-base tracking-tight" data-testid="text-logo">
              Zyphos
            </span>
          </div>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-1">
            {/* Solutions */}
            <div className="relative">
              <button
                onClick={() => setMenu(menu === "solutions" ? null : "solutions")}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  menu === "solutions" ? "text-white bg-white/10" : "text-white/70 hover:text-white hover:bg-white/5"
                }`}
              >
                Solutions
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menu === "solutions" ? "rotate-180" : ""}`} />
              </button>
              <MegaMenu open={menu === "solutions"} onClose={closeAll}>
                <div className="p-5 grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 mb-3">Business Functions</p>
                    <div className="space-y-1">
                      {SOLUTIONS_ITEMS.map((item) => (
                        <MenuItem key={item.label} {...item} onClick={closeAll} />
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 mb-3">By Industry</p>
                    <div className="space-y-1">
                      {INDUSTRY_ITEMS.map((item) => (
                        <MenuItem key={item.label} {...item} onClick={closeAll} />
                      ))}
                    </div>
                  </div>
                </div>
              </MegaMenu>
            </div>

            {/* Platform */}
            <div className="relative">
              <button
                onClick={() => setMenu(menu === "platform" ? null : "platform")}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  menu === "platform" ? "text-white bg-white/10" : "text-white/70 hover:text-white hover:bg-white/5"
                }`}
              >
                Platform
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menu === "platform" ? "rotate-180" : ""}`} />
              </button>
              <MegaMenu open={menu === "platform"} onClose={closeAll}>
                <div className="p-5 grid grid-cols-2 gap-6">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 mb-3">Core Platform</p>
                    <div className="space-y-1">
                      {PLATFORM_CORE.map((item) => (
                        <MenuItem key={item.label} {...item} onClick={closeAll} />
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-white/30 mb-3">Enterprise</p>
                    <div className="space-y-1">
                      {PLATFORM_ENTERPRISE.map((item) => (
                        <MenuItem key={item.label} {...item} onClick={closeAll} />
                      ))}
                    </div>
                  </div>
                </div>
              </MegaMenu>
            </div>

            {/* Pricing */}
            <a
              href="#pricing"
              className="px-3 py-1.5 rounded-md text-sm font-medium text-white/70 hover:text-white hover:bg-white/5 transition-colors"
            >
              Pricing
            </a>
          </div>

          {/* Desktop actions */}
          <div className="hidden md:flex items-center gap-2">
            <Link href="/super-admin">
              <Button
                variant="ghost"
                size="sm"
                className="text-white/80 hover:text-white hover:bg-white/10"
                data-testid="button-login"
              >
                Login
              </Button>
            </Link>
            <Button
              size="sm"
              onClick={onRegister}
              data-testid="button-register"
            >
              Register
            </Button>
          </div>

          {/* Mobile hamburger */}
          <button
            className="md:hidden text-white/70 hover:text-white p-1"
            onClick={() => setMobileOpen(true)}
          >
            <div className="w-5 h-0.5 bg-current mb-1" />
            <div className="w-5 h-0.5 bg-current mb-1" />
            <div className="w-5 h-0.5 bg-current" />
          </button>
        </div>
      </header>

      <MobileMenuSheet open={mobileOpen} onOpenChange={setMobileOpen} />
    </>
  );
}

export default function HomePage() {
  const [registerOpen, setRegisterOpen] = useState(false);

  return (
    <div className="min-h-screen bg-white dark:bg-[#09090b] text-[#0f172a] dark:text-white">
      <Navbar onRegister={() => setRegisterOpen(true)} />

      {/* Hero */}
      <section className="pt-32 pb-24 px-6 bg-[#09090b] relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,hsl(217_91%_35%/0.25),transparent)]" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,hsl(220_13%_20%/0.15)_1px,transparent_1px),linear-gradient(to_bottom,hsl(220_13%_20%/0.15)_1px,transparent_1px)] bg-[size:32px_32px]" />
        <div className="relative max-w-4xl mx-auto text-center space-y-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/10 bg-white/5 text-xs text-white/60 font-medium" data-testid="badge-hero">
            <Zap className="w-3 h-3 text-primary" />
            AI-powered app development platform
          </div>
          <h1
            className="text-5xl sm:text-6xl lg:text-7xl font-bold text-white leading-[1.08] tracking-tight"
            data-testid="text-hero-headline"
          >
            Build any app,
            <br />
            <span className="text-primary">without limits.</span>
          </h1>
          <p
            className="text-lg text-white/50 max-w-2xl mx-auto leading-relaxed"
            data-testid="text-hero-subheadline"
          >
            Zyphos gives functional and technical teams the building blocks to
            create, automate, and deploy production-grade apps — powered by AI
            agents, workflow orchestration, and API integrations.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <Button
              size="lg"
              className="gap-2 px-6"
              onClick={() => setRegisterOpen(true)}
              data-testid="button-hero-cta"
            >
              Request access <ArrowRight className="w-4 h-4" />
            </Button>
            <Link href="/super-admin">
              <Button
                size="lg"
                variant="outline"
                className="gap-2 px-6 border-white/15 bg-transparent text-white hover:bg-white/10 hover:border-white/30"
                data-testid="button-hero-login"
              >
                Sign in
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-24 px-6 bg-white dark:bg-[#09090b]" id="features">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-14 space-y-3">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">
              Platform Modules
            </p>
            <h2
              className="text-3xl sm:text-4xl font-bold tracking-tight"
              data-testid="text-features-heading"
            >
              Everything you need to ship faster
            </h2>
            <p className="text-muted-foreground max-w-xl mx-auto text-base">
              Four core building blocks. One unified platform. No vendor lock-in.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-5">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="group p-6 rounded-xl border border-border bg-card hover:border-primary/30 hover:shadow-md transition-all duration-200"
                data-testid={`card-feature-${f.title.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <div
                  className={`w-10 h-10 rounded-lg ${f.bg} flex items-center justify-center mb-4`}
                >
                  <f.icon className={`w-5 h-5 ${f.color}`} />
                </div>
                <h3 className="font-semibold text-base mb-2">{f.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {f.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-24 px-6 bg-slate-50 dark:bg-white/[0.03] border-y border-border">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-14 space-y-3">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">
              How it works
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
              From idea to production in three steps
            </h2>
          </div>
          <div className="grid sm:grid-cols-3 gap-8">
            {HOW_IT_WORKS.map((step, i) => (
              <div key={step.step} className="relative flex flex-col items-start">
                {i < HOW_IT_WORKS.length - 1 && (
                  <div className="hidden sm:block absolute left-full top-5 w-full border-t border-dashed border-border -translate-x-1/2 z-0" />
                )}
                <div className="relative z-10 text-4xl font-bold text-primary/15 dark:text-primary/20 mb-3 font-mono">
                  {step.step}
                </div>
                <h3 className="font-semibold text-base mb-2">{step.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Why Zyphos */}
      <section className="py-24 px-6 bg-white dark:bg-[#09090b]">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-14 space-y-3">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">
              Built for everyone
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
              Power without complexity
            </h2>
          </div>
          <div className="grid sm:grid-cols-3 gap-6">
            {[
              {
                icon: Layers,
                title: "No-code to pro-code",
                desc: "Design pages visually or drop into code — you choose the level of control at every step.",
              },
              {
                icon: Shield,
                title: "Role-based access",
                desc: "Fine-grained permissions and audit logs built in from day one. Enterprise-ready by default.",
              },
              {
                icon: Zap,
                title: "Real-time execution",
                desc: "Trigger agents, run orchestration pipelines, and track every step with live execution logs.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex flex-col items-start gap-3 p-5 rounded-xl border border-border bg-card"
                data-testid={`card-why-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                  <item.icon className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold text-sm mb-1">{item.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Reliability & Security */}
      <section className="py-24 px-6 bg-[#09090b] border-y border-white/[0.06]" data-testid="section-reliability">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16 space-y-3">
            <p className="text-xs font-semibold tracking-widest text-primary uppercase">
              Reliability &amp; Security
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Built to be trusted at scale
            </h2>
            <p className="text-white/50 text-base max-w-xl mx-auto">
              Enterprise-grade safeguards baked into every layer — from the data
              store to the API surface.
            </p>
          </div>

          {/* Stat strip */}
          <div className="grid grid-cols-3 gap-px bg-white/[0.06] rounded-2xl overflow-hidden mb-12">
            {[
              { value: "99.9%", label: "Uptime SLA" },
              { value: "AES-256", label: "Encryption at rest" },
              { value: "TLS 1.3", label: "Encryption in transit" },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-[#09090b] py-8 flex flex-col items-center gap-1"
                data-testid={`stat-${stat.label.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <span className="text-3xl font-bold text-white">{stat.value}</span>
                <span className="text-xs text-white/40 font-medium uppercase tracking-wider">{stat.label}</span>
              </div>
            ))}
          </div>

          {/* Feature grid */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                icon: Lock,
                title: "End-to-end encryption",
                desc: "All data is encrypted with AES-256 at rest and TLS 1.3 in transit. Credentials and secrets are never stored in plain text.",
              },
              {
                icon: ShieldCheck,
                title: "Role-based access control",
                desc: "Granular permission layers — down to individual pages, sections, and API actions. Least-privilege enforced by default.",
              },
              {
                icon: FileCheck,
                title: "Full audit trails",
                desc: "Every action is logged with user, timestamp, and context. Immutable audit logs support compliance and forensic review.",
              },
              {
                icon: Database,
                title: "Isolated data tenancy",
                desc: "Each organisation's data is strictly partitioned. Cross-tenant data leakage is architecturally impossible.",
              },
              {
                icon: Activity,
                title: "Continuous health monitoring",
                desc: "Real-time uptime checks, latency tracking, and alert thresholds across all platform modules and integrations.",
              },
              {
                icon: Globe,
                title: "Multi-region resilience",
                desc: "Distributed deployment with automatic failover. Data residency controls available for regulatory compliance.",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="group p-5 rounded-xl border border-white/[0.07] bg-white/[0.03] hover:border-primary/30 hover:bg-white/[0.05] transition-all duration-200"
                data-testid={`card-security-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center mb-3">
                  <item.icon className="w-4 h-4 text-primary" />
                </div>
                <h3 className="font-semibold text-sm text-white mb-1.5">{item.title}</h3>
                <p className="text-xs text-white/45 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>

          {/* Bottom trust bar */}
          <div className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-3">
            {[
              "SOC 2 Type II Ready",
              "GDPR Compliant Architecture",
              "ISO 27001 Aligned",
              "OWASP Top 10 Mitigated",
            ].map((badge) => (
              <div
                key={badge}
                className="flex items-center gap-2 text-xs text-white/40"
                data-testid={`badge-trust-${badge.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-primary/70 shrink-0" />
                {badge}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ AI Assistant */}
      <FaqAssistant />

      {/* CTA Banner */}
      <section className="py-20 px-6 bg-primary">
        <div className="max-w-3xl mx-auto text-center space-y-6">
          <h2
            className="text-3xl sm:text-4xl font-bold text-white tracking-tight"
            data-testid="text-cta-heading"
          >
            Ready to build your first app?
          </h2>
          <p className="text-primary-foreground/70 text-base">
            Request access today and a super admin will have your account ready
            within 24 hours.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <Button
              size="lg"
              variant="secondary"
              className="gap-2 px-7 font-semibold"
              onClick={() => setRegisterOpen(true)}
              data-testid="button-cta-register"
            >
              Get started <ChevronRight className="w-4 h-4" />
            </Button>
            <Link href="/super-admin">
              <Button
                size="lg"
                variant="ghost"
                className="text-white/80 hover:text-white hover:bg-white/10 px-7"
                data-testid="button-cta-login"
              >
                Already have an account?
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-8 px-6 border-t border-border bg-[#09090b]">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded bg-primary flex items-center justify-center">
              <Sparkles className="w-3 h-3 text-white" />
            </div>
            <span className="text-white/60 text-sm font-medium">Zyphos</span>
          </div>
          <p className="text-white/30 text-xs">
            © {new Date().getFullYear()} Zyphos. All rights reserved.
          </p>
        </div>
      </footer>

      <RegisterDialog open={registerOpen} onOpenChange={setRegisterOpen} />
    </div>
  );
}
