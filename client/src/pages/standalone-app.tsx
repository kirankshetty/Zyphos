import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AppWindow, Loader2, LogOut } from "lucide-react";
import { AppFrame } from "@/components/app-frame";
import { BlocksPageRenderer } from "@/pages/page-renderer";

// A Custom App on its own, white-labelled: its own sign-in page with the app's name, logo and
// colour, then only the app, without the Zyphos menu or name. Reached at
// /<company short code>/<app address>[/<page>] or on a custom domain (/[<page>]).
// Who may open it and which pages: Access Control → Custom Apps (server/app-access.ts).

type Branding = {
  appId: string; companyId: string; shortCode: string | null; title: string; logoUrl: string | null;
  primaryColor: string | null; poweredBy: boolean; onDomain: boolean; pathSlug: string;
};
type AppPage = { id: string; name: string; slug: string; menuIcon?: string; content: any };
type Session = { app: { id: string; name: string }; pages: AppPage[]; user: { name: string; email: string } };

async function getJson(url: string) {
  const res = await fetch(url, { credentials: "include" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body?.message || `Request failed (${res.status})`), { status: res.status });
  return body;
}

function useBranding(b: Branding | undefined) {
  useEffect(() => {
    if (!b) return;
    const prevTitle = document.title;
    document.title = b.title;
    const icon = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
    const prevIcon = icon?.href;
    if (icon && b.logoUrl) icon.href = b.logoUrl;
    return () => { document.title = prevTitle; if (icon && prevIcon) icon.href = prevIcon; };
  }, [b]);
}

function Logo({ b, size = 40 }: { b: Branding; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (b.logoUrl && !broken) return <img src={b.logoUrl} alt="" style={{ height: size, maxWidth: size * 4 }} className="object-contain" onError={() => setBroken(true)} />;
  return (
    <div className="rounded-xl flex items-center justify-center text-white font-semibold" style={{ height: size, width: size, background: b.primaryColor || "#2563eb" }}>
      {b.title.slice(0, 1).toUpperCase()}
    </div>
  );
}

function PoweredBy({ b }: { b: Branding }) {
  if (!b.poweredBy) return null;
  return <p className="text-[11px] text-muted-foreground text-center" data-testid="text-powered-by">Powered by Zyphos</p>;
}

function SignIn({ b }: { b: Branding }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const color = b.primaryColor || "#2563eb";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, shortCode: b.shortCode ?? undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message === "Invalid email or password" ? "The email or password is incorrect." : body?.message || "Unable to sign in.");
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: `linear-gradient(160deg, ${color}14, transparent 55%)` }} data-testid="standalone-sign-in">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Logo b={b} size={48} />
          <h1 className="text-2xl font-semibold tracking-tight" data-testid="text-standalone-title">{b.title}</h1>
          <p className="text-sm text-muted-foreground">Sign in to continue</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
          <div className="space-y-1.5">
            <Label htmlFor="sa-email">Email</Label>
            <Input id="sa-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} data-testid="input-standalone-email" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sa-password">Password</Label>
            <Input id="sa-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-standalone-password" />
          </div>
          {error && <p className="text-sm text-destructive" data-testid="text-standalone-error">{error}</p>}
          <Button type="submit" className="w-full text-white" style={{ background: color }} disabled={busy} data-testid="button-standalone-sign-in">
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Sign in
          </Button>
        </form>
        <PoweredBy b={b} />
      </div>
    </div>
  );
}

function Message({ b, text, onSignOut }: { b?: Branding; text: string; onSignOut?: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="max-w-sm text-center space-y-4" data-testid="standalone-message">
        {b ? <div className="flex justify-center"><Logo b={b} /></div> : <AppWindow className="h-10 w-10 mx-auto text-muted-foreground" />}
        <p className="text-sm text-muted-foreground">{text}</p>
        {onSignOut && <Button variant="outline" onClick={onSignOut} data-testid="button-standalone-sign-out">Sign out</Button>}
      </div>
    </div>
  );
}

