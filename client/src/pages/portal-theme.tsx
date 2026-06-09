import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { applyTheme, resetTheme, saveThemeToStorage, loadThemeFromStorage, clearThemeStorage, hexToHsl, hslToHex, type ThemeSettings } from "@/lib/theme";
import { Palette, Sun, Moon, RotateCcw, Save, Type, Circle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

const PRESET_COLORS = [
  { name: "Ocean Blue",    hsl: "217 91% 35%", hex: "#1a4fa8" },
  { name: "Indigo",        hsl: "239 84% 40%", hex: "#2d2eb5" },
  { name: "Violet",        hsl: "263 70% 42%", hex: "#5521b5" },
  { name: "Rose",          hsl: "347 83% 40%", hex: "#c21556" },
  { name: "Coral",         hsl: "16 90% 45%",  hex: "#d94213" },
  { name: "Amber",         hsl: "32 95% 40%",  hex: "#c47208" },
  { name: "Emerald",       hsl: "142 76% 30%", hex: "#0f7340" },
  { name: "Teal",          hsl: "174 84% 28%", hex: "#077066" },
  { name: "Sky",           hsl: "199 89% 35%", hex: "#0770a2" },
  { name: "Slate",         hsl: "215 25% 32%", hex: "#3d4f6b" },
];

const FONT_OPTIONS = [
  { id: "system",  label: "System Default", sample: "The quick brown fox" },
  { id: "inter",   label: "Inter",          sample: "The quick brown fox" },
  { id: "poppins", label: "Poppins",        sample: "The quick brown fox" },
  { id: "roboto",  label: "Roboto",         sample: "The quick brown fox" },
  { id: "lato",    label: "Lato",           sample: "The quick brown fox" },
  { id: "nunito",  label: "Nunito",         sample: "The quick brown fox" },
];

const RADIUS_OPTIONS = [
  { id: "none", label: "None",   px: "0px" },
  { id: "sm",   label: "Small",  px: "4px" },
  { id: "md",   label: "Medium", px: "8px" },
  { id: "lg",   label: "Large",  px: "12px" },
  { id: "xl",   label: "XL",     px: "16px" },
];

const FONT_STYLE_MAP: Record<string, string> = {
  system:  "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  inter:   "'Inter', sans-serif",
  poppins: "'Poppins', sans-serif",
  roboto:  "'Roboto', sans-serif",
  lato:    "'Lato', sans-serif",
  nunito:  "'Nunito', sans-serif",
};

const DEFAULT_THEME: ThemeSettings = {
  darkMode: false,
  primaryColor: "217 91% 35%",
  borderRadius: "md",
  fontFamily: "system",
};

export default function PortalThemePage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const isPlatformUser = !!(user as any)?._isPlatformUser;

  const { data: savedTheme, isLoading } = useQuery<ThemeSettings>({
    queryKey: ["/api/my-theme"],
    enabled: isPlatformUser,
  });

  // Initialise from the already-cached query data (populated by ThemeLoader in App.tsx)
  // so the local state is correct on the very first render, avoiding a flash to light mode.
  const [theme, setTheme] = useState<ThemeSettings>(() => {
    const cached = queryClient.getQueryData<ThemeSettings>(["/api/my-theme"]);
    if (cached && Object.keys(cached).length > 0) return { ...DEFAULT_THEME, ...cached };
    const stored = loadThemeFromStorage();
    if (stored && Object.keys(stored).length > 0) return { ...DEFAULT_THEME, ...stored };
    return DEFAULT_THEME;
  });
  const [customHex, setCustomHex] = useState(() => {
    const cached = queryClient.getQueryData<ThemeSettings>(["/api/my-theme"]);
    if (cached?.primaryColor) return hslToHex(cached.primaryColor);
    const stored = loadThemeFromStorage();
    if (stored?.primaryColor) return hslToHex(stored.primaryColor);
    return "#1a4fa8";
  });

  // Sync local state whenever the server data changes (save/reset from another tab, etc.)
  useEffect(() => {
    if (savedTheme && Object.keys(savedTheme).length > 0) {
      const merged = { ...DEFAULT_THEME, ...savedTheme };
      setTheme(merged);
      if (merged.primaryColor) setCustomHex(hslToHex(merged.primaryColor));
    }
  }, [savedTheme]);

  // Apply theme to DOM whenever local state changes
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const saveMutation = useMutation({
    mutationFn: async (settings: ThemeSettings) => {
      const res = await apiRequest("PATCH", "/api/my-theme", settings);
      return res.json();
    },
    onSuccess: (_data, settings) => {
      saveThemeToStorage(settings);
      queryClient.invalidateQueries({ queryKey: ["/api/my-theme"] });
      toast({ title: "Theme saved", description: "Your portal theme has been updated for all users." });
    },
    onError: () => {
      toast({ title: "Failed to save theme", variant: "destructive" });
    },
  });

  const handleReset = () => {
    setTheme(DEFAULT_THEME);
    setCustomHex("#1a4fa8");
    resetTheme();
    clearThemeStorage();
    saveMutation.mutate(DEFAULT_THEME);
  };

  const setColor = (hsl: string, hex: string) => {
    setCustomHex(hex);
    setTheme((t) => ({ ...t, primaryColor: hsl }));
  };

  const handleCustomColor = (hex: string) => {
    setCustomHex(hex);
    setTheme((t) => ({ ...t, primaryColor: hexToHsl(hex) }));
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <div className="h-8 w-48 bg-muted animate-pulse rounded" />
        <div className="h-64 bg-muted animate-pulse rounded-lg" />
      </div>
    );
  }

  const activePreset = PRESET_COLORS.find((c) => c.hsl === theme.primaryColor);

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6" data-testid="portal-theme-page">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Palette className="h-6 w-6 text-muted-foreground" />
          <div>
            <h1 className="text-2xl font-semibold" data-testid="text-portal-theme-title">Portal Theme</h1>
            <p className="text-sm text-muted-foreground">Customise the look and feel of your company portal</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleReset} disabled={saveMutation.isPending} data-testid="button-reset-theme">
            <RotateCcw className="h-4 w-4 mr-1" />
            Reset to Default
          </Button>
          <Button onClick={() => saveMutation.mutate(theme)} disabled={saveMutation.isPending} data-testid="button-save-theme">
            <Save className="h-4 w-4 mr-1" />
            {saveMutation.isPending ? "Saving…" : "Save Theme"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-5">

          {/* Mode */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Appearance Mode</CardTitle>
              <CardDescription>Choose light or dark mode for the portal</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTheme((t) => ({ ...t, darkMode: false }))}
                  className={`flex flex-col items-center gap-3 p-4 rounded-lg border-2 transition-all ${
                    !theme.darkMode
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-muted-foreground/40"
                  }`}
                  data-testid="button-mode-light"
                >
                  <div className="w-full h-20 rounded-md bg-white border flex flex-col gap-1.5 p-2 shadow-sm">
                    <div className="h-2 w-3/4 bg-gray-200 rounded" />
                    <div className="h-2 w-1/2 bg-gray-200 rounded" />
                    <div className="h-6 w-full bg-blue-500 rounded mt-1" />
                  </div>
                  <div className="flex items-center gap-2">
                    <Sun className="w-4 h-4" />
                    <span className="text-sm font-medium">Light</span>
                    {!theme.darkMode && <CheckCircle2 className="w-4 h-4 text-primary" />}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTheme((t) => ({ ...t, darkMode: true }))}
                  className={`flex flex-col items-center gap-3 p-4 rounded-lg border-2 transition-all ${
                    theme.darkMode
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-muted-foreground/40"
                  }`}
                  data-testid="button-mode-dark"
                >
                  <div className="w-full h-20 rounded-md bg-gray-900 border border-gray-700 flex flex-col gap-1.5 p-2">
                    <div className="h-2 w-3/4 bg-gray-600 rounded" />
                    <div className="h-2 w-1/2 bg-gray-600 rounded" />
                    <div className="h-6 w-full bg-blue-500 rounded mt-1" />
                  </div>
                  <div className="flex items-center gap-2">
                    <Moon className="w-4 h-4" />
                    <span className="text-sm font-medium">Dark</span>
                    {theme.darkMode && <CheckCircle2 className="w-4 h-4 text-primary" />}
                  </div>
                </button>
              </div>
            </CardContent>
          </Card>

          {/* Brand Color */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Brand Color</CardTitle>
              <CardDescription>Pick a primary colour that matches your brand guidelines</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-5 gap-2" data-testid="color-presets">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c.hsl}
                    type="button"
                    onClick={() => setColor(c.hsl, c.hex)}
                    title={c.name}
                    className={`flex flex-col items-center gap-1.5 p-2 rounded-lg border-2 transition-all ${
                      theme.primaryColor === c.hsl
                        ? "border-foreground"
                        : "border-transparent hover:border-muted-foreground/30"
                    }`}
                    data-testid={`color-preset-${c.name.toLowerCase().replace(/\s+/g, "-")}`}
                  >
                    <div
                      className="w-8 h-8 rounded-full shadow-sm"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span className="text-[10px] text-muted-foreground leading-tight text-center">{c.name}</span>
                  </button>
                ))}
              </div>

              <Separator />

              <div className="flex items-center gap-3">
                <Label className="text-sm shrink-0">Custom colour</Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={customHex}
                    onChange={(e) => handleCustomColor(e.target.value)}
                    className="w-10 h-10 rounded-md border cursor-pointer p-0.5"
                    data-testid="input-custom-color"
                  />
                  <span className="text-sm text-muted-foreground font-mono">{customHex}</span>
                  {!activePreset && (
                    <Badge variant="secondary" className="text-[10px]">Custom</Badge>
                  )}
                </div>
              </div>

              <div
                className="flex items-center gap-3 p-3 rounded-lg"
                style={{ backgroundColor: `hsl(${theme.primaryColor})` }}
              >
                <div className="flex-1">
                  <p className="text-sm font-medium text-white">Preview</p>
                  <p className="text-xs text-white/70">This is your brand primary colour</p>
                </div>
                <div className="flex gap-2">
                  <div className="w-8 h-8 rounded-full bg-white/20" />
                  <div className="w-8 h-8 rounded-full bg-white/30" />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Border Radius */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Corner Style</CardTitle>
              <CardDescription>Control how rounded buttons, cards and inputs appear</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-5 gap-2" data-testid="radius-options">
                {RADIUS_OPTIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setTheme((t) => ({ ...t, borderRadius: r.id as ThemeSettings["borderRadius"] }))}
                    className={`flex flex-col items-center gap-2 p-3 rounded-lg border-2 transition-all ${
                      theme.borderRadius === r.id
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-muted-foreground/40"
                    }`}
                    data-testid={`radius-${r.id}`}
                  >
                    <div
                      className="w-10 h-10 border-2 border-current"
                      style={{ borderRadius: r.px }}
                    />
                    <span className="text-xs font-medium">{r.label}</span>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Font */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Type className="w-4 h-4" />
                Typography
              </CardTitle>
              <CardDescription>Choose a typeface that fits your brand personality</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2" data-testid="font-options">
                {FONT_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTheme((t) => ({ ...t, fontFamily: f.id as ThemeSettings["fontFamily"] }))}
                    className={`w-full flex items-center justify-between p-3 rounded-lg border-2 text-left transition-all ${
                      theme.fontFamily === f.id
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-muted-foreground/40"
                    }`}
                    data-testid={`font-${f.id}`}
                  >
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-0.5">{f.label}</p>
                      <p className="text-base" style={{ fontFamily: FONT_STYLE_MAP[f.id] }}>
                        {f.sample}
                      </p>
                    </div>
                    {theme.fontFamily === f.id && (
                      <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Live Preview */}
        <div className="space-y-4">
          <Card className="sticky top-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Live Preview</CardTitle>
              <CardDescription>Changes apply instantly across the portal</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <div className="h-2 rounded w-3/4 bg-primary" />
                <div className="h-2 rounded w-1/2 bg-muted" />
              </div>
              <Button size="sm" className="w-full" data-testid="preview-primary-button">
                Primary Button
              </Button>
              <Button size="sm" variant="outline" className="w-full" data-testid="preview-outline-button">
                Outline Button
              </Button>
              <div className="flex gap-2 flex-wrap">
                <Badge data-testid="preview-badge-default">Active</Badge>
                <Badge variant="secondary" data-testid="preview-badge-secondary">Draft</Badge>
                <Badge variant="outline" data-testid="preview-badge-outline">Review</Badge>
              </div>
              <div className="p-3 rounded-lg border bg-card space-y-1">
                <p className="text-sm font-medium">Card Title</p>
                <p className="text-xs text-muted-foreground">Sample card content showing your brand colour and typography choices.</p>
              </div>
              <div className="p-2.5 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-xs text-primary font-medium">Brand accent area</p>
              </div>
              <input
                readOnly
                placeholder="Input field preview"
                className="w-full text-sm px-3 py-2 rounded-md border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                data-testid="preview-input"
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
