import { useState } from "react";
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
  const [form, setForm] = useState({
    name: "",
    email: "",
    company: "",
    mobile: "",
    designation: "",
    message: "",
  });

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim()) return;
    setLoading(true);
    try {
      await apiRequest("POST", "/api/register", form);
      setSubmitted(true);
    } catch {
      toast({
        title: "Something went wrong",
        description: "Please try again or contact support.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleClose = (v: boolean) => {
    onOpenChange(v);
    if (!v) setTimeout(() => setSubmitted(false), 300);
  };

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
                Tell us about yourself. A super admin will review your request
                and create your account.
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
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="reg-company">Company / Organisation</Label>
                  <Input
                    id="reg-company"
                    name="company"
                    value={form.company}
                    onChange={handleChange}
                    placeholder="Acme Corp"
                    data-testid="input-reg-company"
                  />
                </div>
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
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reg-designation">Role / Designation</Label>
                <Input
                  id="reg-designation"
                  name="designation"
                  value={form.designation}
                  onChange={handleChange}
                  placeholder="e.g. Product Manager, Developer"
                  data-testid="input-reg-designation"
                />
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
                disabled={loading || !form.name || !form.email}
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

export default function HomePage() {
  const [registerOpen, setRegisterOpen] = useState(false);

  return (
    <div className="min-h-screen bg-white dark:bg-[#09090b] text-[#0f172a] dark:text-white">
      {/* Navbar */}
      <header className="fixed top-0 inset-x-0 z-50 border-b border-white/10 bg-[#09090b]/95 backdrop-blur supports-[backdrop-filter]:bg-[#09090b]/80">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-primary flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <span className="text-white font-semibold text-base tracking-tight" data-testid="text-logo">
              AppEx
            </span>
          </div>
          <nav className="flex items-center gap-2">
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
              onClick={() => setRegisterOpen(true)}
              data-testid="button-register"
            >
              Register
            </Button>
          </nav>
        </div>
      </header>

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
            AppEx gives functional and technical teams the building blocks to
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

      {/* Why AppEx */}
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
            <span className="text-white/60 text-sm font-medium">AppEx</span>
          </div>
          <p className="text-white/30 text-xs">
            © {new Date().getFullYear()} AppEx. All rights reserved.
          </p>
        </div>
      </footer>

      <RegisterDialog open={registerOpen} onOpenChange={setRegisterOpen} />
    </div>
  );
}