function AccountButton({ user, onSignOut, floating }: { user: { name: string; email: string }; onSignOut: () => void; floating?: boolean }) {
  const initials = (user.name || user.email || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={floating
            ? "fixed top-2 right-2 z-50 h-8 w-8 rounded-full bg-black/55 hover:bg-black/80 text-white text-[11px] font-semibold shadow-md opacity-70 hover:opacity-100 transition"
            : "h-8 w-8 rounded-full bg-muted text-[11px] font-semibold"}
          aria-label="Account" data-testid="button-standalone-account">
          {initials}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="font-normal">
          <p className="text-sm font-medium">{user.name}</p>
          <p className="text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSignOut} data-testid="menu-standalone-sign-out"><LogOut className="h-4 w-4 mr-2" />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function StandaloneAppPage({ shortCode, appSlug, pageSlug, host }: { shortCode?: string; appSlug?: string; pageSlug?: string; host?: string }) {
  const { user, isLoading: authLoading } = useAuth();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const resolveUrl = host
    ? `/api/app-standalone/resolve?host=${encodeURIComponent(host)}`
    : `/api/app-standalone/resolve?shortCode=${encodeURIComponent(shortCode ?? "")}&slug=${encodeURIComponent(appSlug ?? "")}`;
  const { data: b, isLoading: bLoading, error: bError } = useQuery<Branding>({ queryKey: [resolveUrl], queryFn: () => getJson(resolveUrl), retry: false });
  useBranding(b);

  const isCompanyUser = !!user && !!(user as any)._isPlatformUser;
  const sessionUrl = b ? `/api/app-standalone/${b.appId}/pages` : "";
  const { data: session, isLoading: sLoading, error: sError } = useQuery<Session>({
    queryKey: [sessionUrl, (user as any)?.id],
    queryFn: () => getJson(sessionUrl),
    enabled: !!b && isCompanyUser,
    retry: false,
  });

  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    queryClient.setQueryData(["/api/auth/me"], null);
    queryClient.removeQueries({ queryKey: [sessionUrl] });
  };

  if (bLoading || authLoading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!b || bError) return <Message text="This app isn't available. Check the address, or ask your administrator." />;
  if (!user) return <SignIn b={b} />;
  if (!isCompanyUser) return <Message b={b} text="You're signed in to Zyphos as a platform administrator. Sign in with a company account to use this app." onSignOut={signOut} />;
  if (sLoading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (sError || !session) return <Message b={b} text={(sError as Error)?.message || "This app isn't available."} onSignOut={signOut} />;
  if (session.pages.length === 0) return <Message b={b} text="This app has no pages for you yet. Ask your administrator." onSignOut={signOut} />;

  const base = b.onDomain ? "" : `/${shortCode}/${appSlug}`;
  const page = session.pages.find((p) => p.slug === pageSlug) ?? session.pages[0];
  const go = (p: AppPage, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    setLocation(`${base}/${p.slug}${qs ? `?${qs}` : ""}`);
  };
  const content = page.content as any;

  if (content?.kind === "html" && typeof content.document === "string") {
    const htmlPages = session.pages.filter((p) => (p.content as any)?.kind === "html");
    return (
      <div className="h-screen w-screen" data-testid="standalone-app">
        <AppFrame
          key={page.id}
          appId={content.appId}
          env="live"
          document={content.document}
          params={Object.fromEntries(new URLSearchParams(search))}
          title={page.name}
          allowedPages={htmlPages.map((p) => (p.content as any).pageKey)}
          onSignOut={signOut}
          onNavigate={(key, params) => {
            const target = htmlPages.find((p) => (p.content as any).pageKey === key);
            if (target) go(target, params);
          }}
        />
        <AccountButton user={session.user} onSignOut={signOut} floating />
      </div>
    );
  }

  // Older (block format) pages: a simple branded bar with the app's pages.
  return (
    <div className="min-h-screen flex flex-col" data-testid="standalone-app">
      <header className="h-14 border-b flex items-center gap-4 px-4 bg-background sticky top-0 z-40">
        <div className="flex items-center gap-2 shrink-0"><Logo b={b} size={28} /><span className="font-semibold">{b.title}</span></div>
        <nav className="flex-1 flex gap-1 overflow-x-auto">
          {session.pages.map((p) => (
            <button key={p.id} onClick={() => go(p)}
              className={`px-3 py-1.5 rounded-md text-sm whitespace-nowrap ${p.id === page.id ? "text-white" : "text-muted-foreground hover:bg-muted"}`}
              style={p.id === page.id ? { background: b.primaryColor || "#2563eb" } : undefined}
              data-testid={`standalone-nav-${p.slug}`}>
              {p.name}
            </button>
          ))}
        </nav>
        <AccountButton user={session.user} onSignOut={signOut} />
      </header>
      <main className="flex-1">
        <BlocksPageRenderer key={page.id} slug={page.slug} previewPage={page as any} />
      </main>
      <footer className="py-2"><PoweredBy b={b} /></footer>
    </div>
  );
}
