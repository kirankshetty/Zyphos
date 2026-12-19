import { useMemo, useState } from "react";
import { queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";

// The sign-in page of a standalone (white-labelled) Custom App. Used by the real page
// (pages/standalone-app.tsx) and, with preview=true, by the live preview in
// Access Control → Custom Apps → Standalone app.

export type SignInDesign = {
  title: string;
  logoUrl: string | null;
  primaryColor: string | null;
  poweredBy: boolean;
  shortCode?: string | null;
  layout?: "split" | "centered";
  heroSource?: "ai" | "upload" | "link" | "pattern" | "none";
  heroImageUrl?: string | null;
  heroSeed?: number;
  headline?: string | null;
  subheadline?: string | null;
};

const DEFAULT_COLOR = "#2563eb";

// ── colour helpers ──
function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex) ?? /^#?([0-9a-f]{6})$/i.exec(DEFAULT_COLOR)!;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
}
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${((h % 360) + 360) % 360}, ${Math.max(0, Math.min(100, s))}%, ${Math.max(0, Math.min(100, l))}%, ${a})`;

function rng(seed: number) {
  let t = seed >>> 0 || 1;
  return () => {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** An abstract picture made from the brand colour: soft blurred shapes on a deep gradient. Free and instant. */
export function BrandPattern({ color, seed = 1, className }: { color?: string | null; seed?: number; className?: string }) {
  const [h, s, l] = hexToHsl(color || DEFAULT_COLOR);
  const shapes = useMemo(() => {
    const r = rng(seed);
    return Array.from({ length: 7 }, (_, i) => ({
      cx: r() * 100, cy: r() * 100, rx: 18 + r() * 30, ry: 14 + r() * 28,
      fill: i % 3 === 0 ? hsl(h + 35 * (r() - 0.5), s, Math.min(l + 25, 78), 0.55)
        : i % 3 === 1 ? hsl(h - 40 + r() * 20, Math.min(s + 10, 90), Math.max(l - 5, 25), 0.6)
        : hsl(h + 60 + r() * 30, s * 0.8, Math.min(l + 15, 70), 0.35),
      rot: r() * 180,
    }));
  }, [seed, h, s, l]);
  const id = `bp-${seed}-${Math.round(h)}`;
  return (
    <svg className={className} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={hsl(h, s, Math.max(l - 22, 12))} />
          <stop offset="100%" stopColor={hsl(h + 25, s, Math.max(l - 35, 6))} />
        </linearGradient>
        <filter id={`${id}-blur`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" /></filter>
        <pattern id={`${id}-grid`} width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="0.5" cy="0.5" r="0.18" fill="rgba(255,255,255,0.18)" />
        </pattern>
      </defs>
      <rect width="100" height="100" fill={`url(#${id}-bg)`} />
      <g filter={`url(#${id}-blur)`}>
        {shapes.map((p, i) => (
          <ellipse key={i} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} fill={p.fill} transform={`rotate(${p.rot} ${p.cx} ${p.cy})`} />
        ))}
      </g>
      <rect width="100" height="100" fill={`url(#${id}-grid)`} />
    </svg>
  );
}

