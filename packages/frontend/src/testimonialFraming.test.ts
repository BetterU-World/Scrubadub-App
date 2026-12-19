import { readFileSync } from "node:fs";
import { getTransformedRoutes } from "@vercel/routing-utils";
import { describe, it, expect } from "vitest";
const config = JSON.parse(
  readFileSync("packages/frontend/vercel.json", "utf8"),
);
const compiled = getTransformedRoutes(config);
const id = "a".repeat(40);
function headers(path: string) {
  const result: Record<string, string> = {};
  for (const route of compiled.routes ?? [])
    if ("headers" in route && new RegExp(route.src).test(path))
      for (const [key, value] of Object.entries(route.headers ?? {}))
        result[key.toLowerCase()] = value;
  return result;
}
describe("Vercel compiled testimonial framing policy", () => {
  it("compiles and permits only the dedicated exact embed path while retaining CSP", () => {
    expect(compiled.error).toBeNull();
    const embed = headers("/c/testimonials-embed/" + id);
    expect(embed["x-frame-options"]).toBeUndefined();
    expect(embed["content-security-policy"]).toContain("object-src 'none'");
    expect(embed["content-security-policy"]).not.toMatch(/frame-ancestors/);
    expect(embed["cache-control"]).toBe("no-store");
    expect(embed["referrer-policy"]).toBe("no-referrer");
    expect(embed["x-content-type-options"]).toBe("nosniff");
    expect(embed["x-robots-tag"]).toBe("noindex");
  });
  it.each([
    "/",
    "/login",
    "/owner",
    "/worker",
    "/client",
    "/admin",
    "/billing",
    "/feedback",
    "/c/review/" + id,
    "/c/testimonials/" + id,
    "/r/token",
    "/testimonials.html",
    "/c/testimonials-embed/invalid",
    "/c/testimonials-embed/" + id + "/extra",
    "/c/testimonials-embed/" + id + "/",
    "/c/testimonials-embed/" + id.toUpperCase(),
  ])("retains anti-framing for %s", (path) =>
    expect(headers(path)["x-frame-options"]).toBe("DENY"),
  );
  it("restricts the guest override to the exact invoice entry", () => {
    const guest = headers("/invoice.html");
    expect(guest["content-security-policy"]).toBe("default-src 'none'; script-src 'self'; style-src 'self'; connect-src https://*.convex.site; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    expect(guest["x-frame-options"]).toBe("DENY");
    expect(guest["cache-control"]).toBe("private, no-store");
    expect(guest["referrer-policy"]).toBe("no-referrer");
    expect(guest["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
    const global = headers("/login")["content-security-policy"];
    for (const path of ["/invoiceXhtml", "/invoice.html/", "/invoice.html/extra", "/client/billing",
      "/invoices/123", "/documents", "/c/testimonials-embed/" + id]) {
      expect(headers(path)["content-security-policy"], path).toBe(global);
    }
  });
  it("leaves the global CSP byte-for-byte unchanged and disables branch deployment", () => {
    expect(headers('/login')['content-security-policy']).toBe("default-src 'self'; script-src 'self' https://js.stripe.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' blob: data: https:; connect-src 'self' https://*.convex.cloud https://*.convex.site wss://*.convex.cloud https://*.ingest.sentry.io https://api.stripe.com; frame-src https://js.stripe.com; object-src 'none'; base-uri 'self'");
    const policies = config.headers.flatMap((rule: { source: string; headers: { key: string }[] }) =>
      rule.headers.filter(h => h.key.toLowerCase() === "content-security-policy").map(() => rule.source),
    );
    expect(policies).toEqual(["/(.*)", "/invoice.html"]);
    expect(config.git.deploymentEnabled["codex/connect-testimonials"]).toBe(
      false,
    );
  });
});
