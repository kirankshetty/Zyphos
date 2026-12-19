import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AppWindow, Loader2, LogOut } from "lucide-react";
import { AppFrame } from "@/components/app-frame";
import { BlocksPageRenderer } from "@/pages/page-renderer";
import { StandaloneSignIn, BrandLogo, type SignInDesign } from "@/components/standalone-sign-in";

// A Custom App on its own, white-labelled: its own sign-in page with the app's name, logo and
// colour, then only the app, without the Zyphos menu or name. Reached at
// /<company short code>/<app address>[/<page>] or on a custom domain (/[<page>]).
// Who may open it and which pages: Access Control → Custom Apps (server/app-access.ts).

type Branding = SignInDesign & { appId: string; companyId: string; shortCode: string | null; onDomain: boolean; pathSlug: string };
type AppPage = { id: string; name: string; slug: string; menuIcon?: string; content: any };
type Session = { app: { id: string; name: string }; pages: AppPage[]; user: { name: string; email: string }; guest?: boolean };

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

function PoweredBy({ b }: { b: Branding }) {
  if (!b.poweredBy) return null;
  return <p className="text-[11px] text-muted-foreground text-center" data-testid="text-powered-by">Powered by Zyphos</p>;
}

function Message({ b, text, onSignOut }: { b?: Branding; text: string; onSignOut?: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="max-w-sm text-center space-y-4" data-testid="standalone-message">
        {b ? <div className="flex justify-center"><BrandLogo d={b} /></div> : <AppWindow className="h-10 w-10 mx-auto text-muted-foreground" />}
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
  // Guests (candidates) sign in at <app address>/join with an access code (server/app-guests.ts).
  const guestUrl = b ? `/api/app-guest/session?appId=${encodeURIComponent(b.appId)}` : "";
  const { data: guestSession, isLoading: gLoading } = useQuery<{ guest: { id: string; name: string; email: string } | null }>({
    queryKey: [guestUrl], queryFn: () => getJson(guestUrl), enabled: !!b && !user && !authLoading, retry: false,
  });
  const guest = guestSession?.guest ?? null;
  const sessionUrl = b ? `/api/app-standalone/${b.appId}/pages` : "";
  const { data: session, isLoading: sLoading, error: sError } = useQuery<Session>({
    queryKey: [sessionUrl, (user as any)?.id ?? (guest ? `guest:${guest.id}` : null)],
    queryFn: () => getJson(sessionUrl),
    enabled: !!b && (isCompanyUser || !!guest),
    retry: false,
  });

  const signOut = async () => {
    if (guest) {
      await fetch("/api/app-guest/signout", { method: "POST", credentials: "include" }).catch(() => {});
      queryClient.setQueryData([guestUrl], { guest: null });
    } else {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
      queryClient.setQueryData(["/api/auth/me"], null);
    }
    queryClient.removeQueries({ queryKey: [sessionUrl] });
  };

  if (bLoading || authLoading || (!user && b && gLoading)) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!b || bError) return <Message text="This app isn't available. Check the address, or ask your administrator." />;
  const appBase = b.onDomain ? "" : `/${shortCode}/${appSlug}`;
  if (!user && !guest) {
    if (pageSlug === "join") {
      return <StandaloneSignIn d={b} joinHref={`${appBase}/`} guest={{
        appId: b.appId, companyId: b.companyId,
        onSignedIn: () => { queryClient.invalidateQueries({ queryKey: [guestUrl] }); setLocation(`${appBase}/`); },
      }} />;
    }
    return <StandaloneSignIn d={b} joinHref={`${appBase}/join`} />;
  }
  if (user && !isCompanyUser) return <Message b={b} text="You're signed in to Zyphos as a platform administrator. Sign in with a company account to use this app." onSignOut={signOut} />;
  if (sLoading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (sError || !session) return <Message b={b} text={(sError as Error)?.message || "This app isn't available."} onSignOut={signOut} />;
  if (session.pages.length === 0) return <Message b={b} text={session.guest ? "There's nothing for you here yet. Please contact HR." : "This app has no pages for you yet. Ask your administrator."} onSignOut={signOut} />;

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
        <div className="flex items-center gap-2 shrink-0"><BrandLogo d={b} size={28} /><span className="font-semibold">{b.title}</span></div>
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
