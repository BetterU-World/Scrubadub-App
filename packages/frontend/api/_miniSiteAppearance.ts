export type MiniSiteAppearance = { theme: "light" | "dark"; accent?: string };

export const DEFAULT_SITE_ACCENT = "#059669";
export const SITE_ACCENT_PRESETS = {
  green: "#16A34A", blue: "#2563EB", purple: "#9333EA", pink: "#DB2777", red: "#DC2626",
  orange: "#EA580C", teal: "#0D9488", gold: "#CA8A04", slate: "#475569", black: "#171717",
} as const;

export function normalizeSiteAccent(value: string): string | undefined {
  const input = value.trim();
  return /^#[0-9A-Fa-f]{6}$/.test(input) ? input.toUpperCase() : undefined;
}

export function legacySiteTheme(template: string): MiniSiteAppearance["theme"] {
  return template === "B" ? "dark" : "light";
}

type RGB = [number, number, number];
const black: RGB = [0, 0, 0];
const white: RGB = [255, 255, 255];
const rgb = (hex: string): RGB => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16)) as RGB;
const mix = (start: RGB, end: RGB, amount: number): RGB =>
  start.map((channel, index) => Math.round(channel + (end[index] - channel) * amount)) as RGB;
const luminance = (color: RGB) => color.reduce((sum, value, index) => {
  const scaled = value / 255;
  return sum + [0.2126, 0.7152, 0.0722][index] * (scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4);
}, 0);

export function siteColorContrast(first: RGB, second: RGB) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function accessibleInk(accent: RGB, dark: boolean, surfaces: RGB[]) {
  const endpoint = dark ? white : black;
  for (let step = 0; step < 20; step++) {
    const candidate = mix(accent, endpoint, step / 20);
    if (surfaces.every(surface => siteColorContrast(candidate, surface) >= 4.5)) return candidate;
  }
  return endpoint;
}

const neutral = {
  light: { canvas: "#F9FAFB", surface: "#FFFFFF", muted: "#F3F4F6", text: "#111827", secondary: "#4B5563", border: "#64748B" },
  dark: { canvas: "#030712", surface: "#111827", muted: "#1F2937", text: "#F9FAFB", secondary: "#CBD5E1", border: "#94A3B8" },
};

export function siteAppearanceTokens(appearance: MiniSiteAppearance) {
  const dark = appearance.theme === "dark";
  const colors = neutral[dark ? "dark" : "light"];
  const raw = normalizeSiteAccent(appearance.accent ?? "") ?? DEFAULT_SITE_ACCENT;
  const accent = rgb(raw);
  const surfaces = [colors.canvas, colors.surface, colors.muted].map(rgb);
  const fill = accessibleInk(accent, dark, surfaces);
  const foreground = siteColorContrast(fill, black) >= siteColorContrast(fill, white) ? black : white;
  const hover = mix(fill, foreground === black ? white : black, 0.13);
  const tint = mix(rgb(colors.surface), accent, 0.11);
  const ink = accessibleInk(accent, dark, [...surfaces, tint]);
  return {
    "--site-brand": raw,
    "--site-canvas": colors.canvas,
    "--site-surface": colors.surface,
    "--site-muted": colors.muted,
    "--site-text": colors.text,
    "--site-secondary": colors.secondary,
    "--site-border": colors.border,
    "--site-ink": `rgb(${ink.join(" ")})`,
    "--site-tint": `rgb(${tint.join(" ")})`,
    "--site-action": `rgb(${fill.join(" ")})`,
    "--site-action-hover": `rgb(${hover.join(" ")})`,
    "--site-action-text": `rgb(${foreground.join(" ")})`,
  };
}
