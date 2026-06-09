export interface ThemeSettings {
  darkMode?: boolean;
  primaryColor?: string;
  borderRadius?: "none" | "sm" | "md" | "lg" | "xl";
  fontFamily?: "system" | "inter" | "poppins" | "roboto" | "lato" | "nunito";
}

const RADIUS_MAP: Record<string, string> = {
  none: "0rem",
  sm: "0.25rem",
  md: "0.5rem",
  lg: "0.75rem",
  xl: "1rem",
};

const FONT_MAP: Record<string, string> = {
  system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  inter: "'Inter', sans-serif",
  poppins: "'Poppins', sans-serif",
  roboto: "'Roboto', sans-serif",
  lato: "'Lato', sans-serif",
  nunito: "'Nunito', sans-serif",
};

const GOOGLE_FONT_URLS: Record<string, string> = {
  inter: "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap",
  poppins: "https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap",
  roboto: "https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700&display=swap",
  lato: "https://fonts.googleapis.com/css2?family=Lato:wght@300;400;700&display=swap",
  nunito: "https://fonts.googleapis.com/css2?family=Nunito:wght@300;400;500;600;700&display=swap",
};

function loadGoogleFont(font: string) {
  if (font === "system" || !GOOGLE_FONT_URLS[font]) return;
  const existingId = `gfont-${font}`;
  if (document.getElementById(existingId)) return;
  const link = document.createElement("link");
  link.id = existingId;
  link.rel = "stylesheet";
  link.href = GOOGLE_FONT_URLS[font];
  document.head.appendChild(link);
}

export function hexToHsl(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

export function hslToHex(hsl: string): string {
  const parts = hsl.match(/(\d+(?:\.\d+)?)/g);
  if (!parts || parts.length < 3) return "#2563eb";
  let h = parseInt(parts[0]) / 360;
  let s = parseInt(parts[1]) / 100;
  let l = parseInt(parts[2]) / 100;
  let r: number, g: number, b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (x: number) => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function applyTheme(settings: ThemeSettings) {
  const root = document.documentElement;

  if (settings.darkMode) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }

  if (settings.primaryColor) {
    const hsl = settings.primaryColor;
    root.style.setProperty("--primary", hsl);
    root.style.setProperty("--sidebar-primary", hsl);
    root.style.setProperty("--ring", hsl);
    root.style.setProperty("--sidebar-ring", hsl);
    root.style.setProperty("--chart-1", hsl);
    root.style.setProperty("--primary-foreground", "0 0% 98%");
    root.style.setProperty("--sidebar-primary-foreground", "0 0% 98%");
  }

  if (settings.borderRadius) {
    root.style.setProperty("--radius", RADIUS_MAP[settings.borderRadius] ?? "0.5rem");
  }

  if (settings.fontFamily) {
    loadGoogleFont(settings.fontFamily);
    root.style.setProperty("--font-sans", FONT_MAP[settings.fontFamily] ?? FONT_MAP.system);
  }
}

const STORAGE_KEY = "zyphos_theme";

export function saveThemeToStorage(settings: ThemeSettings) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch {}
}

export function loadThemeFromStorage(): ThemeSettings | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ThemeSettings) : null;
  } catch { return null; }
}

export function clearThemeStorage() {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
}

export function resetTheme() {
  const root = document.documentElement;
  root.classList.remove("dark");
  [
    "--primary", "--sidebar-primary", "--ring", "--sidebar-ring", "--chart-1",
    "--primary-foreground", "--sidebar-primary-foreground", "--radius", "--font-sans",
  ].forEach((v) => root.style.removeProperty(v));
}
