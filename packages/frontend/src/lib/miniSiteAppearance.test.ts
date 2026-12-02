import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_ACCENT, normalizeSiteAccent, SITE_ACCENT_PRESETS, siteAppearanceTokens, siteColorContrast } from "../../api/_miniSiteAppearance";

function channels(color: string): [number, number, number] {
  if (color.startsWith("#")) return [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16)) as [number, number, number];
  return color.slice(4, -1).split(" ").map(Number) as [number, number, number];
}

describe("microsite accent derivation", () => {
  it("normalizes six-digit hex and rejects unsupported or executable input", () => {
    expect(normalizeSiteAccent(" #fa0abc ")).toBe("#FA0ABC");
    for (const invalid of ["#fff", "123456", "#12345678", "var(--color)", "#aabbcc;color:red", "<script>"]) {
      expect(normalizeSiteAccent(invalid)).toBeUndefined();
    }
    expect(siteAppearanceTokens({ theme: "light", accent: "url(invalid)" })["--site-brand"]).toBe(DEFAULT_SITE_ACCENT);
  });

  it.each(["classic", "signature", "impact", "serenity", "executive", "vibrant", "essential"] as const)("keeps accents accessible for %s", layout => {
    expect(Object.keys(SITE_ACCENT_PRESETS)).toHaveLength(10);
    for (const theme of ["light", "dark"] as const) for (const accent of [...Object.values(SITE_ACCENT_PRESETS), "#FFFFFF", "#000000", "#FFFF00", "#777777", DEFAULT_SITE_ACCENT]) {
      const palette = siteAppearanceTokens({ theme, accent }, layout);
      const ratio = (first: keyof typeof palette, second: keyof typeof palette) =>
        siteColorContrast(channels(palette[first]), channels(palette[second]));
      expect(palette["--site-brand"]).toBe(accent);
      expect(ratio("--site-action", "--site-action-text")).toBeGreaterThanOrEqual(4.5);
      expect(ratio("--site-action-hover", "--site-action-text")).toBeGreaterThanOrEqual(4.5);
      for (const surface of ["--site-canvas", "--site-surface", "--site-muted"] as const) {
        expect(ratio("--site-ink", surface)).toBeGreaterThanOrEqual(4.5);
        expect(ratio("--site-secondary", surface)).toBeGreaterThanOrEqual(4.5);
        expect(ratio("--site-border", surface)).toBeGreaterThanOrEqual(3);
      }
      expect(ratio("--site-ink", "--site-tint")).toBeGreaterThanOrEqual(4.5);
    }
  });
});
