import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useRoute, useLocation } from "wouter";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Building2, Loader2, Mail, Lock, User, ArrowRight, Sparkles,
  Layers, Cpu, Palette, Rocket, Bot, Send, X, Briefcase,
  Globe, Wand2, Blocks, Zap, ChevronRight, Phone
} from "lucide-react";

const ERROR_MESSAGE_MAP: Record<string, string> = {
  "Invalid email or password": "The email or password you entered is incorrect. Please try again.",
  "Account is inactive": "Your account has been deactivated. Please contact your organisation administrator.",
  "Invalid credentials format": "Please enter a valid email address and password.",
  "This short code is already taken. Please choose another.": "This short code is already in use. Please pick a different one.",
  "An account with this email already exists": "An account with this email already exists. Try signing in instead.",
  "Registration failed. Please try again.": "Something went wrong during registration. Please try again.",
};

function extractErrorMessage(err: Error, fallback: string): string {
  const raw = err.message || "";
  try {
    const jsonMatch = raw.match(/\{.*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const serverMsg = parsed.message || parsed.error || "";
      return ERROR_MESSAGE_MAP[serverMsg] || serverMsg || fallback;
    }
  } catch {}
  for (const key of Object.keys(ERROR_MESSAGE_MAP)) {
    if (raw.includes(key)) return ERROR_MESSAGE_MAP[key];
  }
  // Show the server's own reason (e.g. a temporary lock after failed attempts) rather than hiding it.
  if (raw && raw !== "Login failed" && !/^Failed to fetch|NetworkError/i.test(raw)) return raw;
  return fallback;
}

interface OnboardMessage {
  role: "user" | "assistant";
  content: string;
}

function OnboardingAgent({ userName, companyName, onClose }: { userName: string; companyName: string; onClose: () => void }) {
  const [messages, setMessages] = useState<OnboardMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [, setLocation] = useLocation();

  useEffect(() => {
    sendMessage(`Hi! I just registered as ${userName} for ${companyName}. Help me get started with the platform.`);
    return () => { abortRef.current?.abort(); };
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  const sendMessage = async (text: string) => {
    if (!text.trim() || isStreaming) return;
    setInput("");

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const userMsg: OnboardMessage = { role: "user", content: text };
    const assistantMsg: OnboardMessage = { role: "assistant", content: "" };
    setMessages(prev => [...prev, userMsg, assistantMsg]);
    setIsStreaming(true);

    try {
      const res = await fetch("/api/auth/onboard-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, companyName, userName }),
        credentials: "include",
        signal: controller.signal,
      });

      if (!res.ok) throw new Error("Connection failed");

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      if (reader) {
        let buffer = "";
        let done = false;
        while (!done) {
          const result = await reader.read();
          if (result.done) break;
          buffer += decoder.decode(result.value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            if (line.startsWith("data: ")) {
              try {
                const parsed = JSON.parse(line.slice(6));
                if (parsed.done) { done = true; break; }
                if (parsed.content) {
                  setMessages(prev => {
                    const updated = [...prev];
                    const idx = updated.length - 1;
                    if (idx >= 0 && updated[idx].role === "assistant") {
                      updated[idx] = { ...updated[idx], content: updated[idx].content + parsed.content };
                    }
                    return updated;
                  });
                }
              } catch { continue; }
            }
          }
        }
        reader.cancel();
      }
    } catch (e: any) {
      if (e.name === "AbortError") return;
      setMessages(prev => {
        const updated = [...prev];
        const idx = updated.length - 1;
        if (idx >= 0 && updated[idx].role === "assistant" && !updated[idx].content) {
          updated[idx] = { ...updated[idx], content: "I'm having trouble connecting right now. You can explore the platform and I'll be here when you need me!" };
        }
        return updated;
      });
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" data-testid="onboarding-agent-overlay">
      <Card className="w-full max-w-lg shadow-2xl border-primary/20">
        <div className="flex items-center justify-between p-4 border-b bg-gradient-to-r from-primary/5 to-transparent">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
              <Bot className="w-4 h-4 text-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold">Onboarding Co-Pilot</p>
              <p className="text-[10px] text-muted-foreground">Your personal guide to Zyphos</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => { onClose(); setLocation("/"); }} data-testid="button-skip-onboarding">
              Skip & Explore
              <ChevronRight className="w-3 h-3 ml-1" />
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose} data-testid="button-close-onboarding">
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div ref={scrollRef} className="h-80 overflow-y-auto p-4 space-y-3">
          {messages.filter(m => messages.indexOf(m) > 0 || m.role === "assistant").map((msg, i) => (
            <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`} data-testid={`onboard-message-${msg.role}-${i}`}>
              <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                msg.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted"
              }`}>
                {msg.role === "assistant" && (
                  <div className="flex items-center gap-1 mb-1">
                    <Sparkles className="w-3 h-3 text-primary" />
                    <span className="text-[10px] font-medium text-primary">Co-Pilot</span>
                  </div>
                )}
                <div className="whitespace-pre-wrap">{msg.content || (
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <Loader2 className="w-3 h-3 animate-spin" /> Thinking...
                  </span>
                )}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="p-3 border-t">
          <form onSubmit={(e) => { e.preventDefault(); sendMessage(input); }} className="flex gap-2">
            <Input
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Ask about features, setup, or anything..."
              className="flex-1 text-sm"
              disabled={isStreaming}
              data-testid="input-onboard-message"
            />
            <Button type="submit" size="icon" disabled={isStreaming || !input.trim()} data-testid="button-send-onboard">
              <Send className="w-4 h-4" />
            </Button>
          </form>
        </div>
      </Card>
    </div>
  );
}

const SHOWCASE_ITEMS = [
  { icon: Layers, title: "Build Any Platform", desc: "HR, Finance, Operations — limitless possibilities" },
  { icon: Cpu, title: "AI-Native Workflows", desc: "Intelligent agents that learn, adapt, and execute" },
  { icon: Palette, title: "Custom Pages & Sections", desc: "Design your own interfaces without code" },
  { icon: Globe, title: "Multi-Company Architecture", desc: "One platform, infinite organisations" },
  { icon: Wand2, title: "Orchestrator Pipelines", desc: "Chain AI agents into powerful automation flows" },
  { icon: Blocks, title: "Modular Everything", desc: "Payroll, Leave, Recruitment — snap together what you need" },
];

export default function CompanyLoginPage() {
  const [, params] = useRoute("/:shortCode");
  const [, setLocation] = useLocation();
  const shortCode = params?.shortCode || "";
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [designation, setDesignation] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [orgName, setOrgName] = useState("");
  const [regShortCode, setRegShortCode] = useState("");
  const [shortCodeStatus, setShortCodeStatus] = useState<{ available: boolean; message: string } | null>(null);
  const [checkingShortCode, setCheckingShortCode] = useState(false);
  const [error, setError] = useState("");
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [newUserInfo, setNewUserInfo] = useState<{ name: string; companyName: string } | null>(null);
  const { toast } = useToast();
  const [activeShowcase, setActiveShowcase] = useState(0);
  const shortCodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setActiveShowcase(prev => (prev + 1) % SHOWCASE_ITEMS.length), 3000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!regShortCode || regShortCode.length < 2) {
      setShortCodeStatus(null);
      return;
    }
    if (shortCodeTimerRef.current) clearTimeout(shortCodeTimerRef.current);
    setCheckingShortCode(true);
    shortCodeTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-shortcode/${encodeURIComponent(regShortCode.toLowerCase())}`, { credentials: "include" });
        const data = await res.json();
        setShortCodeStatus(data);
      } catch {
        setShortCodeStatus(null);
      } finally {
        setCheckingShortCode(false);
      }
    }, 500);
    return () => { if (shortCodeTimerRef.current) clearTimeout(shortCodeTimerRef.current); };
  }, [regShortCode]);

  const { data: company, isLoading: companyLoading, error: companyError } = useQuery<any>({
    queryKey: ["/api/companies/by-code", shortCode],
    queryFn: async () => {
      const res = await fetch(`/api/companies/by-code/${shortCode}`, { credentials: "include" });
      if (!res.ok) throw new Error("Company not found");
      return res.json();
    },
    enabled: !!shortCode,
  });

  const loginMutation = useMutation({
    mutationFn: async (data: { email: string; password: string; shortCode?: string }) => {
      // Use fetch directly (not apiRequest) so a 401 wrong-password response does NOT
      // trigger the global handleSessionExpired() page reload.
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Login failed");
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      setLocation("/");
    },
    onError: (err: Error) => {
      setError(extractErrorMessage(err, "Unable to sign in. Please check your credentials and try again."));
    },
  });

  const registerMutation = useMutation({
    mutationFn: async (data: { name: string; email: string; password: string; shortCode: string; designation: string; orgName: string; mobileNumber: string }) => {
      const res = await apiRequest("POST", "/api/auth/register", data);
      return res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      setNewUserInfo({ name: data.user?.name || name, companyName: data.companyName || orgName });
      setShowOnboarding(true);
    },
    onError: (err: Error) => {
      setError(extractErrorMessage(err, "Registration failed. Please try again."));
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (mode === "login") {
      loginMutation.mutate({ email, password, shortCode: shortCode || undefined });
    } else {
      if (password.length < 6) {
        setError("Password must be at least 6 characters");
        return;
      }
      if (!orgName.trim() || orgName.trim().length < 2) {
        setError("Organisation name must be at least 2 characters");
        return;
      }
      if (!regShortCode.trim() || regShortCode.trim().length < 2) {
        setError("Short code must be at least 2 characters");
        return;
      }
      if (shortCodeStatus && !shortCodeStatus.available) {
        setError("This short code is already taken. Please choose another.");
        return;
      }
      registerMutation.mutate({ name, email, password, shortCode: regShortCode, designation, orgName, mobileNumber });
    }
  }

  const isSubmitting = loginMutation.isPending || registerMutation.isPending;
  const registerDisabled = mode === "register" && (
    isSubmitting || 
    checkingShortCode || 
    (shortCodeStatus !== null && !shortCodeStatus.available)
  );

  if (companyLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background" data-testid="loading-company">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  const companyFound = !companyLoading && !companyError && !!company;

  return (
    <div className="min-h-screen flex" data-testid="page-company-login">
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden flex-col justify-between p-12 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900">
        <div className="absolute inset-0">
          <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(ellipse_at_top_left,_rgba(99,102,241,0.15)_0%,_transparent_50%)]" />
          <div className="absolute bottom-0 right-0 w-full h-full bg-[radial-gradient(ellipse_at_bottom_right,_rgba(168,85,247,0.15)_0%,_transparent_50%)]" />
          <div className="absolute top-1/3 left-1/2 w-96 h-96 rounded-full bg-indigo-500/5 blur-3xl" />
          <div className="absolute -top-20 -right-20 w-80 h-80 rounded-full border border-white/5" />
          <div className="absolute -bottom-10 -left-10 w-60 h-60 rounded-full border border-white/5" />
          <div className="absolute top-1/2 right-10 w-40 h-40 rounded-full border border-white/5" />
        </div>

        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-lg bg-white/10 backdrop-blur flex items-center justify-center border border-white/10">
              <Zap className="w-5 h-5 text-indigo-300" />
            </div>
            <span className="text-xl font-bold text-white tracking-tight">Zyphos</span>
          </div>
          <p className="text-indigo-200/60 text-sm">Where imagination meets intelligent automation</p>
        </div>

        <div className="relative z-10 space-y-8">
          <div>
            <h2 className="text-4xl font-bold text-white leading-tight tracking-tight">
              Your ideas.<br />
              <span className="bg-gradient-to-r from-indigo-300 via-purple-300 to-pink-300 bg-clip-text text-transparent">
                Boundless potential.
              </span>
            </h2>
            <p className="text-indigo-100/60 text-base mt-4 max-w-md leading-relaxed">
              Build any platform you can imagine. From HR to operations, from payroll to custom workflows
              — powered by AI agents that think, learn, and execute on your behalf.
            </p>
          </div>

          <div className="space-y-3">
            {SHOWCASE_ITEMS.map((item, i) => {
              const Icon = item.icon;
              const isActive = i === activeShowcase;
              return (
                <div
                  key={i}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-all duration-500 ${
                    isActive
                      ? "bg-white/10 backdrop-blur border border-white/10"
                      : "opacity-40"
                  }`}
                  data-testid={`showcase-item-${i}`}
                >
                  <div className={`w-9 h-9 rounded-md flex items-center justify-center flex-shrink-0 ${
                    isActive ? "bg-indigo-500/30" : "bg-white/5"
                  }`}>
                    <Icon className={`w-4 h-4 ${isActive ? "text-indigo-300" : "text-white/40"}`} />
                  </div>
                  <div>
                    <p className={`text-sm font-medium ${isActive ? "text-white" : "text-white/50"}`}>{item.title}</p>
                    <p className={`text-xs ${isActive ? "text-indigo-200/70" : "text-white/30"}`}>{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-6">
          <div className="flex -space-x-2">
            {[0,1,2,3].map(i => (
              <div key={i} className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 border-2 border-slate-900 flex items-center justify-center">
                <span className="text-[10px] text-white font-medium">{["A","K","R","M"][i]}</span>
              </div>
            ))}
          </div>
          <p className="text-white/40 text-xs">
            Trusted by forward-thinking organisations worldwide
          </p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 bg-background relative">
        <div className="absolute top-0 right-0 w-full h-full bg-[radial-gradient(ellipse_at_top_right,_hsl(var(--primary)/0.03)_0%,_transparent_50%)]" />

        <div className="w-full max-w-md relative z-10">
          <div className="flex flex-col items-center mb-8">
            {mode === "login" && companyFound ? (
              <>
                <Avatar className="w-14 h-14 rounded-xl mb-4 ring-2 ring-primary/10 ring-offset-2 ring-offset-background">
                  {company.companyLogoUrl ? (
                    <AvatarImage src={company.companyLogoUrl} alt={company.orgName} />
                  ) : null}
                  <AvatarFallback className="rounded-xl bg-primary/10 text-primary text-lg font-bold">
                    {company.orgName?.substring(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <h1 className="text-2xl font-bold tracking-tight" data-testid="text-company-name">{company.orgName}</h1>
                <p className="text-muted-foreground mt-1 text-sm">Welcome back! Sign in to continue.</p>
              </>
            ) : mode === "login" ? (
              <>
                <div className="w-14 h-14 rounded-xl mb-4 bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center ring-2 ring-primary/10 ring-offset-2 ring-offset-background">
                  <Zap className="w-6 h-6 text-primary" />
                </div>
                <h1 className="text-2xl font-bold tracking-tight" data-testid="text-login-title">Sign In</h1>
                <p className="text-muted-foreground mt-1 text-sm">Enter your credentials to access the platform.</p>
              </>
            ) : (
              <>
                <div className="w-14 h-14 rounded-xl mb-4 bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center ring-2 ring-primary/10 ring-offset-2 ring-offset-background">
                  <Rocket className="w-6 h-6 text-primary" />
                </div>
                <h1 className="text-2xl font-bold tracking-tight" data-testid="text-register-title">Create Your Platform</h1>
                <p className="text-muted-foreground mt-1 text-sm">Register your organisation and start building.</p>
              </>
            )}
          </div>

          <div className="flex rounded-lg bg-muted p-1 mb-6">
            <button
              type="button"
              onClick={() => { setMode("login"); setError(""); }}
              className={`flex-1 text-sm font-medium py-2 rounded-md transition-all ${
                mode === "login" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
              data-testid="tab-login"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode("register"); setError(""); }}
              className={`flex-1 text-sm font-medium py-2 rounded-md transition-all ${
                mode === "register" ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
              data-testid="tab-register"
            >
              Register
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm" data-testid="text-auth-error">
              {error}
            </div>
          )}

          <Card className="border-border/50 shadow-sm">
            <CardContent className="pt-6 pb-6">
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === "register" && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="name">Full Name</Label>
                      <div className="relative">
                        <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          id="name"
                          value={name}
                          onChange={e => setName(e.target.value)}
                          required
                          placeholder="Your full name"
                          className="pl-10"
                          data-testid="input-register-name"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="designation">Designation</Label>
                      <div className="relative">
                        <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          id="designation"
                          value={designation}
                          onChange={e => setDesignation(e.target.value)}
                          placeholder="e.g. Manager, Developer (optional)"
                          className="pl-10"
                          data-testid="input-register-designation"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="mobile">Mobile Number</Label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          id="mobile"
                          type="tel"
                          value={mobileNumber}
                          onChange={e => setMobileNumber(e.target.value)}
                          placeholder="+91 9876543210"
                          className="pl-10"
                          data-testid="input-register-mobile"
                        />
                      </div>
                    </div>
                  </>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email Address</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                      className="pl-10"
                      data-testid="input-company-login-email"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      id="password"
                      type="password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      required
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      placeholder={mode === "login" ? "Enter your password" : "Create a password (min 6 chars)"}
                      className="pl-10"
                      data-testid="input-company-login-password"
                    />
                  </div>
                </div>

                {mode === "register" && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="orgName">Organisation Name</Label>
                      <div className="relative">
                        <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          id="orgName"
                          value={orgName}
                          onChange={e => setOrgName(e.target.value)}
                          required
                          placeholder="Your organisation name"
                          className="pl-10"
                          data-testid="input-register-orgname"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="orgCode">Short Code</Label>
                      <div className="relative">
                        <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          id="orgCode"
                          value={regShortCode}
                          onChange={e => setRegShortCode(e.target.value.replace(/[^a-zA-Z0-9_-]/g, "").toLowerCase())}
                          required
                          placeholder="e.g. mycompany"
                          className="pl-10"
                          data-testid="input-register-shortcode"
                        />
                        {checkingShortCode && (
                          <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground animate-spin" />
                        )}
                      </div>
                      {shortCodeStatus && regShortCode.length >= 2 && (
                        <p className={`text-[10px] font-medium ${shortCodeStatus.available ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`} data-testid="text-shortcode-status">
                          {shortCodeStatus.message}
                        </p>
                      )}
                      <p className="text-[10px] text-muted-foreground">
                        This will be your login URL: /{regShortCode || "yourcode"}
                      </p>
                    </div>
                  </>
                )}

                <Button type="submit" className="w-full" disabled={isSubmitting || registerDisabled} data-testid="button-company-login-submit">
                  {isSubmitting ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {mode === "login" ? "Signing in..." : "Creating account..."}
                    </span>
                  ) : (
                    <span className="flex items-center gap-2">
                      {mode === "login" ? "Sign In" : "Create Account"}
                      <ArrowRight className="w-4 h-4" />
                    </span>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {mode === "register" && (
            <div className="mt-4 p-3 rounded-lg bg-primary/5 border border-primary/10">
              <div className="flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-xs font-medium text-foreground">AI-Powered Onboarding</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">Our Co-Pilot will guide you through setup after registration</p>
                </div>
              </div>
            </div>
          )}

          <p className="text-center text-xs text-muted-foreground mt-6">
            Secured with enterprise-grade encryption
          </p>

          <div className="lg:hidden mt-8 pt-6 border-t">
            <p className="text-xs text-muted-foreground text-center mb-4">Build anything you imagine</p>
            <div className="grid grid-cols-2 gap-2">
              {SHOWCASE_ITEMS.slice(0, 4).map((item, i) => {
                const Icon = item.icon;
                return (
                  <div key={i} className="flex items-center gap-2 p-2 rounded-md bg-muted/50">
                    <Icon className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    <span className="text-[10px] text-muted-foreground">{item.title}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {showOnboarding && newUserInfo && (
        <OnboardingAgent
          userName={newUserInfo.name}
          companyName={newUserInfo.companyName}
          onClose={() => {
            setShowOnboarding(false);
            setLocation("/");
          }}
        />
      )}
    </div>
  );
}