export function BrandLogo({ d, size = 40, onDark }: { d: SignInDesign; size?: number; onDark?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (d.logoUrl && broken !== d.logoUrl) {
    const img = <img src={d.logoUrl} alt="" style={{ height: size, maxWidth: size * 4 }} className="object-contain" onError={() => setBroken(d.logoUrl)} />;
    return onDark ? <div className="rounded-xl bg-white/95 px-2.5 py-1.5 shadow-sm inline-flex">{img}</div> : img;
  }
  return (
    <div className="rounded-xl flex items-center justify-center text-white font-semibold shadow-sm" style={{ height: size, width: size, background: d.primaryColor || DEFAULT_COLOR }}>
      {d.title.slice(0, 1).toUpperCase()}
    </div>
  );
}

function Hero({ d }: { d: SignInDesign }) {
  const color = d.primaryColor || DEFAULT_COLOR;
  const src = d.heroSource ?? "pattern";
  const [h, s] = hexToHsl(color);
  return (
    <div className="absolute inset-0">
      {(src === "ai" || src === "upload" || src === "link") && d.heroImageUrl
        ? <img src={d.heroImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" data-testid="img-standalone-hero" />
        : src === "none"
          ? <div className="absolute inset-0" style={{ background: `linear-gradient(150deg, ${hsl(h, s, 30)}, ${hsl(h + 20, s, 12)})` }} />
          : <BrandPattern color={color} seed={d.heroSeed ?? 1} className="absolute inset-0 h-full w-full" />}
      <div className="absolute inset-0" style={{ background: `linear-gradient(to top, ${hsl(h, s, 8, 0.85)} 0%, ${hsl(h, s, 10, 0.35)} 45%, transparent 75%)` }} />
    </div>
  );
}

function SignInForm({ d, preview }: { d: SignInDesign; preview?: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const color = d.primaryColor || DEFAULT_COLOR;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (preview) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, shortCode: d.shortCode ?? undefined }),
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
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="sa-email">Email</Label>
        <Input id="sa-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} tabIndex={preview ? -1 : undefined} data-testid={preview ? undefined : "input-standalone-email"} className="h-11" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sa-password">Password</Label>
        <Input id="sa-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} tabIndex={preview ? -1 : undefined} data-testid={preview ? undefined : "input-standalone-password"} className="h-11" />
      </div>
      {error && <p className="text-sm text-destructive" data-testid="text-standalone-error">{error}</p>}
      <Button type="submit" className="w-full h-11 text-white text-[15px] hover:opacity-90" style={{ background: color }} disabled={busy} tabIndex={preview ? -1 : undefined} data-testid={preview ? undefined : "button-standalone-sign-in"}>
        {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Sign in
      </Button>
    </form>
  );
}

/** Guests (candidates) sign in without an account: email or mobile + the access code from their
 *  invitation, then a one-time code emailed to them (server/app-guests.ts). */
function GuestSignInForm({ d, guest }: { d: SignInDesign; guest: GuestMode }) {
  const [login, setLogin] = useState("");
  const [code, setCode] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState<{ sentTo: string; minutes: number; delivery?: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const color = d.primaryColor || DEFAULT_COLOR;

  async function post(url: string, body: any) {
    const res = await fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out?.message || "Something went wrong. Try again.");
    return out;
  }
  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      setSent(await post("/api/app-guest/start", { appId: guest.appId, companyId: guest.companyId, login, code }));
      setOtp("");
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await post("/api/app-guest/verify", { appId: guest.appId, companyId: guest.companyId, login, otp });
      guest.onSignedIn();
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }

  if (sent) {
    return (
      <form onSubmit={verify} className="space-y-4" data-testid="form-guest-otp">
        <p className="text-sm text-muted-foreground">
          We've emailed a 6-digit code to <b>{sent.sentTo}</b>. It's valid for {sent.minutes} minutes.
          {sent.delivery && sent.delivery !== "sent" ? " (This server doesn't deliver email to that address.)" : ""}
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="g-otp">One-time code</Label>
          <Input id="g-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} className="h-11 tracking-[0.4em] text-lg" data-testid="input-guest-otp" />
        </div>
        {error && <p className="text-sm text-destructive" data-testid="text-guest-error">{error}</p>}
        <Button type="submit" className="w-full h-11 text-white text-[15px] hover:opacity-90" style={{ background: color }} disabled={busy || otp.length !== 6} data-testid="button-guest-verify">
          {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Sign in
        </Button>
        <button type="button" className="text-xs text-muted-foreground underline" onClick={() => { setSent(null); setError(""); }} data-testid="button-guest-restart">
          Didn't get it? Start again
        </button>
      </form>
    );
  }
  return (
    <form onSubmit={start} className="space-y-4" data-testid="form-guest-start">
      <div className="space-y-1.5">
        <Label htmlFor="g-login">Email or mobile number</Label>
        <Input id="g-login" autoComplete="username" required value={login} onChange={(e) => setLogin(e.target.value)} className="h-11" data-testid="input-guest-login" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="g-code">Access code</Label>
        <Input id="g-code" autoComplete="off" required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXXX-XXXXX"
          className="h-11 tracking-widest uppercase" data-testid="input-guest-code" />
        <p className="text-xs text-muted-foreground">It's in the invitation email you received.</p>
      </div>
      {error && <p className="text-sm text-destructive" data-testid="text-guest-error">{error}</p>}
      <Button type="submit" className="w-full h-11 text-white text-[15px] hover:opacity-90" style={{ background: color }} disabled={busy} data-testid="button-guest-continue">
        {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Continue
      </Button>
    </form>
  );
}

export type GuestMode = { appId: string; companyId: string; onSignedIn: () => void };

export function StandaloneSignIn({ d, preview, guest, joinHref }: { d: SignInDesign; preview?: boolean; guest?: GuestMode; joinHref?: string }) {
  const color = d.primaryColor || DEFAULT_COLOR;
  const form = guest ? <GuestSignInForm d={d} guest={guest} /> : <SignInForm d={d} preview={preview} />;
  const intro = guest ? "Sign in with the access code from your invitation." : "Sign in with your work email.";
  const switchLink = !preview && joinHref
    ? <a href={joinHref} className="block text-xs text-center text-muted-foreground underline" data-testid={guest ? "link-staff-sign-in" : "link-guest-sign-in"}>
        {guest ? "Work here? Sign in with your work email" : "Joining us? Sign in with your access code"}
      </a>
    : null;
  const headline = d.headline || d.title;
  const sub = d.subheadline;
  const powered = d.poweredBy ? <p className="text-[11px] text-muted-foreground text-center" data-testid={preview ? undefined : "text-powered-by"}>Powered by Zyphos</p> : null;
  const height = preview ? "h-full" : "min-h-screen";

  if (d.layout === "centered") {
    return (
      <div className={`${height} flex items-center justify-center px-4`} style={{ background: `linear-gradient(160deg, ${color}1f, transparent 60%)` }} data-testid={preview ? undefined : "standalone-sign-in"}>
        <div className="w-full max-w-sm space-y-6">
          <div className="flex flex-col items-center gap-3 text-center">
            <BrandLogo d={d} size={48} />
            <h1 className="text-2xl font-semibold tracking-tight" data-testid={preview ? undefined : "text-standalone-title"}>{d.title}</h1>
            <p className="text-sm text-muted-foreground">{guest ? intro : sub || "Sign in to continue"}</p>
          </div>
          <div className="rounded-2xl border bg-card p-6 shadow-sm">{form}</div>
          {switchLink}
          {powered}
        </div>
      </div>
    );
  }

  // Split screen: the picture with the headline on one side, the form on the other.
  // On narrow screens the picture becomes a band above the form.
  return (
    <div className={`${height} grid lg:grid-cols-[1.15fr_1fr] bg-background`} data-testid={preview ? undefined : "standalone-sign-in"}>
      <aside className="relative min-h-[220px] lg:min-h-0 overflow-hidden text-white">
        <Hero d={d} />
        <div className="relative h-full flex flex-col justify-between p-6 lg:p-12">
          <div className="self-start"><BrandLogo d={d} size={36} onDark /></div>
          <div className="max-w-xl space-y-3 pt-10">
            <h1 className="text-2xl lg:text-[2.6rem] lg:leading-[1.1] font-semibold tracking-tight drop-shadow-sm" data-testid={preview ? undefined : "text-standalone-headline"}>{headline}</h1>
            {sub && <p className="text-sm lg:text-lg text-white/85 max-w-lg">{sub}</p>}
          </div>
        </div>
      </aside>
      <main className="flex items-center justify-center px-6 py-10 lg:px-16">
        <div className="w-full max-w-sm space-y-7">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight" data-testid={preview ? undefined : "text-standalone-title"}>{d.title}</h2>
            <p className="text-sm text-muted-foreground">{intro}</p>
          </div>
          {form}
          {switchLink}
          <div className="pt-4 border-t" style={{ borderColor: `${color}22` }}>{powered}</div>
        </div>
      </main>
    </div>
  );
}
